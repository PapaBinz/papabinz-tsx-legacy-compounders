import { useEffect, useMemo, useState } from "react";
import type { StockScreenerRow } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sparkline } from "@/components/Sparkline";
import {
  formatCAD,
  formatPct,
  formatShortDate,
  formatPayMonths,
  formatDeclaredDividend,
  runCompoundingSimulation,
  computePortfolioAssumptions,
} from "@/lib/compounding";
import { getStockQuoteUrl } from "@/lib/quoteLinks";
import { useAppLang } from "@/lib/i18n";
import { RiskBadge, computeStockRisk } from "@/components/RiskBadge";
import {
  ArrowUpDown,
  Award,
  Bell,
  BellRing,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  ListOrdered,
  Play,
  Plus,
  Check,
  ShieldCheck,
  Scale,
  Target,
  TrendingUp,
  Info,
} from "lucide-react";

const STOCK_CALENDAR_MONTHS = [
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

function parsePayMonths(payMonthsStr: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!payMonthsStr) return out;
  const parts = payMonthsStr.split(/[/,\s]+/);
  for (const part of parts) {
    const norm = part.trim().slice(0, 3).toLowerCase();
    const idx = STOCK_CALENDAR_MONTHS.findIndex((m) => m.toLowerCase() === norm);
    if (idx !== -1) out.add(idx + 1);
  }
  return out;
}

function getCycleDotColor(payMonthsStr: string | undefined): string {
  const s = (payMonthsStr ?? "").toLowerCase();
  if (s.startsWith("jan")) return "bg-emerald-500";
  if (s.startsWith("feb")) return "bg-sky-500";
  return "bg-amber-500";
}

function getSeventhTradingDate(year: number, monthIndex: number): Date {
  const d = new Date(year, monthIndex, 7);
  const dow = d.getDay();
  if (dow === 6) d.setDate(9); // Saturday -> Monday 9th
  else if (dow === 0) d.setDate(8); // Sunday -> Monday 8th
  return d;
}

function getNextDay7TradingWindow() {
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = getSeventhTradingDate(now.getFullYear(), now.getMonth());
  if (target.getTime() < todayMid.getTime()) {
    target = getSeventhTradingDate(now.getFullYear(), now.getMonth() + 1);
  }
  const daysUntil = Math.round((target.getTime() - todayMid.getTime()) / (24 * 3600 * 1000));
  const formattedDate = target.toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return {
    targetDate: target,
    daysUntil,
    isToday: daysUntil === 0,
    isTomorrow: daysUntil === 1,
    isWindowSoon: daysUntil <= 2,
    formattedDate,
  };
}

function computeLimitTarget(price: number | null, avgDipPct: number): { targetPrice: number | null; dipPct: number } {
  const dipPct = Math.min(-0.35, avgDipPct);
  if (price === null || !Number.isFinite(price)) return { targetPrice: null, dipPct };
  return {
    targetPrice: Number((price * (1 + dipPct / 100)).toFixed(2)),
    dipPct,
  };
}

