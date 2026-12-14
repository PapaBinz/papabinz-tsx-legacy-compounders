import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { CalendarDays, LayoutGrid } from "lucide-react";
import { useOwnedHoldings, torontoParts, addMonths, type LiveQ } from "@/components/ThermoSidePanels";
import { useAppLang } from "@/lib/i18n";

/**
 * PC only (lg and up): two boxes under the Pierre & Flora tape.
 * Left = upcoming distributions in the next 30 days (estimates, per owner).
 * Right = today's move of each owned holding, tile size = amount held.
 * Computed in this browser from the owned holdings. Hidden on phones and tablets.
 */

type Owner = "Pierre" | "Flora" | "Other";
const ownerOf = (note: string): Owner => {
  const n = (note || "").toLowerCase();
  return /\bpierre\b/.test(n) ? "Pierre" : /\bflora\b/.test(n) ? "Flora" : "Other";
};
const clean = (t: string) => t.toUpperCase().replace(/\.TO$/i, "");

function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function PcPortfolioExtras() {
  const owned = useOwnedHoldings();
  const fr = useAppLang() === "fr";
  const locale = fr ? "fr-CA" : "en-CA";
  const money = (v: number, d = 0) =>
    v.toLocaleString(locale, { style: "currency", currency: "CAD", minimumFractionDigits: d, maximumFractionDigits: d });

  const tickers = useMemo(() => Array.from(new Set(owned.map((it) => it.shortTicker || it.symbol))), [owned]);
  const quotes = useQueries({
    queries: tickers.map((t) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(t)}`],
      staleTime: 60_000,
      refetchInterval: 120_000,
      retry: 1,
    })),
  });
  const stamp = quotes.map((q) => q.dataUpdatedAt).join(",");
  const today = torontoParts(new Date()).ymd;
  const end = addDays(today, 30);

  const { pays, payTotal, tiles, totalValue } = useMemo(() => {
    const qMap = new Map<string, LiveQ>();
    tickers.forEach((t, i) => qMap.set(t, (quotes[i]?.data ?? {}) as LiveQ));

    // Upcoming payments within 30 days
    const payMap = new Map<string, { date: string; ticker: string; est: boolean; byOwner: Record<Owner, number>; total: number }>();
    // Today's move per ticker
    const tileMap = new Map<string, { ticker: string; value: number; pct: number | null; owners: Set<Owner> }>();

    for (const it of owned) {
      const t = it.shortTicker || it.symbol;
      const q = qMap.get(t) ?? {};
      const amt = Number(it.amountCad) || 0;
      const owner = ownerOf(it.note);
      const key = clean(t);

      const tile = tileMap.get(key) ?? { ticker: key, value: 0, pct: null, owners: new Set<Owner>() };
      tile.value += amt;
      tile.owners.add(owner);
      if (typeof q.changesPercentage === "number" && Number.isFinite(q.changesPercentage)) tile.pct = q.changesPercentage;
      tileMap.set(key, tile);

      const pay = q.dividendPayDate?.slice(0, 10);
      const price = q.price ?? it.lastPrice ?? null;
      const per = q.dividendAmount ?? 0;
      if (!pay || !price || !(per > 0)) continue;
      const yld = (q.dividendYield ?? it.dividendYieldTTM ?? 0) as number;
      let months = 3;
      if (yld > 0) {
        const perYear = (price * yld) / 100 / per;
        months = perYear >= 9 ? 1 : perYear >= 3 ? 3 : perYear >= 1.6 ? 6 : 12;
      }
      let date = pay;
      let est = false;
      let guard = 0;
      while (date < today && guard++ < 60) {
        date = addMonths(date, months);
        est = true;
      }
      const amount = (amt / price) * per;
      guard = 0;
      while (date <= end && guard++ < 6) {
        const k = `${date}|${key}`;
        const cur = payMap.get(k) ?? { date, ticker: key, est, byOwner: { Pierre: 0, Flora: 0, Other: 0 }, total: 0 };
        cur.byOwner[owner] += amount;
        cur.total += amount;
        cur.est = cur.est || est;
        payMap.set(k, cur);
        date = addMonths(date, months);
        est = true;
      }
    }
    const pays = Array.from(payMap.values()).sort((a, b) => a.date.localeCompare(b.date) || b.total - a.total);
    const payTotal = pays.reduce((s, p) => s + p.total, 0);
    const tiles = Array.from(tileMap.values()).sort((a, b) => b.value - a.value);
    const totalValue = tiles.reduce((s, x) => s + x.value, 0);
    return { pays, payTotal, tiles, totalValue };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owned, stamp, today, end]);

  if (!owned.length) return null;
  const loading = quotes.some((q) => q.isLoading);

  const dateLabel = (ymd: string) =>
    new Date(`${ymd}T12:00:00Z`).toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

  const tileColor = (pct: number | null) => {
    if (pct === null) return { bg: "rgba(100,116,139,0.35)", fg: "#e2e8f0" };
    const a = Math.min(1, Math.abs(pct) / 2);
    if (Math.abs(pct) < 0.05) return { bg: "rgba(100,116,139,0.45)", fg: "#f1f5f9" };
    return pct > 0
      ? { bg: `rgba(22,163,74,${0.35 + a * 0.55})`, fg: "#ffffff" }
      : { bg: `rgba(220,38,38,${0.35 + a * 0.55})`, fg: "#ffffff" };
  };

  return (
    <div className="hidden lg:grid grid-cols-2 gap-3 mt-3" data-testid="pc-portfolio-extras">
      {/* Upcoming distributions */}
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 min-w-0" data-testid="pc-upcoming-paydays">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-400">
            <CalendarDays className="w-3.5 h-3.5" /> {fr ? "Prochains versements (30 j)" : "Upcoming paydays · 30 days"}
          </span>
          {payTotal > 0 && (
            <span className="text-sm font-extrabold num text-emerald-400" data-testid="pc-paydays-total">
              {money(payTotal)}
            </span>
          )}
        </div>
        {pays.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3">
            {loading ? (fr ? "Chargement…" : "Loading…") : fr ? "Aucun versement prévu dans les 30 prochains jours." : "No payment expected in the next 30 days."}
          </p>
        ) : (
          <ul className="space-y-1.5 max-h-[148px] overflow-y-auto pr-1">
            {pays.map((p) => (
              <li key={`${p.date}-${p.ticker}`} className="flex items-center gap-2 text-xs rounded-lg bg-background/40 px-2 py-1.5">
                <span className="w-[86px] shrink-0 font-semibold text-muted-foreground">{dateLabel(p.date)}</span>
                <span className="font-extrabold">{p.ticker}</span>
                <span className="ml-auto flex items-center gap-1 flex-wrap justify-end">
                  {p.byOwner.Pierre > 0 && (
                    <span className="rounded-md bg-sky-600 text-white font-bold px-1.5 py-0.5 num">Pierre {money(p.byOwner.Pierre)}</span>
                  )}
                  {p.byOwner.Flora > 0 && (
                    <span className="rounded-md bg-rose-600 text-white font-bold px-1.5 py-0.5 num">Flora {money(p.byOwner.Flora)}</span>
                  )}
                  {p.byOwner.Other > 0 && (
                    <span className="rounded-md bg-slate-600 text-white font-bold px-1.5 py-0.5 num">
                      {fr ? "Autre" : "Other"} {money(p.byOwner.Other)}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[10px] text-muted-foreground mt-2">
          {fr
            ? "Estimations selon le dernier versement connu, avant impôt. Jamais garanti."
            : "Estimates from the last known payment, before tax. Never guaranteed."}
        </p>
      </div>

      {/* Today's move per holding */}
      <div className="rounded-xl border border-sky-500/40 bg-sky-500/5 p-3 min-w-0" data-testid="pc-holdings-today">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-sky-400">
            <LayoutGrid className="w-3.5 h-3.5" /> {fr ? "Mes titres aujourd'hui" : "My holdings today"}
          </span>
          <span className="text-[10px] text-muted-foreground">{fr ? "Taille = montant détenu" : "Size = amount held"}</span>
        </div>
        <div className="flex flex-wrap gap-1.5 max-h-[148px] overflow-y-auto">
          {tiles.map((x) => {
            const w = totalValue > 0 ? x.value / totalValue : 0;
            const c = tileColor(x.pct);
            const big = w >= 0.25;
            return (
              <div
                key={x.ticker}
                className="rounded-lg px-2 py-1.5 flex flex-col justify-center min-w-[72px]"
                style={{ backgroundColor: c.bg, color: c.fg, flexGrow: Math.max(1, Math.round(w * 20)), flexBasis: `${Math.max(72, w * 360)}px`, minHeight: big ? 64 : 44 }}
                title={`${x.ticker}: ${money(x.value)}`}
                data-testid={`pc-tile-${x.ticker}`}
              >
                <span className={`${big ? "text-base" : "text-xs"} font-extrabold leading-tight`}>{x.ticker}</span>
                <span className={`${big ? "text-sm" : "text-[11px]"} font-bold num leading-tight`}>
                  {x.pct === null ? "—" : `${x.pct >= 0 ? "+" : ""}${x.pct.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${fr ? " %" : "%"}`}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-muted-foreground mt-2">
          {fr ? "Variation depuis la clôture d'hier. Privé à ce navigateur." : "Change since yesterday's close. Private to this browser."}
        </p>
      </div>
    </div>
  );
}
