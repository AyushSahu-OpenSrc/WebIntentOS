import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  HelpCircle,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Terminal,
  Wand2,
} from 'lucide-react';
import type { ClarificationRequest, WorkflowPlan } from '../../shared/types.ts';

interface IntentCommandBarProps {
  input: string;
  onChangeInput: (val: string) => void;
  onCompile: (customText?: string) => void;
  onCompileAndRun: (customText?: string) => void;
  isCompiling: boolean;
  isExecuting: boolean;
  activePlan: WorkflowPlan | null;
  onResolveClarification: (field: ClarificationRequest['field'], selectedIds: string[]) => void;
  isRailOpen: boolean;
  onToggleRail: () => void;
}

const DEMO_SCENARIOS = [
  {
    label: 'Compare 3 Products',
    prompt: 'Compare AeroDock Pro X4, NovaSlate Compute S2, and VaultEdge HSM-9',
    tag: 'Catalog',
  },
  {
    label: 'Ambiguous Compare',
    prompt: 'I need to compare these three products',
    tag: 'Clarify',
  },
  {
    label: 'Why PAY-8942 Failed?',
    prompt: 'Find why payment PAY-8942 failed',
    tag: 'Forensics',
  },
  {
    label: 'Diagnose + Refund PAY-8942',
    prompt: 'Find why payment PAY-8942 failed and refund it',
    tag: 'RBAC Gate',
  },
  {
    label: 'Last Month Report + CSV',
    prompt: "Prepare report using last month's data and export CSV",
    tag: 'Report',
  },
  {
    label: 'Verify Audit Chain',
    prompt: 'Verify audit trail hash integrity',
    tag: 'SHA-256',
  },
];

export function IntentCommandBar({
  input,
  onChangeInput,
  onCompile,
  onCompileAndRun,
  isCompiling,
  isExecuting,
  activePlan,
  onResolveClarification,
  isRailOpen,
  onToggleRail,
}: IntentCommandBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedClarifyIds, setSelectedClarifyIds] = useState<string[]>([]);

  useEffect(() => {
    setSelectedClarifyIds([]);
  }, [activePlan?.id]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const clarification = activePlan?.parsed.clarification;

  const toggleClarifyOption = (id: string, maxSelect: number) => {
    setSelectedClarifyIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (maxSelect === 1) return [id];
      if (prev.length >= maxSelect) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  return (
    <section className="command-section mx-auto max-w-[1680px] px-4 pt-5 sm:px-6" aria-label="Intent workflow">
      <div className="command-panel glass-panel transition-all duration-300">
        <div className="command-heading">
          <div>
            <p className="command-eyebrow">Intent workspace</p>
            <h2>What would you like to accomplish?</h2>
          </div>
          <span className="command-shortcut" aria-hidden="true">
            <span>Ctrl / ⌘</span> K
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCompileAndRun();
          }}
          className="command-form"
        >
          <div className="command-input glass-subcard">
            <Terminal aria-hidden="true" className="command-input-icon" />
            <input
              ref={inputRef}
              data-testid="intent-input"
              id="intent-input"
              type="text"
              value={input}
              onChange={(e) => onChangeInput(e.target.value)}
              aria-label="Describe the outcome you want"
              placeholder='For example, “Find why payment PAY-8942 failed”'
              className="command-input-field"
            />
          </div>

          <div className="command-actions">
            <button
              type="button"
              data-testid="plan-workflow"
              onClick={() => onCompile()}
              disabled={isCompiling || isExecuting || !input.trim()}
              className="command-button command-button-plan"
              title="Plan workflow"
            >
              <Wand2 aria-hidden="true" />
              <span>Plan workflow</span>
            </button>
            <button
              type="submit"
              data-testid="run-workflow"
              disabled={isCompiling || isExecuting || !input.trim()}
              className="command-button command-button-run"
              title="Run workflow"
            >
              <Play aria-hidden="true" />
              <span>{isExecuting ? 'Running…' : 'Run workflow'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleRail}
              className={`command-button command-button-rail ${
                isRailOpen
                  ? 'is-active'
                  : ''
              }`}
              title={isRailOpen ? 'Close execution plan panel' : 'Open execution plan panel'}
              aria-label={isRailOpen ? 'Close execution plan panel' : 'Open execution plan panel'}
              aria-pressed={isRailOpen}
            >
              {isRailOpen ? <PanelRightClose aria-hidden="true" /> : <PanelRightOpen aria-hidden="true" />}
              <span>Execution plan{activePlan ? ` · ${activePlan.steps.length}` : ''}</span>
            </button>
          </div>
        </form>

        <div className="scenario-row">
          <span className="scenario-heading">Try a scenario</span>
          <div className="scenario-rail" role="group" aria-label="Example workflow scenarios">
            {DEMO_SCENARIOS.map((sc) => (
              <button
                key={sc.label}
                type="button"
                data-testid={`scenario-${sc.tag.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onClick={() => {
                  onChangeInput(sc.prompt);
                  onCompile(sc.prompt);
                }}
                className="scenario-chip"
              >
                <span className="scenario-tag">{sc.tag}</span>
                <span>{sc.label}</span>
              </button>
            ))}
          </div>
        </div>

        {activePlan && activePlan.steps.length > 0 && !clarification && (
          <div className="command-plan-summary">
            <span>
              Manual: <strong>{activePlan.parsed.traditionalManualSteps} clicks</strong>
            </span>
            <ArrowRight aria-hidden="true" />
            <span>
              WebIntentOS: <strong>{activePlan.steps.length} verified steps</strong>
              <span className="command-time-saved">
                (~{activePlan.parsed.estimatedTimeSavedSec}s saved)
              </span>
            </span>
          </div>
        )}

        {clarification && (
          <div className="animate-view-enter rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 backdrop-blur-md">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                  <HelpCircle className="h-4 w-4" />
                  Clarification Required Before Execution
                </div>
                <p className="text-xs text-amber-900/85 dark:text-amber-100/90">
                  {clarification.reason}
                </p>
              </div>
              <button
                type="button"
                disabled={selectedClarifyIds.length < clarification.minSelect}
                onClick={() =>
                  onResolveClarification(clarification.field, selectedClarifyIds)
                }
                className="shrink-0 rounded-full bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Resolve & Compile ({selectedClarifyIds.length}/{clarification.minSelect}+ selected)
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {clarification.options.map((opt) => {
                const chosen = selectedClarifyIds.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleClarifyOption(opt.id, clarification.maxSelect)}
                    className={`glass-subcard flex items-start justify-between gap-2 rounded-2xl p-3 text-left transition-all duration-150 ${
                      chosen
                        ? 'border-amber-400 bg-amber-500/20 shadow-sm'
                        : 'hover:border-amber-400/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {opt.label}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {opt.sublabel}
                      </div>
                    </div>
                    <div
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        chosen
                          ? 'border-amber-400 bg-amber-400 text-slate-950'
                          : 'border-slate-400 dark:border-slate-600'
                      }`}
                    >
                      {chosen && <Check className="h-3 w-3 stroke-[3]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
