import { useEffect, useId, useState } from 'react';
import { formatINR } from '../../shared/format.ts';

interface RadialGaugeProps {
  percent: number;
  centerPrimary: string;
  centerSecondary: string;
  gradientFrom: string;
  gradientTo: string;
  size?: number;
  strokeWidth?: number;
  orbit?: boolean;
}

export function RadialGaugeRing({
  percent,
  centerPrimary,
  centerSecondary,
  gradientFrom,
  gradientTo,
  size = 152,
  strokeWidth = 10,
  orbit = false,
}: RadialGaugeProps) {
  const gradId = useId();
  const [animatedPct, setAnimatedPct] = useState(0);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setAnimatedPct(Math.max(4, Math.min(100, percent)));
    });
    return () => cancelAnimationFrame(id);
  }, [percent]);

  const outerPad = orbit ? strokeWidth * 1.45 : strokeWidth * 0.9;
  const radius = Math.max(20, size / 2 - outerPad);
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (animatedPct / 100) * circumference;
  const cx = size / 2;
  const cy = size / 2;

  const isCompact = size <= 88;
  const isMedium = size > 88 && size <= 118;

  const primaryClass = isCompact
    ? 'text-sm font-bold'
    : isMedium
      ? 'text-lg font-bold'
      : 'text-2xl font-bold';

  const secondaryClass = isCompact ? 'text-[10px]' : 'text-[11px]';

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90 overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={gradientFrom} />
            <stop offset="100%" stopColor={gradientTo} />
          </linearGradient>
        </defs>

        {orbit && (
          <circle
            cx={cx}
            cy={cy}
            r={radius + strokeWidth * 0.95}
            fill="none"
            stroke="currentColor"
            strokeWidth={1}
            strokeDasharray="3 6"
            className="animate-orbit text-slate-300 dark:text-slate-600/80"
          />
        )}

        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-100 dark:text-slate-800/90"
        />

        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 850ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </svg>

      <div
        className="pointer-events-none absolute flex flex-col items-center justify-center text-center leading-tight"
        style={{ width: radius * 1.65 }}
      >
        <span
          className={`font-display tracking-tight text-slate-900 tabular-nums dark:text-white ${primaryClass}`}
        >
          {centerPrimary}
        </span>
        <span
          className={`mt-0.5 font-medium text-slate-500 dark:text-slate-400 ${secondaryClass}`}
        >
          {centerSecondary}
        </span>
      </div>
    </div>
  );
}

export interface DonutSlice {
  key: string;
  label: string;
  amount: number;
  count: number;
  color: string;
  glow: string;
}

interface PaymentHealthDonutProps {
  slices: DonutSlice[];
  totalAmount: number;
  onSelectSlice?: (key: string) => void;
}

