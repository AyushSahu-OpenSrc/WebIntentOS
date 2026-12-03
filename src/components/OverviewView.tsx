import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Box,
  CheckCircle2,
  History,
  ShieldCheck,
} from 'lucide-react';
import { formatINR } from '../../shared/format.ts';
import type { AppView, AuditEntry, Payment, Product } from '../../shared/types.ts';
import {
  type DonutSlice,
  IntentStatusRing,
  PaymentHealthDonut,
  RadialGaugeRing,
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

  const settledPct = Math.round((settledVolume / totalVolume) * 100);
  const failedPayments = payments.filter(
    (p) => p.status === 'failed' || p.status === 'flagged'
  );
  const atRiskVolume = failedVolume + flaggedVolume;
  const riskPct = Math.round((atRiskVolume / totalVolume) * 100);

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
      className={`animate-view-enter space-y-6 ${
        highlightSection === 'view:overview' ? 'intent-active-ring rounded-3xl' : ''
      }`}
    >
      {/* Executive Spotlight Banner */}
      <div className="hero-spotlight relative overflow-hidden rounded-3xl p-6 text-white sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-12 h-52 w-52 rounded-full bg-indigo-500/20 blur-3xl" />

        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex items-center gap-5">
            <IntentStatusRing settledPct={settledPct} active={isExecuting} />
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-sky-200">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Intent-Native Operations Control Plane
              </div>
              <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
                NexusOps Financial & Hardware Command
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
                Type what you need in plain language above or manage workflows manually below. Every
                action runs through RBAC policy validation, state verification, and SHA-256 auditing.
              </p>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() =>
                onTriggerIntent('Compare AeroDock Pro X4, NovaSlate Compute S2, and VaultEdge HSM-9')
              }
              className="rounded-2xl border border-white/15 bg-white/10 px-5 py-3.5 text-left transition hover:-translate-y-0.5 hover:bg-white/15"
            >
              <div className="text-sm font-semibold text-white">Compare Hardware</div>
              <div className="mt-0.5 text-xs text-sky-300">Open 3-SKU Matrix →</div>
            </button>
            <button
              type="button"
              onClick={() => onTriggerIntent("Prepare report using last month's data and export CSV")}
              className="rounded-2xl border border-white/15 bg-white/10 px-5 py-3.5 text-left transition hover:-translate-y-0.5 hover:bg-white/15"
            >
              <div className="text-sm font-semibold text-white">November Report</div>
              <div className="mt-0.5 text-xs text-emerald-300">Compile + CSV →</div>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Large Spacious Circular KPI Dials */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigatePaymentsWithFilter('succeeded')}
          className="glass-panel group flex flex-col items-center rounded-3xl p-6 text-center transition-all duration-200 hover:-translate-y-1 hover:border-emerald-300 dark:hover:border-emerald-500/40"
        >
          <span className="mb-3 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            Settled Revenue
          </span>
          <RadialGaugeRing
            percent={settledPct}
            centerPrimary={`${settledPct}%`}
            centerSecondary="Settled"
            gradientFrom="#10b981"
            gradientTo="#06b6d4"
            size={152}
          />
          <div className="mt-3.5 flex items-center gap-1 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            <span>{formatINR(settledVolume)}</span>
            <ArrowUpRight className="h-4 w-4 text-emerald-600 opacity-0 transition group-hover:opacity-100" />
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {countBy('succeeded')} settled transactions
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigatePaymentsWithFilter('failed')}
          className="glass-panel group flex flex-col items-center rounded-3xl p-6 text-center transition-all duration-200 hover:-translate-y-1 hover:border-rose-300 dark:hover:border-rose-500/40"
        >
          <span className="mb-3 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
            At-Risk Exceptions
          </span>
          <RadialGaugeRing
            percent={riskPct}
            centerPrimary={`${riskPct}%`}
            centerSecondary="At Risk"
            gradientFrom="#f43f5e"
            gradientTo="#f59e0b"
            size={152}
          />
          <div className="mt-3.5 flex items-center gap-1.5 font-display text-2xl font-bold text-rose-600 tabular-nums dark:text-rose-300">
            <span>{formatINR(atRiskVolume)}</span>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {failedPayments.length} failed or flagged items
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('catalog')}
          className="glass-panel group flex flex-col items-center rounded-3xl p-6 text-center transition-all duration-200 hover:-translate-y-1 hover:border-indigo-300 dark:hover:border-indigo-500/40"
        >
          <span className="mb-3 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
            Hardware Catalog
          </span>
          <RadialGaugeRing
            percent={88}
            centerPrimary={`${products.length}`}
            centerSecondary="Active SKUs"
            gradientFrom="#4f46e5"
            gradientTo="#8b5cf6"
            size={152}
          />
          <div className="mt-3.5 flex items-center gap-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
            <span>5 Categories</span>
            <ArrowUpRight className="h-4 w-4 text-indigo-600 opacity-0 transition group-hover:opacity-100" />
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {formatINR(Math.min(...products.map((p) => p.price)))} –{' '}
            {formatINR(Math.max(...products.map((p) => p.price)))}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('audit')}
          className="glass-panel group flex flex-col items-center rounded-3xl p-6 text-center transition-all duration-200 hover:-translate-y-1 hover:border-sky-300 dark:hover:border-sky-500/40"
        >
          <span className="mb-3 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
            Audit Integrity
          </span>
          <RadialGaugeRing
            percent={auditChainValid ? 100 : 35}
            centerPrimary={auditChainValid ? '100%' : 'Alert'}
            centerSecondary="SHA-256"
            gradientFrom="#0284c7"
            gradientTo="#10b981"
            size={152}
          />
          <div className="mt-3.5 flex items-center gap-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            <span>{auditTrail.length} Entries</span>
            <ShieldCheck className="h-5 w-5 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{auditChainValid ? 'Hash Chain Verified' : 'Integrity Alert'}</span>
          </div>
        </button>
      </div>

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
