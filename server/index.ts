import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatINR } from '../shared/format.ts';
import { buildWorkflowPlan, interpretIntent } from '../shared/intentCompiler.ts';
import { ACTORS, hasPermission } from '../shared/rbac.ts';
import type {
  ChaosMode,
  Payment,
  Permission,
  ReportPeriod,
  RoleId,
  UIStateContext,
} from '../shared/types.ts';
import { WorkspaceStore } from './store.ts';

export const app = express();
export const store = new WorkspaceStore();
const PORT = Number(process.env.PORT ?? 3001);

app.use(express.json({ limit: '32kb' }));

const REPORT_PERIODS: ReportPeriod[] = ['last_month', 'this_month', 'last_7_days', 'all_time'];
const APP_VIEWS = ['overview', 'catalog', 'payments', 'reports', 'audit'] as const;
const PRODUCT_CATEGORIES = ['Compute', 'Networking', 'Security', 'Analytics', 'Storage'] as const;
const PAYMENT_STATUSES = ['succeeded', 'failed', 'refunded', 'flagged'] as const;
const CHAOS_MODES: ChaosMode[] = ['none', 'transient_503', 'persistent_500', 'verification_drift'];
const PERMISSIONS: Permission[] = [
  'catalog:read',
  'catalog:compare',
  'payments:read',
  'payments:diagnose',
  'payments:flag',
  'payments:retry',
  'payments:refund',
  'reports:generate',
  'reports:export',
  'audit:read',
  'system:rollback',
];

function isReportPeriod(value: unknown): value is ReportPeriod {
  return typeof value === 'string' && REPORT_PERIODS.some((period) => period === value);
}

function isChaosMode(value: unknown): value is ChaosMode {
  return typeof value === 'string' && CHAOS_MODES.some((mode) => mode === value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isUIStateContext(value: unknown): value is UIStateContext {
  if (typeof value !== 'object' || value === null) return false;
  const context = value as Record<string, unknown>;
  return (
    APP_VIEWS.some((view) => view === context.activeView) &&
    Array.isArray(context.selectedProductIds) &&
    context.selectedProductIds.length <= 4 &&
    context.selectedProductIds.every((id) => typeof id === 'string') &&
    Array.isArray(context.comparedProductIds) &&
    context.comparedProductIds.length <= 4 &&
    context.comparedProductIds.every((id) => typeof id === 'string') &&
    (context.catalogCategoryFilter === 'all' ||
      PRODUCT_CATEGORIES.some((category) => category === context.catalogCategoryFilter)) &&
    (context.catalogMaxPrice === null ||
      (typeof context.catalogMaxPrice === 'number' &&
        Number.isFinite(context.catalogMaxPrice) &&
        context.catalogMaxPrice >= 0)) &&
    (context.paymentsStatusFilter === 'all' ||
      PAYMENT_STATUSES.some((status) => status === context.paymentsStatusFilter)) &&
    isReportPeriod(context.paymentsPeriodFilter) &&
    (context.paymentsMinAmount === null ||
      (typeof context.paymentsMinAmount === 'number' &&
        Number.isFinite(context.paymentsMinAmount) &&
        context.paymentsMinAmount >= 0)) &&
    (context.activePaymentId === null || typeof context.activePaymentId === 'string') &&
    isReportPeriod(context.reportPeriod)
  );
}

function getActorRole(req: Request): RoleId {
  const header = String(req.header('x-actor-role') ?? 'ops_analyst').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(ACTORS, header)) {
    return header as RoleId;
  }
  return 'ops_analyst';
}

function requirePerm(permission: Permission, intentLabel: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const role = getActorRole(req);
    if (!hasPermission(role, permission)) {
      const entry = store.appendAudit({
        actorRole: role,
        intentText: intentLabel,
        actionType: 'permission_denied',
        summary: `Server RBAC Gate denied "${permission}" for role ${role} on ${req.method} ${req.path}.`,
        status: 'blocked',
        permissionsChecked: [permission],
        stateDiff: { before: {}, after: {} },
        durationMs: 4,
        replayable: false,
      });

      res.status(403).json({
        error: 'PERMISSION_DENIED',
        requiredPermission: permission,
        actorRole: role,
        message: `Role "${ACTORS[role].title}" does not hold required permission "${permission}".`,
        auditEntry: entry,
      });
      return;
    }
    next();
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'WebIntentOS API', timestamp: new Date().toISOString() });
});

app.get('/api/workspace', (_req, res) => {
  res.json(store.getState());
});

