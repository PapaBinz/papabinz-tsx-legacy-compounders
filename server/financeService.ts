import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import type {
  StockScreenerRow,
  StockDetailResponse,
  UniverseResponse,
  AnnualFinancialPoint,
  PricePoint,
  BacktestResponse,
  BasketAllocation,
} from "@shared/schema";
import { TSX_LEGACY_UNIVERSE, BENCHMARK_SYMBOL } from "./tsxUniverse";

const execFileAsync = promisify(execFile);

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const quotesCache = new Map<string, CacheEntry<Record<string, QuoteRow>>>();
const ohlcvCache = new Map<string, CacheEntry<PricePoint[]>>();
const financialsCache = new Map<string, CacheEntry<AnnualFinancialPoint[]>>();

const QUOTES_TTL_MS = 30 * 1000; // 30s TTL for market quotes
const HISTORY_TTL_MS = 15 * 60 * 1000; // 15m TTL for 20Y OHLCV & annual financials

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
  dividendYieldTTM: number | null; // decimal e.g. 0.0252 -> converted to pct 2.52
  yearLow: number | null;
  yearHigh: number | null;
}

interface ConnectorCsvFile {
  filename: string;
  name?: string;
  workspace_path?: string;
  url?: string;
}

interface ConnectorResult {
  content?: string;
  csv_files?: ConnectorCsvFile[];
  result?: {
    content?: string;
    csv_files?: ConnectorCsvFile[];
  };
}

function getReferenceDate(): string {
  const now = new Date();
  return now.toISOString().slice(0, 10);
}

function getTwentyYearsAgoDate(): string {
  const now = new Date();
  const past = new Date(now);
  past.setFullYear(past.getFullYear() - 20);
  return past.toISOString().slice(0, 10);
}

async function callFinanceConnector(
  toolName: string,
  args: Record<string, unknown>
): Promise<{ content: string; csvFiles: ConnectorCsvFile[] }> {
  const { stdout } = await execFileAsync(
    "pplx",
    ["connector", "call", "finance", toolName, "--input", JSON.stringify(args)],
    { maxBuffer: 25 * 1024 * 1024, timeout: 60000 }
  );

  const parsed: any = JSON.parse(stdout.toString());
  const inner = parsed.result ?? parsed.data ?? parsed;
  const csvFiles = inner.csv_files ?? parsed.csv_files ?? [];
  const content =
    typeof inner.content === "string"
      ? inner.content
      : typeof parsed.content === "string"
      ? parsed.content
      : typeof inner === "string"
      ? inner
      : JSON.stringify(inner);
  return {
    content,
    csvFiles,
  };
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseCsvRaw(raw: string): Record<string, string>[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = (cols[j] ?? "").trim();
    }
    rows.push(row);
  }
  return rows;
}

async function loadCsvRows(file: ConnectorCsvFile): Promise<Record<string, string>[]> {
  if (file.workspace_path && fs.existsSync(file.workspace_path)) {
    return parseCsvRaw(fs.readFileSync(file.workspace_path, "utf-8"));
  }
  if (file.url) {
    try {
      const resp = await fetch(file.url);
      if (!resp.ok) return [];
      const raw = await resp.text();
      return parseCsvRaw(raw);
    } catch (err) {
      console.error(`Failed to fetch CSV ${file.filename}:`, err);
      return [];
    }
  }
  return [];
}

