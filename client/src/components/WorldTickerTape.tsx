import { useQuery } from "@tanstack/react-query";

type Row = {
  symbol: string;
  name: string;
  region: string;
  decimals: number;
  price: number;
  change: number | null;
  changePct: number | null;
};

/**
 * Futuristic digital ticker tape: world indices scroll continuously under the thermometers.
 * Green = up since yesterday's close, red = down. Hover pauses the scroll.
 */
export function WorldTickerTape() {
  const { data } = useQuery<{ items: Row[] }>({
    queryKey: ["/api/world-indices"],
    refetchInterval: 60_000,
    staleTime: 55_000,
  });
  const items = data?.items ?? [];
  if (!items.length) return null;

  const fmt = (v: number, d: number) =>
    v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

  const strip = (dup: boolean) => (
    <div className="flex shrink-0 items-center" aria-hidden={dup ? "true" : undefined}>
      {items.map((r) => {
        const pct = r.changePct ?? 0;
        const up = pct > 0.005;
        const down = pct < -0.005;
        const cls = up ? "pb-tape-up" : down ? "pb-tape-down" : "pb-tape-flat";
        return (
          <div key={(dup ? "d" : "") + r.symbol} className="flex items-center gap-2 px-4 whitespace-nowrap">
            <span className="text-[9px] font-bold text-cyan-300/70 border border-cyan-400/30 rounded px-1 leading-4">{r.region}</span>
            <span className="text-[12px] font-bold tracking-widest text-slate-100">{r.name}</span>
            <span className={`text-[13px] font-bold ${cls}`}>{fmt(r.price, r.decimals)}</span>
            <span className={`text-[12px] font-bold ${cls}`}>
              {up ? "▲" : down ? "▼" : "■"} {pct >= 0 ? "+" : ""}
              {pct.toFixed(2)}%
            </span>
            <span className="text-cyan-500/40 pl-2">|</span>
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      translate="no"
      className="notranslate pb-tape relative mt-3 overflow-hidden rounded-lg border border-cyan-400/35 bg-[#03080f] font-mono"
      data-testid="world-ticker-tape"
      title="World markets: change since yesterday's close. For information only."
    >
      <div className="pb-tape-track flex w-max py-1.5">
        {strip(false)}
        {strip(true)}
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-[#03080f] to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#03080f] to-transparent" />
      <div className="pb-tape-scan pointer-events-none absolute inset-0" />
    </div>
  );
}