export function PaymentHealthDonut({
  slices,
  totalAmount,
  onSelectSlice,
}: PaymentHealthDonutProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const size = 232;
  const strokeWidth = 22;
  const radius = 88;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(1, totalAmount);

  const rawPcts = slices.map((s) => (s.amount / safeTotal) * 100);
  const floorPcts = rawPcts.map((p) => Math.floor(p));
  let remainder = 100 - floorPcts.reduce((a, b) => a + b, 0);
  const order = rawPcts
    .map((p, idx) => ({ idx, frac: p - Math.floor(p) }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (remainder <= 0) break;
    floorPcts[item.idx] += 1;
    remainder -= 1;
  }

  let cumulativeFraction = 0;
  const activeIdx = slices.findIndex((s) => s.key === hoveredKey);
  const activeSlice = activeIdx >= 0 ? slices[activeIdx] : undefined;
  const centerAmount = formatINR(activeSlice ? activeSlice.amount : totalAmount);
  const centerSizeClass = centerAmount.length > 9 ? 'text-lg' : 'text-xl';
  const totalTxns = slices.reduce((a, b) => a + b.count, 0);

  return (
    <div className="@container">
      <div className="flex flex-col items-center gap-6 @lg:flex-row @lg:items-center @lg:justify-between">
        {/* Large Spacious Donut Ring */}
        <div
          className="relative flex shrink-0 items-center justify-center"
          style={{ width: size, height: size }}
        >
          <svg width={size} height={size} className="-rotate-90 overflow-visible">
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth={strokeWidth}
              className="text-slate-100 dark:text-slate-800/85"
            />

            {slices.map((slice) => {
              const fraction = slice.amount / safeTotal;
              const dashLength = ready ? Math.max(0, fraction * circumference - 4) : 0;
              const offset = -cumulativeFraction * circumference;
              cumulativeFraction += fraction;
              const isHovered = hoveredKey === slice.key;

              return (
                <circle
                  key={slice.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={isHovered ? strokeWidth + 5 : strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={`${dashLength} ${circumference}`}
                  strokeDashoffset={offset}
                  onMouseEnter={() => setHoveredKey(slice.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onClick={() => onSelectSlice?.(slice.key)}
                  className="cursor-pointer transition-all duration-500"
                  style={{
                    filter: isHovered ? `drop-shadow(0 0 8px ${slice.glow})` : undefined,
                  }}
                />
              );
            })}
          </svg>

          <div
            className="pointer-events-none absolute flex flex-col items-center justify-center text-center leading-tight"
            style={{ width: 138 }}
          >
            <span className="text-[11px] font-semibold text-slate-400">
              {activeSlice ? activeSlice.label : 'Total Volume'}
            </span>
            <span
              className={`mt-1 font-display font-bold text-slate-900 tabular-nums dark:text-white ${centerSizeClass}`}
            >
              {centerAmount}
            </span>
            <span className="mt-1 text-xs font-semibold text-indigo-600 tabular-nums dark:text-cyan-300">
              {activeSlice
                ? `${floorPcts[activeIdx]}% • ${activeSlice.count} ${activeSlice.count === 1 ? 'txn' : 'txns'}`
                : `${totalTxns} ${totalTxns === 1 ? 'txn' : 'txns'}`}
            </span>
          </div>
        </div>

        {/* Adaptive Legend: 1-col list when wide side-by-side, 2x2 grid when stacked */}
        <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2 @lg:grid-cols-1">
          {slices.map((slice, idx) => {
            const pct = totalAmount > 0 ? floorPcts[idx] : 0;
            const isHovered = hoveredKey === slice.key;
            return (
              <button
                key={slice.key}
                type="button"
                onMouseEnter={() => setHoveredKey(slice.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => onSelectSlice?.(slice.key)}
                className={`glass-subcard flex min-w-0 items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-all duration-200 ${
                  isHovered
                    ? 'border-indigo-400/70 shadow-sm ring-2 ring-indigo-500/15'
                    : 'hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                      {slice.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {slice.count} {slice.count === 1 ? 'transaction' : 'transactions'}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="whitespace-nowrap text-sm font-bold text-slate-900 dark:text-white">
                    {formatINR(slice.amount)}
                  </div>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {pct}%
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function IntentStatusRing({
  settledPct,
  active,
}: {
  settledPct: number;
  active: boolean;
}) {
  const size = 112;
  const strokeWidth = 8;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.max(5, settledPct) / 100) * circumference;

  return (
    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
      <svg width={size} height={size} className="-rotate-90 overflow-visible">
        <circle
          cx={56}
          cy={56}
          r={51}
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth={1.2}
          strokeDasharray="4 6"
          className="animate-orbit"
        />
        <circle
          cx={56}
          cy={56}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={56}
          cy={56}
          r={radius}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={active ? 'animate-pulse' : ''}
        />
      </svg>
      <div className="pointer-events-none absolute flex flex-col items-center justify-center text-center">
        <span className="font-display text-xl font-bold text-white tabular-nums">
          {settledPct}%
        </span>
        <span className="text-[10px] font-medium text-slate-300">
          {active ? 'Executing' : 'Healthy'}
        </span>
      </div>
    </div>
  );
}
