import { useCallback, useEffect, useState } from "react";
import type { SavedPlan, BasketAllocation, StockScreenerRow } from "@shared/schema";
import {
  getLocalPlans,
  deleteLocalPlan,
  PLANS_UPDATED_EVENT,
} from "@/lib/localPlans";
import {
  PRESENCE_EVENT,
  isOwnerExcluded,
  setOwnerExcluded,
  postHeartbeat,
  postExcludeSelf,
  type PresenceStats,
} from "@/lib/presence";
import {
  formatCAD,
  computePortfolioAssumptions,
  runCompoundingSimulation,
  type AccountType,
  type SimulationScenario,
} from "@/lib/compounding";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Trash2,
  FolderOpen,
  BookmarkCheck,
  Lock,
  Users,
  EyeOff,
  RefreshCw,
} from "lucide-react";

interface SavedPlansTabProps {
  stocks: StockScreenerRow[];
  onLoadPlan: (plan: SavedPlan) => void;
}

export function SavedPlansTab({ stocks, onLoadPlan }: SavedPlansTabProps) {
  const { toast } = useToast();
  const [plans, setPlans] = useState<SavedPlan[]>(() => getLocalPlans());
  const [ownerExcluded, setOwnerExcludedState] = useState<boolean>(() =>
    isOwnerExcluded()
  );
  const [stats, setStats] = useState<PresenceStats>({
    ownerLive: 0,
    guestLive: 0,
    activeUsers: 0,
    uniqueVisitors: 0,
    totalVisits: 0,
    visitsToday: 0,
  });
  const [refreshingStats, setRefreshingStats] = useState(false);

  const loadStats = useCallback(async () => {
    setRefreshingStats(true);
    const data = await postHeartbeat();
    if (data) setStats(data);
    setRefreshingStats(false);
  }, []);

  useEffect(() => {
    void loadStats();
    const syncPlans = () => setPlans(getLocalPlans());
    const syncPresence = () => {
      setOwnerExcludedState(isOwnerExcluded());
      void loadStats();
    };
    window.addEventListener(PLANS_UPDATED_EVENT, syncPlans);
    window.addEventListener(PRESENCE_EVENT, syncPresence);
    window.addEventListener("storage", syncPlans);
    return () => {
      window.removeEventListener(PLANS_UPDATED_EVENT, syncPlans);
      window.removeEventListener(PRESENCE_EVENT, syncPresence);
      window.removeEventListener("storage", syncPlans);
    };
  }, [loadStats]);

  const handleToggleOwnerMode = async () => {
    const next = !ownerExcluded;
    setOwnerExcluded(next);
    setOwnerExcludedState(next);
    if (next) {
      const updated = await postExcludeSelf();
      if (updated) setStats(updated);
      toast({
        title: "Owner Mode Enabled",
        description:
          "This device is now counted in Owner Live and excluded from Guest stats.",
      });
    } else {
      const updated = await postHeartbeat();
      if (updated) setStats(updated);
      toast({
        title: "Owner Mode Disabled",
        description: "This device is now counted in Guest stats.",
      });
    }
  };

  const handleDelete = (id: number) => {
    deleteLocalPlan(id);
    setPlans(getLocalPlans());
    toast({ title: "Plan deleted" });
  };

  return (
    <div className="space-y-4">
      {/* Visitor Counter Card */}
      <Card
        className="border-2 border-indigo-500/40 bg-card shadow-sm overflow-hidden"
        data-testid="card-visitor-counter"
      >
        <div className="bg-indigo-600/10 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
              <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Visitor Counter — PapaBinZ</span>
              {ownerExcluded && (
                <Badge className="bg-emerald-600 text-white border-0 text-[10px] font-semibold">
                  Your Visits Excluded
                </Badge>
              )}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Anonymous real-time and cumulative visitor tracking. Enable Owner Mode on your devices to separate Owner Live from external Guests.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className={`h-8 px-3 text-xs font-semibold border-0 gap-1.5 ${
                ownerExcluded
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white"
              }`}
              onClick={() => void handleToggleOwnerMode()}
              data-testid="btn-toggle-owner-exclude"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>
                {ownerExcluded
                  ? "This Device Excluded (Owner Mode)"
                  : "Exclude My Device (Owner Mode)"}
              </span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs gap-1"
              onClick={() => void loadStats()}
              disabled={refreshingStats}
              data-testid="btn-refresh-visitor-stats"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshingStats ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border bg-amber-50/60 dark:bg-amber-950/20 px-3.5 py-2.5">
              <div className="text-xs text-muted-foreground">Owner Live</div>
              <div
                className="num text-2xl font-bold text-amber-700 dark:text-amber-400 mt-0.5"
                data-testid="stat-owner-live"
              >
                {stats.ownerLive}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {ownerExcluded ? "Includes this device" : "Owner devices online"}
              </div>
            </div>

            <div className="rounded-lg border bg-emerald-50/60 dark:bg-emerald-950/20 px-3.5 py-2.5">
              <div className="text-xs text-muted-foreground">Guest</div>
              <div
                className="num text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-0.5"
                data-testid="stat-active-users"
              >
                {stats.guestLive}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Online right now
              </div>
            </div>

            <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5">
              <div className="text-xs text-muted-foreground">Unique Guests (Total)</div>
              <div
                className="num text-2xl font-bold text-foreground mt-0.5"
                data-testid="stat-unique-visitors"
              >
                {stats.uniqueVisitors}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {stats.totalVisits} total visit{stats.totalVisits === 1 ? "" : "s"}
              </div>
            </div>

            <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5">
              <div className="text-xs text-muted-foreground">Guests Today</div>
              <div
                className="num text-2xl font-bold text-foreground mt-0.5"
                data-testid="stat-visits-today"
              >
                {stats.visitsToday}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Toronto / Montreal time
              </div>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Tip: Bookmark{" "}
            <span className="font-mono text-foreground">papabinz-tsx.pplx.app/?owner=1</span>{" "}
            on your phone and computer to automatically enable Owner Mode whenever you open the app.
          </p>
        </CardContent>
      </Card>

      <div
        className="rounded-lg border border-emerald-500/40 bg-emerald-50/60 dark:bg-emerald-950/25 px-3.5 py-2.5 flex items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200"
        data-testid="banner-private-plans"
      >
        <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <span>
          <strong>Private storage on this device only:</strong> Your saved plans stay in your browser on your phone or computer. No other online visitor can see or edit them.
        </span>
      </div>

      {plans.length === 0 ? (
        <Card data-testid="empty-saved-plans">
          <CardContent className="py-16 text-center space-y-2">
            <BookmarkCheck className="w-8 h-8 mx-auto text-muted-foreground" />
            <div className="text-sm font-medium">No saved plans on this device yet</div>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Build your TSX basket and monthly contribution in the Simulator tab, then click Save Plan to store your strategies privately here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="section-saved-plans">
          {plans.map((plan) => {
            let allocs: BasketAllocation[] = [];
            try {
              allocs = JSON.parse(plan.tickersJson);
            } catch {
              allocs = [];
            }

            const totalWeight = Math.round(
              allocs.reduce((sum, a) => sum + (Number(a.weight) || 0), 0)
            );
            const assumptions = computePortfolioAssumptions(stocks, allocs);
            const sim = runCompoundingSimulation({
              monthlyContribution: plan.monthlyContribution,
              startingAmount: plan.startingAmount,
              horizonYears: plan.horizonYears,
              dripEnabled: plan.dripEnabled === 1,
              accountType: (plan.accountType as AccountType) || "TFSA",
              scenario: (plan.scenario as SimulationScenario) || "BASE",
              startingYieldPct: assumptions.weightedYield,
              annualDivGrowthPct: assumptions.weightedDivGrowth,
              annualPriceGrowthPct: assumptions.weightedPriceGrowth,
            });

            return (
              <Card key={plan.id} data-testid={`card-plan-${plan.id}`}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{plan.name}</CardTitle>
                      {plan.description && (
                        <CardDescription className="text-xs mt-0.5">
                          {plan.description}
                        </CardDescription>
                      )}
                    </div>
                    <Badge variant="outline" className="text-xs shrink-0">
                      {plan.accountType === "TFSA" ? "TFSA" : "Non-Reg"}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-3 gap-2 text-xs rounded-lg bg-muted/40 p-2.5">
                    <div>
                      <div className="text-muted-foreground">Monthly</div>
                      <div className="num font-semibold mt-0.5">
                        {formatCAD(plan.monthlyContribution)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Starting</div>
                      <div className="num font-semibold mt-0.5">
                        {formatCAD(plan.startingAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground">Horizon</div>
                      <div className="num font-semibold mt-0.5">
                        {plan.horizonYears} yrs · {plan.dripEnabled ? "DRIP" : "Cash"}
                      </div>
                    </div>
                  </div>

                  {/* Projected Plan Totals */}
                  <div
                    className="grid grid-cols-2 gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-3 text-xs"
                    data-testid={`plan-totals-${plan.id}`}
                  >
                    <div>
                      <div className="text-[11px] text-muted-foreground">
                        Projected Year-{plan.horizonYears} Total
                      </div>
                      <div className="num text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {formatCAD(sim.finalValue, 0)}
                      </div>
                      <div className="num text-[11px] text-muted-foreground">
                        {sim.wealthMultiplier.toFixed(2)}x invested capital
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted-foreground">
                        Total Contributed
                      </div>
                      <div className="num text-base font-bold text-foreground mt-0.5">
                        {formatCAD(sim.totalContributions, 0)}
                      </div>
                      <div className="num text-[11px] text-emerald-700 dark:text-emerald-400">
                        +{formatCAD(sim.totalCompoundingGain, 0)} gain
                      </div>
                    </div>
                    <div className="pt-2 border-t border-emerald-500/20">
                      <div className="text-[11px] text-muted-foreground">
                        Year-{plan.horizonYears} Dividends
                      </div>
                      <div className="num font-bold text-foreground mt-0.5">
                        {formatCAD(sim.finalAnnualDividend, 0)}/yr
                      </div>
                      <div className="num text-[11px] text-muted-foreground">
                        {formatCAD(sim.finalMonthlyDividend, 0)}/mo
                      </div>
                    </div>
                    <div className="pt-2 border-t border-emerald-500/20">
                      <div className="text-[11px] text-muted-foreground">
                        Total Dividends ({plan.horizonYears}y)
                      </div>
                      <div className="num font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {formatCAD(sim.totalDividendsEarned, 0)}
                      </div>
                      <div className="num text-[11px] text-muted-foreground">
                        {plan.dripEnabled ? "Reinvested (DRIP)" : "Paid in Cash"}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Basket ({allocs.length} holdings)</span>
                      <span className="num font-semibold text-foreground">
                        Total Weight: {totalWeight}%
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {allocs.map((a) => (
                        <Badge key={a.symbol} variant="secondary" className="num text-xs font-normal">
                          {a.symbol.replace(".TO", "")} {a.weight}%
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t">
                    <span className="text-xs text-muted-foreground">
                      Saved {new Date(plan.createdAt).toLocaleDateString("en-CA")}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onLoadPlan(plan)}
                        data-testid={`button-load-plan-${plan.id}`}
                      >
                        <FolderOpen className="w-3.5 h-3.5 mr-1.5" /> Load
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() => handleDelete(plan.id)}
                        aria-label={`Delete ${plan.name}`}
                        data-testid={`button-delete-plan-${plan.id}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
