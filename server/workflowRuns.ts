import { z } from 'zod';
import { ACTORS, getMissingPermissions, hasPermission } from '../shared/rbac.ts';
import type {
  AppView,
  Payment,
  PaymentStatus,
  Permission,
  ReportPeriod,
  RoleId,
  UIStateContext,
  WorkflowPlan,
  WorkflowRun,
  WorkflowStep,
} from '../shared/types.ts';
import { WorkspaceStore } from './store.ts';

const MAX_WORKFLOW_STEPS = 15;
export const RETRY_APPROVAL_THRESHOLD_INR = Number(
  process.env.RETRY_APPROVAL_THRESHOLD_INR ?? 10_000
);
if (!Number.isFinite(RETRY_APPROVAL_THRESHOLD_INR) || RETRY_APPROVAL_THRESHOLD_INR < 0) {
  throw new Error('RETRY_APPROVAL_THRESHOLD_INR must be a non-negative number.');
}
const roles = ['admin', 'finance_lead', 'ops_analyst', 'viewer'] as const;
const permissions = [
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
] as const;
const views = ['overview', 'catalog', 'payments', 'reports', 'audit'] as const;
const periods = ['last_month', 'this_month', 'last_7_days', 'all_time'] as const;
const categories = ['all', 'Compute', 'Networking', 'Security', 'Analytics', 'Storage'] as const;
const statuses = ['all', 'succeeded', 'failed', 'refunded', 'flagged'] as const;

const idSchema = z.string().min(1).max(40);
const paramsByAction = {
  'ui.navigate': z.object({ view: z.enum(views) }).strict(),
  'ui.verify_overview': z.object({}).strict(),
  'catalog.filter': z.object({
    category: z.enum(categories),
    maxPrice: z.number().finite().nonnegative().nullable(),
  }).strict(),
  'catalog.select_compare': z.object({ productIds: z.array(idSchema).min(2).max(4) }).strict(),
  'catalog.verify_comparison': z.object({ productIds: z.array(idSchema).min(2).max(4) }).strict(),
  'payments.filter': z.object({
    status: z.enum(statuses),
    minAmount: z.number().finite().nonnegative().nullable(),
    period: z.enum(periods),
  }).strict(),
  'payments.diagnose': z.object({ paymentId: idSchema }).strict(),
  'payments.flag': z.object({ paymentIds: z.array(idSchema).max(50) }).strict(),
  'payments.retry': z.object({ paymentId: idSchema }).strict(),
  'payments.refund': z.object({ paymentId: idSchema }).strict(),
  'reports.generate': z.object({ period: z.enum(periods) }).strict(),
  'reports.export': z.object({ period: z.enum(periods), format: z.enum(['csv', 'json']) }).strict(),
  'audit.verify': z.object({}).strict(),
  'system.rollback_latest': z.object({}).strict(),
  'rbac.preflight': z.object({
    actorRole: z.enum(roles),
    checkedPermissions: z.array(z.enum(permissions)),
    deniedPermissions: z.array(z.enum(permissions)),
  }).strict(),
} as const;

const stepSchema = z.object({
  id: z.string().min(1).max(120),
  order: z.number().int().min(0).max(MAX_WORKFLOW_STEPS),
  title: z.string().min(1).max(200),
  description: z.string().max(1000),
  kind: z.enum(['permission_check', 'navigate', 'filter', 'select', 'execute_api', 'verify', 'export', 'rollback']),
  targetView: z.enum(views).optional(),
  requiredPermission: z.enum(permissions).optional(),
  actionKey: z.enum(Object.keys(paramsByAction) as [keyof typeof paramsByAction, ...Array<keyof typeof paramsByAction>]),
  params: z.record(z.string(), z.unknown()),
  expectedAssertion: z.string().max(500),
  status: z.enum(['pending', 'running', 'passed', 'blocked', 'retrying', 'recovered', 'pending_approval', 'failed', 'rolled_back', 'skipped']),
  attempts: z.number().int().nonnegative(),
  durationMs: z.number().nonnegative().optional(),
  detail: z.string().max(2000).optional(),
  verification: z.object({
    expected: z.string(),
    actual: z.string(),
    passed: z.boolean(),
  }).optional(),
  recoverable: z.boolean().optional(),
}).passthrough().superRefine((step, ctx) => {
  const parsed = paramsByAction[step.actionKey].safeParse(step.params);
  if (!parsed.success) {
    ctx.addIssue({
      code: 'custom',
      path: ['params'],
      message: `Invalid parameters for action ${step.actionKey}.`,
    });
  }
});

const planSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  rawInput: z.string().min(1).max(500),
  parsed: z.object({
    rawInput: z.string().max(500),
    normalizedInput: z.string().max(500),
    primaryGoal: z.string().max(300),
    detectedIntents: z.array(z.string()).max(20),
    confidence: z.number().min(0).max(1),
    entities: z.object({
      productIds: z.array(z.string()),
      paymentIds: z.array(z.string()),
      period: z.enum(periods).optional(),
      maxPrice: z.number().nonnegative().optional(),
      minAmount: z.number().nonnegative().optional(),
      statusFilter: z.enum(statuses).optional(),
      categoryFilter: z.enum(categories).optional(),
      exportFormat: z.enum(['csv', 'json']).optional(),
      compareLimit: z.number().int().positive().optional(),
    }).passthrough(),
    traditionalManualSteps: z.number().int().nonnegative(),
    estimatedTimeSavedSec: z.number().nonnegative(),
    clarification: z.object({
      reason: z.string(),
      field: z.enum(['productIds', 'paymentId', 'period']),
      minSelect: z.number().int().nonnegative(),
      maxSelect: z.number().int().positive(),
      options: z.array(z.object({
        id: z.string(),
        label: z.string(),
        sublabel: z.string(),
        meta: z.string().optional(),
      })),
    }).optional(),
  }).passthrough(),
  actorRole: z.enum(roles),
  permissionSummary: z.object({
    allowed: z.boolean(),
    checkedPermissions: z.array(z.enum(permissions)),
    deniedPermissions: z.array(z.enum(permissions)),
    partialSafeAvailable: z.boolean(),
    reason: z.string().optional(),
  }).passthrough(),
  steps: z.array(stepSchema).min(1).max(MAX_WORKFLOW_STEPS),
  createdAt: z.string().datetime(),
}).passthrough();

const uiStateSchema = z.object({
  activeView: z.enum(views),
  selectedProductIds: z.array(z.string()),
  comparedProductIds: z.array(z.string()),
  catalogCategoryFilter: z.enum(categories),
  catalogMaxPrice: z.number().nullable(),
  paymentsStatusFilter: z.enum(statuses),
  paymentsPeriodFilter: z.enum(periods),
  paymentsMinAmount: z.number().nullable(),
  activePaymentId: z.string().nullable(),
  reportPeriod: z.enum(periods),
});

const requiredPermissionByAction: Record<string, Permission | Permission[] | undefined> = {
  'ui.navigate': ['catalog:read', 'payments:read', 'reports:generate', 'audit:read'],
  'ui.verify_overview': 'catalog:read',
  'catalog.filter': 'catalog:read',
  'catalog.select_compare': 'catalog:compare',
  'catalog.verify_comparison': 'catalog:compare',
  'payments.filter': 'payments:read',
  'payments.diagnose': 'payments:diagnose',
  'payments.flag': 'payments:flag',
  'payments.retry': 'payments:retry',
  'payments.refund': 'payments:refund',
  'reports.generate': 'reports:generate',
  'reports.export': 'reports:export',
  'audit.verify': 'audit:read',
  'system.rollback_latest': 'system:rollback',
  'rbac.preflight': undefined,
};
const kindByAction: Record<string, WorkflowStep['kind']> = {
  'ui.navigate': 'navigate',
  'ui.verify_overview': 'verify',
  'catalog.filter': 'filter',
  'catalog.select_compare': 'select',
  'catalog.verify_comparison': 'verify',
  'payments.filter': 'filter',
  'payments.diagnose': 'execute_api',
  'payments.flag': 'execute_api',
  'payments.retry': 'execute_api',
  'payments.refund': 'execute_api',
  'reports.generate': 'execute_api',
  'reports.export': 'export',
  'audit.verify': 'execute_api',
  'system.rollback_latest': 'rollback',
  'rbac.preflight': 'permission_check',
};

function stepPermission(step: WorkflowStep): Permission | undefined {
  return step.requiredPermission;
}

