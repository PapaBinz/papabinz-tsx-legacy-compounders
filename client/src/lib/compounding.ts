import type { StockScreenerRow, BasketAllocation } from "@shared/schema";
import { getAppLang } from "@/lib/i18n";

export type AccountType = "TFSA" | "NON_REG";
export type SimulationScenario = "BASE" | "CONSERVATIVE" | "CRASH_Y5";

export interface SimulationInput {
  monthlyContribution: number;
  startingAmount: number;
  horizonYears: number;
  dripEnabled: boolean;
  accountType: AccountType;
  scenario: SimulationScenario;
  startingYieldPct: number; // weighted portfolio TTM dividend yield
  annualDivGrowthPct: number; // weighted dividend growth rate
  annualPriceGrowthPct: number; // weighted expected price appreciation
}

export interface YearProjection {
  year: number;
  calendarYear: number;
  totalContributions: number;
  endingValue: number;
  capitalGrowth: number;
  cumulativeDividends: number;
  annualDividendIncome: number;
  monthlyDividendIncome: number;
  yieldOnCostPct: number;
}

export interface SimulationSummary {
  years: YearProjection[];
  finalValue: number;
  totalContributions: number;
  totalCompoundingGain: number;
  wealthMultiplier: number;
  finalAnnualDividend: number;
  finalMonthlyDividend: number;
  finalYieldOnCostPct: number;
  totalDividendsEarned: number;
  effectivePriceGrowthPct: number;
  effectiveDivGrowthPct: number;
}

export function computePortfolioAssumptions(
  stocks: StockScreenerRow[],
  allocations: BasketAllocation[]
): {
  weightedYield: number;
  weightedDivGrowth: number;
  weightedPriceGrowth: number;
  weightedScore: number;
  avgFoundedYear: number;
  avgStreakYears: number;
} {
  const active = allocations
    .map((a) => ({
      alloc: a,
      stock: stocks.find((s) => s.symbol === a.symbol),
    }))
    .filter((x): x is { alloc: BasketAllocation; stock: StockScreenerRow } => !!x.stock && x.alloc.weight > 0);

  if (active.length === 0) {
    return {
      weightedYield: 3.2,
      weightedDivGrowth: 6.5,
      weightedPriceGrowth: 6.5,
      weightedScore: 75,
      avgFoundedYear: 1900,
      avgStreakYears: 25,
    };
  }

  const totalW = active.reduce((sum, x) => sum + x.alloc.weight, 0) || 100;

  let yld = 0;
  let divG = 0;
  let priceG = 0;
  let score = 0;
  let founded = 0;
  let streak = 0;

  for (const { alloc, stock } of active) {
    const w = alloc.weight / totalW;
    const sYield = stock.dividendYieldTTM ?? 3.0;
    // Cap historical DPS/price CAGR to realistic forward compounding bounds (3% to 12%)
    const rawDivG = stock.dpsCagr5Y ?? stock.epsCagr5Y ?? 6.0;
    const sDivG = Math.max(2.5, Math.min(11.5, rawDivG));

    const rawPriceG = stock.priceCagr20Y ?? stock.priceCagr10Y ?? 6.5;
    const sPriceG = Math.max(2.5, Math.min(11.0, rawPriceG));

    yld += sYield * w;
    divG += sDivG * w;
    priceG += sPriceG * w;
    score += (stock.compoundingScore ?? 70) * w;
    founded += stock.foundedYear * w;
    streak += stock.consecutiveIncreaseYears * w;
  }

  return {
    weightedYield: Number(yld.toFixed(2)),
    weightedDivGrowth: Number(divG.toFixed(2)),
    weightedPriceGrowth: Number(priceG.toFixed(2)),
    weightedScore: Math.round(score),
    avgFoundedYear: Math.round(founded),
    avgStreakYears: Math.round(streak),
  };
}

