import { useEffect, useMemo, useRef, useState } from "react";
import type { StockScreenerRow } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Briefcase,
  Check,
  Download,
  ExternalLink,
  Loader2,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { formatCAD, formatPct } from "@/lib/compounding";
import { getStockQuoteUrl } from "@/lib/quoteLinks";
import { RiskBadge, computeStockRisk } from "@/components/RiskBadge";
import {
  fetchCustomCanadianStock,
  searchCanadianTickers,
  type CanadianSearchSuggestion,
} from "@/lib/customTicker";
import { useToast } from "@/hooks/use-toast";
import { API_BASE } from "@/lib/presence";
import {
  PersonalPortfolioChartBanner,
  type PersonalPortfolioAnalyticsData,
} from "@/components/PersonalPortfolioChartBanner";

export type PortfolioItemStatus = "future" | "owned";

export interface PersonalPortfolioItem {
  id: string;
  symbol: string;
  shortTicker: string;
  name: string;
  status: PortfolioItemStatus;
  amountCad: number;
  targetPrice: number | null;
  note: string;
  addedAt: string;
  // Snapshot of live metrics for custom tickers not in the default universe
  lastPrice?: number | null;
  dividendYieldTTM?: number | null;
  dividendPerShareAnnual?: number | null;
  exDividendDate?: string | null;
  payoutMonths?: string | null;
}

const STORAGE_KEY = "papabinz_personal_portfolio_v1";
const CHANGE_EVENT = "papabinz-personal-portfolio-changed";

export function loadPersonalPortfolio(): PersonalPortfolioItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePersonalPortfolio(items: PersonalPortfolioItem[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: items.length }));
  } catch {
    // ignore storage quota errors
  }
}

export function usePersonalPortfolioCount(): number {
  const [count, setCount] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    return loadPersonalPortfolio().length;
  });

  useEffect(() => {
    const handler = () => setCount(loadPersonalPortfolio().length);
    window.addEventListener(CHANGE_EVENT, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(CHANGE_EVENT, handler);
      window.removeEventListener("storage", handler);
    };
  }, []);

  return count;
}

interface PersonalPortfolioPanelProps {
  stocks: StockScreenerRow[];
  basketSet: Set<string>;
  onAddToBasket: (symbol: string) => void;
  onAddCustomStock?: (stock: StockScreenerRow) => void;
  onClose: () => void;
}

