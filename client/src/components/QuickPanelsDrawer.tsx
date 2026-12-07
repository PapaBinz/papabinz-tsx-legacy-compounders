import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { StockScreenerRow, CanadianEtfsResponse } from "@shared/schema";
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
import {
  ListOrdered,
  ShieldCheck,
  Landmark,
  Crown,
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
  | "top5"
  | "defensive"
  | "top10-etfs"
  | "oldest-profitable"
  | "oldest-etf"
  | "canada-search";

interface QuickPanelsDrawerProps {
  activePanel: QuickPanelType;
  onClose: () => void;
  stocks: StockScreenerRow[];
  basketSymbols: string[];
  onInspectStock: (symbol: string) => void;
  onSimulateSingleStock: (symbol: string) => void;
  onToggleBasket: (symbol: string) => void;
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

export function QuickPanelsDrawer({
  activePanel,
  onClose,
  stocks,
  basketSymbols,
  onInspectStock,
  onSimulateSingleStock,
  onToggleBasket,
  onOpenEtfsTab,
}: QuickPanelsDrawerProps) {
  const { data: etfsData, isLoading: etfsLoading } = useQuery<CanadianEtfsResponse>({
    queryKey: ["/api/canadian-etfs"],
    enabled: activePanel === "top10-etfs" || activePanel === "oldest-etf",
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

  if (activePanel === "none") return null;

  if (activePanel === "canada-search") {
    return <CanadaSearchPanel onClose={onClose} />;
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
              <span>Plus ancien FNB canadien &amp; Meilleurs Dividendes / RFG (100 % Canada)</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Comparatif des FNB d&apos;actions canadiennes uniquement, classés par rendement en dividende net après frais (Dividende − RFG). À titre informatif seulement.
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
              <span>Onglet Canadian ETFs</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
            <Button
              size="sm"
              className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
              onClick={onClose}
              data-testid="btn-close-oldest-etf"
            >
              <X className="w-3.5 h-3.5" />
              <span>Fermer</span>
            </Button>
          </div>
        </div>

        <CardContent className="p-4 space-y-4">
          {etfsLoading ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Chargement des FNB canadiens en direct...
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
                        Doyen absolu des FNB au Canada
                      </Badge>
                      <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                        Lancé en {getInceptionYear(oldestEtf.inceptionDate)} (
                        {getInceptionYear(oldestEtf.inceptionDate)
                          ? currentYear - (getInceptionYear(oldestEtf.inceptionDate) as number)
                          : "—"}{" "}
                        ans)
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <a
                        href={getEtfQuoteUrl(oldestEtf.shortTicker, oldestEtf.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Ouvrir la fiche officielle de ${oldestEtf.shortTicker}`}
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
                        RFG (MER):{" "}
                        <strong className="text-foreground num">
                          {oldestEtf.merPct !== null ? `${oldestEtf.merPct.toFixed(2)}%` : "—"}
                        </strong>
                      </span>
                      <span>
                        Dividende:{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400 num">
                          {formatPct(oldestEtf.effectiveYieldPct)}
                        </strong>
                      </span>
                      <span>
                        Rendement 10A:{" "}
                        <strong className="text-foreground num">
                          {oldestEtf.return10Y !== null ? `${formatPct(oldestEtf.return10Y, true)}/an` : "—"}
                        </strong>
                      </span>
                      <span>
                        Fréquence:{" "}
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
                        #1 Meilleur Dividende net après RFG
                      </Badge>
                      <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        Lancé en {getInceptionYear(bestNetDivEtf.inceptionDate)} (
                        {getInceptionYear(bestNetDivEtf.inceptionDate)
                          ? currentYear - (getInceptionYear(bestNetDivEtf.inceptionDate) as number)
                          : "—"}{" "}
                        ans)
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <a
                        href={getEtfQuoteUrl(bestNetDivEtf.shortTicker, bestNetDivEtf.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Ouvrir la fiche officielle de ${bestNetDivEtf.shortTicker}`}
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
                        Dividende:{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400 num">
                          {formatPct(bestNetDivEtf.effectiveYieldPct)}
                        </strong>
                      </span>
                      <span>
                        RFG (MER):{" "}
                        <strong className="text-foreground num">
                          {bestNetDivEtf.merPct !== null ? `${bestNetDivEtf.merPct.toFixed(2)}%` : "—"}
                        </strong>
                      </span>
                      <span>
                        Net (Div. − RFG):{" "}
                        <strong className="text-emerald-700 dark:text-emerald-400 num">
                          {(
                            (bestNetDivEtf.effectiveYieldPct ?? 0) -
                            (bestNetDivEtf.merPct ?? 0)
                          ).toFixed(2)}
                          %
                        </strong>
                      </span>
                      <span>
                        Fréquence:{" "}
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
                      <th className="text-left py-2 px-3 font-medium">Rang</th>
                      <th className="text-left py-2 px-3 font-medium">FNB Canadien (TSX)</th>
                      <th className="text-right py-2 px-3 font-medium">Lancement</th>
                      <th className="text-right py-2 px-3 font-medium">Cours</th>
                      <th className="text-right py-2 px-3 font-medium">Dividende</th>
                      <th className="text-right py-2 px-3 font-medium">RFG (MER)</th>
                      <th className="text-right py-2 px-3 font-medium">Div. net (−RFG)</th>
                      <th className="text-right py-2 px-3 font-medium">10 ans</th>
                      <th className="text-left py-2 px-3 font-medium">Fréquence</th>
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
                              title={`Ouvrir la fiche officielle de ${etf.shortTicker}`}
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
                                ({currentYear - yr}a)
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
              <span>Action canadienne la plus ancienne &amp; la plus rentable (TSX)</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Comparatif en direct des sociétés canadiennes fondées au XIXe siècle (avant 1900), classées selon leur rendement total annualisé sur 20 ans. À titre informatif seulement.
            </p>
          </div>
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
            onClick={onClose}
            data-testid="btn-close-oldest-profitable"
          >
            <X className="w-3.5 h-3.5" />
            <span>Fermer</span>
          </Button>
        </div>

        <CardContent className="p-4 space-y-4">
          {/* Two-card spotlight: Champion Rentabilité XIXe + Doyenne absolue */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {champion && (
              <div
                className="rounded-xl border-2 border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/25 p-3.5 space-y-2"
                data-testid="spotlight-oldest-champion"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge className="bg-emerald-600 text-white border-0 text-[11px] font-semibold">
                    #1 Plus rentable (fondée avant 1900)
                  </Badge>
                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    Fondée en {champion.foundedYear} ({currentYear - champion.foundedYear} ans)
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <a
                    href={getStockQuoteUrl(champion.shortTicker)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Ouvrir ${champion.shortTicker} sur TMX Money`}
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
                    Rendement 20A:{" "}
                    <strong className="text-emerald-700 dark:text-emerald-400 num">
                      {formatPct(champion.estTotalReturn20Y, true)}/an
                    </strong>
                  </span>
                  <span>
                    Dividende depuis:{" "}
                    <strong className="text-foreground num">{champion.dividendPaidSince}</strong>
                  </span>
                  <span>
                    Rendement div.:{" "}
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
                    Simuler 25 ans
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 px-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white border-0 gap-1"
                    onClick={() => onInspectStock(champion.symbol)}
                  >
                    <Eye className="w-3 h-3" />
                    Rapport 20 ans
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
                    Doyenne absolue au Canada
                  </Badge>
                  <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                    Fondée en {oldestEver.foundedYear} ({currentYear - oldestEver.foundedYear} ans)
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <a
                    href={getStockQuoteUrl(oldestEver.shortTicker)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Ouvrir ${oldestEver.shortTicker} sur TMX Money`}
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
                    Dividende sans interruption depuis:{" "}
                    <strong className="text-amber-700 dark:text-amber-400 num">
                      {oldestEver.dividendPaidSince} ({currentYear - oldestEver.dividendPaidSince} ans)
                    </strong>
                  </span>
                  <span>
                    Rendement 20A:{" "}
                    <strong className="text-foreground num">
                      {formatPct(oldestEver.estTotalReturn20Y, true)}/an
                    </strong>
                  </span>
                  <span>
                    Div.:{" "}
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
                    Simuler 25 ans
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 px-2.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white border-0 gap-1"
                    onClick={() => onInspectStock(oldestEver.symbol)}
                  >
                    <Eye className="w-3 h-3" />
                    Rapport 20 ans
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
                  <th className="text-left py-2 px-3 font-medium">Rang</th>
                  <th className="text-left py-2 px-3 font-medium">Action TSX (XIXe siècle)</th>
                  <th className="text-right py-2 px-3 font-medium">Fondée</th>
                  <th className="text-right py-2 px-3 font-medium">Div. depuis</th>
                  <th className="text-right py-2 px-3 font-medium">Cours</th>
                  <th className="text-right py-2 px-3 font-medium">Dividende</th>
                  <th className="text-right py-2 px-3 font-medium">Rendement 20A</th>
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
                          title={`Ouvrir ${stock.shortTicker} sur TMX Money`}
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
                            title="Rapport 20 ans"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => onSimulateSingleStock(stock.symbol)}
                            title="Simuler 25 ans"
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
                            <span>{isStockInBasket ? "Ajouté" : "Ajouter"}</span>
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
                          title={`Ouvrir ${stock.shortTicker} sur TMX Money`}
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
              <span>Top 10 des actions canadiennes défensives (TSX)</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Classées selon la résilience sectorielle (services publics, consommation de base, pipelines), le plus faible repli sur 20 ans et les années consécutives de hausse de dividende. À titre informatif seulement.
            </p>
          </div>
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
            onClick={onClose}
            data-testid="btn-close-top10-defensive"
          >
            <X className="w-3.5 h-3.5" />
            <span>Fermer</span>
          </Button>
        </div>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left py-2 px-3 font-medium">Rang</th>
                  <th className="text-left py-2 px-3 font-medium">Action TSX</th>
                  <th className="text-right py-2 px-3 font-medium">Cours</th>
                  <th className="text-right py-2 px-3 font-medium">Jour</th>
                  <th className="text-right py-2 px-3 font-medium">Dividende / Mois</th>
                  <th className="text-right py-2 px-3 font-medium">Hausses</th>
                  <th className="text-right py-2 px-3 font-medium">Repli max 20A</th>
                  <th className="text-right py-2 px-3 font-medium">Score Défensif</th>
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
                          title={`Ouvrir ${stock.shortTicker} sur TMX Money`}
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
                            title="Rapport 20 ans"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => onSimulateSingleStock(stock.symbol)}
                            title="Simuler 25 ans CELI DRIP"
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
                            <span>{isStockInBasket ? "Ajouté" : "Ajouter"}</span>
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
                        title={`Ouvrir la fiche officielle de ${etf.shortTicker}`}
                        className="group flex items-center gap-2 hover:underline cursor-pointer"
                      >
                        <span className="font-mono font-semibold text-xs px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 group-hover:bg-rose-600 group-hover:text-white transition-colors">
                          {etf.shortTicker}
                        </span>
                        <div className="min-w-0">
                          <div className="font-medium truncate max-w-[220px] flex items-center gap-1 group-hover:text-primary transition-colors">
                            <span className="truncate">{etf.name}</span>
                            <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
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
