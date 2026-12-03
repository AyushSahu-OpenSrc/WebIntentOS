import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { SEED_PAYMENTS, SEED_PRODUCTS } from '../server/seed.ts';
import { computeAuditHash, WorkspaceStore } from '../server/store.ts';
import { buildWorkflowPlan, interpretIntent } from '../shared/intentCompiler.ts';
import type { UIStateContext } from '../shared/types.ts';

const apiDataDirectory = mkdtempSync(join(tmpdir(), 'webintent-api-'));
process.env.WEBINTENT_DATA_DIR = apiDataDirectory;
const { app, store: apiStore } = await import('../server/index.ts');
delete process.env.WEBINTENT_DATA_DIR;
after(() => rmSync(apiDataDirectory, { recursive: true, force: true }));

function defaultUI(overrides: Partial<UIStateContext> = {}): UIStateContext {
  return {
    activeView: 'overview',
    selectedProductIds: [],
    comparedProductIds: [],
    catalogCategoryFilter: 'all',
    catalogMaxPrice: null,
    paymentsStatusFilter: 'all',
    paymentsPeriodFilter: 'all_time',
    paymentsMinAmount: null,
    activePaymentId: null,
    reportPeriod: 'last_month',
    ...overrides,
  };
}

test('IntentCompiler parses explicit 3-product comparison cleanly', () => {
  const parsed = interpretIntent(
    'Compare AeroDock Pro X4, NovaSlate Compute S2, and VaultEdge HSM-9',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI()
  );
  assert.ok(parsed.detectedIntents.includes('compare_products'));
  assert.equal(parsed.entities.productIds.length, 3);
  assert.equal(parsed.clarification, undefined);
});

test('IntentCompiler detects ambiguity on "compare these three products" without selection', () => {
  const parsed = interpretIntent(
    'I need to compare these three products',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI()
  );
  assert.ok(parsed.clarification);
  assert.equal(parsed.clarification?.field, 'productIds');
  assert.equal(parsed.clarification?.minSelect, 2);
  assert.deepEqual(parsed.entities.productIds, []);
});

test('IntentCompiler uses existing UI selection when 3 products are selected', () => {
  const parsed = interpretIntent(
    'I need to compare these three products',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI({ selectedProductIds: ['PRD-101', 'PRD-102', 'PRD-104'] })
  );
  assert.equal(parsed.clarification, undefined);
  assert.deepEqual(parsed.entities.productIds, ['PRD-101', 'PRD-102', 'PRD-104']);
});

test('IntentCompiler sorts cheapest products when budget/cheapest requested', () => {
  const parsed = interpretIntent(
    'Compare cheapest 3 products',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI()
  );
  assert.equal(parsed.entities.productIds.length, 3);
  // OptiEdge ($390), MetricFlow ($460), CipherMesh ($740)
  assert.deepEqual(parsed.entities.productIds, ['PRD-108', 'PRD-105', 'PRD-107']);
});

test('IntentCompiler detects ambiguous singular payment and triggers clarification', () => {
  const parsed = interpretIntent(
    'Find why this payment failed',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI()
  );
  assert.ok(parsed.clarification);
  assert.equal(parsed.clarification?.field, 'paymentId');
});

test('Shortest-path WorkflowPlanner skips redundant navigation when already on target view', () => {
  const parsed = interpretIntent(
    'Find why payment PAY-8942 failed',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI({ activeView: 'payments' })
  );
  const planFromOverview = buildWorkflowPlan(
    parsed,
    'ops_analyst',
    defaultUI({ activeView: 'overview' })
  );
  const planFromPayments = buildWorkflowPlan(
    parsed,
    'ops_analyst',
    defaultUI({ activeView: 'payments' })
  );
  assert.ok(planFromOverview.steps.some((s) => s.kind === 'navigate'));
  assert.ok(!planFromPayments.steps.some((s) => s.kind === 'navigate'));
});

test('RBAC Gate blocks ops_analyst from refund while offering partialSafeAvailable', () => {
  const parsed = interpretIntent(
    'Find why payment PAY-8942 failed and refund it',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI()
  );
  const opsPlan = buildWorkflowPlan(parsed, 'ops_analyst', defaultUI());
  assert.equal(opsPlan.permissionSummary.allowed, false);
  assert.deepEqual(opsPlan.permissionSummary.deniedPermissions, ['payments:refund']);
  assert.equal(opsPlan.permissionSummary.partialSafeAvailable, true);

  const adminPlan = buildWorkflowPlan(parsed, 'admin', defaultUI());
  assert.equal(adminPlan.permissionSummary.allowed, true);
  assert.equal(adminPlan.permissionSummary.deniedPermissions.length, 0);
});

test('IntentCompiler maps last month report + CSV export cleanly', () => {
  const parsed = interpretIntent(
    "Prepare report using last month's data and export CSV",
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI()
  );
  assert.ok(parsed.detectedIntents.includes('generate_report'));
  assert.ok(parsed.detectedIntents.includes('export_report'));
  assert.equal(parsed.entities.period, 'last_month');
  assert.equal(parsed.entities.exportFormat, 'csv');
});

