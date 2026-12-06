import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Hash,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import type { AuditEntry } from '../../shared/types.ts';

interface AuditViewProps {
  auditTrail: AuditEntry[];
  verifyBanner: { valid: boolean; checkedCount: number } | null;
  highlightSection: string | null;
  onVerifyChain: () => void;
  onReplayIntent: (intentText: string) => void;
  onRollbackSnapshot: (snapshotId: string) => void;
}

export function AuditView({
  auditTrail,
  verifyBanner,
  highlightSection,
  onVerifyChain,
  onReplayIntent,
  onRollbackSnapshot,
}: AuditViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(auditTrail[0]?.id ?? null);

  return (
    <div className="animate-view-enter space-y-4">
      <div
        className={`glass-panel flex flex-col gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:justify-between ${
          highlightSection === 'audit:chain' ? 'intent-active-ring' : ''
        }`}
      >
        <div>
          <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
            <Hash className="h-4 w-4 text-cyan-500" />
            Tamper-Evident Hash-Chained Action Trail
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Every workflow execution, RBAC gate check, recovery, and state diff is SHA-256 linked (
            <code className="font-mono text-indigo-600 dark:text-cyan-300">prevHash → hash</code>).
          </p>
        </div>

        <button
          type="button"
          data-testid="verify-audit-chain"
          onClick={onVerifyChain}
          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:scale-105"
        >
          <ShieldCheck className="h-4 w-4" />
          Verify SHA-256 Chain
        </button>
      </div>

      {verifyBanner && (
        <div
          className={`animate-view-enter flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            verifyBanner.valid
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-400/50 bg-rose-500/15 text-rose-800 dark:text-rose-200'
          }`}
        >
          {verifyBanner.valid ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-rose-500" />
          )}
          <span>
            {verifyBanner.valid
              ? `Cryptographic Verification Passed: All ${verifyBanner.checkedCount} audit entries form an unbroken SHA-256 hash chain.`
              : `Tamper Alert: Hash chain broken across ${verifyBanner.checkedCount} entries!`}
          </span>
        </div>
      )}

      <div className="space-y-2.5">
        {auditTrail.map((entry) => {
          const isOpen = expandedId === entry.id;
          return (
            <div key={entry.id} className="glass-panel overflow-hidden rounded-3xl transition">
              <div
                onClick={() => setExpandedId(isOpen ? null : entry.id)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4 transition hover:bg-white/10"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700 dark:text-cyan-300">
                    #{entry.index}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                      {entry.intentText}
                    </div>
                    <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.summary}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="glass-subcard rounded-full px-2.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                    {entry.actorName} ({entry.actorRole})
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                      entry.status === 'success'
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : entry.status === 'blocked'
                          ? 'border-rose-400/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : entry.status === 'recovered'
                            ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                            : 'border-amber-400/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {entry.status}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">{entry.durationMs}ms</span>
                </div>
              </div>

              {isOpen && (
                <div className="space-y-3 border-t border-slate-200/70 p-4 text-xs dark:border-slate-800">
                  <div className="grid grid-cols-1 gap-2 font-mono text-[11px] md:grid-cols-2">
                    <div className="glass-subcard rounded-2xl p-3">
                      <span className="text-slate-400">prevHash: </span>
                      <span className="break-all text-slate-700 dark:text-slate-300">
                        {entry.prevHash}
                      </span>
                    </div>
                    <div className="glass-subcard rounded-2xl p-3">
                      <span className="text-slate-400">entryHash: </span>
                      <span className="break-all text-indigo-600 dark:text-cyan-300">
                        {entry.hash}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Permissions Verified:
                    </span>
                    {entry.permissionsChecked.length > 0 ? (
                      entry.permissionsChecked.map((p) => (
                        <span
                          key={p}
                          className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] text-indigo-700 dark:text-indigo-300"
                        >
                          {p}
                        </span>
                      ))
                    ) : (
                      <span className="font-mono text-[10px] text-slate-400">none</span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    <div className="glass-subcard rounded-2xl p-3">
                      <div className="mb-1 font-mono text-[10px] font-semibold uppercase text-slate-400">
                        State Before
                      </div>
                      <pre className="overflow-x-auto font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {JSON.stringify(entry.stateDiff.before, null, 2)}
                      </pre>
                    </div>
                    <div className="glass-subcard rounded-2xl p-3">
                      <div className="mb-1 font-mono text-[10px] font-semibold uppercase text-slate-400">
                        State After
                      </div>
                      <pre className="overflow-x-auto font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                        {JSON.stringify(entry.stateDiff.after, null, 2)}
                      </pre>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="font-mono text-[10px] text-slate-400">
                      Timestamp: {new Date(entry.timestamp).toLocaleString()}
                    </span>
                    <div className="flex items-center gap-2">
                      {entry.replayable && (
                        <button
                          type="button"
                          onClick={() => onReplayIntent(entry.intentText)}
                          className="inline-flex items-center gap-1 rounded-full border border-indigo-400/40 bg-indigo-500/15 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-500/25 dark:text-indigo-200"
                        >
                          <Play className="h-3 w-3" />
                          Replay Workflow
                        </button>
                      )}
                      {entry.snapshotId && (
                        <button
                          type="button"
                          onClick={() => onRollbackSnapshot(entry.snapshotId!)}
                          className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-500/25 dark:text-amber-200"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Rollback to Pre-Mutation Snapshot
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
