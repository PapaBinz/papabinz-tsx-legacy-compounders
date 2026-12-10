import { useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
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
import { ShieldCheck, ChevronDown, ChevronUp, RotateCcw, ListPlus, Info } from "lucide-react";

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

const STORAGE_KEY = "papabinz_hhic_plan_v1";
const OPEN_KEY = "papabinz_hhic_plan_open_v1";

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
}

const DEFAULTS: PlanInputs = {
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
};

const CASES = [
  { label: "HHIC holds steady", decline: 0, color: "#22c55e" },
  { label: "HHIC loses 3% a year", decline: 3, color: "#eab308" },
  { label: "HHIC loses 6% a year", decline: 6, color: "#f97316" },
  { label: "HHIC loses 10% a year", decline: 10, color: "#ef4444" },
];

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
  const months = 240;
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
}

function loadInputs(): PlanInputs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULTS;
}

function NumField({
  id,
  label,
  value,
  onChange,
  step = 1,
  prefix,
  suffix,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  prefix?: string;
  suffix?: string;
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
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-8 text-sm num"
          data-testid={`input-${id}`}
        />
        {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}

export function HhicIncomePlanner({ onLoadStocks }: { onLoadStocks?: (symbols: string[]) => void }) {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [p, setP] = useState<PlanInputs>(loadInputs);
  const [caseIdx, setCaseIdx] = useState(2);
  const [useSwitch, setUseSwitch] = useState(true);
  const [showAllYears, setShowAllYears] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {}
  }, [p]);
  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {}
  }, [open]);

  const set = (k: keyof PlanInputs) => (v: number) => setP((prev) => ({ ...prev, [k]: v }));

  const tickers = [...PLAN_STOCKS.map((s) => s.ticker), "HHIC", "ZWB"];
  const quotes = useQueries({
    queries: tickers.map((t) => ({
      queryKey: [`/api/canadian-quote/${encodeURIComponent(t)}`],
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      enabled: open,
    })),
  });
  const q = (t: string) => quotes[tickers.indexOf(t)]?.data as LiveQuote | undefined;

  const stockRows = PLAN_STOCKS.map((s) => {
    const lq = q(s.ticker);
    const y = typeof lq?.dividendYield === "number" && lq.dividendYield > 0 ? lq.dividendYield : s.fallbackYield;
    return { ...s, price: lq?.price, yieldPct: y };
  });
  const avgYield = stockRows.reduce((a, r) => a + r.yieldPct, 0) / stockRows.length;
  const perStock = p.contrib / PLAN_STOCKS.length;
  const liveHhic = q("HHIC");
  const liveZwb = q("ZWB");

  const results = useMemo(
    () =>
      CASES.map((c) => ({
        ...c,
        sw: simulate(p, c.decline, avgYield, true),
        only: simulate(p, c.decline, avgYield, false),
      })),
    [p, avgYield]
  );
  const sel = results[caseIdx];
  const selRes = useSwitch ? sel.sw : sel.only;
  const rows = showAllYears ? selRes.years : selRes.years.filter((r, i) => i === 0 || (i + 1) % 5 === 0);
  const hhicIncomeNow = (p.hhicAmount / p.hhicPrice) * p.hhicDist;

  return (
    <Card className="border-emerald-500/40" data-testid="card-hhic-income-plan">
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            PapaBinZ 20-Year HHIC Income Plan
          </CardTitle>
          <CardDescription className="text-xs mt-1">
            HHIC pays your monthly need. New money builds a no-fee stock portfolio. If HHIC falls short, new money
            switches to ZWB to fill the gap. Saved privately in this browser.
          </CardDescription>
        </div>
        <Button
          size="sm"
          className="h-8 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white border-0"
          onClick={() => setOpen((o) => !o)}
          data-testid="button-toggle-hhic-plan"
        >
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          {open ? "Hide" : "Open Plan"}
        </Button>
      </CardHeader>

      {open && (
        <CardContent className="space-y-5">
          {/* Inputs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <NumField id="hhic-amount" label="HHIC in TFSA" value={p.hhicAmount} onChange={set("hhicAmount")} step={1000} prefix="$" />
            <NumField id="hhic-price" label="HHIC price" value={p.hhicPrice} onChange={set("hhicPrice")} step={0.01} prefix="$" />
            <NumField id="hhic-dist" label="HHIC payout / unit / month" value={p.hhicDist} onChange={set("hhicDist")} step={0.01} prefix="$" />
            <NumField id="need" label="Monthly need" value={p.need} onChange={set("need")} step={50} prefix="$" />
            <NumField id="contrib" label="New money / month" value={p.contrib} onChange={set("contrib")} step={10} prefix="$" />
            <NumField id="lump" label="Lump sum" value={p.lumpAmount} onChange={set("lumpAmount")} step={1000} prefix="$" />
            <NumField id="lump-year" label="Lump sum year" value={p.lumpYear} onChange={set("lumpYear")} />
            <NumField id="stock-growth" label="Stock price growth" value={p.stockGrowth} onChange={set("stockGrowth")} step={0.5} suffix="%/yr" />
            <NumField id="zwb-yield" label="ZWB yield" value={p.zwbYield} onChange={set("zwbYield")} step={0.1} suffix="%" />
            <NumField id="start-year" label="Start year" value={p.startYear} onChange={set("startYear")} />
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
                  zwbYield: liveZwb?.dividendYield ? Number(liveZwb.dividendYield.toFixed(2)) : prev.zwbYield,
                }))
              }
              data-testid="button-use-live-prices"
            >
              Use live HHIC price and ZWB yield
            </Button>
            <Button
              size="sm"
              className="h-8 bg-slate-600 hover:bg-slate-700 text-white border-0"
              onClick={() => setP(DEFAULTS)}
              data-testid="button-reset-hhic-plan"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset to my plan
            </Button>
            {onLoadStocks && (
              <Button
                size="sm"
                className="h-8 bg-violet-600 hover:bg-violet-700 text-white border-0"
                onClick={() => onLoadStocks(PLAN_STOCKS.map((s) => s.symbol))}
                data-testid="button-load-plan-stocks"
              >
                <ListPlus className="w-3.5 h-3.5" /> Load the 10 stocks into my Basket
              </Button>
            )}
            <span className="text-xs text-muted-foreground">
              HHIC pays today about <b className="text-foreground num">{formatCAD(hhicIncomeNow)}</b>/month on{" "}
              {Math.round(p.hhicAmount / p.hhicPrice).toLocaleString("en-CA")} units.
            </span>
          </div>

          {/* Stocks */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
              Phase 1 monthly buys: {formatCAD(perStock)} in each stock (average yield{" "}
              <span className="num">{avgYield.toFixed(2)}%</span>)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {stockRows.map((s) => (
                <div key={s.ticker} className="rounded-lg border bg-muted/30 px-2.5 py-2" data-testid={`plan-stock-${s.ticker}`}>
                  <div className="flex items-center justify-between gap-1">
                    <span className="num text-xs font-bold">{s.ticker}</span>
                    <span className="num text-[11px] text-emerald-600 dark:text-emerald-400">{s.yieldPct.toFixed(2)}%</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">{s.name}</div>
                  <div className="text-[11px] num">
                    {s.price ? `${formatCAD(s.price)} · ${(perStock / s.price).toFixed(2)} sh/mo` : "Loading..."}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Scenario table */}
          <div className="rounded-lg border overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground border-b">
                  <th className="px-3 py-2 text-left font-medium">If HHIC...</th>
                  <th className="px-3 py-2 text-right font-medium">Months missed</th>
                  <th className="px-3 py-2 text-right font-medium">Stocks + ZWB switch: sold</th>
                  <th className="px-3 py-2 text-right font-medium">Pot at year 20</th>
                  <th className="px-3 py-2 text-right font-medium">Stocks only: sold</th>
                  <th className="px-3 py-2 text-right font-medium">Pot at year 20</th>
                  <th className="px-3 py-2 text-right font-medium">Income yr 20 (switch)</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr
                    key={r.label}
                    className={`border-b last:border-0 cursor-pointer hover:bg-muted/30 ${i === caseIdx ? "bg-emerald-500/10" : ""}`}
                    onClick={() => setCaseIdx(i)}
                    data-testid={`row-hhic-case-${r.decline}`}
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
                key={c.label}
                type="button"
                onClick={() => setCaseIdx(i)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold text-white transition-transform hover:-translate-y-0.5 ${
                  i === caseIdx ? "ring-2 ring-offset-2 ring-offset-background ring-white/70" : "opacity-80"
                }`}
                style={{ background: c.color, color: i === 0 || i === 1 ? "#111" : "#fff" }}
                data-testid={`button-hhic-case-${c.decline}`}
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
              Stocks + ZWB switch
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
                ? `HHIC first pays less than ${formatCAD(p.need)} in ${selRes.switchYear}. ${
                    useSwitch ? "From then on, new money goes to ZWB." : "New money keeps going to the stocks."
                  }`
                : `HHIC keeps covering ${formatCAD(p.need)} for all 20 years, so all new money builds the stocks.`}{" "}
              {selRes.missedMonths === 0
                ? `The ${formatCAD(p.need)} is paid every month.`
                : `The ${formatCAD(p.need)} is missed in ${selRes.missedMonths} months.`}
            </span>
          </div>

          <p className="text-[11px] text-muted-foreground -mb-2">
            Yellow line = monthly dividends from HHIC, the stocks and ZWB. When it dips under the red Need line, the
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
                <Area yAxisId="v" type="monotone" dataKey="hhicValue" name="HHIC value" stackId="1" stroke="#f97316" fill="#f97316" fillOpacity={0.35} />
                <Area yAxisId="v" type="monotone" dataKey="stocksValue" name="10 stocks" stackId="1" stroke="#22c55e" fill="#22c55e" fillOpacity={0.4} />
                <Area yAxisId="v" type="monotone" dataKey="zwbValue" name="ZWB" stackId="1" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.4} />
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
                  <th className="px-3 py-2 text-right font-medium">HHIC value</th>
                  <th className="px-3 py-2 text-right font-medium">HHIC pays /mo</th>
                  <th className="px-3 py-2 text-right font-medium">10 stocks</th>
                  <th className="px-3 py-2 text-right font-medium">ZWB</th>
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
                    <td className="px-3 py-1.5 text-right text-xs">{r.newMoneyTo}</td>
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
            {showAllYears ? "Show every 5 years" : "Show all 20 years"}
          </Button>

          <p className="text-[11px] leading-relaxed text-muted-foreground border-t pt-3">
            For information only, not financial advice. Do your own research. This is a simple model: HHIC keeps
            the same payout rate on its value, the stocks pay the average yield shown and grow at the rate you enter,
            and ZWB pays its yield with no price growth. Real markets go up and down, payouts can be cut, and taxes,
            fees and TFSA contribution room are not modelled. Past results do not guarantee future returns.
          </p>
        </CardContent>
      )}
    </Card>
  );
}
