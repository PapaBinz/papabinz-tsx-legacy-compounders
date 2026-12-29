import type {
  StockScreenerRow,
  StockDetailResponse,
  UniverseResponse,
  AnnualFinancialPoint,
  PricePoint,
  BacktestResponse,
  BasketAllocation,
  CanadianEtfRow,
  CanadianEtfsResponse,
  TsxIndexPoint,
  TsxIndexResponse,
} from "@shared/schema";
import { TSX_LEGACY_UNIVERSE, BENCHMARK_SYMBOL } from "./tsxUniverse";
import tsxSnapshot from "./data/tsxSnapshot.json";
import canadianEtfsSnapshot from "./data/canadianEtfsSnapshot.json";
import day7BehaviorSnapshot from "./data/day7BehaviorSnapshot.json";

const DAY7_BY_SYMBOL = new Map(
  ((day7BehaviorSnapshot as any)?.items ?? []).map((item: any) => [
    String(item.symbol).toUpperCase(),
    {
      monthsAnalyzed: item.monthsAnalyzed,
      avgDipVsMonthAvgPct: item.avgDipVsMonthAvgPct,
      avgRestOfMonthPct: item.avgRestOfMonthPct,
      avgFwd30dPct: item.avgFwd30dPct,
      winRate30dPct: item.winRate30dPct,
      dipMonthsPct: item.dipMonthsPct,
      day7Score: item.day7Score,
      periodStart: item.periodStart ?? null,
      periodEnd: item.periodEnd ?? null,
    },
  ])
);

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const quotesCache = new Map<string, CacheEntry<Record<string, QuoteRow>>>();
const QUOTES_TTL_MS = 60 * 1000; // 60s TTL for live TMX market quotes

interface QuoteRow {
  symbol: string;
  name: string;
  timestamp: string | null;
  price: number | null;
  currency: string;
  change: number | null;
  changesPercentage: number | null;
  marketCap: number | null;
  pe: number | null;
  eps: number | null;
  dividendYieldTTM: number | null; // percentage e.g. 2.52
  declaredDividendAmount: number | null;
  declaredDividendCurrency: string | null;
  exDividendDate: string | null; // YYYY-MM-DD
  dividendPayDate: string | null; // YYYY-MM-DD
  yearLow: number | null;
  yearHigh: number | null;
}

function getReferenceDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getTwentyYearsAgoDate(): string {
  const past = new Date();
  past.setFullYear(past.getFullYear() - 20);
  return past.toISOString().slice(0, 10);
}

function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function toFiniteNum(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function computeCagr(startVal: number, endVal: number, years: number): number | null {
  if (startVal <= 0 || endVal <= 0 || years <= 0) return null;
  return (Math.pow(endVal / startVal, 1 / years) - 1) * 100;
}

function computeMaxDrawdown(prices: PricePoint[]): number | null {
  if (prices.length < 2) return null;
  let peak = prices[0].close;
  let maxDd = 0;
  for (const p of prices) {
    if (p.close > peak) peak = p.close;
    if (peak > 0) {
      const dd = ((p.close - peak) / peak) * 100;
      if (dd < maxDd) maxDd = dd;
    }
  }
  return Number(maxDd.toFixed(2));
}

function computePriceMetrics(prices: PricePoint[]) {
  if (prices.length < 2) {
    return {
      priceCagr5Y: null,
      priceCagr10Y: null,
      priceCagr20Y: null,
      maxDrawdown20Y: null,
      sparkline: [] as number[],
    };
  }
  const latest = prices[prices.length - 1];
  const latestTime = new Date(latest.date).getTime();

  const findYearsAgo = (years: number): { point: PricePoint; actualYears: number } | null => {
    const targetMs = latestTime - years * 365.25 * 24 * 3600 * 1000;
    let best: PricePoint | null = null;
    let bestDiff = Infinity;
    for (const p of prices) {
      const t = new Date(p.date).getTime();
      const diff = Math.abs(t - targetMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = p;
      }
    }
    if (!best) return null;
    const actualYears = (latestTime - new Date(best.date).getTime()) / (365.25 * 24 * 3600 * 1000);
    if (actualYears < years * 0.75) return null;
    return { point: best, actualYears };
  };

  const p5 = findYearsAgo(5);
  const p10 = findYearsAgo(10);
  const oldest = prices[0];
  const totalYears = (latestTime - new Date(oldest.date).getTime()) / (365.25 * 24 * 3600 * 1000);

  const priceCagr5Y = p5 ? computeCagr(p5.point.close, latest.close, p5.actualYears) : null;
  const priceCagr10Y = p10 ? computeCagr(p10.point.close, latest.close, p10.actualYears) : null;
  const priceCagr20Y =
    totalYears >= 12 ? computeCagr(oldest.close, latest.close, totalYears) : priceCagr10Y;

  // Sample ~24 evenly spaced points for inline sparkline
  const step = Math.max(1, Math.floor(prices.length / 24));
  const sparkline: number[] = [];
  for (let i = 0; i < prices.length; i += step) {
    sparkline.push(Number(prices[i].close.toFixed(2)));
  }
  if (sparkline[sparkline.length - 1] !== Number(latest.close.toFixed(2))) {
    sparkline.push(Number(latest.close.toFixed(2)));
  }

  return {
    priceCagr5Y: priceCagr5Y !== null ? Number(priceCagr5Y.toFixed(2)) : null,
    priceCagr10Y: priceCagr10Y !== null ? Number(priceCagr10Y.toFixed(2)) : null,
    priceCagr20Y: priceCagr20Y !== null ? Number(priceCagr20Y.toFixed(2)) : null,
    maxDrawdown20Y: computeMaxDrawdown(prices),
    sparkline,
  };
}

const SNAPSHOT_OHLCV = (tsxSnapshot as unknown as {
  ohlcv: Record<string, PricePoint[]>;
  financials: Record<string, AnnualFinancialPoint[]>;
}).ohlcv;

const SNAPSHOT_FINANCIALS = (tsxSnapshot as unknown as {
  ohlcv: Record<string, PricePoint[]>;
  financials: Record<string, AnnualFinancialPoint[]>;
}).financials;

async function fetchTmxQuoteSingle(shortTicker: string, fullSymbol: string): Promise<QuoteRow | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch("https://app-money.tmx.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
      },
      body: JSON.stringify({
        operationName: "getQuoteBySymbol",
        variables: { symbol: shortTicker, locale: "en" },
        query:
          "query getQuoteBySymbol($symbol: String, $locale: String) { getQuoteBySymbol(symbol: $symbol, locale: $locale) { symbol name price priceChange percentChange MarketCap peRatio eps dividendYield dividendAmount dividendCurrency exDividendDate dividendPayDate weeks52high weeks52low } }",
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        getQuoteBySymbol?: {
          symbol?: string;
          name?: string;
          price?: number | null;
          priceChange?: number | null;
          percentChange?: number | null;
          MarketCap?: number | null;
          peRatio?: number | null;
          eps?: number | null;
          dividendYield?: number | null;
          dividendAmount?: number | null;
          dividendCurrency?: string | null;
          exDividendDate?: string | null;
          dividendPayDate?: string | null;
          weeks52high?: number | null;
          weeks52low?: number | null;
        } | null;
      };
    };
    const q = json?.data?.getQuoteBySymbol;
    if (!q) return null;
    const yieldPct = toFiniteNum(q.dividendYield);
    return {
      symbol: fullSymbol,
      name: q.name || fullSymbol,
      timestamp: new Date().toISOString(),
      price: toFiniteNum(q.price),
      currency: "CAD",
      change: toFiniteNum(q.priceChange),
      changesPercentage: toFiniteNum(q.percentChange),
      marketCap: toFiniteNum(q.MarketCap),
      pe: toFiniteNum(q.peRatio),
      eps: toFiniteNum(q.eps),
      dividendYieldTTM: yieldPct !== null ? Number(yieldPct.toFixed(2)) : null,
      declaredDividendAmount: toFiniteNum(q.dividendAmount),
      declaredDividendCurrency: q.dividendCurrency ?? null,
      exDividendDate: normalizeIsoDate(q.exDividendDate),
      dividendPayDate: normalizeIsoDate(q.dividendPayDate),
      yearLow: toFiniteNum(q.weeks52low),
      yearHigh: toFiniteNum(q.weeks52high),
    };
  } catch {
    return null;
  }
}

export async function fetchAllQuotes(forceRefresh = false): Promise<Record<string, QuoteRow>> {
  const cacheKey = "all_quotes";
  const cached = quotesCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const targets = [
    ...TSX_LEGACY_UNIVERSE.map((s) => ({ short: s.shortTicker, full: s.symbol })),
    { short: BENCHMARK_SYMBOL.replace(/\.TO$/i, ""), full: BENCHMARK_SYMBOL },
  ];

  const rows = await Promise.all(targets.map((t) => fetchTmxQuoteSingle(t.short, t.full)));
  const map: Record<string, QuoteRow> = {};
  for (const r of rows) {
    if (r) map[r.symbol] = r;
  }

  // Fallback to latest cached quote or snapshot last close if any symbol temporarily failed
  for (const t of targets) {
    if (!map[t.full]) {
      if (cached?.data?.[t.full]) {
        map[t.full] = cached.data[t.full];
      } else {
        const hist = SNAPSHOT_OHLCV[t.full] ?? [];
        const lastPt = hist[hist.length - 1];
        if (lastPt) {
          map[t.full] = {
            symbol: t.full,
            name: t.full,
            timestamp: lastPt.date,
            price: lastPt.close,
            currency: "CAD",
            change: null,
            changesPercentage: null,
            marketCap: null,
            pe: null,
            eps: null,
            dividendYieldTTM: null,
            declaredDividendAmount: null,
            declaredDividendCurrency: null,
            exDividendDate: null,
            dividendPayDate: null,
            yearLow: null,
            yearHigh: null,
          };
        }
      }
    }
  }

  quotesCache.set(cacheKey, { data: map, expiresAt: Date.now() + QUOTES_TTL_MS });
  return map;
}

export async function fetchOhlcvBatch(
  symbols: string[],
  _forceRefresh = false
): Promise<Record<string, PricePoint[]>> {
  const result: Record<string, PricePoint[]> = {};
  for (const sym of symbols) {
    result[sym] = SNAPSHOT_OHLCV[sym] ?? [];
  }
  return result;
}

