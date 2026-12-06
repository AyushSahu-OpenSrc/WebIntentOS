import { CheckCircle2, ChevronDown, Moon, RotateCcw, ShieldAlert, Sun, Zap } from 'lucide-react';
import { useState } from 'react';
import { formatINR } from '../../shared/format.ts';
import { ACTORS } from '../../shared/rbac.ts';
import type { ChaosMode, RoleId } from '../../shared/types.ts';

interface TopControlBarProps {
  actorRole: RoleId;
  demoLoginEnabled: boolean;
  onChangeRole: (role: RoleId) => void;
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

const CHAOS_OPTIONS: { value: ChaosMode; label: string }[] = [
  { value: 'none', label: 'Healthy network' },
  { value: 'transient_503', label: 'Transient 503 · auto-retry' },
  { value: 'persistent_500', label: 'Persistent 500 · fail fast' },
  { value: 'verification_drift', label: 'Post-condition drift' },
];

export function TopControlBar({
  actorRole,
  demoLoginEnabled,
  onChangeRole,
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
  const [controlsOpen, setControlsOpen] = useState(false);
  const actor = ACTORS[actorRole];

  return (
    <header className="workspace-topbar">
      <div className="workspace-context">
        <span className="workspace-context-label">NexusOps</span>
        <span className="workspace-context-divider" aria-hidden="true">/</span>
        <span>{actor.title}</span>
      </div>
      <div className="topbar-actions">
        <span className={`chain-indicator${auditChainValid ? '' : ' is-invalid'}`} title="Audit chain integrity">
          {auditChainValid
            ? <CheckCircle2 aria-hidden="true" size={15} />
            : <ShieldAlert aria-hidden="true" size={15} />}
          <span>{auditChainValid ? 'Chain verified' : 'Chain alert'}</span>
        </span>

        {demoLoginEnabled && (
          <label className="role-switcher">
            <span className="sr-only">Quick login as demo role</span>
            <select
              data-testid="role-switcher"
              aria-label="Quick login as demo role"
              value={actorRole}
              onChange={(event) => onChangeRole(event.target.value as RoleId)}
            >
              {ROLE_OPTIONS.map((role) => (
                <option key={role} value={role}>{ACTORS[role].title}</option>
              ))}
            </select>
          </label>
        )}

        {actorRole === 'admin' && (
          <div className="demo-controls">
            <button
              type="button"
              data-testid="demo-controls-toggle"
              className="toolbar-button"
              aria-label="Demo controls"
              aria-expanded={controlsOpen}
              onClick={() => setControlsOpen((open) => !open)}
            >
              <Zap aria-hidden="true" size={16} />
              Demo controls
              <ChevronDown aria-hidden="true" size={14} />
            </button>
            {controlsOpen && (
              <div className="demo-controls-menu">
                <label htmlFor="chaos-mode">Failure simulation</label>
                <select
                  data-testid="chaos-mode"
                  id="chaos-mode"
                  value={chaosMode}
                  onChange={(event) => onChangeChaos(event.target.value as ChaosMode)}
                >
                  {CHAOS_OPTIONS.map(({ value, label }) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="reset-demo-data"
                  className="demo-control-action"
                  disabled={isResetting}
                  onClick={onResetWorkspace}
                >
                  <RotateCcw aria-hidden="true" size={15} />
                  {isResetting ? 'Resetting workspace…' : 'Reset demo data'}
                </button>
              </div>
            )}
          </div>
        )}

        {actorRole === 'admin' && (
          <button type="button" className="toolbar-button guide-button" onClick={onOpenPS05Guide}>
            PS-05 guide <span>{ps05Score}/7</span>
          </button>
        )}

        <button
          type="button"
          className="theme-toggle"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        >
          {theme === 'dark'
            ? <Sun aria-hidden="true" size={17} />
            : <Moon aria-hidden="true" size={17} />}
        </button>

        <button type="button" className="toolbar-link" onClick={onLogout}>Sign out</button>
      </div>
      <span className="sr-only">
        {actor.permissions.length} permissions; refund cap {formatINR(actor.maxRefundAmount)}
      </span>
    </header>
  );
}
