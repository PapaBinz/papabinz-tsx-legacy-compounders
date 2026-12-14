import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useOwnedHoldings } from "@/components/ThermoSidePanels";
import { useAppLang } from "@/lib/i18n";

/** Both tapes scroll at exactly the same speed (pixels per second), whatever their length. */
const TAPE_PX_PER_SEC = 66; // same pace as the first version of the world tape

type Row = {
  symbol: string;
  name: string;
  region: string;
  decimals: number;
  price: number;
  change: number | null;
  changePct: number | null;
};

const fmt = (v: number, d: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

function TapeItem({ tag, name, price, pct, decimals, big = false }: { tag: string; name: string; price: number | null; pct: number | null; decimals: number; big?: boolean }) {
  const p = pct ?? 0;
  const up = pct !== null && p > 0.005;
  const down = pct !== null && p < -0.005;
  const cls = up ? "pb-tape-up" : down ? "pb-tape-down" : "pb-tape-flat";
  return (
    <div className={`flex items-center whitespace-nowrap ${big ? "gap-3 px-6" : "gap-2 px-4"}`}>
      <span className={`font-bold text-cyan-300/70 border border-cyan-400/30 rounded ${big ? "text-[13px] px-1.5 leading-6" : "text-[9px] px-1 leading-4"}`}>{tag}</span>
      <span className={`font-bold tracking-widest text-slate-100 ${big ? "text-[24px]" : "text-[12px]"}`}>{name}</span>
      <span className={`font-bold ${big ? "text-[26px]" : "text-[13px]"} ${cls}`}>{price !== null ? fmt(price, decimals) : "--"}</span>
      <span className={`font-bold ${big ? "text-[24px]" : "text-[12px]"} ${cls}`}>
        {up ? "▲" : down ? "▼" : "■"} {pct === null ? "--" : `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`}
      </span>
      <span className={`text-cyan-500/40 pl-2 ${big ? "text-[24px]" : ""}`}>|</span>
    </div>
  );
}

/** Shared futuristic tape shell: continuous loop, hover pauses, constant speed. */
export function TapeShell({
  label,
  labelClass,
  children,
  testId,
  title,
  className = "",
  big = false,
  speed = TAPE_PX_PER_SEC,
}: {
  label?: string;
  labelClass?: string;
  children: (copy: number) => ReactNode;
  testId: string;
  title: string;
  className?: string;
  big?: boolean;
  speed?: number;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [duration, setDuration] = useState(60);
  const [repeat, setRepeat] = useState(1);

  useLayoutEffect(() => {
    const measure = () => {
      const strip = stripRef.current;
      const box = boxRef.current;
      if (!strip || !box) return;
      const w = strip.scrollWidth;
      if (!w) return;
      // Short lists are repeated so the tape is always full, with no empty gap.
      const one = w / repeat;
      const need = Math.max(1, Math.ceil((box.clientWidth + 40) / one));
      if (need !== repeat) {
        setRepeat(need);
        return;
      }
      setDuration(Math.max(8, w / speed));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (stripRef.current) ro.observe(stripRef.current);
    if (boxRef.current) ro.observe(boxRef.current);
    return () => ro.disconnect();
  });

  const strip = (dup: boolean) => (
    <div ref={dup ? undefined : stripRef} className="flex shrink-0 items-center" aria-hidden={dup ? "true" : undefined}>
      {Array.from({ length: repeat }, (_, i) => (
        <div key={i} className="flex shrink-0 items-center">
          {children(i + (dup ? repeat : 0))}
        </div>
      ))}
    </div>
  );

  return (
    <div
      translate="no"
      className={`notranslate pb-tape relative flex items-stretch overflow-hidden rounded-lg border border-cyan-400/35 bg-[#03080f] font-mono ${className}`}
      data-testid={testId}
      title={title}
    >
      {label && (
        <div className={`relative z-10 shrink-0 flex items-center font-extrabold tracking-widest ${big ? "px-3.5 text-[15px] leading-tight text-center w-[92px]" : "px-2.5 text-[10px]"} border-r border-cyan-400/30 bg-[#03080f] ${labelClass ?? "text-cyan-300"}`}>
          {label}
        </div>
      )}
      <div ref={boxRef} className="relative flex-1 overflow-hidden">
        <div className={`pb-tape-track flex w-max ${big ? "py-3" : "py-1.5"}`} style={{ animationDuration: `${duration}s` }}>
          {strip(false)}
          {strip(true)}
        </div>
        <div className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-[#03080f] to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#03080f] to-transparent" />
      </div>
      <div className="pb-tape-scan pointer-events-none absolute inset-0" />
    </div>
  );
}

/** World indices tape (under the thermometers). */
export function WorldTickerTape() {
  const { data } = useQuery<{ items: Row[] }>({
    queryKey: ["/api/world-indices"],
    refetchInterval: 60_000,
    staleTime: 55_000,
  });
  const items = data?.items ?? [];
  if (!items.length) return null;
  return (
    <TapeShell testId="world-ticker-tape" title="World markets: change since yesterday's close. For information only." className="mt-3">
      {(c) =>
        items.map((r) => (
          <TapeItem key={`${c}-${r.symbol}`} tag={r.region} name={r.name} price={r.price} pct={r.changePct} decimals={r.decimals} />
        ))
      }
    </TapeShell>
  );
}

type LiveQ = { price?: number | null; changesPercentage?: number | null };

/** Pierre & Flora portfolio tape (under the world tape). Built from owned holdings saved in this browser. */
export function PortfolioTickerTape() {
  const owned = useOwnedHoldings();
  const lang = useAppLang();

  // One entry per ticker, tagged with who owns it (from the holding note, same rule as the portfolio)
  const byTicker = new Map<string, Set<string>>();
  for (const it of owned) {
    const t = (it.shortTicker || it.symbol).toUpperCase().replace(/\.TO$/, "");
    const n = (it.note || "").toLowerCase();
    const who = /\bpierre\b/.test(n) ? "P" : /\bflora\b/.test(n) ? "F" : "O";
    if (!byTicker.has(t)) byTicker.set(t, new Set());
    byTicker.get(t)!.add(who);
  }
  const tickers = Array.from(byTicker.keys());

  const quotes = useQueries({
    queries: tickers.map((t) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(t)}`],
      staleTime: 60_000,
      refetchInterval: 120_000,
      retry: 1,
    })),
  });

  if (!tickers.length) return null;

  const tagOf = (set: Set<string>) => {
    const p = set.has("P");
    const f = set.has("F");
    if (p && f) return "P+F";
    if (p) return "P";
    if (f) return "F";
    return lang === "fr" ? "AUT" : "OTH";
  };

  return (
    <TapeShell
      testId="portfolio-ticker-tape"
      title={lang === "fr" ? "Titres de votre portefeuille : variation depuis la clôture d'hier. Privé à ce navigateur." : "Your portfolio holdings: change since yesterday's close. Private to this browser."}
      label={lang === "fr" ? "PIERRE & FLORA" : "PIERRE & FLORA"}
      labelClass="text-amber-300"
      className="mt-3"
      big
    >
      {(c) =>
        tickers.map((t, i) => {
          const q = (quotes[i]?.data ?? {}) as LiveQ;
          const price = typeof q.price === "number" ? q.price : null;
          const pct = typeof q.changesPercentage === "number" ? q.changesPercentage : null;
          return <TapeItem key={`${c}-${t}`} tag={tagOf(byTicker.get(t)!)} name={t} price={price} pct={pct} decimals={2} big />;
        })
      }
    </TapeShell>
  );
}
