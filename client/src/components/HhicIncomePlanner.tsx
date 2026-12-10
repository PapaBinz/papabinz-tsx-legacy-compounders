import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { PortfolioMoodFace } from "@/components/MarketThermometer";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCAD } from "@/lib/compounding";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from "recharts";
import { ShieldCheck, RotateCcw, ListPlus, Info, X } from "lucide-react";

/* ------------------------------------------------------------------ */
/* PapaBinZ 20-Year HHIC Income Plan                                   */
/* Month-by-month model: HHIC pays the monthly need; new money builds  */
/* a stock pot; once HHIC falls short, new money switches to ZWB.      */
/* ------------------------------------------------------------------ */

export const PLAN_STOCKS = [
  { ticker: "DOL", symbol: "DOL.TO", name: "Dollarama", fallbackYield: 0.21 },
  { ticker: "IMO", symbol: "IMO.TO", name: "Imperial Oil", fallbackYield: 1.96 },
  { ticker: "NA", symbol: "NA.TO", name: "National Bank", fallbackYield: 2.75 },
  { ticker: "TIH", symbol: "TIH.TO", name: "Toromont", fallbackYield: 1.16 },
  { ticker: "CNQ", symbol: "CNQ.TO", name: "Canadian Natural", fallbackYield: 3.67 },
  { ticker: "TD", symbol: "TD.TO", name: "TD Bank", fallbackYield: 2.88 },
  { ticker: "CM", symbol: "CM.TO", name: "CIBC", fallbackYield: 3.29 },
  { ticker: "BN", symbol: "BN.TO", name: "Brookfield Corp", fallbackYield: 0.66 },
  { ticker: "L", symbol: "L.TO", name: "Loblaw", fallbackYield: 0.89 },
  { ticker: "RY", symbol: "RY.TO", name: "Royal Bank", fallbackYield: 2.82 },
];

const STORAGE_KEY = "papabinz_hhic_plan_v2"; // v2: every box starts empty

interface PlanInputs {
  hhicAmount: number;
  hhicPrice: number;
  hhicDist: number; // $ per unit per month
  need: number; // $ per month
  contrib: number; // $ per month
  lumpAmount: number;
  lumpYear: number;
  stockGrowth: number; // % per year price growth
  zwbYield: number; // % per year
  startYear: number;
  years: number;
  stockYieldOverride: number; // 0 = use live average
  histDecline: number; // main fund real yearly price change from history (+ = loss), user editable
  declines: number[]; // 4 HHIC decline cases, % per year
  tickers: string[]; // 10 plan stocks
}

/** What the user typed. null = empty box. */
type RawInputs = { mainSymbol: string; backupSymbol: string } & {
  [K in keyof PlanInputs]: PlanInputs[K] extends number ? number | null : K extends "declines" ? (number | null)[] : string[];
};

const EMPTY: RawInputs = {
  mainSymbol: "",
  backupSymbol: "",
  hhicAmount: null,
  hhicPrice: null,
  hhicDist: null,
  need: null,
  contrib: null,
  lumpAmount: null,
  lumpYear: null,
  stockGrowth: null,
  zwbYield: null,
  startYear: null,
  years: null,
  stockYieldOverride: null,
  histDecline: null,
  declines: [null, null, null, null],
  tickers: ["", "", "", "", "", "", "", "", "", ""],
};

/** Example values shown as faint hints inside empty boxes. */
const EXAMPLES: PlanInputs = {
  hhicAmount: 150000,
  hhicPrice: 12.56,
  hhicDist: 0.2,
  need: 2200,
  contrib: 990,
  lumpAmount: 50000,
  lumpYear: 2032,
  stockGrowth: 6,
  zwbYield: 7.16,
  startYear: 2027,
  years: 20,
  stockYieldOverride: 0,
  histDecline: 0,
  declines: [0, 3, 6, 10],
  tickers: ["DOL", "IMO", "NA", "TIH", "CNQ", "TD", "CM", "BN", "L", "RY"],
};

const CASE_COLORS = ["#22c55e", "#eab308", "#f97316", "#ef4444"];
const CASE_TEXT = ["#111", "#111", "#fff", "#fff"];

interface HistStats {
  symbol: string;
  firstDate: string;
  years: number | null;
  priceCagr: number | null;
  yearlyPriceLoss: number | null;
  totalReturnCagr: number | null;
  fullYears: number;
  downYears: number;
  avgLossInDownYears: number | null;
  worstYear: { year: number; pct: number } | null;
}
const caseLabel = (d: number, m: string) =>
  d === 0 ? `${m} holds steady` : d > 0 ? `${m} loses ${d}% a year` : `${m} gains ${Math.abs(d)}% a year`;

interface YearRow {
  year: number;
  hhicValue: number;
  hhicIncome: number; // monthly, end of year
  stocksValue: number;
  zwbValue: number;
  totalIncome: number; // monthly, end of year
  soldThisYear: number;
  newMoneyTo: "Stocks" | "ZWB" | "Mixed";
}

