import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { BasketAllocation, BacktestResponse } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";
import { formatCAD, formatPct } from "@/lib/compounding";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { History, TrendingUp, AlertTriangle, Award, RefreshCw } from "lucide-react";

interface BacktestTabProps {
  allocations: BasketAllocation[];
  monthlyContribution: number;
  startingAmount: number;
}

export function BacktestTab({
  allocations,
  monthlyContribution,
  startingAmount,
}: BacktestTabProps) {
  const [includeDrip, setIncludeDrip] = useState(true);
  const [result, setResult] = useState<BacktestResponse | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/backtest", {
        allocations,
        monthlyContribution,
        startingAmount,
        includeEstimatedDividends: includeDrip,
      });
      return (await res.json()) as BacktestResponse;
    },
    onSuccess: (data) => {
      setResult(data);
    },
  });

  useEffect(() => {
    if (allocations.length > 0) {
      mutation.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allocations, monthlyContribution, startingAmount, includeDrip]);

  if (allocations.length === 0) {
    return (
      <Card>
        <CardContent className="py-16 text-center text-sm text-muted-foreground">
          Select at least one TSX stock in the Screener tab to run the 20-year historical backtest.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6" data-testid="section-backtest">
      {/* Controls bar */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold flex items-center gap-2">
              <History className="w-4 h-4 text-primary" />
              Actual 20-Year Monthly DCA Backtest (2006–2026)
            </div>
            <div className="text-xs text-muted-foreground">
              Investing <span className="num font-medium text-foreground">{formatCAD(monthlyContribution)}/mo</span>{" "}
              (starting with <span className="num font-medium text-foreground">{formatCAD(startingAmount)}</span>)
              into your {allocations.length}-stock basket vs. S&amp;P/TSX 60 (XIU.TO)
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id="backtest-drip"
                checked={includeDrip}
                onCheckedChange={setIncludeDrip}
                data-testid="switch-backtest-drip"
              />
              <Label htmlFor="backtest-drip" className="text-xs cursor-pointer">
                Include Est. DRIP
              </Label>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending}
              data-testid="button-rerun-backtest"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${mutation.isPending ? "animate-spin" : ""}`} />
              Re-run
            </Button>
          </div>
        </CardContent>
      </Card>

      {mutation.isPending && !result ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
          <Skeleton className="h-80 w-full" />
        </div>
      ) : mutation.isError ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-destructive">
            Failed to run historical backtest. Please click Re-run.
          </CardContent>
        </Card>
      ) : result ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Your Basket Ending Value</span>
                  <TrendingUp className="w-4 h-4 text-primary" />
                </div>
                <div className="num text-xl font-bold mt-1.5 text-primary" data-testid="backtest-ending-value">
                  {formatCAD(result.summary.endingPortfolioValue)}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Gain: <span className="num font-medium text-foreground">+{result.summary.portfolioGainPct}%</span>{" "}
                  on {formatCAD(result.summary.totalInvested)}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>S&amp;P/TSX 60 (XIU.TO)</span>
                  <History className="w-4 h-4 text-muted-foreground" />
                </div>
                <div className="num text-xl font-bold mt-1.5">
                  {formatCAD(result.summary.endingBenchmarkValue)}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Gain: <span className="num">+{result.summary.benchmarkGainPct}%</span> over{" "}
                  {result.summary.monthsSimulated} mos
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Outperformance vs. TSX 60</span>
                  <Award className="w-4 h-4 text-primary" />
                </div>
                <div
                  className={`num text-xl font-bold mt-1.5 ${
                    result.summary.outperformanceCad >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-destructive"
                  }`}
                  data-testid="backtest-outperformance"
                >
                  {result.summary.outperformanceCad >= 0 ? "+" : ""}
                  {formatCAD(result.summary.outperformanceCad)}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Period: {result.summary.startDate.slice(0, 7)} to {result.summary.endDate.slice(0, 7)}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Historical Max Drawdown</span>
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="num text-xl font-bold mt-1.5">
                  {formatPct(result.summary.portfolioMaxDrawdown)}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  XIU.TO Max DD: <span className="num">{formatPct(result.summary.benchmarkMaxDrawdown)}</span>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                20-Year Monthly Growth Curve: Your TSX Basket vs. XIU.TO
              </CardTitle>
              <CardDescription className="text-xs">{result.summary.note}</CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={result.points}
                    margin={{ top: 10, right: 16, left: 6, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                      tickFormatter={(d) => String(d).slice(0, 4)}
                      minTickGap={36}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                      tickFormatter={(v) => formatCAD(v, true)}
                      width={64}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "hsl(var(--popover))",
                        borderColor: "hsl(var(--border))",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                      formatter={(val: any, name: string) => [formatCAD(Number(val)), name]}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Line
                      type="monotone"
                      dataKey="portfolioValue"
                      name="Your TSX Basket"
                      stroke="hsl(var(--chart-1))"
                      strokeWidth={2.5}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="benchmarkValue"
                      name="S&P/TSX 60 (XIU.TO)"
                      stroke="hsl(var(--chart-2))"
                      strokeWidth={1.8}
                      strokeDasharray="5 3"
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="totalInvested"
                      name="Total Cash Invested"
                      stroke="hsl(var(--chart-5))"
                      strokeWidth={1.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
