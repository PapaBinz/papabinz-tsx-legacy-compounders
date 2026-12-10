import { useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Gem, X, ExternalLink } from "lucide-react";
import { METAL_ETFS, type MetalEtf } from "@/lib/metalEtfs";
import { formatCAD } from "@/lib/compounding";

interface LiveQuote {
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
}

const GROUP_STYLES: Record<string, { chip: string; head: string }> = {
  gold: { chip: "bg-amber-500 hover:bg-amber-600 text-black", head: "text-amber-500" },
  silver: { chip: "bg-slate-300 hover:bg-slate-400 text-black", head: "text-slate-300" },
  miners: { chip: "bg-yellow-600 hover:bg-yellow-700 text-white", head: "text-yellow-500" },
  base: { chip: "bg-orange-600 hover:bg-orange-700 text-white", head: "text-orange-500" },
  materials: { chip: "bg-teal-600 hover:bg-teal-700 text-white", head: "text-teal-400" },
  energy: { chip: "bg-lime-600 hover:bg-lime-700 text-white", head: "text-lime-400" },
};

function riskClass(risk: string | null) {
  if (!risk) return "bg-muted text-muted-foreground";
  const r = risk.toLowerCase();
  if (r.includes("high")) return "bg-red-600 text-white";
  if (r.includes("medium")) return "bg-amber-500 text-black";
  return "bg-emerald-600 text-white";
}