interface SimResult {
  missedMonths: number;
  totalSold: number;
  potEnd: number;
  hhicEnd: number;
  incomeEnd: number;
  switchYear: number | null;
  years: YearRow[];
}

function simulate(p: PlanInputs, declinePct: number, stockYieldPct: number, useSwitch: boolean): SimResult {
  const months = Math.max(12, Math.round(Math.min(40, Math.max(1, p.years || 20)) * 12));
  const units = p.hhicAmount / p.hhicPrice;
  const hhicYield = p.hhicPrice > 0 ? (p.hhicDist * 12) / p.hhicPrice : 0;
  let hv = units * p.hhicPrice;
  let G = 0; // stocks pot
  let C = 0; // ZWB pot
  let sold = 0;
  let missed = 0;
  let switchYear: number | null = null;
  const gh = Math.pow(1 - declinePct / 100, 1 / 12) - 1;
  const gm = Math.pow(1 + p.stockGrowth / 100, 1 / 12) - 1;
  const gy = stockYieldPct / 100;
  const cy = p.zwbYield / 100;
  const lumpMonth = Math.max(1, Math.min(months, (p.lumpYear - p.startYear) * 12 + 1));
  const years: YearRow[] = [];
  let soldYear = 0;
  let toStocks = 0;
  let toZwb = 0;

  for (let m = 1; m <= months; m++) {
    hv *= 1 + gh;
    const hinc = (hv * hhicYield) / 12;
    const ginc = (G * gy) / 12;
    const cinc = (C * cy) / 12;
    G *= 1 + gm;
    const newMoney = p.contrib + (m === lumpMonth && p.lumpAmount > 0 ? p.lumpAmount : 0);
    const gap = p.need - hinc;

    if (gap <= 0) {
      G += newMoney - gap + ginc;
      C += cinc;
      toStocks++;
    } else {
      if (switchYear === null) switchYear = p.startYear + Math.floor((m - 1) / 12);
      if (useSwitch) {
        C += newMoney;
        toZwb++;
      } else {
        G += newMoney;
        toStocks++;
      }
      const avail = ginc + cinc;
      if (avail >= gap) {
        if (useSwitch) C += avail - gap;
        else G += avail - gap;
      } else {
        const d = gap - avail;
        if (C >= d) C -= d;
        else {
          G -= d - C;
          C = 0;
        }
        if (G < 0) {
          missed++;
          sold += d + G; // only what existed
          soldYear += d + G;
          G = 0;
        } else {
          sold += d;
          soldYear += d;
        }
      }
    }

    if (m % 12 === 0) {
      years.push({
        year: p.startYear + m / 12 - 1,
        hhicValue: hv,
        hhicIncome: (hv * hhicYield) / 12,
        stocksValue: G,
        zwbValue: C,
        totalIncome: (hv * hhicYield) / 12 + (G * gy) / 12 + (C * cy) / 12,
        soldThisYear: soldYear,
        newMoneyTo: toZwb === 0 ? "Stocks" : toStocks === 0 ? "ZWB" : "Mixed",
      });
      soldYear = 0;
      toStocks = 0;
      toZwb = 0;
    }
  }
  return {
    missedMonths: missed,
    totalSold: sold,
    potEnd: G + C,
    hhicEnd: hv,
    incomeEnd: (hv * hhicYield) / 12 + (G * gy) / 12 + (C * cy) / 12,
    switchYear,
    years,
  };
}

interface LiveQuote {
  price?: number;
  dividendYield?: number;
  changesPercentage?: number | null;
}

function loadInputs(): RawInputs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const v = { ...EMPTY, ...JSON.parse(raw) };
      if (!Array.isArray(v.declines) || v.declines.length !== 4) v.declines = EMPTY.declines;
      if (!Array.isArray(v.tickers) || v.tickers.length !== 10) v.tickers = EMPTY.tickers;
      return v;
    }
  } catch {}
  return EMPTY;
}

/** Turn the typed boxes into numbers for the math. Empty boxes count as 0. */
function resolveInputs(r: RawInputs): PlanInputs {
  const n = (v: number | null) => (v != null && Number.isFinite(v) ? v : 0);
  const startYear = r.startYear && r.startYear > 1900 ? r.startYear : new Date().getFullYear() + 1;
  return {
    hhicAmount: n(r.hhicAmount),
    hhicPrice: n(r.hhicPrice),
    hhicDist: n(r.hhicDist),
    need: n(r.need),
    contrib: n(r.contrib),
    lumpAmount: n(r.lumpAmount),
    lumpYear: r.lumpYear && r.lumpYear > 1900 ? r.lumpYear : startYear,
    stockGrowth: n(r.stockGrowth),
    zwbYield: n(r.zwbYield),
    startYear,
    years: r.years && r.years > 0 ? r.years : 20,
    stockYieldOverride: n(r.stockYieldOverride),
    histDecline: n(r.histDecline),
    declines: r.declines.map(n),
    tickers: r.tickers,
  };
}

