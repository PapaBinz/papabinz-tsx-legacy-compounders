import { PortfolioMoodFace } from "@/components/MarketThermometer";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Activity,
  Loader2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from "recharts";

export type PortfolioRangeKey = "Day" | "1M" | "3M" | "6M" | "1Y" | "5Y";

const RANGE_TRADING_DAYS: Record<Exclude<PortfolioRangeKey, "Day">, number> = {
  "1M": 22,
  "3M": 65,
  "6M": 130,
  "1Y": 260,
  "5Y": 1300,
};

export interface PortfolioChartPoint {
  date: string;
  close: number;
}

export interface PortfolioTickerLiveQuote {
  symbol: string;
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  yearHigh: number | null;
  yearLow: number | null;
}

export interface PersonalPortfolioAnalyticsData {
  totalValue: number;
  todayChangeCad: number;
  todayChangePct: number;
  dayLowValue: number;
  dayHighValue: number;
  yearLowValue: number;
  yearHighValue: number;
  breadth: {
    up: number;
    down: number;
    flat: number;
    total: number;
  };
  series: PortfolioChartPoint[];
  daySeries: PortfolioChartPoint[];
  quotes: Record<string, PortfolioTickerLiveQuote>;
  fetchedAt: string;
}

interface PersonalPortfolioChartBannerProps {
  analytics: PersonalPortfolioAnalyticsData | null;
  loading: boolean;
  tickerCount: number;
  ownedCount: number;
  fallbackTotalValue: number;
  estAnnualDividends?: number;
  title?: string;
  /** Show the PapaBinZ face that follows this portfolio's move today. */
  showMood?: boolean;
  accent?: "fuchsia" | "blue" | "rose";
  onRefresh: () => void;
}

function formatAxisDate(iso: string, range: PortfolioRangeKey): string {
  if (range === "Day") return iso;
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (range === "5Y") {
    return `${months[m] ?? parts[1]} '${parts[0].slice(-2)}`;
  }
  return `${months[m] ?? parts[1]} ${d}`;
}

