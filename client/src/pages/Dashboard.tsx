import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  UniverseResponse,
  StockScreenerRow,
  BasketAllocation,
  SavedPlan,
} from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";
import {
  searchCanadianTickers,
  fetchCustomCanadianStock,
  type CanadianSearchSuggestion,
} from "@/lib/customTicker";
import {
  formatCAD,
  formatPct,
  formatShortDate,
  formatDeclaredDividend,
  type AccountType,
  type SimulationScenario,
} from "@/lib/compounding";
import { getStockQuoteUrl } from "@/lib/quoteLinks";
import { Sparkline } from "@/components/Sparkline";
import { PapaBinzLogo } from "@/components/PapaBinzLogo";
import { LiveUsersButton } from "@/components/LiveUsersButton";
import { TsxMarketBanner } from "@/components/TsxMarketBanner";
import { MarketThermometer } from "@/components/MarketThermometer";
import { SendToIphoneButton, ImportFromDeviceDialog } from "@/components/SendToIphoneButton";
import { QuickPanelsDrawer, type QuickPanelType } from "@/components/QuickPanelsDrawer";
import { HhicIncomePlanner } from "@/components/HhicIncomePlanner";
import { QuickProjectionPanel } from "@/components/QuickProjectionPanel";
import { fetchCustomCanadianStock } from "@/lib/customTicker";
import {
  PersonalPortfolioPanel,
  usePersonalPortfolioCount,
} from "@/components/PersonalPortfolioPanel";
import { FloatingPapaBinzAiButton, PapaBinzAiChatModal } from "@/components/PapaBinzAiHelper";
import { RiskBadge, RiskScaleLegend, computeStockRisk } from "@/components/RiskBadge";
import { StockDetailModal } from "@/components/StockDetailModal";
import { TopPickTab } from "@/components/TopPickTab";
import { CanadianEtfsTab } from "@/components/CanadianEtfsTab";
import { UsLegendsCdrPanel } from "@/components/UsLegendsCdrPanel";
import { SimulatorTab } from "@/components/SimulatorTab";
import { BacktestTab } from "@/components/BacktestTab";
import { SavedPlansTab } from "@/components/SavedPlansTab";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  RefreshCw,
  ArrowLeft,
  Search,
  Sun,
  Moon,
  ArrowUpDown,
  TrendingUp,
  Award,
  Crown,
  ExternalLink,
  Landmark,
  Globe,
  Gem,
  BarChart3,
  Briefcase,
  Eye,
  ListOrdered,
  ShieldCheck,
  Calendar,
  ChevronDown,
  ChevronUp,
  Coins,
  Plus,
  Loader2,
  X,
  Calculator,
} from "lucide-react";

const SECTORS = [
  "All",
  "Financials",
  "Utilities",
  "Energy & Pipelines",
  "Industrials & Rail",
  "Consumer Staples",
  "Information Services",
  "Custom Canadian",
] as const;

type SortKey =
  | "buffettScore"
  | "valueScore"
  | "qualityScore"
  | "compoundingScore"
  | "estTotalReturn20Y"
  | "dpsCagr5Y"
  | "dividendYieldTTM"
  | "changesPercentage"
  | "discountFromHighPct"
  | "exDividendDate"
  | "priceCagr20Y"
  | "pe"
  | "consecutiveIncreaseYears";

const INITIAL_BASKET: BasketAllocation[] = [];

interface DashboardProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
}

