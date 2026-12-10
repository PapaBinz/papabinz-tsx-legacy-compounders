import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Crown, Landmark, X, ExternalLink, Info, ShieldCheck } from "lucide-react";

interface Legend {
  cdr: string;
  us: string;
  name: string;
  founded: number;
  raises: number | null;
  siegel: number | null; // 1957-2003 annual total return (Siegel / Schwartz)
  note?: string;
}

// Curated list: the oldest, most profitable US dividend companies that trade on the TSX as CIBC CDRs (CAD hedged).
const LEGENDS: Legend[] = [
  { cdr: "JPM", us: "JPM", name: "JPMorgan Chase", founded: 1799, raises: null, siegel: null, note: "Roots in The Manhattan Company (1799)" },
  { cdr: "PG", us: "PG", name: "Procter & Gamble", founded: 1837, raises: 70, siegel: 14.26 },
  { cdr: "ZYNS", us: "PM", name: "Philip Morris International", founded: 1847, raises: null, siegel: 19.75, note: "Siegel figure is for the original Philip Morris (now Altria + PMI). PMI spun off in 2008" },
  { cdr: "XOM", us: "XOM", name: "Exxon Mobil", founded: 1870, raises: 44, siegel: 12.55 },
  { cdr: "CVX", us: "CVX", name: "Chevron", founded: 1879, raises: 39, siegel: 11.62 },
  { cdr: "COLA", us: "KO", name: "Coca-Cola", founded: 1886, raises: 64, siegel: 16.02 },
  { cdr: "JNJ", us: "JNJ", name: "Johnson & Johnson", founded: 1886, raises: 64, siegel: null },
  { cdr: "ABT", us: "ABT", name: "Abbott Laboratories", founded: 1888, raises: 54, siegel: 16.51 },
  { cdr: "MRK", us: "MRK", name: "Merck & Co.", founded: 1891, raises: null, siegel: 15.97 },
  { cdr: "PEP", us: "PEP", name: "PepsiCo", founded: 1898, raises: 54, siegel: 15.54 },
  { cdr: "IBM", us: "IBM", name: "IBM", founded: 1911, raises: 31, siegel: 11.94, note: "Dividends paid every year since 1916" },
];

interface Quote { name?: string; price?: number; dividendYield?: number; changesPercentage?: number }
interface Hist { totalCagr30: number | null; totalCagr20: number | null; totalCagrFull: number | null; firstYear: number }

const SOURCES = [
  { label: "CIBC CDR list (summary PDF)", url: "https://cdr.cibc.com/documents/resource/309/canadian-depositary-receipts-summary.pdf" },
  { label: "CIBC CDR FAQ (taxes, accounts)", url: "https://cdr.cibc.com/en/faq" },
  { label: "CDRs now listed on the TSX (Newsfile)", url: "https://markets.businessinsider.com/news/stocks/cibc-capital-markets-opens-the-market-with-new-canadian-depositary-receipt-1036809314" },
  { label: "Siegel & Schwartz, original S&P 500 returns 1957-2003 (Wharton)", url: "https://rodneywhitecenter.wharton.upenn.edu/wp-content/uploads/2014/04/0429.pdf" },
  { label: "Dividend Kings list (WealthUp)", url: "https://wealthup.com/dividend-kings-full-list/" },
  { label: "Dividend Kings (Dividend Watchdog)", url: "https://dividendwatchdog.com/learn/dividend-kings" },
  { label: "ExxonMobil dividend raise, Oct 2026 (Morningstar)", url: "https://www.morningstar.com/news/dow-jones/202610304469/exxonmobil-raises-dividend-by-39-sets-20-billion-2027-buyback-plan" },
  { label: "Chevron dividend safety, Oct 2026 (24/7 Wall St.)", url: "https://247wallst.com/investing/2026/10/30/chevron-returned-nearly-150-of-free-cash-flow-to-shareholders-is-its-dividend-safe/" },
  { label: "IBM dividend history (SEC 8-K)", url: "https://www.sec.gov/Archives/edgar/data/51143/000005114326000036/ibm-20260422xex991.htm" },
];

const pct = (v: number | null | undefined, d = 1) =>
  v === null || v === undefined || !isFinite(v) ? "—" : `${v.toFixed(d)}%`;

