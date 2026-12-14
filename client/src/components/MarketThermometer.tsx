import type React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { useEffect } from "react";
import { DailyInvestorQuote } from "@/components/DailyInvestorQuote";
import { PaydayBanner } from "@/components/PaydayBanner";
import { TickerSearchBar } from "@/components/TickerSearchBar";
import { MarketMiniCharts } from "@/components/MarketCharts";

/** false = 4 live mini-charts (option 3). true = the original 4 thermometers. */
const SHOW_THERMOMETERS = false;
import { WorldTickerTape, PortfolioTickerTape } from "@/components/WorldTickerTape";
import { PcPortfolioExtras } from "@/components/PcPortfolioExtras";
import { TsxMarketStatus, MarketPulse, IncomeSidePanel } from "@/components/ThermoSidePanels";

interface IndexQuote {
  price: number | null;
  change: number | null;
  changesPercentage: number | null;
}

/** Scale: -2% (full red, bottom) to +2% (full green, top). 0% sits in the middle. */
const SCALE_MAX = 2;

function levelFromPct(pct: number, max: number = SCALE_MAX): number {
  const clamped = Math.max(-max, Math.min(max, pct));
  return (clamped + max) / (2 * max); // 0..1
}

/** Red (0) -> amber (0.5) -> green (1) */
function colorFromLevel(level: number): string {
  const hue = Math.round(level * 130); // 0 = red, 65 = yellow, 130 = green
  return `hsl(${hue} 85% 48%)`;
}

/** Dark text on yellow/orange/lime, white text on strong red/green. */
function textOnLevel(level: number): string {
  return level > 0.28 && level < 0.85 ? "#111827" : "#ffffff";
}

function ratingFromPct(pct: number): string {
  if (pct <= -1.5) return "Very Weak";
  if (pct <= -0.5) return "Weak";
  if (pct < 0.5) return "Neutral";
  if (pct < 1.5) return "Strong";
  return "Very Strong";
}

