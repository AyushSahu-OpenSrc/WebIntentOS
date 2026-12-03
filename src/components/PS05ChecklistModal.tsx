import { CheckCircle2, Circle, Play, ShieldCheck, X } from 'lucide-react';
import type { ChaosMode, RoleId } from '../../shared/types.ts';

export interface PS05Progress {
  intentInterpretation: boolean;
  workflowGeneration: boolean;
  permissionValidation: boolean;
  stateExecution: boolean;
  stateVerification: boolean;
  failureAndClarification: boolean;
  auditTrail: boolean;
}

interface PS05ChecklistModalProps {
  open: boolean;
  onClose: () => void;
  progress: PS05Progress;
  onRunGuidedTest: (config: {
    prompt: string;
    role?: RoleId;
    chaos?: ChaosMode;
    compileOnly?: boolean;
  }) => void;
}

export function PS05ChecklistModal({
  open,
  onClose,
  progress,
  onRunGuidedTest,
}: PS05ChecklistModalProps) {
  if (!open) return null;

  const items: {
    key: keyof PS05Progress;
    title: string;
    psRequirement: string;
    howItWorks: string;
    buttonLabel: string;
    config: { prompt: string; role?: RoleId; chaos?: ChaosMode; compileOnly?: boolean };
  }[] = [
    {
      key: 'intentInterpretation',
      title: '1. Intent Interpretation (Natural Language → AST)',
      psRequirement: 'Understand user goals without requiring menu knowledge.',
      howItWorks:
        'Resolves natural phrasing, customer names ("Vanguard"), dates ("last month"), and budget limits ("under ₹10000").',
      buttonLabel: 'Test: "Why did Vanguard payment fail?"',
      config: { prompt: 'Why did Vanguard payment fail?' },
    },
    {
      key: 'workflowGeneration',
      title: '2. Shortest-Path Workflow Generation',
      psRequirement: 'Dynamically construct the shortest valid interaction workflow.',
      howItWorks:
        'Compiles minimal atomic steps across Catalog/Payments/Reports and skips redundant navigation.',
      buttonLabel: 'Test: Compare 3 SKUs',
      config: {
        prompt: 'Compare AeroDock Pro X4, NovaSlate Compute S2, and VaultEdge HSM-9',
      },
    },
    {
      key: 'permissionValidation',
      title: '3. Dual-Layer RBAC Permission Validation',
      psRequirement: 'Validate permissions before and during state mutation.',
      howItWorks:
        'Switches to Ops Analyst & runs Diagnose + Refund — RBAC Gate blocks refund while offering Safe Sub-Workflow.',
      buttonLabel: 'Test RBAC Block',
      config: {
        prompt: 'Find why payment PAY-8942 failed and refund it',
        role: 'ops_analyst',
      },
    },
    {
      key: 'stateExecution',
      title: '4. Real App & API State Manipulation (Not a Chatbot)',
      psRequirement: 'Manipulate actual application state and persistent backend records.',
      howItWorks:
        'Navigates to Reports Studio, aggregates live November 2026 payments, and downloads CSV.',
      buttonLabel: 'Test Report + CSV',
      config: {
        prompt: "Prepare report using last month's data and export CSV",
        role: 'finance_lead',
      },
    },
    {
      key: 'stateVerification',
      title: '5. Post-Condition State Verification',
      psRequirement: 'Verify Expected vs Actual assertions after every step.',
      howItWorks:
        'Runs every workflow step through assert checks (e.g. transactionCount === rows.length).',
      buttonLabel: 'Test Drift Catch + Rollback',
      config: {
        prompt: "Prepare report using last month's data",
        chaos: 'verification_drift',
      },
    },
    {
      key: 'failureAndClarification',
      title: '6. Failure Detection, Auto-Retry & Clarification',
      psRequirement: 'Recover from failures or request targeted clarification.',
      howItWorks:
        'Detects ambiguous requests ("compare these three products") with an inline picker, and auto-retries HTTP 503.',
      buttonLabel: 'Test Clarification Picker',
      config: {
        prompt: 'I need to compare these three products',
        compileOnly: true,
      },
    },
    {
      key: 'auditTrail',
      title: '7. Auditable Hash-Chained Action History',
      psRequirement: 'Provide tamper-evident action trail, replay, and rollback.',
      howItWorks:
        'Seals every workflow with SHA-256 prevHash → hash links, JSON state diffs, and snapshot undo.',
      buttonLabel: 'Verify SHA-256 Chain',
      config: { prompt: 'Verify audit trail hash integrity' },
    },
  ];

  const completedCount = Object.values(progress).filter(Boolean).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm">
      <div className="glass-panel animate-view-enter max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Problem Statement 05 (SNH-WD-05) Interactive Verification
            </div>
            <h2 className="font-display mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
              WebIntentOS Capability Checklist ({completedCount}/7 Verified)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Click any button below to run an end-to-end live demonstration of that exact PS-05 requirement.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-subcard rounded-full p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            aria-label="Close PS-05 Guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {items.map((item) => {
            const done = progress[item.key];
            return (
              <div
                key={item.key}
                className="glass-subcard flex flex-col justify-between gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3">
                  {done ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
                  ) : (
                    <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300 dark:text-slate-600" />
                  )}
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {item.title}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-indigo-600 dark:text-cyan-300">
                      {item.psRequirement}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {item.howItWorks}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onRunGuidedTest(item.config);
                    onClose();
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                >
                  <Play className="h-3 w-3 fill-current" />
                  {item.buttonLabel}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
