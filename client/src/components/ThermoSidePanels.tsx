import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { DividendTelemetry } from "@/components/DividendTelemetry";
import { Activity, Clock, CalendarDays, Target, Pencil, Check, Wallet } from "lucide-react";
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
function torontoParts(d: Date) {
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
    const day = new Date(`${next}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
    line = `Opens ${day}, 9:30 a.m.`;
  }
  const detail = TSX_HOLIDAYS[ymd]
    ? `Closed today: ${TSX_HOLIDAYS[ymd]}`
    : weekdayOf(ymd) === 0 || weekdayOf(ymd) === 6
      ? "Closed for the weekend"
      : "Regular hours 9:30 a.m. to 4:00 p.m. ET";
  return { open: false, line, detail };
}

export function TsxMarketStatus() {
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
          TSX {s.open ? "Open" : "Closed"}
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

interface LiveQ {
  price?: number | null;
  changesPercentage?: number | null;
  dividendYield?: number | null;
  dividendAmount?: number | null;
  dividendPayDate?: string | null;
  exDividendDate?: string | null;
}

function useOwnedHoldings(): PersonalPortfolioItem[] {
  const [items, setItems] = useState<PersonalPortfolioItem[]>(() => loadPersonalPortfolio());
  useEffect(() => {
    const h = () => setItems(loadPersonalPortfolio());
    window.addEventListener(PORTFOLIO_CHANGE_EVENT, h);
    window.addEventListener("storage", h);
    return () => {
      window.removeEventListener(PORTFOLIO_CHANGE_EVENT, h);
      window.removeEventListener("storage", h);
    };
  }, []);
  return items.filter((i) => i.status === "owned" && Number(i.amountCad) > 0);
}

function addMonths(ymd: string, n: number): string {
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
      <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 px-3 py-2" data-testid="portfolio-value-box">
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
        <div className="mt-1 text-[10px] text-muted-foreground">Amounts you entered for owned holdings. Private to this browser.</div>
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

export function DistributionWatchBox({ owned }: { owned: PersonalPortfolioItem[] }) {
  const [ticker, setTicker] = useState<string>(() => {
    try {
      return localStorage.getItem(WATCH_KEY) || "HHIC";
    } catch {
      return "HHIC";
    }
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(ticker);
  const save = () => {
    const t = draft.trim().toUpperCase().replace(/\.TO$/, "").replace(/[^A-Z0-9.\-]/g, "");
    if (t) {
      setTicker(t);
      try { localStorage.setItem(WATCH_KEY, t); } catch { /* private mode */ }
    }
    setEditing(false);
  };

  const hist = useQuery<{ history: { exDate: string; amount: number }[] }>({
    queryKey: [`/api/distribution-history/${encodeURIComponent(ticker)}`],
    staleTime: 30 * 60_000,
  });
  const quote = useQuery<LiveQ & { name?: string }>({
    queryKey: [`/api/canadian-quote/${encodeURIComponent(ticker)}`],
    staleTime: 60_000,
  });

  const today = torontoParts(new Date()).ymd;
  const history = hist.data?.history ?? [];
  const q = quote.data;
  const last = history[history.length - 1];
  const perUnit = (q?.dividendAmount && q.dividendAmount > 0 ? q.dividendAmount : last?.amount) ?? null;

  // How long the amount has stayed the same, and the last change.
  let streak = 0;
  let since: string | null = null;
  let change: { from: number; to: number; on: string } | null = null;
  for (let i = history.length - 1; i >= 0; i--) {
    if (Math.abs(history[i].amount - (last?.amount ?? 0)) < 0.00005) {
      streak++;
      since = history[i].exDate;
    } else {
      change = { from: history[i].amount, to: last!.amount, on: history[i + 1].exDate };
      break;
    }
  }

  // Payment dates: confirmed when the pay date is still ahead, otherwise estimated from the usual pattern.
  const payDate = q?.dividendPayDate?.slice(0, 10) ?? null;
  const exDate = q?.exDividendDate?.slice(0, 10) ?? last?.exDate ?? null;
  let nextPay: string | null = null;
  let nextEx: string | null = null;
  let confirmed = false;
  if (payDate && payDate >= today) {
    nextPay = payDate;
    nextEx = exDate;
    confirmed = true;
  } else if (exDate) {
    let ex = lastTradingDayOfMonth(today);
    if (ex <= exDate) ex = lastTradingDayOfMonth(addMonths(`${today.slice(0, 7)}-15`, 1));
    nextEx = ex;
    nextPay = addTradingDays(ex, 4);
  }

  // The visitor's own units, estimated from the dollar amounts they entered (private, in this browser).
  const mine = owned.filter((it) => (it.shortTicker || it.symbol).toUpperCase().replace(/\.TO$/, "") === ticker);
  const price = q?.price ?? null;
  const unitsOf = (list: PersonalPortfolioItem[]) =>
    price && price > 0 ? list.reduce((s, it) => s + (Number(it.amountCad) || 0) / price, 0) : 0;
  const myUnits = unitsOf(mine);
  const pierreU = unitsOf(mine.filter((it) => /\bpierre\b/i.test(it.note || "")));
  const floraU = unitsOf(mine.filter((it) => /\bflora\b/i.test(it.note || "")));

  const bars = history.slice(-12);
  const maxBar = Math.max(...bars.map((b) => b.amount), 0.0001);
  const fundUrl =
    ticker === "HHIC" ? "https://harvestportfolios.com/high-income-shares/HHIC/" : `https://money.tmx.com/en/quote/${ticker}`;

  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2" data-testid="distribution-watch">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-500">
          <CalendarDays className="w-3.5 h-3.5 shrink-0" /> <span><span translate="no">{ticker}</span> Monthly Distribution</span>
        </span>
        {!editing && (
          <button
            type="button"
            onClick={() => { setDraft(ticker); setEditing(true); }}
            className="w-6 h-6 shrink-0 rounded-full bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center justify-center"
            aria-label="Change the fund to follow"
            title="Change fund"
            data-testid="btn-edit-watch-fund"
          >
            <Pencil className="w-3 h-3" />
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className="w-20 h-7 rounded-md border bg-background px-2 text-xs font-mono"
            placeholder="HHIC"
            data-testid="input-watch-fund"
          />
          <button
            type="button"
            onClick={save}
            className="h-7 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
          >
            <Check className="w-3 h-3" /> Save
          </button>
        </div>
      ) : hist.isLoading && !perUnit ? (
        <div className="text-[11px] text-muted-foreground mt-1">Loading…</div>
      ) : !perUnit ? (
        <div className="text-[11px] text-muted-foreground mt-1">No distribution found for this ticker.</div>
      ) : (
        <>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-extrabold num text-amber-400" data-testid="text-per-unit">
              ${perUnit.toFixed(4)}
            </span>
            <span className="text-[11px] text-muted-foreground font-semibold">per unit / month</span>
          </div>
          {since && streak > 1 && (
            <div className="text-[11px] font-semibold text-emerald-500 leading-tight" data-testid="text-streak">
              Unchanged for {streak} payments (since {monthYear(since)})
            </div>
          )}
          {change && (
            <div className="text-[10px] text-muted-foreground leading-tight">
              Last change: {change.to > change.from ? "raised" : "lowered"} from ${change.from.toFixed(2)} to $
              {change.to.toFixed(2)} ({monthYear(change.on)})
            </div>
          )}

          {bars.length > 1 && (
            <div className="mt-1.5 flex items-end gap-[3px] h-7" aria-label="Last 12 monthly distributions" title="Last 12 monthly distributions">
              {bars.map((b) => (
                <div
                  key={b.exDate}
                  className={`flex-1 rounded-sm ${Math.abs(b.amount - (last?.amount ?? 0)) < 0.00005 ? "bg-amber-500/80" : "bg-amber-500/35"}`}
                  style={{ height: `${Math.max(15, (b.amount / maxBar) * 100)}%` }}
                  title={`${monthYear(b.exDate)}: $${b.amount.toFixed(4)}`}
                />
              ))}
            </div>
          )}

          {nextPay && (
            <div className="mt-1.5 text-[11px] leading-tight">
              <span className="text-muted-foreground">{confirmed ? "Next payment:" : "Next payment (est.): around"}</span>{" "}
              <span className="font-bold">{shortDate(nextPay)}</span>
              {nextEx && (
                <div className="text-[10px] text-muted-foreground">
                  Own it before the ex-date {shortDate(nextEx, false)}
                  {confirmed ? "" : " (usual pattern, not yet announced)"}
                </div>
              )}
            </div>
          )}

          {myUnits > 0 && (
            <div className="mt-1.5 pt-1.5 border-t border-amber-500/20 text-[11px] leading-snug" data-testid="text-my-distribution">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Your ≈{Math.round(myUnits).toLocaleString("en-CA")} units</span>
                <span className="num font-extrabold text-emerald-500">≈ {fmtCad(myUnits * perUnit, 0)}/mo</span>
              </div>
              {pierreU > 0 && floraU > 0 && (
                <div className="text-[10px] text-muted-foreground">
                  Pierre ≈ {fmtCad(pierreU * perUnit, 0)} · Flora ≈ {fmtCad(floraU * perUnit, 0)}
                </div>
              )}
            </div>
          )}

          <div className="mt-1.5 text-[10px] leading-snug text-amber-600 dark:text-amber-300/90">
            Not guaranteed: the fund sets this amount each month and it can go up or down.{" "}
            <a href={fundUrl} target="_blank" rel="noreferrer" className="underline font-semibold">
              Official page
            </a>
          </div>
        </>
      )}
    </div>
  );
}
