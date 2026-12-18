import React, { useEffect, useState } from 'react';
import {
  X,
  ArrowUpRight,
  ArrowDownRight,
  ExternalLink,
  Sparkles,
  Wallet,
  Newspaper,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { fetchTickerDetail, TickerDetailResponse } from '../services/geminiService';
import { ResearchFocus } from '../services/answerEngine';
import { InlineDisclaimer } from './compliance/Compliance';

interface TickerDrawerProps {
  symbol: string | null;
  onClose: () => void;
  onPaperTrade: (trade: {
    ticker: string;
    name: string;
    action: 'BUY';
    entryPrice: number;
  }) => void;
  onAskSentinel: (query: string, focus?: ResearchFocus) => void;
}

const RANGES: Array<{ id: '5d' | '1mo' | '3mo'; label: string }> = [
  { id: '5d', label: '5D' },
  { id: '1mo', label: '1M' },
  { id: '3mo', label: '3M' },
];

const fmtUsd = (n?: number) =>
  typeof n === 'number' && Number.isFinite(n)
    ? n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—';

const fmtVol = (n?: number) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
};

export const TickerDrawer: React.FC<TickerDrawerProps> = ({
  symbol,
  onClose,
  onPaperTrade,
  onAskSentinel,
}) => {
  const [range, setRange] = useState<'5d' | '1mo' | '3mo'>('1mo');
  const [data, setData] = useState<TickerDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!symbol) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [symbol, onClose]);

  useEffect(() => {
    if (!symbol) {
      setData(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    fetchTickerDetail(symbol, range)
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || `Could not load live data for ${symbol}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [symbol, range]);

  if (!symbol) return null;

  const isPositive = (data?.changePct ?? 0) >= 0;
  const chartColor = isPositive ? '#059669' : '#e11d48';
  const minPrice =
    data?.points?.length ? Math.min(...data.points.map((p) => p.price)) * 0.992 : undefined;
  const maxPrice =
    data?.points?.length ? Math.max(...data.points.map((p) => p.price)) * 1.008 : undefined;

  return (
    <div
      className="fixed inset-0 z-[75] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Live market detail for ${symbol}`}
    >
      <div className="absolute inset-0 bg-slate-900/35 backdrop-blur-[1px]" onClick={onClose} />

      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl sentinel-slide-in">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-bold text-slate-900 text-base">{symbol}</span>
              {data?.exchange && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{data.exchange}</span>
                </>
              )}
              {data?.marketState && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{data.marketState === 'REGULAR' ? 'Market Open' : 'Latest Close'}</span>
                </>
              )}
            </div>
            <h2 className="mt-0.5 truncate text-sm font-medium text-slate-600">
              {data?.name || 'Loading live Yahoo Finance quote…'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticker details"
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {loading && !data ? (
            <div className="space-y-4">
              <div className="h-9 w-40 rounded-lg bg-slate-100 sentinel-skeleton" />
              <div className="h-52 w-full rounded-xl bg-slate-100 sentinel-skeleton" />
              <div className="grid grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-16 rounded-xl bg-slate-100 sentinel-skeleton" />
                ))}
              </div>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <p className="font-semibold">Unable to load live quote</p>
              <p className="mt-1 text-xs">{error}</p>
            </div>
          ) : data ? (
            <>
              {/* Price + Timeframe Selector */}
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {fmtUsd(data.price)}
                  </div>
                  <div
                    className={`mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                      isPositive ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {isPositive ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {data.change >= 0 ? '+' : ''}
                    {data.change.toFixed(2)} ({data.changePct >= 0 ? '+' : ''}
                    {data.changePct.toFixed(2)}%) today
                  </div>
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {RANGES.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setRange(r.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                        range === r.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interactive Price Chart */}
              <div className="relative h-56 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                {loading && (
                  <div className="absolute right-3 top-3 z-10 inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <RefreshCw className="h-3 w-3 animate-spin" /> Updating…
                  </div>
                )}
                {data.points.length > 1 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.points} margin={{ top: 8, right: 6, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="tickerFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={chartColor} stopOpacity={0.22} />
                          <stop offset="95%" stopColor={chartColor} stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={28}
                      />
                      <YAxis
                        domain={[minPrice ?? 'auto', maxPrice ?? 'auto']}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
                        width={54}
                      />
                      <ReferenceLine
                        y={data.previousClose}
                        stroke="#cbd5e1"
                        strokeDasharray="3 3"
                      />
                      <Tooltip
                        formatter={(val: any) => [fmtUsd(Number(val)), symbol]}
                        contentStyle={{
                          borderRadius: 10,
                          border: '1px solid #e2e8f0',
                          fontSize: 12,
                          backgroundColor: '#ffffff',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="price"
                        stroke={chartColor}
                        strokeWidth={2}
                        fill="url(#tickerFill)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    Price history unavailable for this timeframe.
                  </div>
                )}
              </div>

              {/* 4 Key Market Stats */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-slate-500">Previous Close</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                    {fmtUsd(data.previousClose)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-slate-500">Day Range</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                    {data.dayLow && data.dayHigh ? `${fmtUsd(data.dayLow)} – ${fmtUsd(data.dayHigh)}` : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-slate-500">52-Week Range</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                    {data.fiftyTwoWeekLow && data.fiftyTwoWeekHigh
                      ? `${fmtUsd(data.fiftyTwoWeekLow)} – ${fmtUsd(data.fiftyTwoWeekHigh)}`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-slate-500">Volume</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                    {fmtVol(data.volume)}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onPaperTrade({
                      ticker: data.symbol,
                      name: data.name,
                      action: 'BUY',
                      entryPrice: data.price,
                    });
                    onClose();
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
                >
                  <Wallet className="h-3.5 w-3.5" /> Paper trade {data.symbol}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onAskSentinel(
                      `Walk me through ${data.name} (${data.symbol}) at $${data.price.toFixed(2)} (${data.changePct >= 0 ? '+' : ''}${data.changePct}% today): what's driving it, the bull and bear case, and whether an ETF alternative makes more sense.`,
                      'equities'
                    );
                    onClose();
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5 text-blue-600" /> Ask Sentinel about {data.symbol}
                </button>
              </div>

              {/* Latest Exa AI & Live News for this Ticker */}
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <Newspaper className="h-3.5 w-3.5 text-slate-400" />
                    Latest {data.symbol} coverage {data.exaConfigured ? '· Exa AI & Live Wire' : '· Live Wire'}
                  </h3>
                  <a
                    href={`https://finance.yahoo.com/quote/${encodeURIComponent(data.symbol)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                  >
                    Yahoo Finance <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                {data.news.length === 0 ? (
                  <p className="text-xs text-slate-500">No recent news stories matched this ticker yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 border-t border-slate-100">
                    {data.news.map((item, idx) => (
                      <li key={`${item.url}-${idx}`} className="py-3">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group block"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 leading-snug group-hover:text-blue-700">
                              {item.title}
                            </span>
                            <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-slate-400 group-hover:text-blue-600" />
                          </div>
                          {item.summary && (
                            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600">
                              {item.summary}
                            </p>
                          )}
                          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="font-medium text-slate-500">{item.domain}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.publishedAt}</span>
                          </div>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <InlineDisclaimer text="Live quotes and price history from Yahoo Finance may be delayed. Educational research only—not investment advice." />
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
};