function NumField({
  id,
  label,
  value,
  onChange,
  step = 1,
  prefix,
  suffix,
  placeholder,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  step?: number;
  prefix?: string;
  suffix?: string;
  placeholder?: number | string;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[11px] text-muted-foreground">
        {label}
      </Label>
      <div className="flex items-center gap-1">
        {prefix && <span className="text-xs text-muted-foreground">{prefix}</span>}
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          value={value != null && Number.isFinite(value) ? value : ""}
          placeholder={placeholder != null ? `e.g. ${placeholder}` : ""}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
          className="h-8 text-sm num"
          data-testid={`input-${id}`}
        />
        {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}

export function HhicIncomePlanner({
  onLoadStocks,
  onClose,
}: {
  onLoadStocks?: (tickers: string[], monthly: number, years: number) => void;
  onClose?: () => void;
}) {
  const open = true;
  const [raw, setP] = useState<RawInputs>(loadInputs);
  const p = useMemo(() => resolveInputs(raw), [raw]);
  const [caseIdxRaw, setCaseIdx] = useState(0);
  const [useSwitch, setUseSwitch] = useState(true);
  const [showAllYears, setShowAllYears] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
    } catch {}
  }, [raw]);

  const set = (k: keyof PlanInputs) => (v: number | null) => setP((prev) => ({ ...prev, [k]: v }));

  const planTickers = p.tickers.map((t) => (t || "").trim().toUpperCase().replace(/\.TO$/, ""));
  const mainSym = (raw.mainSymbol || "").trim().toUpperCase().replace(/\.TO$/, "");
  const backupSym = (raw.backupSymbol || "").trim().toUpperCase().replace(/\.TO$/, "");
  const M = mainSym || "Main fund";
  const B = backupSym || "Backup fund";
  const tickers = [...planTickers, mainSym, backupSym];
  const quotes = useQueries({
    queries: tickers.map((t) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(t)}`],
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      enabled: open && !!t,
    })),
  });
  const q = (t: string) => quotes[tickers.indexOf(t)]?.data as LiveQuote | undefined;

  const stockRows = planTickers.map((t, i) => {
    const lq = q(t) as (LiveQuote & { name?: string }) | undefined;
    const known = PLAN_STOCKS.find((s) => s.ticker === t);
    const y =
      typeof lq?.dividendYield === "number" && lq.dividendYield >= 0 && lq.price
        ? lq.dividendYield
        : known?.fallbackYield ?? 0;
    return { idx: i, ticker: t, name: known?.name ?? lq?.name ?? "", price: lq?.price, yieldPct: y };
  });
  const activeRows = stockRows.filter((r) => r.ticker);
  const liveAvgYield = activeRows.length ? activeRows.reduce((a, r) => a + r.yieldPct, 0) / activeRows.length : 0;
  const avgYield = p.stockYieldOverride > 0 ? p.stockYieldOverride : liveAvgYield;
  const perStock = activeRows.length ? p.contrib / activeRows.length : 0;
  const setTicker = (i: number, v: string) =>
    setP((prev) => ({ ...prev, tickers: prev.tickers.map((t, j) => (j === i ? v.toUpperCase().slice(0, 12) : t)) }));
  const setDecline = (i: number, v: number | null) =>
    setP((prev) => ({ ...prev, declines: prev.declines.map((d, j) => (j === i ? v : d)) }));
  const CASES = [
    ...(raw.histDecline != null
      ? [{ label: `${M} your prediction (${caseLabel(p.histDecline, "").trim()})`, decline: p.histDecline, color: "#7c3aed", text: "#fff" }]
      : []),
    ...p.declines.map((d, i) => ({ label: caseLabel(d, M), decline: d, color: CASE_COLORS[i], text: CASE_TEXT[i] })),
  ];
  const liveHhic = quotes[10]?.data as LiveQuote | undefined;
  const liveZwb = quotes[11]?.data as LiveQuote | undefined;
  const mainMonthly = liveHhic?.price && liveHhic.dividendYield ? (liveHhic.price * liveHhic.dividendYield) / 100 / 12 : null;

  const histQ = useQuery<HistStats>({
    queryKey: [`/api/price-history-stats/${encodeURIComponent(mainSym)}`],
    enabled: !!mainSym,
    staleTime: 6 * 3600_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const hist = histQ.data && histQ.data.years != null ? histQ.data : undefined;
  const filledHist = useRef(mainSym);
  useEffect(() => {
    if (!mainSym || filledHist.current === mainSym || hist?.yearlyPriceLoss == null) return;
    filledHist.current = mainSym;
    setP((prev) => ({ ...prev, histDecline: Number(hist.yearlyPriceLoss!.toFixed(2)) }));
  }, [mainSym, hist?.yearlyPriceLoss]);

  // When the user types a new fund symbol, fill its live price, payout and yield once.
  const filledMain = useRef(mainSym);
  const filledBackup = useRef(backupSym);
  useEffect(() => {
    if (!mainSym || filledMain.current === mainSym || !liveHhic?.price) return;
    filledMain.current = mainSym;
    setP((prev) => ({
      ...prev,
      hhicPrice: Number(liveHhic.price!.toFixed(2)),
      hhicDist: mainMonthly != null ? Number(mainMonthly.toFixed(4)) : prev.hhicDist,
    }));
  }, [mainSym, liveHhic?.price, mainMonthly]);
  useEffect(() => {
    if (!backupSym || filledBackup.current === backupSym || liveZwb?.dividendYield == null) return;
    filledBackup.current = backupSym;
    setP((prev) => ({ ...prev, zwbYield: Number(liveZwb.dividendYield!.toFixed(2)) }));
  }, [backupSym, liveZwb?.dividendYield]);

  const results = useMemo(
    () =>
      CASES.map((c) => ({
        ...c,
        sw: simulate(p, c.decline, avgYield, true),
        only: simulate(p, c.decline, avgYield, false),
      })),
    [p, avgYield]
  );
  const Y = Math.round(Math.min(40, Math.max(1, p.years || 20)));
  const caseIdx = Math.min(caseIdxRaw, results.length - 1);
  const sel = results[caseIdx];
  const selRes = useSwitch ? sel.sw : sel.only;
  const rows = showAllYears ? selRes.years : selRes.years.filter((r, i) => i === 0 || (i + 1) % 5 === 0);
  const ready = p.hhicAmount > 0 && p.hhicPrice > 0 && p.need > 0;
  const hhicIncomeNow = (p.hhicAmount / p.hhicPrice) * p.hhicDist;
  const mainDayPct =
    mainSym && typeof liveHhic?.changesPercentage === "number" && Number.isFinite(liveHhic.changesPercentage)
      ? liveHhic.changesPercentage
      : null;
  const mainDayCad = mainDayPct !== null ? (p.hhicAmount * mainDayPct) / (100 + mainDayPct) : null;

  return (
    <Card className="border-emerald-500/40" data-testid="card-hhic-income-plan">
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            Dividend Revenue Calculator · PapaBinZ {Y}-Year {M} Income Plan
          </CardTitle>
          <CardDescription className="text-xs mt-1">
            Your main income fund pays your monthly need. New money builds a no-fee stock portfolio. If the main fund
            falls short, new money switches to your backup fund to fill the gap. Saved privately in this browser.
          </CardDescription>
        </div>
        {onClose && (
          <Button
            size="sm"
            className="h-8 shrink-0 bg-slate-600 hover:bg-slate-700 text-white border-0"
            onClick={onClose}
            data-testid="button-close-hhic-plan"
          >
            <X className="w-4 h-4" /> Close
          </Button>
        )}
      </CardHeader>

      {open && (
        <CardContent className="space-y-5">
          {/* Fund choice */}
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="hhic-fund-choice">
            {([
              ["mainSymbol", "Step 1 · Your main income fund or stock", "e.g. HHIC, ZWC, VDY, ENB", liveHhic, mainSym],
              ["backupSymbol", "Step 2 · Your backup fund if the main one falls short", "e.g. ZWB, XEI, ZDV", liveZwb, backupSym],
            ] as const).map(([k, label, ph, live, sym]) => (
              <div key={k} className="space-y-1">
                <Label htmlFor={`fund-${k}`} className="text-[11px] font-semibold text-foreground">{label}</Label>
                <Input
                  id={`fund-${k}`}
                  value={raw[k]}
                  placeholder={ph}
                  onChange={(e) => setP((prev) => ({ ...prev, [k]: e.target.value.toUpperCase().slice(0, 12) }))}
                  className="h-9 text-sm num uppercase"
                  data-testid={`input-fund-${k}`}
                />
                <div className="text-[11px] text-muted-foreground min-h-[16px]">
                  {!sym
                    ? "Type any TSX symbol. Its live price and payout fill in for you, and you can still change them."
                    : live?.price
                    ? `${(live as any).name ?? sym} · ${formatCAD(live.price)} · yield ${(live.dividendYield ?? 0).toFixed(2)}%`
                    : "Looking up..."}
                </div>
              </div>
            ))}
          </div>

          {/* Historical yearly loss */}
          <div className="rounded-lg border border-violet-500/40 bg-violet-500/5 p-3 grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-3 items-start" data-testid="hhic-history-box">
            <NumField
              id="hist-decline"
              label={`${M}: yearly loss (history or your prediction)`}
              value={raw.histDecline}
              placeholder="auto"
              onChange={set("histDecline")}
              step={0.1}
              suffix="%/yr"
            />
            <div className="text-[11px] leading-relaxed text-muted-foreground" data-testid="text-hhic-history">
              {!mainSym ? (
                "Type your main fund in Step 1. Its real average yearly price change since it started fills in here by itself. Or use the bar below to set your own prediction."
              ) : histQ.isLoading ? (
                "Reading the full price history..."
              ) : !hist ? (
                "No price history found for this symbol. Use the bar below or type your own number."
              ) : (
                <>
                  <b className="text-foreground">{hist.symbol.replace(/\.TO$/, "")}</b> since {hist.firstDate.slice(0, 7)} (
                  {hist.years?.toFixed(1)} years): unit price{" "}
                  <b className={(hist.priceCagr ?? 0) < 0 ? "text-red-500" : "text-emerald-500"}>
                    {(hist.priceCagr ?? 0) >= 0 ? "+" : ""}
                    {hist.priceCagr?.toFixed(2)}%
                  </b>{" "}
                  a year on average, without payouts
                  {hist.totalReturnCagr != null && <> ({hist.totalReturnCagr >= 0 ? "+" : ""}{hist.totalReturnCagr.toFixed(2)}% a year with payouts reinvested)</>}.
                  {" "}A positive loss number means the price shrinks; a negative one means it grew.
                  {hist.fullYears > 0 && (
                    <>
                      {" "}Losing years: {hist.downYears} of {hist.fullYears}
                      {hist.downYears > 0 && <>, averaging <b className="text-red-500">{hist.avgLossInDownYears?.toFixed(1)}%</b></>}
                      {hist.worstYear && <>; worst {hist.worstYear.year} ({hist.worstYear.pct.toFixed(1)}%)</>}.
                    </>
                  )}
                  {(hist.years ?? 0) < 3 && <span className="text-amber-500"> Short history, use with care.</span>}
                  <span className="flex flex-wrap gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() => setP((prev) => ({ ...prev, histDecline: Number((hist.yearlyPriceLoss ?? 0).toFixed(2)) }))}
                      className="h-6 px-2 rounded bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-semibold"
                      data-testid="button-hist-average"
                    >
                      Use real yearly average
                    </button>
                    {hist.downYears > 0 && (
                      <button
                        type="button"
                        onClick={() => setP((prev) => ({ ...prev, histDecline: Number(Math.abs(hist.avgLossInDownYears ?? 0).toFixed(2)) }))}
                        className="h-6 px-2 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold"
                        data-testid="button-hist-losing-years"
                      >
                        Use losing-year average every year (worst case)
                      </button>
                    )}
                  </span>
                </>
              )}
              {(() => {
                const real = hist?.yearlyPriceLoss != null ? Number(hist.yearlyPriceLoss.toFixed(2)) : null;
                const worst = hist && hist.downYears > 0 ? Number(Math.abs(hist.avgLossInDownYears ?? 0).toFixed(2)) : null;
                const cur = p.histDecline;
                const min = Math.floor(Math.min(-5, real ?? 0, cur));
                const max = Math.ceil(Math.max(15, worst ?? 0, cur));
                const at = (v: number) => Math.min(92, Math.max(8, ((v - min) / (max - min)) * 100));
                const level =
                  cur < 0 ? "Price grows" : cur === 0 ? "Holds steady" : cur < 3 ? "Mild loss" : cur < 7 ? "Bad market" : "Severe loss";
                return (
                  <span className="block mt-3" data-testid="hhic-severity-bar">
                    <span className="flex justify-between text-[10px] font-semibold mb-1 gap-2">
                      <span className="text-emerald-500">Gains {Math.abs(min)}%/yr</span>
                      <span className="text-foreground text-center" data-testid="text-hhic-severity-level">
                        Your prediction · {level}: {cur > 0 ? "loses" : cur < 0 ? "gains" : ""} {Math.abs(cur).toFixed(2)}%/yr
                      </span>
                      <span className="text-red-500">Loses {max}%/yr</span>
                    </span>
                    <span className="relative block">
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={0.05}
                        value={cur}
                        onChange={(e) => setP((prev) => ({ ...prev, histDecline: Number(Number(e.target.value).toFixed(2)) }))}
                        className="papabinz-severity w-full"
                        aria-label="Slide to set your own yearly loss prediction"
                        data-testid="slider-hhic-severity"
                      />
                    </span>
                    <span className="relative block h-4 text-[9px] font-semibold">
                      {real != null && (
                        <span className="absolute -translate-x-1/2 text-emerald-400 whitespace-nowrap" style={{ left: `${at(real)}%` }}>
                          ▲ History
                        </span>
                      )}
                      {worst != null && (
                        <span className="absolute -translate-x-1/2 text-red-400 whitespace-nowrap" style={{ left: `${at(worst)}%` }}>
                          ▲ Worst case
                        </span>
                      )}
                    </span>
                    <span className="block text-[10px]">
                      Slide right for a harder test, left if you expect the price to grow. The box and the purple scenario follow the bar.
                    </span>
                  </span>
                );
              })()}
            </div>
          </div>

          {/* Inputs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <NumField id="hhic-amount" label={`${M}: amount invested`} value={raw.hhicAmount} placeholder={EXAMPLES.hhicAmount} onChange={set("hhicAmount")} step={1000} prefix="$" />
            <NumField id="hhic-price" label={`${M}: price per unit`} value={raw.hhicPrice} placeholder={EXAMPLES.hhicPrice} onChange={set("hhicPrice")} step={0.01} prefix="$" />
            <NumField id="hhic-dist" label={`${M}: payout / unit / month`} value={raw.hhicDist} placeholder={EXAMPLES.hhicDist} onChange={set("hhicDist")} step={0.01} prefix="$" />
            <NumField id="need" label="Monthly need" value={raw.need} placeholder={EXAMPLES.need} onChange={set("need")} step={50} prefix="$" />
            <NumField id="contrib" label="New money / month" value={raw.contrib} placeholder={EXAMPLES.contrib} onChange={set("contrib")} step={10} prefix="$" />
            <NumField id="lump" label="Lump sum" value={raw.lumpAmount} placeholder={EXAMPLES.lumpAmount} onChange={set("lumpAmount")} step={1000} prefix="$" />
            <NumField id="lump-year" label="Lump sum year" value={raw.lumpYear} placeholder={EXAMPLES.lumpYear} onChange={set("lumpYear")} />
            <NumField id="stock-growth" label="Stock price growth" value={raw.stockGrowth} placeholder={EXAMPLES.stockGrowth} onChange={set("stockGrowth")} step={0.5} suffix="%/yr" />
            <NumField id="zwb-yield" label={`${B}: yield`} value={raw.zwbYield} placeholder={EXAMPLES.zwbYield} onChange={set("zwbYield")} step={0.1} suffix="%" />
            <NumField id="start-year" label="Start year" value={raw.startYear} placeholder={EXAMPLES.startYear} onChange={set("startYear")} />
            <NumField id="years" label="Number of years" value={raw.years} placeholder={EXAMPLES.years} onChange={set("years")} />
            <NumField
              id="stock-yield"
              label="Stock yield (0 = live average)"
              value={raw.stockYieldOverride}
              placeholder={0}
              onChange={set("stockYieldOverride")}
              step={0.1}
              suffix="%"
            />
            {raw.declines.map((d, i) => (
              <NumField
                placeholder={EXAMPLES.declines[i]}
                key={i}
                id={`decline-${i}`}
                label={`Case ${i + 1}: ${M} drop per year`}
                value={d}
                onChange={(v) => setDecline(i, v)}
                step={0.5}
                suffix="%"
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              className="h-8 bg-sky-600 hover:bg-sky-700 text-white border-0"
              disabled={!liveHhic?.price && !liveZwb?.dividendYield}
              onClick={() =>
                setP((prev) => ({
                  ...prev,
                  hhicPrice: liveHhic?.price ? Number(liveHhic.price.toFixed(2)) : prev.hhicPrice,
                  hhicDist: mainMonthly != null ? Number(mainMonthly.toFixed(4)) : prev.hhicDist,
                  zwbYield: liveZwb?.dividendYield ? Number(liveZwb.dividendYield.toFixed(2)) : prev.zwbYield,
                }))
              }
              data-testid="button-use-live-prices"
            >
              Refresh live price and yield
            </Button>
            <Button
              size="sm"
              className="h-8 bg-slate-600 hover:bg-slate-700 text-white border-0"
              onClick={() => setP(EMPTY)}
              data-testid="button-reset-hhic-plan"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Clear all boxes
            </Button>
            {onLoadStocks && (
              <Button
                size="sm"
                className="h-8 bg-violet-600 hover:bg-violet-700 text-white border-0"
                disabled={activeRows.length === 0}
                onClick={() => onLoadStocks(activeRows.map((r) => r.ticker), p.contrib, Y)}
                data-testid="button-load-plan-stocks"
              >
                <ListPlus className="w-3.5 h-3.5" /> Load these stocks into my Basket
              </Button>
            )}
            {ready && <span className="text-xs text-muted-foreground">
              {M} pays today about <b className="text-foreground num">{formatCAD(hhicIncomeNow)}</b>/month on{" "}
              {Math.round(p.hhicAmount / p.hhicPrice).toLocaleString("en-CA")} units.
            </span>}
          </div>

          {/* Stocks */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
              Phase 1 monthly buys: {formatCAD(perStock)} in each stock (average yield{" "}
              <span className="num">{avgYield.toFixed(2)}%</span>
              {p.stockYieldOverride > 0 ? " · your number" : " · live"}). Type any TSX ticker to change a stock.
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {stockRows.map((s) => (
                <div key={s.idx} className="rounded-lg border bg-muted/30 px-2.5 py-2" data-testid={`plan-stock-${s.idx}`}>
                  <div className="flex items-center justify-between gap-1">
                    <input
                      value={p.tickers[s.idx]}
                      onChange={(e) => setTicker(s.idx, e.target.value)}
                      placeholder="Ticker"
                      aria-label={`Stock ${s.idx + 1} ticker`}
                      className="num text-xs font-bold bg-background/60 border rounded px-1.5 py-0.5 w-[72px] uppercase"
                      data-testid={`input-plan-ticker-${s.idx}`}
                    />
                    <span className="num text-[11px] text-emerald-600 dark:text-emerald-400">{s.yieldPct.toFixed(2)}%</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">{s.name}</div>
                  <div className="text-[11px] num">
                    {!s.ticker ? "Empty" : s.price ? `${formatCAD(s.price)} · ${(perStock / s.price).toFixed(2)} sh/mo` : "Loading..."}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {!ready && (
            <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground text-center" data-testid="text-hhic-plan-empty">
              Enter your own numbers above. The results, chart and year table appear once you fill in at least
              the amount invested, the price per unit and Monthly need. Faint grey numbers in the boxes are examples only.
            </div>
          )}
          {ready && (<>
          {/* PapaBinZ face: your main fund holding today (not the stock market) */}
          <div className="rounded-lg border bg-muted/20 p-3 flex items-center gap-3" data-testid="calc-mood-row">
            <PortfolioMoodFace pct={mainDayPct} size="md" testId="portfolio-mood-calculator" />
            <div className="min-w-0 text-sm">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Your {M} holding today
              </div>
              {mainDayPct !== null && mainDayCad !== null ? (
                <div className={`num font-bold ${mainDayPct >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                  {mainDayCad >= 0 ? "+" : "-"}{formatCAD(Math.abs(mainDayCad))} ({mainDayPct >= 0 ? "+" : ""}{mainDayPct.toFixed(2)}%)
                </div>
              ) : (
                <div className="text-muted-foreground">{mainSym ? "Waiting for today's price..." : "Type your main fund symbol in Step 1 to see today's move."}</div>
              )}
              <div className="text-[11px] text-muted-foreground">
                The face follows only this fund's move today on your amount invested, not the whole stock market.
              </div>
            </div>
          </div>
          {/* Scenario table */}
          <div className="rounded-lg border overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground border-b">
                  <th className="px-3 py-2 text-left font-medium">If {M}...</th>
                  <th className="px-3 py-2 text-right font-medium">Months missed</th>
                  <th className="px-3 py-2 text-right font-medium">Stocks + {B} switch: sold</th>
                  <th className="px-3 py-2 text-right font-medium">Pot at year {Y}</th>
                  <th className="px-3 py-2 text-right font-medium">Stocks only: sold</th>
                  <th className="px-3 py-2 text-right font-medium">Pot at year {Y}</th>
                  <th className="px-3 py-2 text-right font-medium">Income yr {Y} (switch)</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr
                    key={i}
                    className={`border-b last:border-0 cursor-pointer hover:bg-muted/30 ${i === caseIdx ? "bg-emerald-500/10" : ""}`}
                    onClick={() => setCaseIdx(i)}
                    data-testid={`row-hhic-case-${i}`}
                  >
                    <td className="px-3 py-2 font-medium whitespace-nowrap">
                      <span className="inline-block w-2.5 h-2.5 rounded-full mr-2" style={{ background: r.color }} />
                      {r.label}
                    </td>
                    <td className={`px-3 py-2 text-right num ${r.sw.missedMonths ? "text-red-500 font-bold" : "text-emerald-600 dark:text-emerald-400"}`}>
                      {r.sw.missedMonths ? r.sw.missedMonths : "None"}
                    </td>
                    <td className="px-3 py-2 text-right num">{formatCAD(r.sw.totalSold)}</td>
                    <td className="px-3 py-2 text-right num font-semibold">{formatCAD(r.sw.potEnd)}</td>
                    <td className="px-3 py-2 text-right num">{formatCAD(r.only.totalSold)}</td>
                    <td className="px-3 py-2 text-right num">{formatCAD(r.only.potEnd)}</td>
                    <td className="px-3 py-2 text-right num">{formatCAD(r.sw.incomeEnd)}/mo</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Case + strategy picker */}
          <div className="flex flex-wrap items-center gap-2">
            {CASES.map((c, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setCaseIdx(i)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold text-white transition-transform hover:-translate-y-0.5 ${
                  i === caseIdx ? "ring-2 ring-offset-2 ring-offset-background ring-white/70" : "opacity-80"
                }`}
                style={{ background: c.color, color: c.text }}
                data-testid={`button-hhic-case-${i}`}
              >
                {c.label}
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-border" />
            <button
              type="button"
              onClick={() => setUseSwitch(true)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold text-white bg-emerald-600 ${useSwitch ? "ring-2 ring-offset-2 ring-offset-background ring-emerald-400" : "opacity-70"}`}
              data-testid="button-strategy-switch"
            >
              Stocks + {B} switch
            </button>
            <button
              type="button"
              onClick={() => setUseSwitch(false)}
              className={`h-8 px-3 rounded-lg text-xs font-semibold text-white bg-indigo-600 ${!useSwitch ? "ring-2 ring-offset-2 ring-offset-background ring-indigo-400" : "opacity-70"}`}
              data-testid="button-strategy-stocks-only"
            >
              Stocks only
            </button>
          </div>

          <div className="text-xs text-muted-foreground flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              {sel.label}:{" "}
              {selRes.switchYear
                ? `${M} first pays less than ${formatCAD(p.need)} in ${selRes.switchYear}. ${
                    useSwitch ? `From then on, new money goes to ${B}.` : "New money keeps going to the stocks."
                  }`
                : `${M} keeps covering ${formatCAD(p.need)} for all ${Y} years, so all new money builds the stocks.`}{" "}
              {selRes.missedMonths === 0
                ? `The ${formatCAD(p.need)} is paid every month.`
                : `The ${formatCAD(p.need)} is missed in ${selRes.missedMonths} months.`}
            </span>
          </div>

          <p className="text-[11px] text-muted-foreground -mb-2">
            Yellow line = monthly dividends from {M}, the stocks and {B}. When it dips under the red Need line, the
            difference is covered by selling a few units (see "Sold that year").
          </p>
          {/* Chart */}
          <div className="h-72 w-full" data-testid="chart-hhic-plan">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={selRes.years} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                <YAxis
                  yAxisId="v"
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  tickFormatter={(v) => formatCAD(v, true)}
                  width={56}
                />
                <YAxis
                  yAxisId="i"
                  orientation="right"
                  tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                  tickFormatter={(v) => `$${Math.round(v)}`}
                  width={48}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "hsl(var(--popover))",
                    borderColor: "hsl(var(--border))",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                  formatter={(val: any, name: string) => [formatCAD(Number(val)), name]}
                  labelFormatter={(l) => `Year ${l}`}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Area yAxisId="v" type="monotone" dataKey="hhicValue" name={`${M} value`} stackId="1" stroke="#f97316" fill="#f97316" fillOpacity={0.35} />
                <Area yAxisId="v" type="monotone" dataKey="stocksValue" name="10 stocks" stackId="1" stroke="#22c55e" fill="#22c55e" fillOpacity={0.4} />
                <Area yAxisId="v" type="monotone" dataKey="zwbValue" name={B} stackId="1" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.4} />
                <Line yAxisId="i" type="monotone" dataKey="totalIncome" name="Monthly income" stroke="#facc15" strokeWidth={2.5} dot={false} />
                <ReferenceLine yAxisId="i" y={p.need} stroke="#ef4444" strokeDasharray="5 4" label={{ value: "Need", fill: "#ef4444", fontSize: 11, position: "insideTopRight" }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Year table */}
          <div className="rounded-lg border overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground border-b">
                  <th className="px-3 py-2 text-left font-medium">Year</th>
                  <th className="px-3 py-2 text-right font-medium">{M} value</th>
                  <th className="px-3 py-2 text-right font-medium">{M} pays /mo</th>
                  <th className="px-3 py-2 text-right font-medium">10 stocks</th>
                  <th className="px-3 py-2 text-right font-medium">{B}</th>
                  <th className="px-3 py-2 text-right font-medium">Total income /mo</th>
                  <th className="px-3 py-2 text-right font-medium">Sold that year</th>
                  <th className="px-3 py-2 text-right font-medium">New money to</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.year} className="border-b last:border-0">
                    <td className="px-3 py-1.5 num">{r.year}</td>
                    <td className="px-3 py-1.5 text-right num">{formatCAD(r.hhicValue)}</td>
                    <td className={`px-3 py-1.5 text-right num ${r.hhicIncome < p.need ? "text-orange-500" : ""}`}>{formatCAD(r.hhicIncome)}</td>
                    <td className="px-3 py-1.5 text-right num">{formatCAD(r.stocksValue)}</td>
                    <td className="px-3 py-1.5 text-right num">{formatCAD(r.zwbValue)}</td>
                    <td className="px-3 py-1.5 text-right num font-semibold">{formatCAD(r.totalIncome)}</td>
                    <td className="px-3 py-1.5 text-right num">{r.soldThisYear > 0 ? formatCAD(r.soldThisYear) : "-"}</td>
                    <td className="px-3 py-1.5 text-right text-xs">{r.newMoneyTo === "ZWB" ? B : r.newMoneyTo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            size="sm"
            className="h-8 bg-amber-600 hover:bg-amber-700 text-white border-0"
            onClick={() => setShowAllYears((s) => !s)}
            data-testid="button-hhic-all-years"
          >
            {showAllYears ? "Show every 5 years" : `Show all ${Y} years`}
          </Button>
          </>)}

          <p className="text-[11px] leading-relaxed text-muted-foreground border-t pt-3">
            For information only, not financial advice. Do your own research. This is a simple model: the main fund keeps
            the same payout rate on its value, the stocks pay the average yield shown and grow at the rate you enter,
            and the backup fund pays its yield with no price growth. Real markets go up and down, payouts can be cut, and taxes,
            fees and TFSA contribution room are not modelled. Past results do not guarantee future returns.
          </p>
        </CardContent>
      )}
    </Card>
  );
}