export function MetalEtfsPanel({ onClose }: { onClose: () => void }) {
  const [filter, setFilter] = useState<string>("all");

  const quotes = useQueries({
    queries: METAL_ETFS.map((e) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(e.ticker)}`],
      staleTime: 60_000,
      refetchInterval: 60_000,
      refetchOnWindowFocus: false,
    })),
  });

  const quoteByTicker = useMemo(() => {
    const m: Record<string, { q?: LiveQuote; loading: boolean }> = {};
    METAL_ETFS.forEach((e, i) => {
      m[e.ticker] = { q: quotes[i]?.data as LiveQuote | undefined, loading: !!quotes[i]?.isLoading };
    });
    return m;
  }, [quotes]);

  const groups = useMemo(() => {
    const order: { key: string; label: string; items: MetalEtf[] }[] = [];
    for (const e of METAL_ETFS) {
      let g = order.find((o) => o.key === e.groupKey);
      if (!g) {
        g = { key: e.groupKey, label: e.group, items: [] };
        order.push(g);
      }
      g.items.push(e);
    }
    order.forEach((g) => g.items.sort((a, b) => a.mer - b.mer));
    return order;
  }, []);

  const shown = filter === "all" ? groups : groups.filter((g) => g.key === filter);

  return (
    <Card className="border-2 border-amber-500/60 bg-card shadow-md overflow-hidden" data-testid="panel-metal-etfs">
      <div className="bg-gradient-to-r from-amber-500/20 via-slate-400/15 to-orange-600/20 border-b px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-1.5 text-foreground">
            <Gem className="w-4 h-4 text-amber-500" />
            <span>Canada's ETFs for Metal Exposure (TSX)</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {METAL_ETFS.length} TSX-listed ETFs for gold, silver, miners, base metals, uranium and lithium. Sorted by lowest
            MER within each group. For informational purposes only.
          </p>
        </div>
        <Button
          size="sm"
          className="h-7 px-2.5 text-xs font-semibold bg-slate-700 hover:bg-slate-800 text-white border-0 gap-1"
          onClick={onClose}
          data-testid="btn-close-metal-etfs"
        >
          <X className="w-3.5 h-3.5" />
          <span>Close</span>
        </Button>
      </div>

      <CardContent className="p-4 space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => setFilter("all")}
            className={`h-8 px-3 text-xs font-semibold border-0 ${
              filter === "all" ? "bg-violet-600 hover:bg-violet-700 text-white ring-2 ring-offset-2 ring-violet-400" : "bg-violet-600/80 hover:bg-violet-700 text-white"
            }`}
            data-testid="metal-filter-all"
          >
            All Metals
          </Button>
          {groups.map((g) => (
            <Button
              key={g.key}
              size="sm"
              onClick={() => setFilter(g.key)}
              className={`h-8 px-3 text-xs font-semibold border-0 ${GROUP_STYLES[g.key]?.chip ?? ""} ${
                filter === g.key ? "ring-2 ring-offset-2 ring-white/70" : ""
              }`}
              data-testid={`metal-filter-${g.key}`}
            >
              {g.label}
            </Button>
          ))}
        </div>

        {shown.map((g) => (
          <div key={g.key} className="space-y-2">
            <div className={`text-xs font-extrabold uppercase tracking-wide ${GROUP_STYLES[g.key]?.head ?? ""}`}>{g.label}</div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm table-fixed">
                <colgroup>
                  <col />
                  <col className="hidden md:table-column w-[190px]" />
                  <col className="w-[92px] sm:w-[110px]" />
                  <col className="w-[58px] sm:w-[70px]" />
                  <col className="w-[66px] sm:w-[80px]" />
                  <col className="hidden md:table-column w-[64px]" />
                  <col className="hidden md:table-column w-[72px]" />
                </colgroup>
                <thead className="bg-muted/60 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">ETF</th>
                    <th className="hidden md:table-cell px-3 py-2 text-left font-medium">Exposure</th>
                    <th className="px-3 py-2 text-right font-medium">Price (CAD)</th>
                    <th className="px-3 py-2 text-right font-medium">MER</th>
                    <th className="px-3 py-2 text-center font-medium">Risk</th>
                    <th className="hidden md:table-cell px-3 py-2 text-right font-medium">Since</th>
                    <th className="hidden md:table-cell px-3 py-2 text-right font-medium">Assets</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {g.items.map((e) => {
                    const lq = quoteByTicker[e.ticker];
                    const pct = lq?.q?.changesPercentage;
                    return (
                      <tr key={e.ticker} className="hover:bg-muted/35" data-testid={`metal-row-${e.ticker}`}>
                        <td className="px-2 sm:px-3 py-2.5 min-w-0">
                          <a
                            href={e.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group flex flex-wrap md:flex-nowrap items-center gap-x-2 gap-y-0.5 hover:underline min-w-0"
                            title={`Open official fund page for ${e.ticker}`}
                          >
                            <span className="num text-xs font-semibold px-1.5 py-0.5 rounded bg-accent text-accent-foreground shrink-0">
                              {e.ticker}
                            </span>
                            <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0 md:order-last" />
                            <span className="font-medium min-w-0 basis-full md:basis-auto text-[13px] md:text-sm leading-snug md:truncate">{e.name}</span>
                          </a>
                          <div className="md:hidden text-[11px] text-muted-foreground mt-0.5 truncate">
                            {e.type} · Since {e.inceptionYear} ·{" "}
                            {e.aumM >= 1000 ? `$${(e.aumM / 1000).toFixed(1)}B` : `$${e.aumM}M`}
                          </div>
                        </td>
                        <td className="hidden md:table-cell px-3 py-2.5 text-xs text-muted-foreground truncate">{e.type}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="num font-medium">
                            {lq?.q?.price != null ? formatCAD(lq.q.price) : lq?.loading ? "..." : "—"}
                          </div>
                          {typeof pct === "number" && (
                            <div className={`num text-[11px] ${pct >= 0 ? "text-emerald-500" : "text-red-500"}`}>
                              {pct >= 0 ? "+" : ""}
                              {pct.toFixed(2)}%
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right num font-semibold whitespace-nowrap">{e.mer.toFixed(2)}%</td>
                        <td className="px-3 py-2.5 text-center">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${riskClass(e.risk)}`}>
                            {e.risk ?? "n/a"}
                          </span>
                        </td>
                        <td className="hidden md:table-cell px-3 py-2.5 text-right num text-xs whitespace-nowrap">{e.inceptionYear}</td>
                        <td className="hidden md:table-cell px-3 py-2.5 text-right num text-xs whitespace-nowrap">
                          {e.aumM >= 1000 ? `$${(e.aumM / 1000).toFixed(1)}B` : `$${e.aumM}M`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}

        <p className="text-[11px] text-muted-foreground">
          Fund facts (MER, provider risk rating, launch year, assets) from Road To A Million ETF data, retrieved
          December 9, 2026 (assets as of December 8, 2026). Live prices refresh every minute. Metal prices and mining stocks can be very volatile.
          This is not a recommendation. Do your own research.
        </p>
      </CardContent>
    </Card>
  );
}
