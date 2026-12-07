import type { StockScreenerRow, CanadianEtfRow } from "@shared/schema";

export type RiskLevel = 1 | 2 | 3 | 4 | 5;

export interface RiskAssessment {
  level: RiskLevel;
  label: "Very Low" | "Low" | "Moderate" | "Elevated" | "High";
  shortLabel: string;
  badgeClass: string;
  dotColor: string;
  reason: string;
}

const RISK_STYLES: Record<
  RiskLevel,
  {
    label: RiskAssessment["label"];
    badgeClass: string;
    dotColor: string;
  }
> = {
  1: {
    label: "Very Low",
    badgeClass:
      "bg-[#065f46] text-white border border-[#064e3b] shadow-xs",
    dotColor: "#065f46",
  },
  2: {
    label: "Low",
    badgeClass:
      "bg-[#16a34a] text-white border border-[#15803d] shadow-xs",
    dotColor: "#16a34a",
  },
  3: {
    label: "Moderate",
    badgeClass:
      "bg-[#f59e0b] text-slate-950 border border-[#d97706] shadow-xs",
    dotColor: "#f59e0b",
  },
  4: {
    label: "Elevated",
    badgeClass:
      "bg-[#ea580c] text-white border border-[#c2410c] shadow-xs",
    dotColor: "#ea580c",
  },
  5: {
    label: "High",
    badgeClass:
      "bg-[#ef4444] text-white border border-[#dc2626] shadow-xs",
    dotColor: "#ef4444",
  },
};

function clampRiskLevel(score: number): RiskLevel {
  if (score <= 24) return 1;
  if (score <= 44) return 2;
  if (score <= 64) return 3;
  if (score <= 80) return 4;
  return 5;
}

export function computeStockRisk(stock: StockScreenerRow): RiskAssessment {
  // Custom Canadian stock or ETF added by user/guest
  if (stock.dividendKingOrAristocrat === "Custom TSX / ETF") {
    let riskPts = 52;
    const yieldPct = stock.dividendYieldTTM ?? 0;
    const nameUpper = `${stock.shortTicker} ${stock.name}`.toUpperCase();

    const isBroadEtf =
      /\b(XEQT|VEQT|ZEQT|XGRO|VGRO|XBAL|VBAL|XIU|XIC|VCN|ZCN|VFV|XSP|ZSP|CASH|CBIL|PSA)\b/.test(
        nameUpper
      );
    const isDivEtf = /\b(VDY|XEI|ZDV|CDZ|XDIV|ZLB|XDV|ZEB|ZWB)\b/.test(nameUpper);
    const isCoveredCallOrLeveraged =
      /COVERED|ENHANCED|YIELD|ULTRA|2X|3X|BULL|BEAR|HHIC|HRIF|HYLD|HDIV|TSLY|YTSL/.test(
        nameUpper
      ) || yieldPct >= 9;

    if (isBroadEtf) {
      riskPts = /CASH|CBIL|PSA|BAL/.test(nameUpper) ? 14 : 26;
    } else if (isDivEtf) {
      riskPts = /ZWB/.test(nameUpper) ? 54 : 36;
    } else if (isCoveredCallOrLeveraged) {
      riskPts = 76;
    } else {
      // Single Canadian stock volatility estimate from 52-week range
      if (
        stock.yearHigh !== null &&
        stock.yearLow !== null &&
        stock.yearLow > 0
      ) {
        const swingPct = ((stock.yearHigh - stock.yearLow) / stock.yearLow) * 100;
        if (swingPct >= 100) riskPts = 88;
        else if (swingPct >= 65) riskPts = 74;
        else if (swingPct >= 40) riskPts = 58;
        else if (swingPct >= 22) riskPts = 42;
        else riskPts = 28;
      }
      if (yieldPct === 0) riskPts += 12;
      else if (yieldPct >= 2 && yieldPct <= 6) riskPts -= 8;
    }

    const level = clampRiskLevel(riskPts);
    const style = RISK_STYLES[level];
    return {
      level,
      label: style.label,
      shortLabel: `Risk ${level}/5`,
      badgeClass: style.badgeClass,
      dotColor: style.dotColor,
      reason: `Risk ${level}/5 (${style.label}) based on 52-week volatility, yield profile, and diversification.`,
    };
  }

  // Curated TSX Dividend-Growth Leaders
  let riskPts = 38;

  if (stock.sector === "Utilities") riskPts -= 16;
  else if (stock.sector === "Consumer Staples") riskPts -= 12;
  else if (stock.sector === "Financials") riskPts -= 2;
  else if (stock.sector === "Information Services") riskPts += 2;
  else if (stock.sector === "Industrials & Rail") riskPts += 6;
  else if (stock.sector === "Energy & Pipelines") {
    riskPts +=
      stock.shortTicker === "ENB" || stock.shortTicker === "TRP" ? 6 : 20;
  }

  if (stock.maxDrawdown20Y !== null) {
    const dd = Math.abs(stock.maxDrawdown20Y);
    if (dd <= 25) riskPts -= 10;
    else if (dd <= 35) riskPts -= 3;
    else if (dd >= 55) riskPts += 18;
    else if (dd >= 45) riskPts += 10;
  }

  if (stock.consecutiveIncreaseYears >= 25) riskPts -= 10;
  else if (stock.consecutiveIncreaseYears >= 15) riskPts -= 5;
  else if (stock.consecutiveIncreaseYears < 8) riskPts += 8;

  if (stock.foundedYear < 1900) riskPts -= 5;

  const level = clampRiskLevel(riskPts);
  const style = RISK_STYLES[level];
  return {
    level,
    label: style.label,
    shortLabel: `Risk ${level}/5`,
    badgeClass: style.badgeClass,
    dotColor: style.dotColor,
    reason: `Risk ${level}/5 (${style.label}) · Sector: ${stock.sector}${
      stock.maxDrawdown20Y !== null
        ? ` · 20Y Max Drawdown: ${stock.maxDrawdown20Y.toFixed(0)}%`
        : ""
    } · ${stock.consecutiveIncreaseYears}y dividend streak.`,
  };
}