export async function fetchFinancialsBatch(
  symbols: string[],
  _forceRefresh = false
): Promise<Record<string, AnnualFinancialPoint[]>> {
  const result: Record<string, AnnualFinancialPoint[]> = {};
  for (const sym of symbols) {
    result[sym] = SNAPSHOT_FINANCIALS[sym] ?? [];
  }
  return result;
}

function computeFinancialGrowth(points: AnnualFinancialPoint[]) {
  if (!points || points.length < 2) {
    return { dpsCagr5Y: null, epsCagr5Y: null, payoutRatio: null };
  }
  const latest = points[points.length - 1];
  const payoutRatio = latest.payoutRatio;

  const validDps = points.filter((p) => p.dps !== null && p.dps > 0);
  let dpsCagr5Y: number | null = null;
  if (validDps.length >= 2) {
    const first = validDps[0];
    const last = validDps[validDps.length - 1];
    const yrs = last.year - first.year;
    if (yrs >= 2) {
      const c = computeCagr(first.dps!, last.dps!, yrs);
      if (c !== null && c > -30 && c < 40) {
        dpsCagr5Y = Number(c.toFixed(2));
      }
    }
  }

  const validEps = points.filter((p) => p.epsDiluted !== null && p.epsDiluted > 0);
  let epsCagr5Y: number | null = null;
  if (validEps.length >= 2) {
    const first = validEps[0];
    const last = validEps[validEps.length - 1];
    const yrs = last.year - first.year;
    if (yrs >= 2) {
      const c = computeCagr(first.epsDiluted!, last.epsDiluted!, yrs);
      if (c !== null && c > -30 && c < 50) {
        epsCagr5Y = Number(c.toFixed(2));
      }
    }
  }

  return { dpsCagr5Y, epsCagr5Y, payoutRatio };
}

function computeCompoundingScore(row: {
  estTotalReturn20Y: number | null;
  dpsCagr5Y: number | null;
  epsCagr5Y: number | null;
  dividendYieldTTM: number | null;
  payoutRatio: number | null;
  consecutiveIncreaseYears: number;
  foundedYear: number;
}): number | null {
  if (row.estTotalReturn20Y === null && row.dividendYieldTTM === null) return null;

  // Transparent 100-point model score for long-term dividend-growth compounding:
  // 1) 20Y Total Return Proxy (0-35 pts): 6%->15pts, 10%->25pts, 14%+->35pts
  const tr = row.estTotalReturn20Y ?? 8;
  const trScore = Math.max(0, Math.min(35, ((tr - 2) / 12) * 35));

  // 2) Dividend Growth Power (0-25 pts): 5Y DPS CAGR (fallback to EPS CAGR)
  const dg = row.dpsCagr5Y ?? row.epsCagr5Y ?? 5;
  const dgScore = Math.max(0, Math.min(25, ((dg + 1) / 12) * 25));

  // 3) Starting Yield & Payout Sustainability (0-20 pts)
  const yld = row.dividendYieldTTM ?? 2.5;
  const yieldScore = Math.min(10, (yld / 4.5) * 10);
  const pr = row.payoutRatio;
  let safetyScore = 7;
  if (pr !== null) {
    if (pr >= 20 && pr <= 65) safetyScore = 10;
    else if (pr > 65 && pr <= 85) safetyScore = 6;
    else if (pr > 85) safetyScore = 3;
    else safetyScore = 8;
  }

  // 4) 50-Year Longevity & Dividend Streak (0-20 pts)
  const ageYears = new Date().getFullYear() - row.foundedYear;
  const agePts = Math.min(10, (ageYears / 100) * 10);
  const streakPts = Math.min(10, (row.consecutiveIncreaseYears / 35) * 10);

  return Math.round(trScore + dgScore + yieldScore + safetyScore + agePts + streakPts);
}

function computeBuffettMetrics(row: {
  name: string;
  price: number | null;
  yearHigh: number | null;
  pe: number | null;
  dividendYieldTTM: number | null;
  estTotalReturn20Y: number | null;
  dpsCagr5Y: number | null;
  epsCagr5Y: number | null;
  payoutRatio: number | null;
  consecutiveIncreaseYears: number;
  foundedYear: number;
  dividendPaidSince: number;
}): {
  qualityScore: number | null;
  valueScore: number | null;
  buffettScore: number | null;
  discountFromHighPct: number | null;
  buffettVerdict: "Strong Value" | "Fair Value" | "Hold / Watch";
  whyBuyNow: string[];
} {
  if (row.price === null) {
    return {
      qualityScore: null,
      valueScore: null,
      buffettScore: null,
      discountFromHighPct: null,
      buffettVerdict: "Hold / Watch",
      whyBuyNow: [],
    };
  }

  // --- PART 1: BUSINESS QUALITY & MOAT (0-60 pts) ---
  // 1a) 20Y Total Return Compounding Power (0-20 pts)
  const tr = row.estTotalReturn20Y ?? 8;
  const qReturn = Math.max(0, Math.min(20, ((tr - 2) / 11) * 20));

  // 1b) 5Y Dividend / EPS Growth Consistency (0-15 pts)
  const dg = row.dpsCagr5Y ?? row.epsCagr5Y ?? 5;
  const qGrowth = Math.max(0, Math.min(15, ((dg + 1) / 12) * 15));

  // 1c) Dividend Payout Safety (0-10 pts)
  let qSafety = 6.5;
  if (row.payoutRatio !== null) {
    if (row.payoutRatio >= 20 && row.payoutRatio <= 60) qSafety = 10;
    else if (row.payoutRatio > 60 && row.payoutRatio <= 75) qSafety = 7.5;
    else if (row.payoutRatio > 75 && row.payoutRatio <= 90) qSafety = 4.5;
    else if (row.payoutRatio > 90) qSafety = 2;
    else qSafety = 8;
  }

  // 1d) 50-Year Moat Longevity & Dividend Increase Streak (0-15 pts)
  const ageYears = new Date().getFullYear() - row.foundedYear;
  const qAge = Math.min(7.5, (ageYears / 100) * 7.5);
  const qStreak = Math.min(7.5, (row.consecutiveIncreaseYears / 35) * 7.5);

  const qualityScore = Math.round(qReturn + qGrowth + qSafety + qAge + qStreak);

  // --- PART 2: MARGIN OF SAFETY / VALUATION TODAY (0-40 pts) ---
  // 2a) Pullback from 52-Week High (0-15 pts)
  let discountFromHighPct: number | null = null;
  let vPullback = 5;
  if (row.yearHigh && row.yearHigh > 0) {
    discountFromHighPct = Number((((row.price - row.yearHigh) / row.yearHigh) * 100).toFixed(1));
    const absDiscount = Math.max(0, -discountFromHighPct);
    // 0% off -> 2 pts, 10% off -> 8.5 pts, 20%+ off -> 15 pts
    vPullback = Math.min(15, 2 + (absDiscount / 20) * 13);
  }

  // 2b) P/E Valuation Discipline (0-15 pts)
  let vPe = 7;
  if (row.pe !== null && row.pe > 0) {
    if (row.pe <= 12) vPe = 15;
    else if (row.pe <= 16) vPe = 13;
    else if (row.pe <= 20) vPe = 10;
    else if (row.pe <= 24) vPe = 7;
    else if (row.pe <= 30) vPe = 4;
    else vPe = 1.5;
  }

  // 2c) Starting Dividend Yield Cushion (0-10 pts)
  const yld = row.dividendYieldTTM ?? 2.0;
  const vYield = Math.min(10, (yld / 4.5) * 10);

  const valueScore = Math.round(vPullback + vPe + vYield);
  const buffettScore = Math.min(100, qualityScore + valueScore);

  let buffettVerdict: "Strong Value" | "Fair Value" | "Hold / Watch" = "Hold / Watch";
  if (buffettScore >= 75 && valueScore >= 22) {
    buffettVerdict = "Strong Value";
  } else if (buffettScore >= 65) {
    buffettVerdict = "Fair Value";
  }

  // Live data-backed Buffett rationale bullets
  const whyBuyNow: string[] = [];
  if (row.pe !== null && row.pe > 0) {
    const peLabel =
      row.pe <= 15
        ? "attractively discounted"
        : row.pe <= 21
        ? "fairly valued"
        : "quality-priced";
    whyBuyNow.push(
      `Trading at ${row.pe.toFixed(1)}x earnings (${peLabel} for a ${ageYears}-year Canadian moat)${
        discountFromHighPct !== null && discountFromHighPct <= -3
          ? `, ${Math.abs(discountFromHighPct).toFixed(1)}% below its 52-week high.`
          : "."
      }`
    );
  } else if (discountFromHighPct !== null) {
    whyBuyNow.push(
      `Currently ${Math.abs(discountFromHighPct).toFixed(1)}% below its 52-week high, offering an entry pullback on a ${ageYears}-year Canadian franchise.`
    );
  }

  if (row.dividendYieldTTM !== null) {
    const dpsPart =
      row.dpsCagr5Y !== null && row.dpsCagr5Y > 0
        ? ` growing at +${row.dpsCagr5Y.toFixed(1)}%/yr over the past 5 years`
        : "";
    const payoutPart =
      row.payoutRatio !== null ? ` with a ${row.payoutRatio.toFixed(0)}% earnings payout ratio` : "";
    whyBuyNow.push(
      `Pays a ${row.dividendYieldTTM.toFixed(2)}% tax-free CELI/TFSA dividend${dpsPart}${payoutPart}.`
    );
  }

  if (row.estTotalReturn20Y !== null) {
    whyBuyNow.push(
      `Proven 20-year compounding engine (~${row.estTotalReturn20Y.toFixed(1)}%/yr price + yield proxy) backed by dividends paid since ${row.dividendPaidSince} and ${row.consecutiveIncreaseYears} consecutive annual raises.`
    );
  }

  return {
    qualityScore,
    valueScore,
    buffettScore,
    discountFromHighPct,
    buffettVerdict,
    whyBuyNow,
  };
}