test('WorkspaceStore snapshot, rollback, chaos transient_503, and SHA-256 chain integrity work', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-store-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    assert.equal(store.verifyAuditChain().valid, true);

    const snapId = store.createSnapshot();
    assert.equal(store.getPayment('PAY-8942')?.status, 'failed');

    const firstMutation = store.mutatePaymentStatus('PAY-8942', 'flagged', 'Test review hold');
    assert.equal(firstMutation.ok, true);
    const laterSnapshot = store.createSnapshot();
    const secondMutation = store.mutatePaymentStatus('PAY-8942', 'refunded', 'Test refund');
    assert.equal(secondMutation.ok, true);
    assert.equal(store.getPayment('PAY-8942')?.status, 'refunded');

    const rollback = store.restoreSnapshot(snapId, 'admin');
    assert.equal(rollback.restored, true);
    assert.equal(store.getPayment('PAY-8942')?.status, 'failed');
    assert.equal(store.verifyAuditChain().valid, true);

    assert.notEqual(snapId, laterSnapshot);
    store.setChaosMode('transient_503');
    const attempt1 = store.shouldInjectChaos('diagnose:PAY-8942');
    const attempt2 = store.shouldInjectChaos('diagnose:PAY-8942');
    assert.equal(attempt1.fail, true);
    assert.equal(attempt1.status, 503);
    assert.equal(attempt2.fail, false);

    const genesis = store.getState().auditTrail[0];
    const { hash: _hash, ...base } = genesis;
    assert.notEqual(computeAuditHash(base), computeAuditHash({ ...base, durationMs: base.durationMs + 1 }));
    assert.notEqual(computeAuditHash(base), computeAuditHash({ ...base, replayable: !base.replayable }));
    assert.notEqual(computeAuditHash(base), computeAuditHash({ ...base, id: `${base.id}-tampered` }));
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('WorkspaceStore upgrades legacy audit hashes without dropping audit history', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-store-migration-'));
  try {
    const initialStore = new WorkspaceStore(dataDirectory);
    const storePath = join(dataDirectory, 'store.json');
    const persisted = JSON.parse(readFileSync(storePath, 'utf8')) as {
      auditHashVersion?: number;
      auditTrail: Array<{ hash: string }>;
    };
    delete persisted.auditHashVersion;
    persisted.auditTrail[0].hash = 'legacy-hash';
    writeFileSync(storePath, JSON.stringify(persisted), 'utf8');

    const migratedStore = new WorkspaceStore(dataDirectory);
    assert.equal(migratedStore.verifyAuditChain().valid, true);
    assert.equal(migratedStore.getState().auditTrail.length, initialStore.getState().auditTrail.length);

    const upgraded = JSON.parse(readFileSync(storePath, 'utf8')) as { auditHashVersion: number };
    assert.equal(upgraded.auditHashVersion, 3);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('WorkspaceStore refuses to silently overwrite corrupt persisted data', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-store-corrupt-'));
  const storePath = join(dataDirectory, 'store.json');
  try {
    writeFileSync(storePath, '{invalid', 'utf8');
    assert.throws(() => new WorkspaceStore(dataDirectory), /Unable to read workspace data/);
    assert.equal(readFileSync(storePath, 'utf8'), '{invalid');
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('HTTP API validates requests, enforces demo RBAC, and serves mutations', async (t) => {
  apiStore.resetToSeed();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const healthResponse = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthResponse.status, 200);
  assert.equal((await healthResponse.json()).service, 'WebIntentOS API');

  const malformedResponse = await fetch(`${baseUrl}/api/intent/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(malformedResponse.status, 400);
  assert.equal((await malformedResponse.json()).error, 'INVALID_REQUEST_BODY');

  const planResponse = await fetch(`${baseUrl}/api/intent/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-actor-role': 'ops_analyst' },
    body: JSON.stringify({
      input: 'Find why payment PAY-8942 failed',
      uiContext: defaultUI(),
    }),
  });
  assert.equal(planResponse.status, 200);
  assert.ok((await planResponse.json()).steps.length > 0);

  const invalidContextResponse = await fetch(`${baseUrl}/api/intent/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-actor-role': 'ops_analyst' },
    body: JSON.stringify({
      input: 'Compare these products',
      uiContext: defaultUI({ selectedProductIds: ['NOT-A-REAL-PRODUCT'] }),
    }),
  });
  assert.equal(invalidContextResponse.status, 400);
  assert.equal((await invalidContextResponse.json()).error, 'INVALID_UI_CONTEXT');

  const invalidAuditResponse = await fetch(`${baseUrl}/api/audit/record`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-actor-role': 'admin' },
    body: JSON.stringify({ intentText: 'spoofed entry' }),
  });
  assert.equal(invalidAuditResponse.status, 400);

  const analystRefundResponse = await fetch(`${baseUrl}/api/payments/PAY-8942/refund`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-actor-role': 'ops_analyst' },
  });
  assert.equal(analystRefundResponse.status, 403);
  assert.equal(apiStore.getPayment('PAY-8942')?.status, 'failed');

  const adminRefundResponse = await fetch(`${baseUrl}/api/payments/PAY-8942/refund`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-actor-role': 'admin' },
  });
  assert.equal(adminRefundResponse.status, 200);
  const refund = (await adminRefundResponse.json()) as {
    payment: { status: string };
    snapshotId: string;
  };
  assert.equal(refund.payment.status, 'refunded');

  const rollbackResponse = await fetch(`${baseUrl}/api/rollback/${refund.snapshotId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-actor-role': 'admin' },
  });
  assert.equal(rollbackResponse.status, 200);
  assert.equal(apiStore.getPayment('PAY-8942')?.status, 'failed');
  assert.equal(apiStore.verifyAuditChain().valid, true);

  const unknownApiResponse = await fetch(`${baseUrl}/api/not-a-route`);
  assert.equal(unknownApiResponse.status, 404);
  assert.equal((await unknownApiResponse.json()).error, 'API_ROUTE_NOT_FOUND');
});
