import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CanadianEtfRow, CanadianEtfsResponse } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getEtfQuoteUrl } from "@/lib/quoteLinks";
import { RiskBadge, RiskScaleLegend, computeEtfRisk } from "@/components/RiskBadge";
import {
  ArrowUpDown,
  Award,
  Calendar,
  ExternalLink,
  Layers,
  Percent,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";

type EtfSortKey =
  | "inceptionDate"
  | "merPct"
  | "effectiveYieldPct"
  | "distributionFrequency"
  | "return10Y"
  | "return5Y"
  | "aumCad"
  | "price";

const CALENDAR_MONTHS = [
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

function freqRank(freq: string | null): number {
  const f = (freq ?? "").toLowerCase();
  if (f.includes("month")) return 12;
  if (f.includes("quarter")) return 4;
  if (f.includes("semi")) return 2;
  if (f.includes("annual")) return 1;
  return 0;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
}

function fmtAum(aum: number | null): string {
  if (aum === null || !Number.isFinite(aum)) return "—";
  if (aum >= 1e9) return `$${(aum / 1e9).toFixed(1)}B`;
  if (aum >= 1e6) return `$${(aum / 1e6).toFixed(0)}M`;
  return `$${aum.toLocaleString("en-CA")}`;
}

export function CanadianEtfsTab() {
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [sortKey, setSortKey] = useState<EtfSortKey>("merPct");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const { data, isLoading, isError, refetch } = useQuery<CanadianEtfsResponse>({
    queryKey: ["/api/canadian-etfs"],
    staleTime: 60_000,
  });

  const etfs = data?.etfs ?? [];

  const categories = useMemo(() => {
    const set = new Set(etfs.map((e) => e.category));
    return ["All", ...Array.from(set)];
  }, [etfs]);

  const spotlights = useMemo(() => {
    if (etfs.length === 0) return { oldest: null, lowestMer: null, topYield: null };
    const oldest = [...etfs]
      .filter((e) => e.inceptionDate)
      .sort((a, b) => (a.inceptionDate ?? "9999").localeCompare(b.inceptionDate ?? "9999"))[0] ?? null;
    const lowestMer = [...etfs]
      .filter((e) => e.merPct !== null)
      .sort((a, b) => (a.merPct ?? 99) - (b.merPct ?? 99))[0] ?? null;
    const topYield = [...etfs]
      .filter((e) => e.effectiveYieldPct !== null)
      .sort((a, b) => (b.effectiveYieldPct ?? 0) - (a.effectiveYieldPct ?? 0))[0] ?? null;
    return { oldest, lowestMer, topYield };
  }, [etfs]);

  const handleSort = (key: EtfSortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      // Lowest MER & oldest inception default ascending; yields/returns/AUM default descending
      setSortAsc(key === "merPct" || key === "inceptionDate");
    }
  };

  const filteredAndSorted = useMemo(() => {
    const base =
      selectedCategory === "All"
        ? etfs
        : etfs.filter((e) => e.category === selectedCategory);

    return [...base].sort((a, b) => {
      if (sortKey === "inceptionDate") {
        const av = a.inceptionDate ?? "9999-99-99";
        const bv = b.inceptionDate ?? "9999-99-99";
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      if (sortKey === "distributionFrequency") {
        const diff = freqRank(a.distributionFrequency) - freqRank(b.distributionFrequency);
        if (diff !== 0) return sortAsc ? diff : -diff;
        // Tie-break by highest yield so top-yielding Monthly ETFs appear first
        return (b.effectiveYieldPct ?? 0) - (a.effectiveYieldPct ?? 0);
      }
      const av = (a[sortKey] as number | null) ?? (sortAsc ? 1e18 : -1e18);
      const bv = (b[sortKey] as number | null) ?? (sortAsc ? 1e18 : -1e18);
      return sortAsc ? av - bv : bv - av;
    });
  }, [etfs, selectedCategory, sortKey, sortAsc]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || etfs.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center space-y-3">
          <p className="text-sm text-muted-foreground">
            Unable to load Canadian ETF data right now.
          </p>
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5" data-testid="section-canadian-etfs">
      {/* Intro Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />
            Oldest &amp; Best 100% Canadian Equity ETFs
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            TSX-listed ETFs holding strictly Canadian stocks — ranked by longevity, lowest MER, and highest distribution yield.
          </p>
        </div>
        <Badge variant="outline" className="w-fit text-xs gap-1.5 border-primary/30 text-primary">
          <ShieldCheck className="w-3.5 h-3.5" />
          100% Canadian Stocks Only · CELI/TFSA Eligible
        </Badge>
      </div>

      {/* 3 Spotlight Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {spotlights.oldest && (
          <Card className="border-primary/25 bg-card">
            <CardContent className="pt-4 pb-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  Oldest Canadian ETF
                </span>
                <Badge variant="secondary" className="num text-[11px]">
                  Since {spotlights.oldest.inceptionDate?.slice(0, 4)}
                </Badge>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-lg font-bold tracking-tight">{spotlights.oldest.symbol}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {spotlights.oldest.ageYears} yrs
                  </span>
                </div>
                <span className="num text-base font-semibold">
                  {spotlights.oldest.price !== null ? `$${spotlights.oldest.price.toFixed(2)}` : "—"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-1">{spotlights.oldest.name}</p>
              <div className="flex items-center justify-between text-xs pt-1 border-t">
                <span>
                  MER: <strong className="num">{spotlights.oldest.merPct?.toFixed(2)}%</strong>
                </span>
                <span>
                  Yield: <strong className="num text-emerald-600 dark:text-emerald-400">{spotlights.oldest.effectiveYieldPct?.toFixed(2)}%</strong>
                </span>
                <span>
                  10Y: <strong className="num">+{spotlights.oldest.return10Y?.toFixed(1)}%/yr</strong>
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        {spotlights.lowestMer && (
          <Card className="border-emerald-500/30 bg-card">
            <CardContent className="pt-4 pb-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5" />
                  Lowest MER (Canada-Only)
                </span>
                <Badge className="bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-600/30 num text-[11px]">
                  {spotlights.lowestMer.merPct?.toFixed(2)}% MER
                </Badge>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-lg font-bold tracking-tight">{spotlights.lowestMer.symbol}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    ${spotlights.lowestMer.annualFeePer10k}/yr per $10k
                  </span>
                </div>
                <span className="num text-base font-semibold">
                  {spotlights.lowestMer.price !== null ? `$${spotlights.lowestMer.price.toFixed(2)}` : "—"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-1">{spotlights.lowestMer.name}</p>
              <div className="flex items-center justify-between text-xs pt-1 border-t">
                <span>
                  AUM: <strong className="num">{fmtAum(spotlights.lowestMer.aumCad)}</strong>
                </span>
                <span>
                  Yield: <strong className="num text-emerald-600 dark:text-emerald-400">{spotlights.lowestMer.effectiveYieldPct?.toFixed(2)}%</strong>
                </span>
                <span>
                  10Y: <strong className="num">+{spotlights.lowestMer.return10Y?.toFixed(1)}%/yr</strong>
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        {spotlights.topYield && (
          <Card className="border-amber-500/30 bg-card">
            <CardContent className="pt-4 pb-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5" />
                  Top Yield + Low MER
                </span>
                <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30 num text-[11px]">
                  {spotlights.topYield.effectiveYieldPct?.toFixed(2)}% Yield
                </Badge>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-lg font-bold tracking-tight">{spotlights.topYield.symbol}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {spotlights.topYield.distributionFrequency}
                  </span>
                </div>
                <span className="num text-base font-semibold">
                  {spotlights.topYield.price !== null ? `$${spotlights.topYield.price.toFixed(2)}` : "—"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-1">{spotlights.topYield.name}</p>
              <div className="flex items-center justify-between text-xs pt-1 border-t">
                <span>
                  MER: <strong className="num">{spotlights.topYield.merPct?.toFixed(2)}%</strong>
                </span>
                <span>
                  AUM: <strong className="num">{fmtAum(spotlights.topYield.aumCad)}</strong>
                </span>
                <span>
                  10Y: <strong className="num">+{spotlights.topYield.return10Y?.toFixed(1)}%/yr</strong>
                </span>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Filters & Quick Sorts */}
      <Card>
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {categories.map((cat) => (
                <Button
                  key={cat}
                  size="sm"
                  variant={selectedCategory === cat ? "default" : "outline"}
                  className="h-7 text-xs px-2.5"
                  onClick={() => setSelectedCategory(cat)}
                  data-testid={`filter-etf-category-${cat.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  {cat}
                  {cat === "All" ? ` (${etfs.length})` : ""}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground mr-1">Quick sort:</span>
              <Button
                size="sm"
                variant={sortKey === "inceptionDate" ? "secondary" : "ghost"}
                className="h-7 text-xs px-2"
                onClick={() => { setSortKey("inceptionDate"); setSortAsc(true); }}
              >
                Oldest
              </Button>
              <Button
                size="sm"
                variant={sortKey === "merPct" ? "secondary" : "ghost"}
                className="h-7 text-xs px-2"
                onClick={() => { setSortKey("merPct"); setSortAsc(true); }}
              >
                Lowest MER
              </Button>
              <Button
                size="sm"
                variant={sortKey === "effectiveYieldPct" ? "secondary" : "ghost"}
                className="h-7 text-xs px-2"
                onClick={() => { setSortKey("effectiveYieldPct"); setSortAsc(false); }}
              >
                Top Yield
              </Button>
              <Button
                size="sm"
                variant={sortKey === "distributionFrequency" ? "secondary" : "ghost"}
                className="h-7 text-xs px-2"
                onClick={() => {
                  if (sortKey === "distributionFrequency") {
                    setSortAsc(!sortAsc);
                  } else {
                    setSortKey("distributionFrequency");
                    setSortAsc(false);
                  }
                }}
                data-testid="button-sort-etf-frequency"
              >
                {sortKey === "distributionFrequency" && sortAsc ? "Quarterly First" : "Monthly First"}
              </Button>
              <Button
                size="sm"
                variant={sortKey === "return10Y" ? "secondary" : "ghost"}
                className="h-7 text-xs px-2"
                onClick={() => { setSortKey("return10Y"); setSortAsc(false); }}
              >
                Best 10Y
              </Button>
              <Button
                size="sm"
                variant={sortKey === "aumCad" ? "secondary" : "ghost"}
                className="h-7 text-xs px-2"
                onClick={() => { setSortKey("aumCad"); setSortAsc(false); }}
              >
                Largest AUM
              </Button>
            </div>
          </div>
          <div className="pt-2">
            <RiskScaleLegend />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-y bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left font-medium py-2.5 px-4">ETF (100% Canada)</th>
                  <th className="text-left font-medium py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("inceptionDate")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      Inception
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right font-medium py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("price")}
                      className="inline-flex items-center gap-1 hover:text-foreground ml-auto"
                    >
                      Price
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right font-medium py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("merPct")}
                      className="inline-flex items-center gap-1 hover:text-foreground ml-auto"
                    >
                      MER
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right font-medium py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("effectiveYieldPct")}
                      className="inline-flex items-center gap-1 hover:text-foreground ml-auto"
                    >
                      Yield
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-left font-medium py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("distributionFrequency")}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                      data-testid="header-sort-etf-frequency"
                    >
                      Distribution
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right font-medium py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("return5Y")}
                      className="inline-flex items-center gap-1 hover:text-foreground ml-auto"
                    >
                      5Y / 10Y Return
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="text-right font-medium py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => handleSort("aumCad")}
                      className="inline-flex items-center gap-1 hover:text-foreground ml-auto"
                    >
                      AUM
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredAndSorted.map((etf: CanadianEtfRow) => {
                  const isLowMer = etf.merPct !== null && etf.merPct <= 0.22;
                  const isHighYield = etf.effectiveYieldPct !== null && etf.effectiveYieldPct >= 2.75;
                  return (
                    <tr
                      key={etf.symbol}
                      className="hover:bg-muted/30 transition-colors"
                      data-testid={`etf-row-${etf.shortTicker}`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <a
                                href={getEtfQuoteUrl(etf.shortTicker, etf.sourceUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Open official fund page for ${etf.shortTicker}`}
                                className="font-semibold text-foreground hover:text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>{etf.symbol}</span>
                                <ExternalLink className="w-3 h-3 text-muted-foreground" />
                              </a>
                              <RiskBadge risk={computeEtfRisk(etf)} compact />
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4">
                                {etf.category}
                              </Badge>
                              <span className="text-[10px] text-muted-foreground num">
                                {etf.canadaWeightPct.toFixed(0)}% CA
                              </span>
                            </div>
                            <a
                              href={getEtfQuoteUrl(etf.shortTicker, etf.sourceUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open official fund page for ${etf.shortTicker}`}
                              className="block text-xs font-medium text-foreground/85 hover:text-primary hover:underline truncate max-w-[280px] sm:max-w-[340px] cursor-pointer"
                            >
                              {etf.name}
                            </a>
                            <div className="text-[11px] text-muted-foreground truncate max-w-[280px] sm:max-w-[340px]">
                              {etf.highlight}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="text-xs font-medium num">
                          {etf.inceptionDate ? etf.inceptionDate.slice(0, 4) : "—"}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {etf.ageYears !== null ? `${etf.ageYears} yrs` : "—"}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="num font-semibold">
                          {etf.price !== null ? `$${etf.price.toFixed(2)}` : "—"}
                        </div>
                        {etf.changesPercentage !== null && (
                          <div
                            className={`num text-[11px] ${
                              etf.changesPercentage >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {etf.changesPercentage >= 0 ? "+" : ""}
                            {etf.changesPercentage.toFixed(2)}%
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div
                          className={`num font-semibold ${
                            isLowMer ? "text-emerald-600 dark:text-emerald-400" : ""
                          }`}
                        >
                          {etf.merPct !== null ? `${etf.merPct.toFixed(2)}%` : "—"}
                        </div>
                        <div className="text-[11px] text-muted-foreground num">
                          {etf.annualFeePer10k !== null ? `$${etf.annualFeePer10k}/yr per $10k` : "—"}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div
                          className={`num font-semibold ${
                            isHighYield ? "text-emerald-600 dark:text-emerald-400" : ""
                          }`}
                        >
                          {etf.effectiveYieldPct !== null
                            ? `${etf.effectiveYieldPct.toFixed(2)}%`
                            : "—"}
                        </div>
                        {etf.tmxYieldPct !== null &&
                          etf.providerDistributionYieldPct !== null &&
                          Math.abs(etf.tmxYieldPct - etf.providerDistributionYieldPct) >= 0.15 && (
                            <div className="text-[10px] text-muted-foreground num">
                              TMX: {etf.tmxYieldPct.toFixed(2)}%
                            </div>
                          )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant={etf.distributionFrequency === "Monthly" ? "default" : "secondary"}
                            className="text-[10px] px-1.5 py-0 h-4"
                          >
                            {etf.distributionFrequency ?? "—"}
                          </Badge>
                          {etf.latestDistributionAmount !== null && (
                            <span className="num text-xs font-medium">
                              ${etf.latestDistributionAmount.toFixed(3)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {etf.upcomingExDate
                            ? `Next Ex: ${fmtDate(etf.upcomingExDate)}`
                            : etf.latestExDate
                            ? `Last Ex: ${fmtDate(etf.latestExDate)}`
                            : "—"}
                        </div>
                        {etf.payoutMonthsLabel && (
                          <div className="text-[10px] text-muted-foreground/85">
                            Pays: {etf.payoutMonthsLabel}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="num text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center justify-end gap-1">
                          <TrendingUp className="w-3 h-3" />
                          {etf.return10Y !== null
                            ? `10Y: +${etf.return10Y.toFixed(1)}%/yr`
                            : etf.returnSinceInception !== null
                            ? `Inc: +${etf.returnSinceInception.toFixed(1)}%/yr`
                            : "—"}
                        </div>
                        <div className="num text-[11px] text-muted-foreground">
                          {etf.return5Y !== null ? `5Y: +${etf.return5Y.toFixed(1)}%/yr` : "—"}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="num font-medium text-xs">{fmtAum(etf.aumCad)}</div>
                        <div className="text-[10px] text-muted-foreground uppercase">
                          {etf.provider}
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

      {/* 12-Month Canadian ETF Payout Calendar */}
      <Card data-testid="card-etf-payout-calendar">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Calendar className="w-4 h-4 text-primary" />
                12-Month Canadian ETF Payout Calendar
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Verified payment months for all {etfs.length} Canadian equity ETFs — compare 12-month cash flow across Monthly and Quarterly payers.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                Monthly ({etfs.filter((e) => e.distributionFrequency === "Monthly").length})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" />
                Quarterly ({etfs.filter((e) => e.distributionFrequency !== "Monthly").length})
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            {(() => {
              const currentMonthIdx = new Date().getMonth() + 1; // 1..12
              const calendarRows = [...etfs].sort((a, b) => {
                const diff = freqRank(b.distributionFrequency) - freqRank(a.distributionFrequency);
                if (diff !== 0) return diff;
                return (b.effectiveYieldPct ?? 0) - (a.effectiveYieldPct ?? 0);
              });
              const monthCounts = CALENDAR_MONTHS.map((_, idx) => {
                const m = idx + 1;
                return calendarRows.filter((e) => (e.payoutMonths ?? []).includes(m)).length;
              });

              return (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-y bg-muted/40 text-muted-foreground">
                      <th className="text-left font-medium py-2.5 px-4 min-w-[170px]">ETF</th>
                      <th className="text-left font-medium py-2.5 px-2 whitespace-nowrap">Schedule</th>
                      <th className="text-right font-medium py-2.5 px-2 whitespace-nowrap">Latest</th>
                      {CALENDAR_MONTHS.map((mName, idx) => {
                        const isCurrent = idx + 1 === currentMonthIdx;
                        return (
                          <th
                            key={mName}
                            className={`text-center font-medium py-2.5 px-1.5 min-w-[38px] ${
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
                    {calendarRows.map((etf) => {
                      const isMonthly = etf.distributionFrequency === "Monthly";
                      const paySet = new Set(etf.payoutMonths ?? []);
                      return (
                        <tr
                          key={`cal-${etf.symbol}`}
                          className="hover:bg-muted/25 transition-colors"
                          data-testid={`etf-cal-row-${etf.shortTicker}`}
                        >
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <a
                              href={getEtfQuoteUrl(etf.shortTicker, etf.sourceUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open official fund page for ${etf.shortTicker}`}
                              className="group block hover:underline cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-foreground group-hover:text-primary transition-colors">
                                  {etf.symbol}
                                </span>
                                <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 num font-medium">
                                  {etf.effectiveYieldPct !== null
                                    ? `${etf.effectiveYieldPct.toFixed(2)}%`
                                    : ""}
                                </span>
                              </div>
                              <div className="text-[10px] text-muted-foreground truncate max-w-[180px]">
                                {etf.name}
                              </div>
                            </a>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <Badge
                              variant={isMonthly ? "default" : "secondary"}
                              className="text-[10px] px-1.5 py-0 h-4"
                            >
                              {etf.distributionFrequency ?? "—"}
                            </Badge>
                            {!isMonthly && (
                              <div className="text-[10px] text-muted-foreground mt-0.5">
                                {etf.payoutMonthsLabel}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right whitespace-nowrap num font-medium">
                            {etf.latestDistributionAmount !== null
                              ? `$${etf.latestDistributionAmount.toFixed(3)}`
                              : "—"}
                          </td>
                          {CALENDAR_MONTHS.map((mName, idx) => {
                            const m = idx + 1;
                            const pays = paySet.has(m);
                            const isCurrent = m === currentMonthIdx;
                            return (
                              <td
                                key={`${etf.shortTicker}-${mName}`}
                                className={`text-center py-2.5 px-1.5 ${
                                  isCurrent ? "bg-primary/5" : ""
                                }`}
                                title={
                                  pays
                                    ? `${etf.symbol} pays in ${mName}`
                                    : `${etf.symbol} does not pay in ${mName}`
                                }
                              >
                                {pays ? (
                                  <span
                                    className={`inline-block w-2.5 h-2.5 rounded-full ${
                                      isMonthly ? "bg-emerald-500" : "bg-sky-500"
                                    }`}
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
                        ETFs Paying Each Month
                      </td>
                      {monthCounts.map((cnt, idx) => {
                        const isCurrent = idx + 1 === currentMonthIdx;
                        return (
                          <td
                            key={`cnt-${CALENDAR_MONTHS[idx]}`}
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

      {/* Source Attribution & Transparency Note */}
      <p className="text-[11px] text-muted-foreground leading-relaxed px-1">
        {data?.sourceNote} Distribution yields reflect provider-reported annualized distribution yields as of{" "}
        {etfs[0]?.providerAsOf ?? "latest snapshot"} and are not guaranteed future returns. Annualized 5Y/10Y figures are provider-published total returns (reinvested distributions).
      </p>
    </div>
  );
}
