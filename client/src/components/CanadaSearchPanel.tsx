import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCAD, formatPct, formatShortDate } from "@/lib/compounding";
import { Search, ExternalLink, X, Loader2, TrendingUp } from "lucide-react";

interface CanadianSearchResult {
  symbol: string;
  tmxSymbol: string;
  name: string;
  exchange: string;
  quoteType: string;
  sector?: string;
  tmxUrl: string;
}

interface CanadianLiveQuote {
  symbol: string;
  tmxSymbol: string;
  name: string;
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
  marketCap: number | null;
  peRatio: number | null;
  dividendYield: number | null;
  dividendAmount: number | null;
  dividendCurrency: string | null;
  exDividendDate: string | null;
  dividendPayDate: string | null;
  yearHigh: number | null;
  yearLow: number | null;
  tmxUrl: string;
  fetchedAt: string;
  exchange?: string;
  currency?: string;
}

function fmtMoney(v: number, cur?: string): string {
  if (!cur || cur === "CAD") return formatCAD(v, 2);
  return `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2 }).format(v)} ${cur}`;
}

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

const QUICK_EXAMPLES = [
  "SHOP",
  "RY",
  "DOL",
  "CSU",
  "AC",
  "BBD.B",
  "ATD",
  "HHIC",
  "XEQT",
  "AAPL",
  "KO",
  "MSFT",
  "MC.PA",
  "VOD.L",
];

function formatCompactCap(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "—";
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
  return formatCAD(val, 0);
}

interface CanadaSearchPanelProps {
  onClose: () => void;
}