function useIndex(endpoint: string) {
  // Same query keys as the market cards below, so no extra network calls.
  return useQuery<IndexQuote>({
    queryKey: [endpoint],
    staleTime: 60_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
}

function ThermoTube({
  label,
  sub,
  pct,
  loading,
  testId,
  scale = SCALE_MAX,
}: {
  label: string;
  sub: string;
  pct: number | null;
  loading: boolean;
  testId: string;
  /** Scale end in % (default 2). Bitcoin moves more, so its tube goes to 5%. */
  scale?: number;
}) {
  const has = pct !== null && Number.isFinite(pct);
  const level = has ? levelFromPct(pct as number, scale) : 0.5;
  const color = has ? colorFromLevel(level) : "hsl(var(--muted-foreground))";

  // Tube geometry (SVG units)
  const tubeTop = 8;
  const tubeBottom = 128;
  const tubeH = tubeBottom - tubeTop;
  const fillY = tubeBottom - tubeH * level;
  const gid = `thermoGrad-${testId}`;

  return (
    <div className="flex flex-col items-center text-center min-w-0" data-testid={testId}>
      <div className="text-xs sm:text-sm font-extrabold tracking-wide text-foreground">{label}</div>
      <div className="text-[10px] text-muted-foreground mb-1 truncate max-w-full">{sub}</div>

      <div className="flex items-stretch">
        <svg viewBox="0 0 70 160" className="h-[120px] sm:h-[150px] w-auto" aria-hidden="true">
          <defs>
            <linearGradient id={gid} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#dc2626" />
              <stop offset="35%" stopColor="#f97316" />
              <stop offset="50%" stopColor="#eab308" />
              <stop offset="70%" stopColor="#84cc16" />
              <stop offset="100%" stopColor="#16a34a" />
            </linearGradient>
          </defs>
          {/* Faint full red-to-green scale behind the mercury */}
          <rect x="14" y={tubeTop} width="16" height={tubeH + 10} rx="8" fill={`url(#${gid})`} opacity="0.22" />
          <rect x="14" y={tubeTop} width="16" height={tubeH + 10} rx="8" fill="none" stroke="hsl(var(--border))" strokeWidth="2" />
          {/* Tick marks */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <line
              key={t}
              x1="30"
              x2="36"
              y1={tubeBottom - tubeH * t}
              y2={tubeBottom - tubeH * t}
              stroke="hsl(var(--muted-foreground))"
              strokeWidth={t === 0.5 ? 2 : 1}
              opacity="0.7"
            />
          ))}
          {[
            [0, `-${scale}%`, "#ef4444"],
            [0.25, `-${scale / 2}%`, "hsl(var(--muted-foreground))"],
            [0.5, "0%", "hsl(var(--muted-foreground))"],
            [0.75, `+${scale / 2}%`, "hsl(var(--muted-foreground))"],
            [1, `+${scale}%`, "#10b981"],
          ].map(([t, txt, fill]) => (
            <text
              key={String(txt)}
              x="39"
              y={tubeBottom - tubeH * (t as number) + 3.5}
              fontSize="10"
              fontFamily="ui-monospace, monospace"
              fill={fill as string}
            >
              {txt as string}
            </text>
          ))}
          {/* Mercury */}
          <rect
            x="18"
            y={fillY}
            width="8"
            height={Math.max(0, tubeBottom + 10 - fillY)}
            rx="4"
            fill={color}
            style={{ transition: "y 0.8s ease, height 0.8s ease, fill 0.8s ease" }}
          />
          {/* Bulb */}
          <circle cx="22" cy="142" r="14" fill={color} stroke="hsl(var(--border))" strokeWidth="2" style={{ transition: "fill 0.8s ease" }} />
          <circle cx="17" cy="137" r="4" fill="white" opacity="0.35" />
        </svg>
      </div>

      <div
        className="num text-sm sm:text-base font-extrabold mt-1"
        style={{ color: has ? color : undefined }}
        data-testid={`${testId}-pct`}
      >
        {loading && !has ? "..." : has ? `${(pct as number) >= 0 ? "+" : ""}${(pct as number).toFixed(2)}%` : "—"}
      </div>
      <div
        className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full mt-0.5"
        style={{ backgroundColor: has ? color : "hsl(var(--muted))", color: has ? textOnLevel(level) : undefined }}
        data-testid={`${testId}-rating`}
      >
        {has ? ratingFromPct(((pct as number) * SCALE_MAX) / scale) : "No data"}
      </div>
    </div>
  );
}

