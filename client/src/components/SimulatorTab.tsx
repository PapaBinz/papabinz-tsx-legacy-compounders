import { useEffect, useMemo, useState } from "react";
import type { StockScreenerRow, BasketAllocation } from "@shared/schema";
import { API_BASE } from "@/lib/presence";
import { getStockQuoteUrl } from "@/lib/quoteLinks";
import {
  computePortfolioAssumptions,
  runCompoundingSimulation,
  formatCAD,
  formatPct,
  type AccountType,
  type SimulationScenario,
} from "@/lib/compounding";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { saveLocalPlan } from "@/lib/localPlans";
import { useToast } from "@/hooks/use-toast";
import {
  Save,
  Scale,
  X,
  TrendingUp,
  Coins,
  Layers,
  Percent,
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  Loader2,
  ExternalLink,
} from "lucide-react";

interface BasketSearchSuggestion {
  symbol: string;
  shortTicker: string;
  name: string;
  exchange: string;
  fromUniverse?: boolean;
}

interface SimulatorTabProps {
  stocks: StockScreenerRow[];
  allocations: BasketAllocation[];
  onChangeAllocations: (next: BasketAllocation[]) => void;
  onAddCustomStock?: (stock: StockScreenerRow) => void;
  monthlyContribution: number;
  onChangeMonthlyContribution: (v: number) => void;
  startingAmount: number;
  onChangeStartingAmount: (v: number) => void;
  horizonYears: number;
  onChangeHorizonYears: (v: number) => void;
  dripEnabled: boolean;
  onChangeDripEnabled: (v: boolean) => void;
  accountType: AccountType;
  onChangeAccountType: (v: AccountType) => void;
  scenario: SimulationScenario;
  onChangeScenario: (v: SimulationScenario) => void;
}

