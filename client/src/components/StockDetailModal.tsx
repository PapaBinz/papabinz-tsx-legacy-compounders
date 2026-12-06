import { useQuery } from "@tanstack/react-query";
import type { StockDetailResponse } from "@shared/schema";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  formatCAD,
  formatPct,
  formatShortDate,
  formatDeclaredDividend,
} from "@/lib/compounding";
import { Plus, Check, ShieldCheck, Landmark, TrendingUp } from "lucide-react";

interface StockDetailModalProps {
  symbol: string | null;
  onClose: () => void;
  inBasket: boolean;
  onToggleBasket: (symbol: string) => void;
}

export function StockDetailModal({
  symbol,
  onClose,
  inBasket,
  onToggleBasket,
}: StockDetailModalProps) {
  const { data, isLoading, isError } = useQuery<StockDetailResponse>({
    queryKey: ["/api/stocks", symbol],
    enabled: !!symbol,
  });

  // Normalize 20Y price series to base 100 for clean stock vs XIU.TO comparison
  const chartData = (() => {
    if (!data?.priceHistory?.length) return [];
    const bmMap = new Map<string, number>();
    for (const p of data.benchmarkHistory ?? []) {
      bmMap.set(p.date.slice(0, 7), p.close);
    }
    const baseStock = data.priceHistory[0].close || 1;
    const firstBm =
      data.priceHistory
        .map((p) => bmMap.get(p.date.slice(0, 7)))
        .find((v) => v && v > 0) ?? 1;

    return data.priceHistory.map((p) => {
      const bm = bmMap.get(p.date.slice(0, 7));
      return {
        date: p.date.slice(0, 7),
        stockIndex: Number(((p.close / baseStock) * 100).toFixed(1)),
        benchmarkIndex: bm ? Number(((bm / firstBm) * 100).toFixed(1)) : null,
        rawPrice: p.close,
      };
    });
  })();

  const stock = data?.stock;

  return (
    <Dialog open={!!symbol} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-4xl max-h-[90vh] overflow-y-auto p-6"
        data-testid="modal-stock-detail"
      >
        {isLoading || !stock ? (
          <div className="space-y-4">
            <Skeleton className="h-7 w-64" />
            <Skeleton className="h-4 w-96" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
            <Skeleton className="h-64 w-full" />
          </div>
        ) : isError ? (
          <div className="py-8 text-center text-sm text-destructive">
            Unable to load live TSX detail for {symbol}.
          </div>
        ) : (
          <div className="space-y-6">
            <DialogHeader>
              <div className="flex flex-wrap items-start justify-between gap-4 pr-6">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="num text-sm font-semibold px-2 py-0.5 rounded bg-accent text-accent-foreground">
                      {stock.symbol}
                    </span>
                    <Badge variant="outline">{stock.sector}</Badge>
                    <Badge variant="secondary">{stock.dividendKingOrAristocrat}</Badge>
                    <Badge
                      variant="outline"
                      className="text-xs bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-medium"
                    >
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
                        ? ` · ${stock.exDividendIsUpcoming ? "Ex-Div" : "Last Ex-Div"} ${formatShortDate(stock.exDividendDate)}`
                        : ""}
                      {stock.dividendPayDate
                        ? ` · Pay ${formatShortDate(stock.dividendPayDate)} (${stock.dividendPayMonths})`
                        : ` · Pays ${stock.dividendPayMonths}`}
                    </Badge>
                  </div>
                  <DialogTitle className="text-xl font-semibold tracking-tight">
                    {stock.name}
                  </DialogTitle>
                  <DialogDescription className="text-sm text-muted-foreground">
                    Founded {stock.foundedYear} · Dividends paid since{" "}
                    {stock.dividendPaidSince} · {stock.consecutiveIncreaseYears}{" "}
                    consecutive annual increases
                  </DialogDescription>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="num text-xl font-semibold">
                      {formatCAD(stock.price)}
                    </div>
                    <div
                      className={`num text-xs font-medium ${
                        (stock.changesPercentage ?? 0) >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-destructive"
                      }`}
                    >
                      {formatPct(stock.changesPercentage, true)} today
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={inBasket ? "secondary" : "default"}
                    onClick={() => onToggleBasket(stock.symbol)}
                    data-testid="button-modal-toggle-basket"
                  >
                    {inBasket ? (
                      <>
                        <Check className="w-4 h-4 mr-1.5" /> In Basket
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4 mr-1.5" /> Add to Basket
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </DialogHeader>

            {/* Key Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs text-muted-foreground">Dividend Yield (TTM)</div>
                <div className="num text-lg font-semibold mt-0.5 text-primary">
                  {formatPct(stock.dividendYieldTTM)}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Payout: {stock.payoutRatio !== null ? `${stock.payoutRatio}%` : "—"}
                </div>
              </div>

              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs text-muted-foreground">5Y Div Growth (CAGR)</div>
                <div className="num text-lg font-semibold mt-0.5">
                  {formatPct(stock.dpsCagr5Y, true)}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  EPS 5Y: {formatPct(stock.epsCagr5Y, true)}
                </div>
              </div>

              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs text-muted-foreground">20Y Price CAGR</div>
                <div className="num text-lg font-semibold mt-0.5">
                  {formatPct(stock.priceCagr20Y, true)}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Max DD: {formatPct(stock.maxDrawdown20Y)}
                </div>
              </div>

              <div className="rounded-lg border bg-card p-3">
                <div className="text-xs text-muted-foreground">Compounding Score</div>
                <div className="num text-lg font-semibold mt-0.5">
                  {stock.compoundingScore ?? "—"}{" "}
                  <span className="text-xs font-normal text-muted-foreground">/ 100</span>
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  P/E: {stock.pe !== null ? `${stock.pe.toFixed(1)}x` : "—"} · Mkt Cap:{" "}
                  {formatCAD(stock.marketCap, true)}
                </div>
              </div>
            </div>

            {/* 50-Year Moat & Thesis */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border bg-muted/40 p-4 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <ShieldCheck className="w-3.5 h-3.5 text-primary" /> Business Moat
                </div>
                <p className="text-sm leading-relaxed">{stock.moatSummary}</p>
              </div>
              <div className="rounded-lg border bg-muted/40 p-4 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <Landmark className="w-3.5 h-3.5 text-primary" /> 50-Year Compounding Track Record
                </div>
                <p className="text-sm leading-relaxed">{stock.fiftyYearThesis}</p>
              </div>
            </div>

            {/* 20-Year Indexed Performance vs XIU.TO */}
            {chartData.length > 0 && (
              <div className="rounded-lg border bg-card p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <TrendingUp className="w-4 h-4 text-primary" />
                    20-Year Price Growth Indexed to 100 ({stock.shortTicker} vs. XIU.TO)
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Price return only (excludes reinvested dividends)
                  </span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                        minTickGap={36}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                        tickFormatter={(v) => `${v}`}
                        width={46}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "hsl(var(--popover))",
                          borderColor: "hsl(var(--border))",
                          borderRadius: "8px",
                          fontSize: "12px",
                        }}
                        formatter={(value: any, name: string) => [
                          `${value}`,
                          name === "stockIndex" ? `${stock.shortTicker} (Base 100)` : "XIU.TO (Base 100)",
                        ]}
                      />
                      <Legend wrapperStyle={{ fontSize: "12px" }} />
                      <Line
                        type="monotone"
                        dataKey="stockIndex"
                        name={stock.shortTicker}
                        stroke="hsl(var(--chart-1))"
                        strokeWidth={2.2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="benchmarkIndex"
                        name="S&P/TSX 60 (XIU.TO)"
                        stroke="hsl(var(--chart-2))"
                        strokeWidth={1.7}
                        strokeDasharray="4 3"
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* 5-Year Live Annual Financials Table */}
            {data.financials.length > 0 && (
              <div className="rounded-lg border bg-card overflow-hidden">
                <div className="px-4 py-3 border-b flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Annual Financials &amp; Dividend Coverage</h4>
                  <span className="text-xs text-muted-foreground">Reported in CAD</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="text-left px-4 py-2 font-medium">Fiscal Year</th>
                        <th className="text-right px-4 py-2 font-medium">Revenue</th>
                        <th className="text-right px-4 py-2 font-medium">Net Income</th>
                        <th className="text-right px-4 py-2 font-medium">Diluted EPS</th>
                        <th className="text-right px-4 py-2 font-medium">Divs Paid</th>
                        <th className="text-right px-4 py-2 font-medium">Est. DPS</th>
                        <th className="text-right px-4 py-2 font-medium">Payout Ratio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.financials.map((f) => (
                        <tr key={f.year} className="hover:bg-muted/30">
                          <td className="px-4 py-2 font-medium num">{f.year}</td>
                          <td className="px-4 py-2 text-right num">
                            {formatCAD(f.revenue, true)}
                          </td>
                          <td className="px-4 py-2 text-right num">
                            {formatCAD(f.netIncome, true)}
                          </td>
                          <td className="px-4 py-2 text-right num">
                            {f.epsDiluted !== null ? `$${f.epsDiluted.toFixed(2)}` : "—"}
                          </td>
                          <td className="px-4 py-2 text-right num">
                            {formatCAD(f.commonDividendsPaid, true)}
                          </td>
                          <td className="px-4 py-2 text-right num">
                            {f.dps !== null ? `$${f.dps.toFixed(2)}` : "—"}
                          </td>
                          <td className="px-4 py-2 text-right num">
                            {f.payoutRatio !== null ? `${f.payoutRatio.toFixed(1)}%` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