function isRiskyStep(step: WorkflowStep, payment?: Payment): boolean {
  return (
    step.actionKey === 'payments.refund' ||
    step.actionKey === 'system.rollback_latest' ||
    (step.actionKey === 'payments.retry' &&
      payment !== undefined &&
      payment.amount >= RETRY_APPROVAL_THRESHOLD_INR)
  );
}

export class WorkflowRunManager {
  private readonly validatedPlans = new Map<string, { plan: WorkflowPlan; safeOnly: boolean }>();
  private readonly runs = new Map<string, WorkflowRun>();

  constructor(private readonly store: WorkspaceStore) {}

  validate(input: unknown, actorRole: RoleId, safeOnly = false): WorkflowPlan {
    const parsed = planSchema.safeParse(input);
    if (!parsed.success) {
      throw new Error(`INVALID_WORKFLOW: ${parsed.error.issues[0]?.message ?? 'Workflow does not match the allowed schema.'}`);
    }
    if (parsed.data.actorRole !== actorRole) {
      throw new Error('WORKFLOW_ACTOR_MISMATCH: Recompile the workflow using the authenticated role.');
    }

    const plan = structuredClone(parsed.data) as WorkflowPlan;
    const knownProducts = new Set(this.store.getState().products.map((product) => product.id));
    const knownPayments = new Set(this.store.getState().payments.map((payment) => payment.id));
    const requiredPermissions = new Set<Permission>();
    const stepIds = new Set<string>();
    for (const step of plan.steps) {
      if (stepIds.has(step.id)) throw new Error('INVALID_WORKFLOW: Workflow step IDs must be unique.');
      stepIds.add(step.id);
      if (step.kind !== kindByAction[step.actionKey]) {
        throw new Error(`INVALID_WORKFLOW: Action ${step.actionKey} cannot use step kind ${step.kind}.`);
      }
      const expectedPermission = requiredPermissionByAction[step.actionKey];
      const allowedPermissions = Array.isArray(expectedPermission)
        ? expectedPermission
        : expectedPermission
          ? [expectedPermission]
          : [];
      if (
        (expectedPermission && (!step.requiredPermission || !allowedPermissions.includes(step.requiredPermission))) ||
        (!expectedPermission && step.requiredPermission)
      ) {
        throw new Error(`INVALID_WORKFLOW: Action ${step.actionKey} has an invalid permission declaration.`);
      }
      if (step.requiredPermission) requiredPermissions.add(step.requiredPermission);
      if (
        step.actionKey === 'rbac.preflight' &&
        (step.params.actorRole !== actorRole ||
          !Array.isArray(step.params.checkedPermissions) ||
          !Array.isArray(step.params.deniedPermissions))
      ) {
        throw new Error('INVALID_WORKFLOW: Permission pre-flight metadata is invalid.');
      }
      const params = step.params;
      const productIds =
        step.actionKey === 'catalog.select_compare' || step.actionKey === 'catalog.verify_comparison'
          ? params.productIds as string[]
          : [];
      if (productIds.some((id) => !knownProducts.has(id))) {
        throw new Error('UNKNOWN_ENTITY: Workflow references an unknown product.');
      }
      const paymentIds =
        step.actionKey === 'payments.flag'
          ? params.paymentIds as string[]
          : step.actionKey.startsWith('payments.')
            ? [params.paymentId as string].filter(Boolean)
            : [];
      if (paymentIds.some((id) => !knownPayments.has(id))) {
        throw new Error('UNKNOWN_ENTITY: Workflow references an unknown payment.');
      }
    }
    const denied = getMissingPermissions(actorRole, [...requiredPermissions]);
    if (denied.length > 0 && !safeOnly) {
      throw new Error(`PERMISSION_DENIED: Missing permission(s): ${denied.join(', ')}.`);
    }
    const entityIds = [
      ...(Array.isArray(plan.parsed.entities.productIds) ? plan.parsed.entities.productIds as string[] : []),
      ...(Array.isArray(plan.parsed.entities.paymentIds) ? plan.parsed.entities.paymentIds as string[] : []),
    ];
    if (entityIds.some((id) => !knownProducts.has(id) && !knownPayments.has(id))) {
      throw new Error('UNKNOWN_ENTITY: Workflow intent contains an unknown entity ID.');
    }

    plan.permissionSummary = {
      ...plan.permissionSummary,
      checkedPermissions: [...requiredPermissions],
      deniedPermissions: denied,
      allowed: denied.length === 0,
      partialSafeAvailable: denied.length > 0 && plan.steps.some((step) =>
        !step.requiredPermission || hasPermission(actorRole, step.requiredPermission)
      ),
    };
    plan.steps = plan.steps.map((step) => ({
      ...step,
      status: 'pending',
      attempts: 0,
      detail: undefined,
      durationMs: undefined,
      verification: undefined,
    }));
    this.validatedPlans.set(plan.id, { plan, safeOnly });
    return structuredClone(plan);
  }

