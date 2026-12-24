import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useAppLang } from "@/lib/i18n";

/**
 * Option 3: four live mini-charts (TSX, Bitcoin, Nasdaq, S&P 500) that replace the thermometers.
 * Tap a card to open a detailed chart (line or candles, 1D to 5Y), then close to come back.
 * Drawn by the app itself (SVG): no outside logo or link. Data refreshed about every minute.
 * PapaBinZ's mood stays on TSX + S&P 500 + Nasdaq (computed in MarketThermometer).
 */

export type MarketKey = "tsx" | "btc" | "nasdaq" | "sp500";
type Pt = { t: number; o: number; h: number; l: number; c: number };
type ChartData = {
  which: string;
  name: string;
  range: string;
  currency: string;
  price: number | null;
  base: number | null;
  change: number | null;
  changePct: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  crypto: boolean;
  points: Pt[];
};
type Quote = { price: number | null; change: number | null; changesPercentage: number | null };

const MARKETS: { key: MarketKey; label: string; sub: { en: string; fr: string }; quote: string; scale: number; btn: string }[] = [
  { key: "tsx", label: "TSX", sub: { en: "Canada", fr: "Canada" }, quote: "/api/tsx-index", scale: 2, btn: "bg-red-600 text-white" },
  { key: "btc", label: "BITCOIN", sub: { en: "24 h", fr: "24 h" }, quote: "/api/crypto-quote/BTC", scale: 5, btn: "bg-amber-500 text-amber-950" },
  { key: "nasdaq", label: "NASDAQ", sub: { en: "Composite", fr: "Composite" }, quote: "/api/us-index/nasdaq", scale: 2, btn: "bg-violet-600 text-white" },
  { key: "sp500", label: "S&P 500", sub: { en: "USA", fr: "É.-U." }, quote: "/api/us-index/sp500", scale: 2, btn: "bg-sky-600 text-white" },
];

const RANGES: { key: string; en: string; fr: string; cls: string }[] = [
  { key: "1d", en: "1D", fr: "1J", cls: "bg-emerald-600" },
  { key: "5d", en: "5D", fr: "5J", cls: "bg-sky-600" },
  { key: "1mo", en: "1M", fr: "1M", cls: "bg-violet-600" },
  { key: "6mo", en: "6M", fr: "6M", cls: "bg-amber-600" },
  { key: "1y", en: "1Y", fr: "1A", cls: "bg-rose-600" },
  { key: "5y", en: "5Y", fr: "5A", cls: "bg-teal-600" },
];

/* ---------- same 5-level scale as the old thermometers ---------- */
function level(pct: number, max: number) {
  const c = Math.max(-max, Math.min(max, pct));
  return (c + max) / (2 * max);
}
function moodColor(lv: number) {
  return `hsl(${Math.round(lv * 130)} 85% 48%)`;
}
function textOn(lv: number) {
  return lv > 0.28 && lv < 0.85 ? "#111827" : "#ffffff";
}
function rating(pct: number, fr: boolean) {
  const r = pct <= -1.5 ? 0 : pct <= -0.5 ? 1 : pct < 0.5 ? 2 : pct < 1.5 ? 3 : 4;
  return (fr ? ["Très faible", "Faible", "Neutre", "Fort", "Très fort"] : ["Very Weak", "Weak", "Neutral", "Strong", "Very Strong"])[r];
}

function fmtNum(v: number | null | undefined, fr: boolean, dec = 2) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString(fr ? "fr-CA" : "en-CA", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtPct(v: number | null | undefined, fr: boolean) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const s = `${v > 0 ? "+" : v < 0 ? "-" : ""}${fmtNum(Math.abs(v), fr, 2)}`;
  return fr ? `${s}\u00a0%` : `${s}%`;
}
function fmtTime(t: number, range: string, fr: boolean, long = false) {
  const d = new Date(t);
  const loc = fr ? "fr-CA" : "en-CA";
  const tz = "America/Toronto";
  if (range === "1d") return d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit", timeZone: tz });
  if (range === "5d" || range === "1mo")
    return long
      ? d.toLocaleString(loc, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz })
      : d.toLocaleDateString(loc, { weekday: range === "5d" ? "short" : undefined, day: "numeric", month: "short", timeZone: tz });
  if (range === "5y") return d.toLocaleDateString(loc, { month: "short", year: "numeric", timeZone: tz });
  return d.toLocaleDateString(loc, { day: "numeric", month: "short", year: long ? "numeric" : undefined, timeZone: tz });
}