export function MarketThermometer({ aiSlot }: { aiSlot?: React.ReactNode } = {}) {
  const tsx = useIndex("/api/tsx-index");
  const nasdaq = useIndex("/api/us-index/nasdaq");
  const sp500 = useIndex("/api/us-index/sp500");
  // Bitcoin is shown on its thermometer only. PapaBinZ's mood = average of TSX, S&P 500 and Nasdaq (no Bitcoin).
  const btc = useIndex("/api/crypto-quote/BTC");

  const vals = [tsx.data?.changesPercentage, sp500.data?.changesPercentage, nasdaq.data?.changesPercentage].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const avgColor = avg !== null ? colorFromLevel(levelFromPct(avg)) : undefined;

  return (
    <Card className="border-border/80 bg-card/95 shadow-sm overflow-hidden" data-testid="market-thermometer">
      <CardContent className="p-4 sm:p-5">
        {/* PC: 3 columns. Left = PapaBinZ face, TSX status, Market Pulse. Center = Quote + thermometers. Right = my income. */}
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(190px,1fr)_minmax(0,42rem)_minmax(190px,1fr)] lg:gap-5 lg:items-start">
          <div className="flex flex-col items-start gap-2 min-w-0" aria-label="Market Thermometer Today">
            <MarketMoodAvatar />
            {avg !== null && (
              <div
                className="text-[11px] sm:text-xs font-bold px-2.5 py-1 rounded-full"
                style={{ backgroundColor: avgColor, color: textOnLevel(levelFromPct(avg)) }}
                data-testid="market-thermometer-overall"
              >
                Overall: {ratingFromPct(avg)} ({avg >= 0 ? "+" : ""}
                {avg.toFixed(2)}%)
              </div>
            )}
            <div className="hidden lg:flex flex-col gap-3 w-full max-w-[240px] mt-2" data-testid="thermo-left-extras">
              <TsxMarketStatus />
              <MarketPulse />
              {aiSlot}
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-4">
              <DailyInvestorQuote mood={moodFromPct(avg).mood} ready={avg !== null} notice={<PaydayBanner />} />
            </div>
            <TickerSearchBar />
          {SHOW_THERMOMETERS ? (
            <>
          <div className="grid grid-cols-4 gap-1 sm:gap-4 max-w-2xl mx-auto">
            <ThermoTube
              label="TSX"
              sub="Canada"
              pct={tsx.data?.changesPercentage ?? null}
              loading={tsx.isLoading}
              testId="thermo-tsx"
            />
            <ThermoTube
              label="BITCOIN"
              sub="BTC · 24 h"
              pct={btc.data?.changesPercentage ?? null}
              loading={btc.isLoading}
              testId="thermo-btc"
              scale={5}
            />
            <ThermoTube
              label="NASDAQ"
              sub="Composite"
              pct={nasdaq.data?.changesPercentage ?? null}
              loading={nasdaq.isLoading}
              testId="thermo-ixic"
            />
            <ThermoTube
              label="S&P 500"
              sub="USA"
              pct={sp500.data?.changesPercentage ?? null}
              loading={sp500.isLoading}
              testId="thermo-sp500"
            />
          </div>

          <div className="mt-3 flex items-center gap-2 max-w-md mx-auto">
            <span className="text-[10px] font-bold text-red-500">-2% or worse</span>
            <div className="flex-1 h-2 rounded-full bg-gradient-to-r from-red-600 via-yellow-500 to-green-600" />
            <span className="text-[10px] font-bold text-emerald-500">+2% or better</span>
          </div>
          <p className="text-[10px] text-muted-foreground text-center mt-1.5">
            Stock indexes: change since yesterday's close. Bitcoin: last 24 hours, scale ±5%. Updates every minute. For information only.
          </p>
            </>
          ) : (
            <MarketMiniCharts />
          )}
          <WorldTickerTape />
          <PortfolioTickerTape />
          <PcPortfolioExtras />
          </div>

          <div className="hidden lg:flex flex-col gap-3 w-full max-w-[240px]" data-testid="thermo-right-extras">
            <IncomeSidePanel />
          </div>
        </div>

        {/* Phones and tablets: the extras go under the thermometers so the top stays light */}
        <div className="lg:hidden mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="thermo-mobile-extras">
          <div className="flex flex-col gap-3">
            <TsxMarketStatus />
            <MarketPulse />
          </div>
          <IncomeSidePanel />
        </div>
      </CardContent>
    </Card>
  );
}


export type MarketMood = "very-strong" | "strong" | "neutral" | "weak" | "very-weak";

/** Overall market mood from the same index data as the thermometer (no extra network calls). */
export function useMarketMood(): { avg: number | null; mood: MarketMood; label: string; rgb: string; color: string } {
  // Same 3 indexes as the thermometer mood: TSX, S&P 500, Nasdaq (Bitcoin excluded)
  const tsx = useIndex("/api/tsx-index");
  const sp500 = useIndex("/api/us-index/sp500");
  const nasdaq = useIndex("/api/us-index/nasdaq");
  const vals = [tsx.data?.changesPercentage, sp500.data?.changesPercentage, nasdaq.data?.changesPercentage].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  return { avg, ...moodFromPct(avg) };
}