app.post('/api/intent/plan', (req, res) => {
  const input: unknown = req.body?.input;
  const uiContext: unknown = req.body?.uiContext;
  if (typeof input !== 'string' || input.trim().length === 0 || input.length > 500) {
    res.status(400).json({
      error: 'INVALID_INTENT',
      message: 'Intent must be a non-empty string of at most 500 characters.',
    });
    return;
  }
  if (!isUIStateContext(uiContext)) {
    res.status(400).json({
      error: 'INVALID_UI_CONTEXT',
      message: 'The current application state is missing or malformed.',
    });
    return;
  }
  const role = getActorRole(req);
  const state = store.getState();
  const knownProductIds = new Set(state.products.map((product) => product.id));
  const knownPaymentIds = new Set(state.payments.map((payment) => payment.id));
  if (
    !uiContext.selectedProductIds.every((id) => knownProductIds.has(id)) ||
    !uiContext.comparedProductIds.every((id) => knownProductIds.has(id)) ||
    (uiContext.activePaymentId !== null && !knownPaymentIds.has(uiContext.activePaymentId))
  ) {
    res.status(400).json({
      error: 'INVALID_UI_CONTEXT',
      message: 'The current application state contains unknown product or payment IDs.',
    });
    return;
  }
  const parsed = interpretIntent(input, state.products, state.payments, uiContext);
  const plan = buildWorkflowPlan(parsed, role, uiContext);
  res.json(plan);
});

app.post(
  '/api/payments/:id/diagnose',
  requirePerm('payments:diagnose', 'Payment Root-Cause Forensics'),
  (req, res) => {
    const paymentId = String(req.params.id);
    const chaos = store.shouldInjectChaos(`diagnose:${paymentId}`);
    if (chaos.fail) {
      res.status(chaos.status).json({ error: chaos.code, message: chaos.message });
      return;
    }

    const payment = store.getPayment(paymentId);
    if (!payment) {
      res.status(404).json({ error: 'NOT_FOUND', message: `Payment ${paymentId} not found.` });
      return;
    }

    res.json({
      payment,
      diagnosis: {
        paymentId: payment.id,
        status: payment.status,
        failureCode: payment.failureCode ?? 'none',
        rootCause: payment.rootCause ?? 'Transaction settled with no gateway errors.',
        recommendation: payment.recommendation ?? 'No remediation required.',
        retryable: payment.retryable,
        refundable: payment.refundable,
        hops: payment.hops,
      },
    });
  }
);

app.post(
  '/api/payments/:id/retry',
  requirePerm('payments:retry', 'Reprocess Failed Payment'),
  (req, res) => {
    const paymentId = String(req.params.id);
    const role = getActorRole(req);
    const chaos = store.shouldInjectChaos(`retry:${paymentId}`);
    if (chaos.fail) {
      res.status(chaos.status).json({ error: chaos.code, message: chaos.message });
      return;
    }

    const existing = store.getPayment(paymentId);
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: `Payment ${paymentId} not found.` });
      return;
    }
    if (!existing.retryable) {
      res.status(409).json({
        error: 'NOT_RETRYABLE',
        message: `Payment ${paymentId} (${existing.failureCode ?? existing.status}) is not eligible for retry.`,
      });
      return;
    }

    const snapshotId = store.createSnapshot();
    const result = store.mutatePaymentStatus(
      paymentId,
      'succeeded',
      `Reprocessed via backup acquirer by ${ACTORS[role].name}`
    );

    res.json({
      payment: result.after,
      snapshotId,
      before: { status: result.before?.status },
      after: { status: result.after?.status },
    });
  }
);

app.post(
  '/api/payments/:id/refund',
  requirePerm('payments:refund', 'Issue Payment Refund'),
  (req, res) => {
    const paymentId = String(req.params.id);
    const role = getActorRole(req);
    const actor = ACTORS[role];

    const existing = store.getPayment(paymentId);
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: `Payment ${paymentId} not found.` });
      return;
    }

    if (existing.amount > actor.maxRefundAmount) {
      const entry = store.appendAudit({
        actorRole: role,
        intentText: `Refund ${paymentId} (${formatINR(existing.amount)})`,
        actionType: 'permission_denied',
        summary: `Refund amount ${formatINR(existing.amount)} exceeds ${actor.title} limit (${formatINR(actor.maxRefundAmount)}).`,
        status: 'blocked',
        permissionsChecked: ['payments:refund'],
        stateDiff: { before: { status: existing.status }, after: { status: existing.status } },
        durationMs: 6,
        replayable: false,
      });
      res.status(403).json({
        error: 'REFUND_LIMIT_EXCEEDED',
        message: `Refund of ${formatINR(existing.amount)} exceeds role limit of ${formatINR(actor.maxRefundAmount)}. Escalate to Admin.`,
        auditEntry: entry,
      });
      return;
    }

    const chaos = store.shouldInjectChaos(`refund:${paymentId}`);
    if (chaos.fail) {
      res.status(chaos.status).json({ error: chaos.code, message: chaos.message });
      return;
    }

    if (!existing.refundable) {
      res.status(409).json({
        error: 'NOT_REFUNDABLE',
        message: `Payment ${paymentId} is currently "${existing.status}" and cannot be refunded.`,
      });
      return;
    }

    const snapshotId = store.createSnapshot();
    const result = store.mutatePaymentStatus(
      paymentId,
      'refunded',
      `Refund issued by ${actor.name} (${role})`
    );

    res.json({
      payment: result.after,
      snapshotId,
      before: { status: result.before?.status },
      after: { status: result.after?.status },
    });
  }
);

