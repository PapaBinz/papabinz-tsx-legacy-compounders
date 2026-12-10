import { useEffect, useMemo, useRef, useState } from "react";
import type { StockScreenerRow } from "@shared/schema";
import { API_BASE } from "@/lib/presence";
import { fetchCustomCanadianStock } from "@/lib/customTicker";
import { RiskBadge, computeStockRisk } from "@/components/RiskBadge";
import { formatCAD } from "@/lib/compounding";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Search, Loader2, X, Plus, Trash2, TrendingUp } from "lucide-react";

const STORAGE_KEY = "papabinz_quick_projection_v1";

interface RowState {
  id: string;
  query: string;
  stock: StockScreenerRow | null;
  shares: number;
  years: number;
  lossPct: number;
  growthPct: number; // yearly total return assumption (price + reinvested dividends)
  divPerShare: number | null; // dividend per share per payment (user editable)
  freq: Freq;
}

type Freq = "Monthly" | "Quarterly" | "Semi-Annual" | "Annual";
const FREQ_PER_YEAR: Record<Freq, number> = { Monthly: 12, Quarterly: 4, "Semi-Annual": 2, Annual: 1 };
const FREQ_LABEL: Record<Freq, string> = { Monthly: "month", Quarterly: "quarter", "Semi-Annual": "half-year", Annual: "year" };

/** Best guess of dividend per payment and payment frequency for a stock. */
function defaultDividend(stock: StockScreenerRow): { divPerShare: number; freq: Freq } {
  const annual =
    stock.estAnnualDividend ??
    (stock.price != null && stock.dividendYieldTTM != null ? (stock.price * stock.dividendYieldTTM) / 100 : 0);
  const per = stock.declaredDividendAmount ?? stock.estDividendPerPayout ?? 0;
  let freq: Freq = (stock.dividendFrequency as Freq) || "Quarterly";
  if (stock.dividendPayMonths === "Variable" && per > 0 && annual > 0) {
    const n = annual / per;
    freq = n >= 8 ? "Monthly" : n >= 3 ? "Quarterly" : n >= 1.5 ? "Semi-Annual" : "Annual";
  }
  const divPerShare = per > 0 ? per : annual > 0 ? annual / FREQ_PER_YEAR[freq] : 0;
  return { divPerShare: Number(divPerShare.toFixed(4)), freq };
}

interface Suggestion {
  shortTicker: string;
  name: string;
  exchange: string;
}

const newRow = (): RowState => ({
  id: Math.random().toString(36).slice(2, 9),
  query: "",
  stock: null,
  shares: 0,
  years: 20,
  lossPct: 0,
  growthPct: 7,
  divPerShare: null,
  freq: "Quarterly",
});

function defaultGrowth(stock: StockScreenerRow): number {
  const hist =
    stock.estTotalReturn20Y ??
    (stock.priceCagr20Y != null ? stock.priceCagr20Y + (stock.dividendYieldTTM ?? 0) : null) ??
    (stock.priceCagr10Y != null ? stock.priceCagr10Y + (stock.dividendYieldTTM ?? 0) : null);
  if (hist == null || !Number.isFinite(hist)) return 7;
  return Number(Math.max(0, Math.min(15, hist)).toFixed(1));
}

function loadRows(): RowState[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length)
        return arr.map((r: RowState) => {
          const m = { ...newRow(), ...r };
          if (m.divPerShare == null && m.stock) Object.assign(m, defaultDividend(m.stock));
          return m;
        });
    }
  } catch {}
  return [newRow()];
}