/** Same 5-level mood scale as the thermometer, for any % change (market or portfolio). */
export function moodFromPct(pct: number | null): { mood: MarketMood; label: string; rgb: string; color: string } {
  const label = pct === null ? "Neutral" : ratingFromPct(pct);
  const mood: MarketMood =
    label === "Very Strong" ? "very-strong" : label === "Strong" ? "strong" : label === "Weak" ? "weak" : label === "Very Weak" ? "very-weak" : "neutral";
  // Red (worse) -> yellow/orange (neutral) -> green (better).
  const HUE: Record<MarketMood, number> = { "very-strong": 135, strong: 100, neutral: 40, weak: 12, "very-weak": 0 };
  const [r, g, b] = hslToRgb(HUE[mood], 0.88, 0.5);
  return { mood, label, rgb: `${r}, ${g}, ${b}`, color: `rgb(${r}, ${g}, ${b})` };
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export const MOOD_FACE: Record<MarketMood, string> = {
  "very-strong": "/papabinz-avatar-vhappy.webp",
  strong: "/papabinz-avatar.png",
  neutral: "/papabinz-avatar-neutral.webp",
  weak: "/papabinz-avatar-worried.webp",
  "very-weak": "/papabinz-avatar-sad.webp",
};

const MOOD_WORDS: Record<MarketMood, string> = {
  "very-strong": "PapaBinZ is thrilled",
  strong: "PapaBinZ is happy",
  neutral: "PapaBinZ is calm",
  weak: "PapaBinZ is worried",
  "very-weak": "PapaBinZ is sad",
};

/** PapaBinZ face + flashing ring that follow today's market mood. */
export function MarketMoodAvatar() {
  const { mood, label, rgb } = useMarketMood();
  useEffect(() => {
    document.documentElement.style.setProperty("--mood-rgb", rgb);
  }, [rgb]);
  return (
    <div className="flex items-center gap-2" data-testid="thermo-mood-avatar" data-mood={mood}>
      <span className="relative inline-flex w-16 h-16 sm:w-20 sm:h-20 p-0.5 rounded-full btn-papabinz-mood-flash border-2 border-white/95 shrink-0">
        <img
          key={mood}
          src={MOOD_FACE[mood]}
          alt={`PapaBinZ mood: ${label}`}
          className="w-full h-full rounded-full object-cover papabinz-face-fade"
          draggable={false}
        />
      </span>
      <span className="text-xs sm:text-sm font-bold leading-tight" style={{ color: `rgb(${rgb})` }}>
        {MOOD_WORDS[mood]}
      </span>
    </div>
  );
}

/** PapaBinZ face that follows a portfolio's own % change today (not the stock market). */
export function PortfolioMoodFace({ pct, size = "md", testId }: { pct: number | null; size?: "sm" | "md"; testId?: string }) {
  const { mood, label, rgb } = moodFromPct(pct);
  const dim = size === "md" ? "w-16 h-16 sm:w-[72px] sm:h-[72px]" : "w-12 h-12 sm:w-14 sm:h-14";
  return (
    <div className="flex flex-col items-center gap-0.5" data-testid={testId} data-mood={mood} title={`Portfolio today: ${label}`}>
      <span
        className={`relative inline-flex ${dim} p-0.5 rounded-full btn-papabinz-mood-flash border-2 border-white/95 shrink-0`}
        style={{ ["--mood-rgb" as any]: rgb }}
      >
        <img
          key={mood}
          src={MOOD_FACE[mood]}
          alt={`PapaBinZ mood for this portfolio: ${label}`}
          className="w-full h-full rounded-full object-cover papabinz-face-fade"
          draggable={false}
        />
      </span>
      <span className="text-[10px] font-bold leading-none" style={{ color: `rgb(${rgb})` }}>
        {pct === null ? "No data" : label}
      </span>
    </div>
  );
}
