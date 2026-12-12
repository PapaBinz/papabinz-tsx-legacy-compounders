import { useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { HandCoins, X } from "lucide-react";
import { useOwnedHoldings, torontoParts, addMonths, type LiveQ } from "@/components/ThermoSidePanels";
import { useAppLang } from "@/lib/i18n";

/**
 * Happy payday notice above the Quote of the Day.
 * Shows from the day before a dividend payment (about 24 hours ahead) through the payment day,
 * with the ticker and the estimated amount for Pierre and Flora. Estimates only, never guaranteed.
 * Everything is computed in this browser from the owned holdings.
 */
const SEEN_KEY = "papabinz_payday_seen_v1";

type Payday = {
  date: string; // YYYY-MM-DD
  est: boolean; // date projected from the last known payment
  ticker: string;
  amount: number;
  byOwner: Record<string, number>;
};

function addDaysYmd(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Dividend payments due today or tomorrow (Toronto time), from the owned holdings. */
export function usePaydaysDue() {
  const owned = useOwnedHoldings();
  const lang = useAppLang();
  const fr = lang === "fr";
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 10 * 60_000);
    return () => window.clearInterval(t);
  }, []);
  const today = torontoParts(now).ymd;
  const tomorrow = addDaysYmd(today, 1);

  const tickers = useMemo(() => Array.from(new Set(owned.map((it) => it.shortTicker || it.symbol))), [owned]);
  const quotes = useQueries({
    queries: tickers.map((t) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(t)}`],
      staleTime: 60_000,
      refetchInterval: 120_000,
      retry: 1,
    })),
  });
  const qMap = new Map<string, LiveQ>();
  tickers.forEach((t, i) => qMap.set(t, (quotes[i]?.data ?? {}) as LiveQ));

  const due: Payday[] = useMemo(() => {
    const map = new Map<string, Payday>();
    for (const it of owned) {
      const t = it.shortTicker || it.symbol;
      const q = qMap.get(t) ?? {};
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
      if (date !== today && date !== tomorrow) continue;
      const amount = (Number(it.amountCad || 0) / price) * per;
      const n = (it.note || "").toLowerCase();
      const owner = /\bpierre\b/.test(n) ? "Pierre" : /\bflora\b/.test(n) ? "Flora" : fr ? "Autre" : "Other";
      const key = `${date}|${t}`;
      const cur = map.get(key) ?? { date, est, ticker: t.replace(/\.TO$/i, ""), amount: 0, byOwner: {} };
      cur.amount += amount;
      cur.byOwner[owner] = (cur.byOwner[owner] ?? 0) + amount;
      cur.est = cur.est || est;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owned, quotes.map((q) => q.dataUpdatedAt).join(","), today, fr]);

  // "Got it" hides the notice for this payment and this phase (day before / payday), so payday still shows.
  return { due, today, fr };
}

export function PaydayBanner() {
  const { due, today, fr } = usePaydaysDue();
  const sig = due.map((d) => `${d.date}|${d.ticker}|${d.date === today ? "T" : "D"}`).join(",");
  const [seen, setSeen] = useState<string>(() => {
    try {
      return localStorage.getItem(SEEN_KEY) || "";
    } catch {
      return "";
    }
  });
  if (!due.length || seen === sig) return null;

  const money = (v: number) =>
    fr
      ? `${v.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`
      : v.toLocaleString("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dayLabel = (ymd: string) =>
    new Date(`${ymd}T12:00:00Z`).toLocaleDateString(fr ? "fr-CA" : "en-CA", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const total = due.reduce((s, d) => s + d.amount, 0);
  const isToday = due.every((d) => d.date === today);

  return (
    <div
      translate="no"
      className="notranslate w-full max-w-xl mx-auto mb-2 rounded-2xl border-2 border-amber-400/70 bg-gradient-to-r from-emerald-500/20 via-amber-400/20 to-emerald-500/20 px-3.5 py-2.5 shadow-md"
      role="status"
      data-testid="payday-banner"
    >
      <div className="flex items-start gap-3">
        <div className="shrink-0 w-10 h-10 rounded-full bg-amber-400 text-black flex items-center justify-center shadow">
          <HandCoins className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] sm:text-sm font-extrabold text-amber-300 leading-tight" data-testid="text-payday-title">
            {isToday
              ? fr ? "Jour de paie : vos dividendes arrivent aujourd'hui" : "Payday: your dividends arrive today"
              : fr ? "Bonne nouvelle : des dividendes arrivent demain" : "Good news: dividends are coming tomorrow"}
          </div>
          <div className="mt-1 space-y-0.5">
            {due.map((d) => (
              <div key={d.date + d.ticker} className="text-[12px] sm:text-[13px] text-foreground" data-testid={`payday-row-${d.ticker}`}>
                <span className="font-extrabold text-emerald-400">{d.ticker}</span>
                {" · "}
                <span className="font-extrabold num">{fr ? "environ " : "about "}{money(d.amount)}</span>
                {" · "}
                <span className="text-muted-foreground">{dayLabel(d.date)}</span>
                {Object.keys(d.byOwner).length > 1 && (
                  <span className="text-muted-foreground">
                    {" ("}
                    {Object.entries(d.byOwner).map(([o, v], i) => `${i ? ", " : ""}${o} ${money(v)}`)}
                    {")"}
                  </span>
                )}
                {d.est && <span className="text-muted-foreground">{fr ? " · date estimée" : " · estimated date"}</span>}
              </div>
            ))}
          </div>
          {due.length > 1 && (
            <div className="mt-0.5 text-[12px] font-extrabold text-amber-200 num">
              {fr ? "Total : environ " : "Total: about "}
              {money(total)}
            </div>
          )}
          <div className="mt-1 text-[10px] text-muted-foreground">
            {fr
              ? "Estimation selon le dernier dividende connu et vos montants. Non garanti, la date et le montant peuvent changer."
              : "Estimate based on the last known dividend and your amounts. Not guaranteed; date and amount can change."}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setSeen(sig);
            try { localStorage.setItem(SEEN_KEY, sig); } catch { /* private mode */ }
          }}
          className="shrink-0 h-7 px-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
          aria-label={fr ? "Compris, masquer" : "Got it, hide"}
          data-testid="btn-payday-dismiss"
        >
          <X className="w-3.5 h-3.5" />
          {fr ? "Compris" : "Got it"}
        </button>
      </div>
    </div>
  );
}