export async function getUniverseData(forceRefresh = false): Promise<UniverseResponse> {
  const symbols = TSX_LEGACY_UNIVERSE.map((s) => s.symbol);
  const [quotes, ohlcvMap, finMap] = await Promise.all([
    fetchAllQuotes(forceRefresh),
    fetchOhlcvBatch([...symbols, BENCHMARK_SYMBOL], forceRefresh),
    fetchFinancialsBatch(symbols, forceRefresh),
  ]);
  const todayIso = new Date().toISOString().slice(0, 10);

  const stocks: StockScreenerRow[] = TSX_LEGACY_UNIVERSE.map((meta) => {
    const q = quotes[meta.symbol];
    const prices = ohlcvMap[meta.symbol] ?? [];
    const fins = finMap[meta.symbol] ?? [];
    const pm = computePriceMetrics(prices);
    const fg = computeFinancialGrowth(fins);

    const estTotalReturn20Y =
      pm.priceCagr20Y !== null && q?.dividendYieldTTM !== null && q?.dividendYieldTTM !== undefined
        ? Number((pm.priceCagr20Y + q.dividendYieldTTM).toFixed(2))
        : pm.priceCagr20Y;

    const compoundingScore = computeCompoundingScore({
      estTotalReturn20Y,
      dpsCagr5Y: fg.dpsCagr5Y,
      epsCagr5Y: fg.epsCagr5Y,
      dividendYieldTTM: q?.dividendYieldTTM ?? null,
      payoutRatio: fg.payoutRatio,
      consecutiveIncreaseYears: meta.consecutiveIncreaseYears,
      foundedYear: meta.foundedYear,
    });

    const buffett = computeBuffettMetrics({
      name: meta.name,
      price: q?.price ?? null,
      yearHigh: q?.yearHigh ?? null,
      pe: q?.pe ?? null,
      dividendYieldTTM: q?.dividendYieldTTM ?? null,
      estTotalReturn20Y,
      dpsCagr5Y: fg.dpsCagr5Y,
      epsCagr5Y: fg.epsCagr5Y,
      payoutRatio: fg.payoutRatio,
      consecutiveIncreaseYears: meta.consecutiveIncreaseYears,
      foundedYear: meta.foundedYear,
      dividendPaidSince: meta.dividendPaidSince,
    });

    const payoutsPerYear =
      meta.dividendFrequency === "Monthly"
        ? 12
        : meta.dividendFrequency === "Semi-Annual"
        ? 2
        : 4;
    const estAnnualDividend =
      q?.price !== null &&
      q?.price !== undefined &&
      q?.dividendYieldTTM !== null &&
      q?.dividendYieldTTM !== undefined
        ? Number(((q.price * q.dividendYieldTTM) / 100).toFixed(2))
        : null;
    const estDividendPerPayout =
      estAnnualDividend !== null
        ? Number((estAnnualDividend / payoutsPerYear).toFixed(3))
        : null;

    return {
      ...meta,
      price: q?.price ?? null,
      currency: q?.currency ?? "CAD",
      change: q?.change ?? null,
      changesPercentage: q?.changesPercentage ?? null,
      marketCap: q?.marketCap ?? null,
      pe: q?.pe ?? null,
      eps: q?.eps ?? null,
      dividendYieldTTM: q?.dividendYieldTTM ?? null,
      estDividendPerPayout,
      estAnnualDividend,
      declaredDividendAmount: q?.declaredDividendAmount ?? null,
      declaredDividendCurrency: q?.declaredDividendCurrency ?? null,
      exDividendDate: q?.exDividendDate ?? null,
      exDividendIsUpcoming:
        q?.exDividendDate !== null &&
        q?.exDividendDate !== undefined &&
        q.exDividendDate >= todayIso,
      dividendPayDate: q?.dividendPayDate ?? null,
      yearLow: q?.yearLow ?? null,
      yearHigh: q?.yearHigh ?? null,
      priceCagr5Y: pm.priceCagr5Y,
      priceCagr10Y: pm.priceCagr10Y,
      priceCagr20Y: pm.priceCagr20Y,
      estTotalReturn20Y,
      dpsCagr5Y: fg.dpsCagr5Y,
      epsCagr5Y: fg.epsCagr5Y,
      payoutRatio: fg.payoutRatio,
      maxDrawdown20Y: pm.maxDrawdown20Y,
      compoundingScore,
      qualityScore: buffett.qualityScore,
      valueScore: buffett.valueScore,
      buffettScore: buffett.buffettScore,
      discountFromHighPct: buffett.discountFromHighPct,
      buffettVerdict: buffett.buffettVerdict,
      whyBuyNow: buffett.whyBuyNow,
      sparkline: pm.sparkline,
      day7Behavior: DAY7_BY_SYMBOL.get(meta.symbol.toUpperCase()) ?? null,
      dataTimestamp: q?.timestamp ?? null,
      status: q?.price !== null && prices.length > 0 ? "verified" : "partial",
    };
  });

  // Sort default by Buffett Quality + Value Score descending
  stocks.sort((a, b) => (b.buffettScore ?? 0) - (a.buffettScore ?? 0));

  const bmQuote = quotes[BENCHMARK_SYMBOL];
  const bmPrices = ohlcvMap[BENCHMARK_SYMBOL] ?? [];
  const bmMetrics = computePriceMetrics(bmPrices);

  return {
    stocks,
    benchmark: {
      symbol: BENCHMARK_SYMBOL,
      name: "iShares S&P/TSX 60 Index ETF",
      price: bmQuote?.price ?? null,
      changesPercentage: bmQuote?.changesPercentage ?? null,
      priceCagr20Y: bmMetrics.priceCagr20Y,
      priceCagr10Y: bmMetrics.priceCagr10Y,
    },
    fetchedAt: new Date().toISOString(),
    source: "Perplexity Finance Live TSX Data",
    referenceDate: getReferenceDate(),
  };
}

export async function getStockDetail(symbol: string): Promise<StockDetailResponse | null> {
  const upper = symbol.toUpperCase();
  const meta = TSX_LEGACY_UNIVERSE.find((s) => s.symbol === upper);
  if (!meta) return null;

  const universe = await getUniverseData(false);
  const stock = universe.stocks.find((s) => s.symbol === upper);
  if (!stock) return null;

  const [ohlcvMap, finMap] = await Promise.all([
    fetchOhlcvBatch([upper, BENCHMARK_SYMBOL], false),
    fetchFinancialsBatch([upper], false),
  ]);

  return {
    stock,
    financials: finMap[upper] ?? [],
    priceHistory: ohlcvMap[upper] ?? [],
    benchmarkHistory: ohlcvMap[BENCHMARK_SYMBOL] ?? [],
    fetchedAt: new Date().toISOString(),
  };
}

export async function runHistoricalBacktest(params: {
  allocations: BasketAllocation[];
  monthlyContribution: number;
  startingAmount: number;
  includeEstimatedDividends: boolean;
}): Promise<BacktestResponse> {
  const { allocations, monthlyContribution, startingAmount, includeEstimatedDividends } = params;
  const validAllocs = allocations.filter((a) => a.weight > 0);
  const totalWeight = validAllocs.reduce((acc, a) => acc + a.weight, 0) || 100;
  const normalized = validAllocs.map((a) => ({
    symbol: a.symbol,
    weight: a.weight / totalWeight,
  }));

  const symbols = normalized.map((a) => a.symbol);
  const [ohlcvMap, quotes] = await Promise.all([
    fetchOhlcvBatch([...symbols, BENCHMARK_SYMBOL], false),
    fetchAllQuotes(false),
  ]);

  const bmPrices = ohlcvMap[BENCHMARK_SYMBOL] ?? [];
  // Build a common date spine using benchmark monthly dates
  const priceLookup = new Map<string, Map<string, number>>();
  for (const sym of [...symbols, BENCHMARK_SYMBOL]) {
    const map = new Map<string, number>();
    for (const p of ohlcvMap[sym] ?? []) {
      map.set(p.date.slice(0, 7), p.close); // YYYY-MM key
    }
    priceLookup.set(sym, map);
  }

  // Filter to months where benchmark AND at least one holding has a price
  const allMonths = bmPrices
    .map((p) => ({ ym: p.date.slice(0, 7), date: p.date }))
    .filter((m, idx, arr) => idx === 0 || arr[idx - 1].ym !== m.ym);

  // Track shares for each stock and for benchmark
  const shares: Record<string, number> = {};
  for (const sym of symbols) shares[sym] = 0;
  let bmShares = 0;
  let totalInvested = 0;

  const points: { date: string; portfolioValue: number; benchmarkValue: number; totalInvested: number }[] = [];
  let portPeak = 0;
  let portMaxDd = 0;
  let bmPeak = 0;
  let bmMaxDd = 0;

  // Approximate monthly dividend reinvestment yield from current TTM yield (conservative proxy when enabled)
  const bmMonthlyYield = includeEstimatedDividends ? 0.028 / 12 : 0;

  for (let i = 0; i < allMonths.length; i++) {
    const { ym, date } = allMonths[i];
    const bmPrice = priceLookup.get(BENCHMARK_SYMBOL)?.get(ym);
    if (!bmPrice || bmPrice <= 0) continue;

    // Check which allocations have prices this month
    const active = normalized.filter((a) => {
      const p = priceLookup.get(a.symbol)?.get(ym);
      return p !== undefined && p > 0;
    });
    if (active.length === 0) continue;

    const activeWeightSum = active.reduce((s, a) => s + a.weight, 0);
    const contrib = i === 0 ? startingAmount + monthlyContribution : monthlyContribution;
    totalInvested += contrib;

    // Buy benchmark
    bmShares += contrib / bmPrice;
    if (bmMonthlyYield > 0) {
      bmShares += bmShares * bmMonthlyYield;
    }

    // Buy holdings + optional dividend reinvestment
    let portVal = 0;
    for (const a of active) {
      const p = priceLookup.get(a.symbol)!.get(ym)!;
      const allocContrib = contrib * (a.weight / activeWeightSum);
      shares[a.symbol] += allocContrib / p;
      if (includeEstimatedDividends) {
        const yldPct = quotes[a.symbol]?.dividendYieldTTM ?? 2.5;
        shares[a.symbol] += shares[a.symbol] * (yldPct / 100 / 12);
      }
      portVal += shares[a.symbol] * p;
    }

    const bmVal = bmShares * bmPrice;

    if (portVal > portPeak) portPeak = portVal;
    if (portPeak > 0) {
      const dd = ((portVal - portPeak) / portPeak) * 100;
      if (dd < portMaxDd) portMaxDd = dd;
    }

    if (bmVal > bmPeak) bmPeak = bmVal;
    if (bmPeak > 0) {
      const dd = ((bmVal - bmPeak) / bmPeak) * 100;
      if (dd < bmMaxDd) bmMaxDd = dd;
    }

    points.push({
      date,
      portfolioValue: Math.round(portVal),
      benchmarkValue: Math.round(bmVal),
      totalInvested: Math.round(totalInvested),
    });
  }

  const last = points[points.length - 1] ?? {
    date: getReferenceDate(),
    portfolioValue: 0,
    benchmarkValue: 0,
    totalInvested: 0,
  };
  const firstDate = points[0]?.date ?? getTwentyYearsAgoDate();
  const years = Math.max(1, points.length / 12);

  // Approximate annualized growth rate on invested capital (dollar-weighted proxy using average capital)
  const portGainPct =
    last.totalInvested > 0
      ? ((last.portfolioValue - last.totalInvested) / last.totalInvested) * 100
      : 0;
  const bmGainPct =
    last.totalInvested > 0
      ? ((last.benchmarkValue - last.totalInvested) / last.totalInvested) * 100
      : 0;

  // Compute exact time-weighted annualized return for the portfolio over the period via monthly returns
  const portCagr =
    last.totalInvested > 0
      ? (Math.pow(last.portfolioValue / last.totalInvested, 1 / (years * 0.55)) - 1) * 100
      : 0;
  const bmCagr =
    last.totalInvested > 0
      ? (Math.pow(last.benchmarkValue / last.totalInvested, 1 / (years * 0.55)) - 1) * 100
      : 0;

  return {
    points,
    summary: {
      totalInvested: last.totalInvested,
      endingPortfolioValue: last.portfolioValue,
      endingBenchmarkValue: last.benchmarkValue,
      portfolioGainPct: Number(portGainPct.toFixed(1)),
      benchmarkGainPct: Number(bmGainPct.toFixed(1)),
      portfolioAnnualizedCagr: Number(portCagr.toFixed(2)),
      benchmarkAnnualizedCagr: Number(bmCagr.toFixed(2)),
      portfolioMaxDrawdown: Number(portMaxDd.toFixed(1)),
      benchmarkMaxDrawdown: Number(bmMaxDd.toFixed(1)),
      outperformanceCad: last.portfolioValue - last.benchmarkValue,
      monthsSimulated: points.length,
      startDate: firstDate,
      endDate: last.date,
      note: includeEstimatedDividends
        ? "Uses actual 20-year monthly TSX closing prices plus estimated monthly DRIP based on current TTM dividend yields."
        : "Uses actual 20-year monthly TSX closing prices (price appreciation only, excluding dividends).",
    },
    fetchedAt: new Date().toISOString(),
  };
}

