import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  GitBranch,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { ACTORS } from '../../shared/rbac.ts';
import type { RoleId, WorkflowPlan, WorkflowRun, WorkflowStepStatus } from '../../shared/types.ts';

interface WorkflowExecutionRailProps {
  plan: WorkflowPlan | null;
  actorRole: RoleId;
  pendingApproval?: WorkflowRun['pendingApproval'];
  isExecuting: boolean;
  lastSnapshotId?: string;
  onExecuteFull: () => void;
  onExecuteSafeOnly: () => void;
  onEscalateRole: (role: RoleId) => void;
  onRollbackLast: () => void;
  onApprove: () => void;
  onReject: () => void;
}

const STATUS_BADGE: Record<
  WorkflowStepStatus,
  { label: string; classes: string; icon: typeof CheckCircle2 }
> = {
  pending: {
    label: 'QUEUED',
    classes:
      'border-slate-300/60 bg-slate-500/10 text-slate-600 dark:border-slate-700 dark:text-slate-300',
    icon: Clock,
  },
  pending_approval: {
    label: 'NEEDS APPROVAL',
    classes:
      'border-violet-400/50 bg-violet-500/15 text-violet-800 dark:text-violet-200',
    icon: ShieldAlert,
  },
  running: {
    label: 'EXECUTING',
    classes:
      'border-indigo-400/50 bg-indigo-500/20 text-indigo-700 dark:text-indigo-300',
    icon: RefreshCw,
  },
  passed: {
    label: 'VERIFIED',
    classes:
      'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    icon: CheckCircle2,
  },
  blocked: {
    label: 'RBAC BLOCKED',
    classes:
      'border-rose-400/50 bg-rose-500/15 text-rose-700 dark:text-rose-300',
    icon: Lock,
  },
  retrying: {
    label: 'RETRYING',
    classes:
      'border-amber-400/50 bg-amber-500/20 text-amber-800 dark:text-amber-300',
    icon: RefreshCw,
  },
  recovered: {
    label: 'RECOVERED',
    classes:
      'border-cyan-400/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
    icon: ShieldCheck,
  },
  failed: {
    label: 'FAILED',
    classes:
      'border-rose-500/60 bg-rose-500/20 text-rose-700 dark:text-rose-300',
    icon: XCircle,
  },
  rolled_back: {
    label: 'ROLLED BACK',
    classes:
      'border-amber-400/50 bg-amber-500/15 text-amber-800 dark:text-amber-300',
    icon: RotateCcw,
  },
  skipped: {
    label: 'SKIPPED',
    classes:
      'border-slate-400/30 bg-slate-500/10 text-slate-500 dark:text-slate-400',
    icon: Clock,
  },
};

