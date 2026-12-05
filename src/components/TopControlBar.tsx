import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Moon,
  RotateCcw,
  Shield,
  ShieldAlert,
  Sun,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { formatINR } from '../../shared/format.ts';
import { ACTORS } from '../../shared/rbac.ts';
import type { ChaosMode, RoleId } from '../../shared/types.ts';

interface TopControlBarProps {
  actorRole: RoleId;
  isAuthenticated: boolean;
  demoLoginEnabled: boolean;
  onChangeRole: (role: RoleId) => void;
  onLogin: (role: RoleId, password: string) => void;
  onLogout: () => void;
  chaosMode: ChaosMode;
  onChangeChaos: (mode: ChaosMode) => void;
  auditChainValid: boolean;
  onResetWorkspace: () => void;
  isResetting: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  ps05Score: number;
  onOpenPS05Guide: () => void;
}

const ROLE_OPTIONS: RoleId[] = ['admin', 'finance_lead', 'ops_analyst', 'viewer'];

const CHAOS_LABELS: Record<ChaosMode, { label: string; tone: string }> = {
  none: {
    label: 'Network: Healthy',
    tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  transient_503: {
    label: 'Chaos: Transient 503 (Auto-Retry)',
    tone: 'border-amber-400/50 bg-amber-500/15 text-amber-800 dark:text-amber-200',
  },
  persistent_500: {
    label: 'Chaos: Persistent 500 (Saga Rollback)',
    tone: 'border-rose-400/50 bg-rose-500/15 text-rose-800 dark:text-rose-200',
  },
  verification_drift: {
    label: 'Chaos: Post-Condition Drift',
    tone: 'border-violet-400/50 bg-violet-500/15 text-violet-800 dark:text-violet-200',
  },
};

export function TopControlBar({
  actorRole,
  isAuthenticated,
  demoLoginEnabled,
  onChangeRole,
  onLogin,
  onLogout,
  chaosMode,
  onChangeChaos,
  auditChainValid,
  onResetWorkspace,
  isResetting,
  theme,
  onToggleTheme,
  ps05Score,
  onOpenPS05Guide,
}: TopControlBarProps) {
  const actor = ACTORS[actorRole];
  const [loginPassword, setLoginPassword] = useState('');
  const [loginRole, setLoginRole] = useState<RoleId>('ops_analyst');
  const [quickLoginRole, setQuickLoginRole] = useState<RoleId>('ops_analyst');

  return (
    <header className="glass-header sticky top-0 z-30 transition-colors duration-300">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Crisp Architectural Brand */}
        <div className="flex items-center gap-3">
          <div className="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-md shadow-slate-900/15 dark:bg-gradient-to-br dark:from-indigo-500 dark:to-cyan-500">
            <Cpu className="h-5 w-5" />
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-500 dark:border-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
                WebIntentOS
              </span>
              <span className="rounded-full border border-indigo-300/60 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:border-indigo-400/30 dark:text-indigo-300">
                SNH-WD-05
              </span>
            </div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              NexusOps INR Control Plane • Intent-Compiled Cockpit
            </p>
          </div>
        </div>

        {/* Telemetry & Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              auditChainValid
                ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-400/50 bg-rose-500/15 text-rose-700 dark:text-rose-300'
            }`}
            title="Cryptographic SHA-256 Audit Chain Integrity"
          >
            {auditChainValid ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">SHA-256:</span>
            <span>{auditChainValid ? 'Verified' : 'Alert'}</span>
          </div>

          {isAuthenticated && actorRole === 'admin' && <div className="flex items-center gap-1.5">
            <Zap
              className={`h-3.5 w-3.5 ${
                chaosMode === 'none'
                  ? 'text-emerald-500'
                  : 'animate-pulse text-amber-400'
              }`}
            />
            <select
              aria-label="Failure Simulation Mode"
              value={chaosMode}
              onChange={(e) => onChangeChaos(e.target.value as ChaosMode)}
              className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold outline-none transition ${CHAOS_LABELS[chaosMode].tone}`}
            >
              {(Object.keys(CHAOS_LABELS) as ChaosMode[]).map((mode) => (
                <option
                  key={mode}
                  value={mode}
                  className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                >
                  {CHAOS_LABELS[mode].label}
                </option>
              ))}
            </select>
          </div>}

          <div className="glass-subcard flex items-center gap-2 rounded-full px-3.5 py-1">
            <Shield className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <div className="flex flex-col">
              {demoLoginEnabled ? (
                <>
                  {isAuthenticated ? (
                    <select
                      aria-label="Quick login as demo role"
                      title="Demo role quick-login is enabled by server configuration."
                      value={actorRole}
                      onChange={(e) => onChangeRole(e.target.value as RoleId)}
                      className="cursor-pointer bg-transparent text-xs font-semibold text-slate-900 outline-none dark:text-slate-100"
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r} value={r} className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100">
                          {ACTORS[r].title} ({ACTORS[r].name})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="flex items-center gap-1">
                      <select
                        aria-label="Quick login as demo role"
                        value={quickLoginRole}
                        onChange={(e) => setQuickLoginRole(e.target.value as RoleId)}
                        className="max-w-36 bg-transparent text-xs font-semibold text-slate-900 outline-none dark:text-slate-100"
                      >
                        {ROLE_OPTIONS.map((r) => (
                          <option key={r} value={r}>{ACTORS[r].title}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onChangeRole(quickLoginRole)}
                        className="text-xs font-bold text-indigo-700 dark:text-cyan-300"
                      >
                        Quick login
                      </button>
                    </div>
                  )}
                  {isAuthenticated && (
                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                      Demo quick-login · simulated identity
                    </span>
                  )}
                  {isAuthenticated && (
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {actor.permissions.length} perms • Cap {formatINR(actor.maxRefundAmount)}
                    </span>
                  )}
                </>
              ) : isAuthenticated ? (
                <>
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {actor.title} ({actor.name})
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Signed in · server-verified session
                  </span>
                  <button type="button" onClick={onLogout} className="text-[10px] font-semibold text-indigo-700 dark:text-cyan-300">
                    Sign out
                  </button>
                </>
              ) : (
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    onLogin(loginRole, loginPassword);
                    setLoginPassword('');
                  }}
                >
                  <select
                    aria-label="Username"
                    value={loginRole}
                    onChange={(event) => setLoginRole(event.target.value as RoleId)}
                    className="max-w-36 bg-transparent text-xs font-semibold text-slate-900 outline-none dark:text-slate-100"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <input
                    aria-label="Password"
                    type="password"
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(event) => setLoginPassword(event.target.value)}
                    placeholder="Password"
                    className="w-24 rounded-md border border-slate-300 bg-white/70 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900/70"
                  />
                  <button type="submit" className="text-xs font-bold text-indigo-700 dark:text-cyan-300">
                    Sign in
                  </button>
                </form>
              )}
            </div>
          </div>

          {isAuthenticated && actorRole === 'admin' && <button
            type="button"
            onClick={onOpenPS05Guide}
            className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300/70 bg-indigo-50/90 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-400/35 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25"
            title="Interactive PS-05 (SNH-WD-05) capability tester"
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>PS-05 Guide ({ps05Score}/7)</span>
          </button>}

          <button
            type="button"
            onClick={onToggleTheme}
            className="glass-subcard inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-700 transition hover:scale-105 hover:text-indigo-600 dark:text-slate-200 dark:hover:text-cyan-300"
            title={theme === 'dark' ? 'Switch to Classic Pearl Glass' : 'Switch to Royal Midnight Glass'}
            aria-label="Toggle Theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onResetWorkspace}
            disabled={isResetting}
            className="glass-subcard inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:scale-[1.02] hover:text-slate-950 disabled:opacity-50 dark:text-slate-200 dark:hover:text-white"
            title="Reset ledger, reports, and audit trail to initial seed state"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${isResetting ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">Reset Demo</span>
          </button>
        </div>
      </div>

      {chaosMode !== 'none' && (
        <div className="border-t border-amber-400/25 bg-amber-500/15 px-4 py-1.5 text-center text-xs font-semibold text-amber-800 dark:text-amber-200">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            Fault Injection Armed ({chaosMode}): Workflow execution will test live failure recovery & assertions.
          </span>
        </div>
      )}
    </header>
  );
}
