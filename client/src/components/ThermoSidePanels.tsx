import { LIVE_PRICES_EVENT } from "@/lib/livePortfolio";
import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { DividendTelemetry } from "@/components/DividendTelemetry";
import { Activity, Clock, CalendarDays, Target, Pencil, Check, Wallet, ChevronRight } from "lucide-react";
import { useAppLang, getAppLang } from "@/lib/i18n";
import { loadPersonalPortfolio, type PersonalPortfolioItem } from "@/components/PersonalPortfolioPanel";

/* ------------------------------------------------------------------ */
/* TSX Open / Closed status                                            */
/* ------------------------------------------------------------------ */

// Official TSX calendar (tsx.com). Markets closed on these dates.
const TSX_HOLIDAYS: Record<string, string> = {
  "2026-01-01": "New Year's Day",
  "2026-02-16": "Family Day",
  "2026-04-03": "Good Friday",
  "2026-05-18": "Victoria Day",
  "2026-07-01": "Canada Day",
  "2026-08-03": "Civic Holiday",
  "2026-09-07": "Labour Day",
  "2026-10-12": "Thanksgiving Day",
  "2026-12-25": "Christmas Day",
  "2026-12-28": "Boxing Day (observed)",
  "2027-01-01": "New Year's Day",
  "2027-02-15": "Family Day",
  "2027-03-26": "Good Friday",
  "2027-05-24": "Victoria Day",
  "2027-07-01": "Canada Day",
  "2027-08-02": "Civic Holiday",
  "2027-09-06": "Labour Day",
  "2027-10-11": "Thanksgiving Day",
  "2027-12-27": "Christmas Day (observed)",
  "2027-12-28": "Boxing Day (observed)",
};
// Early close at 1:00 p.m. (Christmas Eve)
const TSX_EARLY_CLOSE = new Set(["2026-12-24", "2027-12-24"]);

const OPEN_MIN = 9 * 60 + 30;

/** Toronto wall-clock parts for a given instant. */
export function torontoParts(d: Date) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const hour = Number(get("hour")) % 24;
  return {
    ymd: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: hour * 60 + Number(get("minute")),
    weekday: get("weekday"),
  };
}