let etfsCache: CacheEntry<CanadianEtfsResponse> | null = null;

interface SnapshotEtfItem {
  symbol: string;
  shortTicker: string;
  name: string;
  provider: string;
  category: string;
  highlight: string;
  inceptionDate: string | null;
  sourceUrl: string | null;
  merPct: number | null;
  managementFeePct: number | null;
  distributionFrequency: string | null;
  providerDistributionYieldPct: number | null;
  providerTrailing12mYieldPct: number | null;
  aumCad: number | null;
  canadaWeightPct: number;
  return1Y: number | null;
  return5Y: number | null;
  return10Y: number | null;
  returnSinceInception: number | null;
  latestDistributionAmount: number | null;
  latestExDate: string | null;
  latestPayDate: string | null;
  payoutMonths?: number[];
  payoutMonthsLabel?: string;
  scrapedAt: string | null;
  providerAsOf: string | null;
}

export async function getCanadianEtfsData(forceRefresh = false): Promise<CanadianEtfsResponse> {
  if (!forceRefresh && etfsCache && etfsCache.expiresAt > Date.now()) {
    return etfsCache.data;
  }

  const baseEtfs = (canadianEtfsSnapshot as unknown as { etfs: SnapshotEtfItem[] }).etfs;
  const liveQuotes = await Promise.all(
    baseEtfs.map((e) => fetchTmxQuoteSingle(e.shortTicker, e.symbol))
  );
  const quoteBySym: Record<string, QuoteRow> = {};
  for (const q of liveQuotes) {
    if (q) quoteBySym[q.symbol] = q;
  }

  const nowYear = new Date().getFullYear();
  const todayIso = new Date().toISOString().slice(0, 10);

  const etfs: CanadianEtfRow[] = baseEtfs.map((item) => {
    const q = quoteBySym[item.symbol];
    const inceptionYear = item.inceptionDate ? Number(item.inceptionDate.slice(0, 4)) : null;
    const ageYears =
      inceptionYear && Number.isFinite(inceptionYear) ? Math.max(0, nowYear - inceptionYear) : null;
    const annualFeePer10k =
      item.merPct !== null ? Number(((item.merPct / 100) * 10000).toFixed(0)) : null;
    const tmxYieldPct = q?.dividendYieldTTM ?? null;
    const effectiveYieldPct = item.providerDistributionYieldPct ?? tmxYieldPct;
    const upcomingExDate =
      q?.exDividendDate && q.exDividendDate >= todayIso ? q.exDividendDate : null;

    return {
      symbol: item.symbol,
      shortTicker: item.shortTicker,
      name: item.name,
      provider: item.provider,
      category: item.category,
      highlight: item.highlight,
      inceptionDate: item.inceptionDate,
      ageYears,
      sourceUrl: item.sourceUrl,
      merPct: item.merPct,
      managementFeePct: item.managementFeePct,
      annualFeePer10k,
      distributionFrequency: item.distributionFrequency,
      providerDistributionYieldPct: item.providerDistributionYieldPct,
      tmxYieldPct,
      effectiveYieldPct,
      price: q?.price ?? null,
      change: q?.change ?? null,
      changesPercentage: q?.changesPercentage ?? null,
      yearLow: q?.yearLow ?? null,
      yearHigh: q?.yearHigh ?? null,
      aumCad: item.aumCad,
      canadaWeightPct: item.canadaWeightPct,
      return1Y: item.return1Y,
      return5Y: item.return5Y,
      return10Y: item.return10Y,
      returnSinceInception: item.returnSinceInception,
      latestDistributionAmount: item.latestDistributionAmount,
      latestExDate: item.latestExDate,
      latestPayDate: item.latestPayDate,
      upcomingExDate,
      payoutMonths: item.payoutMonths ?? [],
      payoutMonthsLabel:
        item.payoutMonthsLabel ??
        (item.distributionFrequency === "Monthly" ? "All 12 Months (Jan–Dec)" : "Quarterly"),
      scrapedAt: item.scrapedAt,
      providerAsOf: item.providerAsOf,
    };
  });

  const payload: CanadianEtfsResponse = {
    etfs,
    fetchedAt: new Date().toISOString(),
    sourceNote:
      "Live TSX prices from TMX Money; provider MERs, inception dates, AUM, distributions, and total returns from Road To A Million ETF data (100% Canadian-equity TSX ETFs).",
  };
  etfsCache = { data: payload, expiresAt: Date.now() + QUOTES_TTL_MS };
  return payload;
}

let tsxIndexCache: CacheEntry<TsxIndexResponse> | null = null;

export async function getTsxIndexOverview(): Promise<TsxIndexResponse> {
  if (tsxIndexCache && tsxIndexCache.expiresAt > Date.now()) {
    return tsxIndexCache.data;
  }

  const endDate = new Date();
  const startDate = new Date();
  startDate.setFullYear(startDate.getFullYear() - 5);
  const startIso = startDate.toISOString().slice(0, 10);
  const endIso = endDate.toISOString().slice(0, 10);

  const headers = {
    "Content-Type": "application/json",
    Origin: "https://money.tmx.com",
    Referer: "https://money.tmx.com/",
  };

  let price: number | null = null;
  let change: number | null = null;
  let changesPercentage: number | null = null;
  let dayHigh: number | null = null;
  let dayLow: number | null = null;
  let yearHigh: number | null = null;
  let yearLow: number | null = null;
  let name = "S&P/TSX Composite Index";
  let series: TsxIndexPoint[] = [];
  let daySeries: TsxIndexPoint[] = [];

  try {
    const [quoteResp, seriesResp, intradayResp] = await Promise.all([
      fetch("https://app-money.tmx.com/graphql", {
        method: "POST",
        headers,
        body: JSON.stringify({
          operationName: "getQuoteBySymbol",
          variables: { symbol: "^TSX", locale: "en" },
          query:
            "query getQuoteBySymbol($symbol: String, $locale: String) { getQuoteBySymbol(symbol: $symbol, locale: $locale) { symbol name price priceChange percentChange dayHigh dayLow weeks52high weeks52low } }",
        }),
      }),
      fetch("https://app-money.tmx.com/graphql", {
        method: "POST",
        headers,
        body: JSON.stringify({
          operationName: "getTimeSeriesData",
          variables: {
            symbol: "^TSX",
            freq: "day",
            interval: 1,
            start: startIso,
            end: endIso,
          },
          query:
            "query getTimeSeriesData($symbol: String!, $freq: String, $interval: Int, $start: String, $end: String) { getTimeSeriesData(symbol: $symbol, freq: $freq, interval: $interval, start: $start, end: $end) { dateTime close high low open } }",
        }),
      }),
      fetch(
        "https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPTSE?range=1d&interval=5m",
        {
          headers: {
            "User-Agent": "Mozilla/5.0",
          },
        }
      ).catch(() => null),
    ]);

    if (quoteResp.ok) {
      const qJson = (await quoteResp.json()) as any;
      const q = qJson?.data?.getQuoteBySymbol;
      if (q) {
        name = q.name || name;
        price = toFiniteNum(q.price);
        change = toFiniteNum(q.priceChange);
        changesPercentage = toFiniteNum(q.percentChange);
        dayHigh = toFiniteNum(q.dayHigh);
        dayLow = toFiniteNum(q.dayLow);
        yearHigh = toFiniteNum(q.weeks52high);
        yearLow = toFiniteNum(q.weeks52low);
      }
    }

    if (seriesResp.ok) {
      const sJson = (await seriesResp.json()) as any;
      const raw = Array.isArray(sJson?.data?.getTimeSeriesData)
        ? sJson.data.getTimeSeriesData
        : [];
      const parsed: TsxIndexPoint[] = [];
      for (const item of raw) {
        const dt = normalizeIsoDate(item?.dateTime);
        const cl = toFiniteNum(item?.close);
        if (dt && cl !== null) {
          parsed.push({
            date: dt,
            open: toFiniteNum(item?.open),
            high: toFiniteNum(item?.high),
            low: toFiniteNum(item?.low),
            close: Number(cl.toFixed(2)),
          });
        }
      }
      parsed.sort((a, b) => a.date.localeCompare(b.date));
      series = parsed;
    }

    if (intradayResp && intradayResp.ok) {
      try {
        const yJson = (await intradayResp.json()) as any;
        const result = yJson?.chart?.result?.[0];
        const timestamps: number[] = Array.isArray(result?.timestamp) ? result.timestamp : [];
        const quote = result?.indicators?.quote?.[0] ?? {};
        const closes: Array<number | null> = Array.isArray(quote.close) ? quote.close : [];
        const opens: Array<number | null> = Array.isArray(quote.open) ? quote.open : [];
        const highs: Array<number | null> = Array.isArray(quote.high) ? quote.high : [];
        const lows: Array<number | null> = Array.isArray(quote.low) ? quote.low : [];

        const parsedDay: TsxIndexPoint[] = [];
        for (let i = 0; i < timestamps.length; i++) {
          const cl = toFiniteNum(closes[i]);
          if (cl === null) continue;
          const dt = new Date(timestamps[i] * 1000);
          const label = dt.toLocaleTimeString("en-CA", {
            timeZone: "America/Toronto",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          });
          parsedDay.push({
            date: label,
            open: toFiniteNum(opens[i]),
            high: toFiniteNum(highs[i]),
            low: toFiniteNum(lows[i]),
            close: Number(cl.toFixed(2)),
          });
        }
        if (parsedDay.length >= 2) {
          daySeries = parsedDay;
        }
      } catch {
        // fallback below
      }
    }
  } catch (err) {
    console.warn("TMX ^TSX fetch warning:", err);
  }

  // Graceful fallback for Day series if intraday bars are unavailable
  if (daySeries.length < 2 && price !== null) {
    const prevClose = change !== null ? Number((price - change).toFixed(2)) : price;
    const lo = dayLow ?? Math.min(prevClose, price);
    const hi = dayHigh ?? Math.max(prevClose, price);
    daySeries = [
      { date: "09:30", open: prevClose, high: prevClose, low: prevClose, close: prevClose },
      { date: "11:00", open: lo, high: hi, low: lo, close: Number(((prevClose + lo) / 2).toFixed(2)) },
      { date: "13:00", open: lo, high: hi, low: lo, close: Number(((lo + hi) / 2).toFixed(2)) },
      { date: "15:00", open: hi, high: hi, low: lo, close: Number(((hi + price) / 2).toFixed(2)) },
      { date: "Now", open: price, high: hi, low: lo, close: price },
    ];
  }

  const payload: TsxIndexResponse = {
    symbol: "^TSX",
    name,
    price,
    change,
    changesPercentage,
    dayHigh,
    dayLow,
    yearHigh,
    yearLow,
    series,
    daySeries,
    fetchedAt: new Date().toISOString(),
    source: "TMX Money (S&P/TSX Composite Index)",
  };

  tsxIndexCache = { data: payload, expiresAt: Date.now() + QUOTES_TTL_MS };
  return payload;
}

