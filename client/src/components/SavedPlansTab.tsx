import { useEffect, useState } from "react";
import type { SavedPlan, BasketAllocation } from "@shared/schema";
import {
  getLocalPlans,
  deleteLocalPlan,
  PLANS_UPDATED_EVENT,
} from "@/lib/localPlans";
import { formatCAD } from "@/lib/compounding";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Trash2, FolderOpen, BookmarkCheck, Lock } from "lucide-react";

interface SavedPlansTabProps {
  onLoadPlan: (plan: SavedPlan) => void;
}

export function SavedPlansTab({ onLoadPlan }: SavedPlansTabProps) {
  const { toast } = useToast();
  const [plans, setPlans] = useState<SavedPlan[]>(() => getLocalPlans());

  useEffect(() => {
    const sync = () => setPlans(getLocalPlans());
    window.addEventListener(PLANS_UPDATED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(PLANS_UPDATED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const handleDelete = (id: number) => {
    deleteLocalPlan(id);
    setPlans(getLocalPlans());
    toast({ title: "Plan supprimé" });
  };

  return (
    <div className="space-y-4">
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