export function computeEtfRisk(etf: CanadianEtfRow): RiskAssessment {
  let riskPts = 32;
  const cat = (etf.category ?? "").toLowerCase();
  const sym = (etf.shortTicker ?? "").toUpperCase();

  if (cat.includes("broad") || cat.includes("core") || ["XIU", "XIC", "VCN", "ZCN", "HXT"].includes(sym)) {
    riskPts = 18;
  } else if (cat.includes("low vol") || sym === "ZLB") {
    riskPts = 16;
  } else if (cat.includes("dividend")) {
    riskPts = 32;
  } else if (cat.includes("sector") || cat.includes("bank") || ["ZEB", "XFN"].includes(sym)) {
    riskPts = 52;
  } else if (cat.includes("covered") || cat.includes("income") || (etf.effectiveYieldPct ?? 0) >= 7) {
    riskPts = 70;
  }

  // Scale & track record improve reliability and reduce structural risk
  if ((etf.aumCad ?? 0) >= 3e9) riskPts -= 6;
  else if ((etf.aumCad ?? 0) < 3e8) riskPts += 8;

  const inceptionYear = etf.inceptionDate ? Number(etf.inceptionDate.slice(0, 4)) : 2020;
  const ageYears = Number.isFinite(inceptionYear)
    ? Math.max(0, new Date().getFullYear() - inceptionYear)
    : 5;
  if (ageYears >= 15) riskPts -= 6;
  else if (ageYears < 5) riskPts += 10;

  if ((etf.merPct ?? 0.5) >= 0.6) riskPts += 6;

  const level = clampRiskLevel(riskPts);
  const style = RISK_STYLES[level];
  return {
    level,
    label: style.label,
    shortLabel: `Risk ${level}/5`,
    badgeClass: style.badgeClass,
    dotColor: style.dotColor,
    reason: `Risk ${level}/5 (${style.label}) · ${etf.category} · ${ageYears}y track record · MER ${
      etf.merPct !== null ? `${etf.merPct.toFixed(2)}%` : "N/A"
    }.`,
  };
}

export function RiskBadge({
  risk,
  compact = false,
}: {
  risk: RiskAssessment;
  compact?: boolean;
}) {
  return (
    <span
      title={risk.reason}
      data-testid={`risk-badge-level-${risk.level}`}
      className={`inline-flex items-center gap-1 rounded-full font-bold whitespace-nowrap leading-none ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[10.5px]"
      } ${risk.badgeClass}`}
    >
      <span>{compact ? `${risk.level}/5` : `${risk.level}/5 ${risk.label}`}</span>
    </span>
  );
}

export function RiskScaleLegend({ className = "" }: { className?: string }) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground ${className}`}
      data-testid="risk-scale-legend"
    >
      <span className="font-semibold text-foreground mr-0.5">Risk Scale:</span>
      {([1, 2, 3, 4, 5] as RiskLevel[]).map((lvl) => (
        <span
          key={lvl}
          className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${RISK_STYLES[lvl].badgeClass}`}
        >
          {lvl} {RISK_STYLES[lvl].label}
        </span>
      ))}
    </div>
  );
}