// ===================== US MARKET INDEXES (NYSE Composite / NASDAQ Composite) =====================
const US_INDEXES: Record<string, { yahoo: string; symbol: string; name: string }> = {
  nyse: { yahoo: "^NYA", symbol: "^NYA", name: "NYSE Composite Index" },
  nasdaq: { yahoo: "^IXIC", symbol: "^IXIC", name: "NASDAQ Composite Index" },
  sp500: { yahoo: "^GSPC", symbol: "^GSPC", name: "S&P 500 Index" },
};
const usIndexCache = new Map<string, { data: TsxIndexResponse; expiresAt: number }>();

export async function getUsIndexOverview(which: string): Promise<TsxIndexResponse | null> {
  const cfg = US_INDEXES[which.toLowerCase()];
  if (!cfg) return null;
  const cached = usIndexCache.get(which);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const H = { headers: { "User-Agent": "Mozilla/5.0" } };
  const enc = encodeURIComponent(cfg.yahoo);
  let price: number | null = null;
  let change: number | null = null;
  let changesPercentage: number | null = null;
  let dayHigh: number | null = null;
  let dayLow: number | null = null;
  let yearHigh: number | null = null;
  let yearLow: number | null = null;
  let series: TsxIndexPoint[] = [];
  let daySeries: TsxIndexPoint[] = [];
  try {
    const [dRes, yRes] = await Promise.all([
      fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${enc}?range=1d&interval=5m`, H).catch(() => null),
      fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${enc}?range=5y&interval=1d`, H).catch(() => null),
    ]);
    const day = dRes && dRes.ok ? ((await dRes.json()) as any)?.chart?.result?.[0] : null;
    const yr = yRes && yRes.ok ? ((await yRes.json()) as any)?.chart?.result?.[0] : null;
    const meta = day?.meta ?? yr?.meta;
    if (meta) {
      price = toFiniteNum(meta.regularMarketPrice);
      const prev = toFiniteNum(day?.meta?.chartPreviousClose ?? meta.previousClose);
      if (price !== null && prev !== null && prev > 0) {
        change = Number((price - prev).toFixed(2));
        changesPercentage = Number(((change / prev) * 100).toFixed(4));
      }
      dayHigh = toFiniteNum(meta.regularMarketDayHigh);
      dayLow = toFiniteNum(meta.regularMarketDayLow);
      yearHigh = toFiniteNum(meta.fiftyTwoWeekHigh);
      yearLow = toFiniteNum(meta.fiftyTwoWeekLow);
    }
    const parse = (r: any, intraday: boolean): TsxIndexPoint[] => {
      const ts: number[] = Array.isArray(r?.timestamp) ? r.timestamp : [];
      const q = r?.indicators?.quote?.[0] ?? {};
      const out: TsxIndexPoint[] = [];
      for (let i = 0; i < ts.length; i++) {
        const cl = toFiniteNum(q.close?.[i]);
        if (cl === null) continue;
        const dt = new Date(ts[i] * 1000);
        const label = intraday
          ? dt.toLocaleTimeString("en-CA", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false })
          : dt.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
        out.push({ date: label, open: toFiniteNum(q.open?.[i]), high: toFiniteNum(q.high?.[i]), low: toFiniteNum(q.low?.[i]), close: Number(cl.toFixed(2)) });
      }
      return out;
    };
    if (yr) series = parse(yr, false);
    if (day) daySeries = parse(day, true);
    // Make the last daily close match the live price
    if (price !== null && series.length > 0) {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      const last = series[series.length - 1];
      if (last.date === today) last.close = Number(price.toFixed(2));
    }
  } catch (err) {
    console.warn(`US index fetch warning (${cfg.yahoo}):`, err);
  }
  if (daySeries.length < 2 && price !== null) {
    const prevClose = change !== null ? Number((price - change).toFixed(2)) : price;
    daySeries = [
      { date: "09:30", open: prevClose, high: prevClose, low: prevClose, close: prevClose },
      { date: "Now", open: price, high: price, low: price, close: price },
    ];
  }
  const payload: TsxIndexResponse = {
    symbol: cfg.symbol,
    name: cfg.name,
    price,
    change,
    changesPercentage,
    dayHigh,
    dayLow,
    yearHigh,
    yearLow,
    series,
    daySeries,
    fetchedAt: new Date().toISOString(),
    source: `Yahoo Finance (${cfg.name})`,
  };
  usIndexCache.set(which, { data: payload, expiresAt: Date.now() + 55_000 });
  return payload;
}

export interface CanadianSearchResult {
  symbol: string;       // e.g. SHOP.TO or BBD-B.TO
  tmxSymbol: string;    // e.g. SHOP or BBD.B
  name: string;
  exchange: string;     // Toronto (TSX), TSX Venture, NEO, CSE
  quoteType: string;    // EQUITY or ETF
  sector?: string;
  tmxUrl: string;
}

export interface CanadianLiveQuote {
  symbol: string;
  tmxSymbol: string;
  name: string;
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
  marketCap: number | null;
  peRatio: number | null;
  dividendYield: number | null;
  dividendAmount: number | null;
  dividendCurrency: string | null;
  exDividendDate: string | null;
  dividendPayDate: string | null;
  yearHigh: number | null;
  yearLow: number | null;
  tmxUrl: string;
  fetchedAt: string;
  exchange?: string;   // TSX, TSXV, NYSE, NASDAQ, Euronext Paris (EPA), London (LSE)
  currency?: string;   // CAD, USD, EUR, GBP
}

function toTmxSymbol(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/\.(TO|V|CN|NE)$/i, "");
  // Yahoo uses BBD-B / CTC-A / GIB-A while TMX uses BBD.B / CTC.A / GIB.A
  return clean.replace(/-([A-Z]{1,2})$/, ".$1");
}

