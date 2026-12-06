import {
  BarChart3,
  Box,
  CreditCard,
  History,
  LayoutDashboard,
} from 'lucide-react';
import type { AppView } from '../../shared/types.ts';

const NAV_ITEMS: { id: AppView; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'catalog', label: 'Catalog', icon: Box },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'audit', label: 'Audit', icon: History },
];

interface AppSidebarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
}

export function AppSidebar({ activeView, onNavigate }: AppSidebarProps) {
  return (
    <aside className="app-sidebar">
      <a className="sidebar-brand" href="#workspace" aria-label="WebIntentOS home">
        <span className="sidebar-brand-mark" aria-hidden="true">W</span>
        <span>
          <strong>WebIntentOS</strong>
          <small>NexusOps workspace</small>
        </span>
      </a>
      <nav className="sidebar-navigation" aria-label="Workspace navigation">
        <p className="sidebar-label">Workspace</p>
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            data-testid={`nav-${id}`}
            className={`sidebar-link${activeView === id ? ' is-active' : ''}`}
            onClick={() => onNavigate(id)}
            aria-current={activeView === id ? 'page' : undefined}
          >
            <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
            <span>{id === 'catalog' ? 'Catalog & Compare' : id === 'payments' ? 'Payments' : id === 'reports' ? 'Reports' : id === 'audit' ? 'Audit trail' : label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-footer">
        <span className="sidebar-status-dot" aria-hidden="true" />
        <span>Demo workspace</span>
      </div>
    </aside>
  );
}