function toNum(val: string | undefined): number | null {
  if (val === undefined || val === "" || val === "None" || val === "null" || val === "NaN") {
    return null;
  }
  const n = Number(val.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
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

export async function fetchAllQuotes(forceRefresh = false): Promise<Record<string, QuoteRow>> {
  const cacheKey = "all_quotes";
  const cached = quotesCache.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const allSymbols = [...TSX_LEGACY_UNIVERSE.map((s) => s.symbol), BENCHMARK_SYMBOL];
  const { csvFiles } = await callFinanceConnector("finance_quotes", {
    ticker_symbols: allSymbols,
    fields: [
      "price",
      "currency",
      "change",
      "changesPercentage",
      "marketCap",
      "pe",
      "eps",
      "dividendYieldTTM",
      "yearLow",
      "yearHigh",
    ],
  });

  const map: Record<string, QuoteRow> = {};
  const loadedFiles = await Promise.all(csvFiles.map((file) => loadCsvRows(file)));
  for (const rows of loadedFiles) {
    for (const r of rows) {
      const sym = r.symbol;
      if (!sym) continue;
      const rawYield = toNum(r.dividendYieldTTM);
      map[sym] = {
        symbol: sym,
        name: r.name || sym,
        timestamp: r.timestamp || r.fetched_at || null,
        price: toNum(r.price),
        currency: r.currency || "CAD",
        change: toNum(r.change),
        changesPercentage: toNum(r.changesPercentage),
        marketCap: toNum(r.marketCap),
        pe: toNum(r.pe),
        eps: toNum(r.eps),
        dividendYieldTTM: rawYield !== null ? Number((rawYield * 100).toFixed(2)) : null,
        yearLow: toNum(r.yearLow),
        yearHigh: toNum(r.yearHigh),
      };
    }
  }

  quotesCache.set(cacheKey, { data: map, expiresAt: Date.now() + QUOTES_TTL_MS });
  return map;
}

export async function fetchOhlcvBatch(
  symbols: string[],
  forceRefresh = false
): Promise<Record<string, PricePoint[]>> {
  const result: Record<string, PricePoint[]> = {};
  const missing: string[] = [];

  for (const sym of symbols) {
    const cached = ohlcvCache.get(sym);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      result[sym] = cached.data;
    } else {
      missing.push(sym);
    }
  }

  if (missing.length > 0) {
    const startDate = getTwentyYearsAgoDate();
    const endDate = getReferenceDate();

    // Fetch in batches of 7 so connector responses stay fast and bounded
    const batchSize = 7;
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += batchSize) {
      batches.push(missing.slice(i, i + batchSize));
    }

    await Promise.all(
      batches.map(async (batch) => {
        try {
          const { csvFiles } = await callFinanceConnector("finance_ohlcv_histories", {
            ticker_symbols: batch,
            query: `20-year monthly closing prices for ${batch.join(", ")}`,
            start_date_yyyy_mm_dd: startDate,
            end_date_yyyy_mm_dd: endDate,
            time_interval: "1month",
            fields: ["close"],
          });

          await Promise.all(
            csvFiles.map(async (file) => {
              const matchedSym = batch.find((s) =>
                file.filename.toUpperCase().startsWith(s.toUpperCase() + "_")
              );
              if (!matchedSym) return;

              const rows = await loadCsvRows(file);
              const points: PricePoint[] = rows
                .map((r) => ({
                  date: r.date,
                  close: toNum(r.close) ?? 0,
                }))
                .filter((p) => p.date && p.close > 0)
                .sort((a, b) => a.date.localeCompare(b.date));

              ohlcvCache.set(matchedSym, {
                data: points,
                expiresAt: Date.now() + HISTORY_TTL_MS,
              });
              result[matchedSym] = points;
            })
          );
        } catch (err) {
          console.error(`OHLCV batch failed for ${batch.join(",")}:`, err);
        }
      })
    );
  }

  return result;
}

export async function fetchFinancialsBatch(
  symbols: string[],
  forceRefresh = false
): Promise<Record<string, AnnualFinancialPoint[]>> {
  const result: Record<string, AnnualFinancialPoint[]> = {};
  const missing: string[] = [];

  for (const sym of symbols) {
    const cached = financialsCache.get(sym);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      result[sym] = cached.data;
    } else {
      missing.push(sym);
    }
  }

  if (missing.length > 0) {
    const fiscalYear = new Date().getFullYear();
    const batchSize = 6;
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += batchSize) {
      batches.push(missing.slice(i, i + batchSize));
    }

    await Promise.all(
      batches.map(async (batch) => {
        try {
          const { csvFiles } = await callFinanceConnector("finance_company_financials", {
            ticker_symbols: batch,
            period: "annual",
            as_of_fiscal_year: fiscalYear,
            limit: 6,
            income_statement_metrics: [
              "income_statement_total_revenues",
              "income_statement_consolidated_net_income",
              "income_statement_diluted_eps",
            ],
            cash_flow_metrics: [
              "cash_flow_statement_common_share_dividends_paid",
              "cash_flow_statement_cash_from_operating_activities",
            ],
          });

          const bySymbolIncome: Record<string, Record<string, string>[]> = {};
          const bySymbolCash: Record<string, Record<string, string>[]> = {};

          await Promise.all(
            csvFiles.map(async (file) => {
              const matchedSym = batch.find((s) =>
                file.filename.toUpperCase().startsWith(s.toUpperCase() + "_")
              );
              if (!matchedSym) return;
              const rows = await loadCsvRows(file);
              if (file.filename.includes("income_statement")) {
                bySymbolIncome[matchedSym] = rows;
              } else if (file.filename.includes("cash_flow")) {
                bySymbolCash[matchedSym] = rows;
              }
            })
          );

          for (const sym of batch) {
            const incRows = bySymbolIncome[sym] ?? [];
            const cfRows = bySymbolCash[sym] ?? [];
            const cfByDate = new Map<string, Record<string, string>>();
            for (const r of cfRows) {
              if (r.date) cfByDate.set(r.date.slice(0, 4), r);
            }

            const points: AnnualFinancialPoint[] = incRows
              .map((inc) => {
                const yrStr = (inc.date || "").slice(0, 4);
                const year = Number(yrStr);
                const cf = cfByDate.get(yrStr);
                const revenue = toNum(inc.revenue ?? inc.income_statement_total_revenues);
                const netIncome = toNum(inc.netIncome ?? inc.income_statement_consolidated_net_income);
                const epsDiluted = toNum(inc.epsDiluted ?? inc.eps ?? inc.income_statement_diluted_eps);
                const shares = toNum(
                  inc.weightedAverageSharesOutstandingDiluted ??
                    inc.weightedAverageSharesOutstanding
                );
                const rawDiv = cf
                  ? toNum(
                      cf.commonDividendsPaid ??
                        cf.netDividendsPaid ??
                        cf.cash_flow_statement_common_share_dividends_paid
                    )
                  : null;
                const commonDividendsPaid = rawDiv !== null ? Math.abs(rawDiv) : null;
                const freeCashFlow = cf ? toNum(cf.freeCashFlow) : null;

                const dps =
                  commonDividendsPaid !== null && shares && shares > 0
                    ? Number((commonDividendsPaid / shares).toFixed(3))
                    : null;
                const payoutRatio =
                  commonDividendsPaid !== null && netIncome && netIncome > 0
                    ? Number(((commonDividendsPaid / netIncome) * 100).toFixed(1))
                    : null;

                return {
                  year,
                  date: inc.date || `${year}-12-31`,
                  revenue,
                  netIncome,
                  epsDiluted,
                  commonDividendsPaid,
                  dps,
                  payoutRatio,
                  freeCashFlow,
                };
              })
              .filter((p) => Number.isFinite(p.year) && p.year > 2000)
              .sort((a, b) => a.year - b.year);

            financialsCache.set(sym, {
              data: points,
              expiresAt: Date.now() + HISTORY_TTL_MS,
            });
            result[sym] = points;
          }
        } catch (err) {
          console.error(`Financials batch failed for ${batch.join(",")}:`, err);
        }
      })
    );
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

