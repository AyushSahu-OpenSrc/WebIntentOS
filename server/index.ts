import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearSessionCookie,
  getAuthenticatedRole,
  getSessionRole,
  isDemoAuthEnabled,
  requireAuth,
  setSessionCookie,
  verifyRolePassword,
} from './auth.ts';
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
import { RETRY_APPROVAL_THRESHOLD_INR, WorkflowRunManager } from './workflowRuns.ts';

export const app = express();
app.set('trust proxy', 1);
export const store = new WorkspaceStore();
const workflowRuns = new WorkflowRunManager(store);
const PORT = Number(process.env.PORT ?? 3001);

const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const mutationLimiter = rateLimit({
  windowMs: 60_000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'RATE_LIMITED', message: 'Too many changes; wait and try again.' },
});

app.use(helmet());
app.use((req, res, next) => {
  const configuredOrigins = (process.env.WEBINTENT_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const localOrigins =
    process.env.NODE_ENV === 'production'
      ? []
      : ['http://localhost:5173', 'http://127.0.0.1:5173'];
  const origin = req.header('origin');
  const forwardedProto = req.header('x-forwarded-proto')?.split(',')[0];
  const sameOrigin =
    origin === `${forwardedProto ?? req.protocol}://${req.get('host')}` ||
    (forwardedProto === 'https' && origin === `https://${req.get('host')}`);
  if (origin && (sameOrigin || [...configuredOrigins, ...localOrigins].includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Idempotency-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.vary('Origin');
  } else if (origin) {
    res.status(403).json({ error: 'ORIGIN_NOT_ALLOWED', message: 'Request origin is not allowed.' });
    return;
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(origin ? 204 : 403);
    return;
  }
  next();
});
app.use(express.json({ limit: '16kb' }));
app.use('/api', apiLimiter);
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    mutationLimiter(req, res, next);
    return;
  }
  next();
});

const REPORT_PERIODS: ReportPeriod[] = ['last_month', 'this_month', 'last_7_days', 'all_time'];
const APP_VIEWS = ['overview', 'catalog', 'payments', 'reports', 'audit'] as const;
const PRODUCT_CATEGORIES = ['Compute', 'Networking', 'Security', 'Analytics', 'Storage'] as const;
const PAYMENT_STATUSES = ['succeeded', 'failed', 'refunded', 'flagged'] as const;
const CHAOS_MODES: ChaosMode[] = ['none', 'transient_503', 'persistent_500', 'verification_drift'];
function isReportPeriod(value: unknown): value is ReportPeriod {
  return typeof value === 'string' && REPORT_PERIODS.some((period) => period === value);
}