  start(planId: string, actorRole: RoleId): WorkflowRun {
    const existing = this.runs.get(planId);
    if (existing) {
      if (existing.actorRole !== actorRole) throw new Error('WORKFLOW_NOT_FOUND: Workflow run was not found.');
      return structuredClone(existing);
    }
    const validated = this.validatedPlans.get(planId);
    if (!validated || validated.plan.actorRole !== actorRole) {
      throw new Error('WORKFLOW_NOT_VALIDATED: Validate this workflow before running it.');
    }
    const run: WorkflowRun = {
      id: planId,
      actorRole,
      status: 'queued',
      plan: structuredClone(validated.plan),
      safeOnly: validated.safeOnly,
      cursor: 0,
      uiEffects: [],
    };
    this.runs.set(run.id, run);
    void this.execute(run);
    return structuredClone(run);
  }

  get(runId: string, actorRole: RoleId): WorkflowRun | undefined {
    const run = this.runs.get(runId);
    return run && (run.actorRole === actorRole || run.lastApproverRole === actorRole)
      ? structuredClone(run)
      : undefined;
  }

  acknowledgeUi(runId: string, actorRole: RoleId, uiState: unknown): WorkflowRun {
    const run = this.requireRun(runId, actorRole);
    const parsed = uiStateSchema.safeParse(uiState);
    if (!parsed.success || run.status !== 'awaiting_client') {
      throw new Error('INVALID_WORKFLOW_ACK: No valid UI action is awaiting confirmation.');
    }
    const effect = run.uiEffects.at(-1);
    const step = run.plan.steps[run.cursor];
    if (!effect || !step || effect.stepId !== step.id) {
      throw new Error('INVALID_WORKFLOW_ACK: Pending UI action does not match the current step.');
    }
    const matches = Object.entries(effect.patch).every(
      ([key, value]) => JSON.stringify(parsed.data[key as keyof UIStateContext]) === JSON.stringify(value)
    );
    if (!matches) throw new Error('UI_STATE_MISMATCH: Application state does not match the requested action.');
    step.status = step.status === 'recovered' ? 'recovered' : 'passed';
    step.detail = 'The application acknowledged and verified the requested UI state.';
    step.verification = {
      expected: step.expectedAssertion,
      actual: JSON.stringify(effect.patch),
      passed: true,
    };
    run.cursor += 1;
    run.status = 'running';
    void this.execute(run);
    return structuredClone(run);
  }

  approve(runId: string, approverRole: RoleId, approved: boolean): WorkflowRun {
    const run = this.runs.get(runId);
    if (!run) throw new Error('WORKFLOW_NOT_FOUND: Workflow run was not found.');
    const pending = run.pendingApproval;
    if (!pending || run.status !== 'pending_approval') {
      throw new Error('APPROVAL_NOT_PENDING: This workflow has no pending approval.');
    }
    if (!hasPermission(approverRole, pending.requiredPermission)) {
      throw new Error(`PERMISSION_DENIED: Approver lacks ${pending.requiredPermission}.`);
    }
    if (pending.requiredPermission === 'payments:refund') {
      const paymentId = String(pending.preview.before.paymentId);
      const payment = this.store.getPayment(paymentId);
      const maxRefund = ACTORS[approverRole].maxRefundAmount;
      if (!payment || payment.amount > maxRefund) {
        throw new Error('REFUND_LIMIT_EXCEEDED: Approver is not authorized for this refund amount.');
      }
    }

    const step = run.plan.steps[run.cursor];
    if (!step || step.id !== pending.stepId) throw new Error('APPROVAL_STEP_MISMATCH: Pending step is invalid.');
    this.store.appendAudit({
      actorRole: approverRole,
      workflowId: run.id,
      intentText: `Approval ${approved ? 'granted' : 'rejected'}: ${run.plan.rawInput}`,
      actionType: approved ? 'intent_workflow' : 'permission_denied',
      summary: `${approved ? 'Approved' : 'Rejected'} risky action "${step.actionKey}" for workflow ${run.id}.`,
      status: approved ? 'success' : 'blocked',
      permissionsChecked: [pending.requiredPermission],
      stateDiff: pending.preview,
      durationMs: 0,
      replayable: false,
    });
    run.lastApproverRole = approverRole;
    delete run.pendingApproval;
    if (!approved) {
      step.status = 'blocked';
      step.detail = `Rejected by ${approverRole}. No action was performed.`;
      run.status = 'rejected';
      run.summary = 'Workflow stopped because the requested action was rejected.';
      this.recordRunAudit(run, 'blocked', run.summary);
      return structuredClone(run);
    }
    step.detail = `Approved by ${approverRole}; executing on the server.`;
    void this.execute(run, true);
    return structuredClone(run);
  }