function addDaysYmd(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekdayOf(ymd: string): number {
  return new Date(`${ymd}T12:00:00Z`).getUTCDay(); // 0 = Sunday
}
function isTradingDay(ymd: string): boolean {
  const wd = weekdayOf(ymd);
  return wd !== 0 && wd !== 6 && !TSX_HOLIDAYS[ymd];
}
const closeMinFor = (ymd: string) => (TSX_EARLY_CLOSE.has(ymd) ? 13 * 60 : 16 * 60);

function fmtDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m.toString().padStart(2, "0")}m` : `${m} min`;
}

export function getTsxStatus(now = new Date()) {
  const { ymd, minutes } = torontoParts(now);
  const trading = isTradingDay(ymd);
  const closeMin = closeMinFor(ymd);
  if (trading && minutes >= OPEN_MIN && minutes < closeMin) {
    return {
      open: true,
      line: `Closes in ${fmtDuration(closeMin - minutes)}`,
      detail: TSX_EARLY_CLOSE.has(ymd) ? "Early close at 1:00 p.m. today" : "Regular hours 9:30 a.m. to 4:00 p.m. ET",
    };
  }
  // Find the next opening
  let next = ymd;
  if (!(trading && minutes < OPEN_MIN)) {
    next = addDaysYmd(ymd, 1);
    while (!isTradingDay(next)) next = addDaysYmd(next, 1);
  }
  let line: string;
  if (next === ymd) line = `Opens today 9:30 a.m. (in ${fmtDuration(OPEN_MIN - minutes)})`;
  else if (next === addDaysYmd(ymd, 1)) line = "Opens tomorrow 9:30 a.m.";
  else {
    const fr = getAppLang() === "fr";
    const day = new Date(`${next}T12:00:00Z`).toLocaleDateString(fr ? "fr-CA" : "en-CA", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
    line = fr ? `Ouverture ${day}, 9 h 30` : `Opens ${day}, 9:30 a.m.`;
  }
  const detail = TSX_HOLIDAYS[ymd]
    ? `Closed today: ${TSX_HOLIDAYS[ymd]}`
    : weekdayOf(ymd) === 0 || weekdayOf(ymd) === 6
      ? "Closed for the weekend"
      : "Regular hours 9:30 a.m. to 4:00 p.m. ET";
  return { open: false, line, detail };
}

export function TsxMarketStatus() {
  useAppLang(); // re-render when A / F changes
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const s = getTsxStatus(now);
  return (
    <div className="flex items-start gap-2" data-testid="tsx-market-status" data-open={s.open ? "yes" : "no"} title={s.detail}>
      <span className={`mt-1 inline-block w-2.5 h-2.5 rounded-full shrink-0 ${s.open ? "bg-emerald-500 animate-pulse" : "bg-slate-400"}`} />
      <div className="min-w-0 leading-tight">
        <div className={`text-xs font-extrabold ${s.open ? "text-emerald-500" : "text-slate-300"}`}>
          <Clock className="inline w-3 h-3 mr-1 -mt-0.5" />
          {s.open ? "TSX Open" : "TSX Closed"}
        </div>
        <div className="text-[11px] text-muted-foreground">{s.line}</div>
        <div className="text-[10px] text-muted-foreground/70">{s.detail}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Market Pulse: VIXC, CAD/USD, Canada 10Y                              */
/* ------------------------------------------------------------------ */

interface PulseData {
  vixc: { value: number; changePct: number | null; live: boolean; label: string } | null;
  fx: { cadusd: number; usdcad: number; changePct: number | null } | null;
  bond10y: { yield: number; change: number | null; date: string } | null;
}

function fearTag(v: number): { text: string; cls: string } {
  if (v < 15) return { text: "Calm", cls: "bg-emerald-600 text-white" };
  if (v < 20) return { text: "Normal", cls: "bg-lime-500 text-black" };
  if (v < 30) return { text: "Nervous", cls: "bg-orange-500 text-black" };
  return { text: "Fearful", cls: "bg-red-600 text-white" };
}

const signed = (v: number | null | undefined, d = 2, suffix = "%") =>
  v === null || v === undefined || !isFinite(v) ? "" : `${v >= 0 ? "+" : ""}${v.toFixed(d)}${suffix}`;
const tone = (v: number | null | undefined) =>
  v === null || v === undefined ? "text-muted-foreground" : v >= 0 ? "text-emerald-500" : "text-red-500";

export function MarketPulse() {
  const { data, isLoading } = useQuery<PulseData>({
    queryKey: ["/api/market-pulse"],
    refetchInterval: 60_000,
    staleTime: 55_000,
  });
  const row = "flex items-center justify-between gap-2 text-[11px] leading-tight";
  const vix = data?.vixc;
  const tag = vix ? fearTag(vix.value) : null;

  return (
    <div className="w-full rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2 space-y-1.5" data-testid="market-pulse">
      <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-sky-500">
        <Activity className="w-3.5 h-3.5" /> Market Pulse
      </div>
      {isLoading && <div className="text-[11px] text-muted-foreground">Loading…</div>}

      {vix && tag && (
        <div
          className={row}
          data-testid="pulse-vixc"
          title="Canadian fear index (S&P/TSX 60 VIX). Higher volatility means bigger option premiums for covered-call ETFs like HHIC, but also bigger price swings. Below 15 calm, 15-20 normal, 20-30 nervous, 30+ fearful."
        >
          <span className="text-muted-foreground">{vix.label === "VIXC" ? "Fear index (VIXC)" : "Fear index (US VIX)"}</span>
          <span className="flex items-center gap-1.5">
            <span className="font-bold num">{vix.value.toFixed(2)}</span>
            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${tag.cls}`}>{tag.text}</span>
          </span>
        </div>
      )}

      {data?.fx && (
        <div className={row} data-testid="pulse-fx" title={`1 CAD = ${data.fx.cadusd.toFixed(4)} USD · 1 USD = ${data.fx.usdcad.toFixed(4)} CAD`}>
          <span className="text-muted-foreground">CAD / USD</span>
          <span className="flex items-center gap-1.5">
            <span className="font-bold num">{data.fx.cadusd.toFixed(4)}</span>
            <span className={`num text-[10px] ${tone(data.fx.changePct)}`}>{signed(data.fx.changePct)}</span>
          </span>
        </div>
      )}

      {data?.bond10y && (
        <div
          className={row}
          data-testid="pulse-bond"
          title={`Government of Canada 10-year bond yield, Bank of Canada, ${data.bond10y.date}. When it rises, dividend stocks and utilities often feel pressure.`}
        >
          <span className="text-muted-foreground">Canada 10Y bond</span>
          <span className="flex items-center gap-1.5">
            <span className="font-bold num">{data.bond10y.yield.toFixed(2)}%</span>
            {/* Rising yields are usually a headwind for dividend stocks, so a rise is shown in orange */}
            <span className={`num text-[10px] ${data.bond10y.change === null ? "text-muted-foreground" : data.bond10y.change > 0 ? "text-orange-400" : "text-emerald-500"}`}>
              {signed(data.bond10y.change, 2, "")}
            </span>
          </span>
        </div>
      )}

      {!isLoading && !data?.vixc && !data?.fx && !data?.bond10y && (
        <div className="text-[11px] text-muted-foreground">Market data is not available right now.</div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Next dividend payday + monthly income goal (private, this browser)   */
/* ------------------------------------------------------------------ */

const GOAL_KEY = "papabinz_income_goal_v1";
const PORTFOLIO_CHANGE_EVENT = "papabinz-personal-portfolio-changed";

export interface LiveQ {
  price?: number | null;
  changesPercentage?: number | null;
  dividendYield?: number | null;
  dividendAmount?: number | null;
  dividendPayDate?: string | null;
  exDividendDate?: string | null;
}

export function useOwnedHoldings(): PersonalPortfolioItem[] {
  const [items, setItems] = useState<PersonalPortfolioItem[]>(() => loadPersonalPortfolio());
  useEffect(() => {
    const h = () => setItems(loadPersonalPortfolio());
    window.addEventListener(PORTFOLIO_CHANGE_EVENT, h);
    window.addEventListener("storage", h);
    window.addEventListener(LIVE_PRICES_EVENT, h);
    return () => {
      window.removeEventListener(LIVE_PRICES_EVENT, h);
      window.removeEventListener(PORTFOLIO_CHANGE_EVENT, h);
      window.removeEventListener("storage", h);
    };
  }, []);
  return items.filter((i) => i.status === "owned" && Number(i.amountCad) > 0);
}

export function addMonths(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

const fmtCad = (v: number, d = 0) =>
  v.toLocaleString("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: d, maximumFractionDigits: d });

export function IncomeSidePanel() {
  const owned = useOwnedHoldings();
  const quotes = useQueries({
    queries: owned.map((it) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(it.shortTicker || it.symbol)}`],
      staleTime: 60_000,
      refetchInterval: 120_000, // keeps Market Move Today fresh during the day
      retry: 1,
    })),
  });

  const [goal, setGoal] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem(GOAL_KEY));
      return v > 0 ? v : 2200;
    } catch {
      return 2200;
    }
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(goal));
  // Pick up a goal changed on the other phone (household sync)
  useEffect(() => {
    const h = () => {
      try {
        const v = Number(localStorage.getItem(GOAL_KEY));
        if (v > 0) setGoal(v);
      } catch { /* ignore */ }
    };
    window.addEventListener("papabinz-household-synced", h);
    return () => window.removeEventListener("papabinz-household-synced", h);
  }, []);
  const saveGoal = () => {
    const v = Math.round(Number(draft.replace(/[^0-9.]/g, "")));
    if (v > 0) {
      setGoal(v);
      try { localStorage.setItem(GOAL_KEY, String(v)); } catch { /* private mode */ }
    }
    setEditing(false);
  };

  const today = torontoParts(new Date()).ymd;
  const { monthly, next, total, groups, move, moveKnown } = useMemo(() => {
    let monthly = 0;
    let move = 0;
    let moveKnown = 0;
    let total = 0;
    // Split by the owner name written in each holding's note (same rule as the Personal Portfolio).
    const groups: Record<"pierre" | "flora" | "other", { value: number; monthly: number }> = {
      pierre: { value: 0, monthly: 0 },
      flora: { value: 0, monthly: 0 },
      other: { value: 0, monthly: 0 },
    };
    let next: { ticker: string; date: string; est: boolean; amount: number | null } | null = null;
    owned.forEach((it, i) => {
      const q = (quotes[i]?.data ?? {}) as LiveQ;
      const amt = Number(it.amountCad) || 0;
      const yld = (q.dividendYield ?? it.dividendYieldTTM ?? 0) as number;
      const m = yld > 0 ? (amt * yld) / 100 / 12 : 0;
      monthly += m;
      total += amt;
      // Paper gain or loss since yesterday's close, from the live daily % change.
      const chg = q.changesPercentage;
      if (typeof chg === "number" && Number.isFinite(chg)) {
        move += (amt * chg) / (100 + chg);
        moveKnown += amt;
      }
      const n = (it.note || "").toLowerCase();
      const g = /\bpierre\b/.test(n) ? "pierre" : /\bflora\b/.test(n) ? "flora" : "other";
      groups[g].value += amt;
      groups[g].monthly += m;

      const pay = q.dividendPayDate?.slice(0, 10);
      if (!pay) return;
      // Payment frequency from yield and dividend size: about 12 = monthly, 4 = quarterly.
      const price = q.price ?? it.lastPrice ?? null;
      let months = 3;
      if (price && yld > 0 && q.dividendAmount && q.dividendAmount > 0) {
        const perYear = (price * yld) / 100 / q.dividendAmount;
        months = perYear >= 9 ? 1 : perYear >= 3 ? 3 : perYear >= 1.6 ? 6 : 12;
      }
      let date = pay;
      let est = false;
      let guard = 0;
      while (date < today && guard++ < 40) {
        date = addMonths(date, months);
        est = true;
      }
      const amount = price && q.dividendAmount ? (amt / price) * q.dividendAmount : null;
      const ticker = it.shortTicker || it.symbol;
      if (!next || date < next.date) next = { ticker, date, est, amount };
      else if (next && date === next.date && amount) {
        next = { ...next, ticker: `${next.ticker} + ${ticker}`, amount: (next.amount ?? 0) + amount };
      }
    });
    return { monthly, next: next as typeof next, total, groups, move, moveKnown };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owned, quotes.map((q) => q.dataUpdatedAt).join(","), today]);

  const loading = quotes.some((q) => q.isLoading);
  const pct = goal > 0 ? Math.min(100, (monthly / goal) * 100) : 0;
  const nextLabel = next
    ? new Date(`${next.date}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
    : "";

  if (owned.length === 0) {
    return (
      <div className="w-full space-y-2">
        <DistributionWatchBox owned={owned} />
      <div className="w-full rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-muted-foreground" data-testid="income-side-empty">
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-500 mb-1">
            <CalendarDays className="w-3.5 h-3.5" /> My Dividend Income
          </div>
          Add holdings marked "Owned" in your Personal Portfolio to see your next payday and income goal here. Private to this browser.
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-2" data-testid="income-side-panel">
      <DistributionWatchBox owned={owned} />

      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2" data-testid="income-goal">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-500">
            <Target className="w-3.5 h-3.5" /> Monthly Income Goal
          </span>
          {!editing && (
            <button
              type="button"
              onClick={() => { setDraft(String(goal)); setEditing(true); }}
              className="w-6 h-6 rounded-full bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center justify-center"
              aria-label="Change monthly income goal"
              title="Change goal"
              data-testid="btn-edit-goal"
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}
        </div>
        {editing ? (
          <div className="mt-1.5 flex items-center gap-1.5">
            <span className="text-xs">$</span>
            <input
              autoFocus
              inputMode="numeric"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveGoal()}
              className="w-20 h-7 rounded-md border bg-background px-2 text-xs num"
              data-testid="input-goal"
            />
            <span className="text-[11px] text-muted-foreground">/mo</span>
            <button
              type="button"
              onClick={saveGoal}
              className="h-7 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
              data-testid="btn-save-goal"
            >
              <Check className="w-3 h-3" /> Save
            </button>
          </div>
        ) : (
          <>
            <div className="mt-1 text-sm font-extrabold num" data-testid="text-goal-progress">
              {fmtCad(monthly, 0)} <span className="text-muted-foreground font-semibold text-xs">/ {fmtCad(goal, 0)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-muted overflow-hidden">
              <div
                className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-gradient-to-r from-amber-500 to-emerald-500"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="mt-1 text-[10px] text-muted-foreground">
              {pct >= 100 ? "Goal reached" : `${pct.toFixed(0)}% of goal`} · estimated from owned holdings, before tax
            </div>
          </>
        )}
      </div>

      {/* Portfolio value behind the monthly income, split by owner when notes name Pierre or Flora */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Open my portfolio"
        onClick={() => window.dispatchEvent(new Event("papabinz-open-portfolio"))}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            window.dispatchEvent(new Event("papabinz-open-portfolio"));
          }
        }}
        className="cursor-pointer rounded-xl border border-violet-500/30 bg-violet-500/5 px-3 py-2 transition hover:border-violet-400 hover:bg-violet-500/10 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
        data-testid="portfolio-value-box"
      >
        <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-violet-400">
          <Wallet className="w-3.5 h-3.5" /> Portfolio Value
        </div>
        <div className="mt-1 text-sm font-extrabold num" data-testid="text-portfolio-total">
          {fmtCad(total, 0)}
          <span className="ml-1 text-muted-foreground font-semibold text-[11px]">→ {fmtCad(monthly, 0)}/mo</span>
        </div>
        {(groups.pierre.value > 0 || groups.flora.value > 0) && (
          <div className="mt-1 space-y-0.5 text-[11px]">
            {([
              ["pierre", "Pierre"],
              ["flora", "Flora"],
              ["other", "Other"],
            ] as const)
              .filter(([k]) => groups[k].value > 0)
              .map(([k, label]) => (
                <div key={k} className="flex items-center justify-between gap-2" data-testid={`row-value-${k}`}>
                  <span className="text-muted-foreground">{label}</span>
                  <span className="num font-bold">
                    {fmtCad(groups[k].value, 0)}
                    <span className="ml-1 font-semibold text-emerald-500">{fmtCad(groups[k].monthly, 0)}/mo</span>
                  </span>
                </div>
              ))}
          </div>
        )}
        {total > 0 && monthly > 0 && goal > 0 && (() => {
          const yieldPct = ((monthly * 12) / total) * 100;
          const needed = (goal * 12) / (yieldPct / 100);
          const diff = total - needed;
          return (
            <div className="mt-1.5 pt-1.5 border-t border-violet-500/20 text-[10px] text-muted-foreground leading-snug">
              Average yield <span className="num font-bold text-foreground">{yieldPct.toFixed(2)}%</span>. Value needed for{" "}
              {fmtCad(goal, 0)}/mo: <span className="num font-bold text-foreground">{fmtCad(needed, 0)}</span>
              <div className={`mt-0.5 font-bold ${diff >= 0 ? "text-emerald-500" : "text-amber-500"}`}>
                {diff >= 0 ? `Cushion: ${fmtCad(diff, 0)} above the goal` : `Gap: ${fmtCad(-diff, 0)} to reach the goal`}
              </div>
            </div>
          );
        })()}
        <div className="mt-1 text-[10px] text-muted-foreground">Holdings with a share count follow the market. Private to this browser.</div>
        <div className="mt-1.5 flex items-center justify-end gap-0.5 text-[11px] font-bold text-violet-400" data-testid="link-open-portfolio">
          Open my portfolio <ChevronRight className="w-3.5 h-3.5" />
        </div>
      </div>

      {monthly > 0 && <DividendTelemetry monthly={monthly} move={moveKnown > 0 ? move : null} movePct={moveKnown > 0 ? (move / (moveKnown - move)) * 100 : null} />}
    </div>
  );
}

/* ---------------- Monthly distribution watch (HHIC by default) ---------------- */

const WATCH_KEY = "papabinz_watch_distribution_v1";

function lastTradingDayOfMonth(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  let s = d.toISOString().slice(0, 10);
  let guard = 0;
  while (!isTradingDay(s) && guard++ < 10) {
    d.setUTCDate(d.getUTCDate() - 1);
    s = d.toISOString().slice(0, 10);
  }
  return s;
}
function addTradingDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  let left = n;
  let guard = 0;
  while (left > 0 && guard++ < 30) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isTradingDay(d.toISOString().slice(0, 10))) left--;
  }
  return d.toISOString().slice(0, 10);
}
const shortDate = (ymd: string, withDay = true) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-CA", {
    ...(withDay ? { weekday: "short" as const } : {}),
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const monthYear = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", year: "numeric", timeZone: "UTC" });

const BASELINE_KEY = "papabinz_hhic_baseline_v1";

/** Small HHIC box: monthly amount per unit, and a warning only when it changes. */
export function DistributionWatchBox(_props: { owned: PersonalPortfolioItem[] }) {
  const lang = useAppLang();
  const ticker = "HHIC";
  const hist = useQuery<{ history: { exDate: string; amount: number }[] }>({
    queryKey: [`/api/distribution-history/${ticker}`],
    staleTime: 30 * 60_000,
  });
  const quote = useQuery<LiveQ>({ queryKey: [`/api/canadian-quote/${ticker}`], staleTime: 60_000 });
  const history = hist.data?.history ?? [];
  const last = history[history.length - 1]?.amount ?? null;
  const prev = history[history.length - 2]?.amount ?? null;
  const announced = quote.data?.dividendAmount && quote.data.dividendAmount > 0 ? quote.data.dividendAmount : null;
  const current = announced ?? last;

  // The amount you last accepted, saved privately in this browser. First visit: today's amount.
  const [baseline, setBaseline] = useState<number | null>(() => {
    try {
      const v = Number(localStorage.getItem(BASELINE_KEY));
      return v > 0 ? v : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (baseline === null && current) {
      // Start from the amount before the latest change if that change just happened, so it is not missed.
      const start = prev !== null && last !== null && Math.abs(prev - last) > 0.00005 && !announced ? prev : current;
      setBaseline(start);
      try { localStorage.setItem(BASELINE_KEY, String(start)); } catch { /* private mode */ }
    }
  }, [baseline, current, prev, last, announced]);

  const changed = current !== null && baseline !== null && Math.abs(current - baseline) > 0.00005;
  const up = changed && current! > baseline!;
  const accept = () => {
    if (!current) return;
    setBaseline(current);
    try { localStorage.setItem(BASELINE_KEY, String(current)); } catch { /* private mode */ }
  };

  const tone = !changed
    ? "border-amber-500/30 bg-amber-500/5"
    : up
    ? "border-emerald-500/60 bg-emerald-500/10"
    : "border-red-500/70 bg-red-500/10";

  return (
    <div className={`rounded-xl border px-3 py-2 ${tone}`} data-testid="distribution-watch">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold tracking-wider text-amber-500" translate="no">
          HHIC <span className="text-muted-foreground font-bold">{lang === "fr" ? "/ mois" : "/ Month"}</span>
        </span>
        <span className="text-base font-extrabold num text-amber-400" data-testid="text-per-unit">
          {current ? `$${current.toFixed(2)}` : "…"}
        </span>
      </div>
      {current && !changed && (
        <div className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-emerald-500" data-testid="text-unchanged">
          <Check className="w-3.5 h-3.5" /> Unchanged
        </div>
      )}
      {changed && (
        <div className="mt-1" data-testid="text-changed">
          <div className={`text-[11px] font-extrabold ${up ? "text-emerald-500" : "text-red-500"}`}>
            {up ? "Raised" : "Warning: lowered"} from ${baseline!.toFixed(2)} to ${current!.toFixed(2)}
          </div>
          <button
            type="button"
            onClick={accept}
            className="mt-1 h-6 px-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold"
            data-testid="btn-accept-new-amount"
          >
            OK, got it
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Portfolio pie: by holding or by owner (computed on this device)     */
/* ------------------------------------------------------------------ */

const PIE_COLORS = ["#0ea5e9", "#f59e0b", "#10b981", "#8b5cf6", "#f43f5e", "#14b8a6", "#eab308", "#6366f1"];
const PIE_OTHER = "#64748b";
const OWNER_COLORS: Record<string, string> = { Pierre: "#0284c7", Flora: "#e11d48", Other: "#64748b" };

export function PortfolioPieBox() {
  const owned = useOwnedHoldings();
  const lang = useAppLang();
  const [mode, setMode] = useState<"holding" | "owner">("holding");

  const { slices, total } = useMemo(() => {
    const total = owned.reduce((s, it) => s + Number(it.amountCad || 0), 0);
    const map = new Map<string, number>();
    for (const it of owned) {
      let key: string;
      if (mode === "owner") {
        const n = (it.note || "").toLowerCase();
        key = /\bpierre\b/.test(n) ? "Pierre" : /\bflora\b/.test(n) ? "Flora" : "Other";
      } else key = (it.shortTicker || it.symbol).toUpperCase();
      map.set(key, (map.get(key) ?? 0) + Number(it.amountCad || 0));
    }
    let list = Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    if (mode === "holding" && list.length > 6) {
      const rest = list.slice(5).reduce((s, x) => s + x.value, 0);
      list = [...list.slice(0, 5), { label: "Others", value: rest }];
    }
    const slices = list.map((x, i) => ({
      ...x,
      pct: total > 0 ? (x.value / total) * 100 : 0,
      color:
        mode === "owner"
          ? OWNER_COLORS[x.label] ?? PIE_OTHER
          : x.label === "Others"
            ? PIE_OTHER
            : PIE_COLORS[i % PIE_COLORS.length],
    }));
    return { slices, total };
  }, [owned, mode]);

  if (!owned.length || total <= 0) return null;

  // Donut drawn with plain SVG arcs (light and crisp at this small size)
  const R = 54;
  const r = 34;
  const C = 64;
  let angle = -Math.PI / 2;
  const arcs = slices.map((s) => {
    const sweep = (s.pct / 100) * Math.PI * 2;
    const a0 = angle;
    const a1 = angle + Math.max(sweep - (slices.length > 1 ? 0.02 : 0), 0.001);
    angle += sweep;
    const big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad: number, a: number) => `${C + rad * Math.cos(a)} ${C + rad * Math.sin(a)}`;
    const d =
      slices.length === 1
        ? `M ${C} ${C - R} A ${R} ${R} 0 1 1 ${C - 0.01} ${C - R} L ${C - 0.01} ${C - r} A ${r} ${r} 0 1 0 ${C} ${C - r} Z`
        : `M ${p(R, a0)} A ${R} ${R} 0 ${big} 1 ${p(R, a1)} L ${p(r, a1)} A ${r} ${r} 0 ${big} 0 ${p(r, a0)} Z`;
    return { d, color: s.color, label: s.label };
  });
  const top = slices[0];

  return (
    <div
      className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2"
      data-testid="portfolio-pie-box"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400">My Portfolio Pie</div>
      </div>
      <div className="mt-1.5 grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={() => setMode("holding")}
          className={`h-7 rounded-md text-[11px] font-bold text-white transition ${mode === "holding" ? "bg-amber-600 ring-2 ring-amber-300" : "bg-amber-600/35 hover:bg-amber-600/60"}`}
          data-testid="btn-pie-by-holding"
        >
          By holding
        </button>
        <button
          type="button"
          onClick={() => setMode("owner")}
          className={`h-7 rounded-md text-[11px] font-bold text-white transition ${mode === "owner" ? "bg-violet-600 ring-2 ring-violet-300" : "bg-violet-600/35 hover:bg-violet-600/60"}`}
          data-testid="btn-pie-by-owner"
        >
          By owner
        </button>
      </div>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event("papabinz-open-portfolio"))}
        className="block mx-auto mt-2"
        aria-label="Open my portfolio"
      >
        <svg viewBox="0 0 128 128" width="140" height="140" data-testid="portfolio-pie-svg">
          {arcs.map((a) => (
            <path key={a.label} d={a.d} fill={a.color}>
              <title>{a.label}</title>
            </path>
          ))}
          <text x="64" y="60" textAnchor="middle" className="fill-current" style={{ fontSize: 13, fontWeight: 800 }}>
            {top ? `${top.pct.toFixed(0)}%` : ""}
          </text>
          <text x="64" y="76" textAnchor="middle" className="fill-current opacity-70" style={{ fontSize: 10, fontWeight: 700 }}>
            {top?.label}
          </text>
        </svg>
      </button>
      <div className="mt-1.5 space-y-0.5">
        {slices.map((s) => (
          <div key={s.label} className="flex items-center gap-1.5 text-[11px]" data-testid={`pie-row-${s.label}`}>
            <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: s.color }} />
            <span className="font-bold truncate flex-1">{s.label}</span>
            <span className="num text-muted-foreground">{fmtCad(s.value, 0)}</span>
            <span className="num font-bold w-10 text-right">{s.pct.toFixed(1)}%</span>
          </div>
        ))}
      </div>
      {mode === "holding" && top && top.pct >= 50 && top.label !== "Others" && (
        <div className="mt-1.5 text-[10px] font-semibold text-amber-500" data-testid="text-pie-concentration">
          {lang === "fr"
            ? `${top.label} représente ${top.pct.toFixed(0)} % du total. Une grosse position fait bouger tout le portefeuille.`
            : `${top.label} is ${top.pct.toFixed(0)}% of the total. A large single position moves the whole portfolio.`}
        </div>
      )}
      <div className="mt-1 text-[10px] text-muted-foreground">Holdings with a share count follow the market. Private to this browser.</div>
    </div>
  );
}