app.post(
  '/api/payments/flag',
  requirePerm('payments:flag', 'Flag Payments for Review'),
  (req, res) => {
    const paymentIds: unknown = req.body?.paymentIds;
    if (
      paymentIds !== undefined &&
      (!isStringArray(paymentIds) ||
        paymentIds.length > 50 ||
        paymentIds.some((id) => id.length === 0))
    ) {
      res.status(400).json({
        error: 'INVALID_PAYMENT_IDS',
        message: 'paymentIds must be an array of at most 50 non-empty payment IDs.',
      });
      return;
    }
    const role = getActorRole(req);
    const chaos = store.shouldInjectChaos('flag');
    if (chaos.fail) {
      res.status(chaos.status).json({ error: chaos.code, message: chaos.message });
      return;
    }

    const ids =
      isStringArray(paymentIds) && paymentIds.length > 0
        ? paymentIds
        : store
            .getState()
            .payments.filter((p) => p.status === 'failed')
            .map((p) => p.id);

    const missingIds = ids.filter((id) => !store.getPayment(id));
    if (missingIds.length > 0) {
      res.status(404).json({
        error: 'PAYMENTS_NOT_FOUND',
        message: `Unknown payment ID(s): ${missingIds.join(', ')}.`,
      });
      return;
    }

    const snapshotId = store.createSnapshot();
    const updated: Payment[] = [];
    for (const id of ids) {
      const resMut = store.mutatePaymentStatus(id, 'flagged', `Flagged for risk review by ${ACTORS[role].name}`);
      if (resMut.ok && resMut.after) {
        updated.push(resMut.after);
      }
    }

    res.json({ updated, snapshotId });
  }
);

app.post(
  '/api/reports/generate',
  requirePerm('reports:generate', 'Compile Financial Report'),
  (req, res) => {
    const { period } = req.body as { period?: ReportPeriod };
    const role = getActorRole(req);
    const targetPeriod: ReportPeriod = period ?? 'last_month';
    if (!isReportPeriod(targetPeriod)) {
      res.status(400).json({
        error: 'INVALID_REPORT_PERIOD',
        message: `Report period must be one of: ${REPORT_PERIODS.join(', ')}.`,
      });
      return;
    }

    const chaos = store.shouldInjectChaos(`report:${targetPeriod}`);
    if (chaos.fail) {
      res.status(chaos.status).json({ error: chaos.code, message: chaos.message });
      return;
    }

    if (store.getChaosMode() === 'verification_drift') {
      const report = store.buildReportFromPayments(
        store.getState().payments,
        targetPeriod,
        ACTORS[role].name
      );
      res.json({
        report: {
          ...report,
          transactionCount: report.transactionCount - 1,
        },
        simulatedDrift: true,
      });
      return;
    }

    const report = store.generateAndStoreReport(targetPeriod, role);
    res.json({ report });
  }
);