function ProjectionLine({
  row,
  universe,
  onChange,
  onRemove,
  canRemove,
}: {
  row: RowState;
  universe: StockScreenerRow[];
  onChange: (patch: Partial<RowState>) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const [input, setInput] = useState(row.query);
  const [matches, setMatches] = useState<Suggestion[]>([]);
  const [showSug, setShowSug] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setShowSug(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  useEffect(() => {
    const q = input.trim();
    if (q.length < 1 || (row.stock && q.toUpperCase() === row.stock.shortTicker)) {
      setMatches([]);
      return;
    }
    const up = q.toUpperCase();
    const local: Suggestion[] = universe
      .filter((s) => s.shortTicker.toUpperCase().startsWith(up) || s.name.toUpperCase().includes(up))
      .slice(0, 5)
      .map((s) => ({ shortTicker: s.shortTicker, name: s.name, exchange: "TSX" }));
    setMatches(local);
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE}/api/canadian-search?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const json = await res.json();
        const remote: Suggestion[] = (json.results ?? []).map((r: any) => ({
          shortTicker: r.tmxSymbol || String(r.symbol).replace(/\.(TO|V|NE|CN)$/i, ""),
          name: r.name,
          exchange: r.exchange || "TSX",
        }));
        const seen = new Set(local.map((m) => m.shortTicker.toUpperCase()));
        setMatches([...local, ...remote.filter((r) => !seen.has(r.shortTicker.toUpperCase()))].slice(0, 8));
      } catch {}
    }, 220);
    return () => window.clearTimeout(t);
  }, [input, universe, row.stock]);

  // Refresh the saved price once when the panel opens.
  useEffect(() => {
    const t = row.stock?.shortTicker;
    if (!t) return;
    fetch(`${API_BASE}/api/canadian-quote/${encodeURIComponent(t)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((q) => {
        if (q && typeof q.price === "number" && row.stock) onChange({ stock: { ...row.stock, price: q.price } });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = async (ticker: string) => {
    const t = ticker.trim().toUpperCase();
    if (!t) return;
    setShowSug(false);
    setError(null);
    setInput(t);
    const known = universe.find((s) => s.shortTicker.toUpperCase() === t || s.symbol.toUpperCase() === t);
    if (known) {
      onChange({ query: t, stock: known, growthPct: defaultGrowth(known), ...defaultDividend(known) });
      try {
        const res = await fetch(`${API_BASE}/api/canadian-quote/${encodeURIComponent(known.shortTicker)}`);
        const q = res.ok ? await res.json() : null;
        if (q && typeof q.price === "number") onChange({ stock: { ...known, price: q.price } });
      } catch {}
      return;
    }
    setLoading(true);
    try {
      const st = await fetchCustomCanadianStock(t);
      onChange({ query: st.shortTicker, stock: st, growthPct: defaultGrowth(st), ...defaultDividend(st) });
      setInput(st.shortTicker);
    } catch {
      setError("Symbol not found");
    } finally {
      setLoading(false);
    }
  };

  const price = row.stock?.price ?? null;
  const today = price != null ? price * Math.max(0, row.shares) : null;
  const total =
    today != null
      ? today * Math.pow(1 + row.growthPct / 100, row.years) * (1 - Math.min(100, Math.max(0, row.lossPct)) / 100)
      : null;
  const risk = row.stock ? computeStockRisk(row.stock) : null;
  const dps = row.stock ? Math.max(0, row.divPerShare ?? 0) : null;
  const perYear = FREQ_PER_YEAR[row.freq] ?? 4;
  const payTotal = dps != null ? dps * Math.max(0, row.shares) : null;
  const annualTotal = payTotal != null ? payTotal * perYear : null;

  return (
    <div
      className="rounded-xl border bg-muted/20 p-3 grid gap-3 items-center grid-cols-2 sm:grid-cols-[minmax(150px,1.3fr)_minmax(80px,0.7fr)_minmax(78px,0.6fr)_minmax(80px,0.6fr)_minmax(150px,1.5fr)_minmax(80px,0.6fr)_minmax(130px,1fr)_minmax(120px,0.9fr)_minmax(150px,1.1fr)_auto]"
      data-testid={`projection-line-${row.id}`}
    >
      {/* 1 Search */}
      <div ref={boxRef} className="relative col-span-2 sm:col-span-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">1 · Stock or ETF</div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            pick(input);
          }}
          className="flex items-center gap-1"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={input}
              onChange={(e) => {
                setInput(e.target.value.toUpperCase());
                setShowSug(true);
              }}
              onFocus={() => setShowSug(true)}
              placeholder="Symbol e.g. RY, XEQT"
              className="w-full h-9 pl-7 pr-2 rounded-md border bg-background text-sm num uppercase"
              data-testid="input-projection-symbol"
            />
          </div>
          <Button type="submit" size="sm" className="h-9 px-2.5 bg-sky-600 hover:bg-sky-700 text-white border-0" data-testid="button-projection-search">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Go"}
          </Button>
        </form>
        {row.stock && <div className="text-[11px] text-muted-foreground truncate mt-1">{row.stock.name}</div>}
        {error && <div className="text-[11px] text-red-500 mt-1">{error}</div>}
        {showSug && matches.length > 0 && (
          <div className="absolute z-30 left-0 right-0 mt-1 rounded-md border bg-popover shadow-lg max-h-64 overflow-auto">
            {matches.map((m) => (
              <button
                key={`${m.shortTicker}-${m.exchange}`}
                type="button"
                onClick={() => pick(m.shortTicker)}
                className="w-full text-left px-2.5 py-1.5 hover:bg-muted text-xs flex items-center gap-2"
              >
                <span className="num font-bold w-14 shrink-0">{m.shortTicker}</span>
                <span className="truncate text-muted-foreground">{m.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2 Price */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">2 · Price</div>
        <div className="h-9 flex items-center num font-semibold" data-testid="text-projection-price">
          {price != null ? formatCAD(price) : "—"}
        </div>
      </div>

      {/* 3 Risk */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">3 · Risk</div>
        <div className="h-9 flex items-center" data-testid="projection-risk">
          {risk ? <RiskBadge risk={risk} compact /> : <span className="text-muted-foreground text-sm">—</span>}
        </div>
      </div>

      {/* 4 Shares */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">4 · Shares</div>
        <input
          type="number"
          min={0}
          inputMode="decimal"
          value={row.shares || ""}
          placeholder="e.g. 100"
          onChange={(e) => onChange({ shares: Math.max(0, Number(e.target.value)) })}
          className="w-full h-9 px-2 rounded-md border bg-background text-sm num"
          data-testid="input-projection-shares"
        />
      </div>

      {/* 5 Years slider */}
      <div className="col-span-2 sm:col-span-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1 flex justify-between">
          <span>5 · Years invested</span>
          <span className="num font-bold text-foreground" data-testid="text-projection-years">
            {row.years} yr{row.years === 1 ? "" : "s"}
          </span>
        </div>
        <div className="h-9 flex items-center">
          <Slider
            min={0}
            max={50}
            step={1}
            value={[row.years]}
            onValueChange={(v) => onChange({ years: v[0] })}
            data-testid="slider-projection-years"
          />
        </div>
      </div>

      {/* 6 Market loss */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">6 · Market loss</div>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            value={row.lossPct || ""}
            placeholder="e.g. 20"
            onChange={(e) => onChange({ lossPct: Math.max(0, Math.min(100, Number(e.target.value))) })}
            className="w-full h-9 px-2 rounded-md border bg-background text-sm num"
            data-testid="input-projection-loss"
          />
          <span className="text-xs text-muted-foreground">%</span>
        </div>
      </div>

      {/* 7 Total */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">7 · Total in {row.years} yrs</div>
        <div className="h-9 flex items-center num text-lg font-extrabold text-emerald-600 dark:text-emerald-400" data-testid="text-projection-total">
          {total != null ? formatCAD(total) : "—"}
        </div>
        <div className="text-[10px] text-muted-foreground flex items-center gap-1 flex-wrap whitespace-nowrap">
          <span>{today != null ? `Today ${formatCAD(today)} ·` : ""}</span>
          <span className="inline-flex items-center gap-1">Growth
          <input
            type="number"
            step={0.5}
            value={row.growthPct}
            onChange={(e) => onChange({ growthPct: Number(e.target.value) })}
            className="w-12 h-5 px-1 rounded border bg-background num text-[10px]"
            aria-label="Yearly growth assumption"
            data-testid="input-projection-growth"
          />
          %/yr</span>
        </div>
      </div>

      {/* 8 Dividend per share */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">8 · Dividend per share</div>
        <div className="flex items-center gap-1">
          <span className="text-xs text-muted-foreground">$</span>
          <input
            type="number"
            min={0}
            step={0.01}
            inputMode="decimal"
            value={dps ?? ""}
            disabled={!row.stock}
            placeholder="—"
            onChange={(e) => onChange({ divPerShare: Math.max(0, Number(e.target.value)) })}
            className="w-full h-9 px-2 rounded-md border bg-background text-sm num"
            data-testid="input-projection-dividend"
          />
        </div>
        <select
          value={row.freq}
          disabled={!row.stock}
          onChange={(e) => onChange({ freq: e.target.value as Freq })}
          className="mt-1 w-full h-6 px-1 rounded border bg-background text-[11px]"
          aria-label="Payment frequency"
          data-testid="select-projection-frequency"
        >
          {(Object.keys(FREQ_PER_YEAR) as Freq[]).map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </div>

      {/* 9 Dividend income */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">9 · Dividends you receive</div>
        <div className="h-9 flex items-center num text-lg font-extrabold text-amber-600 dark:text-amber-400" data-testid="text-projection-div-payment">
          {payTotal != null ? `${formatCAD(payTotal)}` : "—"}
          {payTotal != null && <span className="ml-1 text-[11px] font-medium text-muted-foreground">/ {FREQ_LABEL[row.freq]}</span>}
        </div>
        {annualTotal != null && (
          <div className="text-[10px] text-muted-foreground leading-snug" data-testid="text-projection-div-breakdown">
            Month {formatCAD(annualTotal / 12)} · Quarter {formatCAD(annualTotal / 4)} · Year {formatCAD(annualTotal)}
          </div>
        )}
      </div>

      <div className="col-span-2 sm:col-span-1 flex justify-end">
        {canRemove && (
          <Button
            size="sm"
            onClick={onRemove}
            className="h-8 w-8 p-0 bg-rose-600 hover:bg-rose-700 text-white border-0"
            aria-label="Remove line"
            data-testid="button-projection-remove"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function QuickProjectionPanel({
  stocks,
  onClose,
}: {
  stocks: StockScreenerRow[];
  onClose: () => void;
}) {
  const [rows, setRows] = useState<RowState[]>(loadRows);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    } catch {}
  }, [rows]);

  const grand = useMemo(() => {
    let today = 0;
    let total = 0;
    let count = 0;
    let divYear = 0;
    for (const r of rows) {
      if (r.stock) divYear += Math.max(0, r.divPerShare ?? 0) * r.shares * (FREQ_PER_YEAR[r.freq] ?? 4);
      const p = r.stock?.price;
      if (p == null) continue;
      const t = p * r.shares;
      today += t;
      total += t * Math.pow(1 + r.growthPct / 100, r.years) * (1 - r.lossPct / 100);
      count++;
    }
    return { today, total, count, divYear };
  }, [rows]);

  return (
    <Card className="mb-6 border-rose-500/40" data-testid="panel-quick-projection">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-semibold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-rose-500" /> Quick Projection: Stock or ETF
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Search a symbol, enter your number of shares, pick 0 to 50 years and an optional market loss. Growth uses
              the stock's 20-year history when available (dividends reinvested), otherwise 7%. You can change it. The dividend per share fills in from the latest declared payment and can be edited.
            </div>
          </div>
          <Button
            size="sm"
            onClick={onClose}
            className="h-8 shrink-0 bg-slate-600 hover:bg-slate-700 text-white border-0"
            data-testid="button-close-quick-projection"
          >
            <X className="w-4 h-4" /> Close
          </Button>
        </div>

        {rows.map((r) => (
          <ProjectionLine
            key={r.id}
            row={r}
            universe={stocks}
            canRemove={rows.length > 1}
            onChange={(patch) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...patch } : x)))}
            onRemove={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
          />
        ))}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            size="sm"
            onClick={() => setRows((prev) => [...prev, newRow()])}
            className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white border-0"
            data-testid="button-projection-add-line"
          >
            <Plus className="w-4 h-4" /> Add another line
          </Button>
          {grand.count > 1 && (
            <div className="text-sm" data-testid="text-projection-grand-total">
              All lines: today <b className="num">{formatCAD(grand.today)}</b> → projected{" "}
              <b className="num text-emerald-600 dark:text-emerald-400">{formatCAD(grand.total)}</b>
              <span className="block sm:inline sm:ml-2" data-testid="text-projection-grand-dividends">
                Dividends: <b className="num text-amber-600 dark:text-amber-400">{formatCAD(grand.divYear / 12)}</b>/month ·{" "}
                <b className="num">{formatCAD(grand.divYear / 4)}</b>/quarter · <b className="num">{formatCAD(grand.divYear)}</b>/year
              </span>
            </div>
          )}
        </div>

        <p className="text-[11px] text-muted-foreground border-t pt-2">
          For information only, not financial advice. Do your own research. Projections assume a steady yearly growth
          rate, then apply the market loss you enter once. Dividends shown are today's rate on today's shares, before tax, and can be cut or raised. Real returns go up and down and are not guaranteed.
        </p>
      </CardContent>
    </Card>
  );
}