export function SimulatorTab({
  stocks,
  allocations,
  onChangeAllocations,
  onAddCustomStock,
  monthlyContribution,
  onChangeMonthlyContribution,
  startingAmount,
  onChangeStartingAmount,
  horizonYears,
  onChangeHorizonYears,
  dripEnabled,
  onChangeDripEnabled,
  accountType,
  onChangeAccountType,
  scenario,
  onChangeScenario,
}: SimulatorTabProps) {
  const { toast } = useToast();
  const [showAllYears, setShowAllYears] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [planName, setPlanName] = useState("");
  const [planDesc, setPlanDesc] = useState("");

  // Custom ticker picker state for Basket
  const [tickerInput, setTickerInput] = useState("");
  const [addingTicker, setAddingTicker] = useState(false);
  const [searchMatches, setSearchMatches] = useState<BasketSearchSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    const q = tickerInput.trim();
    if (!q) {
      setSearchMatches([]);
      return;
    }
    const lower = q.toLowerCase();
    const localMatches: BasketSearchSuggestion[] = stocks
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
    setSearchMatches(localMatches);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/canadian-search?q=${encodeURIComponent(q)}`
        );
        if (!res.ok) return;
        const json = await res.json();
        const remote: BasketSearchSuggestion[] = (json.results ?? []).map(
          (r: any) => ({
            symbol: r.symbol,
            shortTicker: r.tmxSymbol || r.symbol.replace(/\.(TO|V|NE|CN)$/i, ""),
            name: r.name,
            exchange: r.exchange || "TSX",
            fromUniverse: false,
          })
        );
        const seen = new Set(localMatches.map((m) => m.shortTicker.toUpperCase()));
        const merged = [
          ...localMatches,
          ...remote.filter((r) => !seen.has(r.shortTicker.toUpperCase())),
        ].slice(0, 8);
        setSearchMatches(merged);
      } catch {
        // keep local matches if network fails
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [tickerInput, stocks]);

  const handleAddTicker = async (rawSymbol?: string) => {
    const cleaned = (rawSymbol ?? tickerInput).trim().toUpperCase();
    if (!cleaned) return;

    const bare = cleaned.replace(/\.(TO|V|NE|CN)$/i, "");
    const existingStock = stocks.find(
      (s) =>
        s.symbol.toUpperCase() === cleaned ||
        s.shortTicker.toUpperCase() === bare ||
        s.symbol.toUpperCase() === `${bare}.TO`
    );

    if (existingStock) {
      if (allocations.some((a) => a.symbol === existingStock.symbol)) {
        toast({
          title: `${existingStock.shortTicker} est déjà dans le Basket`,
          description: "Vous pouvez ajuster son pourcentage directement dans la liste.",
        });
      } else {
        const nextList = [...allocations, { symbol: existingStock.symbol, weight: 0 }];
        const eq = Number((100 / nextList.length).toFixed(1));
        onChangeAllocations(
          nextList.map((a, idx) => ({
            ...a,
            weight:
              idx === nextList.length - 1
                ? Number((100 - eq * (nextList.length - 1)).toFixed(1))
                : eq,
          }))
        );
        toast({
          title: `${existingStock.shortTicker} ajouté au Basket`,
          description: `${existingStock.name} a été ajouté avec pondération équilibrée.`,
        });
      }
      setTickerInput("");
      setShowSuggestions(false);
      return;
    }

    // Fetch live quote for any Canadian stock or ETF
    setAddingTicker(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/canadian-quote/${encodeURIComponent(bare)}`
      );
      if (!res.ok) {
        throw new Error("Ticker introuvable");
      }
      const q = await res.json();
      const shortTicker = (q.tmxSymbol || bare).toUpperCase();
      const symbol = shortTicker.includes(".") && /\.(TO|V|NE|CN)$/i.test(shortTicker)
        ? shortTicker
        : `${shortTicker}.TO`;

      if (allocations.some((a) => a.symbol.toUpperCase() === symbol)) {
        toast({
          title: `${shortTicker} est déjà dans le Basket`,
        });
        setTickerInput("");
        setShowSuggestions(false);
        return;
      }

      const yieldPct =
        typeof q.dividendYield === "number" && Number.isFinite(q.dividendYield)
          ? q.dividendYield
          : 0;
      const price = typeof q.price === "number" ? q.price : null;
      const estAnnualDiv =
        price !== null && yieldPct > 0 ? Number(((price * yieldPct) / 100).toFixed(2)) : null;

      const customRow: StockScreenerRow = {
        symbol,
        shortTicker,
        name: q.name || shortTicker,
        sector: "Financials",
        foundedYear: new Date().getFullYear(),
        dividendPaidSince: new Date().getFullYear(),
        consecutiveIncreaseYears: 0,
        dividendKingOrAristocrat: "Modern Compounder",
        dividendFrequency: "Quarterly",
        dividendPayMonths: "Variable",
        moatSummary: "Titre canadien ajouté manuellement par l'utilisateur.",
        fiftyYearThesis: "Titre personnalisé ajouté dans le panier de simulation.",
        price,
        currency: q.dividendCurrency || "CAD",
        change: q.change ?? null,
        changesPercentage: q.changesPercentage ?? null,
        marketCap: q.marketCap ?? null,
        pe: q.peRatio ?? null,
        eps: null,
        dividendYieldTTM: yieldPct,
        estDividendPerPayout: q.dividendAmount ?? null,
        estAnnualDividend: estAnnualDiv,
        declaredDividendAmount: q.dividendAmount ?? null,
        declaredDividendCurrency: q.dividendCurrency ?? "CAD",
        exDividendDate: q.exDividendDate ?? null,
        exDividendIsUpcoming: false,
        dividendPayDate: q.dividendPayDate ?? null,
        yearLow: q.yearLow ?? null,
        yearHigh: q.yearHigh ?? null,
        priceCagr5Y: 6.0,
        priceCagr10Y: 6.0,
        priceCagr20Y: 6.0,
        estTotalReturn20Y: Number((6.0 + yieldPct).toFixed(2)),
        dpsCagr5Y: yieldPct > 0 ? 4.0 : 0,
        epsCagr5Y: null,
        payoutRatio: null,
        maxDrawdown20Y: null,
        compoundingScore: 70,
        qualityScore: 42,
        valueScore: 28,
        buffettScore: 70,
        discountFromHighPct: null,
        buffettVerdict: "Fair Value",
        whyBuyNow: [],
        sparkline: [],
        day7Behavior: null,
        dataTimestamp: q.fetchedAt ?? new Date().toISOString(),
        status: "verified",
      };

      if (onAddCustomStock) {
        onAddCustomStock(customRow);
      } else {
        onChangeAllocations([...allocations, { symbol, weight: 10 }]);
      }

      toast({
        title: `${shortTicker} ajouté au Basket`,
        description: `${customRow.name}${price !== null ? ` · ${formatCAD(price)}` : ""}${
          yieldPct > 0 ? ` · Rendement ${yieldPct.toFixed(2)}%` : ""
        }`,
      });
      setTickerInput("");
      setShowSuggestions(false);
    } catch {
      toast({
        title: `Ticker "${cleaned}" introuvable`,
        description:
          "Vérifiez le symbole canadien TSX/TSXV (ex: SHOP, ZEB, VDY, HHIC, RY, XEQT).",
        variant: "destructive",
      });
    } finally {
      setAddingTicker(false);
    }
  };

  const assumptions = useMemo(
    () => computePortfolioAssumptions(stocks, allocations),
    [stocks, allocations]
  );

  const sim = useMemo(
    () =>
      runCompoundingSimulation({
        monthlyContribution,
        startingAmount,
        horizonYears,
        dripEnabled,
        accountType,
        scenario,
        startingYieldPct: assumptions.weightedYield,
        annualDivGrowthPct: assumptions.weightedDivGrowth,
        annualPriceGrowthPct: assumptions.weightedPriceGrowth,
      }),
    [
      monthlyContribution,
      startingAmount,
      horizonYears,
      dripEnabled,
      accountType,
      scenario,
      assumptions,
    ]
  );

  const savePlanMutation = useMutation({
    mutationFn: async () => {
      return saveLocalPlan({
        name: planName.trim() || `TSX Compounder Plan (${allocations.length} stocks)`,
        description: planDesc.trim(),
        tickersJson: JSON.stringify(allocations),
        monthlyContribution,
        startingAmount,
        horizonYears,
        dripEnabled: dripEnabled ? 1 : 0,
        accountType,
        scenario,
      });
    },
    onSuccess: () => {
      setSaveOpen(false);
      setPlanName("");
      setPlanDesc("");
      toast({
        title: "Plan saved privately",
        description:
          "Saved only in your browser on this device. No other online visitor can see it.",
      });
    },
    onError: () => {
      toast({
        title: "Save failed",
        description: "Could not save your plan locally. Check browser storage settings.",
        variant: "destructive",
      });
    },
  });

  const equalizeWeights = () => {
    if (allocations.length === 0) return;
    const eq = Number((100 / allocations.length).toFixed(1));
    const next = allocations.map((a, idx) => ({
      ...a,
      weight:
        idx === allocations.length - 1
          ? Number((100 - eq * (allocations.length - 1)).toFixed(1))
          : eq,
    }));
    onChangeAllocations(next);
  };

  const updateWeight = (symbol: string, value: number) => {
    onChangeAllocations(
      allocations.map((a) => (a.symbol === symbol ? { ...a, weight: value } : a))
    );
  };

  const removeTicker = (symbol: string) => {
    const remaining = allocations.filter((a) => a.symbol !== symbol);
    if (remaining.length === 0) {
      onChangeAllocations([]);
      return;
    }
    const eq = Number((100 / remaining.length).toFixed(1));
    onChangeAllocations(
      remaining.map((a, idx) => ({
        ...a,
        weight:
          idx === remaining.length - 1
            ? Number((100 - eq * (remaining.length - 1)).toFixed(1))
            : eq,
      }))
    );
  };

  const totalWeight = allocations.reduce((s, a) => s + a.weight, 0);

  const visibleYears = showAllYears
    ? sim.years
    : sim.years.filter(
        (y) =>
          y.year === 1 ||
          y.year % 5 === 0 ||
          y.year === horizonYears
      );

  return (
    <div className="space-y-6" data-testid="section-simulator">
      {/* Top Outcome KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Projected Year-{horizonYears} Value</span>
              <TrendingUp className="w-4 h-4 text-primary" />
            </div>
            <div className="num text-xl font-bold mt-1.5 text-primary" data-testid="kpi-final-value">
              {formatCAD(sim.finalValue)}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              <span className="num font-medium text-foreground">{sim.wealthMultiplier}x</span> your
              invested capital
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Compounding Gain</span>
              <Layers className="w-4 h-4 text-primary" />
            </div>
            <div className="num text-xl font-bold mt-1.5" data-testid="kpi-compounding-gain">
              {formatCAD(sim.totalCompoundingGain)}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              On <span className="num">{formatCAD(sim.totalContributions)}</span> contributed
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Year-{horizonYears} Annual Dividends</span>
              <Coins className="w-4 h-4 text-primary" />
            </div>
            <div className="num text-xl font-bold mt-1.5" data-testid="kpi-final-dividend">
              {formatCAD(sim.finalAnnualDividend)}
              <span className="text-xs font-normal text-muted-foreground">/yr</span>
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              <span className="num font-medium text-foreground">
                {formatCAD(sim.finalMonthlyDividend)}/mo
              </span>{" "}
              passive income
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Year-{horizonYears} Yield on Cost</span>
              <Percent className="w-4 h-4 text-primary" />
            </div>
            <div className="num text-xl font-bold mt-1.5" data-testid="kpi-yield-on-cost">
              {formatPct(sim.finalYieldOnCostPct)}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              Starting yield: <span className="num">{formatPct(assumptions.weightedYield)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Controls + Active Basket Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Monthly Investment Parameters */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Monthly Plan Controls</CardTitle>
              <CardDescription className="text-xs">
                Adjust contributions, DRIP, tax shelter, and stress scenario
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => setSaveOpen(true)}
              disabled={allocations.length === 0}
              data-testid="button-open-save-plan"
            >
              <Save className="w-3.5 h-3.5 mr-1.5" /> Save Plan
            </Button>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="monthly-contrib" className="text-xs font-medium">
                  Monthly Contribution (CAD)
                </Label>
                <span className="num text-sm font-semibold text-primary">
                  {formatCAD(monthlyContribution)}/mo
                </span>
              </div>
              <Slider
                id="monthly-contrib"
                min={100}
                max={5000}
                step={50}
                value={[monthlyContribution]}
                onValueChange={([v]) => onChangeMonthlyContribution(v)}
                data-testid="slider-monthly-contribution"
              />
              <div className="flex justify-between text-[11px] text-muted-foreground num">
                <span>$100</span>
                <span>$1,000</span>
                <span>$2,500</span>
                <span>$5,000</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="starting-amount" className="text-xs font-medium">
                  Starting Lump Sum (CAD)
                </Label>
                <Input
                  id="starting-amount"
                  type="number"
                  min={0}
                  max={5000000}
                  step={1000}
                  value={startingAmount}
                  onChange={(e) => onChangeStartingAmount(Math.max(0, Number(e.target.value) || 0))}
                  className="num h-9"
                  data-testid="input-starting-amount"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="horizon-years" className="text-xs font-medium">
                  Horizon (Years)
                </Label>
                <Input
                  id="horizon-years"
                  type="number"
                  min={5}
                  max={35}
                  value={horizonYears}
                  onChange={(e) =>
                    onChangeHorizonYears(Math.min(35, Math.max(5, Number(e.target.value) || 20)))
                  }
                  className="num h-9"
                  data-testid="input-horizon-years"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2.5">
              <div>
                <div className="text-xs font-medium">Reinvest Dividends (DRIP)</div>
                <div className="text-xs text-muted-foreground">
                  Automatically buy additional shares each month
                </div>
              </div>
              <Switch
                checked={dripEnabled}
                onCheckedChange={onChangeDripEnabled}
                data-testid="switch-drip"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Account Tax Treatment</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={accountType === "TFSA" ? "default" : "outline"}
                  onClick={() => onChangeAccountType("TFSA")}
                  data-testid="button-account-tfsa"
                >
                  CELI / TFSA (Tax-Free)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={accountType === "NON_REG" ? "default" : "outline"}
                  onClick={() => onChangeAccountType("NON_REG")}
                  data-testid="button-account-nonreg"
                >
                  Non-Reg (~18% Div Tax)
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Scenario Stress Test</Label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "BASE", label: "Base Historical" },
                    { id: "CONSERVATIVE", label: "Conservative" },
                    { id: "CRASH_Y5", label: "Yr-5 Crash (-30%)" },
                  ] as const
                ).map((s) => (
                  <Button
                    key={s.id}
                    type="button"
                    size="sm"
                    variant={scenario === s.id ? "default" : "outline"}
                    onClick={() => onChangeScenario(s.id)}
                    className="text-xs px-2"
                    data-testid={`button-scenario-${s.id.toLowerCase()}`}
                  >
                    {s.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="rounded-lg border bg-muted/30 p-3 text-xs space-y-1">
              <div className="font-medium text-foreground">
                Active Model Assumptions (from live TSX basket)
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                <span>
                  Yield: <strong className="num text-foreground">{assumptions.weightedYield}%</strong>
                </span>
                <span>
                  Div Growth:{" "}
                  <strong className="num text-foreground">{sim.effectiveDivGrowthPct}%/yr</strong>
                </span>
                <span>
                  Price Growth:{" "}
                  <strong className="num text-foreground">{sim.effectivePriceGrowthPct}%/yr</strong>
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right: Active TSX Portfolio Basket */}
        <Card className="lg:col-span-7">
          <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Active TSX Basket ({allocations.length} Holdings)
              </CardTitle>
              <CardDescription className="text-xs">
                Avg founded {assumptions.avgFoundedYear} · Avg streak {assumptions.avgStreakYears}{" "}
                yrs · Portfolio Score {assumptions.weightedScore}/100
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={equalizeWeights}
              disabled={allocations.length === 0}
              data-testid="button-equal-weight"
            >
              <Scale className="w-3.5 h-3.5 mr-1.5" /> Equal Weight
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* Custom Ticker Picker inside Basket */}
            <div className="relative" data-testid="basket-ticker-picker">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAddTicker();
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="text"
                    value={tickerInput}
                    onChange={(e) => {
                      setTickerInput(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    placeholder="Choisir un Ticker (ex: SHOP, ZEB, VDY, HHIC, RY, XEQT...)"
                    className="pl-8 h-9 text-xs"
                    data-testid="input-basket-ticker"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={addingTicker || !tickerInput.trim()}
                  className="h-9 px-3 bg-emerald-600 hover:bg-emerald-700 text-white border-0 gap-1 shrink-0"
                  data-testid="btn-add-basket-ticker"
                >
                  {addingTicker ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>Ajouter</span>
                </Button>
              </form>

              {showSuggestions && searchMatches.length > 0 && (
                <div
                  className="absolute z-30 left-0 right-0 mt-1 rounded-lg border bg-popover shadow-lg overflow-hidden max-h-60 overflow-y-auto"
                  data-testid="basket-ticker-suggestions"
                >
                  {searchMatches.map((m) => (
                    <button
                      key={`${m.symbol}-${m.shortTicker}`}
                      type="button"
                      onClick={() => void handleAddTicker(m.shortTicker)}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-accent flex items-center justify-between gap-2 border-b last:border-b-0"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="num font-bold px-1.5 py-0.5 rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                          {m.shortTicker}
                        </span>
                        <span className="truncate font-medium text-foreground">
                          {m.name}
                        </span>
                      </div>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {m.exchange}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {allocations.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                Entrez un Ticker ci-dessus ou sélectionnez des titres dans le Screener pour bâtir votre panier TSX.
              </div>
            ) : (
              <div className="space-y-2.5">
                {allocations.map((alloc) => {
                  const st = stocks.find((s) => s.symbol === alloc.symbol);
                  const shortTicker = st?.shortTicker ?? alloc.symbol.replace(/\.TO$/i, "");
                  const displayName = st?.name ?? alloc.symbol;
                  return (
                    <div
                      key={alloc.symbol}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-lg border px-3 py-2"
                      data-testid={`basket-row-${shortTicker}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <a
                            href={getStockQuoteUrl(shortTicker)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Ouvrir ${shortTicker} sur TMX Money`}
                            className="inline-flex items-center gap-1 num text-xs font-semibold px-1.5 py-0.5 rounded bg-accent text-accent-foreground hover:bg-emerald-600 hover:text-white transition-colors"
                          >
                            <span>{shortTicker}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                          <span className="text-sm font-medium truncate">{displayName}</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-x-3">
                          <span>Yield: {formatPct(st?.dividendYieldTTM ?? null)}</span>
                          <span>5Y Div Gr: {formatPct(st?.dpsCagr5Y ?? null, true)}</span>
                          <span>20Y Price: {formatPct(st?.priceCagr20Y ?? null, true)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          value={alloc.weight}
                          onChange={(e) =>
                            updateWeight(alloc.symbol, Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-20 h-8 text-right num text-xs"
                          aria-label={`${shortTicker} weight percent`}
                        />
                        <span className="text-xs text-muted-foreground">%</span>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => removeTicker(alloc.symbol)}
                          aria-label={`Remove ${shortTicker}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}

                <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground border-t">
                  <span>Weights automatically normalize in calculations</span>
                  <span className="num font-medium text-foreground">
                    Total Weight: {totalWeight.toFixed(1)}%
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {horizonYears}-Year Compounding Trajectory
            </CardTitle>
            <CardDescription className="text-xs">
              Total Contributions vs. Reinvested Dividends vs. Capital Growth (CAD)
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sim.years} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="calendarYear"
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    tickFormatter={(v) => formatCAD(v, true)}
                    width={62}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "hsl(var(--popover))",
                      borderColor: "hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                    formatter={(val: any, name: string) => [formatCAD(Number(val)), name]}
                    labelFormatter={(lbl) => `Year ${lbl}`}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Area
                    type="monotone"
                    dataKey="totalContributions"
                    stackId="1"
                    name="Contributions"
                    stroke="hsl(var(--chart-5))"
                    fill="hsl(var(--chart-5))"
                    fillOpacity={0.28}
                  />
                  <Area
                    type="monotone"
                    dataKey="cumulativeDividends"
                    stackId="1"
                    name="Cumulative Dividends"
                    stroke="hsl(var(--chart-2))"
                    fill="hsl(var(--chart-2))"
                    fillOpacity={0.42}
                  />
                  <Area
                    type="monotone"
                    dataKey="capitalGrowth"
                    stackId="1"
                    name="Capital Growth"
                    stroke="hsl(var(--chart-1))"
                    fill="hsl(var(--chart-1))"
                    fillOpacity={0.55}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Annual Dividend Income Snowball</CardTitle>
            <CardDescription className="text-xs">
              Projected yearly dividend cash flow ({accountType === "TFSA" ? "Tax-Free" : "After-Tax"})
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sim.years} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="calendarYear"
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    tickFormatter={(v) => formatCAD(v, true)}
                    width={58}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "hsl(var(--popover))",
                      borderColor: "hsl(var(--border))",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                    formatter={(val: any) => [formatCAD(Number(val)), "Annual Dividend"]}
                    labelFormatter={(lbl) => `Year ${lbl}`}
                  />
                  <Bar
                    dataKey="annualDividendIncome"
                    name="Annual Dividend"
                    fill="hsl(var(--chart-1))"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Milestone / Year-by-Year Table */}
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Compounding Schedule</CardTitle>
            <CardDescription className="text-xs">
              Key milestones showing portfolio value, dividends, and Yield on Cost
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowAllYears((v) => !v)}
            data-testid="button-toggle-all-years"
          >
            {showAllYears ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 mr-1" /> Show Milestones
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5 mr-1" /> Show All {horizonYears} Years
              </>
            )}
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground border-y">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Year</th>
                  <th className="text-right px-4 py-2.5 font-medium">Total Contributed</th>
                  <th className="text-right px-4 py-2.5 font-medium">Portfolio Value</th>
                  <th className="text-right px-4 py-2.5 font-medium">Annual Dividend</th>
                  <th className="text-right px-4 py-2.5 font-medium">Monthly Dividend</th>
                  <th className="text-right px-4 py-2.5 font-medium">Yield on Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleYears.map((row) => (
                  <tr key={row.year} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5 font-medium">
                      Year {row.year}{" "}
                      <span className="text-xs text-muted-foreground num">
                        ({row.calendarYear})
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right num">
                      {formatCAD(row.totalContributions)}
                    </td>
                    <td className="px-4 py-2.5 text-right num font-semibold text-primary">
                      {formatCAD(row.endingValue)}
                    </td>
                    <td className="px-4 py-2.5 text-right num">
                      {formatCAD(row.annualDividendIncome)}
                    </td>
                    <td className="px-4 py-2.5 text-right num">
                      {formatCAD(row.monthlyDividendIncome)}
                    </td>
                    <td className="px-4 py-2.5 text-right num">
                      <Badge variant="secondary" className="num font-medium">
                        {formatPct(row.yieldOnCostPct)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Save Plan Dialog */}
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="max-w-md" data-testid="dialog-save-plan">
          <DialogHeader>
            <DialogTitle className="text-lg">Save Compounding Plan</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="plan-name" className="text-xs font-medium">
                Plan Name
              </Label>
              <Input
                id="plan-name"
                placeholder="e.g., TFSA 6-Stock Canadian Core"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                data-testid="input-plan-name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-desc" className="text-xs font-medium">
                Notes (optional)
              </Label>
              <Input
                id="plan-desc"
                placeholder="e.g., $1,000/mo DRIP focus on banks, rail, utilities"
                value={planDesc}
                onChange={(e) => setPlanDesc(e.target.value)}
                data-testid="input-plan-desc"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => savePlanMutation.mutate()}
              disabled={savePlanMutation.isPending}
              data-testid="button-confirm-save-plan"
            >
              {savePlanMutation.isPending ? "Saving..." : "Save Plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