function isChaosMode(value: unknown): value is ChaosMode {
  return typeof value === 'string' && CHAOS_MODES.some((mode) => mode === value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function getIdempotencyKey(req: Request, res: Response): string | undefined {
  const key = req.header('idempotency-key');
  if (!key || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
    res.status(400).json({
      error: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Provide an Idempotency-Key header with 8 to 128 safe characters.',
    });
    return undefined;
  }
  return key;
}

function respondWithMutation(
  res: Response,
  result: { ok: boolean; before?: Payment; after?: Payment; error?: string; snapshotId?: string; replayed?: boolean }
): void {
  if (!result.ok || !result.after) {
    res.status(409).json({
      error: 'INVALID_PAYMENT_TRANSITION',
      message: result.error ?? 'Payment state transition was rejected.',
    });
    return;
  }
  res.json({
    payment: result.after,
    snapshotId: result.snapshotId,
    before: { status: result.before?.status },
    after: { status: result.after.status },
    replayed: result.replayed ?? false,
  });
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

function requirePerm(permission: Permission, intentLabel: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const role = getAuthenticatedRole(req);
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

app.get('/api/auth/session', (req, res) => {
  const role = getSessionRole(req);
  res.json({
    authenticated: Boolean(role),
    role,
    demoLoginEnabled: isDemoAuthEnabled(),
  });
});

app.post('/api/auth/login', (req, res) => {
  const username: unknown = req.body?.username;
  const password: unknown = req.body?.password;
  if (
    typeof username !== 'string' ||
    !Object.prototype.hasOwnProperty.call(ACTORS, username) ||
    typeof password !== 'string' ||
    password.length < 1 ||
    password.length > 200 ||
    !verifyRolePassword(username as RoleId, password)
  ) {
    res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Username or password is incorrect.' });
    return;
  }
  const role = username as RoleId;
  setSessionCookie(res, role);
  res.json({ authenticated: true, role });
});

app.post('/api/auth/demo-login', (req, res) => {
  if (!isDemoAuthEnabled()) {
    res.status(404).json({ error: 'DEMO_LOGIN_DISABLED', message: 'Demo quick-login is disabled.' });
    return;
  }
  const role: unknown = req.body?.role;
  if (typeof role !== 'string' || !Object.prototype.hasOwnProperty.call(ACTORS, role)) {
    res.status(400).json({ error: 'INVALID_ROLE', message: 'Choose a valid seeded demo role.' });
    return;
  }
  setSessionCookie(res, role as RoleId);
  res.json({ authenticated: true, role });
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ authenticated: false });
});

app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/')) {
    next();
    return;
  }
  requireAuth(req, res, next);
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
  const role = getAuthenticatedRole(req);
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

app.post('/api/workflows/validate', (req, res) => {
  const role = getAuthenticatedRole(req);
  try {
    const plan = workflowRuns.validate(req.body?.plan, role, req.body?.safeOnly === true);
    res.json({ plan });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Workflow validation failed.';
    const permissionDenied = message.startsWith('PERMISSION_DENIED:');
    res.status(permissionDenied ? 403 : 400).json({
      error: message.split(':', 1)[0] ?? 'INVALID_WORKFLOW',
      message: message.replace(/^[A-Z_]+:\s*/, ''),
    });
  }
});

app.post('/api/workflows/:id/run', (req, res) => {
  try {
    res.status(202).json({ run: workflowRuns.start(String(req.params.id), getAuthenticatedRole(req)) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to start workflow.';
    res.status(message.startsWith('WORKFLOW_NOT_FOUND') ? 404 : 409).json({
      error: message.split(':', 1)[0] ?? 'WORKFLOW_START_FAILED',
      message: message.replace(/^[A-Z_]+:\s*/, ''),
    });
  }
});

app.get('/api/workflows/:id', (req, res) => {
  const run = workflowRuns.get(String(req.params.id), getAuthenticatedRole(req));
  if (!run) {
    res.status(404).json({ error: 'WORKFLOW_NOT_FOUND', message: 'Workflow run was not found.' });
    return;
  }
  res.json({ run });
});

app.post('/api/workflows/:id/ack', (req, res) => {
  try {
    const run = workflowRuns.acknowledgeUi(
      String(req.params.id),
      getAuthenticatedRole(req),
      req.body?.uiState
    );
    res.json({ run });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Workflow acknowledgement failed.';
    res.status(400).json({
      error: message.split(':', 1)[0] ?? 'INVALID_WORKFLOW_ACK',
      message: message.replace(/^[A-Z_]+:\s*/, ''),
    });
  }
});

app.post('/api/workflows/:id/approve', (req, res) => {
  try {
    res.json({ run: workflowRuns.approve(String(req.params.id), getAuthenticatedRole(req), true) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Approval failed.';
    res.status(message.startsWith('PERMISSION_DENIED') ? 403 : 409).json({
      error: message.split(':', 1)[0] ?? 'APPROVAL_FAILED',
      message: message.replace(/^[A-Z_]+:\s*/, ''),
    });
  }
});

app.post('/api/workflows/:id/reject', (req, res) => {
  try {
    res.json({ run: workflowRuns.approve(String(req.params.id), getAuthenticatedRole(req), false) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Rejection failed.';
    res.status(message.startsWith('PERMISSION_DENIED') ? 403 : 409).json({
      error: message.split(':', 1)[0] ?? 'REJECTION_FAILED',
      message: message.replace(/^[A-Z_]+:\s*/, ''),
    });
  }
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

    store.appendAudit({
      actorRole: getAuthenticatedRole(req),
      intentText: `Diagnose ${paymentId}`,
      actionType: 'manual_action',
      summary: `Retrieved root-cause diagnosis for ${paymentId}.`,
      status: 'success',
      permissionsChecked: ['payments:diagnose'],
      stateDiff: { before: { paymentId }, after: { diagnosisAvailable: true } },
      durationMs: 0,
      replayable: false,
    });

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
    const role = getAuthenticatedRole(req);
    const rawKey = getIdempotencyKey(req, res);
    if (!rawKey) return;
    const key = `${role}:${rawKey}`;
    const existing = store.getPayment(paymentId);
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: `Payment ${paymentId} not found.` });
      return;
    }
    const cached = store.getIdempotentMutation('retry', key, paymentId);
    if (cached.found) {
      if (cached.conflict) {
        res.status(409).json({ error: 'IDEMPOTENCY_KEY_REUSED', message: 'This idempotency key belongs to another payment.' });
        return;
      }
      respondWithMutation(res, { ...cached.result, snapshotId: cached.snapshotId, replayed: true });
      return;
    }

    const chaos = store.shouldInjectChaos(`retry:${paymentId}`);
    if (chaos.fail) {
      res.status(chaos.status).json({ error: chaos.code, message: chaos.message });
      return;
    }

    if (!existing.retryable) {
      res.status(409).json({
        error: 'NOT_RETRYABLE',
        message: `Payment ${paymentId} (${existing.failureCode ?? existing.status}) is not eligible for retry.`,
      });
      return;
    }
    if (existing.amount >= RETRY_APPROVAL_THRESHOLD_INR) {
      store.appendAudit({
        actorRole: role,
        intentText: `Retry ${paymentId}`,
        actionType: 'permission_denied',
        summary: 'Direct retry was blocked because this amount requires an approved workflow.',
        status: 'blocked',
        permissionsChecked: ['payments:retry'],
        stateDiff: { before: { status: existing.status }, after: { status: existing.status } },
        durationMs: 0,
        replayable: false,
      });
      res.status(409).json({
        error: 'APPROVAL_REQUIRED',
        message: `Retrying payments of ${formatINR(RETRY_APPROVAL_THRESHOLD_INR)} or more requires a server-owned workflow and approval.`,
      });
      return;
    }

    const result = store.mutatePaymentStatus(
      paymentId,
      'succeeded',
      `Reprocessed via backup acquirer by ${ACTORS[role].name}`,
      { operation: 'retry', key }
    );
    if (result.ok && result.after && result.before) {
      store.appendAudit({
        actorRole: role,
        intentText: `Retry ${paymentId}`,
        actionType: 'manual_action',
        summary: `Reprocessed payment ${paymentId}.`,
        status: 'success',
        permissionsChecked: ['payments:retry'],
        stateDiff: { before: { status: result.before.status }, after: { status: result.after.status } },
        durationMs: 0,
        replayable: false,
        snapshotId: result.snapshotId,
      });
    }
    respondWithMutation(res, result);
  }
);

app.post(
  '/api/payments/:id/refund',
  requirePerm('payments:refund', 'Issue Payment Refund'),
  (req, res) => {
    if (!getIdempotencyKey(req, res)) return;
    const role = getAuthenticatedRole(req);
    const paymentId = String(req.params.id);
    const payment = store.getPayment(paymentId);
    store.appendAudit({
      actorRole: role,
      intentText: `Direct refund request for ${paymentId}`,
      actionType: 'permission_denied',
      summary: 'Direct refund route blocked; submit an approved server-owned workflow.',
      status: 'blocked',
      permissionsChecked: ['payments:refund'],
      stateDiff: {
        before: { status: payment?.status ?? 'unknown' },
        after: { status: payment?.status ?? 'unknown' },
      },
      durationMs: 0,
      replayable: false,
    });
    res.status(409).json({
      error: 'WORKFLOW_APPROVAL_REQUIRED',
      message: 'Refunds must be submitted as a server-owned workflow so approval and audit checks cannot be skipped.',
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
    const role = getAuthenticatedRole(req);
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

    const invalidTransition = ids.find((id) => !store.getPayment(id)?.status ||
      store.getPayment(id)?.status === 'refunded');
    if (invalidTransition) {
      res.status(409).json({
        error: 'INVALID_PAYMENT_TRANSITION',
        message: `Payment ${invalidTransition} cannot be flagged from its current state.`,
      });
      return;
    }

    const snapshotId = store.createSnapshot();
    const updated: Payment[] = [];
    for (const id of ids) {
      const current = store.getPayment(id);
      if (current?.status === 'flagged') {
        updated.push(current);
        continue;
      }
      const resMut = store.mutatePaymentStatus(id, 'flagged', `Flagged for risk review by ${ACTORS[role].name}`);
      if (resMut.ok && resMut.after) {
        updated.push(resMut.after);
      }
    }

    store.appendAudit({
      actorRole: role,
      intentText: `Flag ${ids.join(', ')}`,
      actionType: 'manual_action',
      summary: `Flagged ${updated.length} payment(s) for review.`,
      status: 'success',
      permissionsChecked: ['payments:flag'],
      stateDiff: { before: {}, after: { statuses: Object.fromEntries(updated.map((p) => [p.id, p.status])) } },
      durationMs: 0,
      replayable: false,
      snapshotId,
    });
    res.json({ updated, snapshotId });
  }
);

app.post(
  '/api/reports/generate',
  requirePerm('reports:generate', 'Compile Financial Report'),
  (req, res) => {
    const { period } = req.body as { period?: ReportPeriod };
    const role = getAuthenticatedRole(req);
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
      store.appendAudit({
        actorRole: role,
        intentText: `Generate ${targetPeriod} report`,
        actionType: 'failure_recovery',
        summary: 'Report verification detected simulated post-condition drift.',
        status: 'failed',
        permissionsChecked: ['reports:generate'],
        stateDiff: { before: {}, after: { simulatedDrift: true } },
        durationMs: 0,
        replayable: false,
      });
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
    store.appendAudit({
      actorRole: role,
      intentText: `Generate ${targetPeriod} report`,
      actionType: 'manual_action',
      summary: `Generated a report with ${report.transactionCount} transactions.`,
      status: 'success',
      permissionsChecked: ['reports:generate'],
      stateDiff: { before: {}, after: { reportId: report.id, transactionCount: report.transactionCount } },
      durationMs: 0,
      replayable: false,
    });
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
    const role = getAuthenticatedRole(req);
    const report = store.generateAndStoreReport(period, role);
    store.appendAudit({
      actorRole: role,
      intentText: `Export ${period} report as ${format}`,
      actionType: 'manual_action',
      summary: `Exported the ${period} report as ${format}.`,
      status: 'success',
      permissionsChecked: ['reports:export'],
      stateDiff: { before: { period }, after: { format, rowCount: report.rows.length } },
      durationMs: 0,
      replayable: false,
    });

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

app.get('/api/audit/verify', requirePerm('audit:read', 'Verify Audit Chain'), (_req, res) => {
  const verification = store.verifyAuditChain();
  res.json(verification);
});

app.post(
  '/api/rollback/:snapshotId',
  requirePerm('system:rollback', 'Rollback Workflow Snapshot'),
  (req, res) => {
    const role = getAuthenticatedRole(req);
    const snapshotId = String(req.params.snapshotId);
    store.appendAudit({
      actorRole: role,
      intentText: `Direct rollback request for ${snapshotId}`,
      actionType: 'permission_denied',
      summary: 'Direct rollback route blocked; submit an approved server-owned workflow.',
      status: 'blocked',
      permissionsChecked: ['system:rollback'],
      stateDiff: { before: {}, after: {} },
      durationMs: 0,
      replayable: false,
      snapshotId,
    });
    res.status(409).json({
      error: 'WORKFLOW_APPROVAL_REQUIRED',
      message: 'Rollback must be submitted as a server-owned workflow so it can be previewed and approved.',
    });
  }
);

app.post('/api/chaos', requirePerm('system:rollback', 'Configure Demo Failure Simulation'), (req, res) => {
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

app.post('/api/reset', requirePerm('system:rollback', 'Reset Demo Workspace'), (_req, res) => {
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
    const status = error.status === 400 ? 400 : error.status === 413 ? 413 : 500;
    if (status === 500) {
      console.error('Unhandled API error:', error);
    }
    res.status(status).json({
      error:
        status === 400
          ? 'INVALID_REQUEST_BODY'
          : status === 413
            ? 'PAYLOAD_TOO_LARGE'
            : 'INTERNAL_SERVER_ERROR',
      message:
        status === 400
          ? 'Request body must be valid JSON and within the supported size limit.'
          : status === 413
            ? 'Request body exceeds the 16 KB limit.'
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
