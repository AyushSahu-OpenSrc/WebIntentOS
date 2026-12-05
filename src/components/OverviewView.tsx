import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Box,
  CheckCircle2,
  CreditCard,
  History,
  ShieldCheck,
} from 'lucide-react';
import { formatINR } from '../../shared/format.ts';
import type { AppView, AuditEntry, Payment, Product } from '../../shared/types.ts';
import {
  type DonutSlice,
  PaymentHealthDonut,
} from './CircularTelemetry.tsx';

interface OverviewViewProps {
  products: Product[];
  payments: Payment[];
  auditTrail: AuditEntry[];
  auditChainValid: boolean;
  isExecuting: boolean;
  onNavigate: (view: AppView) => void;
  onNavigatePaymentsWithFilter: (status: Payment['status'] | 'all') => void;
  onTriggerIntent: (prompt: string) => void;
  highlightSection: string | null;
}

export function OverviewView({
  products,
  payments,
  auditTrail,
  auditChainValid,
  isExecuting,
  onNavigate,
  onNavigatePaymentsWithFilter,
  onTriggerIntent,
  highlightSection,
}: OverviewViewProps) {
  const sumBy = (status: Payment['status']) =>
    payments.filter((p) => p.status === status).reduce((s, p) => s + p.amount, 0);
  const countBy = (status: Payment['status']) =>
    payments.filter((p) => p.status === status).length;

  const settledVolume = sumBy('succeeded');
  const failedVolume = sumBy('failed');
  const flaggedVolume = sumBy('flagged');
  const refundedVolume = sumBy('refunded');
  const totalVolume = Math.max(1, settledVolume + failedVolume + flaggedVolume + refundedVolume);

  const failedPayments = payments.filter(
    (p) => p.status === 'failed' || p.status === 'flagged'
  );
  const atRiskVolume = failedVolume + flaggedVolume;
  const categoryCount = new Set(products.map((product) => product.category)).size;

  const donutSlices: DonutSlice[] = [
    {
      key: 'succeeded',
      label: 'Settled Revenue',
      amount: settledVolume,
      count: countBy('succeeded'),
      color: '#10b981',
      glow: 'rgba(16, 185, 129, 0.45)',
    },
    {
      key: 'failed',
      label: 'Failed Payments',
      amount: failedVolume,
      count: countBy('failed'),
      color: '#f43f5e',
      glow: 'rgba(244, 63, 94, 0.45)',
    },
    {
      key: 'flagged',
      label: 'Flagged Risk Hold',
      amount: flaggedVolume,
      count: countBy('flagged'),
      color: '#f59e0b',
      glow: 'rgba(245, 158, 11, 0.45)',
    },
    {
      key: 'refunded',
      label: 'Refunded',
      amount: refundedVolume,
      count: countBy('refunded'),
      color: '#0ea5e9',
      glow: 'rgba(14, 165, 233, 0.45)',
    },
  ];

  const topProducts = [...products].sort((a, b) => b.rating - a.rating).slice(0, 3);

  return (
    <div
      className={`overview-page animate-view-enter ${
        highlightSection === 'view:overview' ? 'intent-active-ring rounded-3xl' : ''
      }`}
    >
      <header className="overview-heading">
        <div>
          <p className="overview-eyebrow">Workspace / Operations</p>
          <h1>Operations overview</h1>
          <p>Payment health, catalog activity, and workflow integrity at a glance.</p>
        </div>
        <div className="overview-heading-status">
          <span className={`overview-live-status${isExecuting ? ' is-running' : ''}`}>
            <Activity aria-hidden="true" size={15} />
            {isExecuting ? 'Workflow running' : 'Workspace active'}
          </span>
          <span className={`overview-integrity${auditChainValid ? '' : ' is-invalid'}`}>
            {auditChainValid
              ? <CheckCircle2 aria-hidden="true" size={15} />
              : <AlertTriangle aria-hidden="true" size={15} />}
            {auditChainValid ? 'Audit verified' : 'Integrity alert'}
          </span>
        </div>
      </header>

      <section className="overview-metrics" aria-label="Workspace metrics">
        <button
          type="button"
          onClick={() => onNavigatePaymentsWithFilter('succeeded')}
          className="overview-metric is-success"
        >
          <span className="overview-metric-top">
            <span className="overview-metric-icon"><CreditCard aria-hidden="true" /></span>
            <ArrowUpRight aria-hidden="true" className="overview-metric-arrow" />
          </span>
          <span className="overview-metric-label">Settled revenue</span>
          <strong>{formatINR(settledVolume)}</strong>
          <span className="overview-metric-detail">{countBy('succeeded')} settled transactions</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigatePaymentsWithFilter('failed')}
          className="overview-metric is-danger"
        >
          <span className="overview-metric-top">
            <span className="overview-metric-icon"><AlertTriangle aria-hidden="true" /></span>
            <ArrowUpRight aria-hidden="true" className="overview-metric-arrow" />
          </span>
          <span className="overview-metric-label">At-risk payments</span>
          <strong>{formatINR(atRiskVolume)}</strong>
          <span className="overview-metric-detail">{failedPayments.length} failed or flagged</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('catalog')}
          className="overview-metric is-accent"
        >
          <span className="overview-metric-top">
            <span className="overview-metric-icon"><Box aria-hidden="true" /></span>
            <ArrowUpRight aria-hidden="true" className="overview-metric-arrow" />
          </span>
          <span className="overview-metric-label">Hardware catalog</span>
          <strong>{products.length} products</strong>
          <span className="overview-metric-detail">{categoryCount} product categories</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('audit')}
          className={`overview-metric${auditChainValid ? ' is-success' : ' is-danger'}`}
        >
          <span className="overview-metric-top">
            <span className="overview-metric-icon"><ShieldCheck aria-hidden="true" /></span>
            <ArrowUpRight aria-hidden="true" className="overview-metric-arrow" />
          </span>
          <span className="overview-metric-label">Audit trail</span>
          <strong>{auditTrail.length} entries</strong>
          <span className="overview-metric-detail">{auditChainValid ? 'Hash chain verified' : 'Integrity alert'}</span>
        </button>
      </section>

      {/* Main Middle Analytics Row */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="glass-panel min-w-0 overflow-hidden rounded-3xl p-6 xl:col-span-7">
          <div className="mb-5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Ledger Distribution (INR)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hover or click any segment to filter transactions
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="glass-subcard inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 dark:text-slate-200"
            >
              <BarChart3 className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
              View Reports
            </button>
          </div>
          <PaymentHealthDonut
            slices={donutSlices}
            totalAmount={totalVolume}
            onSelectSlice={(key) => onNavigatePaymentsWithFilter(key as Payment['status'])}
          />
        </div>

        <div className="glass-panel flex min-w-0 flex-col justify-between overflow-hidden rounded-3xl p-6 xl:col-span-5">
          <div>
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Payment Exceptions
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Failed & flagged items ready for triage
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="shrink-0 text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-cyan-300"
              >
                Full Ledger →
              </button>
            </div>
            <div className="space-y-3">
              {failedPayments.slice(0, 4).map((pay) => (
                <div
                  key={pay.id}
                  className="glass-subcard flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition hover:border-indigo-300 dark:hover:border-indigo-500/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {pay.id}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          pay.status === 'flagged'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                        }`}
                      >
                        {pay.status}
                      </span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                        {formatINR(pay.amount)}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {pay.customer} • {pay.failureCode ?? 'review_required'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onTriggerIntent(`Find why payment ${pay.id} failed`)}
                    className="shrink-0 rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-600 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                  >
                    Diagnose
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Executive Context Row */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Top Infrastructure SKUs */}
        <div className="glass-panel rounded-3xl p-6 xl:col-span-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Box className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Top Rated Infrastructure SKUs
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('catalog')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-cyan-300"
            >
              Browse Catalog →
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {topProducts.map((item) => (
              <div
                key={item.id}
                className="glass-subcard flex flex-col justify-between rounded-2xl p-3.5"
              >
                <div>
                  <div className="text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
                    {item.category}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                    {item.name}
                  </div>
                </div>
                <div className="mt-3 flex items-baseline justify-between">
                  <span className="text-sm font-bold text-slate-900 tabular-nums dark:text-emerald-300">
                    {formatINR(item.price)}
                  </span>
                  <span className="text-xs font-medium text-slate-500">{item.rating} ★</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Audit Trail */}
        <div className="glass-panel rounded-3xl p-6 xl:col-span-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-sky-600 dark:text-cyan-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Recent Audit Trail
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-cyan-300"
            >
              Inspect All →
            </button>
          </div>
          <div className="space-y-2.5">
            {auditTrail.slice(0, 3).map((entry) => (
              <div
                key={entry.id}
                className="glass-subcard flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                    {entry.intentText}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {entry.actorName} • {new Date(entry.timestamp).toLocaleTimeString()}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                    entry.status === 'success'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : entry.status === 'blocked'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                  }`}
                >
                  {entry.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
