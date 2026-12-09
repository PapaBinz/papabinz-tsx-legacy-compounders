import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { StockScreenerRow, TsxIndexResponse } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TrendingUp, TrendingDown, Activity } from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from "recharts";

type RangeKey = "Day" | "1M" | "3M" | "6M" | "1Y" | "5Y";

const RANGE_TRADING_DAYS: Record<Exclude<RangeKey, "Day">, number> = {
  "1M": 22,
  "3M": 65,
  "6M": 130,
  "1Y": 260,
  "5Y": 1300,
};

interface TsxMarketBannerProps {
  stocks: StockScreenerRow[];
  /** API endpoint for the index (defaults to the S&P/TSX Composite) */
  endpoint?: string;
  /** Header label, e.g. "Toronto Stock Exchange · ^TSX" */
  title?: string;
  /** Short name used in the UP/DOWN badge, e.g. "TSX", "NYSE", "NASDAQ" */
  shortName?: string;
  /** Default index name shown under the header */
  defaultName?: string;
  /** Prefix for test ids */
  testPrefix?: string;
  /** Show the PapaBinZ 24 TSX leaders breadth bar */
  showBreadth?: boolean;
}

function formatIndexNum(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return val.toLocaleString("en-CA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatAxisDate(iso: string, range: RangeKey): string {
  if (range === "Day") return iso;
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = Number(parts[1]) - 1;
  const d = Number(parts[2]);
  if (range === "5Y") {
    return `${months[m] ?? parts[1]} '${parts[0].slice(-2)}`;
  }
  return `${months[m] ?? parts[1]} ${d}`;
}

export function TsxMarketBanner({
  stocks,
  endpoint = "/api/tsx-index",
  title = "Toronto Stock Exchange · ^TSX",
  shortName = "TSX",
  defaultName = "S&P/TSX Composite Index",
  testPrefix = "tsx",
  showBreadth = true,
}: TsxMarketBannerProps) {
  const [range, setRange] = useState<RangeKey>("Day");

  const { data, isLoading } = useQuery<TsxIndexResponse>({
    queryKey: [endpoint],
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });

  const chartData = useMemo(() => {
    if (range === "Day") {
      return data?.daySeries ?? [];
    }
    const all = data?.series ?? [];
    if (all.length === 0) return [];
    const sliceCount = RANGE_TRADING_DAYS[range];
    return all.slice(-sliceCount);
  }, [data, range]);

  const periodStats = useMemo(() => {
    // Day view: measure against yesterday's close so it matches today's change.
    if (
      range === "Day" &&
      typeof data?.price === "number" &&
      typeof data?.change === "number" &&
      Number.isFinite(data.price - data.change) &&
      data.price - data.change > 0
    ) {
      const startClose = data.price - data.change;
      const endClose = data.price;
      const diff = endClose - startClose;
      const pct = (diff / startClose) * 100;
      return { startClose, endClose, diff, pct, isUp: diff >= 0 };
    }
    if (chartData.length < 2) {
      return { startClose: null, endClose: null, diff: null, pct: null, isUp: true };
    }
    const startClose = chartData[0].close;
    const endClose = chartData[chartData.length - 1].close;
    const diff = endClose - startClose;
    const pct = startClose > 0 ? (diff / startClose) * 100 : 0;
    return { startClose, endClose, diff, pct, isUp: diff >= 0 };
  }, [chartData, range, data]);

  // Live up/down breadth of our 24 TSX compounders today
  const breadth = useMemo(() => {
    let up = 0;
    let down = 0;
    let flat = 0;
    for (const s of stocks) {
      if (s.changesPercentage === null || s.changesPercentage === undefined) continue;
      if (s.changesPercentage > 0.005) up++;
      else if (s.changesPercentage < -0.005) down++;
      else flat++;
    }
    const total = up + down + flat;
    return {
      up,
      down,
      flat,
      total,
      upPct: total > 0 ? (up / total) * 100 : 50,
    };
  }, [stocks]);

  const todayIsUp = (data?.change ?? 0) >= 0;
  const chartIsUp = periodStats.isUp;
  const strokeColor = chartIsUp ? "#059669" : "#e11d48";
  const gradientId = `${testPrefix}${chartIsUp ? "AreaUp" : "AreaDown"}`;

  const yDomain = useMemo(() => {
    if (chartData.length === 0) return ["auto", "auto"] as const;
    let min = Infinity;
    let max = -Infinity;
    for (const pt of chartData) {
      if (pt.close < min) min = pt.close;
      if (pt.close > max) max = pt.close;
    }
    if (periodStats.startClose !== null) {
      min = Math.min(min, periodStats.startClose);
      max = Math.max(max, periodStats.startClose);
    }
    const pad = Math.max((max - min) * 0.12, 20);
    return [Math.floor(min - pad), Math.ceil(max + pad)] as const;
  }, [chartData, periodStats.startClose]);

  return (
    <Card
      className="border-border/80 bg-card/95 shadow-sm overflow-hidden"
      data-testid={`${testPrefix}-market-banner`}
    >
      <CardContent className="p-4 sm:p-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Left: Live S&P/TSX Composite Index Quote + Breadth */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-primary" />
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {title}
                </span>
              </div>
              {data?.price !== null && data?.price !== undefined && (
                <Badge
                  className={
                    todayIsUp
                      ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 gap-1"
                      : "bg-rose-600/15 text-rose-700 dark:text-rose-300 border-rose-500/30 gap-1"
                  }
                  variant="outline"
                  data-testid={`badge-${testPrefix}-direction`}
                >
                  {todayIsUp ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5" />
                  )}
                  <span>{todayIsUp ? `${shortName} UP TODAY` : `${shortName} DOWN TODAY`}</span>
                </Badge>
              )}
            </div>

            <div>
              <div className="text-xs font-medium text-muted-foreground">
                {data?.name ?? defaultName}
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-0.5">
                <span
                  className="num text-2xl sm:text-3xl font-bold tracking-tight"
                  data-testid={`${testPrefix}-index-price`}
                >
                  {isLoading ? "Loading..." : formatIndexNum(data?.price)}
                </span>
                {data?.change !== null && data?.change !== undefined && (
                  <span
                    className={`num text-sm font-semibold flex items-center gap-1 ${
                      todayIsUp
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                    data-testid={`${testPrefix}-index-change`}
                  >
                    {todayIsUp ? "+" : ""}
                    {formatIndexNum(data.change)} (
                    {todayIsUp ? "+" : ""}
                    {(data.changesPercentage ?? 0).toFixed(2)}%)
                  </span>
                )}
              </div>
            </div>

            {/* Key Index Ranges */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-md border bg-muted/25 px-2.5 py-1.5">
                <div className="text-[11px] text-muted-foreground">Day Range</div>
                <div className="num font-medium">
                  {formatIndexNum(data?.dayLow)} – {formatIndexNum(data?.dayHigh)}
                </div>
              </div>
              <div className="rounded-md border bg-muted/25 px-2.5 py-1.5">
                <div className="text-[11px] text-muted-foreground">52-Week Range</div>
                <div className="num font-medium">
                  {formatIndexNum(data?.yearLow)} – {formatIndexNum(data?.yearHigh)}
                </div>
              </div>
            </div>

            {/* Live Up / Down Breadth Bar for our 24 TSX Compounders */}
            {showBreadth && breadth.total > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground font-medium">
                    PapaBinZ 24 TSX Leaders Today
                  </span>
                  <span className="num font-medium">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {breadth.up} Up
                    </span>
                    {" · "}
                    <span className="text-rose-600 dark:text-rose-400">
                      {breadth.down} Down
                    </span>
                    {breadth.flat > 0 ? ` · ${breadth.flat} Flat` : ""}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-rose-500/35 overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all"
                    style={{ width: `${breadth.upPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right: Interactive S&P/TSX Up/Down Area Chart */}
          <div className="lg:col-span-7 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-medium text-muted-foreground">{range} Trend:</span>
                {periodStats.pct !== null && (
                  <span
                    className={`num font-semibold inline-flex items-center gap-1 ${
                      chartIsUp
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                    data-testid={`${testPrefix}-period-change`}
                  >
                    {chartIsUp ? (
                      <TrendingUp className="w-3.5 h-3.5" />
                    ) : (
                      <TrendingDown className="w-3.5 h-3.5" />
                    )}
                    {chartIsUp ? "+" : ""}
                    {formatIndexNum(periodStats.diff)} ({chartIsUp ? "+" : ""}
                    {periodStats.pct.toFixed(2)}%)
                  </span>
                )}
              </div>

              <div className="inline-flex items-center gap-1 bg-muted/50 p-0.5 rounded-md border">
                {(["Day", "1M", "3M", "6M", "1Y", "5Y"] as RangeKey[]).map((key) => (
                  <Button
                    key={key}
                    size="sm"
                    variant={range === key ? "default" : "ghost"}
                    className="h-6 px-2 text-[11px] font-medium"
                    onClick={() => setRange(key)}
                    data-testid={`btn-${testPrefix}-range-${key}`}
                  >
                    {key}
                  </Button>
                ))}
              </div>
            </div>

            <div className="h-[145px] w-full" data-testid={`${testPrefix}-index-chart`}>
              {chartData.length > 1 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="date"
                      tickFormatter={(val) => formatAxisDate(String(val), range)}
                      tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={32}
                    />
                    <YAxis
                      domain={yDomain}
                      tickFormatter={(v: number) => `${(v / 1000).toFixed(1)}k`}
                      tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                      axisLine={false}
                      tickLine={false}
                      width={42}
                    />
                    {periodStats.startClose !== null && (
                      <ReferenceLine
                        y={periodStats.startClose}
                        stroke="hsl(var(--muted-foreground))"
                        strokeDasharray="3 3"
                        strokeOpacity={0.45}
                      />
                    )}
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "hsl(var(--card))",
                        borderColor: "hsl(var(--border))",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                      labelFormatter={(label) => `Date: ${label}`}
                      formatter={(val: number) => [formatIndexNum(val), `${shortName} Close`]}
                    />
                    <Area
                      type="monotone"
                      dataKey="close"
                      stroke={strokeColor}
                      strokeWidth={2}
                      fill={`url(#${gradientId})`}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-muted-foreground rounded-md border border-dashed">
                  {isLoading ? `Loading ${defaultName} chart...` : `${shortName} chart data unavailable`}
                </div>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
