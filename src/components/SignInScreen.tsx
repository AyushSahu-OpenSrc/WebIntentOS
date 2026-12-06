import { ArrowRight, KeyRound, ShieldCheck, WifiOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ACTORS } from '../../shared/rbac.ts';
import type { RoleId } from '../../shared/types.ts';

const ROLE_OPTIONS: { role: RoleId; summary: string; permissions: string }[] = [
  { role: 'ops_analyst', summary: 'Investigate payment issues and run permitted operations.', permissions: 'Diagnosis · flags · reports' },
  { role: 'finance_lead', summary: 'Review payment cases and approve financial actions.', permissions: 'Refunds up to ₹50,000 · reports' },
  { role: 'admin', summary: 'Manage demo controls and authorize sensitive workflows.', permissions: 'All demo permissions · rollback' },
  { role: 'viewer', summary: 'Inspect records and verify the audit trail.', permissions: 'Read-only · audit verification' },
];

interface SignInScreenProps {
  demoLoginEnabled: boolean;
  connectionUnavailable: boolean;
  sessionNotice?: string;
  onQuickLogin: (role: RoleId) => Promise<boolean>;
  onLogin: (role: RoleId, password: string) => Promise<{ ok: boolean; message?: string }>;
  onRetry: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export function SignInScreen({
  demoLoginEnabled,
  connectionUnavailable,
  sessionNotice,
  onQuickLogin,
  onLogin,
  onRetry,
  theme,
  onToggleTheme,
}: SignInScreenProps) {
  const [role, setRole] = useState<RoleId>('ops_analyst');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const result = await onLogin(role, password);
      if (result.ok) {
        setPassword('');
        return;
      }
      setError(result.message ?? 'Sign-in failed. Check your credentials and try again.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Sign-in failed unexpectedly. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="signin-page">
      <button
        className="theme-toggle signin-theme-toggle"
        type="button"
        onClick={onToggleTheme}
        aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      >
        {theme === 'dark' ? 'Light theme' : 'Dark theme'}
      </button>
      <section className="signin-card" aria-labelledby="signin-title">
        <div className="signin-brand">
          <span className="sidebar-brand-mark" aria-hidden="true">W</span>
          <span>WebIntentOS <span className="brand-divider">/</span> NexusOps</span>
        </div>

        {connectionUnavailable ? (
          <div className="connection-state" role="alert">
            <span className="state-icon state-icon-danger"><WifiOff aria-hidden="true" size={20} /></span>
            <p className="eyebrow">Connection problem</p>
            <h1 id="signin-title">Can’t reach the server</h1>
            <p>WebIntentOS could not check your session. Check your connection, then try again.</p>
            <button type="button" className="button-primary signin-submit" onClick={onRetry}>
              Retry connection <ArrowRight aria-hidden="true" size={16} />
            </button>
          </div>
        ) : (
          <>
            <p className="eyebrow">Secure workspace</p>
            <h1 id="signin-title">Sign in to continue</h1>
            <p className="signin-intro">
              Access the operations workspace with a verified server session.
            </p>

            {sessionNotice && <p className="signin-notice" role="status">{sessionNotice}</p>}

            {demoLoginEnabled ? (
              <>
                <div className="quick-login-heading">
                  <span><ShieldCheck aria-hidden="true" size={16} /> Reviewer access</span>
                  <span className="demo-label">Simulated identity</span>
                </div>
                <div className="role-grid">
                  {ROLE_OPTIONS.map(({ role: roleId, summary, permissions }) => (
                    <button
                      key={roleId}
                      type="button"
                      data-testid={`quick-login-${roleId}`}
                      className="role-card"
                      onClick={async () => {
                        setError(null);
                        setIsSubmitting(true);
                        try {
                          const success = await onQuickLogin(roleId);
                          if (!success) setError('Quick login did not complete. Please try again.');
                        } catch (error) {
                          setError(error instanceof Error ? error.message : 'Quick login failed unexpectedly. Please try again.');
                        } finally {
                          setIsSubmitting(false);
                        }
                      }}
                      disabled={isSubmitting}
                    >
                      <span className="role-card-top">
                        <strong>{ACTORS[roleId].title}</strong>
                        <ArrowRight aria-hidden="true" size={16} />
                      </span>
                      <span className="role-card-summary">{summary}</span>
                      <span className="role-card-permissions">{permissions}</span>
                    </button>
                  ))}
                </div>
                <p className="signin-footnote">
                  Demo access uses seeded data. Anyone can select a role, including Admin; this is not production authentication.
                </p>
              </>
            ) : (
              <form className="signin-form" onSubmit={(event) => void submitPassword(event)}>
                <label htmlFor="signin-role">Account role</label>
                <select
                  id="signin-role"
                  value={role}
                  onChange={(event) => setRole(event.target.value as RoleId)}
                  disabled={isSubmitting}
                >
                  {ROLE_OPTIONS.map(({ role: roleId }) => (
                    <option key={roleId} value={roleId}>{ACTORS[roleId].title}</option>
                  ))}
                </select>

                <label htmlFor="signin-password">Password</label>
                <div className="password-field">
                  <KeyRound aria-hidden="true" size={16} />
                  <input
                    id="signin-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    disabled={isSubmitting}
                  />
                </div>
                <p className="signin-help">
                  Use the password supplied by the service operator. There is no shared default password.
                </p>
                {error && <p className="signin-error" role="alert">{error}</p>}
                <button className="button-primary signin-submit" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Signing in…' : 'Sign in'}
                  {!isSubmitting && <ArrowRight aria-hidden="true" size={16} />}
                </button>
              </form>
            )}

            {demoLoginEnabled && error && <p className="signin-error" role="alert">{error}</p>}
          </>
        )}
      </section>
      <p className="signin-caption">Intent-based workflows · permission checks · verified outcomes</p>
    </main>
  );
}
