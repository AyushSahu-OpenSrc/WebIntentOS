import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { SEED_PAYMENTS, SEED_PRODUCTS } from '../server/seed.ts';
import { computeAuditHash, WorkspaceStore } from '../server/store.ts';
import { WorkflowRunManager } from '../server/workflowRuns.ts';
import { createSessionToken } from '../server/auth.ts';
import { buildWorkflowPlan, interpretIntent } from '../shared/intentCompiler.ts';
import type { RoleId, UIStateContext, WorkflowPlan } from '../shared/types.ts';

process.env.NODE_ENV = 'test';
process.env.DEMO_AUTH_ENABLED = 'true';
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

function authHeaders(role: 'admin' | 'finance_lead' | 'ops_analyst' | 'viewer', extra: Record<string, string> = {}) {
  return {
    Cookie: `webintent_session=${createSessionToken(role)}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function makeRefundPlan(role: RoleId = 'admin') {
  const parsed = interpretIntent(
    'Find why payment PAY-8942 failed and refund it',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI({ activeView: 'payments' })
  );
  const plan = buildWorkflowPlan(parsed, role, defaultUI({ activeView: 'payments' }));
  plan.id = `wf-test-${randomUUID()}`;
  plan.steps = plan.steps.filter((step) =>
    step.actionKey === 'rbac.preflight' || step.actionKey === 'payments.refund'
  );
  plan.steps.forEach((step, index) => {
    step.order = index;
    if (step.actionKey === 'rbac.preflight') {
      step.params = {
        actorRole: role,
        checkedPermissions: plan.permissionSummary.checkedPermissions,
        deniedPermissions: plan.permissionSummary.deniedPermissions,
      };
    }
  });
  return plan;
}

function makeDiagnosisPlan(role: RoleId = 'ops_analyst'): WorkflowPlan {
  const parsed = interpretIntent(
    'Find why payment PAY-8942 failed',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI({ activeView: 'payments' })
  );
  const plan = buildWorkflowPlan(parsed, role, defaultUI({ activeView: 'payments' }));
  plan.id = `wf-test-${randomUUID()}`;
  plan.steps = plan.steps.filter((step) =>
    step.actionKey === 'rbac.preflight' || step.actionKey === 'payments.diagnose'
  );
  plan.steps.forEach((step, index) => {
    step.order = index;
    if (step.actionKey === 'rbac.preflight') {
      step.params = {
        actorRole: role,
        checkedPermissions: plan.permissionSummary.checkedPermissions,
        deniedPermissions: plan.permissionSummary.deniedPermissions,
      };
    }
  });
  return plan;
}

function makeReportPlan(): WorkflowPlan {
  const parsed = interpretIntent(
    'Prepare a report using last month data',
    SEED_PRODUCTS,
    SEED_PAYMENTS,
    defaultUI({ activeView: 'reports' })
  );
  const plan = buildWorkflowPlan(parsed, 'admin', defaultUI({ activeView: 'reports' }));
  plan.id = `wf-test-${randomUUID()}`;
  plan.steps = plan.steps.filter((step) =>
    step.actionKey === 'rbac.preflight' || step.actionKey === 'reports.generate'
  );
  plan.steps.forEach((step, index) => {
    step.order = index;
    if (step.actionKey === 'rbac.preflight') {
      step.params = {
        actorRole: 'admin',
        checkedPermissions: plan.permissionSummary.checkedPermissions,
        deniedPermissions: plan.permissionSummary.deniedPermissions,
      };
    }
  });
  return plan;
}

async function waitForRun(
  manager: WorkflowRunManager,
  runId: string,
  role: RoleId
) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const run = manager.get(runId, role);
    if (run?.status === 'awaiting_client') {
      const effect = run.uiEffects.find((item) => item.stepId === run.plan.steps[run.cursor]?.id);
      assert.ok(effect);
      manager.acknowledgeUi(runId, role, defaultUI(effect.patch));
    }
    if (run && ['success', 'recovered', 'blocked', 'failed', 'rolled_back', 'rejected', 'pending_approval'].includes(run.status)) {
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Workflow run ${runId} did not reach a terminal state.`);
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

test('WorkspaceStore enforces valid transitions and makes retries idempotent', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-idempotency-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    const first = store.mutatePaymentStatus(
      'PAY-8942',
      'refunded',
      'test refund',
      { operation: 'refund', key: 'admin:refund-key-123' }
    );
    const duplicate = store.mutatePaymentStatus(
      'PAY-8942',
      'refunded',
      'duplicate refund',
      { operation: 'refund', key: 'admin:refund-key-123' }
    );
    assert.equal(first.ok, true);
    assert.equal(duplicate.ok, true);
    assert.equal(duplicate.replayed, true);
    assert.equal(duplicate.snapshotId, first.snapshotId);
    assert.equal(store.getPayment('PAY-8942')?.status, 'refunded');

    const reused = store.mutatePaymentStatus(
      'PAY-8951',
      'refunded',
      'wrong payment',
      { operation: 'refund', key: 'admin:refund-key-123' }
    );
    assert.equal(reused.ok, false);
    assert.match(reused.error ?? '', /different payment/);
    assert.equal(store.mutatePaymentStatus('PAY-8942', 'succeeded', 'invalid retry').ok, false);
    const restartedStore = new WorkspaceStore(dataDirectory);
    const persistedReplay = restartedStore.mutatePaymentStatus(
      'PAY-8942',
      'refunded',
      'replayed after process restart',
      { operation: 'refund', key: 'admin:refund-key-123' }
    );
    assert.equal(persistedReplay.replayed, true);
    assert.equal(persistedReplay.snapshotId, first.snapshotId);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Payment state-transition matrix allows only explicitly supported moves', async (t) => {
  const states = ['failed', 'succeeded', 'flagged', 'refunded'] as const;
  const allowed: Record<(typeof states)[number], Set<(typeof states)[number]>> = {
    failed: new Set(['succeeded', 'flagged', 'refunded']),
    succeeded: new Set(['flagged', 'refunded']),
    flagged: new Set(['refunded']),
    refunded: new Set(),
  };

  for (const from of states) {
    for (const to of states) {
      await t.test(`${from} -> ${to}`, () => {
        const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-transition-'));
        try {
          const store = new WorkspaceStore(dataDirectory);
          if (from === 'succeeded') {
            store.mutatePaymentStatus('PAY-8942', 'succeeded', 'setup retry', {
              operation: 'retry',
              key: 'setup-retry-001',
            });
          } else if (from === 'flagged') {
            store.mutatePaymentStatus('PAY-8942', 'flagged', 'setup flag');
          } else if (from === 'refunded') {
            store.mutatePaymentStatus('PAY-8942', 'refunded', 'setup refund', {
              operation: 'refund',
              key: 'setup-refund-01',
            });
          }
          const result = store.mutatePaymentStatus('PAY-8942', to, `matrix ${from} -> ${to}`);
          assert.equal(result.ok, allowed[from].has(to));
          assert.equal(store.getPayment('PAY-8942')?.status, allowed[from].has(to) ? to : from);
        } finally {
          rmSync(dataDirectory, { recursive: true, force: true });
        }
      });
    }
  }
});

