import { useCallback, useEffect, useState } from "react";
import type { SavedPlan, BasketAllocation } from "@shared/schema";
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
import { formatCAD } from "@/lib/compounding";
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
  onLoadPlan: (plan: SavedPlan) => void;
}

export function SavedPlansTab({ onLoadPlan }: SavedPlansTabProps) {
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
        title: "Mode Propriétaire activé",
        description:
          "Cet appareil est maintenant exclu du bouton Users Live et du compteur de visiteurs.",
      });
    } else {
      const updated = await postHeartbeat();
      if (updated) setStats(updated);
      toast({
        title: "Mode Propriétaire désactivé",
        description: "Cet appareil est de nouveau inclus dans les statistiques.",
      });
    }
  };

  const handleDelete = (id: number) => {
    deleteLocalPlan(id);
    setPlans(getLocalPlans());
    toast({ title: "Plan supprimé" });
  };

  return (
    <div className="space-y-4">
      {/* Visitor Counter Card (excluding owner visits when Owner Mode is enabled) */}
      <Card
        className="border-2 border-indigo-500/40 bg-card shadow-sm overflow-hidden"
        data-testid="card-visitor-counter"
      >
        <div className="bg-indigo-600/10 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
              <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Compteur de visiteurs — PapaBinZ</span>
              {ownerExcluded && (
                <Badge className="bg-emerald-600 text-white border-0 text-[10px] font-semibold">
                  Vos visites exclues
                </Badge>
              )}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Suivi anonyme des visiteurs en ligne et cumulés. Activez le Mode Propriétaire sur vos appareils pour voir uniquement les autres visiteurs.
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
                  ? "Cet appareil est exclu (Actif)"
                  : "Exclure mon appareil (Mode Propriétaire)"}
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
              <span>Actualiser</span>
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
                {ownerExcluded ? "Inclut cet appareil" : "Appareils Propriétaire"}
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
                En ligne maintenant
              </div>
            </div>

            <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5">
              <div className="text-xs text-muted-foreground">Visiteurs uniques (Guests)</div>
              <div
                className="num text-2xl font-bold text-foreground mt-0.5"
                data-testid="stat-unique-visitors"
              >
                {stats.uniqueVisitors}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {stats.totalVisits} visite{stats.totalVisits > 1 ? "s" : ""} cumulée{stats.totalVisits > 1 ? "s" : ""}
              </div>
            </div>

            <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5">
              <div className="text-xs text-muted-foreground">Guests aujourd&apos;hui</div>
              <div
                className="num text-2xl font-bold text-foreground mt-0.5"
                data-testid="stat-visits-today"
              >
                {stats.visitsToday}
              </div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Heure de Montréal / Toronto
              </div>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Astuce : vous pouvez aussi mettre en favori{" "}
            <span className="font-mono text-foreground">papabinz-tsx.pplx.app/?owner=1</span>{" "}
            sur votre téléphone et votre ordinateur pour exclure automatiquement vos visites dès l&apos;ouverture.
          </p>
        </CardContent>
      </Card>

      <div
        className="rounded-lg border border-emerald-500/40 bg-emerald-50/60 dark:bg-emerald-950/25 px-3.5 py-2.5 flex items-center gap-2 text-xs text-emerald-900 dark:text-emerald-200"
        data-testid="banner-private-plans"
      >
        <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <span>
          <strong>Stockage privé sur cet appareil uniquement :</strong> vos plans sauvegardés restent dans le navigateur de votre téléphone ou ordinateur. Aucun autre visiteur en ligne ne peut les voir ni les modifier.
        </span>
      </div>

      {plans.length === 0 ? (
        <Card data-testid="empty-saved-plans">
          <CardContent className="py-16 text-center space-y-2">
            <BookmarkCheck className="w-8 h-8 mx-auto text-muted-foreground" />
            <div className="text-sm font-medium">Aucun plan sauvegardé sur cet appareil</div>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Configurez votre panier TSX et votre cotisation mensuelle dans l&apos;onglet Simulator, puis cliquez sur Save Plan pour enregistrer vos stratégies en privé ici.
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

                  <div className="flex flex-wrap gap-1.5">
                    {allocs.map((a) => (
                      <Badge key={a.symbol} variant="secondary" className="num text-xs font-normal">
                        {a.symbol.replace(".TO", "")} {a.weight}%
                      </Badge>
                    ))}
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