export function UsLegendsCdrPanel({ onClose }: { onClose: () => void }) {
  const quoteQs = useQueries({
    queries: LEGENDS.map((l) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(`TSX:${l.cdr}`)}`],
      staleTime: 5 * 60_000,
      retry: 1,
    })),
  });
  const histQs = useQueries({
    queries: LEGENDS.map((l) => ({
      queryKey: [`/api/us-legend-history/${l.us}`],
      staleTime: 6 * 3600_000,
      retry: 1,
    })),
  });

  const rows = useMemo(
    () =>
      LEGENDS.map((l, i) => {
        const q = (quoteQs[i]?.data ?? {}) as Quote;
        const h = (histQs[i]?.data ?? null) as Hist | null;
        // Rank score: 30Y total return only, so everyone is compared over the same period.
        const score = h?.totalCagr30 ?? null; // companies without 30 years of data go last
        return { ...l, q, h, score, loadingQ: quoteQs[i]?.isLoading, loadingH: histQs[i]?.isLoading };
      }).sort((a, b) => (b.score ?? -99) - (a.score ?? -99)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quoteQs.map((q) => q.dataUpdatedAt).join(","), histQs.map((q) => q.dataUpdatedAt).join(",")]
  );

  const best = rows.find((r) => r.h?.totalCagr30 != null) ?? rows[0];
  const oldest = LEGENDS.reduce((a, b) => (b.founded < a.founded ? b : a));
  const oldestRow = rows.find((r) => r.cdr === oldest.cdr)!;
  const tmx = (s: string) => `https://money.tmx.com/en/quote/${s}`;

  return (
    <Card className="mb-6 border-2 border-blue-600/60 overflow-hidden" data-testid="panel-us-legends-cdr">
      <div className="bg-gradient-to-r from-blue-800 via-blue-700 to-red-700 text-white px-4 py-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-extrabold text-base sm:text-lg leading-tight">
            <Landmark className="w-5 h-5 shrink-0" />
            <span>Oldest & Most Profitable US Stocks on the TSX (CDRs)</span>
          </div>
          <p className="text-xs text-white/85 mt-1">
            Legendary US dividend companies you can buy in Canadian dollars on the TSX through CIBC Canadian Depositary Receipts.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={onClose} data-testid="btn-close-us-legends" className="shrink-0 bg-white text-blue-800 hover:bg-white/90 font-bold">
          <X className="w-4 h-4 mr-1" /> Close
        </Button>
      </div>

      <CardContent className="p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl border-2 border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/30 p-3" data-testid="spotlight-most-profitable">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-bold uppercase tracking-wide">
              <Crown className="w-4 h-4" /> #1 Most Profitable (last 30 years)
            </div>
            <div className="mt-1 font-extrabold text-lg">
              {best.name} <span className="text-sm font-mono text-muted-foreground">TSX: {best.cdr}</span>
            </div>
            <div className="text-sm mt-1">
              <span className="font-bold text-emerald-700 dark:text-emerald-400">{pct(best.h?.totalCagr30, 2)}</span> per year, dividends reinvested (USD), founded {best.founded}
              {best.raises ? `, ${best.raises} dividend raises in a row` : ""}.
            </div>
          </div>
          <div className="rounded-xl border-2 border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 p-3" data-testid="spotlight-oldest">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 text-xs font-bold uppercase tracking-wide">
              <Landmark className="w-4 h-4" /> Oldest Company in the List
            </div>
            <div className="mt-1 font-extrabold text-lg">
              {oldest.name} <span className="text-sm font-mono text-muted-foreground">TSX: {oldest.cdr}</span>
            </div>
            <div className="text-sm mt-1">
              Founded {oldest.founded} ({2026 - oldest.founded} years). 30-year return{" "}
              <span className="font-bold text-amber-700 dark:text-amber-400">{pct(oldestRow?.h?.totalCagr30, 2)}</span> per year (USD).
            </div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm min-w-[860px]" data-testid="table-us-legends">
            <thead className="bg-muted/60 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2 px-2 text-left">#</th>
                <th className="py-2 px-2 text-left">CDR on TSX</th>
                <th className="py-2 px-2 text-left">US</th>
                <th className="py-2 px-2 text-right">Founded</th>
                <th className="py-2 px-2 text-right">Raises in a row</th>
                <th className="py-2 px-2 text-right">CDR price (CAD)</th>
                <th className="py-2 px-2 text-right">Yield</th>
                <th className="py-2 px-2 text-right">Today</th>
                <th className="py-2 px-2 text-right">30Y / yr</th>
                <th className="py-2 px-2 text-right">20Y / yr</th>
                <th className="py-2 px-2 text-right">1957-2003 / yr</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const ch = r.q.changesPercentage;
                return (
                  <tr key={r.cdr} className="border-t hover:bg-muted/30" data-testid={`row-us-legend-${r.cdr}`}>
                    <td className="py-2 px-2 font-bold">{i + 1}</td>
                    <td className="py-2 px-2">
                      <a href={tmx(r.cdr)} target="_blank" rel="noopener noreferrer" className="font-mono font-bold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1">
                        {r.cdr} <ExternalLink className="w-3 h-3" />
                      </a>
                      <div className="text-xs text-muted-foreground">{r.name}</div>
                      {r.note && <div className="text-[11px] text-muted-foreground/80">{r.note}</div>}
                    </td>
                    <td className="py-2 px-2 font-mono text-xs">{r.us}</td>
                    <td className="py-2 px-2 text-right num">{r.founded}</td>
                    <td className="py-2 px-2 text-right num">
                      {r.raises ? <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">{r.raises}</Badge> : "—"}
                    </td>
                    <td className="py-2 px-2 text-right num">
                      {r.loadingQ ? "…" : r.q.price ? `$${r.q.price.toFixed(2)}` : "—"}
                    </td>
                    <td className="py-2 px-2 text-right num">{r.q.dividendYield ? `${Number(r.q.dividendYield).toFixed(2)}%` : "—"}</td>
                    <td className={`py-2 px-2 text-right num font-semibold ${ch == null ? "" : ch >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                      {ch == null ? "—" : `${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%`}
                    </td>
                    <td className="py-2 px-2 text-right num font-bold text-emerald-700 dark:text-emerald-400">
                      {r.loadingH ? "…" : r.h?.totalCagr30 != null ? pct(r.h.totalCagr30, 2) : r.h ? `${pct(r.h.totalCagrFull)} since ${r.h.firstYear}` : "—"}
                    </td>
                    <td className="py-2 px-2 text-right num">{r.loadingH ? "…" : pct(r.h?.totalCagr20)}</td>
                    <td className="py-2 px-2 text-right num">{pct(r.siegel, 2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Ranked by 30-year total return per year (price + dividends reinvested, in USD, from the US parent stock). The 1957-2003 column is the long-run study of the original S&P 500 companies; the S&P 500 itself returned 10.85% per year in that study.
        </p>

        <div className="rounded-xl border-2 border-blue-500/40 bg-blue-50 dark:bg-blue-950/30 p-3 text-sm space-y-1.5" data-testid="box-cdr-explained">
          <div className="flex items-center gap-2 font-bold text-blue-800 dark:text-blue-300">
            <Info className="w-4 h-4" /> What is a CDR? (Canadian Depositary Receipt)
          </div>
          <ul className="list-disc pl-5 space-y-1 text-[13px]">
            <li>A CDR lets you own a fraction of a large US company on the TSX, in Canadian dollars, with a lower price per unit.</li>
            <li>CIBC CDRs are CAD hedged: the currency effect between USD and CAD is mostly removed, so your return follows the US stock in its own currency, minus a small hedging cost.</li>
            <li>Dividends are passed through to you in CAD, after the US withholding tax.</li>
            <li>Taxes: the US withholding tax applies as if you held the shares directly. In an RRSP it is generally exempt; in a TFSA or FHSA about 15% of the US dividend is lost and cannot be recovered. CDRs are eligible in TFSA, RRSP, FHSA and RRIF accounts.</li>
            <li>The returns shown are for the US parent stock in USD. CDR results can differ because of hedging costs and fees.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs flex gap-2" data-testid="box-us-legends-disclaimer">
          <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            For information and education only. This is not financial, tax or investment advice and not a recommendation to buy or sell. Past performance does not guarantee future results. Always do your own research and consult a licensed professional.
          </span>
        </div>

        <div className="text-xs text-muted-foreground">
          <div className="font-semibold mb-1">Sources</div>
          <ul className="space-y-0.5">
            {SOURCES.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}