function useChart(key: MarketKey, range: string, enabled = true) {
  return useQuery<ChartData>({
    queryKey: [`/api/index-chart/${key}?range=${range}`],
    enabled,
    staleTime: range === "1d" ? 30_000 : 5 * 60_000,
    refetchInterval: range === "1d" || range === "5d" ? 60_000 : false,
    refetchOnWindowFocus: false,
  });
}
function useQuote(endpoint: string) {
  // Same query keys as the rest of the app (and PapaBinZ's mood), so no extra network calls.
  return useQuery<Quote>({ queryKey: [endpoint], staleTime: 60_000, refetchInterval: 60_000, refetchOnWindowFocus: false });
}

const NO_POINTS: ChartData["points"] = [];

/* ---------- the chart itself (SVG, responsive, touch to read a value) ---------- */
function PriceChart({
  data,
  type,
  height,
  interactive,
  fr,
  testId,
}: {
  data: ChartData;
  type: "line" | "candles";
  height: number;
  interactive: boolean;
  fr: boolean;
  testId?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(300);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(120, Math.round(el.clientWidth))));
    ro.observe(el);
    setW(Math.max(120, Math.round(el.clientWidth)));
    return () => ro.disconnect();
  }, []);

  const pts = Array.isArray(data?.points) ? data.points : NO_POINTS;
  const axes = interactive;
  const padR = axes ? 62 : 2;
  const padB = axes ? 22 : 2;
  const padT = axes ? 30 : 3;
  const padL = 2;
  const innerW = Math.max(10, w - padL - padR);
  const innerH = Math.max(10, height - padT - padB);

  const geo = useMemo(() => {
    if (!pts.length) return null;
    const vals: number[] = [];
    for (const p of pts) {
      if (type === "candles") vals.push(p.h, p.l);
      else vals.push(p.c);
    }
    if (data.base && data.range === "1d") vals.push(data.base);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi === lo) {
      hi += 1;
      lo -= 1;
    }
    const pad = (hi - lo) * 0.06;
    lo -= pad;
    hi += pad;
    const n = pts.length;
    const x = (i: number) => padL + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
    const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * innerH;
    return { lo, hi, n, x, y };
  }, [pts, type, data.base, data.range, innerW, innerH, padT]);

  if (!geo) {
    return (
      <div ref={wrap} style={{ height }} className="flex items-center justify-center text-xs text-muted-foreground">
        {fr ? "Pas de données" : "No data"}
      </div>
    );
  }
  const { lo, hi, n, x, y } = geo;
  const last = pts[n - 1].c;
  const ref = data.base ?? pts[0].c;
  const up = last >= ref;
  const col = up ? "#10b981" : "#ef4444";
  const gid = `pcg-${data.which}-${data.range}-${interactive ? "b" : "s"}`;
  const dec = hi - lo < 5 ? 2 : hi > 10000 ? 0 : 2;

  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join("");
  const area = `${line}L${x(n - 1).toFixed(1)},${padT + innerH}L${x(0).toFixed(1)},${padT + innerH}Z`;
  const cw = Math.max(1, Math.min(9, (innerW / n) * 0.65));

  const yTicks = axes ? [0, 1, 2, 3].map((k) => lo + ((hi - lo) * (k + 0.5)) / 4) : [];
  const xTicks = axes ? (w < 420 ? [0.08, 0.5, 0.92] : [0.05, 0.28, 0.5, 0.72, 0.95]).map((f) => Math.round(f * (n - 1))) : [];

  const onMove = (clientX: number) => {
    const el = wrap.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = clientX - r.left - padL;
    const i = Math.round((px / innerW) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const hp = hover !== null ? pts[hover] : null;

  return (
    <div
      ref={wrap}
      className="relative w-full select-none"
      style={{ height, touchAction: interactive ? "pan-y" : undefined }}
      data-testid={testId}
      onPointerMove={interactive ? (e) => onMove(e.clientX) : undefined}
      onPointerDown={interactive ? (e) => onMove(e.clientX) : undefined}
      onPointerLeave={interactive ? () => setHover(null) : undefined}
    >
      <svg width={w} height={height} className="block" aria-hidden="true">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={col} stopOpacity={0.35} />
            <stop offset="100%" stopColor={col} stopOpacity={0} />
          </linearGradient>
        </defs>
        {axes &&
          yTicks.map((v) => (
            <g key={v}>
              <line x1={padL} x2={padL + innerW} y1={y(v)} y2={y(v)} stroke="hsl(var(--border))" strokeOpacity={0.5} />
              <text x={padL + innerW + 6} y={y(v) + 4} fontSize="11" fill="hsl(var(--muted-foreground))" fontFamily="ui-monospace, monospace">
                {fmtNum(v, fr, dec)}
              </text>
            </g>
          ))}
        {data.base && data.range === "1d" && (
          <line
            x1={padL}
            x2={padL + innerW}
            y1={y(data.base)}
            y2={y(data.base)}
            stroke="hsl(var(--muted-foreground))"
            strokeDasharray="4 4"
            strokeOpacity={0.8}
          />
        )}
        {type === "line" ? (
          <>
            <path d={area} fill={`url(#${gid})`} />
            <path d={line} fill="none" stroke={col} strokeWidth={interactive ? 2 : 1.6} strokeLinejoin="round" />
          </>
        ) : (
          pts.map((p, i) => {
            const green = p.c >= p.o;
            const c = green ? "#10b981" : "#ef4444";
            const top = y(Math.max(p.o, p.c));
            const bot = y(Math.min(p.o, p.c));
            return (
              <g key={p.t}>
                <line x1={x(i)} x2={x(i)} y1={y(p.h)} y2={y(p.l)} stroke={c} strokeWidth={1} />
                <rect x={x(i) - cw / 2} y={top} width={cw} height={Math.max(1, bot - top)} fill={c} />
              </g>
            );
          })
        )}
        {!interactive && <circle cx={x(n - 1)} cy={y(last)} r={2.4} fill={col} />}
        {axes &&
          xTicks.map((i, k) => (
            <text
              key={`${i}-${k}`}
              x={x(i)}
              y={height - 6}
              fontSize="11"
              textAnchor="middle"
              fill="hsl(var(--muted-foreground))"
            >
              {fmtTime(pts[i].t, data.range, fr)}
            </text>
          ))}
        {hp && hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + innerH} stroke="hsl(var(--foreground))" strokeOpacity={0.5} strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(hp.c)} r={4} fill={col} stroke="white" strokeWidth={1.5} />
          </>
        )}
      </svg>
      {hp && (
        <div
          className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 rounded-md bg-slate-800/95 px-2 py-1 text-[12px] font-mono text-white whitespace-nowrap shadow"
          data-testid="chart-tooltip"
        >
          <span className="text-slate-300">{fmtTime(hp.t, data.range, fr, true)}</span>{" "}
          {type === "candles" ? (
            <>
              O {fmtNum(hp.o, fr, dec)} H {fmtNum(hp.h, fr, dec)} L {fmtNum(hp.l, fr, dec)} C <b>{fmtNum(hp.c, fr, dec)}</b>
            </>
          ) : (
            <b>{fmtNum(hp.c, fr, dec)}</b>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- one mini card ---------- */
function MiniCard({ m, onOpen, fr }: { m: (typeof MARKETS)[number]; onOpen: () => void; fr: boolean }) {
  const chart = useChart(m.key, "1d");
  const q = useQuote(m.quote);
  const pct = q.data?.changesPercentage ?? chart.data?.changePct ?? null;
  const price = q.data?.price ?? chart.data?.price ?? null;
  const has = typeof pct === "number" && Number.isFinite(pct);
  const lv = has ? level(pct as number, m.scale) : 0.5;
  const mc = has ? moodColor(lv) : "hsl(var(--muted))";
  const pc = !has ? undefined : (pct as number) > 0 ? "#34d399" : (pct as number) < 0 ? "#f87171" : undefined;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex min-w-0 flex-col rounded-xl border-2 bg-slate-900/60 p-2 sm:p-2.5 text-left transition hover:bg-slate-800/70 active:scale-[0.98]"
      style={{ borderColor: has ? `color-mix(in srgb, ${mc} 55%, transparent)` : "hsl(var(--border))" }}
      aria-label={`${m.label} — ${fr ? "ouvrir le graphique détaillé" : "open detailed chart"}`}
      data-testid={`mini-chart-${m.key}`}
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[13px] sm:text-sm font-extrabold tracking-wide text-foreground">{m.label}</span>
        <span className="text-[10px] text-muted-foreground truncate">{m.sub[fr ? "fr" : "en"]}</span>
      </div>
      <div className={`mt-0.5 flex items-baseline justify-between gap-x-1 ${fr ? "flex-wrap lg:flex-col lg:items-stretch" : ""}`}>
        <span className="font-mono text-[13px] sm:text-[15px] font-bold text-foreground tabular-nums whitespace-nowrap" data-testid={`mini-chart-${m.key}-price`}>
          {fmtNum(price, fr, m.key === "btc" ? 0 : 2)}
        </span>
        <span className="font-mono text-[12px] sm:text-[13px] font-extrabold tabular-nums whitespace-nowrap ml-auto" style={{ color: pc }} data-testid={`mini-chart-${m.key}-pct`}>
          {q.isLoading && !has ? "..." : fmtPct(pct, fr)}
        </span>
      </div>
      <div className="mt-1">
        {chart.data ? (
          <PriceChart data={chart.data} type="line" height={52} interactive={false} fr={fr} />
        ) : (
          <div className="h-[52px] rounded bg-slate-800/50 animate-pulse" />
        )}
      </div>
      <div className="mt-1 flex items-center justify-between gap-1">
        <span
          className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full"
          style={{ backgroundColor: mc, color: has ? textOn(lv) : undefined }}
          data-testid={`mini-chart-${m.key}-rating`}
        >
          {has ? rating(((pct as number) * 2) / m.scale, fr) : fr ? "Pas de données" : "No data"}
        </span>
        <span className="text-[10px] font-semibold text-sky-300 group-hover:underline">{fr ? "Détails" : "Details"}</span>
      </div>
    </button>
  );
}

/* ---------- detailed chart window ---------- */
function DetailDialog({ open, onClose, start, fr }: { open: boolean; onClose: () => void; start: MarketKey; fr: boolean }) {
  const [key, setKey] = useState<MarketKey>(start);
  const [range, setRange] = useState("1d");
  const [type, setType] = useState<"line" | "candles">("line");
  useEffect(() => {
    if (open) {
      setKey(start);
      setRange("1d");
    }
  }, [open, start]);
  const m = MARKETS.find((x) => x.key === key)!;
  const chart = useChart(key, range, open);
  const q = useQuote(m.quote);
  const d = chart.data;
  const isDay = range === "1d";
  const pct = isDay ? q.data?.changesPercentage ?? d?.changePct ?? null : d?.changePct ?? null;
  const chg = isDay ? q.data?.change ?? d?.change ?? null : d?.change ?? null;
  const price = q.data?.price ?? d?.price ?? null;
  const pc = pct === null ? undefined : pct > 0 ? "#34d399" : pct < 0 ? "#f87171" : undefined;
  const hiLo = useMemo(() => {
    if (!d?.points?.length) return null;
    return { hi: Math.max(...d.points.map((p) => p.h)), lo: Math.min(...d.points.map((p) => p.l)) };
  }, [d]);
  const dec = key === "btc" ? 0 : 2;
  const periodLabel = isDay
    ? key === "btc"
      ? fr ? "sur 24 h" : "over 24 h"
      : fr ? "aujourd'hui" : "today"
    : fr ? `sur ${RANGES.find((r) => r.key === range)?.fr}` : `over ${RANGES.find((r) => r.key === range)?.en}`;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[96vw] max-w-3xl max-h-[92vh] overflow-y-auto p-3 sm:p-5 gap-3" data-testid="chart-detail">
        <div className="pr-8">
          <DialogTitle className="text-lg sm:text-xl font-extrabold">
            {m.label} <span className="text-sm font-medium text-muted-foreground">{d?.name ?? ""}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">{fr ? "Graphique détaillé" : "Detailed chart"}</DialogDescription>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-mono text-2xl sm:text-3xl font-black tabular-nums" data-testid="chart-detail-price">
              {fmtNum(price, fr, dec)}
              {d?.currency && <span className="ml-1 text-sm font-semibold text-muted-foreground">{d.currency}</span>}
            </span>
            <span className="font-mono text-base sm:text-lg font-extrabold tabular-nums" style={{ color: pc }} data-testid="chart-detail-change">
              {chg !== null ? `${chg > 0 ? "+" : chg < 0 ? "-" : ""}${fmtNum(Math.abs(chg), fr, dec)} ` : ""}({fmtPct(pct, fr)})
            </span>
            <span className="text-sm text-muted-foreground">{periodLabel}</span>
          </div>
        </div>

        {/* Switch market without closing */}
        <div className="grid grid-cols-4 gap-1.5" role="tablist">
          {MARKETS.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={x.key === key}
              onClick={() => setKey(x.key)}
              className={`h-10 rounded-lg text-[12px] sm:text-sm font-extrabold transition ${x.btn} ${
                x.key === key ? "ring-2 ring-white/80 opacity-100" : "opacity-70 hover:opacity-90"
              }`}
              data-testid={`chart-tab-${x.key}`}
            >
              {x.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-border/60 bg-slate-950/60 p-1.5 sm:p-2">
          {d ? (
            <PriceChart data={d} type={type} height={typeof window !== "undefined" && window.innerWidth < 640 ? 260 : 340} interactive fr={fr} testId="chart-detail-svg" />
          ) : (
            <div className="h-[260px] sm:h-[340px] flex items-center justify-center text-sm text-muted-foreground">
              {chart.isError ? (fr ? "Données indisponibles pour le moment." : "Data unavailable right now.") : fr ? "Chargement..." : "Loading..."}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRange(r.key)}
                aria-pressed={range === r.key}
                className={`h-10 min-w-[44px] px-2.5 rounded-lg text-sm font-extrabold text-white transition ${r.cls} ${
                  range === r.key ? "ring-2 ring-white/80" : "opacity-70 hover:opacity-90"
                }`}
                data-testid={`chart-range-${r.key}`}
              >
                {fr ? r.fr : r.en}
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setType("line")}
              aria-pressed={type === "line"}
              className={`h-10 px-3 rounded-lg text-sm font-bold transition bg-cyan-600 text-white ${type === "line" ? "ring-2 ring-white/80" : "opacity-70 hover:opacity-90"}`}
              data-testid="chart-type-line"
            >
              {fr ? "Ligne" : "Line"}
            </button>
            <button
              type="button"
              onClick={() => setType("candles")}
              aria-pressed={type === "candles"}
              className={`h-10 px-3 rounded-lg text-sm font-bold transition bg-fuchsia-600 text-white ${type === "candles" ? "ring-2 ring-white/80" : "opacity-70 hover:opacity-90"}`}
              data-testid="chart-type-candles"
            >
              {fr ? "Chandeliers" : "Candles"}
            </button>
          </div>
        </div>

        {hiLo && (
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-lg bg-slate-800/60 px-3 py-2">
              <div className="text-xs text-muted-foreground">{fr ? "Plus haut de la période" : "Period high"}</div>
              <div className="font-mono font-bold tabular-nums text-emerald-300">{fmtNum(hiLo.hi, fr, dec)}</div>
            </div>
            <div className="rounded-lg bg-slate-800/60 px-3 py-2">
              <div className="text-xs text-muted-foreground">{fr ? "Plus bas de la période" : "Period low"}</div>
              <div className="font-mono font-bold tabular-nums text-red-300">{fmtNum(hiLo.lo, fr, dec)}</div>
            </div>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          {fr
            ? "Touchez ou glissez sur le graphique pour lire une valeur. Données rafraîchies environ chaque minute, avec un léger délai possible. Pointillé = clôture d'hier (1J ; Bitcoin : il y a 24 h). À titre informatif seulement."
            : "Touch or drag on the chart to read a value. Data refreshed about every minute and may be slightly delayed. Dotted line = yesterday's close (1D; Bitcoin: 24 h ago). For information only."}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="h-11 w-full rounded-xl bg-slate-700 text-white font-bold hover:bg-slate-600"
          data-testid="chart-detail-close"
        >
          {fr ? "Retour" : "Back"}
        </button>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- public: the 4-card grid ---------- */
export function MarketMiniCharts() {
  const fr = useAppLang() === "fr";
  const [open, setOpen] = useState<MarketKey | null>(null);
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 max-w-2xl mx-auto" data-testid="market-mini-charts">
        {MARKETS.map((m) => (
          <MiniCard key={m.key} m={m} fr={fr} onOpen={() => setOpen(m.key)} />
        ))}
      </div>
      <p className="text-[10px] sm:text-[11px] text-muted-foreground text-center mt-1.5">
        {fr
          ? "Touchez un graphique pour les détails. Mise à jour chaque minute. Humeur de PapaBinZ : TSX, S&P 500 et Nasdaq. À titre informatif seulement."
          : "Tap a chart for details. Updates every minute. PapaBinZ's mood: TSX, S&P 500 and Nasdaq. For information only."}
      </p>
      <DetailDialog open={open !== null} start={open ?? "tsx"} onClose={() => setOpen(null)} fr={fr} />
    </>
  );
}
