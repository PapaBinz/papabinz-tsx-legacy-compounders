/**
 * Personal Portfolio analytics computed entirely in the browser.
 * The server only returns public price data for ticker symbols; the visitor's dollar amounts never leave the device.
 */
import { API_BASE } from "@/lib/queryClient";
import type {
  PersonalPortfolioAnalyticsData,
  PortfolioChartPoint,
  PortfolioTickerLiveQuote,
} from "@/components/PersonalPortfolioChartBanner";

export interface HoldingInput {
  symbol: string;
  amountCad: number;
  status: "owned" | "future";
}

interface PriceEntry {
  quote: PortfolioTickerLiveQuote;
  daily: [string, number][];
  intraday: [string, number][];
}

/** Ask the server for public prices: symbols only, no amounts. */
export async function fetchPortfolioPrices(symbols: string[]): Promise<Record<string, PriceEntry> | null> {
  const unique = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
  if (!unique.length) return {};
  const res = await fetch(`${API_BASE}/api/portfolio-prices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ symbols: unique }),
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { prices?: Record<string, PriceEntry> };
  return j.prices ?? {};
}

const r2 = (v: number) => Math.round(v * 100) / 100;

function buildSeries(
  holdings: HoldingInput[],
  maps: Map<string, number>[],
  latest: (number | null)[],
  totalValue: number
): PortfolioChartPoint[] {
  const keys = new Set<string>();
  maps.forEach((m) => m.forEach((_v, k) => keys.add(k)));
  const sorted = Array.from(keys).sort();
  const meta = holdings.map((h, i) => {
    const m = maps[i];
    const ks = Array.from(m.keys()).sort();
    const earliest = ks.length ? m.get(ks[0])! : null;
    const last = latest[i] ?? (ks.length ? m.get(ks[ks.length - 1])! : null);
    return { h, m, earliest, last, seen: earliest as number | null };
  });
  const out: PortfolioChartPoint[] = [];
  for (const k of sorted) {
    let v = 0;
    for (const hm of meta) {
      const p = hm.m.get(k);
      if (p !== undefined) hm.seen = p;
      const ref = hm.seen ?? hm.earliest;
      v += ref && hm.last && hm.last > 0 ? hm.h.amountCad * (ref / hm.last) : hm.h.amountCad;
    }
    out.push({ date: k, close: r2(v) });
  }
  if (out.length && totalValue > 0) out[out.length - 1].close = r2(totalValue);
  return out;
}

/** Same math the server used to do, now on this device. */
export function computePortfolioAnalytics(
  rawHoldings: HoldingInput[],
  prices: Record<string, PriceEntry>
): PersonalPortfolioAnalyticsData {
  const clean = rawHoldings
    .filter((h) => h && typeof h.symbol === "string" && h.symbol.trim())
    .slice(0, 40)
    .map((h) => ({
      symbol: h.symbol.trim().toUpperCase(),
      amountCad: Math.max(0, Number(h.amountCad) || 0),
      status: h.status === "future" ? ("future" as const) : ("owned" as const),
    }));
  const owned = clean.filter((h) => h.status === "owned" && h.amountCad > 0);
  const active = owned.length ? owned : clean.filter((h) => h.amountCad > 0);
  const totalValue = active.reduce((s, h) => s + h.amountCad, 0);

  let prev = 0, dLo = 0, dHi = 0, yLo = 0, yHi = 0;
  for (const h of active) {
    const q = prices[h.symbol]?.quote;
    const price = q?.price ?? null;
    if (price && price > 0) {
      const pct = q?.changesPercentage ?? 0;
      prev += pct > -99 ? h.amountCad / (1 + pct / 100) : h.amountCad;
      dLo += h.amountCad * ((q?.dayLow ?? price) / price);
      dHi += h.amountCad * ((q?.dayHigh ?? price) / price);
      yLo += h.amountCad * ((q?.yearLow ?? price) / price);
      yHi += h.amountCad * ((q?.yearHigh ?? price) / price);
    } else {
      prev += h.amountCad; dLo += h.amountCad; dHi += h.amountCad; yLo += h.amountCad; yHi += h.amountCad;
    }
  }
  const todayChangeCad = totalValue - prev;
  const todayChangePct = prev > 0 ? (todayChangeCad / prev) * 100 : 0;

  let up = 0, down = 0, flat = 0;
  const quotes: Record<string, PortfolioTickerLiveQuote> = {};
  for (const sym of Array.from(new Set(clean.map((h) => h.symbol)))) {
    const q = prices[sym]?.quote;
    if (!q) continue;
    quotes[sym] = q;
    if (q.changesPercentage === null || q.changesPercentage === undefined) continue;
    if (q.changesPercentage > 0.005) up++;
    else if (q.changesPercentage < -0.005) down++;
    else flat++;
  }

  const latest = active.map((h) => prices[h.symbol]?.quote.price ?? null);
  const series = buildSeries(active, active.map((h) => new Map(prices[h.symbol]?.daily ?? [])), latest, totalValue);
  const daySeries = buildSeries(active, active.map((h) => new Map(prices[h.symbol]?.intraday ?? [])), latest, totalValue);

  return {
    totalValue: r2(totalValue),
    todayChangeCad: r2(todayChangeCad),
    todayChangePct: r2(todayChangePct),
    dayLowValue: r2(dLo),
    dayHighValue: r2(dHi),
    yearLowValue: r2(yLo),
    yearHighValue: r2(yHi),
    breadth: { up, down, flat, total: up + down + flat },
    series,
    daySeries,
    quotes,
    fetchedAt: new Date().toISOString(),
  };
}
