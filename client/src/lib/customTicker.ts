import type { StockScreenerRow } from "@shared/schema";
import { API_BASE } from "@/lib/presence";

export interface CanadianSearchSuggestion {
  symbol: string;
  shortTicker: string;
  name: string;
  exchange: string;
  fromUniverse?: boolean;
}

export async function searchCanadianTickers(
  query: string,
  existingStocks: StockScreenerRow[]
): Promise<CanadianSearchSuggestion[]> {
  const q = query.trim();
  if (!q) return [];
  const lower = q.toLowerCase();

  const localMatches: CanadianSearchSuggestion[] = existingStocks
    .filter(
      (s) =>
        s.shortTicker.toLowerCase().includes(lower) ||
        s.symbol.toLowerCase().includes(lower) ||
        s.name.toLowerCase().includes(lower)
    )
    .slice(0, 5)
    .map((s) => ({
      symbol: s.symbol,
      shortTicker: s.shortTicker,
      name: s.name,
      exchange: "TSX",
      fromUniverse: true,
    }));

  try {
    const res = await fetch(
      `${API_BASE}/api/canadian-search?q=${encodeURIComponent(q)}`
    );
    if (!res.ok) return localMatches;
    const json = await res.json();
    const remote: CanadianSearchSuggestion[] = (json.results ?? []).map(
      (r: any) => ({
        symbol: r.symbol,
        shortTicker: /\.(US|PA|L)$/i.test(r.symbol) ? r.symbol : r.tmxSymbol || r.symbol.replace(/\.(TO|V|NE|CN)$/i, ""),
        name: r.name,
        exchange: r.exchange || "TSX",
        fromUniverse: false,
      })
    );
    const seen = new Set(localMatches.map((m) => m.shortTicker.toUpperCase()));
    return [
      ...localMatches,
      ...remote.filter((r) => !seen.has(r.shortTicker.toUpperCase())),
    ].slice(0, 8);
  } catch {
    return localMatches;
  }
}

export async function fetchCustomCanadianStock(
  rawSymbol: string
): Promise<StockScreenerRow> {
  const cleaned = rawSymbol.trim().toUpperCase().replace(/\s+/g, "");
  const isGlobalInput = /\.(US|PA|L)$/i.test(cleaned) || /^(NASDAQ|NYSE|NYSEARCA|AMEX|EPA|EURONEXT|LSE|LON):/i.test(cleaned);
  const requestSym = isGlobalInput || /^(TSX|TSXV|CVE):/i.test(cleaned) || /\.(V|NE|CN)$/i.test(cleaned)
    ? cleaned
    : cleaned.replace(/\.TO$/i, "");
  const res = await fetch(
    `${API_BASE}/api/canadian-quote/${encodeURIComponent(requestSym)}`
  );
  if (!res.ok) {
    throw new Error(
      `Ticker "${cleaned}" was not found on supported exchanges (TSX, TSXV, NYSE, NASDAQ, EPA, LSE).`
    );
  }
  const q = await res.json();
  const isGlobal = /\.(US|PA|L)$/i.test(String(q.symbol || ""));
  let shortTicker: string;
  let symbol: string;
  if (isGlobal) {
    shortTicker = String(q.symbol).toUpperCase();
    symbol = shortTicker;
  } else {
    shortTicker = String(q.tmxSymbol || requestSym).toUpperCase();
    if (/\.V$/i.test(String(q.symbol || "")) && !/\.V$/i.test(shortTicker)) shortTicker = String(q.symbol).toUpperCase();
    symbol = /\.(TO|V|NE|CN)$/i.test(shortTicker) ? shortTicker : `${shortTicker}.TO`;
  }
  const quoteCurrency: string = q.currency || q.dividendCurrency || "CAD";

  const yieldPct =
    typeof q.dividendYield === "number" && Number.isFinite(q.dividendYield)
      ? q.dividendYield
      : 0;
  const price = typeof q.price === "number" && Number.isFinite(q.price) ? q.price : null;
  const yearHigh =
    typeof q.yearHigh === "number" && Number.isFinite(q.yearHigh) ? q.yearHigh : null;
  const discountFromHighPct =
    price !== null && yearHigh !== null && yearHigh > 0
      ? Number((((price - yearHigh) / yearHigh) * 100).toFixed(2))
      : null;

  const estAnnualDiv =
    price !== null && yieldPct > 0
      ? Number(((price * yieldPct) / 100).toFixed(2))
      : null;

  const todayIso = new Date().toISOString().slice(0, 10);
  const exDate =
    typeof q.exDividendDate === "string" && q.exDividendDate.trim().length >= 10
      ? q.exDividendDate.trim().slice(0, 10)
      : null;
  const payDate =
    typeof q.dividendPayDate === "string" && q.dividendPayDate.trim().length >= 10
      ? q.dividendPayDate.trim().slice(0, 10)
      : null;
  const exDividendIsUpcoming = Boolean(exDate && exDate >= todayIso);

  const customRow: StockScreenerRow = {
    symbol,
    shortTicker,
    name: q.name || shortTicker,
    sector: "Custom Canadian",
    foundedYear: new Date().getFullYear(),
    dividendPaidSince: new Date().getFullYear(),
    consecutiveIncreaseYears: 0,
    dividendKingOrAristocrat: "Custom TSX / ETF",
    dividendFrequency: "Quarterly",
    dividendPayMonths: "Variable",
    moatSummary: isGlobal
      ? `${q.exchange || "Global"} stock or ETF added manually by user (prices in ${quoteCurrency}).`
      : "Canadian stock or ETF added manually by user.",
    fiftyYearThesis: isGlobal
      ? `Custom ${q.exchange || "global"} security added to Screener and Simulator.`
      : "Custom Canadian security added to Screener and Simulator.",
    price,
    currency: quoteCurrency,
    change: typeof q.change === "number" ? q.change : null,
    changesPercentage:
      typeof q.changesPercentage === "number" ? q.changesPercentage : null,
    marketCap: typeof q.marketCap === "number" ? q.marketCap : null,
    pe: typeof q.peRatio === "number" ? q.peRatio : null,
    eps: null,
    dividendYieldTTM: yieldPct,
    estDividendPerPayout:
      typeof q.dividendAmount === "number" ? q.dividendAmount : null,
    estAnnualDividend: estAnnualDiv,
    declaredDividendAmount:
      typeof q.dividendAmount === "number" ? q.dividendAmount : null,
    declaredDividendCurrency: q.dividendCurrency ?? quoteCurrency,
    exDividendDate: exDate,
    exDividendIsUpcoming,
    dividendPayDate: payDate,
    yearLow: typeof q.yearLow === "number" ? q.yearLow : null,
    yearHigh,
    priceCagr5Y: 6.0,
    priceCagr10Y: 6.0,
    priceCagr20Y: 6.0,
    estTotalReturn20Y: Number((6.0 + yieldPct).toFixed(2)),
    dpsCagr5Y: yieldPct > 0 ? 4.0 : 0,
    epsCagr5Y: null,
    payoutRatio: null,
    maxDrawdown20Y: null,
    compoundingScore: 70,
    qualityScore: 42,
    valueScore: 28,
    buffettScore: 70,
    discountFromHighPct,
    buffettVerdict: "Fair Value",
    whyBuyNow: [],
    sparkline: [],
    day7Behavior: null,
    dataTimestamp: q.fetchedAt ?? new Date().toISOString(),
    status: "verified",
  };

  return customRow;
}