export function runCompoundingSimulation(input: SimulationInput): SimulationSummary {
  const {
    monthlyContribution,
    startingAmount,
    horizonYears,
    dripEnabled,
    accountType,
    scenario,
    startingYieldPct,
    annualDivGrowthPct,
    annualPriceGrowthPct,
  } = input;

  // Scenario adjustments
  const priceAdj = scenario === "CONSERVATIVE" ? -2.0 : 0;
  const divAdj = scenario === "CONSERVATIVE" ? -1.5 : 0;

  const effPriceGrowth = Math.max(1.5, annualPriceGrowthPct + priceAdj);
  const effDivGrowth = Math.max(1.5, annualDivGrowthPct + divAdj);

  // Canadian eligible dividend tax drag in Non-Registered account (illustrative ~18% effective marginal rate on eligible divs)
  const divTaxRetention = accountType === "TFSA" ? 1.0 : 0.82;

  // Simulate month by month using unit shares starting at $100/share
  let sharePrice = 100;
  let annualDpsPerShare = sharePrice * (startingYieldPct / 100);
  let shares = startingAmount / sharePrice;
  let totalContributions = startingAmount;
  let cumulativeDividends = 0;
  let cashDividendsHeld = 0;

  const startYear = new Date().getFullYear();
  const years: YearProjection[] = [];

  for (let yr = 1; yr <= horizonYears; yr++) {
    let annualDivThisYear = 0;

    // Optional Year-5 Market Crash stress test (-30% price drop in Year 5, partial rebound in Year 6)
    let yrPriceRate = effPriceGrowth / 100;
    if (scenario === "CRASH_Y5" && yr === 5) {
      yrPriceRate = -0.30;
    } else if (scenario === "CRASH_Y5" && yr === 6) {
      yrPriceRate = 0.18;
    }

    const monthlyPriceFactor = Math.pow(1 + yrPriceRate, 1 / 12);

    // Annual dividend raise at start of each year after year 1 (paused during crash year 5)
    if (yr > 1) {
      const divBump = scenario === "CRASH_Y5" && yr === 5 ? 0.01 : effDivGrowth / 100;
      annualDpsPerShare = annualDpsPerShare * (1 + divBump);
    }

    for (let m = 1; m <= 12; m++) {
      // Monthly contribution buys shares at current price
      if (monthlyContribution > 0) {
        shares += monthlyContribution / sharePrice;
        totalContributions += monthlyContribution;
      }

      // Monthly dividend accrual (net of tax if Non-Reg)
      const grossDiv = shares * (annualDpsPerShare / 12);
      const netDiv = grossDiv * divTaxRetention;
      annualDivThisYear += netDiv;
      cumulativeDividends += netDiv;

      if (dripEnabled) {
        shares += netDiv / sharePrice;
      } else {
        cashDividendsHeld += netDiv;
      }

      // Advance share price
      sharePrice = sharePrice * monthlyPriceFactor;
    }

    const equityValue = shares * sharePrice;
    const endingValue = equityValue + cashDividendsHeld;
    const capitalGrowth = Math.max(0, endingValue - totalContributions - cumulativeDividends);
    const yieldOnCostPct =
      totalContributions > 0 ? (annualDivThisYear / totalContributions) * 100 : 0;

    years.push({
      year: yr,
      calendarYear: startYear + yr,
      totalContributions: Math.round(totalContributions),
      endingValue: Math.round(endingValue),
      capitalGrowth: Math.round(capitalGrowth),
      cumulativeDividends: Math.round(cumulativeDividends),
      annualDividendIncome: Math.round(annualDivThisYear),
      monthlyDividendIncome: Math.round(annualDivThisYear / 12),
      yieldOnCostPct: Number(yieldOnCostPct.toFixed(2)),
    });
  }

  const last = years[years.length - 1];
  const finalValue = last?.endingValue ?? startingAmount;
  const totalCompoundingGain = Math.max(0, finalValue - totalContributions);
  const wealthMultiplier = totalContributions > 0 ? finalValue / totalContributions : 1;

  return {
    years,
    finalValue,
    totalContributions: Math.round(totalContributions),
    totalCompoundingGain: Math.round(totalCompoundingGain),
    wealthMultiplier: Number(wealthMultiplier.toFixed(2)),
    finalAnnualDividend: last?.annualDividendIncome ?? 0,
    finalMonthlyDividend: last?.monthlyDividendIncome ?? 0,
    finalYieldOnCostPct: last?.yieldOnCostPct ?? startingYieldPct,
    totalDividendsEarned: Math.round(cumulativeDividends),
    effectivePriceGrowthPct: Number(effPriceGrowth.toFixed(2)),
    effectiveDivGrowthPct: Number(effDivGrowth.toFixed(2)),
  };
}

export function formatCAD(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (compact) {
    const abs = Math.abs(value);
    if (abs >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
    if (abs >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  }
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    maximumFractionDigits: value >= 1000 ? 0 : 2,
  }).format(value);
}

export function formatPct(value: number | null | undefined, signed = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const prefix = signed && value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}%`;
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!Number.isFinite(year) || monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) {
    return isoDate;
  }
  if (getAppLang() === "fr") return `${day === 1 ? "1er" : day} ${FR_SHORT_MONTHS[monthIdx]} ${year}`;
  return `${SHORT_MONTHS[monthIdx]} ${day}, ${year}`;
}

const FR_SHORT_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const EN_TO_FR_MONTH: Record<string, string> = {
  Jan: "janv.", Feb: "févr.", Mar: "mars", Apr: "avr.", May: "mai", Jun: "juin",
  Jul: "juil.", Aug: "août", Sep: "sept.", Oct: "oct.", Nov: "nov.", Dec: "déc.",
};
/** "Jan/Apr/Jul/Oct" -> "janv./avr./juil./oct." in French mode. */
export function formatPayMonths(months: string | null | undefined): string {
  if (!months) return "";
  if (getAppLang() !== "fr") return months;
  return months.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?/g, (m, k) => EN_TO_FR_MONTH[k] ?? m);
}

export function formatDeclaredDividend(
  amount: number | null | undefined,
  currency: string | null | undefined,
  fallbackEst: number | null | undefined,
  frequency: string
): string {
  const unit = frequency === "Monthly" ? "mo" : frequency === "Semi-Annual" ? "6m" : "qtr";
  if (amount !== null && amount !== undefined && Number.isFinite(amount)) {
    const prefix = currency && currency !== "CAD" ? `${currency} $` : "$";
    // Preserve 3 decimals if needed (e.g. $0.625 or $0.665), else 2 decimals ($1.89)
    const rounded2 = Number(amount.toFixed(2));
    const formatted = Math.abs(amount - rounded2) > 0.0005 ? amount.toFixed(3) : amount.toFixed(2);
    return `${prefix}${formatted}/${unit}`;
  }
  if (fallbackEst !== null && fallbackEst !== undefined && Number.isFinite(fallbackEst)) {
    return `~$${fallbackEst.toFixed(2)}/${unit}`;
  }
  return "";
}

