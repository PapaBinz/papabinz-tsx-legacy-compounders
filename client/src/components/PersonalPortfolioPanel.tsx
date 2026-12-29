import { useEffect, useMemo, useRef, useState } from "react";
import type { StockScreenerRow } from "@shared/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PortfolioMoodFace } from "@/components/MarketThermometer";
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
import { PortfolioAllocationChart } from "@/components/PortfolioAllocationChart";
import { computePortfolioAnalytics, fetchPortfolioPrices } from "@/lib/portfolioAnalytics";
import { ScreenshotImportDialog } from "@/components/ScreenshotImportDialog";
import { Camera } from "lucide-react";
import { HouseholdSyncButton } from "@/components/HouseholdSyncButton";
import { WealthsimpleCsvDialog, type CsvImportGroup } from "@/components/WealthsimpleCsvDialog";
import { FileSpreadsheet } from "lucide-react";
import { SYNC_EVENT } from "@/lib/householdSync";
import { LIVE_PRICES_EVENT, holdingValue, isCadListing, isPriceWindow, parseShares, rememberPrices, withLiveValue } from "@/lib/livePortfolio";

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
  // Share count: when set on an owned holding, its value follows the live price
  shares?: number | null;
  sharePriceRef?: number | null;
  // Snapshot of live metrics for custom tickers not in the default universe
  lastPrice?: number | null;
  dividendYieldTTM?: number | null;
  dividendPerShareAnnual?: number | null;
  exDividendDate?: string | null;
  payoutMonths?: string | null;
}

const STORAGE_KEY = "papabinz_personal_portfolio_v1";
const BACKUP_KEY = "papabinz_personal_portfolio_backup_v1";
const CHANGE_EVENT = "papabinz-personal-portfolio-changed";

/** Saved holdings with their current market value (shares x live price) when a share count is known. */
export function loadPersonalPortfolio(): PersonalPortfolioItem[] {
  return loadSavedPortfolio().map(withLiveValue);
}

function loadSavedPortfolio(): PersonalPortfolioItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const usable = parsed.map(repairHolding).filter((it): it is PersonalPortfolioItem => it !== null);
    if (usable.length !== parsed.length) {
      // Keep the original aside so nothing the visitor entered is lost.
      try {
        if (!window.localStorage.getItem(BACKUP_KEY)) window.localStorage.setItem(BACKUP_KEY, raw);
      } catch { /* storage full */ }
    }
    return usable;
  } catch {
    return [];
  }
}

/** One damaged saved holding must never stop the whole app from opening. */
function repairHolding(it: any, i: number): PersonalPortfolioItem | null {
  if (!it || typeof it !== "object") return null;
  const ticker = [it.shortTicker, it.symbol].find((v) => typeof v === "string" && v.trim());
  if (!ticker) return null;
  const text = (v: unknown, fallback: string) => (typeof v === "string" && v ? v : fallback);
  return {
    ...it,
    id: text(it.id, `${ticker}-${i}`),
    symbol: text(it.symbol, ticker),
    shortTicker: text(it.shortTicker, ticker.replace(/\.TO$/i, "")),
    name: text(it.name, ticker),
    note: typeof it.note === "string" ? it.note : "",
    shares: Number(it.shares) > 0 ? Number(it.shares) : null,
    sharePriceRef: Number(it.sharePriceRef) > 0 ? Number(it.sharePriceRef) : null,
  };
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
  externalRefreshNonce?: number;
}