  private requireRun(runId: string, actorRole: RoleId): WorkflowRun {
    const run = this.runs.get(runId);
    if (!run || (run.actorRole !== actorRole && run.lastApproverRole !== actorRole)) {
      throw new Error('WORKFLOW_NOT_FOUND: Workflow run was not found.');
    }
    return run;
  }

  private async execute(run: WorkflowRun, approvedCurrentStep = false): Promise<void> {
    run.status = 'running';
    let recovered = run.recovered ?? false;
    try {
      for (; run.cursor < run.plan.steps.length; run.cursor += 1) {
        const step = run.plan.steps[run.cursor];
        if (!step) continue;
        const permission = stepPermission(step);
        const denied = permission ? getMissingPermissions(run.actorRole, [permission]) : [];
        if (denied.length > 0) {
          step.status = 'blocked';
          step.detail = `Server policy denied required permission: ${denied.join(', ')}.`;
          if (!run.safeOnly) {
            run.status = 'blocked';
            run.summary = 'Workflow blocked by server-side permission validation.';
            this.skipRemaining(run);
            this.recordRunAudit(run, 'blocked', run.summary);
            return;
          }
          recovered = true;
          continue;
        }

        if (step.actionKey === 'rbac.preflight') {
          step.status = 'passed';
          step.detail = 'Server verified permissions for this workflow.';
          step.verification = {
            expected: 'deniedPermissions.length === 0',
            actual: `deniedPermissions = [${run.plan.permissionSummary.deniedPermissions.join(', ')}]`,
            passed: run.plan.permissionSummary.deniedPermissions.length === 0 || run.safeOnly,
          };
          if (run.plan.permissionSummary.deniedPermissions.length > 0 && run.safeOnly) recovered = true;
          continue;
        }

        const paymentId = typeof step.params.paymentId === 'string' ? step.params.paymentId : undefined;
        const payment = paymentId ? this.store.getPayment(paymentId) : undefined;
        if (
          step.actionKey === 'payments.refund' &&
          payment &&
          payment.amount > ACTORS[run.actorRole].maxRefundAmount
        ) {
          step.status = 'blocked';
          step.detail = `Refund of ${payment.amount} exceeds ${ACTORS[run.actorRole].title}'s limit.`;
          run.status = 'blocked';
          run.summary = step.detail;
          this.skipRemaining(run);
          this.recordRunAudit(run, 'blocked', run.summary);
          return;
        }
        if (isRiskyStep(step, payment) && !approvedCurrentStep) {
          const permissionRequired = step.requiredPermission;
          if (!permissionRequired) throw new Error('Risky action is missing a required permission.');
          run.status = 'pending_approval';
          step.status = 'pending_approval';
          run.pendingApproval = {
            stepId: step.id,
            requestedBy: run.actorRole,
            requestedAt: new Date().toISOString(),
            requiredPermission: permissionRequired,
            preview: this.buildApprovalPreview(step, payment),
          };
          return;
        }
        approvedCurrentStep = false;

        step.status = 'running';
        step.attempts += 1;
        const result = await this.executeStep(run, step, payment);
        if (result.awaitingClient) {
          if (result.recovered) {
            run.recovered = true;
            step.status = 'recovered';
          }
          step.detail = result.detail;
          step.verification = {
            expected: step.expectedAssertion,
            actual: result.actual ?? result.detail,
            passed: true,
          };
          run.status = 'awaiting_client';
          return;
        }
        if (!result.ok) {
          step.status = 'failed';
          step.detail = result.detail;
          step.verification = {
            expected: step.expectedAssertion,
            actual: result.detail,
            passed: false,
          };
          run.error = result.detail;
          if (run.snapshotId) {
            const rollback = this.store.restoreSnapshot(run.snapshotId, run.actorRole);
            run.status = rollback.restored ? 'rolled_back' : 'failed';
            step.status = rollback.restored ? 'rolled_back' : 'failed';
            run.summary = rollback.restored
              ? `Workflow failed and the server restored its pre-mutation snapshot: ${result.detail}`
              : `Workflow failed; rollback also failed: ${rollback.error ?? result.detail}`;
          } else {
            run.status = 'failed';
            run.summary = `Workflow failed: ${result.detail}`;
          }
          this.skipRemaining(run);
          this.recordRunAudit(run, run.status === 'rolled_back' ? 'rolled_back' : 'failed', run.summary);
          return;
        }
        step.status = result.recovered ? 'recovered' : 'passed';
        step.detail = result.detail;
        step.verification = {
          expected: step.expectedAssertion,
          actual: result.actual ?? result.detail,
          passed: true,
        };
        if (result.snapshotId && !run.snapshotId) run.snapshotId = result.snapshotId;
        if (result.recovered) {
          recovered = true;
          run.recovered = true;
        }
      }

      run.status = recovered ? 'recovered' : 'success';
      run.summary = `Server executed and verified ${run.plan.steps.length} workflow steps.`;
      this.recordRunAudit(run, recovered ? 'recovered' : 'success', run.summary);
    } catch (error) {
      run.status = 'failed';
      run.error = error instanceof Error ? error.message : 'Unexpected workflow execution failure.';
      run.summary = `Workflow failed: ${run.error}`;
      this.skipRemaining(run);
      this.recordRunAudit(run, 'failed', run.summary);
    }
  }

