import { Award, Check, Filter, Layers, RotateCcw, Search, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatINR } from '../../shared/format.ts';
import type { Product } from '../../shared/types.ts';
import { RadialGaugeRing } from './CircularTelemetry.tsx';

interface CatalogViewProps {
  products: Product[];
  selectedProductIds: string[];
  comparedProductIds: string[];
  categoryFilter: Product['category'] | 'all';
  maxPrice: number | null;
  highlightSection: string | null;
  onToggleSelect: (id: string) => void;
  onSelectMany: (ids: string[]) => void;
  onSetCategoryFilter: (cat: Product['category'] | 'all') => void;
  onSetMaxPrice: (price: number | null) => void;
  onCompareSelected: (ids: string[]) => void;
  onClearComparison: () => void;
}

const CATEGORIES: Array<Product['category'] | 'all'> = [
  'all',
  'Networking',
  'Compute',
  'Security',
  'Analytics',
  'Storage',
];

function computeValueScore(p: Product): number {
  const perf = p.throughputGbps * 1.1 + p.rating * 12 + (100 - p.latencyMs * 10);
  return Math.round((perf / (p.price / 2500)) * 10) / 10;
}

export function CatalogView({
  products,
  selectedProductIds,
  comparedProductIds,
  categoryFilter,
  maxPrice,
  highlightSection,
  onToggleSelect,
  onSelectMany,
  onSetCategoryFilter,
  onSetMaxPrice,
  onCompareSelected,
  onClearComparison,
}: CatalogViewProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    return products.filter((p) => {
      const catOk = categoryFilter === 'all' || p.category === categoryFilter;
      const priceOk = maxPrice === null || p.price <= maxPrice;
      const q = search.trim().toLowerCase();
      const searchOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q);
      return catOk && priceOk && searchOk;
    });
  }, [products, categoryFilter, maxPrice, search]);

  const comparedProducts = useMemo(
    () => products.filter((p) => comparedProductIds.includes(p.id)),
    [products, comparedProductIds]
  );

  const bestMetrics = useMemo(() => {
    if (comparedProducts.length < 2) return null;
    const minPrice = Math.min(...comparedProducts.map((p) => p.price));
    const maxThroughput = Math.max(...comparedProducts.map((p) => p.throughputGbps));
    const minLatency = Math.min(...comparedProducts.map((p) => p.latencyMs));
    const maxSla = Math.max(...comparedProducts.map((p) => p.slaPercent));
    const maxScore = Math.max(...comparedProducts.map((p) => computeValueScore(p)));
    return { minPrice, maxThroughput, minLatency, maxSla, maxScore };
  }, [comparedProducts]);

  return (
    <div className="animate-view-enter space-y-4">
      {/* Filter & Compare Toolbar */}
      <div
        className={`glass-panel flex flex-col gap-3 rounded-3xl p-4 transition lg:flex-row lg:items-center lg:justify-between ${
          highlightSection === 'catalog:filters' ? 'intent-active-ring' : ''
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU or model..."
              className="rounded-full border border-slate-200/80 bg-white/90 py-1.5 pl-8 pr-3.5 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <Filter className="mr-1 h-3.5 w-3.5 text-indigo-400" />
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                data-testid={`catalog-filter-${cat.toLowerCase()}`}
                onClick={() => onSetCategoryFilter(cat)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  categoryFilter === cat
                    ? 'bg-slate-900 text-white shadow-xs dark:bg-indigo-600'
                    : 'glass-subcard text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {cat === 'all' ? 'All' : cat}
              </button>
            ))}
          </div>

          <select
            aria-label="Maximum Price Filter"
            value={maxPrice ?? ''}
            onChange={(e) => onSetMaxPrice(e.target.value ? Number(e.target.value) : null)}
            className="glass-subcard rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none dark:text-slate-200"
          >
            <option value="" className="bg-white dark:bg-slate-900">
              Any Budget
            </option>
            <option value="5000" className="bg-white dark:bg-slate-900">
              Under ₹5,000
            </option>
            <option value="10000" className="bg-white dark:bg-slate-900">
              Under ₹10,000
            </option>
            <option value="13000" className="bg-white dark:bg-slate-900">
              Under ₹13,000
            </option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const top3 = [...filtered]
                .sort((a, b) => b.rating - a.rating)
                .slice(0, 3)
                .map((p) => p.id);
              onSelectMany(top3);
              if (top3.length >= 2) onCompareSelected(top3);
            }}
            className="glass-subcard rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-400/50 dark:text-slate-200"
          >
            Quick Top 3
          </button>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {selectedProductIds.length} selected
          </span>
          <button
            type="button"
            disabled={selectedProductIds.length < 2}
            onClick={() => onCompareSelected(selectedProductIds)}
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-600 disabled:opacity-40 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            <Layers className="h-3.5 w-3.5" />
            Compare ({selectedProductIds.length})
          </button>
        </div>
      </div>

      {/* Live Comparison Matrix */}
      {comparedProducts.length >= 2 && bestMetrics && (
        <div
          className={`glass-panel animate-view-enter rounded-3xl border-indigo-400/40 p-5 ${
            highlightSection === 'catalog:compare-matrix' ? 'intent-active-ring' : ''
          }`}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-cyan-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Side-by-Side Technical & Value Matrix ({comparedProducts.length} SKUs)
              </h2>
            </div>
            <button
              type="button"
              onClick={onClearComparison}
              className="glass-subcard inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-semibold">Dimension</th>
                  {comparedProducts.map((p) => {
                    const score = computeValueScore(p);
                    const isWinner = score === bestMetrics.maxScore;
                    return (
                      <th key={p.id} className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                            {p.name}
                          </span>
                          {isWinner && (
                            <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <Award className="h-2.5 w-2.5" /> Best Value
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] font-normal text-slate-400">
                          {p.sku} • {p.category}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 tabular-nums dark:divide-slate-800/80">
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-500 dark:text-slate-400">
                    Unit Price
                  </td>
                  {comparedProducts.map((p) => (
                    <td
                      key={p.id}
                      className={`px-3 py-2.5 font-mono font-bold ${
                        p.price === bestMetrics.minPrice
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {formatINR(p.price)}
                      {p.price === bestMetrics.minPrice && ' (Lowest)'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-500 dark:text-slate-400">
                    Throughput
                  </td>
                  {comparedProducts.map((p) => (
                    <td
                      key={p.id}
                      className={`px-3 py-2.5 font-mono font-semibold ${
                        p.throughputGbps === bestMetrics.maxThroughput
                          ? 'text-cyan-600 dark:text-cyan-300'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {p.throughputGbps} Gbps
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-500 dark:text-slate-400">
                    P99 Latency
                  </td>
                  {comparedProducts.map((p) => (
                    <td
                      key={p.id}
                      className={`px-3 py-2.5 font-mono font-semibold ${
                        p.latencyMs === bestMetrics.minLatency
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {p.latencyMs} ms
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-500 dark:text-slate-400">
                    Uptime SLA
                  </td>
                  {comparedProducts.map((p) => (
                    <td
                      key={p.id}
                      className={`px-3 py-2.5 font-mono font-semibold ${
                        p.slaPercent === bestMetrics.maxSla
                          ? 'text-indigo-600 dark:text-indigo-300'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {p.slaPercent}%
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-500 dark:text-slate-400">
                    Power / Warranty
                  </td>
                  {comparedProducts.map((p) => (
                    <td key={p.id} className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                      {p.powerWatts}W • {p.warrantyMonths} mo
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-slate-500 dark:text-slate-400">
                    Value Index
                  </td>
                  {comparedProducts.map((p) => {
                    const score = computeValueScore(p);
                    return (
                      <td
                        key={p.id}
                        className={`px-3 py-2.5 font-mono font-bold ${
                          score === bestMetrics.maxScore
                            ? 'text-emerald-600 dark:text-emerald-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {score} pts
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Product Grid with Mini Circular Score Rings */}
      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((product) => {
            const isSelected = selectedProductIds.includes(product.id);
            const isCompared = comparedProductIds.includes(product.id);
            const ratingPct = Math.round((product.rating / 5) * 100);

            return (
              <div
                key={product.id}
                onClick={() => onToggleSelect(product.id)}
                className={`glass-panel cursor-pointer rounded-3xl p-4 transition-all duration-200 hover:-translate-y-1 ${
                  isCompared
                    ? 'border-indigo-400/70 ring-2 ring-indigo-500/25'
                    : isSelected
                      ? 'border-cyan-400/70 ring-2 ring-cyan-500/20'
                      : ''
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                        {product.category}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">{product.sku}</span>
                    </div>
                    <h3 className="font-display mt-1.5 text-base font-bold text-slate-900 dark:text-white">
                      {product.name}
                    </h3>
                    <div className="mt-1 text-lg font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                      {formatINR(product.price)}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <RadialGaugeRing
                      percent={ratingPct}
                      centerPrimary={`${product.rating.toFixed(1)}★`}
                      centerSecondary="Score"
                      gradientFrom="#4f46e5"
                      gradientTo="#0ea5e9"
                      size={82}
                      strokeWidth={6}
                      orbit={false}
                    />
                    <div
                      className={`flex h-6 w-6 items-center justify-center rounded-full border transition ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-slate-300 bg-white/70 dark:border-slate-600 dark:bg-slate-900'
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                    </div>
                  </div>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {product.summary}
                </p>

                <div className="glass-subcard mt-3 grid grid-cols-3 gap-2 rounded-2xl p-3 text-xs tabular-nums">
                  <div>
                    <div className="text-[11px] text-slate-400">Throughput</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {product.throughputGbps} Gbps
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Latency</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {product.latencyMs} ms
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">SLA / Stock</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {product.slaPercent}% • {product.stock}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="glass-panel rounded-3xl p-8 text-center space-y-2.5">
          <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No infrastructure SKUs match your active filters
          </div>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              onSetCategoryFilter('all');
              onSetMaxPrice(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Catalog Filters
          </button>
        </div>
      )}
    </div>
  );
}