export function PersonalPortfolioPanel({
  stocks,
  basketSet,
  onAddToBasket,
  onAddCustomStock,
  onClose,
}: PersonalPortfolioPanelProps) {
  const { toast } = useToast();
  const [items, setItems] = useState<PersonalPortfolioItem[]>(() => loadPersonalPortfolio());
  const [filter, setFilter] = useState<"all" | "future" | "owned">("all");

  // Add ticker form state
  const [tickerQuery, setTickerQuery] = useState("");
  const [statusInput, setStatusInput] = useState<PortfolioItemStatus>("future");
  const [amountInput, setAmountInput] = useState("");
  const [targetPriceInput, setTargetPriceInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [adding, setAdding] = useState(false);
  const [suggestions, setSuggestions] = useState<CanadianSearchSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Live portfolio analytics & interactive chart state
  const [analytics, setAnalytics] = useState<PersonalPortfolioAnalyticsData | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const holdingsSignature = useMemo(
    () =>
      items
        .map((it) => `${it.symbol}:${it.amountCad}:${it.status}`)
        .sort()
        .join("|"),
    [items]
  );

  useEffect(() => {
    if (items.length === 0) {
      setAnalytics(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setAnalyticsLoading(true);
      try {
        const res = await fetch(`${API_BASE}/api/portfolio-analytics`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            holdings: items.map((it) => ({
              symbol: it.symbol,
              amountCad: it.amountCad,
              status: it.status,
            })),
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as PersonalPortfolioAnalyticsData;
        if (!cancelled) {
          setAnalytics(json);
        }
      } catch {
        // ignore network blip
      } finally {
        if (!cancelled) setAnalyticsLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [holdingsSignature, refreshNonce]);

  const persist = (next: PersonalPortfolioItem[]) => {
    setItems(next);
    savePersonalPortfolio(next);
  };

  // Live autocomplete across built-in stocks and all Canadian TSX/TSXV/NEO/CSE tickers
  useEffect(() => {
    const q = tickerQuery.trim();
    if (!q) {
      setSuggestions([]);
      return;
    }
    const lower = q.toLowerCase();
    const local: CanadianSearchSuggestion[] = stocks
      .filter(
        (s) =>
          s.shortTicker.toLowerCase().includes(lower) ||
          s.symbol.toLowerCase().includes(lower) ||
          s.name.toLowerCase().includes(lower)
      )
      .slice(0, 5)
      .map((s) => ({
        symbol: s.symbol,
        shortTicker: s.shortTicker,
        name: s.name,
        exchange: "TSX",
        fromUniverse: true,
      }));
    setSuggestions(local);

    const timer = window.setTimeout(async () => {
      const remote = await searchCanadianTickers(q);
      const seen = new Set(local.map((m) => m.shortTicker.toUpperCase()));
      const merged = [
        ...local,
        ...remote.filter((r) => !seen.has(r.shortTicker.toUpperCase())),
      ].slice(0, 8);
      setSuggestions(merged);
    }, 220);

    return () => window.clearTimeout(timer);
  }, [tickerQuery, stocks]);

  const handleAddItem = async (overrideTicker?: string) => {
    const raw = (overrideTicker ?? tickerQuery).trim().toUpperCase();
    if (!raw) return;

    setAdding(true);
    setShowSuggestions(false);
    try {
      const cleanShort = raw.replace(/\.(TO|V|NE|CN)$/i, "");
      let matched = stocks.find(
        (s) =>
          s.shortTicker.toUpperCase() === cleanShort ||
          s.symbol.toUpperCase() === raw ||
          s.symbol.toUpperCase() === `${cleanShort}.TO`
      );

      if (!matched) {
        const fetched = await fetchCustomCanadianStock(raw);
        if (fetched) {
          matched = fetched;
          onAddCustomStock?.(fetched);
        }
      }

      const symbol = matched?.symbol ?? (raw.includes(".") ? raw : `${cleanShort}.TO`);
      const shortTicker = matched?.shortTicker ?? cleanShort;
      const name = matched?.name ?? `${shortTicker} (TSX)`;

      const parsedAmount = parseFloat(amountInput.replace(/[^0-9.]/g, ""));
      const amountCad = Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : 0;
      const parsedTarget = parseFloat(targetPriceInput.replace(/[^0-9.]/g, ""));
      const targetPrice =
        Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : null;

      const newItem: PersonalPortfolioItem = {
        id: `${symbol}-${Date.now()}`,
        symbol,
        shortTicker,
        name,
        status: statusInput,
        amountCad,
        targetPrice,
        note: noteInput.trim(),
        addedAt: new Date().toISOString(),
        lastPrice: matched?.price ?? null,
        dividendYieldTTM: matched?.dividendYieldTTM ?? null,
        dividendPerShareAnnual: matched?.dividendPerShareAnnual ?? null,
        exDividendDate: matched?.exDividendDate ?? null,
        payoutMonths: matched?.payoutMonths ?? null,
      };

      const next = [newItem, ...items];
      persist(next);

      setTickerQuery("");
      setAmountInput("");
      setTargetPriceInput("");
      setNoteInput("");

      toast({
        title: `${shortTicker} saved to Personal Portfolio`,
        description:
          statusInput === "future"
            ? "Added to your Future Purchases list in browser memory."
            : "Added to your Owned holdings in browser memory.",
      });
    } finally {
      setAdding(false);
    }
  };

  const updateItem = (id: string, patch: Partial<PersonalPortfolioItem>) => {
    const next = items.map((it) => (it.id === id ? { ...it, ...patch } : it));
    persist(next);
  };

  const removeItem = (id: string) => {
    persist(items.filter((it) => it.id !== id));
  };

  const handleExportBackup = () => {
    const payload = {
      app: "PapaBinZ TSX Legacy Compounders",
      version: 1,
      exportedAt: new Date().toISOString(),
      items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `papabinz-personal-portfolio-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast({
      title: "Portfolio backup exported",
      description: `Downloaded ${items.length} saved ticker${items.length === 1 ? "" : "s"} to a private JSON file on your device.`,
    });
  };

  const handleImportBackup = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
        ? parsed.items
        : [];
      if (rawList.length === 0) {
        toast({
          title: "No tickers found in backup",
          description: "Please select a valid PapaBinZ portfolio backup (.json) file.",
          variant: "destructive",
        });
        return;
      }

      const normalized: PersonalPortfolioItem[] = [];
      for (const raw of rawList as any[]) {
        if (!raw || typeof raw.symbol !== "string" || !raw.symbol.trim()) continue;
        const sym = raw.symbol.trim().toUpperCase();
        const shortTicker =
          typeof raw.shortTicker === "string" && raw.shortTicker.trim()
            ? raw.shortTicker.trim().toUpperCase()
            : sym.replace(/\.(TO|V|NE|CN)$/i, "");
        normalized.push({
          id:
            typeof raw.id === "string" && raw.id.trim()
              ? raw.id
              : `${sym}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol: sym,
          shortTicker,
          name:
            typeof raw.name === "string" && raw.name.trim()
              ? raw.name.trim()
              : `${shortTicker} (TSX)`,
          status: raw.status === "owned" ? "owned" : "future",
          amountCad: Math.max(0, Number(raw.amountCad) || 0),
          targetPrice:
            raw.targetPrice !== null &&
            raw.targetPrice !== undefined &&
            Number.isFinite(Number(raw.targetPrice)) &&
            Number(raw.targetPrice) > 0
              ? Number(raw.targetPrice)
              : null,
          note: typeof raw.note === "string" ? raw.note : "",
          addedAt:
            typeof raw.addedAt === "string" ? raw.addedAt : new Date().toISOString(),
          lastPrice:
            raw.lastPrice !== undefined && Number.isFinite(Number(raw.lastPrice))
              ? Number(raw.lastPrice)
              : null,
          dividendYieldTTM:
            raw.dividendYieldTTM !== undefined &&
            Number.isFinite(Number(raw.dividendYieldTTM))
              ? Number(raw.dividendYieldTTM)
              : null,
          dividendPerShareAnnual:
            raw.dividendPerShareAnnual !== undefined &&
            Number.isFinite(Number(raw.dividendPerShareAnnual))
              ? Number(raw.dividendPerShareAnnual)
              : null,
          exDividendDate:
            typeof raw.exDividendDate === "string" ? raw.exDividendDate : null,
          payoutMonths:
            typeof raw.payoutMonths === "string" ? raw.payoutMonths : null,
        });
      }

      if (normalized.length === 0) {
        toast({
          title: "Invalid backup file",
          description: "No valid Canadian ticker records were found in this file.",
          variant: "destructive",
        });
        return;
      }

      // Merge cleanly by symbol+status (imported values update existing or add new)
      const byKey = new Map<string, PersonalPortfolioItem>();
      for (const existing of items) {
        byKey.set(`${existing.symbol}::${existing.status}`, existing);
      }
      for (const imp of normalized) {
        byKey.set(`${imp.symbol}::${imp.status}`, imp);
      }
      const merged = Array.from(byKey.values());
      persist(merged);

      toast({
        title: "Portfolio backup imported",
        description: `Restored ${normalized.length} ticker${normalized.length === 1 ? "" : "s"} privately into your browser memory (${merged.length} total).`,
      });
    } catch {
      toast({
        title: "Import failed",
        description: "Could not read that file. Please choose a valid .json backup file.",
        variant: "destructive",
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const visibleItems = useMemo(() => {
    if (filter === "all") return items;
    return items.filter((it) => it.status === filter);
  }, [items, filter]);

  // Compute summary totals
  const summary = useMemo(() => {
    let ownedCount = 0;
    let futureCount = 0;
    let ownedTotal = 0;
    let futureTotal = 0;
    let estAnnualDividends = 0;

    for (const it of items) {
      const live = stocks.find(
        (s) => s.symbol === it.symbol || s.shortTicker === it.shortTicker
      );
      const yld = live?.dividendYieldTTM ?? it.dividendYieldTTM ?? 0;
      const amt = Math.max(0, Number(it.amountCad) || 0);
      if (it.status === "owned") {
        ownedCount += 1;
        ownedTotal += amt;
      } else {
        futureCount += 1;
        futureTotal += amt;
      }
      if (yld > 0 && amt > 0) {
        estAnnualDividends += (amt * yld) / 100;
      }
    }

    const combinedTotal = ownedTotal + futureTotal;
    const weightedYield =
      combinedTotal > 0 ? (estAnnualDividends / combinedTotal) * 100 : 0;

    return {
      ownedCount,
      futureCount,
      ownedTotal,
      futureTotal,
      combinedTotal,
      estAnnualDividends,
      estMonthlyDividends: estAnnualDividends / 12,
      weightedYield,
    };
  }, [items, stocks]);

  return (
    <Card
      className="border-2 border-fuchsia-500/45 shadow-md"
      data-testid="panel-personal-portfolio"
    >
      <CardHeader className="pb-3 flex flex-row flex-wrap items-start justify-between gap-2 bg-fuchsia-500/5 border-b">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Briefcase className="w-4 h-4 text-fuchsia-600 dark:text-fuchsia-400" />
            <CardTitle className="text-base">
              Personal Investment Portfolio &amp; Future Purchase Watchlist
            </CardTitle>
            <Badge
              variant="secondary"
              className="text-[10px] gap-1 bg-fuchsia-600/15 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-500/30"
            >
              <Lock className="w-2.5 h-2.5" />
              Saved privately in your browser memory
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Add, track, and follow your Canadian stocks and ETFs in one spot — save tickers you already own or plan to purchase in the future with your exact dollar targets and personal notes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void handleImportBackup(e.target.files?.[0] ?? null)}
            data-testid="input-portfolio-import-file"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExportBackup}
            disabled={items.length === 0}
            className="h-7 px-2.5 text-xs gap-1 border-fuchsia-500/35 hover:bg-fuchsia-500/10"
            data-testid="btn-portfolio-export"
            title="Download a private JSON backup file of your personal portfolio"
          >
            <Download className="w-3.5 h-3.5 text-fuchsia-600 dark:text-fuchsia-400" />
            <span>Export Backup</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            className="h-7 px-2.5 text-xs gap-1 border-emerald-500/35 hover:bg-emerald-500/10"
            data-testid="btn-portfolio-import"
            title="Restore your personal portfolio from a saved JSON backup file"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Import Backup</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={onClose}
            className="h-7 px-2 text-xs gap-1 shrink-0"
            data-testid="btn-close-quick-panel"
          >
            <X className="w-3.5 h-3.5" /> Close
          </Button>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {/* Live Personal Portfolio Overview & Interactive Chart (TSX Banner Style) */}
        {items.length > 0 && (
          <PersonalPortfolioChartBanner
            analytics={analytics}
            loading={analyticsLoading}
            tickerCount={items.length}
            ownedCount={summary.ownedCount}
            fallbackTotalValue={
              summary.ownedTotal > 0 ? summary.ownedTotal : summary.combinedTotal
            }
            onRefresh={() => setRefreshNonce((n) => n + 1)}
          />
        )}

        {/* Add Ticker Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAddItem();
          }}
          className="rounded-lg border bg-muted/20 p-3 space-y-2.5"
          data-testid="personal-portfolio-add-form"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start">
            {/* Ticker Search Input */}
            <div className="sm:col-span-4 relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5 pointer-events-none" />
              <Input
                type="text"
                value={tickerQuery}
                onChange={(e) => {
                  setTickerQuery(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                placeholder="Ticker or company (e.g. RY, ENB, ZEB, HHIC...)"
                className="pl-8 h-9 text-xs"
                data-testid="input-portfolio-ticker"
              />
              {showSuggestions && suggestions.length > 0 && (
                <div className="absolute z-30 left-0 right-0 mt-1 rounded-lg border bg-popover shadow-lg overflow-hidden max-h-56 overflow-y-auto">
                  {suggestions.map((m) => (
                    <button
                      key={`${m.symbol}-${m.shortTicker}`}
                      type="button"
                      onClick={() => {
                        setTickerQuery(m.shortTicker);
                        setShowSuggestions(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-accent flex items-center justify-between gap-2 border-b last:border-b-0"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="num font-bold px-1.5 py-0.5 rounded bg-fuchsia-600/15 text-fuchsia-700 dark:text-fuchsia-300 shrink-0">
                          {m.shortTicker}
                        </span>
                        <span className="truncate font-medium">{m.name}</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {m.exchange}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Status Selector */}
            <div className="sm:col-span-3 flex rounded-md border bg-background p-0.5 h-9">
              <button
                type="button"
                onClick={() => setStatusInput("future")}
                data-testid="btn-portfolio-status-future"
                className={`flex-1 text-xs font-semibold rounded transition-colors ${
                  statusInput === "future"
                    ? "bg-amber-600 text-white"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Future Purchase
              </button>
              <button
                type="button"
                onClick={() => setStatusInput("owned")}
                data-testid="btn-portfolio-status-owned"
                className={`flex-1 text-xs font-semibold rounded transition-colors ${
                  statusInput === "owned"
                    ? "bg-emerald-600 text-white"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Owned
              </button>
            </div>

            {/* Dollar Amount */}
            <div className="sm:col-span-2 relative">
              <span className="text-xs font-semibold text-muted-foreground absolute left-2.5 top-2.5">
                $
              </span>
              <Input
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9.]/g, ""))}
                placeholder="Amount CAD"
                className="pl-6 h-9 text-xs num"
                data-testid="input-portfolio-amount"
              />
            </div>

            {/* Target Buy Price */}
            <div className="sm:col-span-3 flex items-center gap-2">
              <div className="relative flex-1">
                <span className="text-[11px] font-medium text-muted-foreground absolute left-2 top-2.5">
                  Target $
                </span>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={targetPriceInput}
                  onChange={(e) =>
                    setTargetPriceInput(e.target.value.replace(/[^0-9.]/g, ""))
                  }
                  placeholder="Optional"
                  className="pl-14 h-9 text-xs num"
                  data-testid="input-portfolio-target"
                />
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={adding || !tickerQuery.trim()}
                className="h-9 px-3 bg-fuchsia-600 hover:bg-fuchsia-700 text-white border-0 gap-1 shrink-0"
                data-testid="btn-portfolio-add"
              >
                {adding ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Save</span>
              </Button>
            </div>
          </div>

          <Input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Optional personal note (e.g., Buy on 7th in TFSA, wait for dip, add $500 next month...)"
            className="h-8 text-xs"
            data-testid="input-portfolio-note"
          />
        </form>

        {/* Portfolio Summary Totals */}
        {items.length > 0 && (
          <div
            className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 rounded-lg border bg-card p-3"
            data-testid="personal-portfolio-totals"
          >
            <div>
              <div className="text-[11px] text-muted-foreground">Saved Tickers</div>
              <div className="num text-sm font-bold">
                {items.length}{" "}
                <span className="text-[11px] font-normal text-muted-foreground">
                  ({summary.ownedCount} owned · {summary.futureCount} future)
                </span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Owned Total</div>
              <div className="num text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {formatCAD(summary.ownedTotal, 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Future Purchases</div>
              <div className="num text-sm font-bold text-amber-600 dark:text-amber-400">
                {formatCAD(summary.futureTotal, 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Combined Total</div>
              <div className="num text-sm font-bold">
                {formatCAD(summary.combinedTotal, 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Est. Dividends</div>
              <div className="num text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {formatCAD(summary.estAnnualDividends, 0)}/yr
                <span className="text-[11px] font-normal text-muted-foreground ml-1">
                  ({formatCAD(summary.estMonthlyDividends, 0)}/mo)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                filter === "all"
                  ? "bg-fuchsia-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter("future")}
              className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                filter === "future"
                  ? "bg-amber-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Future Purchases ({summary.futureCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter("owned")}
              className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                filter === "owned"
                  ? "bg-emerald-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Owned ({summary.ownedCount})
            </button>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Click any dollar amount, target price, status, or note below to update instantly.
          </span>
        </div>

        {/* Saved Items List */}
        {visibleItems.length === 0 ? (
          <div className="rounded-lg border border-dashed py-8 px-4 text-center text-xs text-muted-foreground">
            {items.length === 0
              ? "Your Personal Investment Portfolio is empty. Enter any Canadian stock or ETF ticker above to save it in memory for tracking or future purchase."
              : "No tickers match this filter. Switch to All or add a new ticker above."}
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleItems.map((it) => {
              const live = stocks.find(
                (s) => s.symbol === it.symbol || s.shortTicker === it.shortTicker
              );
              const liveQuote = analytics?.quotes?.[it.symbol.toUpperCase()];
              const price = liveQuote?.price ?? live?.price ?? it.lastPrice ?? null;
              const dayPct =
                liveQuote?.changesPercentage ?? live?.changesPercentage ?? null;
              const yld = live?.dividendYieldTTM ?? it.dividendYieldTTM ?? null;
              const exDiv = live?.exDividendDate ?? it.exDividendDate ?? null;
              const payoutMonths = live?.payoutMonths ?? it.payoutMonths ?? null;
              const inBasket = basketSet.has(it.symbol);
              const estAnnual =
                yld && it.amountCad > 0 ? (it.amountCad * yld) / 100 : null;

              return (
                <div
                  key={it.id}
                  className="rounded-lg border bg-card p-3 space-y-2"
                  data-testid={`portfolio-item-${it.shortTicker}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <a
                        href={getStockQuoteUrl(it.shortTicker)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open ${it.shortTicker} on TMX Money`}
                        className="inline-flex items-center gap-1 num text-xs font-bold px-2 py-0.5 rounded bg-fuchsia-600/15 text-fuchsia-700 dark:text-fuchsia-300 hover:bg-fuchsia-600 hover:text-white transition-colors"
                      >
                        <span>{it.shortTicker}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                      <span className="text-sm font-semibold truncate">{it.name}</span>
                      {live && <RiskBadge risk={computeStockRisk(live)} compact />}
                      <button
                        type="button"
                        onClick={() =>
                          updateItem(it.id, {
                            status: it.status === "owned" ? "future" : "owned",
                          })
                        }
                        title="Click to switch between Owned and Future Purchase"
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
                          it.status === "owned"
                            ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35"
                        }`}
                      >
                        {it.status === "owned" ? "Owned" : "Future Purchase"}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant={inBasket ? "secondary" : "outline"}
                        className="h-7 px-2 text-xs gap-1"
                        onClick={() => onAddToBasket(it.symbol)}
                        disabled={inBasket}
                      >
                        {inBasket ? (
                          <>
                            <Check className="w-3 h-3" /> In Basket
                          </>
                        ) : (
                          <>
                            <Plus className="w-3 h-3" /> Basket
                          </>
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => removeItem(it.id)}
                        aria-label={`Remove ${it.shortTicker}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Live market metrics row */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Live Price:{" "}
                      <strong className="num text-foreground">
                        {price !== null ? formatCAD(price) : "—"}
                      </strong>
                      {dayPct !== null && (
                        <span
                          className={`num font-semibold ml-1.5 ${
                            dayPct >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          ({dayPct >= 0 ? "+" : ""}
                          {dayPct.toFixed(2)}%)
                        </span>
                      )}
                    </span>
                    <span>
                      Yield:{" "}
                      <strong className="num text-emerald-600 dark:text-emerald-400">
                        {yld !== null ? formatPct(yld) : "—"}
                      </strong>
                    </span>
                    {exDiv && (
                      <span>
                        Ex-Div: <strong className="num text-foreground">{exDiv}</strong>
                      </span>
                    )}
                    {payoutMonths && (
                      <span>
                        Pays: <strong className="text-foreground">{payoutMonths}</strong>
                      </span>
                    )}
                    {estAnnual !== null && (
                      <span>
                        Est. Div:{" "}
                        <strong className="num text-emerald-600 dark:text-emerald-400">
                          {formatCAD(estAnnual, 0)}/yr
                        </strong>
                      </span>
                    )}
                  </div>

                  {/* Inline Editable Amount, Target Price & Note */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                    <div className="sm:col-span-3 flex items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground shrink-0">
                        Amount $
                      </span>
                      <Input
                        type="text"
                        inputMode="decimal"
                        value={it.amountCad ? String(it.amountCad) : ""}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value.replace(/[^0-9.]/g, ""));
                          updateItem(it.id, {
                            amountCad: Number.isFinite(v) && v >= 0 ? v : 0,
                          });
                        }}
                        placeholder="0"
                        className="h-7 text-xs num text-right"
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground shrink-0">
                        Target $
                      </span>
                      <Input
                        type="text"
                        inputMode="decimal"
                        value={it.targetPrice !== null ? String(it.targetPrice) : ""}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9.]/g, "");
                          if (!raw) {
                            updateItem(it.id, { targetPrice: null });
                          } else {
                            const v = parseFloat(raw);
                            updateItem(it.id, {
                              targetPrice: Number.isFinite(v) && v > 0 ? v : null,
                            });
                          }
                        }}
                        placeholder="Optional"
                        className="h-7 text-xs num text-right"
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <Input
                        type="text"
                        value={it.note}
                        onChange={(e) => updateItem(it.id, { note: e.target.value })}
                        placeholder="Add personal note..."
                        className="h-7 text-xs"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
