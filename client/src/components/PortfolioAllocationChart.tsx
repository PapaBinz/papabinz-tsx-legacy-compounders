import { useMemo, useState } from "react";
import { PieChart as PieIcon } from "lucide-react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import type { StockScreenerRow } from "@shared/schema";
import type { PersonalPortfolioItem } from "@/components/PersonalPortfolioPanel";

type ViewMode = "holding" | "sector";

const PALETTE = [
  "#0ea5e9", "#f43f5e", "#10b981", "#f59e0b", "#8b5cf6", "#14b8a6",
  "#ef4444", "#3b82f6", "#84cc16", "#ec4899", "#6366f1", "#f97316",
  "#22c55e", "#a855f7", "#06b6d4", "#eab308",
];
const OTHER_COLOR = "#94a3b8";
const MAX_SLICES = 11; // remaining holdings grouped into "Other"

function formatCad(val: number, decimals = 2): string {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

interface Slice {
  key: string;
  label: string;
  sublabel?: string;
  value: number;
  pct: number;
  color: string;
}

export function PortfolioAllocationChart({
  title,
  items,
  stocks,
  accent = "fuchsia",
  testId,
}: {
  title: string;
  items: PersonalPortfolioItem[];
  stocks: StockScreenerRow[];
  accent?: "fuchsia" | "blue" | "rose" | "emerald";
  testId?: string;
}) {
  const [mode, setMode] = useState<ViewMode>("holding");

  const border = {
    fuchsia: "border-fuchsia-500/35",
    blue: "border-sky-500/40",
    rose: "border-rose-500/40",
    emerald: "border-emerald-500/45",
  }[accent];
  const activeBtn = {
    fuchsia: "bg-fuchsia-600 text-white",
    blue: "bg-sky-600 text-white",
    rose: "bg-rose-600 text-white",
    emerald: "bg-emerald-600 text-white",
  }[accent];

  // Same basis as the portfolio totals: owned holdings if any are owned, otherwise all entries
  const { slices, total, basisLabel } = useMemo(() => {
    const clean = items.filter((it) => Number(it.amountCad) > 0);
    const owned = clean.filter((it) => it.status === "owned");
    const active = owned.length > 0 ? owned : clean;
    const basis = owned.length > 0 ? "Owned holdings" : "Planned purchases";

    const groups = new Map<string, { label: string; sublabel?: string; value: number }>();
    for (const it of active) {
      const amt = Number(it.amountCad) || 0;
      let key: string;
      let label: string;
      let sublabel: string | undefined;
      if (mode === "holding") {
        key = (it.shortTicker || it.symbol).toUpperCase();
        label = key;
        sublabel = it.name;
      } else {
        const live = stocks.find(
          (s) => s.symbol === it.symbol || s.shortTicker === it.shortTicker
        );
        const SHORT: Record<string, string> = {
          "Energy & Pipelines": "Energy",
          "Industrials & Rail": "Industrials",
          "Consumer Staples": "Staples",
          "Information Services": "Info Services",
        };
        label =
          live?.sector && live.sector !== "Custom Canadian"
            ? SHORT[live.sector] ?? live.sector
            : "ETFs & Other";
        key = label;
      }
      const g = groups.get(key) ?? { label, sublabel, value: 0 };
      g.value += amt;
      groups.set(key, g);
    }

    const sum = Array.from(groups.values()).reduce((a, g) => a + g.value, 0);
    let sorted = Array.from(groups.entries())
      .map(([key, g]) => ({ key, ...g }))
      .sort((a, b) => b.value - a.value);

    if (sorted.length > MAX_SLICES + 1) {
      const head = sorted.slice(0, MAX_SLICES);
      const rest = sorted.slice(MAX_SLICES);
      const restVal = rest.reduce((a, g) => a + g.value, 0);
      sorted = [
        ...head,
        { key: "__other", label: `Other (${rest.length})`, sublabel: rest.map((r) => r.label).join(", "), value: restVal },
      ];
    }

    const out: Slice[] = sorted.map((g, i) => ({
      key: g.key,
      label: g.label,
      sublabel: g.sublabel,
      value: g.value,
      pct: sum > 0 ? (g.value / sum) * 100 : 0,
      color: g.key === "__other" ? OTHER_COLOR : PALETTE[i % PALETTE.length],
    }));
    return { slices: out, total: sum, basisLabel: basis };
  }, [items, stocks, mode]);

  return (
    <div
      className={`rounded-xl border-2 ${border} bg-card p-3.5 shadow-sm flex flex-col gap-3`}
      data-testid={testId ?? "portfolio-allocation-chart"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <PieIcon className="w-4 h-4 text-muted-foreground shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-extrabold leading-tight truncate">
              {title} Allocation
            </div>
            <div className="text-[11px] text-muted-foreground">{basisLabel} · by CAD amount</div>
          </div>
        </div>
        <div className="inline-flex rounded-full border bg-muted/40 p-0.5 text-[11px] font-bold">
          {(["holding", "sector"] as ViewMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              data-testid={`allocation-mode-${m}`}
              className={`px-2.5 py-1 rounded-full transition-colors ${
                mode === m ? activeBtn : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {m === "holding" ? "By Holding" : "By Sector"}
            </button>
          ))}
        </div>
      </div>

      {slices.length === 0 ? (
        <div className="text-xs text-muted-foreground py-8 text-center">
          Add tickers with a dollar amount to see the allocation chart.
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <div className="relative w-[160px] h-[160px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={50}
                  outerRadius={76}
                  paddingAngle={slices.length > 1 ? 1.5 : 0}
                  stroke="hsl(var(--card))"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {slices.map((s) => (
                    <Cell key={s.key} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: number, _n, p: any) => [
                    `${formatCad(v)} (${p?.payload?.pct?.toFixed(1)}%)`,
                    p?.payload?.label,
                  ]}
                  contentStyle={{
                    borderRadius: 10,
                    fontSize: 12,
                    background: "hsl(var(--popover))",
                    border: "1px solid hsl(var(--border))",
                    color: "hsl(var(--popover-foreground))",
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                Total
              </span>
              <span className="num text-sm font-extrabold">{formatCad(total, 0)}</span>
              <span className="text-[10px] text-muted-foreground">
                {slices.length} {mode === "holding" ? "holdings" : "sectors"}
              </span>
            </div>
          </div>

          <ul className="w-full min-w-0 space-y-1 text-xs" data-testid="allocation-legend">
            {slices.map((s) => (
              <li key={s.key} className="flex items-center gap-2 min-w-0" title={s.sublabel}>
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: s.color }} />
                <span className="font-bold min-w-0 flex-1 leading-tight break-words">{s.label}</span>
                <span className="num text-muted-foreground shrink-0">{formatCad(s.value, 0)}</span>
                <span className="num font-extrabold w-12 text-right shrink-0">{s.pct.toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