export function PersonalPortfolioPanel({
  stocks,
  basketSet,
  onAddToBasket,
  onAddCustomStock,
  onClose,
  externalRefreshNonce = 0,
}: PersonalPortfolioPanelProps) {
  const { toast } = useToast();
  const [savedItems, setItems] = useState<PersonalPortfolioItem[]>(() => loadSavedPortfolio());
  const [priceTick, setPriceTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => savedItems.map(withLiveValue), [savedItems, priceTick]);
  useEffect(() => {
    const h = () => setPriceTick((n) => n + 1);
    window.addEventListener(LIVE_PRICES_EVENT, h);
    return () => window.removeEventListener(LIVE_PRICES_EVENT, h);
  }, []);
  const [filter, setFilter] = useState<"all" | "future" | "owned">("all");
  // Reload when the other phone's changes arrive through household sync
  useEffect(() => {
    const h = () => setItems(loadSavedPortfolio());
    window.addEventListener(SYNC_EVENT, h);
    return () => window.removeEventListener(SYNC_EVENT, h);
  }, []);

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

  // Detect separate portfolios from optional notes (private to this browser)
  const { pierreItems, floraItems, otherItems, isSplitMode } = useMemo(() => {
    const pierre: PersonalPortfolioItem[] = [];
    const flora: PersonalPortfolioItem[] = [];
    const other: PersonalPortfolioItem[] = [];
    for (const it of items) {
      const n = (it.note || "").toLowerCase();
      if (/\bpierre\b/.test(n)) {
        pierre.push(it);
      } else if (/\bflora\b/.test(n)) {
        flora.push(it);
      } else {
        other.push(it);
      }
    }
    return {
      pierreItems: pierre,
      floraItems: flora,
      otherItems: other,
      isSplitMode: pierre.length > 0 && flora.length > 0,
    };
  }, [items]);

  const computeGroupStats = (group: PersonalPortfolioItem[]) => {
    let ownedCount = 0;
    let futureCount = 0;
    let ownedTotal = 0;
    let futureTotal = 0;
    let estAnnualDividends = 0;
    for (const it of group) {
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
    return {
      ownedCount,
      futureCount,
      ownedTotal,
      futureTotal,
      combinedTotal: ownedTotal + futureTotal,
      estAnnualDividends,
      estMonthlyDividends: estAnnualDividends / 12,
    };
  };

  const pierreStats = useMemo(
    () => computeGroupStats(pierreItems),
    [pierreItems, stocks]
  );
  const floraStats = useMemo(
    () => computeGroupStats(floraItems),
    [floraItems, stocks]
  );

  // Live portfolio analytics & interactive chart state
  const [analytics, setAnalytics] = useState<PersonalPortfolioAnalyticsData | null>(null);
  const [pierreAnalytics, setPierreAnalytics] =
    useState<PersonalPortfolioAnalyticsData | null>(null);
  const [floraAnalytics, setFloraAnalytics] =
    useState<PersonalPortfolioAnalyticsData | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [marketOpenNow, setMarketOpenNow] = useState<boolean>(() => {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Toronto",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).formatToParts(new Date());
      const wd = parts.find((p) => p.type === "weekday")?.value ?? "";
      const hr = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
      const min = parseInt(parts.find((p) => p.type === "minute")?.value ?? "0", 10);
      if (wd === "Sat" || wd === "Sun") return false;
      const mins = hr * 60 + min;
      return mins >= 9 * 60 + 30 && mins <= 16 * 60 + 5;
    } catch {
      return false;
    }
  });

  // Automatic 1-minute background refresh during TSX market hours (Mon-Fri, 9:30 AM - 4:05 PM ET)
  useEffect(() => {
    const checkMarketOpen = () => {
      try {
        const parts = new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/Toronto",
          weekday: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).formatToParts(new Date());
        const wd = parts.find((p) => p.type === "weekday")?.value ?? "";
        const hr = parseInt(parts.find((p) => p.type === "hour")?.value ?? "0", 10);
        const min = parseInt(parts.find((p) => p.type === "minute")?.value ?? "0", 10);
        if (wd === "Sat" || wd === "Sun") return false;
        const mins = hr * 60 + min;
        return mins >= 9 * 60 + 30 && mins <= 16 * 60 + 5;
      } catch {
        return false;
      }
    };

    const interval = window.setInterval(() => {
      const open = checkMarketOpen();
      setMarketOpenNow(open);
      if (isPriceWindow() && document.visibilityState === "visible" && items.length > 0) {
        setRefreshNonce((n) => n + 1);
      }
    }, 60_000);

    // Phones pause timers in the background: refresh as soon as the app is back on screen.
    const onVisible = () => {
      if (document.visibilityState === "visible" && items.length > 0) setRefreshNonce((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [items.length]);

  const holdingsSignature = useMemo(
    () =>
      items
        .map((it) => `${it.symbol}:${it.shares ? `${it.shares}sh${it.sharePriceRef ?? ""}` : it.amountCad}:${it.status}:${(it.note || "").trim().toLowerCase()}`)
        .sort()
        .join("|"),
    [items]
  );

  useEffect(() => {
    if (items.length === 0) {
      setAnalytics(null);
      setPierreAnalytics(null);
      setFloraAnalytics(null);
      return;
    }
    let cancelled = false;
    const fetchAnalyticsFor = async (
      list: PersonalPortfolioItem[]
    ): Promise<PersonalPortfolioAnalyticsData | null> => {
      if (list.length === 0) return null;
      // Only ticker symbols go to the server (public prices). Dollar amounts stay on this device.
      const prices = await fetchPortfolioPrices(list.map((it) => it.symbol));
      if (!prices) return null;
      rememberPrices(prices);
      return computePortfolioAnalytics(
        list.map((it) => ({
          symbol: it.symbol,
          amountCad: holdingValue(it, prices[it.symbol.trim().toUpperCase()]?.quote?.price).value,
          status: it.status,
        })),
        prices
      );
    };

    const timer = window.setTimeout(async () => {
      setAnalyticsLoading(true);
      try {
        if (isSplitMode) {
          const [pRes, fRes] = await Promise.all([
            fetchAnalyticsFor(pierreItems),
            fetchAnalyticsFor(floraItems),
          ]);
          if (!cancelled) {
            setPierreAnalytics(pRes);
            setFloraAnalytics(fRes);
            setAnalytics(null);
            setLastUpdatedAt(
              new Date().toLocaleTimeString("en-CA", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })
            );
          }
        } else {
          const combined = await fetchAnalyticsFor(items);
          if (!cancelled) {
            setAnalytics(combined);
            setPierreAnalytics(null);
            setFloraAnalytics(null);
            setLastUpdatedAt(
              new Date().toLocaleTimeString("en-CA", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })
            );
          }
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
  }, [holdingsSignature, isSplitMode, refreshNonce, externalRefreshNonce]);

  // Unified live quotes map for individual ticker cards
  const liveQuotesMap = useMemo(() => {
    return {
      ...(analytics?.quotes ?? {}),
      ...(pierreAnalytics?.quotes ?? {}),
      ...(floraAnalytics?.quotes ?? {}),
    };
  }, [analytics, pierreAnalytics, floraAnalytics]);

  const persist = (next: PersonalPortfolioItem[]) => {
    setItems(next);
    savePersonalPortfolio(next);
  };

  const [shotOpen, setShotOpen] = useState(false);
  const ownedTickers = useMemo(() => new Set(items.map((it) => it.shortTicker.toUpperCase())), [items]);

  /** Save holdings read from a screenshot: update existing tickers, add new ones as Owned. */
  const handleScreenshotImport = async (rows: { ticker: string; amountCad: number }[], note: string) => {
    let next = [...items];
    let added = 0;
    let updated = 0;
    let unlinked = 0;
    for (const { ticker, amountCad } of rows) {
      const clean = ticker.replace(/\.(TO|V|NE|CN)$/i, "");
      const idx = next.findIndex((it) => it.shortTicker.toUpperCase() === clean);
      if (idx >= 0) {
        // Same value as shares x price (within 2%): keep following. Otherwise the share count is out of date.
        const old = next[idx];
        const same = !!old.shares && amountCad > 0 && Math.abs(old.amountCad / amountCad - 1) <= 0.02;
        if (old.shares && !same) unlinked++;
        next[idx] = {
          ...old,
          status: "owned",
          amountCad,
          note: note || old.note,
          shares: same ? old.shares : null,
          sharePriceRef: same ? old.sharePriceRef : null,
        };
        updated++;
        continue;
      }
      let matched = stocks.find(
        (st) => st.shortTicker.toUpperCase() === clean || st.symbol.toUpperCase() === `${clean}.TO`
      );
      if (!matched) {
        try {
          const fetched = await fetchCustomCanadianStock(clean);
          if (fetched) {
            matched = fetched;
            onAddCustomStock?.(fetched);
          }
        } catch {
          /* unknown ticker: keep it with basic info */
        }
      }
      const symbol = matched?.symbol ?? `${clean}.TO`;
      next = [
        {
          id: `${symbol}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          shortTicker: matched?.shortTicker ?? clean,
          name: matched?.name ?? `${clean} (TSX)`,
          status: "owned",
          amountCad,
          targetPrice: null,
          note,
          addedAt: new Date().toISOString(),
          lastPrice: matched?.price ?? null,
          dividendYieldTTM: matched?.dividendYieldTTM ?? null,
          dividendPerShareAnnual: matched?.dividendPerShareAnnual ?? null,
          exDividendDate: matched?.exDividendDate ?? null,
          payoutMonths: matched?.payoutMonths ?? null,
        },
        ...next,
      ];
      added++;
    }
    persist(next);
    toast({
      title: "Screenshot import saved",
      description: `${added} added, ${updated} updated in your Owned holdings (saved privately in this browser).${
        unlinked ? ` ${unlinked} changed by more than 2%: enter the new number of shares to follow the market again.` : ""
      }`,
    });
  };

  // ---- Wealthsimple holdings report (CSV) import ----
  const [csvOpen, setCsvOpen] = useState(false);
  const ownerOf = (it: PersonalPortfolioItem): "Pierre" | "Flora" | "" => {
    const n = (it.note || "").toLowerCase();
    if (/\bpierre\b/.test(n)) return "Pierre";
    if (/\bflora\b/.test(n)) return "Flora";
    return "";
  };
  const missingFor = (list: PersonalPortfolioItem[], groups: CsvImportGroup[]) => {
    const owners = new Set(groups.map((g) => g.owner));
    return list.filter((it) => {
      if (it.status !== "owned") return false;
      const o = ownerOf(it);
      if (!owners.has(o)) return false;
      const g = groups.find((x) => x.owner === o)!;
      return !g.rows.some((r) => r.ticker.toUpperCase() === it.shortTicker.toUpperCase());
    });
  };
  const handleCsvImport = async (groups: CsvImportGroup[], removeMissing: boolean, clearOther: boolean) => {
    let next = [...items];
    let added = 0;
    let updated = 0;
    let removed = 0;
    if (clearOther) {
      const before = next.length;
      next = next.filter((it) => !(it.status === "owned" && ownerOf(it) === ""));
      removed += before - next.length;
    }
    if (removeMissing) {
      const gone = new Set(missingFor(next, groups).map((it) => it.id));
      removed += gone.size;
      next = next.filter((it) => !gone.has(it.id));
    }
    for (const g of groups) {
      for (const row of g.rows) {
        const clean = row.ticker.toUpperCase();
        const idx = next.findIndex((it) => it.shortTicker.toUpperCase() === clean && ownerOf(it) === g.owner);
        if (idx >= 0) {
          next[idx] = {
            ...next[idx],
            status: "owned",
            amountCad: row.amountCad,
            shares: row.shares,
            sharePriceRef: row.shares ? row.amountCad / row.shares : null,
          };
          updated++;
          continue;
        }
        let matched = stocks.find(
          (st) => st.shortTicker.toUpperCase() === clean || st.symbol.toUpperCase() === `${clean}.TO`
        );
        if (!matched && row.canadian) {
          try {
            const fetched = await fetchCustomCanadianStock(clean);
            if (fetched) {
              matched = fetched;
              onAddCustomStock?.(fetched);
            }
          } catch {
            /* unknown ticker: keep basic info */
          }
        }
        const symbol = matched?.symbol ?? (row.canadian ? `${clean}.TO` : clean);
        next = [
          {
            id: `${symbol}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            symbol,
            shortTicker: matched?.shortTicker ?? clean,
            name: matched?.name ?? (row.name || clean),
            status: "owned",
            amountCad: row.amountCad,
            shares: row.shares,
            sharePriceRef: row.shares ? row.amountCad / row.shares : null,
            targetPrice: null,
            note: g.owner,
            addedAt: new Date().toISOString(),
            lastPrice: matched?.price ?? null,
            dividendYieldTTM: matched?.dividendYieldTTM ?? null,
            dividendPerShareAnnual: matched?.dividendPerShareAnnual ?? null,
            exDividendDate: matched?.exDividendDate ?? null,
            payoutMonths: matched?.payoutMonths ?? null,
          },
          ...next,
        ];
        added++;
      }
    }
    persist(next);
    toast({
      title: "Wealthsimple report imported",
      description: `${added} added, ${updated} updated${removed ? `, ${removed} removed` : ""} (saved privately).`,
    });
    return { added, updated, removed };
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
          shares: Number(raw.shares) > 0 ? Number(raw.shares) : null,
          sharePriceRef: Number(raw.sharePriceRef) > 0 ? Number(raw.sharePriceRef) : null,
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
            <Badge
              variant="secondary"
              className={`text-[10px] gap-1.5 ${
                marketOpenNow
                  ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                  : "bg-muted text-muted-foreground border-border"
              }`}
              data-testid="badge-auto-refresh-status"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  marketOpenNow ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground/60"
                }`}
              />
              {marketOpenNow
                ? "Auto-refresh: Every 1m (Market Open)"
                : "Auto-refresh: 1m during TSX Market Hours"}
              {lastUpdatedAt ? ` · Updated ${lastUpdatedAt}` : ""}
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
          <HouseholdSyncButton />
          <Button
            type="button"
            size="sm"
            onClick={() => setCsvOpen(true)}
            className="h-7 px-2.5 text-xs gap-1 bg-lime-600 hover:bg-lime-700 text-white font-semibold"
            data-testid="btn-portfolio-ws-csv"
            title="Share counts and amounts from a Wealthsimple holdings report (CSV), read on this device"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Import Wealthsimple CSV</span>
          </Button>
          <WealthsimpleCsvDialog
            open={csvOpen}
            onOpenChange={setCsvOpen}
            onConfirm={handleCsvImport}
            countMissing={(groups) => missingFor(items, groups).length}
            otherTickers={items.filter((it) => it.status === "owned" && ownerOf(it) === "").map((it) => it.shortTicker)}
          />
          <Button
            type="button"
            size="sm"
            onClick={() => setShotOpen(true)}
            className="h-7 px-2.5 text-xs gap-1 bg-sky-600 hover:bg-sky-700 text-white font-semibold"
            data-testid="btn-portfolio-screenshot-import"
            title="Read your holdings from a Wealthsimple screenshot, privately on this device"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Import from Screenshot</span>
          </Button>
          <ScreenshotImportDialog
            open={shotOpen}
            onOpenChange={setShotOpen}
            stocks={stocks}
            ownedTickers={ownedTickers}
            onConfirm={handleScreenshotImport}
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
        <FollowStatus items={items} onImport={() => setCsvOpen(true)} />
        {/* Live Personal Portfolio Overview & Interactive Charts (Split Pierre & Flora when both present) */}
        {items.length > 0 &&
          (isSplitMode ? (
            (() => {
              const formatExactCad = (v: number, decimals = 2) => {
                const abs = Math.abs(v).toLocaleString("en-CA", {
                  minimumFractionDigits: decimals,
                  maximumFractionDigits: decimals,
                });
                return v < 0 ? `-$${abs}` : `$${abs}`;
              };

              const pierreVal =
                pierreAnalytics?.totalValue && pierreAnalytics.totalValue > 0
                  ? pierreAnalytics.totalValue
                  : pierreStats.ownedTotal > 0
                  ? pierreStats.ownedTotal
                  : pierreStats.combinedTotal;
              const floraVal =
                floraAnalytics?.totalValue && floraAnalytics.totalValue > 0
                  ? floraAnalytics.totalValue
                  : floraStats.ownedTotal > 0
                  ? floraStats.ownedTotal
                  : floraStats.combinedTotal;
              const combinedVal = pierreVal + floraVal;

              const pierreDayChg =
                pierreAnalytics && Number.isFinite(pierreAnalytics.todayChangeCad)
                  ? pierreAnalytics.todayChangeCad
                  : null;
              const pierreDayPct =
                pierreAnalytics && Number.isFinite(pierreAnalytics.todayChangePct)
                  ? pierreAnalytics.todayChangePct
                  : null;
              const floraDayChg =
                floraAnalytics && Number.isFinite(floraAnalytics.todayChangeCad)
                  ? floraAnalytics.todayChangeCad
                  : null;
              const floraDayPct =
                floraAnalytics && Number.isFinite(floraAnalytics.todayChangePct)
                  ? floraAnalytics.todayChangePct
                  : null;

              const combinedDayChg =
                pierreDayChg !== null || floraDayChg !== null
                  ? (pierreDayChg ?? 0) + (floraDayChg ?? 0)
                  : null;
              const combinedPrevVal =
                combinedDayChg !== null ? combinedVal - combinedDayChg : combinedVal;
              const combinedDayPct =
                combinedDayChg !== null && combinedPrevVal > 0
                  ? (combinedDayChg / combinedPrevVal) * 100
                  : null;

              const combinedAnnualDiv =
                pierreStats.estAnnualDividends + floraStats.estAnnualDividends;
              const combinedMonthlyDiv = combinedAnnualDiv / 12;

              return (
                <div className="space-y-3" data-testid="split-portfolio-banners">
                  {/* Side-by-Side Pierre + Flora + Combined Totals Summary */}
                  <div
                    className="grid grid-cols-1 md:grid-cols-3 gap-3"
                    data-testid="split-portfolio-totals-bar"
                  >
                    {/* Pierre Total */}
                    <div
                      className="relative rounded-xl border border-sky-500/40 bg-sky-500/[0.06] p-3.5 pr-20 shadow-sm flex flex-col justify-between gap-1.5"
                      data-testid="summary-card-pierre"
                    >
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 mt-2">
                        <PortfolioMoodFace pct={pierreDayPct} size="sm" testId="portfolio-mood-pierre" />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                          <span className="w-2 h-2 rounded-full bg-sky-500" />
                          Pierre Portfolio
                        </span>
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {pierreItems.length}{" "}
                          {pierreItems.length === 1 ? "ticker" : "tickers"}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="num text-2xl font-extrabold tracking-tight text-foreground">
                          {formatExactCad(pierreVal, 2)}
                        </span>
                        {pierreDayChg !== null && pierreDayPct !== null && (
                          <span
                            className={`num text-xs font-bold ${
                              pierreDayChg >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {pierreDayChg >= 0 ? "+" : ""}
                            {formatExactCad(pierreDayChg, 2)} (
                            {pierreDayPct >= 0 ? "+" : ""}
                            {pierreDayPct.toFixed(2)}%)
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 num">
                        Est. Div: {formatExactCad(pierreStats.estAnnualDividends, 0)}/yr (
                        {formatExactCad(pierreStats.estMonthlyDividends, 0)}/mo)
                      </div>
                    </div>

                    {/* Flora Total */}
                    <div
                      className="relative rounded-xl border border-rose-500/40 bg-rose-500/[0.06] p-3.5 pr-20 shadow-sm flex flex-col justify-between gap-1.5"
                      data-testid="summary-card-flora"
                    >
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 mt-2">
                        <PortfolioMoodFace pct={floraDayPct} size="sm" testId="portfolio-mood-flora" />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                          <span className="w-2 h-2 rounded-full bg-rose-500" />
                          Flora Portfolio
                        </span>
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {floraItems.length}{" "}
                          {floraItems.length === 1 ? "ticker" : "tickers"}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="num text-2xl font-extrabold tracking-tight text-foreground">
                          {formatExactCad(floraVal, 2)}
                        </span>
                        {floraDayChg !== null && floraDayPct !== null && (
                          <span
                            className={`num text-xs font-bold ${
                              floraDayChg >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {floraDayChg >= 0 ? "+" : ""}
                            {formatExactCad(floraDayChg, 2)} (
                            {floraDayPct >= 0 ? "+" : ""}
                            {floraDayPct.toFixed(2)}%)
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 num">
                        Est. Div: {formatExactCad(floraStats.estAnnualDividends, 0)}/yr (
                        {formatExactCad(floraStats.estMonthlyDividends, 0)}/mo)
                      </div>
                    </div>

                    {/* Combined Total (Pierre + Flora) */}
                    <div
                      className="relative rounded-xl border-2 border-emerald-500/50 bg-gradient-to-br from-emerald-500/10 via-card to-sky-500/10 p-3.5 pr-24 shadow-sm flex flex-col justify-between gap-1.5"
                      data-testid="summary-card-combined"
                    >
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 mt-2">
                        <PortfolioMoodFace pct={combinedDayPct} size="md" testId="portfolio-mood-combined" />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          Pierre + Flora Combined
                        </span>
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {pierreItems.length + floraItems.length} total
                        </span>
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="num text-2xl font-extrabold tracking-tight text-foreground">
                          {formatExactCad(combinedVal, 2)}
                        </span>
                        {combinedDayChg !== null && combinedDayPct !== null && (
                          <span
                            className={`num text-xs font-bold ${
                              combinedDayChg >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          >
                            {combinedDayChg >= 0 ? "+" : ""}
                            {formatExactCad(combinedDayChg, 2)} (
                            {combinedDayPct >= 0 ? "+" : ""}
                            {combinedDayPct.toFixed(2)}%)
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 num">
                        Est. Div: {formatExactCad(combinedAnnualDiv, 0)}/yr (
                        {formatExactCad(combinedMonthlyDiv, 0)}/mo)
                      </div>
                    </div>
                  </div>

                  <PersonalPortfolioChartBanner
                    title="Pierre Portfolio"
                    accent="blue"
                    analytics={pierreAnalytics}
                    loading={analyticsLoading}
                    tickerCount={pierreItems.length}
                    ownedCount={pierreStats.ownedCount}
                    fallbackTotalValue={
                      pierreStats.ownedTotal > 0
                        ? pierreStats.ownedTotal
                        : pierreStats.combinedTotal
                    }
                    estAnnualDividends={pierreStats.estAnnualDividends}
                    onRefresh={() => setRefreshNonce((n) => n + 1)}
                  />
                  <PersonalPortfolioChartBanner
                    title="Flora Portfolio"
                    accent="rose"
                    analytics={floraAnalytics}
                    loading={analyticsLoading}
                    tickerCount={floraItems.length}
                    ownedCount={floraStats.ownedCount}
                    fallbackTotalValue={
                      floraStats.ownedTotal > 0
                        ? floraStats.ownedTotal
                        : floraStats.combinedTotal
                    }
                    estAnnualDividends={floraStats.estAnnualDividends}
                    onRefresh={() => setRefreshNonce((n) => n + 1)}
                  />

                  {/* Portfolio Allocation Donut Charts */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3" data-testid="allocation-charts-grid">
                    <PortfolioAllocationChart
                      title="Pierre"
                      accent="blue"
                      items={pierreItems}
                      stocks={stocks}
                      testId="allocation-chart-pierre"
                    />
                    <PortfolioAllocationChart
                      title="Flora"
                      accent="rose"
                      items={floraItems}
                      stocks={stocks}
                      testId="allocation-chart-flora"
                    />
                    <PortfolioAllocationChart
                      title="Pierre + Flora"
                      accent="emerald"
                      items={[...pierreItems, ...floraItems]}
                      stocks={stocks}
                      testId="allocation-chart-combined"
                    />
                  </div>
                </div>
              );
            })()
          ) : (
            <PersonalPortfolioChartBanner
              analytics={analytics}
              showMood
              loading={analyticsLoading}
              tickerCount={items.length}
              ownedCount={summary.ownedCount}
              fallbackTotalValue={
                summary.ownedTotal > 0 ? summary.ownedTotal : summary.combinedTotal
              }
              estAnnualDividends={summary.estAnnualDividends}
              onRefresh={() => setRefreshNonce((n) => n + 1)}
            />
          ))}

        {items.length > 0 && !isSplitMode && (
          <PortfolioAllocationChart
            title="Portfolio"
            accent="fuchsia"
            items={items}
            stocks={stocks}
            testId="allocation-chart-single"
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
                placeholder="Ticker or company: TSX, TSXV, NYSE, NASDAQ, EPA, LSE (e.g. RY, AAPL, MC.PA, VOD.L)"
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

          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Optional personal note (e.g., Buy on 7th in TFSA, wait for dip, add $500 next month...)"
              className="h-8 text-xs flex-1 min-w-[200px]"
              data-testid="input-portfolio-note"
            />
            {isSplitMode && (
              <div className="inline-flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant={/\bpierre\b/i.test(noteInput) ? "default" : "outline"}
                  onClick={() => setNoteInput("Pierre")}
                  className={`h-8 px-2.5 text-xs font-semibold ${
                    /\bpierre\b/i.test(noteInput)
                      ? "bg-sky-600 hover:bg-sky-700 text-white border-0"
                      : "border-sky-500/40 text-sky-700 dark:text-sky-300"
                  }`}
                >
                  Pierre
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={/\bflora\b/i.test(noteInput) ? "default" : "outline"}
                  onClick={() => setNoteInput("Flora")}
                  className={`h-8 px-2.5 text-xs font-semibold ${
                    /\bflora\b/i.test(noteInput)
                      ? "bg-rose-600 hover:bg-rose-700 text-white border-0"
                      : "border-rose-500/40 text-rose-700 dark:text-rose-300"
                  }`}
                >
                  Flora
                </Button>
              </div>
            )}
          </div>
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
            Click any share count, dollar amount, target price, status, or note below to update.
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
          (() => {
            const renderItemCard = (it: PersonalPortfolioItem) => {
              const live = stocks.find(
                (s) => s.symbol === it.symbol || s.shortTicker === it.shortTicker
              );
              const liveQuote = liveQuotesMap[it.symbol.toUpperCase()];
              const price = liveQuote?.price ?? live?.price ?? it.lastPrice ?? null;
              const dayPct =
                liveQuote?.changesPercentage ?? live?.changesPercentage ?? null;
              const yld = live?.dividendYieldTTM ?? it.dividendYieldTTM ?? null;
              const exDiv = live?.exDividendDate ?? it.exDividendDate ?? null;
              const payoutMonths = live?.payoutMonths ?? it.payoutMonths ?? null;
              const inBasket = basketSet.has(it.symbol);
              const follow = holdingValue(it).state;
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

                  {it.status === "owned" && isCadListing(it.symbol) && (
                    <SharesRow
                      item={it}
                      state={follow}
                      onSave={(shares) =>
                        updateItem(it.id, {
                          shares,
                          sharePriceRef: shares ? price : null,
                          amountCad: shares && price ? Math.round(shares * price * 100) / 100 : it.amountCad,
                        })
                      }
                    />
                  )}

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
                        readOnly={follow === "live"}
                        title={follow === "live" ? "Calculated: shares x live price. Change the number of shares instead." : undefined}
                        data-testid={`input-amount-${it.shortTicker}`}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value.replace(/[^0-9.]/g, ""));
                          updateItem(it.id, {
                            amountCad: Number.isFinite(v) && v >= 0 ? v : 0,
                          });
                        }}
                        placeholder="0"
                        className={`h-7 text-xs num text-right ${follow === "live" ? "opacity-70" : ""}`}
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
            };

            if (!isSplitMode) {
              return <div className="space-y-2.5">{visibleItems.map(renderItemCard)}</div>;
            }

            const visiblePierre = visibleItems.filter((it) =>
              /\bpierre\b/i.test(it.note || "")
            );
            const visibleFlora = visibleItems.filter(
              (it) => !/\bpierre\b/i.test(it.note || "") && /\bflora\b/i.test(it.note || "")
            );
            const visibleOther = visibleItems.filter(
              (it) => !/\bpierre\b/i.test(it.note || "") && !/\bflora\b/i.test(it.note || "")
            );

            return (
              <div className="space-y-5" data-testid="split-portfolio-sections">
                {/* Pierre Portfolio Section */}
                <div
                  className="rounded-xl border border-sky-500/35 bg-sky-500/[0.03] p-3 space-y-2.5"
                  data-testid="section-portfolio-pierre"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-sky-500/20">
                    <div className="flex items-center gap-2">
                      <span className="inline-block w-2.5 h-2.5 rounded-full bg-sky-500" />
                      <h3 className="text-sm font-bold text-foreground">
                        Pierre Portfolio ({visiblePierre.length})
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs num">
                      <span>
                        Total:{" "}
                        <strong className="text-foreground">
                          {formatCAD(pierreStats.combinedTotal, 0)}
                        </strong>
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        Est. Div: {formatCAD(pierreStats.estAnnualDividends, 0)}/yr (
                        {formatCAD(pierreStats.estMonthlyDividends, 0)}/mo)
                      </span>
                    </div>
                  </div>
                  {visiblePierre.length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">
                      No Pierre tickers match this filter.
                    </div>
                  ) : (
                    <div className="space-y-2">{visiblePierre.map(renderItemCard)}</div>
                  )}
                </div>

                {/* Flora Portfolio Section */}
                <div
                  className="rounded-xl border border-rose-500/35 bg-rose-500/[0.03] p-3 space-y-2.5"
                  data-testid="section-portfolio-flora"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-rose-500/20">
                    <div className="flex items-center gap-2">
                      <span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500" />
                      <h3 className="text-sm font-bold text-foreground">
                        Flora Portfolio ({visibleFlora.length})
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs num">
                      <span>
                        Total:{" "}
                        <strong className="text-foreground">
                          {formatCAD(floraStats.combinedTotal, 0)}
                        </strong>
                      </span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        Est. Div: {formatCAD(floraStats.estAnnualDividends, 0)}/yr (
                        {formatCAD(floraStats.estMonthlyDividends, 0)}/mo)
                      </span>
                    </div>
                  </div>
                  {visibleFlora.length === 0 ? (
                    <div className="text-xs text-muted-foreground py-3 text-center">
                      No Flora tickers match this filter.
                    </div>
                  ) : (
                    <div className="space-y-2">{visibleFlora.map(renderItemCard)}</div>
                  )}
                </div>

                {/* Unassigned tickers (if any) */}
                {visibleOther.length > 0 && (
                  <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b">
                      <h3 className="text-sm font-bold text-muted-foreground">
                        Other / Unassigned ({visibleOther.length})
                      </h3>
                      <span className="text-[11px] text-muted-foreground">
                        Type Pierre or Flora in the note box to move into a portfolio above
                      </span>
                    </div>
                    <div className="space-y-2">{visibleOther.map(renderItemCard)}</div>
                  </div>
                )}
              </div>
            );
          })()
        )}
      </CardContent>
    </Card>
  );
}

