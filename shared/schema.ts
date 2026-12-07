import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const savedPlans = sqliteTable("saved_plans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  tickersJson: text("tickers_json").notNull(), // JSON array of { symbol: string, weight: number }
  monthlyContribution: real("monthly_contribution").notNull().default(1000),
  startingAmount: real("starting_amount").notNull().default(10000),
  horizonYears: integer("horizon_years").notNull().default(20),
  dripEnabled: integer("drip_enabled").notNull().default(1), // 1 = true, 0 = false
  accountType: text("account_type").notNull().default("TFSA"), // "TFSA" | "NON_REG"
  scenario: text("scenario").notNull().default("BASE"), // "BASE" | "CONSERVATIVE" | "CRASH_Y5"
  createdAt: text("created_at").notNull(),
});

export const insertSavedPlanSchema = createInsertSchema(savedPlans).omit({
  id: true,
  createdAt: true,
});

export type InsertSavedPlan = z.infer<typeof insertSavedPlanSchema>;
export type SavedPlan = typeof savedPlans.$inferSelect;

export interface BasketAllocation {
  symbol: string;
  weight: number; // 0-100
}

export interface LegacyMetadata {
  symbol: string;
  shortTicker: string;
  name: string;
  sector:
    | "Financials"
    | "Utilities"
    | "Energy & Pipelines"
    | "Industrials & Rail"
    | "Consumer Staples"
    | "Information Services"
    | "Custom Canadian";
  foundedYear: number;
  dividendPaidSince: number;
  consecutiveIncreaseYears: number;
  dividendKingOrAristocrat:
    | "Dividend King (50+ yrs)"
    | "Dividend Aristocrat"
    | "Century Payer"
    | "Modern Compounder"
    | "Custom TSX / ETF";
  dividendFrequency: "Quarterly" | "Monthly" | "Semi-Annual";
  dividendPayMonths: string; // e.g. "Jan · Apr · Jul · Oct"
  moatSummary: string;
  fiftyYearThesis: string;
}

export interface AnnualFinancialPoint {
  year: number;
  date: string;
  revenue: number | null;
  netIncome: number | null;
  epsDiluted: number | null;
  commonDividendsPaid: number | null;
  dps: number | null;
  payoutRatio: number | null;
  freeCashFlow: number | null;
}

export interface PricePoint {
  date: string;
  close: number;
}

export interface Day7MonthlyBehavior {
  monthsAnalyzed: number;
  avgDipVsMonthAvgPct: number;
  avgRestOfMonthPct: number;
  avgFwd30dPct: number;
  winRate30dPct: number;
  dipMonthsPct: number;
  day7Score: number;
  periodStart: string | null;
  periodEnd: string | null;
}

export interface StockScreenerRow extends LegacyMetadata {
  price: number | null;
  currency: string;
  change: number | null;
  changesPercentage: number | null;
  marketCap: number | null;
  pe: number | null;
  eps: number | null;
  dividendYieldTTM: number | null; // percentage e.g. 2.52
  estDividendPerPayout: number | null; // live CAD per payout derived from TTM yield & frequency
  estAnnualDividend: number | null; // live CAD annual dividend per share
  declaredDividendAmount: number | null; // exact latest board-declared dividend from TMX Money
  declaredDividendCurrency: string | null; // e.g. "CAD" or "USD"
  exDividendDate: string | null; // YYYY-MM-DD from TMX Money
  exDividendIsUpcoming: boolean; // true when exDividendDate >= today
  dividendPayDate: string | null; // YYYY-MM-DD from TMX Money
  yearLow: number | null;
  yearHigh: number | null;
  priceCagr5Y: number | null; // percentage
  priceCagr10Y: number | null; // percentage
  priceCagr20Y: number | null; // percentage
  estTotalReturn20Y: number | null; // priceCagr20Y + dividendYieldTTM proxy
  dpsCagr5Y: number | null; // percentage
  epsCagr5Y: number | null; // percentage
  payoutRatio: number | null; // percentage
  maxDrawdown20Y: number | null; // negative percentage
  compoundingScore: number | null; // 0-100 pure historical compounding score
  qualityScore: number | null; // 0-60 Buffett business quality & moat score
  valueScore: number | null; // 0-40 Buffett margin of safety & valuation score
  buffettScore: number | null; // 0-100 combined Buffett Buy Today score (quality + value)
  discountFromHighPct: number | null; // negative % from 52-week high (e.g. -12.4)
  buffettVerdict: "Strong Value" | "Fair Value" | "Hold / Watch";
  whyBuyNow: string[]; // live data-backed Buffett rationale bullets
  sparkline: number[]; // sampled 20Y monthly prices for inline sparkline
  day7Behavior?: Day7MonthlyBehavior | null; // 5-year 7th-of-month entry behavior
  dataTimestamp: string | null;
  status: "verified" | "partial";
}

export interface StockDetailResponse {
  stock: StockScreenerRow;
  financials: AnnualFinancialPoint[];
  priceHistory: PricePoint[];
  benchmarkHistory: PricePoint[];
  fetchedAt: string;
}

export interface UniverseResponse {
  stocks: StockScreenerRow[];
  benchmark: {
    symbol: string;
    name: string;
    price: number | null;
    changesPercentage: number | null;
    priceCagr20Y: number | null;
    priceCagr10Y: number | null;
  };
  fetchedAt: string;
  source: string;
  referenceDate: string;
}

export interface BacktestPoint {
  date: string;
  portfolioValue: number;
  benchmarkValue: number;
  totalInvested: number;
}

export interface BacktestResponse {
  points: BacktestPoint[];
  summary: {
    totalInvested: number;
    endingPortfolioValue: number;
    endingBenchmarkValue: number;
    portfolioGainPct: number;
    benchmarkGainPct: number;
    portfolioAnnualizedCagr: number;
    benchmarkAnnualizedCagr: number;
    portfolioMaxDrawdown: number;
    benchmarkMaxDrawdown: number;
    outperformanceCad: number;
    monthsSimulated: number;
    startDate: string;
    endDate: string;
    note: string;
  };
  fetchedAt: string;
}

export interface CanadianEtfRow {
  symbol: string;
  shortTicker: string;
  name: string;
  provider: string;
  category: string;
  highlight: string;
  inceptionDate: string | null;
  ageYears: number | null;
  sourceUrl: string | null;
  merPct: number | null;
  managementFeePct: number | null;
  annualFeePer10k: number | null;
  distributionFrequency: string | null;
  providerDistributionYieldPct: number | null;
  tmxYieldPct: number | null;
  effectiveYieldPct: number | null;
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
  yearLow: number | null;
  yearHigh: number | null;
  aumCad: number | null;
  canadaWeightPct: number;
  return1Y: number | null;
  return5Y: number | null;
  return10Y: number | null;
  returnSinceInception: number | null;
  latestDistributionAmount: number | null;
  latestExDate: string | null;
  latestPayDate: string | null;
  upcomingExDate: string | null;
  payoutMonths: number[];
  payoutMonthsLabel: string;
  scrapedAt: string | null;
  providerAsOf: string | null;
}

export interface CanadianEtfsResponse {
  etfs: CanadianEtfRow[];
  fetchedAt: string;
  sourceNote: string;
}

export interface TsxIndexPoint {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number;
}

export interface TsxIndexResponse {
  symbol: string;
  name: string;
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  yearHigh: number | null;
  yearLow: number | null;
  series: TsxIndexPoint[];
  daySeries?: TsxIndexPoint[];
  fetchedAt: string;
  source: string;
}