export default function Dashboard({ theme, onToggleTheme }: DashboardProps) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("top-pick");
  const [quickPanel, setQuickPanel] = useState<QuickPanelType>("none");
  const [aiHelperOpen, setAiHelperOpen] = useState(false);
  const [portfolioRefreshNonce, setPortfolioRefreshNonce] = useState(0);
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
  const personalPortfolioCount = usePersonalPortfolioCount();

  useEffect(() => {
    const id = window.setInterval(() => {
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
        const mins = hr * 60 + min;
        setMarketOpenNow(
          wd !== "Sat" && wd !== "Sun" && mins >= 9 * 60 + 30 && mins <= 16 * 60 + 5
        );
      } catch {
        setMarketOpenNow(false);
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const handleLoadPlanStocks = async (tickers: string[], monthly: number, years: number) => {
    const symbols: string[] = [];
    const added: StockScreenerRow[] = [];
    for (const raw of tickers) {
      const t = raw.trim().toUpperCase().replace(/\.TO$/, "");
      if (!t) continue;
      const known = allSimulatorStocks.find((st) => st.symbol === `${t}.TO` || st.shortTicker === t);
      if (known) {
        if (!symbols.includes(known.symbol)) symbols.push(known.symbol);
        continue;
      }
      try {
        const row = await fetchCustomCanadianStock(t);
        added.push(row);
        if (!symbols.includes(row.symbol)) symbols.push(row.symbol);
      } catch {
        toast({ title: `${t} was not found`, description: "Check the ticker and try again." });
      }
    }
    if (symbols.length === 0) return;
    if (added.length)
      setCustomStocks((prev) => [...added.filter((a) => !prev.some((x) => x.symbol === a.symbol)), ...prev]);
    const eq = Number((100 / symbols.length).toFixed(1));
    setAllocations(
      symbols.map((sym, idx) => ({
        symbol: sym,
        weight: idx === symbols.length - 1 ? Number((100 - eq * (symbols.length - 1)).toFixed(1)) : eq,
      }))
    );
    setMonthlyContribution(monthly);
    setHorizonYears(years);
    setActiveTab("simulator");
    toast({
      title: `${symbols.length} stocks loaded into your Basket`,
      description: `Equal weight, ${formatCAD(monthly)} per month, ${years} years. Your previous Basket was replaced.`,
    });
    setTimeout(() => {
      document.getElementById("active-basket-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 300);
  };

  // The Portfolio Value box in the side panel opens the portfolio page.
  useEffect(() => {
    const open = () => {
      setQuickPanel("personal-portfolio");
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("papabinz-open-portfolio", open);
    return () => window.removeEventListener("papabinz-open-portfolio", open);
  }, []);

  const handleToggleQuickPanel = (panel: Exclude<QuickPanelType, "none">) => {
    const opening = quickPanel !== panel;
    setQuickPanel(opening ? panel : "none");
    if (!opening) return;
    if (panel === "personal-portfolio") {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    // Jump straight to the opened panel so nobody has to scroll down.
    setTimeout(() => {
      document
        .getElementById("quick-panel-anchor")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const jumpToTabContent = () => {
    setTimeout(() => {
      document
        .getElementById("tab-content-anchor")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  const handleJumpToSection = (elementId: string) => {
    setQuickPanel("none");
    setActiveTab("top-pick");
    setTimeout(() => {
      document.getElementById(elementId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };
  const [sectorFilter, setSectorFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [minYield, setMinYield] = useState<string>("0");
  const [sortKey, setSortKey] = useState<SortKey>("buffettScore");
  const [sortAsc, setSortAsc] = useState(false);
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [inspectSymbol, setInspectSymbol] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Screener custom Canadian stock/ETF lookup state
  const [screenerTickerInput, setScreenerTickerInput] = useState("");
  const [addingScreenerTicker, setAddingScreenerTicker] = useState(false);
  const [screenerSuggestions, setScreenerSuggestions] = useState<CanadianSearchSuggestion[]>([]);
  const [showScreenerSuggestions, setShowScreenerSuggestions] = useState(false);

  // Shared active basket & simulator state
  const [allocations, setAllocations] = useState<BasketAllocation[]>(INITIAL_BASKET);
  const [customStocks, setCustomStocks] = useState<StockScreenerRow[]>([]);
  const [monthlyContribution, setMonthlyContribution] = useState(1000);
  const [startingAmount, setStartingAmount] = useState(10000);
  const [horizonYears, setHorizonYears] = useState(25);
  const [dripEnabled, setDripEnabled] = useState(true);
  const [accountType, setAccountType] = useState<AccountType>("TFSA");
  const [scenario, setScenario] = useState<SimulationScenario>("BASE");

  const { data, isLoading, isError, refetch } = useQuery<UniverseResponse>({
    queryKey: ["/api/universe"],
    refetchInterval: () => {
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
        return mins >= 9 * 60 + 30 && mins <= 16 * 60 + 5 ? 60_000 : false;
      } catch {
        return false;
      }
    },
    refetchIntervalInBackground: false,
  });

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await apiRequest("GET", "/api/universe?refresh=1");
      await refetch();
      toast({
        title: "TSX data refreshed",
        description: "Latest market quotes and fundamentals loaded.",
      });
    } catch {
      toast({
        title: "Refresh failed",
        description: "Could not refresh live TSX quotes.",
        variant: "destructive",
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const toggleBasketStock = (symbol: string) => {
    setAllocations((prev) => {
      const exists = prev.some((a) => a.symbol === symbol);
      const nextList = exists
        ? prev.filter((a) => a.symbol !== symbol)
        : [...prev, { symbol, weight: 0 }];
      if (nextList.length === 0) return [];
      const eq = Number((100 / nextList.length).toFixed(1));
      return nextList.map((a, idx) => ({
        ...a,
        weight:
          idx === nextList.length - 1
            ? Number((100 - eq * (nextList.length - 1)).toFixed(1))
            : eq,
      }));
    });
  };

  const handleSimulateSingleStock = (symbol: string) => {
    setAllocations([{ symbol, weight: 100 }]);
    setHorizonYears(25);
    setDripEnabled(true);
    setAccountType("TFSA");
    setActiveTab("simulator");
    const stock = (data?.stocks ?? []).find((s) => s.symbol === symbol);
    toast({
      title: `Single-stock 25Y TFSA simulation`,
      description: `Loaded ${stock?.name ?? symbol} at 100% weight with tax-free DRIP.`,
    });
  };

  const handleLoadPlan = (plan: SavedPlan) => {
    try {
      const parsed = JSON.parse(plan.tickersJson) as BasketAllocation[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setAllocations(parsed);
      }
    } catch {
      // ignore malformed
    }
    setMonthlyContribution(plan.monthlyContribution);
    setStartingAmount(plan.startingAmount);
    setHorizonYears(plan.horizonYears);
    setDripEnabled(plan.dripEnabled === 1);
    setAccountType((plan.accountType as AccountType) || "TFSA");
    setScenario((plan.scenario as SimulationScenario) || "BASE");
    setActiveTab("simulator");
    toast({
      title: `Loaded "${plan.name}"`,
      description: "Active basket and 20-year simulator updated.",
    });
  };

  const stocks = data?.stocks ?? [];

  const allSimulatorStocks = useMemo(() => {
    const map = new Map<string, StockScreenerRow>();
    for (const c of customStocks) map.set(c.symbol, c);
    for (const s of stocks) {
      if (!map.has(s.symbol)) map.set(s.symbol, s);
    }
    return Array.from(map.values());
  }, [stocks, customStocks]);

  useEffect(() => {
    const q = screenerTickerInput.trim();
    if (!q) {
      setScreenerSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      const results = await searchCanadianTickers(q, allSimulatorStocks);
      setScreenerSuggestions(results);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [screenerTickerInput, allSimulatorStocks]);

  const handleAddScreenerTicker = async (rawSymbol?: string) => {
    const cleaned = (rawSymbol ?? screenerTickerInput).trim().toUpperCase();
    if (!cleaned) return;

    const bare = cleaned.replace(/\.(TO|V|NE|CN)$/i, "");
    const existing = allSimulatorStocks.find(
      (s) =>
        s.symbol.toUpperCase() === cleaned ||
        s.shortTicker.toUpperCase() === bare ||
        s.symbol.toUpperCase() === `${bare}.TO`
    );

    if (existing) {
      setSectorFilter("All");
      setMinYield("0");
      setSearchQuery(existing.shortTicker);
      setCurrentPage(1);
      setScreenerTickerInput("");
      setShowScreenerSuggestions(false);
      toast({
        title: `${existing.shortTicker} is already in the Screener`,
        description: `Filtered Screener to ${existing.name}. Check its box to add it to your Simulator Basket.`,
      });
      return;
    }

    setAddingScreenerTicker(true);
    try {
      const customRow = await fetchCustomCanadianStock(bare);
      setCustomStocks((prev) =>
        prev.some((s) => s.symbol === customRow.symbol) ? prev : [customRow, ...prev]
      );
      setSectorFilter("All");
      setMinYield("0");
      setSearchQuery("");
      setCurrentPage(1);
      setScreenerTickerInput("");
      setShowScreenerSuggestions(false);
      toast({
        title: `${customRow.shortTicker} added to Screener`,
        description: `${customRow.name}${
          customRow.price !== null ? ` · ${formatCAD(customRow.price)}` : ""
        }. Check its box to include it in the Simulator.`,
      });
    } catch {
      toast({
        title: `Ticker "${cleaned}" not found`,
        description:
          "Enter any valid Canadian TSX, TSXV, or Cboe ticker (e.g. SHOP, ZEB, XEQT, VDY, HHIC, AC).",
        variant: "destructive",
      });
    } finally {
      setAddingScreenerTicker(false);
    }
  };

  const handleRemoveCustomStock = (symbol: string) => {
    setCustomStocks((prev) => prev.filter((s) => s.symbol !== symbol));
    setAllocations((prev) => prev.filter((a) => a.symbol !== symbol));
  };

  const handleAddCustomStock = (customStock: StockScreenerRow) => {
    setCustomStocks((prev) =>
      prev.some((s) => s.symbol === customStock.symbol) ? prev : [customStock, ...prev]
    );
    setAllocations((prev) => {
      if (prev.some((a) => a.symbol === customStock.symbol)) return prev;
      const nextList = [...prev, { symbol: customStock.symbol, weight: 0 }];
      const eq = Number((100 / nextList.length).toFixed(1));
      return nextList.map((a, idx) => ({
        ...a,
        weight:
          idx === nextList.length - 1
            ? Number((100 - eq * (nextList.length - 1)).toFixed(1))
            : eq,
      }));
    });
  };

  const filteredStocks = useMemo(() => {
    const minY = Number(minYield) || 0;
    const q = searchQuery.trim().toLowerCase();

    return allSimulatorStocks
      .filter((s) => {
        if (sectorFilter !== "All" && s.sector !== sectorFilter) return false;
        if (minY > 0 && (s.dividendYieldTTM ?? 0) < minY) return false;
        if (
          q &&
          !s.name.toLowerCase().includes(q) &&
          !s.shortTicker.toLowerCase().includes(q) &&
          !s.sector.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Keep user-added custom Canadian stocks/ETFs visible at the top when on default sort
        if (sortKey === "buffettScore" && !sortAsc) {
          const aCustom = a.dividendKingOrAristocrat === "Custom TSX / ETF" ? 1 : 0;
          const bCustom = b.dividendKingOrAristocrat === "Custom TSX / ETF" ? 1 : 0;
          if (aCustom !== bCustom) return bCustom - aCustom;
        }
        if (sortKey === "exDividendDate") {
          if (!sortAsc) {
            const aUp = a.exDividendIsUpcoming ? 0 : 1;
            const bUp = b.exDividendIsUpcoming ? 0 : 1;
            if (aUp !== bUp) return aUp - bUp;
            const av = a.exDividendDate ?? "9999-99-99";
            const bv = b.exDividendDate ?? "9999-99-99";
            return aUp === 0 ? av.localeCompare(bv) : bv.localeCompare(av);
          }
          const av = a.exDividendDate ?? "0000-00-00";
          const bv = b.exDividendDate ?? "0000-00-00";
          return bv.localeCompare(av);
        }
        if (sortKey === "discountFromHighPct") {
          const av = a.discountFromHighPct ?? (sortAsc ? 999 : -999);
          const bv = b.discountFromHighPct ?? (sortAsc ? 999 : -999);
          return sortAsc ? av - bv : bv - av;
        }
        const av = a[sortKey] ?? -999;
        const bv = b[sortKey] ?? -999;
        return sortAsc ? Number(av) - Number(bv) : Number(bv) - Number(av);
      });
  }, [allSimulatorStocks, sectorFilter, searchQuery, minYield, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredStocks.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const visibleStocks = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredStocks.slice(start, start + pageSize);
  }, [filteredStocks, safePage, pageSize]);

  // Summary KPIs across the TSX dividend-growth leaders
  const kpis = useMemo(() => {
    if (stocks.length === 0) {
      return { avgYield: null, medianCagr20Y: null, avgScore: null, topStock: null as StockScreenerRow | null };
    }
    const yields = stocks.map((s) => s.dividendYieldTTM).filter((v): v is number => v !== null);
    const cagrs = stocks
      .map((s) => s.estTotalReturn20Y)
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    const scores = stocks.map((s) => s.compoundingScore).filter((v): v is number => v !== null);

    const avgYield = yields.length ? yields.reduce((a, b) => a + b, 0) / yields.length : null;
    const medianCagr20Y = cagrs.length ? cagrs[Math.floor(cagrs.length / 2)] : null;
    const avgScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;

    return {
      avgYield,
      medianCagr20Y,
      avgScore,
      topStock: stocks[0] ?? null,
    };
  }, [stocks]);

  const handleHeaderSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(key === "pe" || key === "discountFromHighPct");
    }
  };

  const applyTop10Preset = (key: SortKey, asc = false) => {
    setSectorFilter("All");
    setMinYield("0");
    setSearchQuery("");
    setSortKey(key);
    setSortAsc(asc);
    setPageSize(10);
    setCurrentPage(1);
  };

  const basketSet = useMemo(() => new Set(allocations.map((a) => a.symbol)), [allocations]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-20 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 md:py-0 md:h-16 flex flex-wrap md:flex-nowrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <PapaBinzLogo />
            <LiveUsersButton />
          </div>

          <div className="flex flex-wrap md:flex-nowrap items-center justify-end gap-2 sm:gap-3 md:shrink-0 ml-auto max-w-full">
            <div
              className={`hidden lg:flex items-center gap-1.5 text-xs border rounded-full px-2.5 py-1 ${
                marketOpenNow
                  ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35"
                  : "bg-muted/40 text-muted-foreground border-border"
              }`}
              data-testid="status-live-timestamp"
              title="Automatic 1-minute background refresh during TSX market hours (Mon–Fri, 9:30 AM – 4:05 PM ET)"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  marketOpenNow ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground/60"
                }`}
              />
              <span className="font-medium">
                {marketOpenNow ? "Auto 1m · Live TSX" : "Auto 1m (Market Hours)"}
                {data?.fetchedAt
                  ? ` · ${new Date(data.fetchedAt).toLocaleTimeString("en-CA", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}`
                  : ""}
              </span>
            </div>

            {/* Mobile-only World Search Stocks round button */}
            <button
              type="button"
              onClick={() => {
                setQuickPanel("canada-search");
                setTimeout(() => {
                  document
                    .getElementById("quick-panel-anchor")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 80);
              }}
              title="World Search Stocks: TSX, TSXV, NYSE, NASDAQ, EPA and LSE"
              aria-label="World Search Stocks"
              data-testid="btn-mobile-world-search"
              className="md:hidden w-11 h-11 rounded-full text-white font-extrabold flex flex-col items-center justify-center leading-none border-2 border-white/90 cursor-pointer shrink-0 transition-transform active:scale-95 bg-[radial-gradient(circle_at_30%_25%,#38bdf8,#2563eb_55%,#1e3a8a)] shadow-[0_0_10px_2px_rgba(56,189,248,0.55)]"
            >
              <Globe className="w-4 h-4 drop-shadow" />
              <span className="text-[7px] tracking-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">WORLD</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickPanel("metal-etfs");
                setTimeout(() => {
                  document
                    .getElementById("quick-panel-anchor")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 80);
              }}
              title="Canada's ETFs for Metal Exposure"
              aria-label="Canada's ETFs for Metal Exposure"
              data-testid="btn-mobile-metal-etfs"
              className="md:hidden w-11 h-11 rounded-full text-amber-950 font-extrabold flex flex-col items-center justify-center leading-none border-2 border-white/90 cursor-pointer shrink-0 transition-transform active:scale-95 bg-[radial-gradient(circle_at_30%_25%,#fde68a,#f59e0b_55%,#b45309)] shadow-[0_0_10px_2px_rgba(245,158,11,0.55)]"
            >
              <Gem className="w-4 h-4" />
              <span className="text-[7px] tracking-tight mt-0.5">METAL</span>
            </button>

            <SendToIphoneButton />
            <ImportFromDeviceDialog />

            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setQuickPanel("none");
                setActiveTab("simulator");
                // Jump straight to the Active Basket card (waits for the tab to render).
                let tries = 0;
                const go = () => {
                  const el = document.getElementById("active-basket-card");
                  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                  else if (tries++ < 15) setTimeout(go, 60);
                  else jumpToTabContent();
                };
                setTimeout(go, 80);
              }}
              className="gap-1.5 text-xs"
              data-testid="button-header-basket"
            >
              <Briefcase className="w-3.5 h-3.5 text-primary" />
              <span>Basket</span>
              <Badge variant="default" className="num px-1.5 py-0 text-[11px] h-5">
                {allocations.length}
              </Badge>
            </Button>

            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              onClick={handleRefresh}
              disabled={isRefreshing || isLoading}
              aria-label="Refresh live TSX data"
              data-testid="button-refresh-data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            </Button>

            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8"
              onClick={onToggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              data-testid="button-toggle-theme"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {quickPanel === "personal-portfolio" ? (
          <div className="space-y-4" data-testid="dedicated-personal-portfolio-page">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setQuickPanel("none")}
                className="gap-1.5 font-semibold"
                data-testid="btn-back-to-dashboard"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Main Dashboard</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setPortfolioRefreshNonce((n) => n + 1);
                  void handleRefresh();
                }}
                disabled={isRefreshing || isLoading}
                className="gap-1.5 font-bold bg-red-600 hover:bg-red-700 text-white border-0 shadow-sm"
                data-testid="btn-portfolio-manual-refresh"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                />
                <span>{isRefreshing ? "Refreshing..." : "Refresh Prices"}</span>
              </Button>
            </div>
            <PersonalPortfolioPanel
              stocks={allSimulatorStocks}
              basketSet={basketSet}
              onAddToBasket={toggleBasketStock}
              onAddCustomStock={handleAddCustomStock}
              onClose={() => setQuickPanel("none")}
              externalRefreshNonce={portfolioRefreshNonce}
            />
          </div>
        ) : (
          <>
        <MarketThermometer
          aiSlot={<PapaBinzAiChatModal docked open onClose={() => {}} stocks={allSimulatorStocks} />}
        />
        {/* Big index charts: phones and tablets only. On PC the live mini-charts above already show them. */}
        <div className="lg:hidden space-y-6" data-testid="big-index-banners">
          <TsxMarketBanner stocks={stocks} />
          <TsxMarketBanner
            stocks={stocks}
            endpoint="/api/us-index/nyse"
            title="New York Stock Exchange · ^NYA"
            shortName="NYSE"
            defaultName="NYSE Composite Index"
            testPrefix="nyse"
            showBreadth={false}
          />
          <TsxMarketBanner
            stocks={stocks}
            endpoint="/api/us-index/nasdaq"
            title="NASDAQ Stock Market · ^IXIC"
            shortName="NASDAQ"
            defaultName="NASDAQ Composite Index"
            testPrefix="nasdaq"
            showBreadth={false}
          />
        </div>
        <Tabs
          value={activeTab}
          onValueChange={(val) => {
            setActiveTab(val);
            setQuickPanel("none");
            jumpToTabContent();
          }}
          className="space-y-5"
        >
          {/* Unified Colored Navigation & Quick-Action Bar */}
          <div
            className="rounded-2xl border border-border/80 bg-gradient-to-b from-card via-card to-muted/20 p-3.5 sm:p-4 shadow-sm space-y-3"
            data-testid="unified-action-bar"
          >
            {/* Top Row: Personal Investment Portfolio + PapaBinZ AI Waving Old Man + Live TSX 60 Benchmark */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                className={`h-10 px-4 text-xs sm:text-sm font-bold gap-2 rounded-xl bg-gradient-to-r from-fuchsia-600 to-purple-600 hover:from-fuchsia-700 hover:to-purple-700 text-white border-0 shadow-md transition-all hover:-translate-y-0.5 ${
                  quickPanel === "personal-portfolio"
                    ? "ring-2 ring-offset-2 ring-fuchsia-500"
                    : ""
                }`}
                onClick={() => handleToggleQuickPanel("personal-portfolio")}
                data-testid="btn-toggle-personal-portfolio"
              >
                <Briefcase className="w-4 h-4" />
                <span>Personal Investment Portfolio</span>
                {personalPortfolioCount > 0 && (
                  <span className="num text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/25 text-white">
                    {personalPortfolioCount}
                  </span>
                )}
                {quickPanel === "personal-portfolio" ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </Button>
              </div>

              {data?.benchmark && (
                <div className="text-xs text-muted-foreground flex items-center gap-2 shrink-0 rounded-full border bg-muted/40 px-3 py-1.5">
                  <span className="font-medium">TSX 60 (XIU.TO):</span>
                  <span className="num font-bold text-foreground">
                    {formatCAD(data.benchmark.price)}
                  </span>
                  <span className="num text-emerald-600 dark:text-emerald-400 font-semibold">
                    20Y {formatPct(data.benchmark.priceCagr20Y, true)}
                  </span>
                </div>
              )}
            </div>

            {/* Main Navigation Tabs (Top Pick sits directly beneath Personal Investment Portfolio) */}
            <div className="border-t border-border/60 pt-3">
              <TabsList
                className="flex flex-wrap items-center gap-2 bg-transparent p-0 h-auto justify-start"
                data-testid="tabs-main-nav"
              >
                <TabsTrigger
                  value="top-pick"
                  className="h-9 px-3.5 text-xs sm:text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white data-[state=active]:bg-emerald-700 data-[state=active]:text-white data-[state=active]:ring-2 data-[state=active]:ring-offset-2 data-[state=active]:ring-emerald-500 shadow-sm transition-all hover:-translate-y-0.5"
                  data-testid="tab-top-pick"
                >
                  Top Pick
                </TabsTrigger>
                <TabsTrigger
                  value="screener"
                  className="h-9 px-3.5 text-xs sm:text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white data-[state=active]:bg-blue-700 data-[state=active]:text-white data-[state=active]:ring-2 data-[state=active]:ring-offset-2 data-[state=active]:ring-blue-500 shadow-sm transition-all hover:-translate-y-0.5"
                  data-testid="tab-screener"
                >
                  Screener
                </TabsTrigger>
                <TabsTrigger
                  value="canadian-etfs"
                  className="h-9 px-3.5 text-xs sm:text-sm font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white data-[state=active]:bg-teal-700 data-[state=active]:text-white data-[state=active]:ring-2 data-[state=active]:ring-offset-2 data-[state=active]:ring-teal-500 shadow-sm transition-all hover:-translate-y-0.5"
                  data-testid="tab-canadian-etfs"
                >
                  Canadian ETFs
                </TabsTrigger>
                <TabsTrigger
                  value="simulator"
                  className="h-9 px-3.5 text-xs sm:text-sm font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white data-[state=active]:bg-indigo-700 data-[state=active]:text-white data-[state=active]:ring-2 data-[state=active]:ring-offset-2 data-[state=active]:ring-indigo-500 shadow-sm transition-all hover:-translate-y-0.5"
                  data-testid="tab-simulator"
                >
                  Simulator
                </TabsTrigger>
                <TabsTrigger
                  value="backtest"
                  className="h-9 px-3.5 text-xs sm:text-sm font-semibold rounded-lg bg-purple-600 hover:bg-purple-700 text-white data-[state=active]:bg-purple-700 data-[state=active]:text-white data-[state=active]:ring-2 data-[state=active]:ring-offset-2 data-[state=active]:ring-purple-500 shadow-sm transition-all hover:-translate-y-0.5"
                  data-testid="tab-backtest"
                >
                  Backtest
                </TabsTrigger>
                <TabsTrigger
                  value="saved"
                  className="h-9 px-3.5 text-xs sm:text-sm font-semibold rounded-lg bg-slate-700 hover:bg-slate-800 text-white data-[state=active]:bg-slate-800 data-[state=active]:text-white data-[state=active]:ring-2 data-[state=active]:ring-offset-2 data-[state=active]:ring-slate-500 shadow-sm transition-all hover:-translate-y-0.5"
                  data-testid="tab-saved"
                >
                  Plans
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Quick-Access Research & Tools Row */}
            <div className="border-t border-border/60 pt-3 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleToggleQuickPanel("oldest-profitable")}
                title="Oldest and most profitable Canadian TSX stock (founded before 1900)"
                aria-label="Oldest and most profitable Canadian TSX stock"
                data-testid="btn-oldest-profitable-round"
                className={`w-[58px] h-[58px] rounded-full btn-multicolor-flash text-white font-extrabold flex flex-col items-center justify-center leading-tight border-2 border-white/85 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 ${
                  quickPanel === "oldest-profitable"
                    ? "ring-4 ring-offset-2 ring-amber-400 scale-105"
                    : ""
                }`}
              >
                <Crown className="w-3.5 h-3.5 mb-0.5 drop-shadow" />
                <span className="text-[9.5px] font-mono font-extrabold tracking-tight">
                  1817+
                </span>
                <span className="text-[8px] font-extrabold uppercase tracking-tight">
                  TOP GAIN
                </span>
              </button>

              <div className="flex-1 flex flex-wrap items-center gap-2 min-w-[240px]">
                <Button
                  size="sm"
                  className={`h-9 px-3 text-xs font-semibold gap-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white border-0 shadow-sm transition-all hover:-translate-y-0.5 ${
                    quickPanel === "top5"
                      ? "ring-2 ring-offset-2 ring-green-500"
                      : ""
                  }`}
                  onClick={() => handleToggleQuickPanel("top5")}
                  data-testid="btn-toggle-top5-today"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  <span>Top 5 TSX Picks Today</span>
                  {quickPanel === "top5" ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </Button>
                <Button
                  size="sm"
                  className={`h-9 px-3 text-xs font-semibold gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white border-0 shadow-sm transition-all hover:-translate-y-0.5 ${
                    quickPanel === "defensive"
                      ? "ring-2 ring-offset-2 ring-sky-500"
                      : ""
                  }`}
                  onClick={() => handleToggleQuickPanel("defensive")}
                  data-testid="btn-toggle-top10-defensive"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Top 10 Defensive (TSX)</span>
                  {quickPanel === "defensive" ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </Button>
                <Button
                  size="sm"
                  className={`h-9 px-3 text-xs font-semibold gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white border-0 shadow-sm transition-all hover:-translate-y-0.5 ${
                    quickPanel === "top10-etfs"
                      ? "ring-2 ring-offset-2 ring-rose-500"
                      : ""
                  }`}
                  onClick={() => handleToggleQuickPanel("top10-etfs")}
                  data-testid="btn-toggle-top10-etfs"
                >
                  <Landmark className="w-3.5 h-3.5" />
                  <span>Top 10 Canadian Dividend ETF</span>
                  {quickPanel === "top10-etfs" ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </Button>
                <Button
                  size="sm"
                  className={`h-9 px-3 text-xs font-semibold gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white border-0 shadow-sm transition-all hover:-translate-y-0.5 ${
                    quickPanel === "best-all-around-etf"
                      ? "ring-2 ring-offset-2 ring-cyan-500"
                      : ""
                  }`}
                  onClick={() => handleToggleQuickPanel("best-all-around-etf")}
                  data-testid="btn-toggle-best-all-around-etf"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>Best All-Around ETF</span>
                  {quickPanel === "best-all-around-etf" ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </Button>
                <Button
                  size="sm"
                  className={`h-auto min-h-9 py-1.5 max-w-full whitespace-normal text-left px-3 text-xs font-semibold gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white border-0 shadow-sm transition-all hover:-translate-y-0.5 ${
                    quickPanel === "low-cost-long-run"
                      ? "ring-2 ring-offset-2 ring-indigo-500"
                      : ""
                  }`}
                  onClick={() => handleToggleQuickPanel("low-cost-long-run")}
                  data-testid="btn-toggle-low-cost-long-run"
                >
                  <Coins className="w-3.5 h-3.5" />
                  <span>Best Low Cost Stocks with good history long run</span>
                  {quickPanel === "low-cost-long-run" ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </Button>
                <Button
                  size="sm"
                  className="h-9 px-3 text-xs font-semibold gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white border-0 shadow-sm transition-all hover:-translate-y-0.5"
                  onClick={() => handleJumpToSection("day7-best6-card")}
                  data-testid="btn-jump-day7-best6"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>7th-of-Month Best 6</span>
                </Button>
                <Button
                  size="sm"
                  className="h-9 px-3 text-xs font-semibold gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white border-0 shadow-sm transition-all hover:-translate-y-0.5"
                  onClick={() => handleJumpToSection("stock-payout-calendar")}
                  data-testid="btn-jump-payout-calendar"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Dividend Calendar</span>
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5 pl-2">
                <button
                  type="button"
                  onClick={() => handleToggleQuickPanel("canada-search")}
                  title="World Search Stocks: TSX, TSXV, NYSE, NASDAQ, EPA and LSE"
                  aria-label="World Search Stocks on all supported exchanges"
                  data-testid="btn-maple-canada-search"
                  className={`w-[76px] h-[76px] rounded-full text-white font-extrabold flex flex-col items-center justify-center leading-none border-2 border-white/90 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 bg-[radial-gradient(circle_at_30%_25%,#38bdf8,#2563eb_55%,#1e3a8a)] shadow-[0_0_18px_4px_rgba(56,189,248,0.55)] ${
                    quickPanel === "canada-search"
                      ? "ring-4 ring-offset-2 ring-sky-400 scale-105"
                      : ""
                  }`}
                >
                  <Globe className="w-5 h-5 mb-1 drop-shadow" />
                  <span className="text-[10px] tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">WORLD</span>
                  <span className="text-[8.5px] tracking-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">SEARCH</span>
                  <span className="text-[8.5px] tracking-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">STOCKS</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleQuickPanel("metal-etfs")}
                  title="Canada's ETFs for Metal Exposure: gold, silver, miners, base metals, uranium, lithium"
                  aria-label="Canada's ETFs for Metal Exposure"
                  data-testid="btn-metal-etfs-round"
                  className={`w-[66px] h-[66px] rounded-full font-extrabold flex flex-col items-center justify-center leading-none border-2 border-white/90 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 text-black bg-[radial-gradient(circle_at_30%_25%,#fde68a,#f59e0b_50%,#b45309)] shadow-[0_0_16px_3px_rgba(245,158,11,0.55)] ${
                    quickPanel === "metal-etfs" ? "ring-4 ring-offset-2 ring-amber-400 scale-105" : ""
                  }`}
                >
                  <Gem className="w-4 h-4 mb-0.5" />
                  <span className="text-[9.5px] tracking-tight">METAL</span>
                  <span className="text-[8.5px] tracking-tight mt-0.5">ETFs CA</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleQuickPanel("dividend-calculator")}
                  title="Dividend Revenue Calculator: pick your own income fund and backup fund, then plan your monthly income"
                  aria-label="Dividend Revenue Calculator"
                  data-testid="btn-dividend-calculator-round"
                  className={`w-[72px] h-[72px] rounded-full text-white font-extrabold flex flex-col items-center justify-center leading-none border-2 border-white/90 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 bg-[radial-gradient(circle_at_30%_25%,#6ee7b7,#059669_55%,#064e3b)] shadow-[0_0_16px_3px_rgba(16,185,129,0.55)] ${
                    quickPanel === "dividend-calculator" ? "ring-4 ring-offset-2 ring-emerald-400 scale-105" : ""
                  }`}
                >
                  <Calculator className="w-4 h-4 mb-0.5 drop-shadow" />
                  <span className="text-[8.5px] tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">DIVIDEND</span>
                  <span className="text-[8px] tracking-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">REVENUE</span>
                  <span className="text-[6.5px] tracking-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">CALCULATOR</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleQuickPanel("quick-projection")}
                  title="Quick Projection: search a stock or ETF, shares, 0 to 50 years, market loss, total"
                  aria-label="Quick Projection"
                  data-testid="btn-quick-projection-round"
                  className={`w-[66px] h-[66px] rounded-full text-white font-extrabold flex flex-col items-center justify-center leading-none border-2 border-white/90 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 bg-[radial-gradient(circle_at_30%_25%,#fda4af,#e11d48_55%,#881337)] shadow-[0_0_16px_3px_rgba(225,29,72,0.55)] ${
                    quickPanel === "quick-projection" ? "ring-4 ring-offset-2 ring-rose-400 scale-105" : ""
                  }`}
                >
                  <TrendingUp className="w-4 h-4 mb-0.5 drop-shadow" />
                  <span className="text-[8.5px] tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">QUICK</span>
                  <span className="text-[7px] tracking-tight mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">PROJECTION</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleQuickPanel("oldest-etf")}
                  title="Oldest Canadian Equity ETF and best Dividend Yield / MER (TSX)"
                  aria-label="Oldest Canadian Equity ETF and best Dividend Yield / MER"
                  data-testid="btn-oldest-etf-round"
                  className={`w-[58px] h-[58px] rounded-full btn-multicolor-flash text-white font-extrabold flex flex-col items-center justify-center leading-tight border-2 border-white/85 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 ${
                    quickPanel === "oldest-etf"
                      ? "ring-4 ring-offset-2 ring-teal-400 scale-105"
                      : ""
                  }`}
                >
                  <Landmark className="w-3.5 h-3.5 mb-0.5 drop-shadow" />
                  <span className="text-[9.5px] font-mono font-extrabold tracking-tight">
                    1999+
                  </span>
                  <span className="text-[8px] font-extrabold uppercase tracking-tight">
                    ETF · MER
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleQuickPanel("us-legends-cdr")}
                  title="Oldest & Most Profitable US Stocks in History available on the TSX as CDRs"
                  aria-label="Oldest and Most Profitable US Stocks on the TSX (CDRs)"
                  data-testid="btn-us-legends-cdr-round"
                  className={`w-[58px] h-[58px] rounded-full text-white font-extrabold flex flex-col items-center justify-center leading-tight border-2 border-white/85 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 bg-[radial-gradient(circle_at_30%_25%,#60a5fa,#1d4ed8_50%,#b91c1c)] shadow-[0_0_14px_2px_rgba(29,78,216,0.5)] ${
                    quickPanel === "us-legends-cdr" ? "ring-4 ring-offset-2 ring-blue-400 scale-105" : ""
                  }`}
                >
                  <Crown className="w-3.5 h-3.5 mb-0.5 drop-shadow" />
                  <span className="text-[9.5px] font-mono font-extrabold tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                    1799+
                  </span>
                  <span className="text-[8px] font-extrabold uppercase tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                    US · CDR
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Instant Panel Output Right Below Colored Buttons */}
          <div id="quick-panel-anchor" className="scroll-mt-28" />
          {quickPanel === "quick-projection" && (
            <QuickProjectionPanel stocks={allSimulatorStocks} onClose={() => setQuickPanel("none")} />
          )}
          {quickPanel === "us-legends-cdr" && (
            <UsLegendsCdrPanel onClose={() => setQuickPanel("none")} />
          )}
          {quickPanel === "dividend-calculator" && (
            <div className="mb-6">
              <HhicIncomePlanner
                onClose={() => setQuickPanel("none")}
                onLoadStocks={handleLoadPlanStocks}
              />
            </div>
          )}
          <QuickPanelsDrawer
            activePanel={quickPanel}
            onClose={() => setQuickPanel("none")}
            stocks={allSimulatorStocks}
            basketSymbols={allocations.map((a) => a.symbol)}
            onInspectStock={(sym) => setInspectSymbol(sym)}
            onSimulateSingleStock={handleSimulateSingleStock}
            onToggleBasket={toggleBasketStock}
            onAddCustomStock={handleAddCustomStock}
            onOpenEtfsTab={() => setActiveTab("canadian-etfs")}
          />

          {/* TAB 0: BUFFETT TOP PICK SPOTLIGHT */}
          <div id="tab-content-anchor" className="scroll-mt-28" />
          <TabsContent value="top-pick" className="space-y-5 mt-0">
            {isLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-72 w-full" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Skeleton className="h-44 w-full" />
                  <Skeleton className="h-44 w-full" />
                </div>
              </div>
            ) : (
              <TopPickTab
                stocks={stocks}
                monthlyContribution={monthlyContribution}
                startingAmount={startingAmount}
                basketSymbols={allocations.map((a) => a.symbol)}
                onInspectStock={(sym) => setInspectSymbol(sym)}
                onSimulateSingleStock={handleSimulateSingleStock}
                onToggleBasket={toggleBasketStock}
              />
            )}
          </TabsContent>

          {/* TAB 1: SCREENER */}
          <TabsContent value="screener" className="space-y-5 mt-0">
            {/* Top 4 KPI Cards */}
            {isLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-24 w-full" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>TSX Dividend Leaders</span>
                      <Landmark className="w-4 h-4 text-primary" />
                    </div>
                    <div className="num text-xl font-bold mt-1.5" data-testid="kpi-universe-count">
                      {stocks.length}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      18 legacy (pre-1973) + 6 modern leaders
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Avg. Dividend Yield (TTM)</span>
                      <BarChart3 className="w-4 h-4 text-primary" />
                    </div>
                    <div className="num text-xl font-bold mt-1.5 text-primary" data-testid="kpi-avg-yield">
                      {formatPct(kpis.avgYield)}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      Eligible Canadian dividends
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Median 20Y Return Proxy</span>
                      <TrendingUp className="w-4 h-4 text-primary" />
                    </div>
                    <div className="num text-xl font-bold mt-1.5" data-testid="kpi-median-cagr">
                      {formatPct(kpis.medianCagr20Y, true)}
                      <span className="text-xs font-normal text-muted-foreground">/yr</span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      20Y Price CAGR + TTM Yield
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Top Compounding Rank</span>
                      <Award className="w-4 h-4 text-primary" />
                    </div>
                    <div className="text-xl font-bold mt-1.5 truncate" data-testid="kpi-top-stock">
                      {kpis.topStock ? (
                        <>
                          <span className="num text-primary">{kpis.topStock.shortTicker}</span>{" "}
                          <span className="text-sm font-medium text-muted-foreground">
                            ({kpis.topStock.compoundingScore}/100)
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 truncate">
                      {kpis.topStock?.name ?? "Loading live TSX rankings..."}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* Filters Bar + Add Any Canadian Stock / ETF */}
            <Card>
              <CardContent className="p-4 space-y-3">
                {/* Add Any Canadian Stock or ETF to Screener & Simulator */}
                <div className="pb-3 border-b space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      Add Any Canadian Stock or ETF (TSX · TSXV · Cboe)
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Screen any Canadian security live and check its box to send it to the Simulator
                    </span>
                  </div>
                  <div className="relative">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={screenerTickerInput}
                          onChange={(e) => {
                            setScreenerTickerInput(e.target.value);
                            setShowScreenerSuggestions(true);
                          }}
                          onFocus={() => setShowScreenerSuggestions(true)}
                          onBlur={() => {
                            window.setTimeout(() => setShowScreenerSuggestions(false), 180);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddScreenerTicker();
                            }
                          }}
                          placeholder="Add any Canadian stock or ETF (e.g. SHOP, ZEB, XEQT, VDY, HHIC, AC, CASH)..."
                          className="pl-9 h-9 text-sm"
                          data-testid="input-screener-any-canadian"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="h-9 px-3 gap-1.5 shrink-0"
                        onClick={() => handleAddScreenerTicker()}
                        disabled={addingScreenerTicker || !screenerTickerInput.trim()}
                        data-testid="btn-screener-add-canadian"
                      >
                        {addingScreenerTicker ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        Add to Screener
                      </Button>
                    </div>

                    {showScreenerSuggestions && screenerSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-md border bg-popover shadow-lg max-h-60 overflow-y-auto divide-y">
                        {screenerSuggestions.map((m) => (
                          <button
                            key={`${m.symbol}-${m.exchange}`}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleAddScreenerTicker(m.shortTicker);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-accent/60 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="num font-bold text-primary shrink-0">
                                {m.shortTicker}
                              </span>
                              <span className="truncate text-foreground">{m.name}</span>
                            </div>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                              {m.exchange}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Filter Screener table by ticker, company, or sector..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-9 h-9 text-sm"
                      data-testid="input-search-stocks"
                    />
                  </div>

                  <Select value={minYield} onValueChange={setMinYield}>
                    <SelectTrigger className="w-40 h-9 text-xs" data-testid="select-min-yield">
                      <SelectValue placeholder="Min Yield" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">Any Yield</SelectItem>
                      <SelectItem value="2">Yield ≥ 2.0%</SelectItem>
                      <SelectItem value="3">Yield ≥ 3.0%</SelectItem>
                      <SelectItem value="4">Yield ≥ 4.0%</SelectItem>
                    </SelectContent>
                  </Select>

                  <Select
                    value={sortKey}
                    onValueChange={(v) => {
                      setSortKey(v as SortKey);
                      setSortAsc(v === "pe");
                    }}
                  >
                    <SelectTrigger className="w-48 h-9 text-xs" data-testid="select-sort-by">
                      <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="buffettScore">Sort: PapaBinZ Quality + Value</SelectItem>
                      <SelectItem value="changesPercentage">Sort: Today's Top Movers (%)</SelectItem>
                      <SelectItem value="discountFromHighPct">Sort: Biggest Pullback (52W Dip)</SelectItem>
                      <SelectItem value="valueScore">Sort: Margin of Safety</SelectItem>
                      <SelectItem value="qualityScore">Sort: Business Quality</SelectItem>
                      <SelectItem value="compoundingScore">Sort: Compounding Score</SelectItem>
                      <SelectItem value="estTotalReturn20Y">Sort: 20Y Return Proxy</SelectItem>
                      <SelectItem value="dpsCagr5Y">Sort: 5Y Div Growth</SelectItem>
                      <SelectItem value="dividendYieldTTM">Sort: Dividend Yield</SelectItem>
                      <SelectItem value="exDividendDate">Sort: Next Ex-Dividend Date</SelectItem>
                      <SelectItem value="priceCagr20Y">Sort: 20Y Price CAGR</SelectItem>
                      <SelectItem value="consecutiveIncreaseYears">Sort: Div Increase Streak</SelectItem>
                      <SelectItem value="pe">Sort: P/E Valuation</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Today's Top 10 Quick-Sort Presets */}
                <div
                  className="flex flex-wrap items-center gap-1.5 pt-1 border-t"
                  data-testid="bar-todays-top-10"
                >
                  <span className="text-xs font-semibold text-foreground mr-1">
                    Today's Top 10:
                  </span>
                  <Button
                    size="sm"
                    variant={sortKey === "buffettScore" && pageSize === 10 ? "default" : "outline"}
                    className="h-7 text-xs px-2.5"
                    onClick={() => applyTop10Preset("buffettScore", false)}
                    data-testid="preset-top10-papabinz"
                  >
                    Best 10 Overall
                  </Button>
                  <Button
                    size="sm"
                    variant={sortKey === "changesPercentage" && pageSize === 10 ? "default" : "outline"}
                    className="h-7 text-xs px-2.5"
                    onClick={() => applyTop10Preset("changesPercentage", false)}
                    data-testid="preset-top10-movers"
                  >
                    Today's Movers (%)
                  </Button>
                  <Button
                    size="sm"
                    variant={sortKey === "discountFromHighPct" && pageSize === 10 ? "default" : "outline"}
                    className="h-7 text-xs px-2.5"
                    onClick={() => applyTop10Preset("discountFromHighPct", true)}
                    data-testid="preset-top10-dip"
                  >
                    Biggest 52W Dips
                  </Button>
                  <Button
                    size="sm"
                    variant={sortKey === "dividendYieldTTM" && pageSize === 10 ? "default" : "outline"}
                    className="h-7 text-xs px-2.5"
                    onClick={() => applyTop10Preset("dividendYieldTTM", false)}
                    data-testid="preset-top10-yield"
                  >
                    Top 10 Yield
                  </Button>
                  <Button
                    size="sm"
                    variant={sortKey === "exDividendDate" && pageSize === 10 ? "default" : "outline"}
                    className="h-7 text-xs px-2.5"
                    onClick={() => applyTop10Preset("exDividendDate", false)}
                    data-testid="preset-top10-exdiv"
                  >
                    Next 10 Ex-Div
                  </Button>
                </div>

                {/* Sector Pills + Color-Graded Risk Scale Legend */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {SECTORS.map((sec) => (
                      <Button
                        key={sec}
                        size="sm"
                        variant={sectorFilter === sec ? "default" : "outline"}
                        onClick={() => setSectorFilter(sec)}
                        className="h-7 text-xs px-2.5"
                        data-testid={`filter-sector-${sec.toLowerCase().replace(/[^a-z]/g, "-")}`}
                      >
                        {sec}
                      </Button>
                    ))}
                  </div>
                  <RiskScaleLegend />
                </div>
              </CardContent>
            </Card>

            {/* Screener Table */}
            <Card className="overflow-hidden">
              {isLoading ? (
                <div className="p-6 space-y-3">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : isError ? (
                <div className="p-12 text-center space-y-3">
                  <div className="text-sm text-destructive font-medium">
                    Unable to load live TSX financial data.
                  </div>
                  <Button size="sm" variant="outline" onClick={() => refetch()}>
                    Retry
                  </Button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-screener">
                    <thead className="bg-muted/60 text-xs text-muted-foreground border-b sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-3 text-center w-10">
                          <span className="sr-only">Basket</span>
                        </th>
                        <th className="px-3 py-3 text-left font-medium">Company &amp; Heritage</th>
                        <th className="px-2 py-3 text-center font-medium w-16">Risk</th>
                        <th className="px-3 py-3 text-right font-medium">Price (CAD)</th>
                        <th
                          className="px-3 py-3 text-right font-medium cursor-pointer hover:text-foreground"
                          onClick={() => handleHeaderSort("dividendYieldTTM")}
                        >
                          <span className="inline-flex items-center gap-1">
                            Yield <ArrowUpDown className="w-3 h-3" />
                          </span>
                        </th>
                        <th
                          className="px-3 py-3 text-left font-medium cursor-pointer hover:text-foreground whitespace-nowrap"
                          onClick={() => handleHeaderSort("exDividendDate")}
                        >
                          <span className="inline-flex items-center gap-1">
                            Ex-Div Date <ArrowUpDown className="w-3 h-3" />
                          </span>
                        </th>
                        <th
                          className="px-3 py-3 text-right font-medium cursor-pointer hover:text-foreground"
                          onClick={() => handleHeaderSort("dpsCagr5Y")}
                        >
                          <span className="inline-flex items-center gap-1">
                            5Y Div Gr <ArrowUpDown className="w-3 h-3" />
                          </span>
                        </th>
                        <th
                          className="px-3 py-3 text-right font-medium cursor-pointer hover:text-foreground"
                          onClick={() => handleHeaderSort("priceCagr20Y")}
                        >
                          <span className="inline-flex items-center gap-1">
                            20Y Price <ArrowUpDown className="w-3 h-3" />
                          </span>
                        </th>
                        <th className="px-3 py-3 text-right font-medium">Payout</th>
                        <th
                          className="px-3 py-3 text-right font-medium cursor-pointer hover:text-foreground"
                          onClick={() => handleHeaderSort("pe")}
                        >
                          <span className="inline-flex items-center gap-1">
                            P/E <ArrowUpDown className="w-3 h-3" />
                          </span>
                        </th>
                        <th className="px-3 py-3 text-center font-medium">20Y Trend</th>
                        <th
                          className="px-3 py-3 text-right font-medium cursor-pointer hover:text-foreground"
                          onClick={() => handleHeaderSort("buffettScore")}
                        >
                          <span className="inline-flex items-center gap-1">
                            Score <ArrowUpDown className="w-3 h-3" />
                          </span>
                        </th>
                        <th className="px-3 py-3 text-right font-medium">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {visibleStocks.map((stock) => {
                        const selected = basketSet.has(stock.symbol);
                        return (
                          <tr
                            key={stock.symbol}
                            className={`transition-colors hover:bg-muted/35 ${
                              selected ? "bg-accent/25" : ""
                            }`}
                            data-testid={`row-stock-${stock.shortTicker}`}
                          >
                            <td className="px-3 py-3 text-center">
                              <Checkbox
                                checked={selected}
                                onCheckedChange={() => toggleBasketStock(stock.symbol)}
                                aria-label={`Include ${stock.name} in basket`}
                                data-testid={`checkbox-stock-${stock.shortTicker}`}
                              />
                            </td>
                            <td className="px-3 py-3 min-w-[210px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <a
                                  href={getStockQuoteUrl(stock.shortTicker)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Open ${stock.shortTicker} on TMX Money`}
                                  className="group flex items-center gap-2 hover:underline cursor-pointer"
                                >
                                  <span className="num text-xs font-semibold px-1.5 py-0.5 rounded bg-accent text-accent-foreground group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                                    {stock.shortTicker}
                                  </span>
                                  <span className="font-medium text-left truncate max-w-[170px] group-hover:text-primary transition-colors">
                                    {stock.name}
                                  </span>
                                  <ExternalLink className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                                </a>
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2">
                                {stock.dividendKingOrAristocrat === "Custom TSX / ETF" ? (
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px] px-1.5 py-0 h-4 bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300"
                                  >
                                    Custom TSX / ETF
                                  </Badge>
                                ) : (
                                  <>
                                    <span>{stock.sector}</span>
                                    <span>·</span>
                                    <span>Est. {stock.foundedYear}</span>
                                    <span>·</span>
                                    <span>{stock.consecutiveIncreaseYears}y raises</span>
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="px-2 py-3 text-center align-middle whitespace-nowrap" data-testid={`risk-cell-${stock.shortTicker}`}>
                              <RiskBadge risk={computeStockRisk(stock)} compact />
                            </td>
                            <td className="px-3 py-3 text-right whitespace-nowrap">
                              <div className="num font-medium">{formatCAD(stock.price)}</div>
                              <div
                                className={`num text-[11px] ${
                                  (stock.changesPercentage ?? 0) >= 0
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-destructive"
                                }`}
                              >
                                {formatPct(stock.changesPercentage, true)}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right num font-semibold text-primary whitespace-nowrap">
                              {formatPct(stock.dividendYieldTTM)}
                            </td>
                            <td className="px-3 py-3 text-left whitespace-nowrap">
                              <div
                                className={`num text-xs font-medium ${
                                  stock.exDividendIsUpcoming
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {stock.exDividendDate
                                  ? `${stock.exDividendIsUpcoming ? "" : "Last: "}${formatShortDate(stock.exDividendDate)}`
                                  : "—"}
                              </div>
                              <div className="num text-[11px] text-muted-foreground">
                                {formatDeclaredDividend(
                                  stock.declaredDividendAmount,
                                  stock.declaredDividendCurrency,
                                  stock.estDividendPerPayout,
                                  stock.dividendFrequency
                                )}
                                {stock.dividendPayDate
                                  ? ` · Pay ${formatShortDate(stock.dividendPayDate).replace(/, \d{4}$/, "")} (${stock.dividendPayMonths})`
                                  : ` · ${stock.dividendPayMonths}`}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right num whitespace-nowrap">
                              {formatPct(stock.dpsCagr5Y, true)}
                            </td>
                            <td className="px-3 py-3 text-right num whitespace-nowrap">
                              {formatPct(stock.priceCagr20Y, true)}
                            </td>
                            <td className="px-3 py-3 text-right num whitespace-nowrap">
                              {stock.payoutRatio !== null ? `${stock.payoutRatio}%` : "—"}
                            </td>
                            <td className="px-3 py-3 text-right num whitespace-nowrap">
                              {stock.pe !== null ? `${stock.pe.toFixed(1)}x` : "—"}
                            </td>
                            <td className="px-3 py-3 text-center">
                              <Sparkline
                                data={stock.sparkline}
                                positive={(stock.priceCagr20Y ?? 0) >= 0}
                              />
                            </td>
                            <td className="px-3 py-3 text-right whitespace-nowrap">
                              <div className="flex flex-col items-end gap-0.5">
                                <Badge
                                  variant={
                                    (stock.buffettScore ?? 0) >= 75
                                      ? "default"
                                      : "secondary"
                                  }
                                  className="num font-semibold"
                                >
                                  {stock.buffettScore ?? "—"}
                                </Badge>
                                <span className="text-[10px] text-muted-foreground num">
                                  Q{stock.qualityScore ?? "—"} · V{stock.valueScore ?? "—"}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right">
                              {stock.dividendKingOrAristocrat === "Custom TSX / ETF" ? (
                                <div className="inline-flex items-center gap-1">
                                  <a
                                    href={getStockQuoteUrl(stock.shortTicker)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Open ${stock.shortTicker} on TMX Money`}
                                    className="inline-flex items-center justify-center h-8 w-8 rounded-md hover:bg-accent text-muted-foreground hover:text-primary"
                                  >
                                    <ExternalLink className="w-4 h-4" />
                                  </a>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                    onClick={() => handleRemoveCustomStock(stock.symbol)}
                                    aria-label={`Remove ${stock.name}`}
                                    data-testid={`button-remove-custom-${stock.shortTicker}`}
                                  >
                                    <X className="w-4 h-4" />
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8"
                                  onClick={() => setInspectSymbol(stock.symbol)}
                                  aria-label={`Inspect ${stock.name}`}
                                  data-testid={`button-inspect-${stock.shortTicker}`}
                                >
                                  <Eye className="w-4 h-4" />
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredStocks.length === 0 && (
                        <tr>
                          <td
                            colSpan={13}
                            className="px-4 py-12 text-center text-sm text-muted-foreground"
                          >
                            No TSX companies match your current filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              {!isLoading && !isError && filteredStocks.length > 0 && (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t bg-muted/20 text-xs"
                  data-testid="screener-pagination"
                >
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span>
                      Showing{" "}
                      <span className="num font-semibold text-foreground">
                        {(safePage - 1) * pageSize + 1}–
                        {Math.min(safePage * pageSize, filteredStocks.length)}
                      </span>{" "}
                      of{" "}
                      <span className="num font-semibold text-foreground">
                        {filteredStocks.length}
                      </span>{" "}
                      stocks
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1" role="group" aria-label="Rows per page">
                      <span className="text-muted-foreground mr-1">Show:</span>
                      {[
                        { label: "Top 10", value: 10 },
                        { label: "Top 20", value: 20 },
                        { label: `All (${filteredStocks.length})`, value: 999 },
                      ].map((opt) => (
                        <Button
                          key={opt.value}
                          size="sm"
                          variant={pageSize === opt.value ? "default" : "outline"}
                          className="h-7 px-2.5 text-xs"
                          onClick={() => {
                            setPageSize(opt.value);
                            setCurrentPage(1);
                          }}
                          data-testid={`button-pagesize-${opt.value}`}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>

                    {totalPages > 1 && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          disabled={safePage <= 1}
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          data-testid="button-page-prev"
                        >
                          Prev
                        </Button>
                        <span className="num text-muted-foreground px-1">
                          {safePage} / {totalPages}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          disabled={safePage >= totalPages}
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          data-testid="button-page-next"
                        >
                          Next
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Card>

            {/* Methodology Footer Note */}
            <div className="text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2 px-1">
              <span>
                Compounding Score (0–100) weights 20Y return proxy (35%), 5Y dividend growth (25%),
                yield &amp; payout safety (20%), and 50+ year corporate longevity &amp; raise streak (20%).
              </span>
              <span>
                Source: {data?.source ?? "Live TSX Market Data"} · Historical performance does not guarantee future returns.
              </span>
            </div>
          </TabsContent>

          {/* TAB 2: 20-YEAR SIMULATOR */}
          <TabsContent value="simulator" className="mt-0">
            <SimulatorTab
              stocks={allSimulatorStocks}
              allocations={allocations}
              onChangeAllocations={setAllocations}
              onAddCustomStock={handleAddCustomStock}
              monthlyContribution={monthlyContribution}
              onChangeMonthlyContribution={setMonthlyContribution}
              startingAmount={startingAmount}
              onChangeStartingAmount={setStartingAmount}
              horizonYears={horizonYears}
              onChangeHorizonYears={setHorizonYears}
              dripEnabled={dripEnabled}
              onChangeDripEnabled={setDripEnabled}
              accountType={accountType}
              onChangeAccountType={setAccountType}
              scenario={scenario}
              onChangeScenario={setScenario}
            />
          </TabsContent>

          {/* TAB 2: OLDEST & BEST 100% CANADIAN EQUITY ETFS */}
          <TabsContent value="canadian-etfs" className="mt-0">
            <CanadianEtfsTab />
          </TabsContent>

          {/* TAB 3: 20-YEAR HISTORICAL BACKTEST */}
          <TabsContent value="backtest" className="mt-0">
            <BacktestTab
              allocations={allocations}
              monthlyContribution={monthlyContribution}
              startingAmount={startingAmount}
            />
          </TabsContent>

          {/* TAB 4: SAVED PLANS */}
          <TabsContent value="saved" className="mt-0">
            <SavedPlansTab stocks={allSimulatorStocks} onLoadPlan={handleLoadPlan} />
          </TabsContent>
        </Tabs>
          </>
        )}
      </main>

      {/* Global Informational Disclaimer Footer */}
      <footer
        className="border-t bg-muted/30 mt-8"
        data-testid="footer-disclaimer"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-2 text-xs text-muted-foreground leading-relaxed">
          <div className="font-semibold text-foreground uppercase tracking-wider text-[11px]">
            Important Disclaimer — For Informational &amp; Educational Purposes Only
          </div>
          <p>
            This application and all scores, rankings, labels, charts, historical backtests, and
            20-to-25-year compounding projections are provided strictly for general informational
            and educational purposes. Nothing on this site constitutes financial, investment, tax,
            or legal advice, nor a recommendation or solicitation to buy, sell, or hold any
            security.
          </p>
          <p>
            You are solely responsible for your own investment decisions. Always conduct your own
            independent research and consult a qualified, licensed Canadian financial advisor or
            tax professional before investing in a CELI/TFSA or any other account. Past
            performance, historical dividend streaks, and simulated DRIP projections do not
            guarantee future results. Market data is provided on an as-is basis without warranty of
            accuracy or completeness, and the creator of this tool assumes no liability for any
            financial loss arising from its use.
          </p>
        </div>
      </footer>

      {/* Stock Deep-Dive Modal */}
      <StockDetailModal
        symbol={inspectSymbol}
        onClose={() => setInspectSymbol(null)}
        inBasket={inspectSymbol ? basketSet.has(inspectSymbol) : false}
        onToggleBasket={toggleBasketStock}
      />

      {/* Floating PapaBinZ AI face + chat. On PC main page the chat is docked in the thermometer, so hide these there. */}
      <div className={quickPanel === "personal-portfolio" ? "" : "lg:hidden"} data-testid="papabinz-ai-floating-wrap">
      <FloatingPapaBinzAiButton
        onClick={() => setAiHelperOpen((v) => !v)}
        isOpen={aiHelperOpen}
      />

      {/* Free PapaBinZ AI Helper Chat Modal */}
      <PapaBinzAiChatModal
        open={aiHelperOpen}
        onClose={() => setAiHelperOpen(false)}
        stocks={allSimulatorStocks}
      />
      </div>
    </div>
  );
}