export function CanadaSearchPanel({ onClose }: CanadaSearchPanelProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CanadianSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedQuote, setSelectedQuote] = useState<CanadianLiveQuote | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const fetchLiveQuote = async (symbolOrTmx: string) => {
    setLoadingQuote(true);
    setQuoteError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/canadian-quote/${encodeURIComponent(symbolOrTmx)}`
      );
      if (!res.ok) {
        setSelectedQuote(null);
        setQuoteError(`Live quote not found for ${symbolOrTmx}.`);
      } else {
        const data = (await res.json()) as CanadianLiveQuote;
        setSelectedQuote(data);
      }
    } catch {
      setSelectedQuote(null);
      setQuoteError("Connection error while loading live quote.");
    } finally {
      setLoadingQuote(false);
    }
  };

  const runSearch = async (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setQuery(clean);
    setSearching(true);
    setHasSearched(true);
    setQuoteError(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/canadian-search?q=${encodeURIComponent(clean)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { results: CanadianSearchResult[] };
        const list = data.results ?? [];
        setResults(list);
        if (list.length > 0) {
          void fetchLiveQuote(list[0].tmxSymbol);
        } else {
          setSelectedQuote(null);
        }
      } else {
        setResults([]);
      }
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  return (
    <Card
      className="border-2 border-red-600/60 bg-card shadow-md overflow-hidden"
      data-testid="panel-canada-search"
    >
      <div className="bg-red-600/10 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
            <svg
              viewBox="0 0 64 64"
              className="w-4 h-4 text-red-600 shrink-0"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M32 3l4.6 12.6 8.3-4.3-2.5 11.7 11.9-2.8-5.4 9.7 9.1 4.1-13.2 6.8 2.4 7.7-12.7-2.7.5 15.2h-6l.5-15.2-12.7 2.7 2.4-7.7L6 34l9.1-4.1-5.4-9.7 11.9 2.8-2.5-11.7 8.3 4.3L32 3z" />
            </svg>
            <span>Universal Search — Stocks &amp; ETFs (TSX, TSXV, NYSE, NASDAQ, EPA, LSE)</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Type the ticker or name of any stock or ETF listed on TSX, TSXV, NYSE, NASDAQ, Euronext Paris (EPA) or London (LSE) to view its live quote in its own currency. For informational purposes only.
          </p>
        </div>
        <Button
          size="sm"
          className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
          onClick={onClose}
          data-testid="btn-close-canada-search"
        >
          <X className="w-3.5 h-3.5" />
          <span>Close</span>
        </Button>
      </div>

      <CardContent className="p-4 space-y-4">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Any stock or ETF on TSX, TSXV, NYSE, NASDAQ, EPA or LSE (e.g. RY, AAPL, KO, MC.PA, VOD.L, Apple...)"
              className="pl-9 h-10 text-sm"
              data-testid="input-canada-search"
            />
          </div>
          <Button
            type="submit"
            disabled={searching || !query.trim()}
            className="h-10 px-5 text-sm font-semibold bg-red-600 hover:bg-red-700 text-white border-0 gap-1.5 shrink-0"
            data-testid="btn-submit-canada-search"
          >
            {searching ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>Search</span>
          </Button>
        </form>

        {/* Quick-click Canadian stock & ETF examples */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground mr-1">Quick examples:</span>
          {QUICK_EXAMPLES.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => void runSearch(sym)}
              className="px-2.5 py-1 text-xs font-mono font-semibold rounded-full border border-red-500/30 bg-red-500/5 hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
              data-testid={`quick-canada-${sym}`}
            >
              {sym}
            </button>
          ))}
        </div>

        {/* Live TMX Money Quote Spotlight Card */}
        {loadingQuote && (
          <div className="rounded-xl border p-4 flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-red-600" />
            <span>Loading live quote from TMX Money...</span>
          </div>
        )}

        {quoteError && !loadingQuote && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            {quoteError}
          </div>
        )}

        {selectedQuote && !loadingQuote && (
          <div
            className="rounded-xl border-2 border-red-600/35 bg-red-50/40 dark:bg-red-950/20 p-4 space-y-3"
            data-testid="canada-live-quote-card"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className="bg-red-600 text-white border-0 font-mono text-xs font-bold">
                    {selectedQuote.tmxSymbol} · {(selectedQuote.exchange ?? "TSX").replace("Euronext Paris (EPA)", "EPA").replace("London (LSE)", "LSE")}
                  </Badge>
                  <span className="font-bold text-base sm:text-lg">{selectedQuote.name}</span>
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  {selectedQuote.exchange ? `${selectedQuote.exchange} · ${selectedQuote.currency ?? "CAD"}` : "TSX · CAD"} · Live quote ·{" "}
                  {selectedQuote.exDividendDate
                    ? `Ex-Dividend: ${formatShortDate(selectedQuote.exDividendDate)}`
                    : "Real-time data"}
                  {selectedQuote.dividendPayDate
                    ? ` · Pay Date: ${formatShortDate(selectedQuote.dividendPayDate)}`
                    : ""}
                </div>
              </div>
              <div className="text-right">
                <div className="num text-2xl font-bold">
                  {selectedQuote.price !== null ? fmtMoney(selectedQuote.price, selectedQuote.currency) : "—"}
                </div>
                <div
                  className={`num text-xs font-semibold ${
                    (selectedQuote.changesPercentage ?? 0) >= 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {selectedQuote.change !== null
                    ? `${selectedQuote.change >= 0 ? "+" : ""}${selectedQuote.change.toFixed(2)} `
                    : ""}
                  ({formatPct(selectedQuote.changesPercentage, true)})
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-lg bg-card border px-2.5 py-2">
                <div className="text-muted-foreground">Dividend Yield</div>
                <div className="num font-bold mt-0.5 text-emerald-700 dark:text-emerald-400">
                  {selectedQuote.dividendYield !== null
                    ? `${selectedQuote.dividendYield.toFixed(2)}%`
                    : "—"}
                </div>
              </div>
              <div className="rounded-lg bg-card border px-2.5 py-2">
                <div className="text-muted-foreground">52-Week Range</div>
                <div className="num font-bold mt-0.5">
                  {selectedQuote.yearLow !== null && selectedQuote.yearHigh !== null
                    ? `${fmtMoney(selectedQuote.yearLow, selectedQuote.currency)} – ${fmtMoney(selectedQuote.yearHigh, selectedQuote.currency)}`
                    : "—"}
                </div>
              </div>
              <div className="rounded-lg bg-card border px-2.5 py-2">
                <div className="text-muted-foreground">P/E Ratio</div>
                <div className="num font-bold mt-0.5">
                  {selectedQuote.peRatio !== null ? selectedQuote.peRatio.toFixed(1) : "—"}
                </div>
              </div>
              <div className="rounded-lg bg-card border px-2.5 py-2">
                <div className="text-muted-foreground">Market Cap</div>
                <div className="num font-bold mt-0.5">
                  {formatCompactCap(selectedQuote.marketCap)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={selectedQuote.tmxUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-sm transition-colors"
                data-testid="btn-open-tmx-live-quote"
              >
                <span>Open {selectedQuote.tmxSymbol} on {/finance\.yahoo\.com/.test(selectedQuote.tmxUrl) ? "Yahoo Finance" : "TMX Money"}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}

        {/* Search Results Table */}
        {hasSearched && !searching && results.length === 0 && (
          <div className="rounded-lg border p-4 text-center text-xs text-muted-foreground">
            No securities found for &ldquo;{query}&rdquo;. Try a symbol (e.g. RY, SHOP, AAPL, KO, MC.PA, VOD.L) or company name.
          </div>
        )}

        {results.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left py-2 px-3 font-medium">Ticker</th>
                  <th className="text-left py-2 px-3 font-medium">Company / ETF</th>
                  <th className="text-left py-2 px-3 font-medium">Exchange</th>
                  <th className="text-right py-2 px-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {results.map((item) => (
                  <tr
                    key={`${item.symbol}-${item.exchange}`}
                    className="hover:bg-muted/30 transition-colors"
                    data-testid={`row-canada-search-${item.tmxSymbol}`}
                  >
                    <td className="py-2.5 px-3">
                      <a
                        href={item.tmxUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono font-bold text-xs px-2 py-1 rounded bg-red-600/10 text-red-700 dark:text-red-400 hover:bg-red-600 hover:text-white inline-flex items-center gap-1 transition-colors"
                      >
                        <span>{item.tmxSymbol}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-2.5 px-3">
                      <a
                        href={item.tmxUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium hover:text-primary hover:underline block"
                      >
                        {item.name}
                      </a>
                      {item.sector && (
                        <div className="text-[11px] text-muted-foreground">{item.sector}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <Badge variant="outline" className="text-[11px]">
                        {item.exchange}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          className="h-8 px-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white border-0 gap-1"
                          onClick={() => void fetchLiveQuote(item.tmxSymbol)}
                        >
                          <TrendingUp className="w-3.5 h-3.5" />
                          <span>Live Quote</span>
                        </Button>
                        <a
                          href={item.tmxUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border text-xs font-semibold hover:bg-muted transition-colors"
                        >
                          <span>{/finance\.yahoo\.com/.test(item.tmxUrl) ? "Yahoo" : "TMX"}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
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