function formatExactCad(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return "$0.00";
  const sign = val < 0 ? "-" : "";
  return `${sign}$${Math.abs(val).toLocaleString("en-CA", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatCompactCad(val: number): string {
  if (!Number.isFinite(val)) return "$0";
  if (Math.abs(val) >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 1_000) return `$${(val / 1_000).toFixed(1)}k`;
  return `$${Math.round(val)}`;
}

export function PersonalPortfolioChartBanner({
  analytics,
  loading,
  tickerCount,
  ownedCount,
  fallbackTotalValue,
  estAnnualDividends,
  title,
  showMood,
  accent = "fuchsia",
  onRefresh,
}: PersonalPortfolioChartBannerProps) {
  const [range, setRange] = useState<PortfolioRangeKey>("3M");

  const accentStyles = {
    fuchsia: {
      card: "border-fuchsia-500/35 bg-gradient-to-br from-background via-card to-fuchsia-500/[0.04]",
      icon: "text-fuchsia-600 dark:text-fuchsia-400",
      pill: "bg-fuchsia-600 text-white",
    },
    blue: {
      card: "border-sky-500/40 bg-gradient-to-br from-background via-card to-sky-500/[0.05]",
      icon: "text-sky-600 dark:text-sky-400",
      pill: "bg-sky-600 text-white",
    },
    rose: {
      card: "border-rose-500/40 bg-gradient-to-br from-background via-card to-rose-500/[0.05]",
      icon: "text-rose-600 dark:text-rose-400",
      pill: "bg-rose-600 text-white",
    },
  }[accent];

  const chartData = useMemo(() => {
    if (!analytics) return [];
    if (range === "Day") {
      return analytics.daySeries ?? [];
    }
    const all = analytics.series ?? [];
    if (all.length === 0) return [];
    return all.slice(-RANGE_TRADING_DAYS[range]);
  }, [analytics, range]);

  const periodStats = useMemo(() => {
    if (chartData.length < 2) {
      return { startClose: null, endClose: null, diff: null, pct: null, isUp: true };
    }
    const startClose = chartData[0].close;
    const endClose = chartData[chartData.length - 1].close;
    const diff = endClose - startClose;
    const pct = startClose > 0 ? (diff / startClose) * 100 : 0;
    return { startClose, endClose, diff, pct, isUp: diff >= 0 };
  }, [chartData]);

  const yDomain = useMemo(() => {
    if (chartData.length === 0) return ["auto", "auto"] as const;
    let min = Infinity;
    let max = -Infinity;
    for (const pt of chartData) {
      if (pt.close < min) min = pt.close;
      if (pt.close > max) max = pt.close;
    }
    const pad = Math.max((max - min) * 0.12, Math.max(max * 0.005, 10));
    return [Math.max(0, Math.floor(min - pad)), Math.ceil(max + pad)] as const;
  }, [chartData]);

  const totalValue = analytics?.totalValue ?? fallbackTotalValue;
  const todayChangeCad = analytics?.todayChangeCad ?? 0;
  const todayChangePct = analytics?.todayChangePct ?? 0;
  const todayIsUp = todayChangeCad >= 0;
  const chartIsUp = periodStats.isUp;
  const strokeColor = chartIsUp ? "#059669" : "#e11d48";
  const safeSlug = (title || accent).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const gradientId = `${chartIsUp ? "portfolioAreaUp" : "portfolioAreaDown"}-${safeSlug}`;

  const breadth = analytics?.breadth ?? { up: 0, down: 0, flat: 0, total: 0 };
  const upPct = breadth.total > 0 ? (breadth.up / breadth.total) * 100 : 50;

  return (
    <div
      className={`rounded-xl border p-4 shadow-sm ${accentStyles.card}`}
      data-testid={`personal-portfolio-live-banner-${safeSlug}`}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Left: Live Portfolio Value, Daily Gain/Loss, Ranges & Breadth */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-foreground">
              <Activity className={`w-3.5 h-3.5 ${accentStyles.icon}`} />
              <span>{title ? `${title} · LIVE CAD` : "PERSONAL PORTFOLIO · LIVE CAD"}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge
                variant="outline"
                className={
                  todayIsUp
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold text-[11px]"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400 font-semibold text-[11px]"
                }
              >
                {todayIsUp ? (
                  <TrendingUp className="w-3 h-3 mr-1" />
                ) : (
                  <TrendingDown className="w-3 h-3 mr-1" />
                )}
                {todayIsUp ? "PORTFOLIO UP TODAY" : "PORTFOLIO DOWN TODAY"}
              </Badge>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                onClick={onRefresh}
                disabled={loading}
                title="Refresh live portfolio prices"
                aria-label="Refresh live portfolio prices"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {ownedCount > 0
                  ? `Owned Portfolio Value (${ownedCount} Holdings)`
                  : `Tracked Portfolio Value (${tickerCount} Tickers)`}
              </span>
              {estAnnualDividends !== undefined && estAnnualDividends > 0 && (
                <span className="num font-semibold text-emerald-600 dark:text-emerald-400">
                  Est. Div: {formatExactCad(estAnnualDividends, 0)}/yr ({formatExactCad(estAnnualDividends / 12, 0)}/mo)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-baseline gap-2.5 mt-0.5">
              <span
                className="num text-2xl sm:text-3xl font-bold tracking-tight text-foreground"
                data-testid="portfolio-live-total-value"
              >
                {formatExactCad(totalValue, 2)}
              </span>
              <span
                className={`num text-sm font-semibold ${
                  todayIsUp
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
                data-testid="portfolio-live-today-change"
              >
                {todayChangeCad >= 0 ? "+" : ""}
                {formatExactCad(todayChangeCad, 2)} ({todayChangePct >= 0 ? "+" : ""}
                {todayChangePct.toFixed(2)}%)
              </span>
            </div>
          </div>
          {showMood && (
            <div className="flex justify-center sm:justify-start">
              <PortfolioMoodFace pct={analytics ? todayChangePct : null} size="md" testId="portfolio-mood-single" />
            </div>
          )}

          {/* Day Range & 52-Week Range */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-lg border bg-muted/30 px-2.5 py-2">
              <div className="text-[11px] text-muted-foreground">Day Range</div>
              <div className="num font-semibold text-foreground mt-0.5">
                {analytics
                  ? `${formatExactCad(analytics.dayLowValue, 0)} – ${formatExactCad(analytics.dayHighValue, 0)}`
                  : "—"}
              </div>
            </div>
            <div className="rounded-lg border bg-muted/30 px-2.5 py-2">
              <div className="text-[11px] text-muted-foreground">52-Week Range</div>
              <div className="num font-semibold text-foreground mt-0.5">
                {analytics
                  ? `${formatExactCad(analytics.yearLowValue, 0)} – ${formatExactCad(analytics.yearHighValue, 0)}`
                  : "—"}
              </div>
            </div>
          </div>

          {/* Up / Down Breadth Bar */}
          {breadth.total > 0 && (
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">
                  Your {breadth.total} Portfolio Tickers Today
                </span>
                <span className="num font-semibold">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {breadth.up} Up
                  </span>
                  <span className="text-muted-foreground mx-1.5">·</span>
                  <span className="text-rose-600 dark:text-rose-400">
                    {breadth.down} Down
                  </span>
                  {breadth.flat > 0 && (
                    <>
                      <span className="text-muted-foreground mx-1.5">·</span>
                      <span className="text-muted-foreground">{breadth.flat} Flat</span>
                    </>
                  )}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-rose-500/75 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(96, upPct))}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Right: Interactive Portfolio Area Chart (Day / 1M / 3M / 6M / 1Y / 5Y) */}
        <div className="lg:col-span-7 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground font-medium">
                {range} Trend:
              </span>
              {periodStats.diff !== null && periodStats.pct !== null ? (
                <span
                  className={`num font-semibold inline-flex items-center gap-1 ${
                    chartIsUp
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                  data-testid="portfolio-period-trend"
                >
                  {chartIsUp ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5" />
                  )}
                  {periodStats.diff >= 0 ? "+" : ""}
                  {formatExactCad(periodStats.diff, 2)} ({periodStats.pct >= 0 ? "+" : ""}
                  {periodStats.pct.toFixed(2)}%)
                </span>
              ) : (
                <span className="text-muted-foreground">
                  {loading ? "Loading live history..." : "—"}
                </span>
              )}
            </div>

            <div className="inline-flex items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5">
              {(["Day", "1M", "3M", "6M", "1Y", "5Y"] as PortfolioRangeKey[]).map(
                (r) => (
                  <Button
                    key={r}
                    type="button"
                    size="sm"
                    variant={range === r ? "default" : "ghost"}
                    onClick={() => setRange(r)}
                    className={`h-6 px-2 text-[11px] font-semibold ${
                      range === r
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                    data-testid={`btn-portfolio-range-${r}`}
                  >
                    {r}
                  </Button>
                )
              )}
            </div>
          </div>

          <div className="h-[170px] w-full">
            {loading && chartData.length === 0 ? (
              <div className="h-full w-full rounded-lg border border-dashed flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin text-fuchsia-500" />
                <span>Calculating live portfolio chart across your tickers...</span>
              </div>
            ) : chartData.length < 2 ? (
              <div className="h-full w-full rounded-lg border border-dashed flex items-center justify-center text-xs text-muted-foreground px-4 text-center">
                {range === "Day"
                  ? "Intraday data appears during active TSX trading hours (9:30 AM – 4:00 PM ET). Try 1M, 3M, 6M, 1Y, or 5Y."
                  : "Enter dollar amounts for your saved tickers below to view your live portfolio chart."}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartData}
                  margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                      <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => formatAxisDate(String(v), range)}
                    tick={{ fontSize: 10, fill: "currentColor", opacity: 0.65 }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={34}
                  />
                  <YAxis
                    domain={yDomain as any}
                    tickFormatter={(v) => formatCompactCad(Number(v))}
                    tick={{ fontSize: 10, fill: "currentColor", opacity: 0.65 }}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  {periodStats.startClose !== null && (
                    <ReferenceLine
                      y={periodStats.startClose}
                      stroke="currentColor"
                      strokeOpacity={0.25}
                      strokeDasharray="3 3"
                    />
                  )}
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const pt = payload[0].payload as PortfolioChartPoint;
                      const diffFromStart =
                        periodStats.startClose !== null
                          ? pt.close - periodStats.startClose
                          : 0;
                      const pctFromStart =
                        periodStats.startClose && periodStats.startClose > 0
                          ? (diffFromStart / periodStats.startClose) * 100
                          : 0;
                      return (
                        <div className="rounded-lg border bg-popover/95 backdrop-blur px-3 py-2 text-xs shadow-md">
                          <div className="text-[11px] text-muted-foreground">
                            {pt.date}
                          </div>
                          <div className="num font-bold text-sm text-foreground mt-0.5">
                            {formatExactCad(pt.close, 2)}
                          </div>
                          <div
                            className={`num text-[11px] font-semibold ${
                              diffFromStart >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {diffFromStart >= 0 ? "+" : ""}
                            {formatExactCad(diffFromStart, 2)} ({pctFromStart >= 0 ? "+" : ""}
                            {pctFromStart.toFixed(2)}%) vs start
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="close"
                    stroke={strokeColor}
                    strokeWidth={2}
                    fillOpacity={1}
                    fill={`url(#${gradientId})`}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
