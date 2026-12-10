import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { StockScreenerRow, CanadianEtfRow, CanadianEtfsResponse } from "@shared/schema";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatCAD,
  formatPct,
  formatShortDate,
} from "@/lib/compounding";
import { getStockQuoteUrl, getEtfQuoteUrl } from "@/lib/quoteLinks";
import { CanadaSearchPanel } from "@/components/CanadaSearchPanel";
import { MetalEtfsPanel } from "@/components/MetalEtfsPanel";
import { PersonalPortfolioPanel } from "@/components/PersonalPortfolioPanel";
import {
  RiskBadge,
  RiskScaleLegend,
  computeStockRisk,
  computeEtfRisk,
} from "@/components/RiskBadge";
import {
  ListOrdered,
  ShieldCheck,
  Landmark,
  Crown,
  Award,
  Coins,
  Eye,
  Play,
  Plus,
  Check,
  X,
  ArrowRight,
  ExternalLink,
} from "lucide-react";

export type QuickPanelType =
  | "none"
  | "us-legends-cdr"
  | "top5"
  | "defensive"
  | "top10-etfs"
  | "best-all-around-etf"
  | "low-cost-long-run"
  | "personal-portfolio"
  | "oldest-profitable"
  | "oldest-etf"
  | "canada-search"
  | "metal-etfs"
  | "dividend-calculator"
  | "quick-projection";

interface QuickPanelsDrawerProps {
  activePanel: QuickPanelType;
  onClose: () => void;
  stocks: StockScreenerRow[];
  basketSymbols: string[];
  onInspectStock: (symbol: string) => void;
  onSimulateSingleStock: (symbol: string) => void;
  onToggleBasket: (symbol: string) => void;
  onAddCustomStock?: (stock: StockScreenerRow) => void;
  onOpenEtfsTab: () => void;
}

function computeDefensiveScore(stock: StockScreenerRow): number {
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

  const ddAbs = stock.maxDrawdown20Y !== null ? Math.abs(stock.maxDrawdown20Y) : 40;
  const drawdownPts = Math.max(0, Math.min(30, 30 - Math.max(0, ddAbs - 15) * 0.7));
  const streakPts = Math.min(25, (stock.consecutiveIncreaseYears / 50) * 25);
  const qualityPts = Math.min(15, ((stock.buffettScore ?? 50) / 100) * 15);

  return Math.round(Math.min(100, Math.max(0, sectorPts + drawdownPts + streakPts + qualityPts)));
}

function computeLowCostLongRunScore(stock: StockScreenerRow): number {
  // 1. Accessible low share price (0-35 pts): rewards affordable CAD share prices
  const price = stock.price ?? 120;
  let pricePts = 8;
  if (price <= 35) pricePts = 35;
  else if (price <= 50) pricePts = 31;
  else if (price <= 65) pricePts = 26;
  else if (price <= 80) pricePts = 20;
  else if (price <= 100) pricePts = 14;
  else if (price <= 130) pricePts = 10;

  // 2. Long-run history & compounding (0-35 pts): 20Y return + dividend streak + company heritage
  const ret20 = stock.estTotalReturn20Y ?? stock.priceCagr20Y ?? 8;
  const retPts = Math.max(0, Math.min(15, (ret20 / 15) * 15));
  const streakPts = Math.min(12, (stock.consecutiveIncreaseYears / 30) * 12);
  const ageYears = Math.max(0, new Date().getFullYear() - stock.foundedYear);
  const heritagePts = Math.min(8, (ageYears / 100) * 8);

  // 3. Valuation & income value (0-30 pts): fair/low P/E + yield + PapaBinZ Quality/Value score
  const pe = stock.pe ?? 20;
  const pePts = pe <= 14 ? 12 : pe <= 18 ? 9 : pe <= 22 ? 6 : 3;
  const yieldPts = Math.min(8, ((stock.dividendYieldTTM ?? 0) / 5) * 8);
  const qualityPts = Math.min(10, ((stock.buffettScore ?? 60) / 100) * 10);

  return Math.round(
    Math.min(100, Math.max(0, pricePts + retPts + streakPts + heritagePts + pePts + yieldPts + qualityPts))
  );
}

function computeAllAroundEtfScore(etf: CanadianEtfRow): {
  score: number;
  netYieldPct: number;
  yieldToMerRatio: number | null;
} {
  const mer = etf.merPct ?? 0.5;
  const yld = etf.effectiveYieldPct ?? 0;
  const netYieldPct = Math.max(0, yld - mer);

  // 1. MER efficiency (0-30 pts): lower MER is better
  const merPts = Math.max(0, Math.min(30, 30 - mer * 40));

  // 2. Yield vs MER efficiency (0-30 pts): rewards strong sustainable yield net of MER
  const netYieldPts = Math.max(0, Math.min(30, netYieldPct * 6.5));

  // 3. Reliability: track record age + AUM scale + low risk (0-25 pts)
  const agePts = Math.min(10, ((etf.ageYears ?? 5) / 20) * 10);
  const aumB = (etf.aumCad ?? 0) / 1e9;
  const aumPts = aumB >= 5 ? 9 : aumB >= 2 ? 7 : aumB >= 1 ? 5 : aumB >= 0.3 ? 3 : 1;
  const risk = computeEtfRisk(etf);
  const riskBonus = risk.level === 1 ? 6 : risk.level === 2 ? 5 : risk.level === 3 ? 2 : 0;
  const reliabilityPts = agePts + aumPts + riskBonus;

  // 4. Price accessibility & long-term total return (0-15 pts)
  const ret = etf.return10Y ?? etf.return5Y ?? 7;
  const retPts = Math.max(0, Math.min(11, (ret / 12) * 11));
  const pricePts = etf.price !== null && etf.price <= 65 ? 4 : 2.5;

  const score = Math.round(
    Math.min(100, Math.max(0, merPts + netYieldPts + reliabilityPts + retPts + pricePts))
  );
  const yieldToMerRatio = mer > 0 ? Number((yld / mer).toFixed(1)) : null;

  return { score, netYieldPct, yieldToMerRatio };
}

