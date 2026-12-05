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
      <div className="command-panel glass-panel rounded-3xl p-4 sm:p-5 space-y-3.5 transition-all duration-300">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCompileAndRun();
          }}
          className="flex flex-col gap-2.5 lg:flex-row lg:items-center"
        >
          <div className="command-input glass-subcard relative flex-1 rounded-full transition-all focus-within:border-indigo-500 focus-within:ring-4 focus-within:ring-indigo-500/12">
            <div className="pointer-events-none absolute inset-y-0 left-4 flex items-center">
              <Terminal className="h-4 w-4 text-indigo-600 dark:text-cyan-400" />
            </div>
            <input
              ref={inputRef}
              id="intent-input"
              type="text"
              value={input}
              onChange={(e) => onChangeInput(e.target.value)}
              aria-label="Describe the outcome you want"
              placeholder='What do you need to do? Try “Compare 3 products under ₹10,000”'
              className="w-full bg-transparent py-3 pl-11 pr-20 text-sm font-medium text-slate-900 placeholder-slate-400 outline-none dark:text-white dark:placeholder-slate-500"
            />
            <kbd className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-full border border-slate-300/70 bg-slate-100/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-500 sm:inline-block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              Ctrl+K
            </kbd>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onCompile()}
              disabled={isCompiling || isExecuting || !input.trim()}
              className="glass-subcard inline-flex items-center gap-1.5 rounded-full px-4 py-3 text-xs font-semibold text-slate-700 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/60 disabled:pointer-events-none disabled:opacity-40 dark:text-slate-200"
            >
              <Wand2 className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
              Plan workflow
            </button>
            <button
              type="submit"
              disabled={isCompiling || isExecuting || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-5 py-3 text-xs font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-indigo-600 disabled:pointer-events-none disabled:opacity-40 dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {isExecuting ? 'Running…' : 'Run workflow'}
            </button>
            <button
              type="button"
              onClick={onToggleRail}
              className={`glass-subcard inline-flex items-center gap-1.5 rounded-full px-3.5 py-3 text-xs font-semibold transition ${
                isRailOpen
                  ? 'border-indigo-400/60 text-indigo-700 dark:text-cyan-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
              title={isRailOpen ? 'Expand dashboard to full width' : 'Open execution plan panel'}
            >
              {isRailOpen ? (
                <>
                  <PanelRightClose className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Full Dashboard</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="h-3.5 w-3.5" />
                  <span>
                    Plan{activePlan ? ` (${activePlan.steps.length})` : ''}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              Try a scenario
            </span>
            {DEMO_SCENARIOS.map((sc) => (
              <button
                key={sc.label}
                type="button"
                onClick={() => {
                  onChangeInput(sc.prompt);
                  onCompile(sc.prompt);
                }}
                className="glass-subcard group inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-slate-700 transition-all duration-150 hover:-translate-y-0.5 hover:border-indigo-400/60 hover:text-indigo-700 dark:text-slate-300 dark:hover:text-cyan-300"
              >
                <span>{sc.label}</span>
              </button>
            ))}
          </div>

          {activePlan && activePlan.steps.length > 0 && !clarification && (
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/35 bg-cyan-500/10 px-3 py-1 text-xs">
              <span className="font-mono text-slate-500 dark:text-slate-300">
                Manual: {activePlan.parsed.traditionalManualSteps} clicks
              </span>
              <ArrowRight className="h-3 w-3 text-cyan-500" />
              <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                WebIntentOS: {activePlan.steps.length} verified steps (~
                {activePlan.parsed.estimatedTimeSavedSec}s saved)
              </span>
            </div>
          )}
        </div>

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