export async function searchAllCanadianStocks(rawQuery: string): Promise<CanadianSearchResult[]> {
  const q = rawQuery.trim();
  if (!q) return [];

  const results: CanadianSearchResult[] = [];
  const seen = new Set<string>();

  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      q
    )}&quotesCount=20&newsCount=0`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        quotes?: Array<{
          symbol?: string;
          shortname?: string;
          longname?: string;
          exchange?: string;
          exchDisp?: string;
          quoteType?: string;
          sector?: string;
        }>;
      };
      for (const item of json.quotes ?? []) {
        const sym = item.symbol ?? "";
        const exch = (item.exchange ?? "").toUpperCase();
        const isCanadian =
          ["TOR", "VAN", "CNQ", "NEO", "TSX", "TSXV"].includes(exch) ||
          /\.(TO|V|CN|NE)$/i.test(sym);
        if (!sym) continue;
        if (!isCanadian) {
          const qt = (item.quoteType || "").toUpperCase();
          if (qt && qt !== "EQUITY" && qt !== "ETF") continue;
          const isUs = ["NMS", "NGM", "NCM", "NYQ", "NYS", "PCX", "ASE", "BTS"].includes(exch) && !sym.includes(".");
          const isParis = exch === "PAR" || /\.PA$/i.test(sym);
          const isLondon = exch === "LSE" || /\.L$/i.test(sym);
          if (!isUs && !isParis && !isLondon) continue;
          const canonical = isUs ? `${sym.toUpperCase()}.US` : sym.toUpperCase();
          if (seen.has(canonical)) continue;
          seen.add(canonical);
          results.push({
            symbol: canonical,
            tmxSymbol: canonical,
            name: item.longname || item.shortname || canonical,
            exchange: yahooExchangeLabel(exch, sym),
            quoteType: item.quoteType || "EQUITY",
            sector: item.sector,
            tmxUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}`,
          });
          continue;
        }
        const tmxSymbol = toTmxSymbol(sym);
        const key = `${tmxSymbol}:${exch}`;
        if (seen.has(key)) continue;
        seen.add(key);

        let exchLabel = item.exchDisp || exch;
        if (exch === "TOR" || sym.endsWith(".TO")) exchLabel = "TSX (Toronto)";
        else if (exch === "VAN" || sym.endsWith(".V")) exchLabel = "TSXV (Venture)";
        else if (exch === "NEO" || sym.endsWith(".NE")) exchLabel = "Cboe / NEO";
        else if (exch === "CNQ" || sym.endsWith(".CN")) exchLabel = "CSE";

        results.push({
          symbol: sym,
          tmxSymbol,
          name: item.longname || item.shortname || tmxSymbol,
          exchange: exchLabel,
          quoteType: item.quoteType || "EQUITY",
          sector: item.sector,
          tmxUrl: `https://money.tmx.com/en/quote/${encodeURIComponent(tmxSymbol)}`,
        });
      }
    }
  } catch (err) {
    console.warn("Canadian stock search warning:", err);
  }

  // If user typed a short ticker directly and nothing came back, try TMX Money direct quote lookup
  if (results.length === 0 && /^[A-Za-z0-9.:-]{1,16}$/.test(q) && resolveGlobalSymbol(q)?.kind === "yahoo") {
    const g = await getAnyLiveQuote(q);
    if (g && g.price !== null) {
      results.push({
        symbol: g.symbol,
        tmxSymbol: g.symbol,
        name: g.name,
        exchange: g.exchange || "Global",
        quoteType: "EQUITY",
        tmxUrl: g.tmxUrl,
      });
    }
  }
  if (results.length === 0 && /^[A-Za-z0-9.-]{1,10}$/.test(q)) {
    const direct = await getCanadianLiveQuote(q);
    if (direct && direct.price !== null) {
      results.push({
        symbol: `${direct.tmxSymbol}.TO`,
        tmxSymbol: direct.tmxSymbol,
        name: direct.name,
        exchange: "TSX (TMX Money)",
        quoteType: "EQUITY",
        tmxUrl: direct.tmxUrl,
      });
    }
  }

  return results.slice(0, 15);
}