  private buildApprovalPreview(
    step: WorkflowStep,
    payment?: Payment
  ): { before: Record<string, unknown>; after: Record<string, unknown> } {
    if (step.actionKey === 'system.rollback_latest') {
      const snapshotId = this.store.getLatestSnapshotId();
      const snapshot = snapshotId ? this.store.getSnapshotSummary(snapshotId) : undefined;
      return {
        before: { snapshotId, current: this.store.getPaymentStatusSummary() },
        after: { snapshotId, restored: snapshot ?? 'no snapshot available' },
      };
    }
    return {
      before: {
        paymentId: payment?.id,
        status: payment?.status,
        amount: payment?.amount,
      },
      after: {
        paymentId: payment?.id,
        status: step.actionKey === 'payments.refund' ? 'refunded' : 'succeeded',
        amount: payment?.amount,
      },
    };
  }

  private async executeStep(
    run: WorkflowRun,
    step: WorkflowStep,
    payment?: Payment
  ): Promise<{
    ok: boolean;
    detail: string;
    actual?: string;
    snapshotId?: string;
    recovered?: boolean;
    awaitingClient?: boolean;
  }> {
    const params = step.params;
    switch (step.actionKey) {
      case 'ui.navigate':
      case 'ui.verify_overview': {
        const patch: Partial<UIStateContext> = {
          activeView: (step.actionKey === 'ui.verify_overview' ? 'overview' : params.view) as AppView,
        };
        run.uiEffects.push({ stepId: step.id, patch });
        return { ok: true, detail: `Applying application state: ${JSON.stringify(patch)}`, awaitingClient: true };
      }
      case 'catalog.filter': {
        const patch = {
          catalogCategoryFilter: params.category as UIStateContext['catalogCategoryFilter'],
          catalogMaxPrice: params.maxPrice as number | null,
          activeView: 'catalog' as const,
        };
        run.uiEffects.push({ stepId: step.id, patch });
        return { ok: true, detail: 'Applying catalog filters in the application.', awaitingClient: true };
      }
      case 'catalog.select_compare': {
        const productIds = params.productIds as string[];
        const patch = {
          activeView: 'catalog' as const,
          selectedProductIds: productIds,
          comparedProductIds: productIds,
        };
        run.uiEffects.push({ stepId: step.id, patch });
        return { ok: true, detail: `Selecting ${productIds.length} products in the comparison matrix.`, awaitingClient: true };
      }
      case 'catalog.verify_comparison': {
        const productIds = params.productIds as string[];
        const products = this.store.getState().products.filter((item) => productIds.includes(item.id));
        if (products.length !== productIds.length) return { ok: false, detail: 'Comparison contains missing products.' };
        return { ok: true, detail: `Verified comparison data for ${products.length} products.`, actual: `comparisonMatrix.ready = true (${products.length} products)` };
      }
      case 'payments.filter': {
        const patch = {
          activeView: 'payments' as const,
          paymentsStatusFilter: params.status as PaymentStatus | 'all',
          paymentsMinAmount: params.minAmount as number | null,
          paymentsPeriodFilter: params.period as ReportPeriod,
        };
        run.uiEffects.push({ stepId: step.id, patch });
        return { ok: true, detail: 'Applying payment ledger filters in the application.', awaitingClient: true };
      }
      case 'payments.diagnose': {
        if (!payment) return { ok: false, detail: 'Payment no longer exists.' };
        const chaos = await this.performWithRetry(`diagnose:${payment.id}`);
        if (!chaos.ok) return chaos;
        const patch = { activeView: 'payments' as const, activePaymentId: payment.id };
        run.uiEffects.push({ stepId: step.id, patch });
        return { ...chaos, detail: `Diagnosis loaded: ${payment.rootCause ?? payment.failureReason ?? payment.status}.`, actual: `payment=${payment.id}, status=${payment.status}, diagnosis available`, awaitingClient: true };
      }
      case 'payments.flag': {
        const ids = params.paymentIds as string[];
        const targets = Array.from(new Set(
          ids.length > 0 ? ids : this.store.getState().payments.filter((item) => item.status === 'failed').map((item) => item.id)
        ));
        if (!targets.length || targets.some((id) => !this.store.getPayment(id))) return { ok: false, detail: 'No valid payments were selected for flagging.' };
        if (targets.some((id) => this.store.getPayment(id)?.status === 'refunded')) {
          return { ok: false, detail: 'A refunded payment cannot be flagged.' };
        }
        const chaos = await this.performWithRetry('flag');
        if (!chaos.ok) return chaos;
        const snapshotId = this.store.createSnapshot();
        const updated: Payment[] = [];
        for (const id of targets) {
          const current = this.store.getPayment(id);
          if (current?.status === 'flagged') {
            updated.push(current);
            continue;
          }
          const result = this.store.mutatePaymentStatus(id, 'flagged', `Flagged for review by ${run.actorRole}`);
          if (!result.ok || !result.after) return { ok: false, detail: result.error ?? `Unable to flag ${id}.` };
          updated.push(result.after);
        }
        return {
          ok: true,
          detail: `Flagged ${updated.length} payment(s) for review.`,
          actual: `flaggedPayments.persisted = ${updated.length}`,
          snapshotId,
          recovered: chaos.recovered,
        };
      }
      case 'payments.retry':
      case 'payments.refund': {
        if (!payment) return { ok: false, detail: 'Payment no longer exists.' };
        const operation = step.actionKey === 'payments.retry' ? 'retry' : 'refund';
        const nextStatus = operation === 'retry' ? 'succeeded' : 'refunded';
        const chaos = await this.performWithRetry(`${operation}:${payment.id}`);
        if (!chaos.ok) return chaos;
        const before = payment.status;
        const result = this.store.mutatePaymentStatus(
          payment.id,
          nextStatus,
          `${operation} approved and executed by ${run.actorRole}`,
          { operation, key: `${run.id}:${step.id}` }
        );
        if (!result.ok || !result.after) return { ok: false, detail: result.error ?? 'Payment mutation failed.' };
        return {
          ok: true,
          detail: `${operation} applied to ${payment.id}.`,
          actual: `payment(${payment.id}).status = "${result.after.status}"`,
          snapshotId: result.snapshotId,
          recovered: chaos.recovered,
        };
      }
      case 'reports.generate':
      case 'reports.export': {
        const period = params.period as ReportPeriod;
        const chaos = await this.performWithRetry(`report:${period}`);
        if (!chaos.ok) return chaos;
        const preview = this.store.buildReportFromPayments(
          this.store.getState().payments,
          period,
          ACTORS[run.actorRole].name
        );
        if (this.store.getChaosMode() === 'verification_drift') {
          return { ok: false, detail: 'Report verification detected simulated post-condition drift.' };
        }
        const report = this.store.generateAndStoreReport(period, run.actorRole);
        if (report.transactionCount !== preview.transactionCount) {
          return { ok: false, detail: 'Report verification failed: stored transaction count differs from the preview.' };
        }
        if (step.actionKey === 'reports.export') {
          run.uiEffects.push({
            stepId: step.id,
            patch: { activeView: 'reports', reportPeriod: period },
            download: { period, format: params.format as 'csv' | 'json' },
          });
          return { ...chaos, ok: true, detail: `Generated report and prepared ${String(params.format).toUpperCase()} export.`, actual: `report.rows.length = ${report.rows.length}`, awaitingClient: true };
        }
        run.uiEffects.push({ stepId: step.id, patch: { activeView: 'reports', reportPeriod: period } });
        return { ...chaos, ok: true, detail: `Generated report for ${report.periodLabel}.`, actual: `report.period = ${report.period}; transactionCount = ${report.transactionCount}`, awaitingClient: true };
      }
      case 'audit.verify': {
        const result = this.store.verifyAuditChain();
        if (!result.valid) return { ok: false, detail: `Audit chain is invalid at ${result.brokenEntryId ?? 'unknown entry'}.` };
        run.uiEffects.push({ stepId: step.id, patch: { activeView: 'audit' } });
        return { ok: true, detail: `Verified ${result.checkedCount} audit entries.`, actual: `auditChainValid = true (${result.checkedCount} entries)`, awaitingClient: true };
      }
      case 'system.rollback_latest': {
        const snapshotId = this.store.getLatestSnapshotId();
        if (!snapshotId) return { ok: false, detail: 'There is no payment snapshot available to roll back.' };
        const result = this.store.restoreSnapshot(snapshotId, run.actorRole);
        if (!result.restored) return { ok: false, detail: result.error ?? 'Rollback failed.' };
        return { ok: true, detail: `Restored ledger to snapshot ${snapshotId}.`, actual: 'rollback.restored = true' };
      }
      case 'rbac.preflight':
        return { ok: true, detail: 'Server verified required permissions.', actual: 'deniedPermissions = []' };
      default:
        return { ok: false, detail: `Action ${step.actionKey} is not executable.` };
    }
  }

