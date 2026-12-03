import {
  AlertCircle,
  CheckCircle2,
  Flag,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatINR } from '../../shared/format.ts';
import type { Payment, PaymentStatus, ReportPeriod } from '../../shared/types.ts';
import { RadialGaugeRing } from './CircularTelemetry.tsx';

interface PaymentsViewProps {
  payments: Payment[];
  statusFilter: PaymentStatus | 'all';
  periodFilter: ReportPeriod;
  minAmountFilter: number | null;
  activePaymentId: string | null;
  highlightSection: string | null;
  onSetStatusFilter: (status: PaymentStatus | 'all') => void;
  onSetPeriodFilter: (period: ReportPeriod) => void;
  onSelectPayment: (id: string) => void;
  onManualAction: (action: 'diagnose' | 'retry' | 'flag' | 'refund', paymentId: string) => void;
  actionFeedback: { type: 'ok' | 'error'; message: string } | null;
}

const STATUS_STYLE: Record<PaymentStatus, string> = {
  succeeded:
    'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  failed:
    'border-rose-400/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
  flagged:
    'border-amber-400/40 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  refunded:
    'border-cyan-400/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
};

export function PaymentsView({
  payments,
  statusFilter,
  periodFilter,
  minAmountFilter,
  activePaymentId,
  highlightSection,
  onSetStatusFilter,
  onSetPeriodFilter,
  onSelectPayment,
  onManualAction,
  actionFeedback,
}: PaymentsViewProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      const stOk = statusFilter === 'all' || p.status === statusFilter;
      const amtOk = minAmountFilter === null || p.amount >= minAmountFilter;
      const perOk =
        periodFilter === 'last_month'
          ? p.monthKey === '2026-11'
          : periodFilter === 'this_month'
            ? p.monthKey === '2026-12'
            : periodFilter === 'last_7_days'
              ? p.date >= '2026-11-26'
              : true;
      const q = search.trim().toLowerCase();
      const qOk =
        !q ||
        p.id.toLowerCase().includes(q) ||
        p.customer.toLowerCase().includes(q) ||
        (p.failureCode ?? '').toLowerCase().includes(q);
      return stOk && amtOk && perOk && qOk;
    });
  }, [payments, statusFilter, periodFilter, minAmountFilter, search]);

  const activePayment = useMemo(
    () => payments.find((p) => p.id === activePaymentId) ?? filtered[0] ?? null,
    [payments, activePaymentId, filtered]
  );

  const totalHopMs = activePayment
    ? activePayment.hops.reduce((sum, h) => sum + h.durationMs, 0)
    : 0;
  const okHops = activePayment
    ? activePayment.hops.filter((h) => h.status === 'ok').length
    : 0;
  const hopHealthPct = activePayment
    ? Math.round((okHops / Math.max(1, activePayment.hops.length)) * 100)
    : 100;

  return (
    <div className="animate-view-enter space-y-4">
      {/* Filter Bar */}
      <div className="glass-panel flex flex-col gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'failed', 'flagged', 'succeeded', 'refunded'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => onSetStatusFilter(st)}
              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition ${
                statusFilter === st
                  ? 'bg-slate-900 text-white shadow-xs dark:bg-indigo-600'
                  : 'glass-subcard text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Payment Period Filter"
            value={periodFilter}
            onChange={(e) => onSetPeriodFilter(e.target.value as ReportPeriod)}
            className="glass-subcard rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none dark:text-slate-200"
          >
            <option value="all_time" className="bg-white dark:bg-slate-900">
              All Dates
            </option>
            <option value="last_month" className="bg-white dark:bg-slate-900">
              Last Month (Nov 2026)
            </option>
            <option value="this_month" className="bg-white dark:bg-slate-900">
              This Month (Dec 2026)
            </option>
            <option value="last_7_days" className="bg-white dark:bg-slate-900">
              Last 7 Days
            </option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="PAY-ID or customer..."
              className="rounded-full border border-slate-200/80 bg-white/90 py-1.5 pl-8 pr-3.5 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
            />
          </div>
        </div>
      </div>

      {actionFeedback && (
        <div
          className={`animate-view-enter flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
            actionFeedback.type === 'ok'
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-400/40 bg-rose-500/15 text-rose-800 dark:text-rose-200'
          }`}
        >
          {actionFeedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          ) : (
            <ShieldAlert className="h-4 w-4 text-rose-500" />
          )}
          <span>{actionFeedback.message}</span>
        </div>
      )}

      {/* Split Ledger + Gateway Forensics Drawer */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div
          className={`glass-panel overflow-hidden rounded-3xl xl:col-span-7 ${
            highlightSection === 'payments:ledger' ? 'intent-active-ring' : ''
          }`}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200/80 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
                <tr>
                  <th className="px-3.5 py-3 font-semibold">Payment</th>
                  <th className="px-3.5 py-3 font-semibold">Customer</th>
                  <th className="px-3.5 py-3 font-semibold">Amount</th>
                  <th className="px-3.5 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/50 tabular-nums dark:divide-slate-800/70">
                {filtered.map((pay) => {
                  const selected = activePayment?.id === pay.id;
                  return (
                    <tr
                      key={pay.id}
                      onClick={() => onSelectPayment(pay.id)}
                      className={`cursor-pointer transition ${
                        selected
                          ? 'bg-indigo-500/15'
                          : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-3.5 py-3">
                        <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {pay.id}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {pay.date} • {pay.gateway}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 max-w-[170px]">
                        <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                          {pay.customer}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          {pay.failureCode ?? pay.method}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                        {formatINR(pay.amount)}
                      </td>
                      <td className="px-3.5 py-3">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${STATUS_STYLE[pay.status]}`}
                        >
                          {pay.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                      No payments match the active filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Gateway Forensics Inspector with Circular Hop Health Gauge */}
        <div
          className={`glass-panel rounded-3xl p-5 xl:col-span-5 ${
            highlightSection === 'payments:forensics' ? 'intent-active-ring' : ''
          }`}
        >
          {activePayment ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold text-slate-900 dark:text-white">
                      {activePayment.id}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${STATUS_STYLE[activePayment.status]}`}
                    >
                      {activePayment.status}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {activePayment.customer} • {formatINR(activePayment.amount)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    {activePayment.orderId} • {activePayment.region} • {totalHopMs.toLocaleString('en-IN')}ms trace
                  </div>
                </div>

                <RadialGaugeRing
                  percent={hopHealthPct}
                  centerPrimary={`${okHops}/${activePayment.hops.length}`}
                  centerSecondary="Hops OK"
                  gradientFrom={hopHealthPct === 100 ? '#10b981' : '#f43f5e'}
                  gradientTo={hopHealthPct === 100 ? '#06b6d4' : '#f59e0b'}
                  size={88}
                  strokeWidth={7}
                  orbit={false}
                />
              </div>

              <div
                className={`rounded-2xl border p-3.5 text-xs space-y-2 ${
                  activePayment.status === 'failed' || activePayment.status === 'flagged'
                    ? 'border-rose-400/35 bg-rose-500/10'
                    : 'border-emerald-400/35 bg-emerald-500/10'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                  {activePayment.status === 'failed' || activePayment.status === 'flagged' ? (
                    <AlertCircle className="h-4 w-4 text-rose-500" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  )}
                  <span>
                    {activePayment.failureCode
                      ? `Root Cause: ${activePayment.failureCode}`
                      : 'Gateway Settlement Healthy'}
                  </span>
                </div>
                <p className="leading-relaxed text-slate-700 dark:text-slate-200">
                  {activePayment.rootCause ??
                    activePayment.failureReason ??
                    'All settlement hops succeeded without gateway errors.'}
                </p>
                {activePayment.recommendation && (
                  <div className="glass-subcard rounded-xl p-2.5 text-[11px] text-slate-700 dark:text-indigo-200">
                    <span className="font-semibold text-indigo-600 dark:text-cyan-300">
                      Recommended Action:{' '}
                    </span>
                    {activePayment.recommendation}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Acquirer Hop Trace
                </div>
                <div className="space-y-1.5">
                  {activePayment.hops.map((hop, idx) => (
                    <div
                      key={`${hop.stage}-${idx}`}
                      className="glass-subcard flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              hop.status === 'ok'
                                ? 'bg-emerald-500'
                                : hop.status === 'warn'
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                            }`}
                          />
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            {hop.stage}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            ({hop.service})
                          </span>
                        </div>
                        <div className="truncate pl-4 text-[11px] text-slate-500 dark:text-slate-400">
                          {hop.detail}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {hop.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onManualAction('diagnose', activePayment.id)}
                  className="glass-subcard inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-400 dark:text-slate-200"
                >
                  <Wrench className="h-3.5 w-3.5 text-indigo-500" />
                  Diagnose
                </button>
                <button
                  type="button"
                  disabled={!activePayment.retryable}
                  onClick={() => onManualAction('retry', activePayment.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-500/25 disabled:opacity-35 dark:text-cyan-200"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => onManualAction('flag', activePayment.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/25 dark:text-amber-200"
                >
                  <Flag className="h-3.5 w-3.5" />
                  Flag
                </button>
                <button
                  type="button"
                  disabled={!activePayment.refundable}
                  onClick={() => onManualAction('refund', activePayment.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/25 disabled:opacity-35 dark:text-rose-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Refund
                </button>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              Select a transaction to inspect gateway hops & root cause.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