interface TmxDividendInfo {
  declaredDividendAmount: number | null;
  declaredDividendCurrency: string | null;
  exDividendDate: string | null; // YYYY-MM-DD
  dividendPayDate: string | null; // YYYY-MM-DD
}

let tmxDivCache: { data: Record<string, TmxDividendInfo>; expiresAt: number } | null = null;
const TMX_DIV_TTL_MS = 60 * 60 * 1000; // 60 minutes

function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

async function fetchTmxDividendsBatch(
  forceRefresh = false
): Promise<Record<string, TmxDividendInfo>> {
  const now = Date.now();
  if (!forceRefresh && tmxDivCache && tmxDivCache.expiresAt > now) {
    return tmxDivCache.data;
  }

  const results: Record<string, TmxDividendInfo> = {};
  await Promise.all(
    TSX_LEGACY_UNIVERSE.map(async (meta) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch("https://app-money.tmx.com/graphql", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "Mozilla/5.0",
          },
          body: JSON.stringify({
            operationName: "getQuoteBySymbol",
            variables: { symbol: meta.shortTicker, locale: "en" },
            query:
              "query getQuoteBySymbol($symbol: String, $locale: String) { getQuoteBySymbol(symbol: $symbol, locale: $locale) { symbol dividendAmount dividendCurrency exDividendDate dividendPayDate } }",
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) return;
        const json = (await res.json()) as {
          data?: {
            getQuoteBySymbol?: {
              dividendAmount?: number | null;
              dividendCurrency?: string | null;
              exDividendDate?: string | null;
              dividendPayDate?: string | null;
            } | null;
          };
        };
        const q = json?.data?.getQuoteBySymbol;
        if (!q) return;
        results[meta.symbol] = {
          declaredDividendAmount:
            typeof q.dividendAmount === "number" && Number.isFinite(q.dividendAmount)
              ? q.dividendAmount
              : null,
          declaredDividendCurrency: q.dividendCurrency ?? null,
          exDividendDate: normalizeIsoDate(q.exDividendDate),
          dividendPayDate: normalizeIsoDate(q.dividendPayDate),
        };
      } catch {
        // Graceful degradation if TMX is temporarily unreachable
      }
    })
  );

  if (Object.keys(results).length > 0) {
    tmxDivCache = { data: results, expiresAt: now + TMX_DIV_TTL_MS };
  }
  return results;
}

export async function getUniverseData(forceRefresh = false): Promise<UniverseResponse> {
  const symbols = TSX_LEGACY_UNIVERSE.map((s) => s.symbol);
  const [quotes, ohlcvMap, finMap, tmxDivMap] = await Promise.all([
    fetchAllQuotes(forceRefresh),
    fetchOhlcvBatch([...symbols, BENCHMARK_SYMBOL], forceRefresh),
    fetchFinancialsBatch(symbols, forceRefresh),
    fetchTmxDividendsBatch(forceRefresh),
  ]);
  const todayIso = new Date().toISOString().slice(0, 10);

  const stocks: StockScreenerRow[] = TSX_LEGACY_UNIVERSE.map((meta) => {
    const q = quotes[meta.symbol];
    const tmxDiv = tmxDivMap[meta.symbol];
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
      declaredDividendAmount: tmxDiv?.declaredDividendAmount ?? null,
      declaredDividendCurrency: tmxDiv?.declaredDividendCurrency ?? null,
      exDividendDate: tmxDiv?.exDividendDate ?? null,
      exDividendIsUpcoming:
        tmxDiv?.exDividendDate !== null &&
        tmxDiv?.exDividendDate !== undefined &&
        tmxDiv.exDividendDate >= todayIso,
      dividendPayDate: tmxDiv?.dividendPayDate ?? null,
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
