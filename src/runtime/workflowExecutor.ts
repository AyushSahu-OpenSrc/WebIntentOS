import type {
  ReportData,
  RoleId,
  UIStateContext,
  WorkflowPlan,
  WorkflowRun,
} from '../../shared/types.ts';
import { apiClient } from '../api/client.ts';

export interface RuntimeController {
  getUIState: () => UIStateContext;
  applyUIState: (patch: Partial<UIStateContext>) => void;
  setActiveReport: (report: ReportData) => void;
  setAuditVerifyBanner: (result: { valid: boolean; checkedCount: number }) => void;
  refreshWorkspace: () => Promise<void>;
  onStepUpdate: (plan: WorkflowPlan) => void;
  onHighlightSection: (section: string | null) => void;
}

export interface ExecutionOutcome {
  plan: WorkflowPlan;
  status: 'success' | 'blocked' | 'recovered' | 'rolled_back' | 'failed' | 'pending_approval' | 'rejected';
  snapshotId?: string;
  pendingApproval?: WorkflowRun['pendingApproval'];
  summary: string;
}

const POLL_INTERVAL_MS = 200;
const MAX_POLL_ATTEMPTS = 300;
const TERMINAL_STATUSES = new Set<WorkflowRun['status']>([
  'success',
  'recovered',
  'blocked',
  'failed',
  'rolled_back',
  'rejected',
]);

function mapStatus(status: WorkflowRun['status']): ExecutionOutcome['status'] {
  if (status === 'success' || status === 'recovered' || status === 'blocked' ||
      status === 'failed' || status === 'rolled_back' || status === 'rejected' ||
      status === 'pending_approval') {
    return status;
  }
  return 'failed';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function applyServerEffects(
  run: WorkflowRun,
  role: RoleId,
  controller: RuntimeController,
  handled: Set<string>
): Promise<{ run: WorkflowRun } | { error: string }> {
  if (run.status !== 'awaiting_client') return { run };
  const step = run.plan.steps[run.cursor];
  const effect = run.uiEffects.find((candidate) => candidate.stepId === step?.id);
  if (!effect) return { error: 'Server is waiting for a UI action but did not provide its state update.' };

  if (!handled.has(effect.stepId)) {
    controller.applyUIState(effect.patch);
    if (effect.patch.activeView) controller.onHighlightSection(`view:${effect.patch.activeView}`);
    if (effect.patch.catalogCategoryFilter !== undefined || effect.patch.catalogMaxPrice !== undefined) {
      controller.onHighlightSection('catalog:filters');
    }
    if (effect.patch.comparedProductIds) controller.onHighlightSection('catalog:comparison');
    if (effect.patch.activePaymentId) controller.onHighlightSection('payments:detail');
    handled.add(effect.stepId);

    if (effect.download) {
      const exported = await apiClient.exportReport(role, effect.download.period, effect.download.format);
      if (!exported.ok) {
        return { error: exported.error?.message ?? 'Report export could not be downloaded.' };
      }
    }
  }

  const acknowledged = await apiClient.acknowledgeWorkflowUI(role, run.id, controller.getUIState());
  if (!acknowledged.ok || !acknowledged.data) {
    return {
      error: acknowledged.error?.message ?? 'The server rejected the UI state verification.',
    };
  }
  return { run: acknowledged.data.run };
}

export async function observeWorkflowRun(
  initialRun: WorkflowRun,
  actorRole: RoleId,
  controller: RuntimeController
): Promise<ExecutionOutcome> {
  let run = initialRun;
  let plan = run.plan;
  const handledEffects = new Set<string>();
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
    plan = run.plan;
    controller.onStepUpdate(plan);

    if (run.status === 'awaiting_client') {
      const result = await applyServerEffects(run, actorRole, controller, handledEffects);
      if ('error' in result) {
        return { plan, status: 'failed', summary: result.error, snapshotId: run.snapshotId };
      }
      run = result.run;
      continue;
    }
    if (run.status === 'pending_approval' || TERMINAL_STATUSES.has(run.status)) {
      await controller.refreshWorkspace();
      if (run.plan.steps.some((step) => step.actionKey === 'audit.verify' && step.status === 'passed')) {
        const verification = run.plan.steps.find((step) => step.actionKey === 'audit.verify')?.verification;
        controller.setAuditVerifyBanner({
          valid: verification?.passed ?? false,
          checkedCount: Number(verification?.actual.match(/\((\d+) entries\)/)?.[1] ?? 0),
        });
      }
      controller.onHighlightSection(null);
      return {
        plan,
        status: mapStatus(run.status),
        snapshotId: run.snapshotId,
        pendingApproval: run.pendingApproval,
        summary: run.summary ?? `Workflow status: ${run.status}.`,
      };
    }

    await sleep(POLL_INTERVAL_MS);
    const refreshed = await apiClient.getWorkflowRun(actorRole, run.id);
    if (!refreshed.ok || !refreshed.data) {
      return {
        plan,
        status: 'failed',
        snapshotId: run.snapshotId,
        summary: refreshed.error?.message ?? 'Unable to retrieve server workflow progress.',
      };
    }

    run = refreshed.data.run;
  }

  return {
    plan,
    status: 'failed',
    snapshotId: run.snapshotId,
    summary: 'Workflow progress polling timed out; inspect server status before retrying.',
  };
}

export async function executeWorkflowPlan(
  initialPlan: WorkflowPlan,
  actorRole: RoleId,
  controller: RuntimeController,
  options: { safeOnly?: boolean } = {}
): Promise<ExecutionOutcome> {
  const validated = await apiClient.validateWorkflow(
    actorRole,
    initialPlan,
    options.safeOnly ?? false
  );
  if (!validated.ok || !validated.data) {
    return {
      plan: initialPlan,
      status: 'blocked',
      summary: validated.error?.message ?? 'The server rejected this workflow plan.',
    };
  }

  const plan = validated.data.plan;
  controller.onStepUpdate(plan);
  const started = await apiClient.startWorkflow(actorRole, plan.id);
  if (!started.ok || !started.data) {
    return {
      plan,
      status: 'failed',
      summary: started.error?.message ?? 'The server could not start this workflow.',
    };
  }
  return observeWorkflowRun(started.data.run, actorRole, controller);
}