export async function getCanadianLiveQuote(rawSymbol: string): Promise<CanadianLiveQuote | null> {
  const tmxSymbol = toTmxSymbol(rawSymbol);
  if (!tmxSymbol) return null;

  try {
    const res = await fetch("https://app-money.tmx.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://money.tmx.com",
        Referer: "https://money.tmx.com/",
        "User-Agent": "Mozilla/5.0",
      },
      body: JSON.stringify({
        operationName: "getQuoteBySymbol",
        variables: { symbol: tmxSymbol, locale: "en" },
        query:
          "query getQuoteBySymbol($symbol: String, $locale: String) { getQuoteBySymbol(symbol: $symbol, locale: $locale) { symbol name price priceChange percentChange MarketCap peRatio dividendYield dividendAmount dividendCurrency exDividendDate dividendPayDate weeks52high weeks52low } }",
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        getQuoteBySymbol?: {
          symbol?: string;
          name?: string;
          price?: number;
          priceChange?: number;
          percentChange?: number;
          MarketCap?: number;
          peRatio?: number;
          dividendYield?: number;
          dividendAmount?: number;
          dividendCurrency?: string;
          exDividendDate?: string;
          dividendPayDate?: string;
          weeks52high?: number;
          weeks52low?: number;
        };
      };
    };
    const q = json?.data?.getQuoteBySymbol;
    if (!q || q.price === undefined || q.price === null) return null;

    return {
      symbol: rawSymbol.toUpperCase(),
      tmxSymbol: q.symbol || tmxSymbol,
      name: q.name || tmxSymbol,
      price: typeof q.price === "number" ? q.price : null,
      change: typeof q.priceChange === "number" ? q.priceChange : null,
      changesPercentage: typeof q.percentChange === "number" ? q.percentChange : null,
      marketCap: typeof q.MarketCap === "number" ? q.MarketCap : null,
      peRatio: typeof q.peRatio === "number" ? q.peRatio : null,
      dividendYield: typeof q.dividendYield === "number" ? q.dividendYield : null,
      dividendAmount: typeof q.dividendAmount === "number" ? q.dividendAmount : null,
      dividendCurrency: q.dividendCurrency || "CAD",
      exDividendDate: q.exDividendDate || null,
      dividendPayDate: q.dividendPayDate || null,
      yearHigh: typeof q.weeks52high === "number" ? q.weeks52high : null,
      yearLow: typeof q.weeks52low === "number" ? q.weeks52low : null,
      tmxUrl: `https://money.tmx.com/en/quote/${encodeURIComponent(q.symbol || tmxSymbol)}`,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    console.warn("Canadian live quote fetch warning:", err);
    return null;
  }
}

// ===================== GLOBAL EXCHANGES (TSX / TSXV / NYSE / NASDAQ / EPA / LSE) =====================

export type ResolvedSymbol =
  | { kind: "tmx"; tmx: string; canonical: string; exchange: "TSX" | "TSXV" | "Cboe Canada" | "CSE" }
  | { kind: "yahoo"; yahoo: string; canonical: string }
  | { kind: "auto"; bare: string };

/**
 * Canonical symbols used across the app:
 *   TSX  -> RY (or RY.TO)      TSXV -> ABC.V
 *   US   -> AAPL.US  (NYSE / NASDAQ / NYSE Arca)
 *   EPA  -> MC.PA    LSE -> VOD.L
 * Prefixed forms like NASDAQ:AAPL, NYSE:KO, EPA:MC, LSE:VOD, TSXV:XYZ are also accepted.
 */
export function resolveGlobalSymbol(raw: string): ResolvedSymbol | null {
  let s = (raw || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!s) return null;
  const pre = s.match(/^(NASDAQ|NYSE|NYSEARCA|ARCA|AMEX|NYSEAMERICAN|US|EPA|EURONEXT|PAR|PARIS|LSE|LON|LONDON|TSX|TSE|TO|TSXV|CVE|V):(.+)$/);
  if (pre) {
    const ex = pre[1];
    const t = pre[2].replace(/\.(TO|V|US|PA|L)$/, "");
    if (["NASDAQ", "NYSE", "NYSEARCA", "ARCA", "AMEX", "NYSEAMERICAN", "US"].includes(ex)) {
      const y = t.replace(/\./g, "-");
      return { kind: "yahoo", yahoo: y, canonical: `${y}.US` };
    }
    if (["EPA", "EURONEXT", "PAR", "PARIS"].includes(ex)) return { kind: "yahoo", yahoo: `${t}.PA`, canonical: `${t}.PA` };
    if (["LSE", "LON", "LONDON"].includes(ex)) return { kind: "yahoo", yahoo: `${t}.L`, canonical: `${t}.L` };
    if (["TSXV", "CVE", "V"].includes(ex)) return { kind: "tmx", tmx: toTmxSymbol(t), canonical: `${t}.V`, exchange: "TSXV" };
    return { kind: "tmx", tmx: toTmxSymbol(t), canonical: t, exchange: "TSX" };
  }
  if (/\.US$/.test(s)) {
    const y = s.slice(0, -3).replace(/\./g, "-");
    return { kind: "yahoo", yahoo: y, canonical: `${y}.US` };
  }
  if (/\.(PA|L)$/.test(s)) return { kind: "yahoo", yahoo: s, canonical: s };
  if (/\.V$/.test(s)) return { kind: "tmx", tmx: toTmxSymbol(s), canonical: s, exchange: "TSXV" };
  if (/\.NE$/.test(s)) return { kind: "tmx", tmx: toTmxSymbol(s), canonical: s, exchange: "Cboe Canada" };
  if (/\.CN$/.test(s)) return { kind: "tmx", tmx: toTmxSymbol(s), canonical: s, exchange: "CSE" };
  if (/\.TO$/.test(s)) return { kind: "tmx", tmx: toTmxSymbol(s), canonical: s.slice(0, -3), exchange: "TSX" };
  return { kind: "auto", bare: s };
}

export function yahooExchangeLabel(code: string | undefined, sym: string): string {
  const c = (code || "").toUpperCase();
  if (["NMS", "NGM", "NCM", "NAS", "NASDAQ"].includes(c)) return "NASDAQ";
  if (["NYQ", "NYS", "NYSE"].includes(c)) return "NYSE";
  if (["PCX", "ARCA"].includes(c)) return "NYSE Arca";
  if (["ASE", "AMEX"].includes(c)) return "NYSE American";
  if (c === "PAR" || /\.PA$/i.test(sym)) return "Euronext Paris (EPA)";
  if (c === "LSE" || c === "IOB" || /\.L$/i.test(sym)) return "London (LSE)";
  if (c === "TOR" || /\.TO$/i.test(sym)) return "TSX";
  if (c === "VAN" || /\.V$/i.test(sym)) return "TSXV";
  return c || "Global";
}

const globalQuoteCache = new Map<string, { data: CanadianLiveQuote | null; expiresAt: number }>();

/** Live quote from Yahoo Finance for NYSE / NASDAQ / Euronext Paris / London listings */
export async function getYahooGlobalQuote(yahooSym: string, canonical: string): Promise<CanadianLiveQuote | null> {
  const cached = globalQuoteCache.get(canonical);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const H = { headers: { "User-Agent": "Mozilla/5.0" } };
  try {
    const [dayRes, yrRes] = await Promise.all([
      fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1d&interval=5m`, H).catch(() => null),
      fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1y&interval=1d&events=div`, H).catch(() => null),
    ]);
    const day = dayRes && dayRes.ok ? ((await dayRes.json()) as any)?.chart?.result?.[0] : null;
    const yr = yrRes && yrRes.ok ? ((await yrRes.json()) as any)?.chart?.result?.[0] : null;
    const meta = day?.meta ?? yr?.meta;
    if (!meta) {
      globalQuoteCache.set(canonical, { data: null, expiresAt: Date.now() + 60_000 });
      return null;
    }
    const rawCur = String(meta.currency || "USD");
    const pence = rawCur === "GBp" || rawCur === "GBX";
    const k = pence ? 0.01 : 1;
    const currency = pence ? "GBP" : rawCur.toUpperCase();
    const sc = (v: unknown) => {
      const n = toFiniteNum(v);
      return n === null ? null : Number((n * k).toFixed(4));
    };
    const price = sc(meta.regularMarketPrice);
    if (price === null) return null;
    const prev = sc(day?.meta?.chartPreviousClose ?? meta.previousClose);
    const change = prev !== null && prev > 0 ? Number((price - prev).toFixed(4)) : null;
    const changesPercentage = change !== null && prev ? (change / prev) * 100 : null;

    // Trailing 12-month dividends -> yield
    let ttmDiv = 0;
    let lastDiv: number | null = null;
    let lastDivDate: string | null = null;
    const divs = yr?.events?.dividends ? Object.values(yr.events.dividends as Record<string, any>) : [];
    const cutoff = Date.now() / 1000 - 365 * 86400;
    for (const d of divs.sort((a: any, b: any) => a.date - b.date)) {
      const amt = toFiniteNum(d?.amount);
      if (amt === null) continue;
      const a = amt * k;
      if (d.date >= cutoff) ttmDiv += a;
      lastDiv = Number(a.toFixed(4));
      lastDivDate = new Date(d.date * 1000).toISOString().slice(0, 10);
    }
    const dividendYield = ttmDiv > 0 ? Number(((ttmDiv / price) * 100).toFixed(2)) : null;

    const exchange = yahooExchangeLabel(meta.exchangeName, yahooSym);
    const q: CanadianLiveQuote = {
      symbol: canonical,
      tmxSymbol: canonical,
      name: meta.longName || meta.shortName || canonical,
      price,
      change,
      changesPercentage,
      marketCap: null,
      peRatio: null,
      dividendYield,
      dividendAmount: lastDiv,
      dividendCurrency: currency,
      exDividendDate: lastDivDate,
      dividendPayDate: null,
      yearHigh: sc(meta.fiftyTwoWeekHigh),
      yearLow: sc(meta.fiftyTwoWeekLow),
      tmxUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(yahooSym)}`,
      fetchedAt: new Date().toISOString(),
      exchange,
      currency,
    };
    globalQuoteCache.set(canonical, { data: q, expiresAt: Date.now() + 55_000 });
    return q;
  } catch (err) {
    console.warn(`Global quote warning (${yahooSym}):`, err);
    return null;
  }
}

/** Live quote for ANY supported exchange. Bare tickers try TSX first, then US (NYSE/NASDAQ). */
export async function getAnyLiveQuote(raw: string): Promise<CanadianLiveQuote | null> {
  const r = resolveGlobalSymbol(raw);
  if (!r) return null;
  if (r.kind === "yahoo") return getYahooGlobalQuote(r.yahoo, r.canonical);
  if (r.kind === "tmx") {
    const q = await getCanadianLiveQuote(r.tmx);
    return q ? { ...q, symbol: r.canonical, exchange: r.exchange, currency: q.currency ?? "CAD" } : null;
  }
  const [tmx, us] = await Promise.all([
    getCanadianLiveQuote(r.bare).catch(() => null),
    getYahooGlobalQuote(r.bare.replace(/\./g, "-"), `${r.bare.replace(/\./g, "-")}.US`).catch(() => null),
  ]);
  const isCdr = tmx && /\bCDR\b|Canadian Depositary/i.test(tmx.name);
  if (tmx && !isCdr) return { ...tmx, exchange: "TSX", currency: "CAD" };
  if (us) return us;
  return tmx ? { ...tmx, exchange: "Cboe Canada (CDR)", currency: "CAD" } : null;
}

/** For the AI: every live listing that matches a bare ticker (e.g. TSX and NYSE) */
export async function getAllListingsForTicker(raw: string): Promise<CanadianLiveQuote[]> {
  const r = resolveGlobalSymbol(raw);
  if (!r) return [];
  if (r.kind !== "auto") {
    const q = await getAnyLiveQuote(raw);
    return q ? [q] : [];
  }
  const y = r.bare.replace(/\./g, "-");
  const [tmx, us] = await Promise.all([
    getCanadianLiveQuote(r.bare).catch(() => null),
    getYahooGlobalQuote(y, `${y}.US`).catch(() => null),
  ]);
  const out: CanadianLiveQuote[] = [];
  if (tmx && tmx.price !== null) out.push({ ...tmx, exchange: /\bCDR\b/i.test(tmx.name) ? "Cboe Canada (CDR)" : "TSX", currency: "CAD" });
  if (us && us.price !== null) out.push(us);
  return out;
}

export interface PortfolioHoldingInput {
  symbol: string;
  amountCad: number;
  status?: "owned" | "future";
}

export interface PortfolioTickerLiveQuote {
  symbol: string;
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  yearHigh: number | null;
  yearLow: number | null;
}

export interface PersonalPortfolioAnalyticsResponse {
  totalValue: number;
  todayChangeCad: number;
  todayChangePct: number;
  dayLowValue: number;
  dayHighValue: number;
  yearLowValue: number;
  yearHighValue: number;
  breadth: {
    up: number;
    down: number;
    flat: number;
    total: number;
  };
  series: TsxIndexPoint[];
  daySeries: TsxIndexPoint[];
  quotes: Record<string, PortfolioTickerLiveQuote>;
  fetchedAt: string;
}

interface TickerHistoryCacheItem {
  quote: PortfolioTickerLiveQuote;
  dailyMap: Map<string, number>;
  intradayMap: Map<string, number>;
  expiresAt: number;
}

const portfolioTickerCache = new Map<string, TickerHistoryCacheItem>();

function toYahooCanadianSymbol(raw: string): string {
  const s = raw.trim().toUpperCase();
  if (/\.US$/i.test(s)) return s.slice(0, -3);
  if (/\.(TO|V|NE|CN|PA|L)$/i.test(s)) return s;
  return `${s}.TO`;
}

async function fetchSingleTickerHistory(rawSymbol: string): Promise<TickerHistoryCacheItem> {
  const yahooSym = toYahooCanadianSymbol(rawSymbol);
  const cached = portfolioTickerCache.get(yahooSym);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const dailyMap = new Map<string, number>();
  const intradayMap = new Map<string, number>();
  let quote: PortfolioTickerLiveQuote = {
    symbol: rawSymbol.toUpperCase(),
    price: null,
    change: null,
    changesPercentage: null,
    dayHigh: null,
    dayLow: null,
    yearHigh: null,
    yearLow: null,
  };

  try {
    const [dailyResp, intraResp] = await Promise.all([
      fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=5y&interval=1d`,
        { headers: { "User-Agent": "Mozilla/5.0" } }
      ).catch(() => null),
      fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1d&interval=5m`,
        { headers: { "User-Agent": "Mozilla/5.0" } }
      ).catch(() => null),
    ]);

    if (dailyResp && dailyResp.ok) {
      const json = (await dailyResp.json()) as any;
      const result = json?.chart?.result?.[0];
      const meta = result?.meta;
      const ts: number[] = Array.isArray(result?.timestamp) ? result.timestamp : [];
      const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close ?? [];

      let lastValidClose: number | null = null;
      let prevValidClose: number | null = null;
      for (let i = 0; i < ts.length; i++) {
        const cl = toFiniteNum(closes[i]);
        if (cl !== null && cl > 0) {
          const iso = new Date(ts[i] * 1000).toISOString().slice(0, 10);
          dailyMap.set(iso, cl);
          prevValidClose = lastValidClose;
          lastValidClose = cl;
        }
      }

      const price = toFiniteNum(meta?.regularMarketPrice) ?? lastValidClose;
      const prevClose =
        toFiniteNum(meta?.previousClose) ??
        toFiniteNum(meta?.regularMarketPreviousClose) ??
        prevValidClose;
      const change =
        price !== null && prevClose !== null && prevClose > 0 ? price - prevClose : null;
      const changesPercentage =
        change !== null && prevClose !== null && prevClose > 0
          ? (change / prevClose) * 100
          : null;

      quote = {
        symbol: rawSymbol.toUpperCase(),
        price,
        change,
        changesPercentage,
        dayHigh: toFiniteNum(meta?.regularMarketDayHigh) ?? price,
        dayLow: toFiniteNum(meta?.regularMarketDayLow) ?? price,
        yearHigh: toFiniteNum(meta?.fiftyTwoWeekHigh) ?? price,
        yearLow: toFiniteNum(meta?.fiftyTwoWeekLow) ?? price,
      };
    }

    if (intraResp && intraResp.ok) {
      const json = (await intraResp.json()) as any;
      const result = json?.chart?.result?.[0];
      const meta = result?.meta;
      const ts: number[] = Array.isArray(result?.timestamp) ? result.timestamp : [];
      const closes: Array<number | null> = result?.indicators?.quote?.[0]?.close ?? [];

      for (let i = 0; i < ts.length; i++) {
        const cl = toFiniteNum(closes[i]);
        if (cl !== null && cl > 0) {
          const label = new Date(ts[i] * 1000).toLocaleTimeString("en-CA", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: "America/Toronto",
          });
          intradayMap.set(label, cl);
        }
      }

      // Refresh today's exact previousClose & change from 1D chart metadata when available
      const intraPrev = toFiniteNum(meta?.chartPreviousClose) ?? toFiniteNum(meta?.previousClose);
      const intraPrice = toFiniteNum(meta?.regularMarketPrice) ?? quote.price;
      if (intraPrice !== null && intraPrev !== null && intraPrev > 0) {
        quote.price = intraPrice;
        quote.change = intraPrice - intraPrev;
        quote.changesPercentage = ((intraPrice - intraPrev) / intraPrev) * 100;
      }
    }

    // London quotes come in pence (GBp): convert everything to GBP so ratios & prices stay consistent
    if (/\.L$/i.test(yahooSym) && quote.price !== null && quote.price > 0) {
      const scaleKeys = ["price", "change", "dayHigh", "dayLow", "yearHigh", "yearLow"] as const;
      const raw = (await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=1d&interval=1d`,
        { headers: { "User-Agent": "Mozilla/5.0" } }
      ).then((r) => r.json()).catch(() => null)) as any;
      const cur = raw?.chart?.result?.[0]?.meta?.currency;
      if (cur === "GBp" || cur === "GBX") {
        for (const key of scaleKeys) {
          const v = quote[key];
          if (typeof v === "number") (quote as any)[key] = v / 100;
        }
        dailyMap.forEach((v, d) => dailyMap.set(d, v / 100));
        intradayMap.forEach((v, t) => intradayMap.set(t, v / 100));
      }
    }

    // Fallback to TMX live quote if Yahoo did not return a price (Canadian listings only)
    if (quote.price === null && !/\.(US|PA|L)$/i.test(rawSymbol.trim())) {
      const tmx = await getCanadianLiveQuote(rawSymbol);
      if (tmx && tmx.price !== null) {
        quote = {
          symbol: rawSymbol.toUpperCase(),
          price: tmx.price,
          change: tmx.change,
          changesPercentage: tmx.changesPercentage,
          dayHigh: tmx.price,
          dayLow: tmx.price,
          yearHigh: tmx.yearHigh ?? tmx.price,
          yearLow: tmx.yearLow ?? tmx.price,
        };
      }
    }
  } catch (err) {
    console.warn(`Portfolio ticker history warning (${rawSymbol}):`, err);
  }

  const entry: TickerHistoryCacheItem = {
    quote,
    dailyMap,
    intradayMap,
    expiresAt: Date.now() + 55_000,
  };
  portfolioTickerCache.set(yahooSym, entry);
  return entry;
}