/** One line that says which holdings follow the market, with a way to fix the others. */
function FollowStatus({ items, onImport }: { items: PersonalPortfolioItem[]; onImport: () => void }) {
  const owned = items.filter((it) => it.status === "owned");
  if (!owned.length) return null;
  const notLive = owned.filter((it) => {
    const s = holdingValue(it).state;
    return isCadListing(it.symbol) && (s === "fixed" || s === "check");
  });
  const foreign = owned.filter((it) => !isCadListing(it.symbol));
  const live = owned.length - notLive.length - foreign.length;
  const allLive = notLive.length === 0;
  return (
    <div
      className={`rounded-lg border px-3 py-2 text-xs space-y-1.5 ${
        allLive ? "border-emerald-500/40 bg-emerald-500/10" : "border-amber-500/50 bg-amber-500/10"
      }`}
      data-testid="follow-status"
    >
      <div className={`font-bold ${allLive ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
        {`${live} of ${owned.length} owned holdings follow the market`}
      </div>
      {foreign.length > 0 && (
        <div className="text-muted-foreground">
          <span>Not Canadian listings, so they keep a fixed amount:</span>{" "}
          <span translate="no" className="notranslate font-semibold text-foreground">
            {Array.from(new Set(foreign.map((it) => it.shortTicker))).join(", ")}
          </span>
        </div>
      )}
      {!allLive && (
        <>
          <div className="text-muted-foreground">
            <span>These keep a fixed amount until their number of shares is saved:</span>{" "}
            <span translate="no" className="notranslate font-semibold text-foreground">
              {Array.from(new Set(notLive.map((it) => it.shortTicker))).join(", ")}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={onImport}
            className="h-8 px-3 text-xs gap-1 bg-lime-600 hover:bg-lime-700 text-white font-semibold"
            data-testid="btn-follow-import"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> <span>Add my shares from Wealthsimple</span>
          </Button>
        </>
      )}
    </div>
  );
}

function SharesRow({
  item,
  state,
  onSave,
}: {
  item: PersonalPortfolioItem;
  state: ReturnType<typeof holdingValue>["state"];
  onSave: (shares: number | null) => void;
}) {
  const saved = item.shares ? String(item.shares) : "";
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  const [unclear, setUnclear] = useState(false);
  const commit = () => {
    const next = parseShares(draft);
    if (Number.isNaN(next)) {
      setUnclear(true); // nothing is saved until the number is clear
      return;
    }
    setUnclear(false);
    if (next !== (item.shares ?? null)) onSave(next);
    else setDraft(saved);
  };
  const text = {
    live: "Follows the market",
    waiting: "Waiting for a live price",
    check: "Price does not match. Check your number of shares",
    fixed: "Fixed amount. Enter your shares to follow the market",
  }[state];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">
      <label className="flex items-center gap-1.5">
        <span className="text-[11px] font-semibold text-muted-foreground shrink-0">Shares</span>
        <Input
          type="text"
          inputMode="decimal"
          value={draft}
          onChange={(e) => {
            setUnclear(false);
            setDraft(e.target.value.replace(/[^0-9.,]/g, ""));
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          placeholder="0"
          className="h-7 w-28 text-xs num text-right"
          data-testid={`input-shares-${item.shortTicker}`}
        />
      </label>
      <span
        className={`text-[11px] font-semibold ${
          state === "live" && !unclear ? "text-emerald-600 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"
        }`}
        data-testid={`follow-state-${item.shortTicker}`}
      >
        {unclear ? "Not saved. Type the number without a comma, for example 1000 or 1.5" : text}
      </span>
    </div>
  );
}