function downloadDay7Ics(best6: StockScreenerRow[]) {
  const win = getNextDay7TradingWindow();
  const d = win.targetDate;
  const pad = (n: number) => String(n).padStart(2, "0");
  const dtStart = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T093500`;
  const dtEnd = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T100000`;
  const tickers = best6.map((s) => s.shortTicker).join(", ");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PapaBinZ TSX//7th-of-Month Entry Alert//EN",
    "BEGIN:VEVENT",
    `UID:papabinz-day7-alert-${d.getFullYear()}@papabinz-tsx.pplx.app`,
    `DTSTART;TZID=America/Toronto:${dtStart}`,
    `DTEND;TZID=America/Toronto:${dtEnd}`,
    "RRULE:FREQ=MONTHLY;BYMONTHDAY=7",
    "SUMMARY:PapaBinZ 7th-of-Month Best 6 TSX Entry Window",
    `DESCRIPTION:Check live limit-entry prices for Best 6 TSX stocks (${tickers}) at https://papabinz-tsx.pplx.app (Informational research only).`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    "DESCRIPTION:TSX opens soon — check PapaBinZ 7th-of-Month Best 6 limit prices.",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "papabinz-7th-of-month-tsx-alert.ics";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function computeDefensiveScore(stock: StockScreenerRow): number {
  // Sector resilience (0-30): regulated utilities, consumer staples, essential infrastructure/pipelines, P&C insurance/banks
  let sectorPts = 12;
  if (stock.sector === "Utilities") sectorPts = 30;
  else if (stock.sector === "Consumer Staples") sectorPts = 28;
  else if (
    stock.shortTicker === "ENB" ||
    stock.shortTicker === "TRP" ||
    stock.shortTicker === "WCN" ||
    stock.shortTicker === "IFC"
  ) {
    sectorPts = 24;
  } else if (stock.sector === "Financials") {
    sectorPts = 17;
  } else if (stock.sector === "Information Services") {
    sectorPts = 18;
  }

  // 20-year drawdown resilience (0-30): smaller max drawdown = higher score
  const ddAbs = stock.maxDrawdown20Y !== null ? Math.abs(stock.maxDrawdown20Y) : 40;
  const drawdownPts = Math.max(0, Math.min(30, 30 - Math.max(0, ddAbs - 15) * 0.7));

  // Consecutive annual dividend increases (0-25): rewards Dividend Kings & Aristocrats
  const streakPts = Math.min(25, (stock.consecutiveIncreaseYears / 50) * 25);

  // PapaBinZ quality + value anchor (0-15)
  const qualityPts = Math.min(15, ((stock.buffettScore ?? 50) / 100) * 15);

  return Math.round(Math.min(100, Math.max(0, sectorPts + drawdownPts + streakPts + qualityPts)));
}

interface TopPickTabProps {
  stocks: StockScreenerRow[];
  monthlyContribution: number;
  startingAmount: number;
  basketSymbols: string[];
  quickPanel?: "none" | "top5" | "defensive";
  onChangeQuickPanel?: (panel: "none" | "top5" | "defensive") => void;
  onInspectStock: (symbol: string) => void;
  onSimulateSingleStock: (symbol: string) => void;
  onToggleBasket: (symbol: string) => void;
}

function exLabel(upcoming: boolean | null | undefined, fr: boolean, short = false) {
  if (short) return fr ? (upcoming ? "Ex-div" : "Dernier ex-div") : upcoming ? "Ex" : "Last Ex";
  return fr ? (upcoming ? "Ex-div" : "Dernier ex-div") : upcoming ? "Ex-Div" : "Last Ex-Div";
}

export function TopPickTab({
  stocks,
  monthlyContribution,
  startingAmount,
  basketSymbols,
  quickPanel,
  onChangeQuickPanel,
  onInspectStock,
  onSimulateSingleStock,
  onToggleBasket,
}: TopPickTabProps) {
  const fr = useAppLang() === "fr";
  const [internalPanel, setInternalPanel] = useState<"none" | "top5" | "defensive">("none");
  const activePanel = quickPanel ?? internalPanel;
  const setActivePanel = (next: "none" | "top5" | "defensive") => {
    if (onChangeQuickPanel) onChangeQuickPanel(next);
    else setInternalPanel(next);
  };
  const showTop5 = activePanel === "top5";
  const showTop10Defensive = activePanel === "defensive";
  const setShowTop5 = (v: boolean) => setActivePanel(v ? "top5" : "none");
  const setShowTop10Defensive = (v: boolean) => setActivePanel(v ? "defensive" : "none");
  const [showAllDay7, setShowAllDay7] = useState(false);
  const [day7AlertEnabled, setDay7AlertEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem("papabinz_day7_alert_enabled");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const [showAllCalendar, setShowAllCalendar] = useState(false);
  const [calendarSort, setCalendarSort] = useState<"rank" | "exDiv">("rank");
  const [exDivAsc, setExDivAsc] = useState(true);

  const day7Window = useMemo(() => getNextDay7TradingWindow(), []);

  useEffect(() => {
    try {
      window.localStorage.setItem("papabinz_day7_alert_enabled", String(day7AlertEnabled));
    } catch {
      // ignore storage errors
    }
  }, [day7AlertEnabled]);

  const handleToggleDay7Alert = async () => {
    const next = !day7AlertEnabled;
    setDay7AlertEnabled(next);
    if (next) {
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        try {
          const perm = await Notification.requestPermission();
          if (perm === "granted") {
            setAlertNotice("On-app & browser alerts enabled for the 7th-of-month entry window.");
            return;
          }
        } catch {
          // ignore
        }
      }
      setAlertNotice("On-app 7th-of-month Best-Price Entry Alert is active.");
    } else {
      setAlertNotice("On-app alert muted. You can re-enable it anytime.");
    }
  };

  const ranked = useMemo(() => {
    return [...stocks]
      .filter((s) => s.buffettScore !== null)
      .sort((a, b) => (b.buffettScore ?? 0) - (a.buffettScore ?? 0));
  }, [stocks]);

  const day7Ranked = useMemo(() => {
    return [...stocks]
      .filter((s) => s.day7Behavior != null)
      .sort((a, b) => {
        const scoreDiff = (b.day7Behavior?.day7Score ?? 0) - (a.day7Behavior?.day7Score ?? 0);
        if (scoreDiff !== 0) return scoreDiff;
        return (b.day7Behavior?.avgFwd30dPct ?? 0) - (a.day7Behavior?.avgFwd30dPct ?? 0);
      });
  }, [stocks]);

  const top10Defensive = useMemo(() => {
    return [...stocks]
      .map((s) => ({ stock: s, defensiveScore: computeDefensiveScore(s) }))
      .sort((a, b) => {
        if (b.defensiveScore !== a.defensiveScore) return b.defensiveScore - a.defensiveScore;
        return (b.stock.consecutiveIncreaseYears ?? 0) - (a.stock.consecutiveIncreaseYears ?? 0);
      })
      .slice(0, 10);
  }, [stocks]);

  const topPick = ranked[0] ?? null;
  const top5Picks = ranked.slice(0, 5);
  const runnersUp = ranked.slice(1, 3);

  // Compute 25-year single-stock CELI/TFSA DRIP preview for the #1 pick
  const preview25Y = useMemo(() => {
    if (!topPick) return null;
    const assumptions = computePortfolioAssumptions(
      [topPick],
      [{ symbol: topPick.symbol, weight: 100 }]
    );
    return runCompoundingSimulation({
      monthlyContribution,
      startingAmount,
      horizonYears: 25,
      startingYieldPct: assumptions.weightedYield,
      annualDivGrowthPct: assumptions.weightedDivGrowth,
      annualPriceGrowthPct: assumptions.weightedPriceGrowth,
      dripEnabled: true,
      accountType: "TFSA",
      scenario: "BASE",
    });
  }, [topPick, monthlyContribution, startingAmount]);

  if (!topPick) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Loading live TSX Quality &amp; Value rankings...
        </CardContent>
      </Card>
    );
  }

  const inBasket = basketSymbols.includes(topPick.symbol);
  const rangePct =
    topPick.price !== null &&
    topPick.yearLow !== null &&
    topPick.yearHigh !== null &&
    topPick.yearHigh > topPick.yearLow
      ? Math.max(
          0,
          Math.min(
            100,
            ((topPick.price - topPick.yearLow) / (topPick.yearHigh - topPick.yearLow)) * 100
          )
        )
      : 50;

  const verdictBadgeClass =
    topPick.buffettVerdict === "Strong Value"
      ? "bg-primary text-primary-foreground border-transparent"
      : topPick.buffettVerdict === "Fair Value"
      ? "bg-primary/15 text-primary border-primary/30"
      : "bg-muted text-muted-foreground border-border";

  return (
    <div className="space-y-6">
      {/* 7th-of-Month Best-Price Entry Alert Banner */}
      {day7AlertEnabled && day7Ranked.length > 0 && (
        <div
          className={`rounded-xl border px-4 py-3.5 shadow-sm transition-colors ${
            day7Window.isToday
              ? "bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-400/70"
              : day7Window.isWindowSoon
              ? "bg-amber-50/85 dark:bg-amber-950/30 border-amber-400/70"
              : "bg-primary/5 border-primary/25"
          }`}
          data-testid="day7-entry-alert-banner"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <BellRing
                  className={`w-4 h-4 shrink-0 ${
                    day7Window.isToday
                      ? "text-emerald-600 dark:text-emerald-400"
                      : day7Window.isWindowSoon
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-primary"
                  }`}
                />
                <span className="text-xs font-bold uppercase tracking-wider">
                  7th-of-Month Entry Alert · Best 6 TSX Limit Targets
                </span>
                <Badge
                  variant={day7Window.isToday ? "default" : "outline"}
                  className="text-[11px] font-mono"
                  data-testid="badge-day7-window-status"
                >
                  {day7Window.isToday
                    ? `ACTIVE TODAY · ${day7Window.formattedDate}`
                    : day7Window.isTomorrow
                    ? `OPENS TOMORROW · ${day7Window.formattedDate}`
                    : `Next Window: ${day7Window.formattedDate} (${day7Window.daysUntil}d)`}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Best-price limit zones calculated from each stock&apos;s live TMX price and 5-year 7th-of-month dip behavior. Click any ticker to inspect, or set limit orders before TSX open (9:30 AM EST). Informational only.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                size="sm"
                className="h-8 px-3 text-xs font-semibold gap-1.5 bg-teal-600 hover:bg-teal-700 text-white border-0 shadow-sm"
                onClick={() => downloadDay7Ics(day7Ranked.slice(0, 6))}
                data-testid="btn-download-day7-ics"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Monthly .ics Reminder</span>
              </Button>
              <Button
                size="sm"
                className="h-8 px-3 text-xs font-semibold gap-1.5 bg-amber-600 hover:bg-amber-700 text-white border-0 shadow-sm"
                onClick={() => {
                  document
                    .getElementById("day7-best6-card")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                <Target className="w-3.5 h-3.5" />
                <span>Full Best 6 Table</span>
              </Button>
              <Button
                size="sm"
                className="h-8 px-2.5 text-xs font-semibold bg-slate-600 hover:bg-slate-700 text-white border-0 shadow-sm"
                onClick={handleToggleDay7Alert}
                data-testid="btn-mute-day7-alert"
              >
                Mute
              </Button>
            </div>
          </div>

          {/* Best 6 Quick Limit-Price Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mt-3">
            {day7Ranked.slice(0, 6).map((stock, idx) => {
              const b = stock.day7Behavior!;
              const { targetPrice, dipPct } = computeLimitTarget(
                stock.price,
                b.avgDipVsMonthAvgPct
              );
              const inDipZone =
                (stock.changesPercentage ?? 0) <= -0.5 ||
                (stock.discountFromHighPct !== null && stock.discountFromHighPct <= -10);
              return (
                <a
                  key={stock.symbol}
                  href={getStockQuoteUrl(stock.shortTicker)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open ${stock.shortTicker} on TMX Money`}
                  className="block text-left rounded-lg border bg-card/95 hover:border-primary/60 hover:shadow-sm px-2.5 py-2 transition-all cursor-pointer"
                  data-testid={`alert-pill-${stock.shortTicker}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-xs text-primary inline-flex items-center gap-1">
                      #{idx + 1} {stock.shortTicker}
                      <ExternalLink className="w-2.5 h-2.5 text-muted-foreground" />
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                        inDipZone
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {inDipZone ? "Dip Zone" : "Set Limit"}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-1">
                    <span className="text-[11px] text-muted-foreground">Target</span>
                    <span className="num text-xs font-bold text-foreground">
                      {formatCAD(targetPrice, 2)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-1 text-[10px] text-muted-foreground">
                    <span>Now {formatCAD(stock.price, 2)}</span>
                    <span className="num text-emerald-700 dark:text-emerald-400">
                      {dipPct.toFixed(2)}%
                    </span>
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      )}

      {/* #1 Top Pick Hero Card */}
      <Card className="border-primary/30 shadow-sm overflow-hidden" data-testid="top-pick-hero">
        <div className="bg-primary/5 border-b px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
            <Award className="w-4 h-4" />
            <span>PapaBinZ #1 Single-Stock Pick Today (TSX)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge risk={computeStockRisk(topPick)} />
            <Badge className={verdictBadgeClass}>{topPick.buffettVerdict}</Badge>
            <Badge variant="outline" className="text-xs font-mono">
              PapaBinZ Score: {topPick.buffettScore}/100
            </Badge>
          </div>
        </div>

        {showTop5 && (
          <div
            className="border-b bg-muted/20 px-5 py-4 space-y-3"
            data-testid="panel-top5-today"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <ListOrdered className="w-4 h-4 text-primary" />
                  <span>Today&apos;s Top 5 Canadian TSX Purchase Ideas</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Top 5 TSX compounders ranked live by PapaBinZ 60/40 Quality &amp; Value Score. For informational research only — do your own due diligence.
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setShowTop5(false)}
                data-testid="btn-close-top5-today"
              >
                Hide Top 5
              </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <th className="text-left py-2 px-3 font-medium">Rank</th>
                    <th className="text-left py-2 px-3 font-medium">TSX Stock</th>
                    <th className="text-right py-2 px-3 font-medium">Price</th>
                    <th className="text-right py-2 px-3 font-medium">Today</th>
                    <th className="text-right py-2 px-3 font-medium">52W Pullback</th>
                    <th className="text-right py-2 px-3 font-medium">Yield / Schedule</th>
                    <th className="text-right py-2 px-3 font-medium">PapaBinZ Score</th>
                    <th className="text-right py-2 px-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {top5Picks.map((stock, idx) => {
                    const isStockInBasket = basketSymbols.includes(stock.symbol);
                    return (
                      <tr
                        key={stock.symbol}
                        className="hover:bg-muted/30 transition-colors"
                        data-testid={`row-top5-${stock.shortTicker}`}
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-xs text-primary">
                          #{idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                              {stock.shortTicker}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium truncate max-w-[200px]">
                                {stock.name}
                              </div>
                              <div className="text-xs text-muted-foreground truncate">
                                {stock.sector}
                                {stock.exDividendDate
                                  ? <span translate="no">{`\u00a0· ${exLabel(stock.exDividendIsUpcoming, fr)} ${formatShortDate(stock.exDividendDate)}`}</span>
                                  : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right num font-semibold">
                          {formatCAD(stock.price, 2)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right num text-xs font-medium ${
                            (stock.changesPercentage ?? 0) >= 0
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {formatPct(stock.changesPercentage, true)}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs text-muted-foreground">
                          {stock.discountFromHighPct !== null
                            ? `${stock.discountFromHighPct.toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="num text-xs font-semibold">
                            {formatPct(stock.dividendYieldTTM)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {stock.dividendFrequency} · {stock.dividendPayMonths}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex flex-col items-end gap-0.5">
                            <span className="font-mono font-bold text-xs text-primary">
                              {stock.buffettScore}/100
                            </span>
                            <Badge variant="outline" className="text-[10px] py-0 px-1.5">
                              {stock.buffettVerdict}
                            </Badge>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => onInspectStock(stock.symbol)}
                              title="Open 20Y Report"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => onSimulateSingleStock(stock.symbol)}
                              title="Simulate 25Y CELI DRIP"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant={isStockInBasket ? "secondary" : "outline"}
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => onToggleBasket(stock.symbol)}
                            >
                              {isStockInBasket ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Plus className="w-3 h-3" />
                              )}
                              <span>{isStockInBasket ? "Added" : "Add"}</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {showTop10Defensive && (
          <div
            className="border-b bg-muted/20 px-5 py-4 space-y-3"
            data-testid="panel-top10-defensive"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  <span>Top 10 Canadian Defensive Stocks (TSX)</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Ranked by sector resilience (utilities, consumer staples, pipelines, and essential services), lowest 20-year historical drawdown, and consecutive dividend-growth streaks. For informational purposes only — always do your own research.
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setShowTop10Defensive(false)}
                data-testid="btn-close-top10-defensive"
              >
                Close
              </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <th className="text-left py-2 px-3 font-medium">Rank</th>
                    <th className="text-left py-2 px-3 font-medium">TSX Stock</th>
                    <th className="text-right py-2 px-3 font-medium">Price</th>
                    <th className="text-right py-2 px-3 font-medium">Today</th>
                    <th className="text-right py-2 px-3 font-medium">Dividend / Months</th>
                    <th className="text-right py-2 px-3 font-medium">Streak</th>
                    <th className="text-right py-2 px-3 font-medium">20Y Max Drawdown</th>
                    <th className="text-right py-2 px-3 font-medium">Defensive Score</th>
                    <th className="text-right py-2 px-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {top10Defensive.map(({ stock, defensiveScore }, idx) => {
                    const isStockInBasket = basketSymbols.includes(stock.symbol);
                    return (
                      <tr
                        key={stock.symbol}
                        className="hover:bg-muted/30 transition-colors"
                        data-testid={`row-defensive-${stock.shortTicker}`}
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-xs text-primary">
                          #{idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                              {stock.shortTicker}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium truncate max-w-[200px]">
                                {stock.name}
                              </div>
                              <div className="text-xs text-muted-foreground truncate">
                                {stock.sector}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right num font-semibold">
                          {formatCAD(stock.price, 2)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right num text-xs font-medium ${
                            (stock.changesPercentage ?? 0) >= 0
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {formatPct(stock.changesPercentage, true)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="num text-xs font-semibold">
                            {formatPct(stock.dividendYieldTTM)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {stock.dividendPayMonths}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs font-medium">
                          {stock.consecutiveIncreaseYears} ans
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs text-muted-foreground">
                          {stock.maxDrawdown20Y !== null
                            ? `${stock.maxDrawdown20Y.toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Badge variant="default" className="font-mono text-xs">
                            {defensiveScore}/100
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => onInspectStock(stock.symbol)}
                              title="20Y Report"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => onSimulateSingleStock(stock.symbol)}
                              title="Simulate 25Y TFSA DRIP"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant={isStockInBasket ? "secondary" : "outline"}
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => onToggleBasket(stock.symbol)}
                            >
                              {isStockInBasket ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Plus className="w-3 h-3" />
                              )}
                              <span>{isStockInBasket ? "Added" : "Add"}</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <CardContent className="p-5 sm:p-6 space-y-6">
          {/* Header Row: Identity + Live Price */}
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-sm px-2 py-0.5 rounded bg-primary/10 text-primary">
                  {topPick.symbol}
                </span>
                <Badge variant="secondary" className="text-xs">
                  {topPick.sector}
                </Badge>
                <Badge variant="outline" className="text-xs">
                  {topPick.dividendKingOrAristocrat}
                </Badge>
                <Badge
                  variant="outline"
                  className="text-xs bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-medium"
                  data-testid="badge-top-pick-dividend-schedule"
                >
                  {topPick.dividendFrequency}
                  {(() => {
                    const divAmt = formatDeclaredDividend(
                      topPick.declaredDividendAmount,
                      topPick.declaredDividendCurrency,
                      topPick.estDividendPerPayout,
                      topPick.dividendFrequency
                    );
                    return divAmt ? ` · ${divAmt}` : "";
                  })()}
                  {topPick.exDividendDate
                    ? <span translate="no">{`\u00a0· ${exLabel(topPick.exDividendIsUpcoming, fr)} ${formatShortDate(topPick.exDividendDate)}`}</span>
                    : ""}
                  {topPick.dividendPayDate
                    ? <span translate="no">{`\u00a0· ${fr ? "Versement" : "Pay"} ${formatShortDate(topPick.dividendPayDate)} (${formatPayMonths(topPick.dividendPayMonths)})`}</span>
                    : <span translate="no">{`\u00a0· ${fr ? "Versements" : "Pays"} ${formatPayMonths(topPick.dividendPayMonths)}`}</span>}
                </Badge>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                <a
                  href={getStockQuoteUrl(topPick.shortTicker)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open ${topPick.shortTicker} on TMX Money`}
                  className="inline-flex items-center gap-2 hover:text-primary hover:underline transition-colors cursor-pointer"
                >
                  <span>{topPick.name}</span>
                  <ExternalLink className="w-5 h-5 text-muted-foreground shrink-0" />
                </a>
              </h2>
              <p className="text-sm text-muted-foreground">
                Founded {topPick.foundedYear} · Dividends paid since {topPick.dividendPaidSince} ·{" "}
                {topPick.consecutiveIncreaseYears} consecutive annual raises
              </p>
            </div>

            <div className="flex flex-row md:flex-col items-baseline md:items-end justify-between gap-1 shrink-0">
              <div className="num text-3xl font-bold tracking-tight">
                {formatCAD(topPick.price, 2)}
              </div>
              <div
                className={`num text-sm font-medium ${
                  (topPick.changesPercentage ?? 0) >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatPct(topPick.changesPercentage, true)} today
              </div>
              {topPick.discountFromHighPct !== null && (
                <div className="text-xs text-muted-foreground num">
                  {topPick.discountFromHighPct.toFixed(1)}% from 52W high
                </div>
              )}
            </div>
          </div>

          {/* Quality vs Margin of Safety Score Bars + 52W Range */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-lg border bg-muted/25 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  Business Quality & Moat
                </span>
                <span className="num font-bold text-foreground">
                  {topPick.qualityScore ?? "—"} / 60
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all"
                  style={{ width: `${Math.min(100, ((topPick.qualityScore ?? 0) / 60) * 100)}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                20Y Return Proxy {formatPct(topPick.estTotalReturn20Y, true)} · 5Y Div Growth{" "}
                {formatPct(topPick.dpsCagr5Y, true)} · Payout{" "}
                {topPick.payoutRatio !== null ? `${topPick.payoutRatio.toFixed(0)}%` : "—"}
              </p>
            </div>

            <div className="rounded-lg border bg-muted/25 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-primary" />
                  Margin of Safety (Value Today)
                </span>
                <span className="num font-bold text-foreground">
                  {topPick.valueScore ?? "—"} / 40
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-emerald-600 dark:bg-emerald-400 rounded-full transition-all"
                  style={{ width: `${Math.min(100, ((topPick.valueScore ?? 0) / 40) * 100)}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                P/E {topPick.pe !== null ? `${topPick.pe.toFixed(1)}x` : "—"} · Yield{" "}
                {formatPct(topPick.dividendYieldTTM)} ·{" "}
                {topPick.discountFromHighPct !== null
                  ? `${topPick.discountFromHighPct.toFixed(1)}% off 52W high`
                  : "Near 52W range"}
              </p>
            </div>

            <div className="rounded-lg border bg-muted/25 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">52-Week Price Range</span>
                <span className="num text-muted-foreground">
                  {formatCAD(topPick.yearLow, 2)} – {formatCAD(topPick.yearHigh, 2)}
                </span>
              </div>
              <div className="relative h-2 rounded-full bg-muted mt-2">
                <div
                  className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-primary border-2 border-background shadow"
                  style={{ left: `calc(${rangePct}% - 6px)` }}
                />
              </div>
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-xs text-muted-foreground">20Y Trend</span>
                <Sparkline data={topPick.sparkline} width={96} height={22} />
              </div>
            </div>
          </div>

          {/* Why Buy Right Now + Moat + 25Y CELI Projection */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-3">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Why {topPick.shortTicker} Is #1 Right Now (Quality &amp; Value Checklist)
              </h3>
              <ul className="space-y-2">
                {topPick.whyBuyNow.map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
              <div className="rounded-lg border bg-card p-3.5 text-sm text-muted-foreground leading-relaxed">
                <span className="font-semibold text-foreground">Business Moat: </span>
                {topPick.moatSummary}
              </div>
            </div>

            <div className="lg:col-span-5 rounded-xl border bg-primary/5 border-primary/20 p-4 sm:p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>25-Year CELI / TFSA DRIP Projection</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Investing {formatCAD(monthlyContribution)}/mo (starting with{" "}
                  {formatCAD(startingAmount)}) into {topPick.shortTicker} with tax-free DRIP
                </p>
              </div>

              {preview25Y && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs text-muted-foreground">Year-25 Value</div>
                    <div className="num text-xl font-bold text-primary">
                      {formatCAD(preview25Y.finalValue)}
                    </div>
                    <div className="text-xs text-muted-foreground num">
                      {preview25Y.wealthMultiplier.toFixed(2)}x invested
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Year-25 Dividends</div>
                    <div className="num text-xl font-bold text-foreground">
                      {formatCAD(preview25Y.finalAnnualDividend)}/yr
                    </div>
                    <div className="text-xs text-muted-foreground num">
                      {formatCAD(preview25Y.finalMonthlyDividend)}/mo tax-free
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  className="flex-1 gap-1.5 font-semibold bg-emerald-700 hover:bg-emerald-800 text-white border-0 shadow-sm"
                  onClick={() => onSimulateSingleStock(topPick.symbol)}
                  data-testid="btn-simulate-top-pick"
                >
                  <Play className="w-3.5 h-3.5" />
                  Simulate 25Y CELI DRIP
                </Button>
                <Button
                  size="sm"
                  className="gap-1.5 font-semibold bg-indigo-600 hover:bg-indigo-700 text-white border-0 shadow-sm"
                  onClick={() => onInspectStock(topPick.symbol)}
                  data-testid="btn-inspect-top-pick"
                >
                  <Eye className="w-3.5 h-3.5" />
                  20Y Report
                </Button>
                <Button
                  size="sm"
                  className={`gap-1.5 font-semibold text-white border-0 shadow-sm ${
                    inBasket
                      ? "bg-slate-700 hover:bg-slate-800"
                      : "bg-purple-600 hover:bg-purple-700"
                  }`}
                  onClick={() => onToggleBasket(topPick.symbol)}
                >
                  {inBasket ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  {inBasket ? "In Basket" : "Add"}
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Runner-Up Contenders (#2 and #3 Today) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Next Best PapaBinZ Contenders Today (#2 &amp; #3)
          </h3>
          <span className="text-xs text-muted-foreground">
            Ranked live from {stocks.length} Canadian dividend-growth leaders
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {runnersUp.map((stock, idx) => (
            <Card key={stock.symbol} className="hover:border-primary/40 transition-colors">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <Badge variant="outline" className="font-mono text-xs">
                        #{idx + 2}
                      </Badge>
                      <span className="font-mono font-bold text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                        {stock.shortTicker}
                      </span>
                      <Badge variant="secondary" className="text-xs">
                        {stock.buffettVerdict}
                      </Badge>
                    </div>
                    <CardTitle className="text-base">
                      <a
                        href={getStockQuoteUrl(stock.shortTicker)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ${stock.shortTicker} on TMX Money`}
                        className="inline-flex items-center gap-1.5 hover:text-primary hover:underline transition-colors cursor-pointer"
                      >
                        <span>{stock.name}</span>
                        <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      </a>
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {stock.sector} · Est. {stock.foundedYear} · {stock.consecutiveIncreaseYears}y raises
                    </CardDescription>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-1">
                      {stock.dividendFrequency}
                      {(() => {
                        const divAmt = formatDeclaredDividend(
                          stock.declaredDividendAmount,
                          stock.declaredDividendCurrency,
                          stock.estDividendPerPayout,
                          stock.dividendFrequency
                        );
                        return divAmt ? ` · ${divAmt}` : "";
                      })()}
                      {stock.exDividendDate
                        ? <span translate="no">{`\u00a0· ${exLabel(stock.exDividendIsUpcoming, fr)} ${formatShortDate(stock.exDividendDate)}`}</span>
                        : ""}
                      {stock.dividendPayDate
                        ? <span translate="no">{`\u00a0· ${fr ? "Versement" : "Pay"} ${formatShortDate(stock.dividendPayDate)} (${formatPayMonths(stock.dividendPayMonths)})`}</span>
                        : <span translate="no">{`\u00a0· ${fr ? "Versements" : "Pays"} ${formatPayMonths(stock.dividendPayMonths)}`}</span>}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="num font-bold text-lg">{formatCAD(stock.price, 2)}</div>
                    <div className="text-xs font-mono font-semibold text-primary">
                      Score {stock.buffettScore}/100
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-4 gap-2 text-xs rounded-md bg-muted/30 p-2.5">
                  <div>
                    <div className="text-muted-foreground">Quality</div>
                    <div className="num font-semibold">{stock.qualityScore}/60</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Value</div>
                    <div className="num font-semibold">{stock.valueScore}/40</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Yield</div>
                    <div className="num font-semibold text-primary">
                      {formatPct(stock.dividendYieldTTM)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">P/E</div>
                    <div className="num font-semibold">
                      {stock.pe !== null ? `${stock.pe.toFixed(1)}x` : "—"}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                  {stock.whyBuyNow[0] ?? stock.moatSummary}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 text-xs h-8 gap-1"
                    onClick={() => onSimulateSingleStock(stock.symbol)}
                  >
                    <Play className="w-3 h-3" />
                    Simulate 25Y
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs h-8 gap-1"
                    onClick={() => onInspectStock(stock.symbol)}
                  >
                    <Eye className="w-3 h-3" />
                    Full Report
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      {/* Best 6 TSX Stocks for 7th-of-Month Purchase (5-Year Prior Monthly Behavior) */}
      {day7Ranked.length > 0 && (
        <Card id="day7-best6-card" data-testid="card-day7-best6">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold flex flex-wrap items-center gap-2">
                  <Calendar className="w-4 h-4 text-primary" />
                  <span>Best 6 TSX Stocks for 7th-of-Month Purchase</span>
                  <Badge variant="secondary" className="text-[11px] font-mono">
                    60 Months Analyzed (2021–2026)
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs mt-1">
                  Ranked from 5 years of real TMX Money daily closes: evaluates each stock&apos;s entry price on the first trading day on or after the 7th of every month against its monthly average, rest-of-month rebound, and 30-day forward return. Historical pattern for informational research only — not a guarantee of future returns.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  variant={day7AlertEnabled ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs gap-1.5"
                  onClick={handleToggleDay7Alert}
                  data-testid="btn-toggle-day7-alert"
                >
                  {day7AlertEnabled ? (
                    <BellRing className="w-3.5 h-3.5" />
                  ) : (
                    <Bell className="w-3.5 h-3.5" />
                  )}
                  <span>{day7AlertEnabled ? "Entry Alert On" : "Enable Entry Alert"}</span>
                </Button>
                <div className="inline-flex rounded-md border bg-muted/30 p-0.5">
                  <Button
                    size="sm"
                    variant={!showAllDay7 ? "default" : "ghost"}
                    className="h-6 text-[11px] px-2.5"
                    onClick={() => setShowAllDay7(false)}
                    data-testid="btn-day7-top6"
                  >
                    Best 6
                  </Button>
                  <Button
                    size="sm"
                    variant={showAllDay7 ? "default" : "ghost"}
                    className="h-6 text-[11px] px-2.5"
                    onClick={() => setShowAllDay7(true)}
                    data-testid="btn-day7-all"
                  >
                    All {day7Ranked.length}
                  </Button>
                </div>
              </div>
            </div>
            {alertNotice && (
              <div className="mt-2 text-xs text-primary font-medium">{alertNotice}</div>
            )}
          </CardHeader>
          <CardContent className="pt-0">
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <th className="text-left py-2.5 px-3 font-medium">Rank</th>
                    <th className="text-left py-2.5 px-3 font-medium">TSX Stock</th>
                    <th className="text-right py-2.5 px-3 font-medium">Live Price</th>
                    <th className="text-right py-2.5 px-3 font-medium">Best-Price Limit</th>
                    <th className="text-right py-2.5 px-3 font-medium">7th vs. Month Avg</th>
                    <th className="text-right py-2.5 px-3 font-medium">7th → Month-End</th>
                    <th className="text-right py-2.5 px-3 font-medium">30-Day Fwd Return</th>
                    <th className="text-right py-2.5 px-3 font-medium">30D Win Rate</th>
                    <th className="text-right py-2.5 px-3 font-medium">7th-Day Score</th>
                    <th className="text-right py-2.5 px-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(showAllDay7 ? day7Ranked : day7Ranked.slice(0, 6)).map((stock, idx) => {
                    const b = stock.day7Behavior!;
                    const inList = basketSymbols.includes(stock.symbol);
                    const { targetPrice, dipPct } = computeLimitTarget(
                      stock.price,
                      b.avgDipVsMonthAvgPct
                    );
                    const inDipZone =
                      (stock.changesPercentage ?? 0) <= -0.5 ||
                      (stock.discountFromHighPct !== null && stock.discountFromHighPct <= -10);
                    return (
                      <tr
                        key={stock.symbol}
                        className="hover:bg-muted/30 transition-colors"
                        data-testid={`row-day7-${stock.shortTicker}`}
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-xs text-primary">
                          #{idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <a
                            href={getStockQuoteUrl(stock.shortTicker)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Open ${stock.shortTicker} on TMX Money`}
                            className="group flex items-center gap-2 hover:underline cursor-pointer"
                          >
                            <span className="font-mono font-semibold text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                              {stock.shortTicker}
                            </span>
                            <div className="min-w-0">
                              <div className="font-medium truncate max-w-[190px] flex items-center gap-1 group-hover:text-primary transition-colors">
                                <span className="truncate">{stock.name}</span>
                                <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                              </div>
                              <div className="text-xs text-muted-foreground truncate">
                                {stock.sector} · Yield {formatPct(stock.dividendYieldTTM)}
                              </div>
                            </div>
                          </a>
                        </td>
                        <td className="py-2.5 px-3 text-right num font-semibold">
                          {formatCAD(stock.price, 2)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="num text-xs font-bold text-primary">
                            {formatCAD(targetPrice, 2)}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {inDipZone ? "In Dip Zone" : `Limit ${dipPct.toFixed(2)}%`}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div
                            className={`num text-xs font-semibold ${
                              b.avgDipVsMonthAvgPct <= 0
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            {b.avgDipVsMonthAvgPct > 0 ? "+" : ""}
                            {b.avgDipVsMonthAvgPct.toFixed(2)}%
                          </div>
                          <div className="text-[11px] text-muted-foreground num">
                            {b.dipMonthsPct.toFixed(0)}% dip mos
                          </div>
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right num text-xs font-semibold ${
                            b.avgRestOfMonthPct >= 0
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {b.avgRestOfMonthPct >= 0 ? "+" : ""}
                          {b.avgRestOfMonthPct.toFixed(2)}%
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right num text-xs font-semibold ${
                            b.avgFwd30dPct >= 0
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {b.avgFwd30dPct >= 0 ? "+" : ""}
                          {b.avgFwd30dPct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs font-medium">
                          {b.winRate30dPct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Badge
                            variant={idx < 6 ? "default" : "outline"}
                            className="font-mono text-xs"
                          >
                            {b.day7Score}/100
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => onInspectStock(stock.symbol)}
                              title="Open 20Y Report"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => onSimulateSingleStock(stock.symbol)}
                              title="Simulate 25Y CELI DRIP"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant={inList ? "secondary" : "outline"}
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => onToggleBasket(stock.symbol)}
                            >
                              {inList ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Plus className="w-3 h-3" />
                              )}
                              <span>{inList ? "Added" : "Add"}</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 12-Month PapaBinZ Stock Dividend Payout Calendar */}
      <Card id="stock-payout-calendar" data-testid="card-top-pick-payout-calendar">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Calendar className="w-4 h-4 text-primary" />
                12-Month PapaBinZ Stock Dividend Payout Calendar
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Pair one stock from each quarterly cycle (Jan/Apr/Jul/Oct, Feb/May/Aug/Nov, and Mar/Jun/Sep/Dec) to collect tax-free CELI dividends every month of the year.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="hidden md:flex items-center gap-2.5 text-[11px] text-muted-foreground mr-1">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                  Jan/Apr/Jul/Oct
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-sky-500 inline-block" />
                  Feb/May/Aug/Nov
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                  Mar/Jun/Sep/Dec
                </span>
              </div>
              <div className="inline-flex rounded-md border bg-muted/30 p-0.5">
                <Button
                  size="sm"
                  variant={calendarSort === "rank" ? "default" : "ghost"}
                  className="h-6 text-[11px] px-2.5"
                  onClick={() => setCalendarSort("rank")}
                  data-testid="button-stock-cal-sort-rank"
                >
                  Rank
                </Button>
                <Button
                  size="sm"
                  variant={calendarSort === "exDiv" ? "default" : "ghost"}
                  className="h-6 text-[11px] px-2.5 gap-1"
                  onClick={() => {
                    if (calendarSort === "exDiv") {
                      setExDivAsc(!exDivAsc);
                    } else {
                      setCalendarSort("exDiv");
                      setExDivAsc(true);
                    }
                  }}
                  data-testid="button-stock-cal-sort-exdiv"
                >
                  <ArrowUpDown className="w-3 h-3" />
                  {calendarSort === "exDiv" && !exDivAsc ? "Latest Ex-Div" : "Next Ex-Div"}
                </Button>
              </div>
              <div className="inline-flex rounded-md border bg-muted/30 p-0.5">
                <Button
                  size="sm"
                  variant={!showAllCalendar ? "default" : "ghost"}
                  className="h-6 text-[11px] px-2.5"
                  onClick={() => setShowAllCalendar(false)}
                  data-testid="button-stock-cal-top10"
                >
                  Top 10
                </Button>
                <Button
                  size="sm"
                  variant={showAllCalendar ? "default" : "ghost"}
                  className="h-6 text-[11px] px-2.5"
                  onClick={() => setShowAllCalendar(true)}
                  data-testid="button-stock-cal-all"
                >
                  All {ranked.length}
                </Button>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            {(() => {
              const currentMonthIdx = new Date().getMonth() + 1; // 1..12
              const rankMap = new Map(ranked.map((s, i) => [s.symbol, i + 1]));
              const baseRows = showAllCalendar ? ranked : ranked.slice(0, 10);
              const visibleRows =
                calendarSort === "rank"
                  ? baseRows
                  : [...baseRows].sort((a, b) => {
                      if (exDivAsc) {
                        // Upcoming ex-div dates first (soonest to farthest), then past dates (most recent first)
                        const aUp = a.exDividendIsUpcoming ? 0 : 1;
                        const bUp = b.exDividendIsUpcoming ? 0 : 1;
                        if (aUp !== bUp) return aUp - bUp;
                        const ad = a.exDividendDate ?? "9999-99-99";
                        const bd = b.exDividendDate ?? "9999-99-99";
                        return aUp === 0 ? ad.localeCompare(bd) : bd.localeCompare(ad);
                      } else {
                        const ad = a.exDividendDate ?? "0000-00-00";
                        const bd = b.exDividendDate ?? "0000-00-00";
                        return bd.localeCompare(ad);
                      }
                    });
              const monthCounts = STOCK_CALENDAR_MONTHS.map((_, idx) => {
                const m = idx + 1;
                return visibleRows.filter((s) => parsePayMonths(s.dividendPayMonths).has(m)).length;
              });

              return (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-y bg-muted/40 text-muted-foreground">
                      <th className="text-left font-medium py-2.5 px-4 min-w-[185px]">
                        <button
                          type="button"
                          onClick={() => setCalendarSort("rank")}
                          className="inline-flex items-center gap-1 hover:text-foreground"
                        >
                          PapaBinZ Ranked Stock
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="text-left font-medium py-2.5 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (calendarSort === "exDiv") {
                              setExDivAsc(!exDivAsc);
                            } else {
                              setCalendarSort("exDiv");
                              setExDivAsc(true);
                            }
                          }}
                          className="inline-flex items-center gap-1 hover:text-foreground"
                          data-testid="header-stock-cal-sort-exdiv"
                        >
                          Payout / Ex-Div
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="text-right font-medium py-2.5 px-2 whitespace-nowrap">
                        Latest Qtr
                      </th>
                      {STOCK_CALENDAR_MONTHS.map((mName, idx) => {
                        const isCurrent = idx + 1 === currentMonthIdx;
                        return (
                          <th
                            key={`stock-cal-h-${mName}`}
                            className={`text-center font-medium py-2.5 px-1.5 min-w-[36px] ${
                              isCurrent ? "bg-primary/10 text-primary font-semibold" : ""
                            }`}
                          >
                            {mName}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleRows.map((stock) => {
                      const trueRank = rankMap.get(stock.symbol) ?? 0;
                      const paySet = parsePayMonths(stock.dividendPayMonths);
                      const dotColor = getCycleDotColor(stock.dividendPayMonths);
                      const divAmt = formatDeclaredDividend(
                        stock.declaredDividendAmount,
                        stock.declaredDividendCurrency,
                        stock.estDividendPerPayout,
                        stock.dividendFrequency
                      );
                      const isTopOne = trueRank === 1;
                      return (
                        <tr
                          key={`stock-cal-${stock.symbol}`}
                          className={`hover:bg-muted/30 transition-colors cursor-pointer ${
                            isTopOne ? "bg-primary/5" : ""
                          }`}
                          onClick={() => onInspectStock(stock.symbol)}
                          data-testid={`stock-cal-row-${stock.shortTicker}`}
                        >
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <a
                              href={getStockQuoteUrl(stock.shortTicker)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title={`Open ${stock.shortTicker} on TMX Money`}
                              className="group block hover:underline cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5">
                                <Badge
                                  variant={isTopOne ? "default" : "outline"}
                                  className="num text-[10px] px-1.5 py-0 h-4"
                                >
                                  #{trueRank}
                                </Badge>
                                <span className="font-semibold text-foreground group-hover:text-primary transition-colors">
                                  {stock.symbol}
                                </span>
                                <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 num font-medium">
                                  {formatPct(stock.dividendYieldTTM)}
                                </span>
                              </div>
                              <div className="text-[10px] text-muted-foreground truncate max-w-[180px]">
                                {stock.name} · Score {stock.buffettScore}
                              </div>
                            </a>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <div className="text-[11px] font-medium text-foreground/90">
                              {stock.dividendPayMonths}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {stock.exDividendDate
                                ? <span translate="no">{`${exLabel(stock.exDividendIsUpcoming, fr, true)}${fr ? " : " : ": "}${formatShortDate(stock.exDividendDate)}`}</span>
                                : stock.dividendFrequency}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right whitespace-nowrap num font-medium">
                            {divAmt || "—"}
                          </td>
                          {STOCK_CALENDAR_MONTHS.map((mName, mIdx) => {
                            const m = mIdx + 1;
                            const pays = paySet.has(m);
                            const isCurrent = m === currentMonthIdx;
                            return (
                              <td
                                key={`${stock.shortTicker}-${mName}`}
                                className={`text-center py-2.5 px-1.5 ${
                                  isCurrent ? "bg-primary/5" : ""
                                }`}
                                title={
                                  pays
                                    ? `${stock.symbol} pays dividend in ${mName}`
                                    : `${stock.symbol} does not pay in ${mName}`
                                }
                              >
                                {pays ? (
                                  <span
                                    className={`inline-block w-2.5 h-2.5 rounded-full ${dotColor}`}
                                  />
                                ) : (
                                  <span className="text-muted-foreground/30">·</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t bg-muted/30 font-semibold">
                      <td className="py-2.5 px-4" colSpan={3}>
                        Stocks Paying Each Month ({showAllCalendar ? `All ${ranked.length}` : "Top 10"})
                      </td>
                      {monthCounts.map((cnt, idx) => {
                        const isCurrent = idx + 1 === currentMonthIdx;
                        return (
                          <td
                            key={`stock-cnt-${STOCK_CALENDAR_MONTHS[idx]}`}
                            className={`text-center py-2.5 px-1.5 num ${
                              isCurrent ? "bg-primary/10 text-primary" : "text-foreground"
                            }`}
                          >
                            {cnt}
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              );
            })()}
          </div>
        </CardContent>
      </Card>

      {/* Transparent Quality & Value 60/40 Methodology Note */}
      <Card className="bg-muted/20">
        <CardContent className="p-4 flex items-start gap-3 text-xs text-muted-foreground leading-relaxed">
          <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-foreground">
              How the PapaBinZ 60/40 Quality &amp; Value Score Selects Today's #1 Pick:{" "}
            </span>
            Every company is scored live out of 100 points: <strong>60 points for Business Quality</strong>{" "}
            (20-year total return compounding, 5-year dividend and EPS growth, payout ratio safety, and 50+ year moat longevity) plus{" "}
            <strong>40 points for Margin of Safety</strong> (current pullback from 52-week high, P/E valuation discipline, and starting tax-free dividend yield). As TSX prices move each day, week, or month, the #1 pick automatically shifts to the strongest legacy Canadian business currently offering the best margin of safety.
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