export function QuickPanelsDrawer({
  activePanel,
  onClose,
  stocks,
  basketSymbols,
  onInspectStock,
  onSimulateSingleStock,
  onToggleBasket,
  onAddCustomStock,
  onOpenEtfsTab,
}: QuickPanelsDrawerProps) {
  const { data: etfsData, isLoading: etfsLoading } = useQuery<CanadianEtfsResponse>({
    queryKey: ["/api/canadian-etfs"],
    enabled:
      activePanel === "top10-etfs" ||
      activePanel === "oldest-etf" ||
      activePanel === "best-all-around-etf",
    staleTime: 60_000,
  });

  const top5Picks = useMemo(() => {
    return [...stocks]
      .filter((s) => s.buffettScore !== null)
      .sort((a, b) => (b.buffettScore ?? 0) - (a.buffettScore ?? 0))
      .slice(0, 5);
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

  const top10DividendEtfs = useMemo(() => {
    const list = etfsData?.etfs ?? [];
    return [...list]
      .sort((a, b) => (b.effectiveYieldPct ?? 0) - (a.effectiveYieldPct ?? 0))
      .slice(0, 10);
  }, [etfsData]);

  // All 19th-century Canadian TSX legends (founded before 1900), ranked by 20-year total return proxy
  const oldestProfitable = useMemo(() => {
    const century19 = stocks.filter((s) => s.foundedYear < 1900);
    const byReturn = [...century19].sort(
      (a, b) => (b.estTotalReturn20Y ?? b.priceCagr20Y ?? 0) - (a.estTotalReturn20Y ?? a.priceCagr20Y ?? 0)
    );
    const oldestEver = [...century19].sort((a, b) => a.foundedYear - b.foundedYear)[0] ?? null;
    return {
      champion: byReturn[0] ?? null,
      oldestEver,
      list: byReturn,
    };
  }, [stocks]);

  // Oldest Canadian-only ETFs & best dividend net of MER
  const oldestBestEtf = useMemo(() => {
    const list = etfsData?.etfs ?? [];
    const byInception = [...list].sort((a, b) =>
      (a.inceptionDate ?? "9999").localeCompare(b.inceptionDate ?? "9999")
    );
    const byNetDividend = [...list].sort((a, b) => {
      const aNet = (a.effectiveYieldPct ?? 0) - (a.merPct ?? 0);
      const bNet = (b.effectiveYieldPct ?? 0) - (b.merPct ?? 0);
      return bNet - aNet;
    });
    return {
      oldestEtf: byInception[0] ?? null,
      bestNetDivEtf: byNetDividend[0] ?? null,
      list: byNetDividend,
    };
  }, [etfsData]);

  // Best All-Around Canadian ETF: Price vs MER & Yield + Reliability
  const bestAllAroundEtfs = useMemo(() => {
    const list = etfsData?.etfs ?? [];
    return list
      .map((etf) => ({
        etf,
        ...computeAllAroundEtfScore(etf),
        risk: computeEtfRisk(etf),
      }))
      .sort((a, b) => b.score - a.score);
  }, [etfsData]);

  // Best Low-Cost TSX Stocks with Good Long-Run History
  const bestLowCostLongRun = useMemo(() => {
    return [...stocks]
      .filter((s) => s.price !== null)
      .map((stock) => ({
        stock,
        score: computeLowCostLongRunScore(stock),
        risk: computeStockRisk(stock),
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.stock.price ?? 999) - (b.stock.price ?? 999);
      })
      .slice(0, 10);
  }, [stocks]);

  if (activePanel === "none") return null;

  if (activePanel === "dividend-calculator" || activePanel === "quick-projection" || activePanel === "us-legends-cdr") return null;

  if (activePanel === "metal-etfs") {
    return <MetalEtfsPanel onClose={onClose} />;
  }

  if (activePanel === "canada-search") {
    return <CanadaSearchPanel onClose={onClose} />;
  }

  if (activePanel === "personal-portfolio") {
    return (
      <PersonalPortfolioPanel
        stocks={stocks}
        basketSet={new Set(basketSymbols)}
        onAddToBasket={onToggleBasket}
        onAddCustomStock={onAddCustomStock}
        onClose={onClose}
      />
    );
  }

  if (activePanel === "low-cost-long-run") {
    const champion = bestLowCostLongRun[0] ?? null;

    return (
      <Card
        className="border-indigo-500/40 bg-gradient-to-br from-indigo-500/[0.06] via-card to-emerald-500/[0.04] shadow-md"
        data-testid="panel-low-cost-long-run"
      >
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                <Coins className="w-4 h-4" />
                <span>Best Low Cost Stocks with Good History Long Run (TSX)</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Affordable Canadian TSX shares combining lower per-share entry cost, fair P/E valuation, multi-decade heritage, and proven 20-year compounding history.
              </p>
              <RiskScaleLegend className="mt-2" />
            </div>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0"
              onClick={onClose}
              aria-label="Close panel"
              data-testid="btn-close-low-cost-long-run"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          {champion && (
            <div
              className="rounded-xl border border-indigo-500/35 bg-card p-4 shadow-sm space-y-3"
              data-testid={`low-cost-champion-${champion.stock.shortTicker}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="bg-indigo-600 text-white border-0 text-[11px] font-bold">
                      #1 BEST LOW-COST LONG-RUN PICK
                    </Badge>
                    <RiskBadge risk={champion.risk} />
                    <Badge variant="outline" className="num text-[11px] font-semibold">
                      Low-Cost Long-Run Score {champion.score}/100
                    </Badge>
                  </div>
                  <a
                    href={getStockQuoteUrl(champion.stock.shortTicker)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-2 text-lg sm:text-xl font-bold hover:text-primary hover:underline pt-0.5"
                  >
                    <span className="num text-indigo-700 dark:text-indigo-400">
                      {champion.stock.shortTicker}
                    </span>
                    <span>{champion.stock.name}</span>
                    <ExternalLink className="w-4 h-4 text-muted-foreground group-hover:text-primary shrink-0" />
                  </a>
                  <div className="text-xs text-muted-foreground">
                    {champion.stock.sector} · Est. {champion.stock.foundedYear} ·{" "}
                    {champion.stock.consecutiveIncreaseYears} yrs dividend raises ·{" "}
                    {champion.stock.dividendFrequency} ({champion.stock.dividendPayMonths})
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-muted-foreground">Share Price (CAD)</div>
                  <div className="num text-2xl font-bold text-indigo-700 dark:text-indigo-400">
                    {formatCAD(champion.stock.price, 2)}
                  </div>
                  <div className="num text-xs text-muted-foreground">
                    P/E {champion.stock.pe !== null ? `${champion.stock.pe.toFixed(1)}x` : "—"} · Yield{" "}
                    {formatPct(champion.stock.dividendYieldTTM)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span>
                    20Y Return Proxy:{" "}
                    <strong className="num text-emerald-600 dark:text-emerald-400">
                      {formatPct(champion.stock.estTotalReturn20Y, true)}/yr
                    </strong>
                  </span>
                  <span>
                    5Y Div Growth:{" "}
                    <strong className="num">{formatPct(champion.stock.dpsCagr5Y, true)}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1"
                    onClick={() => onInspectStock(champion.stock.symbol)}
                  >
                    <Eye className="w-3.5 h-3.5" /> Inspect
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1"
                    onClick={() => onSimulateSingleStock(champion.stock.symbol)}
                  >
                    <Play className="w-3.5 h-3.5" /> 25Y Sim
                  </Button>
                  <Button
                    size="sm"
                    variant={basketSymbols.includes(champion.stock.symbol) ? "default" : "secondary"}
                    className="h-7 text-xs gap-1"
                    onClick={() => onToggleBasket(champion.stock.symbol)}
                  >
                    {basketSymbols.includes(champion.stock.symbol) ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> In Basket
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" /> Basket
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Top 10 Low-Cost Long-Run Table */}
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground border-b">
                <tr>
                  <th className="text-left py-2 px-3 font-medium">Rank</th>
                  <th className="text-left py-2 px-3 font-medium">TSX Stock &amp; Risk</th>
                  <th className="text-right py-2 px-3 font-medium">Price</th>
                  <th className="text-right py-2 px-3 font-medium">P/E</th>
                  <th className="text-right py-2 px-3 font-medium">Yield</th>
                  <th className="text-right py-2 px-3 font-medium">20Y Return</th>
                  <th className="text-right py-2 px-3 font-medium">History</th>
                  <th className="text-right py-2 px-3 font-medium">Score</th>
                  <th className="text-right py-2 px-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {bestLowCostLongRun.map(({ stock, score, risk }, idx) => {
                  const inBasket = basketSymbols.includes(stock.symbol);
                  return (
                    <tr
                      key={stock.symbol}
                      className="hover:bg-muted/30 transition-colors"
                      data-testid={`row-low-cost-${stock.shortTicker}`}
                    >
                      <td className="py-2.5 px-3 font-mono font-bold text-xs text-indigo-700 dark:text-indigo-400">
                        #{idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <a
                            href={getStockQuoteUrl(stock.shortTicker)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group inline-flex items-center gap-1.5 hover:underline"
                          >
                            <span className="font-mono font-bold text-xs px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                              {stock.shortTicker}
                            </span>
                            <span className="font-medium truncate max-w-[180px] group-hover:text-primary">
                              {stock.name}
                            </span>
                            <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" />
                          </a>
                          <RiskBadge risk={risk} compact />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right num font-bold text-indigo-700 dark:text-indigo-400">
                        {formatCAD(stock.price, 2)}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-xs">
                        {stock.pe !== null ? `${stock.pe.toFixed(1)}x` : "—"}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatPct(stock.dividendYieldTTM)}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-xs font-semibold">
                        {formatPct(stock.estTotalReturn20Y, true)}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-xs text-muted-foreground whitespace-nowrap">
                        Est. {stock.foundedYear} · {stock.consecutiveIncreaseYears}y
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <Badge className="num text-xs bg-indigo-600 text-white border-0">
                          {score}/100
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <Button
                          size="sm"
                          variant={inBasket ? "default" : "outline"}
                          className="h-7 px-2 text-xs"
                          onClick={() => onToggleBasket(stock.symbol)}
                        >
                          {inBasket ? "In Basket" : "+ Basket"}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (activePanel === "best-all-around-etf") {
    const winner = bestAllAroundEtfs[0] ?? null;
    const top5 = bestAllAroundEtfs.slice(0, 5);
    const fmtAumShort = (aum: number | null) => {
      if (aum === null || !Number.isFinite(aum)) return "—";
      if (aum >= 1e9) return `$${(aum / 1e9).toFixed(1)}B`;
      if (aum >= 1e6) return `$${(aum / 1e6).toFixed(0)}M`;
      return `$${aum.toLocaleString("en-CA")}`;
    };

    return (
      <Card
        className="border-cyan-500/40 bg-gradient-to-br from-cyan-500/[0.06] via-card to-emerald-500/[0.04] shadow-md"
        data-testid="panel-best-all-around-etf"
      >
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-400">
                <Award className="w-4 h-4" />
                <span>Best All-Around Canadian ETF · Price vs MER &amp; Yield</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Most reliable Canadian-only equity ETF balancing low MER, sustainable dividend yield, share price value, AUM scale, and long-term track record.
              </p>
              <RiskScaleLegend className="mt-2" />
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1"
                onClick={onOpenEtfsTab}
              >
                All Canadian ETFs
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 shrink-0"
                onClick={onClose}
                aria-label="Close panel"
                data-testid="btn-close-best-all-around-etf"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {etfsLoading ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              Loading live Canadian ETF rankings...
            </div>
          ) : winner ? (
            <>
              {/* #1 Best All-Around Spotlight Card */}
              <div
                className="rounded-xl border border-cyan-500/35 bg-card p-4 shadow-sm space-y-3"
                data-testid={`best-all-around-winner-${winner.etf.shortTicker}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="bg-cyan-600 text-white border-0 text-[11px] font-bold">
                        #1 MOST RELIABLE ALL-AROUND
                      </Badge>
                      <RiskBadge risk={winner.risk} />
                      <Badge variant="outline" className="num text-[11px] font-semibold">
                        All-Around Score {winner.score}/100
                      </Badge>
                    </div>
                    <a
                      href={getEtfQuoteUrl(winner.etf.shortTicker, winner.etf.sourceUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group inline-flex items-center gap-2 text-lg sm:text-xl font-bold hover:text-primary hover:underline pt-0.5"
                    >
                      <span className="num text-cyan-700 dark:text-cyan-400">
                        {winner.etf.shortTicker}
                      </span>
                      <span>{winner.etf.name}</span>
                      <ExternalLink className="w-4 h-4 text-muted-foreground group-hover:text-primary shrink-0" />
                    </a>
                    <div className="text-xs text-muted-foreground">
                      {winner.etf.provider} · {winner.etf.category} · Launched{" "}
                      {winner.etf.inceptionDate ? winner.etf.inceptionDate.slice(0, 4) : "—"}
                      {winner.etf.ageYears !== null ? ` (${winner.etf.ageYears} yrs)` : ""} · AUM{" "}
                      {fmtAumShort(winner.etf.aumCad)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-muted-foreground">Live TSX Price</div>
                    <div className="num text-2xl font-bold">
                      {formatCAD(winner.etf.price, 2)}
                    </div>
                    <div
                      className={`num text-xs font-semibold ${
                        (winner.etf.changesPercentage ?? 0) >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-destructive"
                      }`}
                    >
                      {formatPct(winner.etf.changesPercentage, true)} today
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Dividend Yield
                    </div>
                    <div className="num text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {winner.etf.effectiveYieldPct !== null
                        ? `${winner.etf.effectiveYieldPct.toFixed(2)}%`
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      MER Fee
                    </div>
                    <div className="num text-base font-bold text-cyan-700 dark:text-cyan-400 mt-0.5">
                      {winner.etf.merPct !== null ? `${winner.etf.merPct.toFixed(2)}%` : "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Net Yield (Yield − MER)
                    </div>
                    <div className="num text-base font-bold mt-0.5">
                      {winner.netYieldPct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Yield / MER Ratio
                    </div>
                    <div className="num text-base font-bold mt-0.5">
                      {winner.yieldToMerRatio !== null ? `${winner.yieldToMerRatio}x` : "—"}
                    </div>
                  </div>
                  <div className="rounded-lg border bg-muted/30 p-2.5 col-span-2 sm:col-span-1">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Payouts
                    </div>
                    <div className="text-sm font-bold mt-0.5">
                      {winner.etf.distributionFrequency ?? "—"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Top 5 All-Around Comparison Table */}
              <div className="overflow-x-auto rounded-lg border bg-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground border-b">
                    <tr>
                      <th className="text-left py-2 px-3 font-medium">Rank</th>
                      <th className="text-left py-2 px-3 font-medium">Canadian ETF &amp; Risk</th>
                      <th className="text-right py-2 px-3 font-medium">Price</th>
                      <th className="text-right py-2 px-3 font-medium">MER</th>
                      <th className="text-right py-2 px-3 font-medium">Yield</th>
                      <th className="text-right py-2 px-3 font-medium">Net Yield</th>
                      <th className="text-right py-2 px-3 font-medium">AUM</th>
                      <th className="text-right py-2 px-3 font-medium">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {top5.map((row, idx) => (
                      <tr
                        key={row.etf.symbol}
                        className="hover:bg-muted/30 transition-colors"
                        data-testid={`row-best-all-around-${row.etf.shortTicker}`}
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-xs text-cyan-700 dark:text-cyan-400">
                          #{idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <a
                              href={getEtfQuoteUrl(row.etf.shortTicker, row.etf.sourceUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group inline-flex items-center gap-1.5 hover:underline"
                            >
                              <span className="font-mono font-bold text-xs px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 group-hover:bg-cyan-600 group-hover:text-white transition-colors">
                                {row.etf.shortTicker}
                              </span>
                              <span className="font-medium truncate max-w-[200px] group-hover:text-primary">
                                {row.etf.name}
                              </span>
                              <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" />
                            </a>
                            <RiskBadge risk={row.risk} compact />
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right num font-semibold">
                          {formatCAD(row.etf.price, 2)}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs font-semibold text-cyan-700 dark:text-cyan-400">
                          {row.etf.merPct !== null ? `${row.etf.merPct.toFixed(2)}%` : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          {row.etf.effectiveYieldPct !== null
                            ? `${row.etf.effectiveYieldPct.toFixed(2)}%`
                            : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs font-semibold">
                          {row.netYieldPct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-3 text-right num text-xs text-muted-foreground">
                          {fmtAumShort(row.etf.aumCad)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Badge className="num text-xs bg-cyan-600 text-white border-0">
                            {row.score}/100
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  if (activePanel === "oldest-etf") {
    const { oldestEtf, bestNetDivEtf, list } = oldestBestEtf;
    const currentYear = new Date().getFullYear();
    const getInceptionYear = (dateStr?: string | null) =>
      dateStr ? Number(dateStr.slice(0, 4)) : null;

    return (
      <Card
        className="border-2 border-teal-500/60 bg-card shadow-md overflow-hidden"
        data-testid="panel-oldest-etf"
      >
        <div className="bg-gradient-to-r from-teal-500/15 via-blue-500/15 to-rose-500/15 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
              <Landmark className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Oldest Canadian ETF &amp; Best Dividend Yield / MER (100% Canada)</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Comparison of 100% Canadian equity ETFs ranked by net dividend yield after fees (Yield minus MER). For informational purposes only.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              className="h-7 px-2.5 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white border-0 gap-1"
              onClick={() => {
                onClose();
                onOpenEtfsTab();
              }}
            >
              <span>Canadian ETFs Tab</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
            <Button
              size="sm"
              className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
              onClick={onClose}
              data-testid="btn-close-oldest-etf"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </Button>
          </div>
        </div>

        <CardContent className="p-4 space-y-4">
          {etfsLoading ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Loading live Canadian ETFs...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {oldestEtf && (
                  <div
                    className="rounded-xl border-2 border-amber-500/40 bg-amber-50/50 dark:bg-amber-950/25 p-3.5 space-y-2"
                    data-testid="spotlight-oldest-etf"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge className="bg-amber-600 text-white border-0 text-[11px] font-semibold">
                        Oldest Canadian Equity ETF
                      </Badge>
                      <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                        Launched {getInceptionYear(oldestEtf.inceptionDate)} (
                        {getInceptionYear(oldestEtf.inceptionDate)
                          ? currentYear - (getInceptionYear(oldestEtf.inceptionDate) as number)
                          : "—"}{" "}
                        yrs)
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <a
                        href={getEtfQuoteUrl(oldestEtf.shortTicker, oldestEtf.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open official fund page for ${oldestEtf.shortTicker}`}
                        className="min-w-0 group inline-flex items-baseline gap-1.5 hover:underline cursor-pointer"
                      >
                        <span className="font-mono font-bold text-base text-primary">
                          {oldestEtf.shortTicker}
                        </span>
                        <span className="font-bold text-sm sm:text-base group-hover:text-primary transition-colors">
                          {oldestEtf.name}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary shrink-0 self-center" />
                      </a>
                      <span className="num font-bold text-base shrink-0">
                        {formatCAD(oldestEtf.price, 2)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>
                        MER:{" "}
                        <strong className="text-foreground num">
                          {oldestEtf.merPct !== null ? `${oldestEtf.merPct.toFixed(2)}%` : "—"}
                        </strong>
                      </span>
                      <span>
                        Yield:{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400 num">
                          {formatPct(oldestEtf.effectiveYieldPct)}
                        </strong>
                      </span>
                      <span>
                        10Y Return:{" "}
                        <strong className="text-foreground num">
                          {oldestEtf.return10Y !== null ? `${formatPct(oldestEtf.return10Y, true)}/yr` : "—"}
                        </strong>
                      </span>
                      <span>
                        Frequency:{" "}
                        <strong className="text-foreground">{oldestEtf.distributionFrequency}</strong>
                      </span>
                    </div>
                  </div>
                )}

                {bestNetDivEtf && (
                  <div
                    className="rounded-xl border-2 border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/25 p-3.5 space-y-2"
                    data-testid="spotlight-best-div-mer-etf"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge className="bg-emerald-600 text-white border-0 text-[11px] font-semibold">
                        #1 Best Net Dividend After MER
                      </Badge>
                      <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        Launched {getInceptionYear(bestNetDivEtf.inceptionDate)} (
                        {getInceptionYear(bestNetDivEtf.inceptionDate)
                          ? currentYear - (getInceptionYear(bestNetDivEtf.inceptionDate) as number)
                          : "—"}{" "}
                        yrs)
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <a
                        href={getEtfQuoteUrl(bestNetDivEtf.shortTicker, bestNetDivEtf.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open official fund page for ${bestNetDivEtf.shortTicker}`}
                        className="min-w-0 group inline-flex items-baseline gap-1.5 hover:underline cursor-pointer"
                      >
                        <span className="font-mono font-bold text-base text-primary">
                          {bestNetDivEtf.shortTicker}
                        </span>
                        <span className="font-bold text-sm sm:text-base group-hover:text-primary transition-colors">
                          {bestNetDivEtf.name}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary shrink-0 self-center" />
                      </a>
                      <span className="num font-bold text-base shrink-0">
                        {formatCAD(bestNetDivEtf.price, 2)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>
                        Yield:{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400 num">
                          {formatPct(bestNetDivEtf.effectiveYieldPct)}
                        </strong>
                      </span>
                      <span>
                        MER:{" "}
                        <strong className="text-foreground num">
                          {bestNetDivEtf.merPct !== null ? `${bestNetDivEtf.merPct.toFixed(2)}%` : "—"}
                        </strong>
                      </span>
                      <span>
                        Net (Yield − MER):{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400 num">
                          {(
                            (bestNetDivEtf.effectiveYieldPct ?? 0) -
                            (bestNetDivEtf.merPct ?? 0)
                          ).toFixed(2)}
                          %
                        </strong>
                      </span>
                      <span>
                        Frequency:{" "}
                        <strong className="text-foreground">
                          {bestNetDivEtf.distributionFrequency}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                      <th className="text-left py-2 px-3 font-medium">Rank</th>
                      <th className="text-left py-2 px-3 font-medium">Canadian ETF (TSX)</th>
                      <th className="text-right py-2 px-3 font-medium">Launched</th>
                      <th className="text-right py-2 px-3 font-medium">Price</th>
                      <th className="text-right py-2 px-3 font-medium">Yield</th>
                      <th className="text-right py-2 px-3 font-medium">MER</th>
                      <th className="text-right py-2 px-3 font-medium">Net Yield (−MER)</th>
                      <th className="text-right py-2 px-3 font-medium">10Y</th>
                      <th className="text-left py-2 px-3 font-medium">Frequency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {list.map((etf, idx) => {
                      const yr = getInceptionYear(etf.inceptionDate);
                      const netDiv = (etf.effectiveYieldPct ?? 0) - (etf.merPct ?? 0);
                      return (
                        <tr
                          key={etf.symbol}
                          className="hover:bg-muted/30 transition-colors"
                          data-testid={`row-oldest-etf-${etf.shortTicker}`}
                        >
                          <td className="py-2 px-3 font-mono font-bold text-xs text-primary">
                            #{idx + 1}
                          </td>
                          <td className="py-2 px-3">
                            <a
                              href={getEtfQuoteUrl(etf.shortTicker, etf.sourceUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open official fund page for ${etf.shortTicker}`}
                              className="group flex items-center gap-2 hover:underline cursor-pointer"
                            >
                              <span className="font-mono font-semibold text-xs px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-700 dark:text-teal-300 group-hover:bg-teal-600 group-hover:text-white transition-colors">
                                {etf.shortTicker}
                              </span>
                              <div className="min-w-0">
                                <div className="font-medium truncate max-w-[230px] flex items-center gap-1 group-hover:text-primary transition-colors">
                                  <span className="truncate">{etf.name}</span>
                                  <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                                </div>
                                <div className="text-xs text-muted-foreground">{etf.category}</div>
                              </div>
                            </a>
                          </td>
                          <td className="py-2 px-3 text-right num text-xs font-semibold">
                            {yr ?? "—"}{" "}
                            {yr ? (
                              <span className="text-muted-foreground font-normal">
                                ({currentYear - yr}y)
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 px-3 text-right num font-semibold">
                            {formatCAD(etf.price, 2)}
                          </td>
                          <td className="py-2 px-3 text-right num font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatPct(etf.effectiveYieldPct)}
                          </td>
                          <td className="py-2 px-3 text-right num text-xs font-semibold">
                            {etf.merPct !== null ? `${etf.merPct.toFixed(2)}%` : "—"}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <Badge className="font-mono text-xs bg-emerald-600 text-white border-0">
                              {netDiv.toFixed(2)}%
                            </Badge>
                          </td>
                          <td className="py-2 px-3 text-right num text-xs text-muted-foreground">
                            {etf.return10Y !== null ? `${formatPct(etf.return10Y, true)}` : "—"}
                          </td>
                          <td className="py-2 px-3 text-xs">
                            <Badge variant="outline" className="text-[11px]">
                              {etf.distributionFrequency}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  if (activePanel === "oldest-profitable") {
    const { champion, oldestEver, list } = oldestProfitable;
    const currentYear = new Date().getFullYear();
    return (
      <Card
        className="border-2 border-amber-500/60 bg-card shadow-md overflow-hidden"
        data-testid="panel-oldest-profitable"
      >
        <div className="bg-gradient-to-r from-emerald-500/15 via-blue-500/15 to-amber-500/15 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
              <Crown className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Oldest &amp; Most Profitable Canadian Stock (TSX)</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live comparison of 19th-century Canadian companies (founded before 1900), ranked by annualized 20-year total return. For informational purposes only.
            </p>
          </div>
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
            onClick={onClose}
            data-testid="btn-close-oldest-profitable"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </Button>
        </div>

        <CardContent className="p-4 space-y-4">
          {/* Two-card spotlight: Most Profitable 19th-Century + Oldest Ever */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {champion && (
              <div
                className="rounded-xl border-2 border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/25 p-3.5 space-y-2"
                data-testid="spotlight-oldest-champion"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge className="bg-emerald-600 text-white border-0 text-[11px] font-semibold">
                    #1 Most Profitable (Founded Before 1900)
                  </Badge>
                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    Founded {champion.foundedYear} ({currentYear - champion.foundedYear} yrs)
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <a
                    href={getStockQuoteUrl(champion.shortTicker)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Open ${champion.shortTicker} on TMX Money`}
                    className="group inline-flex items-baseline gap-1.5 hover:underline cursor-pointer"
                  >
                    <span className="font-mono font-bold text-base text-primary">
                      {champion.shortTicker}
                    </span>
                    <span className="font-bold text-base group-hover:text-primary transition-colors">
                      {champion.name}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary shrink-0 self-center" />
                  </a>
                  <span className="num font-bold text-base">{formatCAD(champion.price, 2)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>
                    20Y Return:{" "}
                    <strong className="text-emerald-700 dark:text-emerald-400 num">
                      {formatPct(champion.estTotalReturn20Y, true)}/yr
                    </strong>
                  </span>
                  <span>
                    Dividends Since:{" "}
                    <strong className="text-foreground num">{champion.dividendPaidSince}</strong>
                  </span>
                  <span>
                    Div. Yield:{" "}
                    <strong className="text-foreground num">
                      {formatPct(champion.dividendYieldTTM)}
                    </strong>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Button
                    size="sm"
                    className="h-7 px-2.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white border-0 gap-1"
                    onClick={() => onSimulateSingleStock(champion.symbol)}
                  >
                    <Play className="w-3 h-3" />
                    Simulate 25Y
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 px-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white border-0 gap-1"
                    onClick={() => onInspectStock(champion.symbol)}
                  >
                    <Eye className="w-3 h-3" />
                    20Y Report
                  </Button>
                </div>
              </div>
            )}

            {oldestEver && (
              <div
                className="rounded-xl border-2 border-amber-500/40 bg-amber-50/50 dark:bg-amber-950/25 p-3.5 space-y-2"
                data-testid="spotlight-oldest-ever"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge className="bg-amber-600 text-white border-0 text-[11px] font-semibold">
                    Oldest Public Company in Canada
                  </Badge>
                  <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                    Founded {oldestEver.foundedYear} ({currentYear - oldestEver.foundedYear} yrs)
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <a
                    href={getStockQuoteUrl(oldestEver.shortTicker)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Open ${oldestEver.shortTicker} on TMX Money`}
                    className="group inline-flex items-baseline gap-1.5 hover:underline cursor-pointer"
                  >
                    <span className="font-mono font-bold text-base text-primary">
                      {oldestEver.shortTicker}
                    </span>
                    <span className="font-bold text-base group-hover:text-primary transition-colors">
                      {oldestEver.name}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary shrink-0 self-center" />
                  </a>
                  <span className="num font-bold text-base">{formatCAD(oldestEver.price, 2)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>
                    Uninterrupted Dividends Since:{" "}
                    <strong className="text-amber-700 dark:text-amber-400 num">
                      {oldestEver.dividendPaidSince} ({currentYear - oldestEver.dividendPaidSince} yrs)
                    </strong>
                  </span>
                  <span>
                    20Y Return:{" "}
                    <strong className="text-foreground num">
                      {formatPct(oldestEver.estTotalReturn20Y, true)}/yr
                    </strong>
                  </span>
                  <span>
                    Yield:{" "}
                    <strong className="text-foreground num">
                      {formatPct(oldestEver.dividendYieldTTM)}
                    </strong>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Button
                    size="sm"
                    className="h-7 px-2.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white border-0 gap-1"
                    onClick={() => onSimulateSingleStock(oldestEver.symbol)}
                  >
                    <Play className="w-3 h-3" />
                    Simulate 25Y
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 px-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white border-0 gap-1"
                    onClick={() => onInspectStock(oldestEver.symbol)}
                  >
                    <Eye className="w-3 h-3" />
                    20Y Report
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Full table of all 19th-century TSX legends ranked by 20Y total return */}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left py-2 px-3 font-medium">Rank</th>
                  <th className="text-left py-2 px-3 font-medium">TSX Stock (19th Century)</th>
                  <th className="text-right py-2 px-3 font-medium">Founded</th>
                  <th className="text-right py-2 px-3 font-medium">Div. Since</th>
                  <th className="text-right py-2 px-3 font-medium">Price</th>
                  <th className="text-right py-2 px-3 font-medium">Yield</th>
                  <th className="text-right py-2 px-3 font-medium">20Y Return</th>
                  <th className="text-right py-2 px-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.map((stock, idx) => {
                  const isStockInBasket = basketSymbols.includes(stock.symbol);
                  return (
                    <tr
                      key={stock.symbol}
                      className="hover:bg-muted/30 transition-colors"
                      data-testid={`row-oldest-${stock.shortTicker}`}
                    >
                      <td className="py-2 px-3 font-mono font-bold text-xs text-primary">
                        #{idx + 1}
                      </td>
                      <td className="py-2 px-3">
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
                            <div className="font-medium truncate max-w-[200px] flex items-center gap-1 group-hover:text-primary transition-colors">
                              <span className="truncate">{stock.name}</span>
                              <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                            </div>
                            <div className="text-xs text-muted-foreground">{stock.sector}</div>
                          </div>
                        </a>
                      </td>
                      <td className="py-2 px-3 text-right num text-xs font-semibold">
                        {stock.foundedYear}{" "}
                        <span className="text-muted-foreground font-normal">
                          ({currentYear - stock.foundedYear}a)
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right num text-xs text-muted-foreground">
                        {stock.dividendPaidSince}
                      </td>
                      <td className="py-2 px-3 text-right num font-semibold">
                        {formatCAD(stock.price, 2)}
                      </td>
                      <td className="py-2 px-3 text-right num text-xs font-semibold">
                        {formatPct(stock.dividendYieldTTM)}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <Badge className="font-mono text-xs bg-emerald-600 text-white border-0">
                          {formatPct(stock.estTotalReturn20Y, true)}/an
                        </Badge>
                      </td>
                      <td className="py-2 px-3 text-right">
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
                            title="Simulate 25Y"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant={isStockInBasket ? "secondary" : "outline"}
                            className="h-7 px-2 text-xs gap-1"
                            onClick={() => onToggleBasket(stock.symbol)}
                          >
                            {isStockInBasket ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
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
        </CardContent>
      </Card>
    );
  }

  if (activePanel === "top5") {
    return (
      <Card
        className="border-2 border-green-500/50 bg-card shadow-md overflow-hidden"
        data-testid="panel-top5-today"
      >
        <div className="bg-green-600/10 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
              <ListOrdered className="w-4 h-4 text-green-600 dark:text-green-400" />
              <span>Today&apos;s Top 5 Canadian TSX Purchase Ideas</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Top 5 TSX compounders ranked live by PapaBinZ 60/40 Quality &amp; Value Score. Informational research only — verify before investing.
            </p>
          </div>
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
            onClick={onClose}
            data-testid="btn-close-top5-today"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </Button>
        </div>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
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
                              {stock.sector}
                              {stock.exDividendDate
                                ? ` · ${stock.exDividendIsUpcoming ? "Ex-Div" : "Last Ex-Div"} ${formatShortDate(stock.exDividendDate)}`
                                : ""}
                            </div>
                          </div>
                        </a>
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
        </CardContent>
      </Card>
    );
  }

  if (activePanel === "defensive") {
    return (
      <Card
        className="border-2 border-sky-500/50 bg-card shadow-md overflow-hidden"
        data-testid="panel-top10-defensive"
      >
        <div className="bg-sky-600/10 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
              <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>Top 10 Canadian Defensive Stocks (TSX)</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Ranked by sector resilience (utilities, consumer staples, pipelines), lowest 20-year historical drawdown, and consecutive dividend-growth streaks. For informational purposes only.
            </p>
          </div>
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
            onClick={onClose}
            data-testid="btn-close-top10-defensive"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </Button>
        </div>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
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
                              {stock.sector}
                            </div>
                          </div>
                        </a>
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
        </CardContent>
      </Card>
    );
  }

  // activePanel === "top10-etfs"
  return (
    <Card
      className="border-2 border-rose-500/50 bg-card shadow-md overflow-hidden"
      data-testid="panel-top10-dividend-etfs"
    >
      <div className="bg-rose-600/10 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
            <Landmark className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>Top 10 Canadian Dividend ETFs (100% Canadian TSX Stocks)</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Ranked by highest live distribution yield among pure Canadian equity ETFs (live TMX prices &amp; provider MERs). Informational research only.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white border-0 gap-1"
            onClick={() => {
              onClose();
              onOpenEtfsTab();
            }}
            data-testid="btn-open-full-etfs-tab"
          >
            <span>Full ETF Tab &amp; Calendar</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
            onClick={onClose}
            data-testid="btn-close-top10-etfs"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </Button>
        </div>
      </div>
      <CardContent className="p-0">
        {etfsLoading ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            Loading Top 10 Canadian Dividend ETFs...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left py-2 px-3 font-medium">Rank</th>
                  <th className="text-left py-2 px-3 font-medium">Canadian ETF</th>
                  <th className="text-right py-2 px-3 font-medium">Price</th>
                  <th className="text-right py-2 px-3 font-medium">Today</th>
                  <th className="text-right py-2 px-3 font-medium">Yield</th>
                  <th className="text-right py-2 px-3 font-medium">MER</th>
                  <th className="text-right py-2 px-3 font-medium">Payout Schedule</th>
                  <th className="text-right py-2 px-3 font-medium">5Y Return</th>
                  <th className="text-right py-2 px-3 font-medium">Inception</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {top10DividendEtfs.map((etf, idx) => (
                  <tr
                    key={etf.symbol}
                    className="hover:bg-muted/30 transition-colors"
                    data-testid={`row-top10-etf-${etf.shortTicker}`}
                  >
                    <td className="py-2.5 px-3 font-mono font-bold text-xs text-rose-600 dark:text-rose-400">
                      #{idx + 1}
                    </td>
                    <td className="py-2.5 px-3">
                      <a
                        href={getEtfQuoteUrl(etf.shortTicker, etf.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open official fund page for ${etf.shortTicker}`}
                        className="group flex items-center gap-2 hover:underline cursor-pointer"
                      >
                        <span className="font-mono font-semibold text-xs px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 group-hover:bg-rose-600 group-hover:text-white transition-colors">
                          {etf.shortTicker}
                        </span>
                        <div className="min-w-0">
                          <div className="font-medium truncate max-w-[220px] flex items-center gap-1.5 group-hover:text-primary transition-colors">
                            <span className="truncate">{etf.name}</span>
                            <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                            <RiskBadge risk={computeEtfRisk(etf)} compact />
                          </div>
                          <div className="text-xs text-muted-foreground truncate">
                            {etf.provider} · {etf.category}
                          </div>
                        </div>
                      </a>
                    </td>
                    <td className="py-2.5 px-3 text-right num font-semibold">
                      {formatCAD(etf.price, 2)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right num text-xs font-medium ${
                        (etf.changesPercentage ?? 0) >= 0
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {formatPct(etf.changesPercentage, true)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <Badge className="font-mono text-xs bg-emerald-600 text-white border-0">
                        {etf.effectiveYieldPct !== null
                          ? `${etf.effectiveYieldPct.toFixed(2)}%`
                          : "—"}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-right num text-xs font-medium">
                      {etf.merPct !== null ? `${etf.merPct.toFixed(2)}%` : "—"}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="text-xs font-semibold">
                        {etf.distributionFrequency ?? "—"}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {etf.payoutMonthsLabel}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right num text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {etf.return5Y !== null ? `${etf.return5Y.toFixed(1)}%` : "—"}
                    </td>
                    <td className="py-2.5 px-3 text-right num text-xs text-muted-foreground">
                      {etf.inceptionDate ? etf.inceptionDate.slice(0, 4) : "—"}
                      {etf.ageYears !== null ? ` (${etf.ageYears}y)` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
