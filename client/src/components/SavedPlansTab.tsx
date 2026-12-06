import { useQuery, useMutation } from "@tanstack/react-query";
import type { SavedPlan, BasketAllocation } from "@shared/schema";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatCAD } from "@/lib/compounding";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Trash2, FolderOpen, BookmarkCheck } from "lucide-react";

interface SavedPlansTabProps {
  onLoadPlan: (plan: SavedPlan) => void;
}

export function SavedPlansTab({ onLoadPlan }: SavedPlansTabProps) {
  const { toast } = useToast();

  const { data: plans, isLoading } = useQuery<SavedPlan[]>({
    queryKey: ["/api/plans"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/plans/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/plans"] });
      toast({ title: "Plan deleted" });
    },
  });

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[1, 2].map((i) => (
          <Skeleton key={i} className="h-40 w-full" />
        ))}
      </div>
    );
  }

  if (!plans || plans.length === 0) {
    return (
      <Card data-testid="empty-saved-plans">
        <CardContent className="py-16 text-center space-y-2">
          <BookmarkCheck className="w-8 h-8 mx-auto text-muted-foreground" />
          <div className="text-sm font-medium">No saved plans yet</div>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Configure your TSX basket and monthly investment parameters in the 20Y Simulator tab,
            then click Save Plan to store and compare strategies here.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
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
                    onClick={() => deleteMutation.mutate(plan.id)}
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
  );
}