export function WorkflowExecutionRail({
  plan,
  actorRole,
  pendingApproval,
  isExecuting,
  lastSnapshotId,
  onExecuteFull,
  onExecuteSafeOnly,
  onEscalateRole,
  onRollbackLast,
  onApprove,
  onReject,
}: WorkflowExecutionRailProps) {
  if (!plan) {
    return (
      <aside className="glass-panel rounded-3xl p-5 animate-view-enter">
        <div className="space-y-4">
          <div className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-cyan-300">
            <GitBranch className="h-4 w-4" />
            Intent Compiler & Execution Graph
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Enter a goal in the command bar above or select a scenario chip. WebIntentOS compiles
            your goal into a server-validated state-mutating pipeline and records a tamper-evident
            SHA-256 chain inside the demo store.
          </p>
          <div className="glass-subcard rounded-2xl p-4 text-xs text-slate-600 space-y-2 dark:text-slate-300">
            <div className="font-display font-bold text-slate-900 dark:text-white">
              Runtime Guarantees
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-indigo-500" />
              Shortest-path planning skips redundant views
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Dual-layer RBAC enforcement on mutations
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Exponential retry on 503 + Saga Rollback
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-cyan-500" />
              Cryptographic SHA-256 diff trail
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const { parsed, permissionSummary, steps } = plan;
  const isUnrecognized = parsed.detectedIntents.length === 0;
  const hasClarification = Boolean(parsed.clarification);

  const completedCount = steps.filter((s) =>
    ['passed', 'recovered', 'blocked', 'rolled_back', 'failed', 'skipped'].includes(s.status)
  ).length;
  const progressPct = steps.length > 0 ? Math.round((completedCount / steps.length) * 100) : 0;

  return (
    <aside className="glass-panel flex flex-col gap-3.5 rounded-3xl p-5 animate-view-enter">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-3 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-cyan-300">
            <GitBranch className="h-3.5 w-3.5" />
            Compiled Execution Plan
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-slate-400">{plan.id}</div>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
            parsed.confidence >= 0.75
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'border-amber-400/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
          }`}
        >
          {Math.round(parsed.confidence * 100)}% conf
        </span>
      </div>

      {steps.length > 0 && !isUnrecognized && !hasClarification && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>Pipeline Progress</span>
            <span className="font-mono tabular-nums">
              {completedCount}/{steps.length} steps ({progressPct}%)
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isExecuting
                  ? 'shimmer-bar'
                  : 'bg-gradient-to-r from-indigo-500 via-cyan-500 to-emerald-500'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      <div className="glass-subcard rounded-2xl p-3.5 text-xs space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Parsed Goal
          </span>
          <span className="text-right font-display font-bold text-slate-900 dark:text-white">
            {parsed.primaryGoal}
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {parsed.detectedIntents.map((intent) => (
            <span
              key={intent}
              className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300"
            >
              {intent}
            </span>
          ))}
          {parsed.entities.productIds.map((pid) => (
            <span
              key={pid}
              className="rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] text-cyan-700 dark:text-cyan-300"
            >
              sku:{pid}
            </span>
          ))}
          {parsed.entities.paymentIds.map((payId) => (
            <span
              key={payId}
              className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300"
            >
              {payId}
            </span>
          ))}
          {parsed.entities.period && (
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
              period:{parsed.entities.period}
            </span>
          )}
        </div>
      </div>

      {isUnrecognized && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-500/15 p-3.5 text-xs text-rose-800 space-y-1.5 dark:text-rose-200">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertOctagon className="h-4 w-4 text-rose-500" />
            Unable to Map Objective to Verified Action
          </div>
          <p className="text-[11px] leading-relaxed opacity-90">
            Supported operational intents: Product Comparison, Payment Forensics/Retry/Flag/Refund,
            Financial Reports & CSV/JSON Exports, and Audit Chain Verification.
          </p>
        </div>
      )}

      {!isUnrecognized && !hasClarification && (
        <div
          className={`rounded-2xl border p-3.5 text-xs transition ${
            permissionSummary.allowed
              ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-400/45 bg-rose-500/15 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold">
              {permissionSummary.allowed ? (
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-rose-500" />
              )}
              <span>
                {permissionSummary.allowed ? 'RBAC Pre-Flight Passed' : 'Permission Gate Blocked'}
              </span>
            </div>
            <span className="font-mono text-[10px] opacity-80">{ACTORS[actorRole].title}</span>
          </div>

          {!permissionSummary.allowed && (
            <div className="mt-2 space-y-2">
              <p className="text-[11px]">
                Missing:{' '}
                <code className="rounded bg-rose-950/30 px-1.5 py-0.5 font-mono">
                  {permissionSummary.deniedPermissions.join(', ')}
                </code>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {permissionSummary.partialSafeAvailable && (
                  <button
                    type="button"
                    disabled={isExecuting}
                    onClick={onExecuteSafeOnly}
                    className="rounded-full bg-amber-500 px-3 py-1 text-[11px] font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-40"
                  >
                    Run Permitted Steps Only
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onEscalateRole('admin')}
                  className="rounded-full border border-indigo-400/40 bg-indigo-500/20 px-3 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-500/30 dark:text-indigo-200"
                >
                  Elevate to Admin
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!isUnrecognized && !hasClarification && steps.length > 0 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isExecuting}
            onClick={onExecuteFull}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-indigo-600 disabled:pointer-events-none disabled:opacity-40 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            {isExecuting ? 'Executing Workflow...' : 'Execute Workflow'}
          </button>
          {lastSnapshotId && (
            <button
              type="button"
              disabled={isExecuting}
              onClick={onRollbackLast}
              className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-3.5 py-2.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/25 disabled:opacity-40 dark:text-amber-300"
              title={`Rollback snapshot ${lastSnapshotId}`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo
            </button>
          )}
        </div>
      )}

      {pendingApproval && (
        <section className="rounded-2xl border border-violet-400/50 bg-violet-500/10 p-3.5 text-xs text-violet-950 dark:text-violet-100">
          <div className="font-semibold">Approval required for {pendingApproval.requiredPermission}</div>
          <div className="mt-1 text-[11px] opacity-80">
            Requested by {pendingApproval.requestedBy} at {new Date(pendingApproval.requestedAt).toLocaleTimeString()}.
            No action is executed until approval.
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <pre className="overflow-auto rounded-lg bg-white/60 p-2 text-[10px] dark:bg-slate-950/50">
              Before: {JSON.stringify(pendingApproval.preview.before, null, 2)}
            </pre>
            <pre className="overflow-auto rounded-lg bg-white/60 p-2 text-[10px] dark:bg-slate-950/50">
              After: {JSON.stringify(pendingApproval.preview.after, null, 2)}
            </pre>
          </div>
          {ACTORS[actorRole].permissions.includes(pendingApproval.requiredPermission) && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={isExecuting}
                onClick={onApprove}
                className="rounded-full bg-emerald-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
              >
                Approve & Execute
              </button>
              <button
                type="button"
                disabled={isExecuting}
                onClick={onReject}
                className="rounded-full border border-rose-400/50 px-3 py-1.5 font-semibold text-rose-800 dark:text-rose-200 disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          )}
        </section>
      )}

      <div className="max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
        {steps.map((step, idx) => {
          const meta = STATUS_BADGE[step.status];
          const Icon = meta.icon;
          const isSpinning = step.status === 'running' || step.status === 'retrying';
          return (
            <div
              key={step.id}
              style={{ animationDelay: `${idx * 35}ms` }}
              className={`animate-step-enter rounded-2xl border p-3 transition-all duration-200 ${
                step.status === 'running'
                  ? 'border-indigo-400/70 bg-indigo-500/15 shadow-sm'
                  : step.status === 'blocked' || step.status === 'failed'
                    ? 'border-rose-400/40 bg-rose-500/10'
                    : 'glass-subcard'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 font-mono text-[10px] font-bold text-indigo-700 dark:text-cyan-300">
                    {step.order}
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      {step.title}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                      {step.description}
                    </div>
                  </div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold ${meta.classes}`}
                >
                  <Icon className={`h-2.5 w-2.5 ${isSpinning ? 'animate-spin' : ''}`} />
                  {meta.label}
                </span>
              </div>

              {(step.detail || step.verification) && (
                <div className="mt-2.5 space-y-1.5 border-t border-slate-200/70 pt-2 text-[11px] dark:border-slate-800">
                  {step.detail && (
                    <div className="leading-relaxed text-slate-700 dark:text-slate-200">
                      {step.detail}
                    </div>
                  )}
                  {step.verification && (
                    <div className="glass-subcard rounded-xl px-2.5 py-1.5 font-mono text-[10px]">
                      <span className="text-slate-400">assert </span>
                      <span
                        className={
                          step.verification.passed
                            ? 'text-emerald-600 dark:text-emerald-300'
                            : 'text-rose-600 dark:text-rose-300'
                        }
                      >
                        {step.verification.actual}
                      </span>
                    </div>
                  )}
                  {step.durationMs !== undefined && (
                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                      <span>attempts: {step.attempts}</span>
                      <span>{step.durationMs}ms</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