app.get(
  '/api/reports/:period/export',
  requirePerm('reports:export', 'Export Financial Report'),
  (req, res) => {
    const period = req.params.period;
    const format = String(req.query.format ?? 'csv').toLowerCase();
    if (!isReportPeriod(period)) {
      res.status(400).json({
        error: 'INVALID_REPORT_PERIOD',
        message: `Report period must be one of: ${REPORT_PERIODS.join(', ')}.`,
      });
      return;
    }
    if (format !== 'csv' && format !== 'json') {
      res.status(400).json({
        error: 'INVALID_EXPORT_FORMAT',
        message: 'Export format must be csv or json.',
      });
      return;
    }
    const role = getActorRole(req);
    const report = store.generateAndStoreReport(period, role);

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="nexusops-report-${period}.json"`
      );
      res.send(JSON.stringify(report, null, 2));
      return;
    }

    const headers = ['PaymentID', 'OrderID', 'Date', 'Customer', 'Tier', 'AmountINR', 'Status', 'Gateway', 'FailureCode'];
    const lines = report.rows.map((r) =>
      [
        r.id,
        r.orderId,
        r.date,
        `"${r.customer.replace(/"/g, '""')}"`,
        r.customerTier,
        r.amount,
        r.status,
        `"${r.gateway}"`,
        r.failureCode ?? '',
      ].join(',')
    );
    const csv = [headers.join(','), ...lines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="nexusops-report-${period}.csv"`
    );
    res.send(csv);
  }
);

app.post('/api/audit/record', (req, res) => {
  const role = getActorRole(req);
  const body: unknown = req.body;
  const actionTypes = [
    'intent_workflow',
    'permission_denied',
    'failure_recovery',
    'manual_action',
    'rollback',
  ] as const;
  const statuses = ['success', 'blocked', 'recovered', 'rolled_back', 'failed'] as const;
  const record =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : undefined;
  if (
    !record ||
    typeof record.intentText !== 'string' ||
    record.intentText.length > 500 ||
    !actionTypes.some((type) => type === record.actionType) ||
    typeof record.summary !== 'string' ||
    record.summary.length > 2000 ||
    !statuses.some((status) => status === record.status) ||
    !isStringArray(record.permissionsChecked) ||
    !record.permissionsChecked.every((permission) =>
      PERMISSIONS.some((allowedPermission) => allowedPermission === permission)
    ) ||
    typeof record.stateDiff !== 'object' ||
    record.stateDiff === null ||
    typeof record.durationMs !== 'number' ||
    !Number.isFinite(record.durationMs) ||
    record.durationMs < 0 ||
    typeof record.replayable !== 'boolean' ||
    (record.workflowId !== undefined && typeof record.workflowId !== 'string') ||
    (record.snapshotId !== undefined && typeof record.snapshotId !== 'string')
  ) {
    res.status(400).json({
      error: 'INVALID_AUDIT_ENTRY',
      message: 'Audit entry is missing required fields or contains invalid values.',
    });
    return;
  }
  const auditEntry = record as {
    workflowId?: string;
    intentText: string;
    actionType: 'intent_workflow' | 'permission_denied' | 'failure_recovery' | 'manual_action' | 'rollback';
    summary: string;
    status: 'success' | 'blocked' | 'recovered' | 'rolled_back' | 'failed';
    permissionsChecked: Permission[];
    stateDiff: { before: Record<string, unknown>; after: Record<string, unknown> };
    durationMs: number;
    replayable: boolean;
    snapshotId?: string;
  };
  const entry = store.appendAudit({
    actorRole: role,
    ...auditEntry,
  });
  res.json({ entry, auditChainValid: store.verifyAuditChain().valid });
});

app.get('/api/audit/verify', requirePerm('audit:read', 'Verify Audit Chain'), (_req, res) => {
  const verification = store.verifyAuditChain();
  res.json(verification);
});

app.post(
  '/api/rollback/:snapshotId',
  requirePerm('system:rollback', 'Rollback Workflow Snapshot'),
  (req, res) => {
    const role = getActorRole(req);
    const result = store.restoreSnapshot(String(req.params.snapshotId), role);
    if (!result.restored) {
      res.status(404).json({ error: 'SNAPSHOT_MISSING', message: result.error });
      return;
    }
    res.json({ ok: true, workspace: store.getState() });
  }
);

app.post('/api/chaos', (req, res) => {
  const mode: unknown = req.body?.mode ?? 'none';
  if (!isChaosMode(mode)) {
    res.status(400).json({
      error: 'INVALID_CHAOS_MODE',
      message: `Chaos mode must be one of: ${CHAOS_MODES.join(', ')}.`,
    });
    return;
  }
  const updated = store.setChaosMode(mode);
  res.json({ chaosMode: updated });
});

app.post('/api/reset', (_req, res) => {
  store.resetToSeed();
  res.json({ ok: true, workspace: store.getState() });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API_ROUTE_NOT_FOUND', message: 'API route not found.' });
});

app.use(
  (error: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const status = error.status === 400 ? 400 : 500;
    if (status === 500) {
      console.error('Unhandled API error:', error);
    }
    res.status(status).json({
      error: status === 400 ? 'INVALID_REQUEST_BODY' : 'INTERNAL_SERVER_ERROR',
      message:
        status === 400
          ? 'Request body must be valid JSON and within the supported size limit.'
          : 'The server could not complete the request.',
    });
  }
);

// Serve built production frontend when dist/ exists
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WebIntentOS API server running on port ${PORT}`);
  });
}