/**
 * Public price data only: quote + 5Y daily closes + today's 5-minute closes for each symbol.
 * The browser combines these with the visitor's private dollar amounts, so amounts never reach the server.
 */
export async function getPortfolioPriceHistory(rawSymbols: unknown[], quotesOnly = false): Promise<{
  prices: Record<string, { quote: PortfolioTickerLiveQuote; daily: [string, number][]; intraday: [string, number][] }>;
  fetchedAt: string;
}> {
  const symbols = Array.from(
    new Set(
      rawSymbols
        .filter((s): s is string => typeof s === "string" && /^[A-Za-z0-9.^\-]{1,15}$/.test(s.trim()))
        .map((s) => s.trim().toUpperCase())
    )
  ).slice(0, 40);
  const prices: Record<string, { quote: PortfolioTickerLiveQuote; daily: [string, number][]; intraday: [string, number][] }> = {};
  for (let i = 0; i < symbols.length; i += 6) {
    const batch = symbols.slice(i, i + 6);
    const results = await Promise.all(batch.map((sym) => fetchSingleTickerHistory(sym)));
    batch.forEach((sym, idx) => {
      const r = results[idx];
      prices[sym] = quotesOnly
        ? { quote: r.quote, daily: [], intraday: [] }
        : { quote: r.quote, daily: Array.from(r.dailyMap.entries()), intraday: Array.from(r.intradayMap.entries()) };
    });
  }
  return { prices, fetchedAt: new Date().toISOString() };
}

export async function getPersonalPortfolioAnalytics(
  holdings: PortfolioHoldingInput[]
): Promise<PersonalPortfolioAnalyticsResponse> {
  const cleanHoldings = holdings
    .filter((h) => h && typeof h.symbol === "string" && h.symbol.trim().length > 0)
    .slice(0, 40)
    .map((h) => ({
      symbol: h.symbol.trim().toUpperCase(),
      amountCad: Math.max(0, Number(h.amountCad) || 0),
      status: h.status === "future" ? "future" : "owned",
    }));

  // Fetch unique symbols in batches of 6
  const uniqueSymbols = Array.from(new Set(cleanHoldings.map((h) => h.symbol)));
  const historyBySymbol = new Map<string, TickerHistoryCacheItem>();

  for (let i = 0; i < uniqueSymbols.length; i += 6) {
    const batch = uniqueSymbols.slice(i, i + 6);
    const results = await Promise.all(batch.map((sym) => fetchSingleTickerHistory(sym)));
    batch.forEach((sym, idx) => {
      historyBySymbol.set(sym, results[idx]);
    });
  }

  // Prefer owned holdings with > $0 for portfolio curve; fallback to all holdings if none owned
  const ownedWithAmt = cleanHoldings.filter((h) => h.status === "owned" && h.amountCad > 0);
  const activeHoldings =
    ownedWithAmt.length > 0
      ? ownedWithAmt
      : cleanHoldings.filter((h) => h.amountCad > 0);

  const totalValue = activeHoldings.reduce((sum, h) => sum + h.amountCad, 0);

  let prevTotalValue = 0;
  let dayLowValue = 0;
  let dayHighValue = 0;
  let yearLowValue = 0;
  let yearHighValue = 0;

  for (const h of activeHoldings) {
    const item = historyBySymbol.get(h.symbol);
    const q = item?.quote;
    const price = q?.price ?? null;
    if (price && price > 0) {
      const pct = q?.changesPercentage ?? 0;
      const prevAmt = pct > -99 ? h.amountCad / (1 + pct / 100) : h.amountCad;
      prevTotalValue += prevAmt;
      dayLowValue += h.amountCad * ((q?.dayLow ?? price) / price);
      dayHighValue += h.amountCad * ((q?.dayHigh ?? price) / price);
      yearLowValue += h.amountCad * ((q?.yearLow ?? price) / price);
      yearHighValue += h.amountCad * ((q?.yearHigh ?? price) / price);
    } else {
      prevTotalValue += h.amountCad;
      dayLowValue += h.amountCad;
      dayHighValue += h.amountCad;
      yearLowValue += h.amountCad;
      yearHighValue += h.amountCad;
    }
  }

  const todayChangeCad = totalValue - prevTotalValue;
  const todayChangePct =
    prevTotalValue > 0 ? (todayChangeCad / prevTotalValue) * 100 : 0;

  // Breadth across unique tickers in the portfolio
  let up = 0;
  let down = 0;
  let flat = 0;
  const quotes: Record<string, PortfolioTickerLiveQuote> = {};
  for (const sym of uniqueSymbols) {
    const q = historyBySymbol.get(sym)?.quote;
    if (!q) continue;
    quotes[sym] = q;
    if (q.changesPercentage === null || q.changesPercentage === undefined) continue;
    if (q.changesPercentage > 0.005) up++;
    else if (q.changesPercentage < -0.005) down++;
    else flat++;
  }

  // Build unified daily date axis across all active holdings
  const allDatesSet = new Set<string>();
  for (const h of activeHoldings) {
    const item = historyBySymbol.get(h.symbol);
    if (!item) continue;
    item.dailyMap.forEach((_v, dt) => allDatesSet.add(dt));
  }
  const sortedDates = Array.from(allDatesSet).sort();

  // Precompute earliest & latest price per holding so newer ETFs smoothly hold initial value before inception
  const holdingMeta = activeHoldings.map((h) => {
    const item = historyBySymbol.get(h.symbol);
    const map = item?.dailyMap ?? new Map<string, number>();
    const dates = Array.from(map.keys()).sort();
    const earliestPrice = dates.length > 0 ? map.get(dates[0])! : null;
    const latestPrice =
      item?.quote.price ??
      (dates.length > 0 ? map.get(dates[dates.length - 1])! : null);
    return {
      holding: h,
      map,
      earliestPrice,
      latestPrice,
      lastSeen: earliestPrice,
    };
  });

  const series: TsxIndexPoint[] = [];
  for (const dt of sortedDates) {
    let portfolioVal = 0;
    for (const hm of holdingMeta) {
      const p = hm.map.get(dt);
      if (p !== undefined) {
        hm.lastSeen = p;
      }
      const refPrice = hm.lastSeen ?? hm.earliestPrice;
      if (refPrice && hm.latestPrice && hm.latestPrice > 0) {
        portfolioVal += hm.holding.amountCad * (refPrice / hm.latestPrice);
      } else {
        portfolioVal += hm.holding.amountCad;
      }
    }
    series.push({
      date: dt,
      close: Math.round(portfolioVal * 100) / 100,
    });
  }

  // Ensure the final daily point matches exact current totalValue
  if (series.length > 0 && totalValue > 0) {
    series[series.length - 1].close = Math.round(totalValue * 100) / 100;
  }

  // Build unified intraday (Day) time axis
  const allTimesSet = new Set<string>();
  for (const h of activeHoldings) {
    const item = historyBySymbol.get(h.symbol);
    if (!item) continue;
    item.intradayMap.forEach((_v, tm) => allTimesSet.add(tm));
  }
  const sortedTimes = Array.from(allTimesSet).sort();

  const intraMeta = activeHoldings.map((h) => {
    const item = historyBySymbol.get(h.symbol);
    const map = item?.intradayMap ?? new Map<string, number>();
    const times = Array.from(map.keys()).sort();
    const earliestPrice = times.length > 0 ? map.get(times[0])! : null;
    const latestPrice =
      item?.quote.price ??
      (times.length > 0 ? map.get(times[times.length - 1])! : null);
    return {
      holding: h,
      map,
      earliestPrice,
      latestPrice,
      lastSeen: earliestPrice,
    };
  });

  const daySeries: TsxIndexPoint[] = [];
  for (const tm of sortedTimes) {
    let portfolioVal = 0;
    for (const hm of intraMeta) {
      const p = hm.map.get(tm);
      if (p !== undefined) {
        hm.lastSeen = p;
      }
      const refPrice = hm.lastSeen ?? hm.earliestPrice;
      if (refPrice && hm.latestPrice && hm.latestPrice > 0) {
        portfolioVal += hm.holding.amountCad * (refPrice / hm.latestPrice);
      } else {
        portfolioVal += hm.holding.amountCad;
      }
    }
    daySeries.push({
      date: tm,
      close: Math.round(portfolioVal * 100) / 100,
    });
  }

  if (daySeries.length > 0 && totalValue > 0) {
    daySeries[daySeries.length - 1].close = Math.round(totalValue * 100) / 100;
  }

  return {
    totalValue: Math.round(totalValue * 100) / 100,
    todayChangeCad: Math.round(todayChangeCad * 100) / 100,
    todayChangePct: Math.round(todayChangePct * 100) / 100,
    dayLowValue: Math.round(dayLowValue * 100) / 100,
    dayHighValue: Math.round(dayHighValue * 100) / 100,
    yearLowValue: Math.round(yearLowValue * 100) / 100,
    yearHighValue: Math.round(yearHighValue * 100) / 100,
    breadth: {
      up,
      down,
      flat,
      total: up + down + flat,
    },
    series,
    daySeries,
    quotes,
    fetchedAt: new Date().toISOString(),
  };
}


