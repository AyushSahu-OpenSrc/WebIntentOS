import { BarChart3, Download, FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import { formatINR } from '../../shared/format.ts';
import type { ReportData, ReportPeriod } from '../../shared/types.ts';
import { PaymentHealthDonut, RadialGaugeRing } from './CircularTelemetry.tsx';

interface ReportsViewProps {
  report: ReportData | null;
  period: ReportPeriod;
  highlightSection: string | null;
  onChangePeriodAndGenerate: (period: ReportPeriod) => void;
  onExport: (format: 'csv' | 'json') => void;
  isGenerating: boolean;
  exportError: string | null;
}

const PERIOD_OPTIONS: { value: ReportPeriod; label: string }[] = [
  { value: 'last_month', label: 'Last Month (Nov 2026)' },
  { value: 'this_month', label: 'This Month (Dec 2026)' },
  { value: 'last_7_days', label: 'Last 7 Days' },
  { value: 'all_time', label: 'All Recorded History' },
];

export function ReportsView({
  report,
  period,
  highlightSection,
  onChangePeriodAndGenerate,
  onExport,
  isGenerating,
  exportError,
}: ReportsViewProps) {
  const maxDaily = report
    ? Math.max(100, ...report.dailySeries.map((d) => d.settled + d.failed))
    : 100;

  return (
    <div className="animate-view-enter space-y-4">
      {/* Controls Bar */}
      <div
        className={`glass-panel flex flex-col gap-3 rounded-3xl p-4 sm:flex-row sm:items-center sm:justify-between ${
          highlightSection === 'reports:export' ? 'intent-active-ring' : ''
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-cyan-500" />
          <span className="text-xs font-semibold text-slate-900 dark:text-white">
            Window:
          </span>
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`report-period-${opt.value}`}
              onClick={() => onChangePeriodAndGenerate(opt.value)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                period === opt.value
                  ? 'bg-slate-900 text-white shadow-xs dark:bg-indigo-600'
                  : 'glass-subcard text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onChangePeriodAndGenerate(period)}
            className="glass-subcard inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
            Recompute
          </button>
          <button
            type="button"
            data-testid="export-csv"
            disabled={!report}
            onClick={() => onExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={() => onExport('json')}
            className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-700 hover:bg-cyan-500/25 disabled:opacity-40 dark:text-cyan-200"
          >
            <Download className="h-3.5 w-3.5" />
            JSON
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={() => window.print()}
            className="glass-subcard inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      {exportError && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200">
          {exportError}
        </div>
      )}

      {report ? (
        <div
          className={`space-y-4 ${
            highlightSection === 'reports:summary' ? 'intent-active-ring rounded-3xl' : ''
          }`}
        >
          {/* Circular Settlement Summary + KPIs */}
          <div className="glass-panel rounded-3xl p-5">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-200/80 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {report.title}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Compiled by {report.generatedBy} •{' '}
                  {new Date(report.generatedAt).toLocaleString()} • {report.transactionCount}{' '}
                  transactions
                </p>
              </div>
              <RadialGaugeRing
                percent={report.successRate}
                centerPrimary={`${report.successRate}%`}
                centerSecondary="Settled"
                gradientFrom="#10b981"
                gradientTo="#06b6d4"
                size={106}
                strokeWidth={8}
                orbit={false}
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
              <div className="glass-subcard rounded-2xl p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Gross Volume
                </div>
                <div className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white">
                  {formatINR(report.totalGrossVolume)}
                </div>
              </div>
              <div className="glass-subcard rounded-2xl p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Settled Revenue
                </div>
                <div className="mt-1 font-display text-xl font-bold text-emerald-600 dark:text-emerald-300">
                  {formatINR(report.settledVolume)}
                </div>
              </div>
              <div className="glass-subcard rounded-2xl p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Failed / Flagged
                </div>
                <div className="mt-1 font-display text-xl font-bold text-rose-600 dark:text-rose-300">
                  {formatINR(report.failedVolume + report.flaggedVolume)}
                </div>
              </div>
              <div className="glass-subcard rounded-2xl p-4">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Refunded
                </div>
                <div className="mt-1 font-display text-xl font-bold text-sky-600 dark:text-cyan-300">
                  {formatINR(report.refundedVolume)}
                </div>
              </div>
            </div>
          </div>

          {/* Circular Donut + Daily Bars */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="glass-panel rounded-3xl p-5 lg:col-span-6">
              <div className="mb-3 font-display text-sm font-bold text-slate-900 dark:text-white">
                Period Circular Breakdown
              </div>
              <PaymentHealthDonut
                totalAmount={Math.max(1, report.totalGrossVolume)}
                slices={[
                  {
                    key: 'settled',
                    label: 'Settled',
                    amount: report.settledVolume,
                    count: report.settledCount,
                    color: '#10b981',
                    glow: 'rgba(16,185,129,0.5)',
                  },
                  {
                    key: 'failed',
                    label: 'Failed',
                    amount: report.failedVolume,
                    count: report.failedCount,
                    color: '#f43f5e',
                    glow: 'rgba(244,63,94,0.5)',
                  },
                  {
                    key: 'flagged',
                    label: 'Flagged',
                    amount: report.flaggedVolume,
                    count: report.rows.filter((r) => r.status === 'flagged').length,
                    color: '#f59e0b',
                    glow: 'rgba(245,158,11,0.5)',
                  },
                  {
                    key: 'refunded',
                    label: 'Refunded',
                    amount: report.refundedVolume,
                    count: report.refundedCount,
                    color: '#06b6d4',
                    glow: 'rgba(6,182,212,0.5)',
                  },
                ]}
              />
            </div>

            <div className="glass-panel rounded-3xl p-5 lg:col-span-6">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-900 dark:text-white">
                  <BarChart3 className="h-4 w-4 text-indigo-500" />
                  Daily Settlement vs Exceptions
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Settled
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Exceptions
                  </span>
                </div>
              </div>

              <div className="flex h-48 items-end gap-2 border-b border-slate-200/80 pb-2 pt-4 dark:border-slate-800">
                {report.dailySeries.map((day) => {
                  const settledPct = Math.round((day.settled / maxDaily) * 100);
                  const failedPct = Math.round((day.failed / maxDaily) * 100);
                  return (
                    <div
                      key={day.label}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                    >
                      <div className="flex h-full w-full max-w-[36px] flex-col justify-end gap-0.5">
                        {day.failed > 0 && (
                          <div
                            style={{ height: `${Math.max(8, failedPct)}%` }}
                            className="w-full rounded-t-lg bg-gradient-to-t from-rose-500 to-amber-400 transition-all duration-300"
                            title={`${day.label} Failed/Flagged: ${formatINR(day.failed)}`}
                          />
                        )}
                        {day.settled > 0 && (
                          <div
                            style={{ height: `${Math.max(8, settledPct)}%` }}
                            className="w-full rounded-t-lg bg-gradient-to-t from-emerald-500 to-cyan-400 transition-all duration-300"
                            title={`${day.label} Settled: ${formatINR(day.settled)}`}
                          />
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {day.label}
                      </span>
                    </div>
                  );
                })}
                {report.dailySeries.length === 0 && (
                  <div className="w-full text-center text-xs text-slate-500">
                    No transactions in selected window.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Transaction Table */}
          <div className="glass-panel overflow-hidden rounded-3xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200/80 bg-slate-50/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">ID</th>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Customer</th>
                    <th className="px-4 py-3 font-semibold">Gateway</th>
                    <th className="px-4 py-3 font-semibold">Amount</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/50 tabular-nums dark:divide-slate-800/70">
                  {report.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-100/60 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {row.id}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                        {row.date}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">
                        {row.customer}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                        {row.gateway}
                      </td>
                      <td className="px-4 py-2.5 text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {formatINR(row.amount)}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-semibold capitalize text-slate-600 dark:text-slate-300">
                        {row.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-panel rounded-3xl p-8 text-center text-xs text-slate-500">
          Select a reporting period to compile live ledger aggregates.
        </div>
      )}
    </div>
  );
}