test('Workflow validation rejects unknown actions and untyped parameters', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-workflow-schema-'));
  try {
    const manager = new WorkflowRunManager(new WorkspaceStore(dataDirectory));
    const unknownAction = makeRefundPlan();
    const refundStep = unknownAction.steps.find((step) => step.actionKey === 'payments.refund');
    assert.ok(refundStep);
    (refundStep as { actionKey: string }).actionKey = 'payments.execute-arbitrary';
    assert.throws(() => manager.validate(unknownAction, 'admin'), /INVALID_WORKFLOW/);

    const unknownParameter = makeRefundPlan();
    const typedStep = unknownParameter.steps.find((step) => step.actionKey === 'payments.refund');
    assert.ok(typedStep);
    typedStep.params.unexpected = true;
    assert.throws(() => manager.validate(unknownParameter, 'admin'), /INVALID_WORKFLOW/);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Workflow validation enforces the 15-step ceiling and step/action compatibility', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-workflow-limits-'));
  try {
    const manager = new WorkflowRunManager(new WorkspaceStore(dataDirectory));
    const tooManySteps = makeRefundPlan();
    const seedStep = tooManySteps.steps[0]!;
    tooManySteps.steps = Array.from({ length: 16 }, (_, index) => ({
      ...structuredClone(seedStep),
      id: `${seedStep.id}-${index}`,
      order: index,
    }));
    assert.throws(() => manager.validate(tooManySteps, 'admin'), /INVALID_WORKFLOW/);

    const mismatchedKind = makeRefundPlan();
    const refundStep = mismatchedKind.steps.find((step) => step.actionKey === 'payments.refund');
    assert.ok(refundStep);
    refundStep.kind = 'navigate';
    assert.throws(() => manager.validate(mismatchedKind, 'admin'), /cannot use step kind/);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Workflow validation rejects role mismatch and only permits partial execution in safe mode', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-workflow-permissions-'));
  try {
    const manager = new WorkflowRunManager(new WorkspaceStore(dataDirectory));
    const analystPlan = makeRefundPlan('ops_analyst');
    assert.throws(() => manager.validate(analystPlan, 'admin'), /WORKFLOW_ACTOR_MISMATCH/);
    assert.throws(() => manager.validate(analystPlan, 'ops_analyst'), /PERMISSION_DENIED/);
    const safePlan = manager.validate(analystPlan, 'ops_analyst', true);
    assert.equal(safePlan.permissionSummary.allowed, false);
    assert.deepEqual(safePlan.permissionSummary.deniedPermissions, ['payments:refund']);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Workflow runs cannot start without validation and are isolated by actor', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-workflow-access-'));
  try {
    const manager = new WorkflowRunManager(new WorkspaceStore(dataDirectory));
    const plan = manager.validate(makeRefundPlan(), 'admin');
    assert.throws(() => manager.start(`missing-${plan.id}`, 'admin'), /WORKFLOW_NOT_VALIDATED/);
    const run = manager.start(plan.id, 'admin');
    assert.equal(manager.get(plan.id, 'viewer'), undefined);
    assert.equal(run.actorRole, 'admin');
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Approval requires permission, rejection is audited, and duplicate decisions are refused', () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-approval-policy-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    const manager = new WorkflowRunManager(store);
    const plan = manager.validate(makeRefundPlan(), 'admin');
    manager.start(plan.id, 'admin');
    assert.throws(() => manager.approve(plan.id, 'viewer', true), /PERMISSION_DENIED/);
    assert.equal(store.getPayment('PAY-8942')?.status, 'failed');

    const rejected = manager.approve(plan.id, 'admin', false);
    assert.equal(rejected.status, 'rejected');
    assert.equal(store.getPayment('PAY-8942')?.status, 'failed');
    assert.equal(store.verifyAuditChain().valid, true);
    assert.throws(() => manager.approve(plan.id, 'admin', true), /APPROVAL_NOT_PENDING/);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('A separately authorized approver can approve and observe a workflow run', async () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-approval-actor-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    const manager = new WorkflowRunManager(store);
    const plan = manager.validate(makeRefundPlan('finance_lead'), 'finance_lead');
    manager.start(plan.id, 'finance_lead');
    const approved = manager.approve(plan.id, 'admin', true);
    assert.equal(approved.lastApproverRole, 'admin');
    const completed = await waitForRun(manager, plan.id, 'admin');
    assert.equal(completed.status, 'success');
    assert.equal(store.getPayment('PAY-8942')?.status, 'refunded');
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('UI workflow steps require server acknowledgement of the requested state', async () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-ui-ack-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    const manager = new WorkflowRunManager(store);
    const parsed = interpretIntent(
      'Compare AeroDock Pro X4 and NovaSlate Compute S2',
      SEED_PRODUCTS,
      SEED_PAYMENTS,
      defaultUI()
    );
    const plan = buildWorkflowPlan(parsed, 'admin', defaultUI());
    plan.id = `wf-test-${randomUUID()}`;
    manager.validate(plan, 'admin');
    manager.start(plan.id, 'admin');
    let run = manager.get(plan.id, 'admin');
    for (let attempt = 0; attempt < 50 && run?.status !== 'awaiting_client'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      run = manager.get(plan.id, 'admin');
    }
    assert.equal(run?.status, 'awaiting_client');
    assert.throws(
      () => manager.acknowledgeUi(plan.id, 'admin', defaultUI()),
      /UI_STATE_MISMATCH/
    );
    const acknowledged = manager.acknowledgeUi(
      plan.id,
      'admin',
      defaultUI({ activeView: 'catalog' })
    );
    assert.equal(acknowledged.plan.steps[0]?.status, 'passed');
    const completed = await waitForRun(manager, plan.id, 'admin');
    assert.equal(completed.status, 'success');
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Server workflow auto-retries a transient 503 and fails a persistent 500', async () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-workflow-faults-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    const manager = new WorkflowRunManager(store);
    const transientPlan = manager.validate(makeDiagnosisPlan(), 'ops_analyst');
    store.setChaosMode('transient_503');
    manager.start(transientPlan.id, 'ops_analyst');
    const recovered = await waitForRun(manager, transientPlan.id, 'ops_analyst');
    assert.equal(recovered.status, 'recovered');
    assert.equal(recovered.plan.steps.find((step) => step.actionKey === 'payments.diagnose')?.status, 'recovered');

    store.setChaosMode('persistent_500');
    const persistentPlan = manager.validate(makeDiagnosisPlan(), 'ops_analyst');
    manager.start(persistentPlan.id, 'ops_analyst');
    const failed = await waitForRun(manager, persistentPlan.id, 'ops_analyst');
    assert.equal(failed.status, 'failed');
    assert.match(failed.error ?? '', /UPSTREAM_GATEWAY_DOWN/);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Verification drift fails report execution without persisting an unverified report', async () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-workflow-drift-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    const originalReportId = store.getState().reports[0]?.id;
    const manager = new WorkflowRunManager(store);
    const plan = manager.validate(makeReportPlan(), 'admin');
    store.setChaosMode('verification_drift');
    manager.start(plan.id, 'admin');
    const run = await waitForRun(manager, plan.id, 'admin');
    assert.equal(run.status, 'failed');
    assert.match(run.error ?? '', /post-condition drift/);
    assert.equal(store.getState().reports[0]?.id, originalReportId);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('Server saga rolls back an earlier mutation after post-condition drift', async () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'webintent-workflow-saga-'));
  try {
    const store = new WorkspaceStore(dataDirectory);
    const parsed = interpretIntent(
      'Flag payment PAY-8942 and prepare a report using last month data',
      SEED_PRODUCTS,
      SEED_PAYMENTS,
      defaultUI({ activeView: 'payments' })
    );
    const plan = buildWorkflowPlan(parsed, 'admin', defaultUI({ activeView: 'payments' }));
    plan.id = `wf-test-${randomUUID()}`;
    plan.steps = plan.steps.filter((step) =>
      ['rbac.preflight', 'payments.flag', 'reports.generate'].includes(step.actionKey)
    );
    plan.steps.forEach((step, index) => {
      step.order = index;
      if (step.actionKey === 'rbac.preflight') {
        step.params = {
          actorRole: 'admin',
          checkedPermissions: plan.permissionSummary.checkedPermissions,
          deniedPermissions: plan.permissionSummary.deniedPermissions,
        };
      }
    });
    const manager = new WorkflowRunManager(store);
    const validated = manager.validate(plan, 'admin');
    store.setChaosMode('verification_drift');
    manager.start(validated.id, 'admin');
    const run = await waitForRun(manager, validated.id, 'admin');
    assert.equal(run.status, 'rolled_back');
    assert.equal(store.getPayment('PAY-8942')?.status, 'failed');
    assert.equal(store.verifyAuditChain().valid, true);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
});

test('HTTP API authenticates with signed cookies and ignores forged role headers', async (t) => {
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

  const sessionResponse = await fetch(`${baseUrl}/api/auth/session`);
  assert.equal(sessionResponse.status, 200);
  assert.deepEqual(await sessionResponse.json(), {
    authenticated: false,
    demoLoginEnabled: true,
  });

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'demo-admin' }),
  });
  assert.equal(loginResponse.status, 200);
  assert.match(loginResponse.headers.get('set-cookie') ?? '', /HttpOnly/);
  assert.match(loginResponse.headers.get('set-cookie') ?? '', /SameSite=Strict/);

  const malformedResponse = await fetch(`${baseUrl}/api/intent/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(malformedResponse.status, 400);
  assert.equal((await malformedResponse.json()).error, 'INVALID_REQUEST_BODY');

  const unauthenticatedWorkspace = await fetch(`${baseUrl}/api/workspace`);
  assert.equal(unauthenticatedWorkspace.status, 401);

  for (const [path, body] of [
    ['/api/reset', undefined],
    ['/api/chaos', { mode: 'none' }],
    ['/api/audit/record', { summary: 'fake audit' }],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    assert.equal(response.status, 401, `${path} must require authentication`);
  }

  const deniedControls = await fetch(`${baseUrl}/api/reset`, {
    method: 'POST',
    headers: authHeaders('viewer'),
  });
  assert.equal(deniedControls.status, 403);

  const invalidCredentials = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
  });
  assert.equal(invalidCredentials.status, 401);

  const demoCookie = authHeaders('ops_analyst');
  const planResponse = await fetch(`${baseUrl}/api/intent/plan`, {
    method: 'POST',
    headers: demoCookie,
    body: JSON.stringify({
      input: 'Find why payment PAY-8942 failed',
      uiContext: defaultUI(),
    }),
  });
  assert.equal(planResponse.status, 200);
  assert.ok((await planResponse.json()).steps.length > 0);

  const invalidContextResponse = await fetch(`${baseUrl}/api/intent/plan`, {
    method: 'POST',
    headers: demoCookie,
    body: JSON.stringify({
      input: 'Compare these products',
      uiContext: defaultUI({ selectedProductIds: ['NOT-A-REAL-PRODUCT'] }),
    }),
  });
  assert.equal(invalidContextResponse.status, 400);
  assert.equal((await invalidContextResponse.json()).error, 'INVALID_UI_CONTEXT');

  const removedAuditEndpoint = await fetch(`${baseUrl}/api/audit/record`, {
    method: 'POST',
    headers: authHeaders('admin'),
    body: JSON.stringify({ intentText: 'spoofed entry' }),
  });
  assert.equal(removedAuditEndpoint.status, 404);

  const analystRefundResponse = await fetch(`${baseUrl}/api/payments/PAY-8942/refund`, {
    method: 'POST',
    headers: authHeaders('ops_analyst', { 'Idempotency-Key': 'analyst-key-001', 'x-actor-role': 'admin' }),
  });
  assert.equal(analystRefundResponse.status, 403);
  assert.equal(apiStore.getPayment('PAY-8942')?.status, 'failed');

  const adminRefundResponse = await fetch(`${baseUrl}/api/payments/PAY-8942/refund`, {
    method: 'POST',
    headers: authHeaders('admin', { 'Idempotency-Key': 'admin-key-0001' }),
  });
  assert.equal(adminRefundResponse.status, 409);
  assert.equal((await adminRefundResponse.json()).error, 'WORKFLOW_APPROVAL_REQUIRED');
  assert.equal(apiStore.getPayment('PAY-8942')?.status, 'failed');

  const tooLargePlan = await fetch(`${baseUrl}/api/workflows/validate`, {
    method: 'POST',
    headers: authHeaders('admin'),
    body: JSON.stringify({ plan: { rawInput: 'x'.repeat(20_000) } }),
  });
  assert.equal(tooLargePlan.status, 413);

  const validPlan = makeRefundPlan('admin');
  const invalidPlan = structuredClone(validPlan);
  invalidPlan.steps.find((step) => step.actionKey === 'payments.refund')!.requiredPermission = 'catalog:read';
  const invalidPlanResponse = await fetch(`${baseUrl}/api/workflows/validate`, {
    method: 'POST',
    headers: authHeaders('admin'),
    body: JSON.stringify({ plan: invalidPlan }),
  });
  assert.equal(invalidPlanResponse.status, 400);

  const unknownEntityPlan = structuredClone(validPlan);
  unknownEntityPlan.steps.find((step) => step.actionKey === 'payments.refund')!.params.paymentId = 'PAY-0000';
  const unknownEntityResponse = await fetch(`${baseUrl}/api/workflows/validate`, {
    method: 'POST',
    headers: authHeaders('admin'),
    body: JSON.stringify({ plan: unknownEntityPlan }),
  });
  assert.equal(unknownEntityResponse.status, 400);

  const validation = await fetch(`${baseUrl}/api/workflows/validate`, {
    method: 'POST',
    headers: authHeaders('admin'),
    body: JSON.stringify({ plan: validPlan }),
  });
  assert.equal(validation.status, 200);
  const { plan: validatedPlan } = await validation.json() as { plan: typeof validPlan };
  const start = await fetch(`${baseUrl}/api/workflows/${validatedPlan.id}/run`, {
    method: 'POST',
    headers: authHeaders('admin'),
  });
  assert.equal(start.status, 202);
  const pending = await start.json() as { run: { status: string; pendingApproval?: { preview: { before: Record<string, unknown>; after: Record<string, unknown> } } } };
  assert.equal(pending.run.status, 'pending_approval');
  assert.equal(pending.run.pendingApproval?.preview.before.status, 'failed');
  assert.equal(pending.run.pendingApproval?.preview.after.status, 'refunded');
  assert.equal(apiStore.getPayment('PAY-8942')?.status, 'failed');

  const approval = await fetch(`${baseUrl}/api/workflows/${validatedPlan.id}/approve`, {
    method: 'POST',
    headers: authHeaders('admin'),
  });
  assert.equal(approval.status, 200);
  assert.equal(apiStore.getPayment('PAY-8942')?.status, 'refunded');
  assert.equal(apiStore.verifyAuditChain().valid, true);
  const duplicateApproval = await fetch(`${baseUrl}/api/workflows/${validatedPlan.id}/approve`, {
    method: 'POST',
    headers: authHeaders('admin'),
  });
  assert.equal(duplicateApproval.status, 409);

  apiStore.resetToSeed();
  const rejectPlan = makeRefundPlan('admin');
  const rejectValidation = await fetch(`${baseUrl}/api/workflows/validate`, {
    method: 'POST',
    headers: authHeaders('admin'),
    body: JSON.stringify({ plan: rejectPlan }),
  });
  assert.equal(rejectValidation.status, 200);
  await fetch(`${baseUrl}/api/workflows/${rejectPlan.id}/run`, {
    method: 'POST',
    headers: authHeaders('admin'),
  });
  const rejectResponse = await fetch(`${baseUrl}/api/workflows/${rejectPlan.id}/reject`, {
    method: 'POST',
    headers: authHeaders('admin'),
  });
  assert.equal(rejectResponse.status, 200);
  assert.equal(apiStore.getPayment('PAY-8942')?.status, 'failed');
  assert.equal((await rejectResponse.json()).run.status, 'rejected');

  const analystPlan = makeRefundPlan('finance_lead');
  const forgedRolePlan = await fetch(`${baseUrl}/api/workflows/validate`, {
    method: 'POST',
    headers: authHeaders('admin'),
    body: JSON.stringify({ plan: analystPlan }),
  });
  assert.equal(forgedRolePlan.status, 400);

  process.env.DEMO_AUTH_ENABLED = 'false';
  const disabledQuickLogin = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'admin' }),
  });
  assert.equal(disabledQuickLogin.status, 404);
  process.env.DEMO_AUTH_ENABLED = 'true';

  const unknownApiResponse = await fetch(`${baseUrl}/api/not-a-route`, {
    headers: authHeaders('admin'),
  });
  assert.equal(unknownApiResponse.status, 404);
  assert.equal((await unknownApiResponse.json()).error, 'API_ROUTE_NOT_FOUND');
});