  private async performWithRetry(operationKey: string): Promise<{ ok: boolean; detail: string; recovered?: boolean }> {
    for (let attempt = 0; attempt <= 3; attempt += 1) {
      const fault = this.store.shouldInjectChaos(operationKey);
      if (!fault.fail) {
        return {
          ok: true,
          detail: attempt > 0 ? `Recovered after ${attempt} transient retry/retries.` : 'Server action succeeded.',
          recovered: attempt > 0,
        };
      }
      if (fault.status !== 503 || attempt === 3) {
        return { ok: false, detail: `${fault.code}: ${fault.message}` };
      }
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
    return { ok: false, detail: 'Retry limit reached.' };
  }

  private skipRemaining(run: WorkflowRun): void {
    for (let index = run.cursor + 1; index < run.plan.steps.length; index += 1) {
      const step = run.plan.steps[index];
      if (step && step.status === 'pending') {
        step.status = 'skipped';
        step.detail = 'Skipped because the workflow stopped before this step.';
      }
    }
  }

  private recordRunAudit(
    run: WorkflowRun,
    status: 'success' | 'blocked' | 'recovered' | 'rolled_back' | 'failed',
    summary: string
  ): void {
    this.store.appendAudit({
      actorRole: run.actorRole,
      workflowId: run.id,
      intentText: run.plan.rawInput,
      actionType:
        status === 'blocked'
          ? 'permission_denied'
          : status === 'rolled_back'
            ? 'rollback'
            : status === 'recovered'
              ? 'failure_recovery'
              : 'intent_workflow',
      summary,
      status,
      permissionsChecked: run.plan.permissionSummary.checkedPermissions,
      stateDiff: {
        before: {},
        after: {
          runId: run.id,
          status: run.status,
          steps: run.plan.steps.map(({ id, status: stepStatus }) => ({ id, status: stepStatus })),
        },
      },
      durationMs: 0,
      replayable: status === 'success' || status === 'recovered',
      snapshotId: run.snapshotId,
    });
  }
}
