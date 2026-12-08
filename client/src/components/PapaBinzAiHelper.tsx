import { useEffect, useRef, useState } from "react";
import type { StockScreenerRow } from "@shared/schema";
import { formatCAD, formatPct } from "@/lib/compounding";
import { computeStockRisk } from "@/components/RiskBadge";
import { fetchCustomCanadianStock } from "@/lib/customTicker";
import { loadPersonalPortfolio } from "@/components/PersonalPortfolioPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ExternalLink, Send, X, Sparkles, Loader2 } from "lucide-react";

/**
 * Sculpted 3D-Style Animated Waving Old Man SVG Avatar (PapaBinZ AI)
 */
export function WavingOldManSvg({ className = "w-12 h-12" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        {/* 3D Skin Gradient */}
        <radialGradient id="pb3dSkin" cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#ffedd5" />
          <stop offset="55%" stopColor="#fdba74" />
          <stop offset="100%" stopColor="#ea580c" stopOpacity="0.85" />
        </radialGradient>
        {/* 3D Beard / Hair Gradient */}
        <radialGradient id="pb3dBeard" cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="65%" stopColor="#e2e8f0" />
          <stop offset="100%" stopColor="#94a3b8" />
        </radialGradient>
        {/* 3D Navy Sweater Gradient */}
        <radialGradient id="pb3dSweater" cx="32%" cy="22%" r="75%">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="55%" stopColor="#1d4ed8" />
          <stop offset="100%" stopColor="#172554" />
        </radialGradient>
        {/* 3D Red Bow Tie Gradient */}
        <linearGradient id="pb3dBow" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fca5a5" />
          <stop offset="45%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#991b1b" />
        </linearGradient>
        {/* 3D Glasses Lens Reflection */}
        <linearGradient id="pb3dLens" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.8" />
          <stop offset="50%" stopColor="#bae6fd" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.15" />
        </linearGradient>
        {/* Soft 3D Drop Shadow Filter */}
        <filter id="pb3dShadow" x="-15%" y="-15%" width="130%" height="135%">
          <feDropShadow dx="0" dy="2" stdDeviation="1.8" floodColor="#0f172a" floodOpacity="0.45" />
        </filter>
      </defs>

      {/* Motion sparkles near waving hand */}
      <path
        d="M54.5 14.5 C56.8 16.5, 58 19, 58 22"
        stroke="#fef08a"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M58.8 11.5 C61.2 14.5, 62.2 17.8, 62.2 21"
        stroke="#fde047"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.88"
      />

      <g filter="url(#pb3dShadow)">
        {/* 3D Torso / Sweater */}
        <path
          d="M13 59 C13 46.5, 20.5 42, 30 42 C39.5 42, 47 46.5, 47 59 Z"
          fill="url(#pb3dSweater)"
        />
        {/* Subtle 3D chest highlight */}
        <ellipse cx="26" cy="51" rx="7" ry="4" fill="#60a5fa" opacity="0.25" />

        {/* Collar & 3D Red Bow Tie */}
        <path d="M24.5 42.5 L30 49.5 L35.5 42.5 Z" fill="#f8fafc" />
        <path d="M25 48.8 L30 46.8 L25 44.8 Z" fill="url(#pb3dBow)" />
        <path d="M35 48.8 L30 46.8 L35 44.8 Z" fill="url(#pb3dBow)" />
        <circle cx="30" cy="46.8" r="1.7" fill="#dc2626" />
        <circle cx="29.5" cy="46.3" r="0.6" fill="#fecaca" />

        {/* 3D Waving Right Arm & Hand */}
        <g className="papabinz-waving-arm">
          <path
            d="M44 48 C49.2 42, 51.5 34.8, 51.5 26.5"
            stroke="url(#pb3dSweater)"
            strokeWidth="7"
            strokeLinecap="round"
          />
          {/* White cuff */}
          <path
            d="M49.2 29.2 L53.6 28.5"
            stroke="#f8fafc"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {/* 3D Hand */}
          <circle cx="51.2" cy="23.5" r="4.8" fill="url(#pb3dSkin)" />
          <ellipse cx="49.8" cy="22" rx="1.6" ry="1.1" fill="#fff7ed" opacity="0.65" />
          {/* Friendly fingers */}
          <path
            d="M48.5 20.2 L47.2 17.2 M50.8 19.2 L50.8 16.2 M53.2 19.8 L54.2 17"
            stroke="#fdba74"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>

        {/* 3D Head with gentle bob */}
        <g className="papabinz-head-bob">
          {/* 3D Ears */}
          <circle cx="17" cy="29" r="3.4" fill="url(#pb3dSkin)" />
          <circle cx="43" cy="29" r="3.4" fill="url(#pb3dSkin)" />

          {/* 3D Side Tufts of White Hair */}
          <circle cx="16.8" cy="23.5" r="4.5" fill="url(#pb3dBeard)" />
          <circle cx="43.2" cy="23.5" r="4.5" fill="url(#pb3dBeard)" />
          <path
            d="M19.5 16.5 C24 12, 36 12, 40.5 16.5"
            stroke="url(#pb3dBeard)"
            strokeWidth="4"
            strokeLinecap="round"
          />

          {/* 3D Sculpted Head / Face */}
          <ellipse cx="30" cy="27.5" rx="12.8" ry="13.8" fill="url(#pb3dSkin)" />
          {/* Forehead 3D specular gloss */}
          <ellipse cx="26.5" cy="19.5" rx="5.2" ry="2.6" fill="#ffffff" opacity="0.38" />

          {/* Rosy 3D cheeks */}
          <circle cx="22.2" cy="30.8" r="2.5" fill="#fb7185" opacity="0.45" />
          <circle cx="37.8" cy="30.8" r="2.5" fill="#fb7185" opacity="0.45" />

          {/* 3D Fluffy White Beard */}
          <path
            d="M18 30.8 C18 41.5, 23.8 46.2, 30 46.2 C36.2 46.2, 42 41.5, 42 30.8 C39.2 34, 35 35.2, 30 35.2 C25 35.2, 20.8 34, 18 30.8 Z"
            fill="url(#pb3dBeard)"
          />
          {/* Beard 3D highlight */}
          <ellipse cx="27.5" cy="40.5" rx="4.5" ry="2.2" fill="#ffffff" opacity="0.6" />

          {/* 3D Mustache */}
          <path
            d="M22.5 34 C25.2 31.4, 28.4 32.2, 30 34 C31.6 32.2, 34.8 31.4, 37.5 34 C35.2 36, 32 36.2, 30 34.8 C28 36.2, 24.8 36, 22.5 34 Z"
            fill="#ffffff"
          />

          {/* 3D Nose */}
          <ellipse cx="30" cy="30.2" rx="2.3" ry="1.8" fill="#fb923c" />
          <ellipse cx="29.3" cy="29.6" rx="0.9" ry="0.6" fill="#ffedd5" opacity="0.8" />

          {/* Warm Smile */}
          <path
            d="M27.2 37 Q30 39.6 32.8 37"
            stroke="#9a3412"
            strokeWidth="1.7"
            strokeLinecap="round"
            fill="none"
          />

          {/* 3D Glasses with Lens Glint */}
          <circle
            cx="24.8"
            cy="26.5"
            r="4.1"
            fill="url(#pb3dLens)"
            stroke="#1e293b"
            strokeWidth="1.6"
          />
          <circle
            cx="35.2"
            cy="26.5"
            r="4.1"
            fill="url(#pb3dLens)"
            stroke="#1e293b"
            strokeWidth="1.6"
          />
          <line x1="28.9" y1="26.5" x2="31.1" y2="26.5" stroke="#1e293b" strokeWidth="1.6" />
          {/* Specular glints on lenses */}
          <path d="M22.6 24.6 L24.2 23.6" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
          <path d="M33 24.6 L34.6 23.6" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />

          {/* Sparkling Eyes */}
          <circle cx="24.8" cy="26.8" r="1.5" fill="#0f172a" />
          <circle cx="24.3" cy="26.2" r="0.5" fill="#ffffff" />
          <circle cx="35.2" cy="26.8" r="1.5" fill="#0f172a" />
          <circle cx="34.7" cy="26.2" r="0.5" fill="#ffffff" />

          {/* Friendly 3D White Eyebrows */}
          <path
            d="M21 21.4 Q24.8 19.6 28.2 21.4"
            stroke="#ffffff"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M31.8 21.4 Q35.2 19.6 39 21.4"
            stroke="#ffffff"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </g>
      </g>
    </svg>
  );
}

/**
 * Prominent 3D Red Flashing Waving Old Man "PapaBinZ AI" Button with Welcome Tooltip
 */
export function PapaBinzAiButton({
  onClick,
  isOpen,
}: {
  onClick: () => void;
  isOpen: boolean;
}) {
  const [showWelcome, setShowWelcome] = useState(true);

  return (
    <div className="relative inline-flex items-center group">
      {/* Welcome Speech-Bubble Tooltip (visible on arrival until clicked/dismissed, and on hover) */}
      {!isOpen && (
        <div
          className={`pointer-events-none absolute -top-11 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap rounded-xl border border-red-400/50 bg-slate-900 text-white px-3 py-1.5 text-[11px] font-semibold shadow-xl transition-all duration-200 ${
            showWelcome
              ? "opacity-100 translate-y-0"
              : "opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0"
          }`}
          data-testid="papabinz-ai-welcome-tooltip"
        >
          <span>Hi, I am PapaBinZ AI — Click to ask me anything for free</span>
          {/* Speech bubble arrow */}
          <span className="absolute left-1/2 -translate-x-1/2 -bottom-1.5 w-3 h-3 rotate-45 bg-slate-900 border-r border-b border-red-400/50" />
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          setShowWelcome(false);
          onClick();
        }}
        title="Ask PapaBinZ AI about TSX stocks, your portfolio, finance, or any topic (100% Free)"
        aria-label="Open PapaBinZ AI Helper"
        data-testid="btn-papabinz-ai"
        className={`relative inline-flex items-center gap-2 pl-1.5 pr-4 py-1 rounded-full btn-papabinz-red-flash text-white border-2 border-white/95 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 shadow-[inset_0_2px_4px_rgba(255,255,255,0.45),inset_0_-3px_6px_rgba(127,29,29,0.7)] ${
          isOpen ? "ring-4 ring-offset-2 ring-red-400 scale-105" : ""
        }`}
      >
        {/* 3D Glossy Medallion Frame for Waving Old Man */}
        <div className="relative flex items-center justify-center w-12 h-12 rounded-full bg-gradient-to-br from-white/35 via-red-400/20 to-red-950/60 border border-white/50 shadow-[inset_0_2px_5px_rgba(255,255,255,0.6),0_3px_8px_rgba(0,0,0,0.4)] overflow-visible">
          <WavingOldManSvg className="w-12 h-12" />
        </div>
        <div className="flex flex-col items-start text-left leading-tight">
          <span className="text-xs sm:text-sm font-extrabold tracking-tight drop-shadow-[0_2px_3px_rgba(0,0,0,0.65)]">
            PapaBinZ AI
          </span>
          <span className="text-[10px] font-bold text-yellow-200 tracking-wide uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]">
            3D · Free Helper
          </span>
        </div>
      </button>
    </div>
  );
}

interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  text: string;
  webQuery?: string;
}

const QUICK_PROMPTS = [
  "My portfolio total & dividends",
  "Top 5 safest TSX stocks",
  "Highest dividend yield TSX",
  "Compare RY vs TD",
  "Explain TFSA vs RRSP",
  "What is Covered Call ROC?",
];

const FINANCE_KB: Array<{ keywords: RegExp; answer: string }> = [
  {
    keywords: /\b(tfsa|celi|rrsp|reer|fhsa|celiapp)\b/i,
    answer:
      "Canadian Registered Accounts Summary:\n• TFSA (CELI): Contributions are after-tax, but all dividends and capital gains grow 100% tax-free and withdrawals never affect OAS or GIS.\n• RRSP (REER): Contributions reduce your taxable income today; investments grow tax-deferred until withdrawal (converted to a RRIF by age 71).\n• FHSA (CELIAPP): For first-time home buyers — tax-deductible like an RRSP and tax-free withdrawal for a qualifying home like a TFSA.\nFor Canadian dividend-growth stocks and monthly income ETFs, holding them in a TFSA avoids any tax on distributions.",
  },
  {
    keywords: /\b(drip|compound|compounding)\b/i,
    answer:
      "DRIP (Dividend Reinvestment Plan) automatically uses every cash dividend you receive to buy additional shares of the same stock or ETF. Over 20 to 25 years, reinvesting dividends creates a snowball effect: more shares pay more dividends, which buy even more shares — especially powerful with TSX dividend growers that raise their payout every year.",
  },
  {
    keywords: /\b(covered call|roc|return of capital|nav erosion|hhic|zwb)\b/i,
    answer:
      "Covered Call ETFs (like ZWB or HHIC) sell call options on stocks they hold to generate high monthly cash income. Key things to check:\n• Earned distribution vs Return of Capital (ROC): If a fund's net asset value (NAV) stays stable or rises over time, the distribution is well-supported. If the unit price steadily falls while paying high yield, part of the payout may be eroding capital.\n• Trade-off: Covered calls give higher income today in exchange for capping some upside during strong bull rallies.",
  },
  {
    keywords: /\b(mer|management expense|fee|fees)\b/i,
    answer:
      "MER (Management Expense Ratio) is the annual fee charged by an ETF, deducted automatically from the fund's returns. For example, a 0.20% MER costs $20 per year per $10,000 invested, while a 0.65% MER costs $65 per year. Individual TSX stocks have 0% MER.",
  },
  {
    keywords: /\b(ex-div|ex dividend|ex-dividend|record date)\b/i,
    answer:
      "The Ex-Dividend Date is the cutoff day to receive the next dividend payout. You must own the stock or ETF BEFORE the ex-dividend date (buy at least one trading day earlier) to receive that upcoming dividend. On the ex-dividend date itself, the stock price typically opens lower by roughly the dividend amount.",
  },
  {
    keywords: /\b(p\/e|pe ratio|price to earnings|payout ratio)\b/i,
    answer:
      "Key Valuation & Safety Ratios:\n• P/E Ratio (Price-to-Earnings): Share price divided by annual earnings per share. Lower P/E compared to historical average often signals better value.\n• Payout Ratio: Percentage of earnings paid out as dividends. For Canadian banks and railways, 40%–60% is generally comfortable; utilities and pipelines often run higher based on cash flow (AFFO/DCF).",
  },
  {
    keywords: /\b(superficial loss|tax loss|tax-loss)\b/i,
    answer:
      "Canada's Superficial Loss Rule prevents claiming a capital loss on a non-registered sale if you (or your spouse/TFSA/RRSP) buy back the same or identical security within 30 calendar days before or after the sale date.",
  },
  {
    keywords: /\b(dca|dollar cost|7th of month|monthly invest)\b/i,
    answer:
      "Dollar-Cost Averaging (DCA) means investing a fixed dollar amount on a regular schedule (such as the 7th of every month) regardless of whether the market is up or down. You automatically buy more shares when prices dip and fewer when prices are high, removing emotion from investing.",
  },
];

function formatStockSummary(s: StockScreenerRow): string {
  const risk = computeStockRisk(s);
  const parts: string[] = [
    `${s.shortTicker} — ${s.name}`,
    `• Price: ${formatCAD(s.price)} (${s.changesPercentage >= 0 ? "+" : ""}${s.changesPercentage.toFixed(2)}% today)`,
    `• Dividend Yield: ${s.dividendYieldTTM !== null ? formatPct(s.dividendYieldTTM) : "N/A"}`,
  ];
  if (s.dividendGrowth5Y !== null) {
    parts.push(`• 5Y Dividend Growth: ${formatPct(s.dividendGrowth5Y)}/yr`);
  }
  if (s.pe !== null) {
    parts.push(`• P/E Ratio: ${s.pe.toFixed(1)}x`);
  }
  parts.push(`• Risk Rating: ${risk.level}/5 (${risk.label})`);
  if (s.exDividendDate) {
    parts.push(`• Next/Recent Ex-Div: ${s.exDividendDate}`);
  }
  if (s.payoutMonths) {
    parts.push(`• Pays: ${s.payoutMonths}`);
  }
  return parts.join("\n");
}

export function PapaBinzAiChatModal({
  open,
  onClose,
  stocks,
}: {
  open: boolean;
  onClose: () => void;
  stocks: StockScreenerRow[];
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hello! I am PapaBinZ AI, your free helper. Ask me about any TSX stock or ETF (like RY, ENB, CNR, ZEB, HHIC), compare two tickers, ask about your private portfolio totals and dividends, or ask any general question on any topic.",
    },
  ]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open]);

  if (!open) return null;

  const answerQuestion = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setThinking(true);

    try {
      const lower = q.toLowerCase();
      let reply = "";

      // 1) Private Portfolio Questions (reads strictly from local browser storage)
      if (
        /\b(my portfolio|portfolio|pierre|flora|my dividend|my holdings|how much do i|my total)\b/i.test(
          q
        )
      ) {
        const saved = loadPersonalPortfolio();
        if (saved.length === 0) {
          reply =
            "Your Personal Investment Portfolio in this browser is currently empty. Click the Personal Investment Portfolio button to add your tickers and exact dollar amounts, and I can summarize your totals and dividend income anytime.";
        } else {
          const calc = (list: typeof saved) => {
            let total = 0;
            let annualDiv = 0;
            for (const it of list) {
              total += it.amountCad || 0;
              const live = stocks.find(
                (s) => s.symbol === it.symbol || s.shortTicker === it.shortTicker
              );
              const yld = live?.dividendYieldTTM ?? it.dividendYieldTTM ?? 0;
              if (yld > 0 && it.amountCad > 0) {
                annualDiv += (it.amountCad * yld) / 100;
              }
            }
            return { count: list.length, total, annualDiv, monthlyDiv: annualDiv / 12 };
          };
          const pierreList = saved.filter((it) => /\bpierre\b/i.test(it.note || ""));
          const floraList = saved.filter(
            (it) => !/\bpierre\b/i.test(it.note || "") && /\bflora\b/i.test(it.note || "")
          );
          const allStats = calc(saved);

          if (pierreList.length > 0 && floraList.length > 0) {
            const p = calc(pierreList);
            const f = calc(floraList);
            const combTotal = p.total + f.total;
            const combDiv = p.annualDiv + f.annualDiv;
            reply = [
              "Private Portfolio Summary (from your browser only):",
              `• Pierre Portfolio (${p.count} tickers): $${p.total.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Est. Div: $${Math.round(p.annualDiv).toLocaleString("en-CA")}/yr ($${Math.round(p.monthlyDiv).toLocaleString("en-CA")}/mo)`,
              `• Flora Portfolio (${f.count} tickers): $${f.total.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Est. Div: $${Math.round(f.annualDiv).toLocaleString("en-CA")}/yr ($${Math.round(f.monthlyDiv).toLocaleString("en-CA")}/mo)`,
              `• Pierre + Flora Combined (${p.count + f.count} tickers): $${combTotal.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Est. Div: $${Math.round(combDiv).toLocaleString("en-CA")}/yr ($${Math.round(combDiv / 12).toLocaleString("en-CA")}/mo)`,
            ].join("\n");
          } else {
            reply = [
              `Your Private Portfolio (${allStats.count} saved tickers):`,
              `• Total Value: $${allStats.total.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
              `• Est. Annual Dividends: $${Math.round(allStats.annualDiv).toLocaleString("en-CA")}/yr ($${Math.round(allStats.monthlyDiv).toLocaleString("en-CA")}/mo)`,
              `• Tickers: ${saved.map((s) => s.shortTicker).join(", ")}`,
            ].join("\n");
          }
        }
      }

      // 2) Top Rankings / Screener queries
      if (!reply && /\b(safest|lowest risk|defensive|low risk)\b/i.test(q)) {
        const safest = [...stocks]
          .map((s) => ({ s, risk: computeStockRisk(s) }))
          .sort((a, b) => a.risk.level - b.risk.level || (b.s.buffettScore ?? 0) - (a.s.buffettScore ?? 0))
          .slice(0, 5);
        reply =
          "Top 5 Lowest-Risk TSX Dividend Leaders right now:\n" +
          safest
            .map(
              ({ s, risk }, i) =>
                `${i + 1}. ${s.shortTicker} (${s.name}) — Risk ${risk.level}/5, Price ${formatCAD(s.price)}, Yield ${s.dividendYieldTTM !== null ? formatPct(s.dividendYieldTTM) : "N/A"}`
            )
            .join("\n");
      }

      if (!reply && /\b(highest yield|best dividend|top dividend|highest dividend)\b/i.test(q)) {
        const topYield = [...stocks]
          .filter((s) => s.dividendYieldTTM !== null)
          .sort((a, b) => (b.dividendYieldTTM ?? 0) - (a.dividendYieldTTM ?? 0))
          .slice(0, 5);
        reply =
          "Top 5 Highest Dividend Yields in your TSX Screener:\n" +
          topYield
            .map(
              (s, i) =>
                `${i + 1}. ${s.shortTicker} (${s.name}) — Yield ${formatPct(s.dividendYieldTTM!)}, Price ${formatCAD(s.price)}`
            )
            .join("\n");
      }

      if (!reply && /\b(top 5|top pick|best stock|best tsx)\b/i.test(q)) {
        const top5 = [...stocks]
          .sort((a, b) => (b.buffettScore ?? 0) - (a.buffettScore ?? 0))
          .slice(0, 5);
        reply =
          "Top 5 Quality & Value TSX Compounders today:\n" +
          top5
            .map(
              (s, i) =>
                `${i + 1}. ${s.shortTicker} (${s.name}) — Price ${formatCAD(s.price)}, Yield ${s.dividendYieldTTM !== null ? formatPct(s.dividendYieldTTM) : "N/A"}, Score ${s.buffettScore ?? "N/A"}`
            )
            .join("\n");
      }

      // 3) Ticker lookup & comparison (from live screener OR any Canadian ticker via API)
      if (!reply) {
        const matchedStocks: StockScreenerRow[] = [];
        const tokens = q
          .toUpperCase()
          .replace(/[^A-Z0-9.\s]/g, " ")
          .split(/\s+/)
          .filter((t) => t.length >= 2 && t.length <= 7);

        for (const s of stocks) {
          const st = s.shortTicker.toUpperCase();
          const sym = s.symbol.toUpperCase();
          if (
            tokens.includes(st) ||
            tokens.includes(sym) ||
            (s.name.length > 5 && lower.includes(s.name.toLowerCase()))
          ) {
            if (!matchedStocks.some((m) => m.symbol === s.symbol)) {
              matchedStocks.push(s);
            }
          }
        }

        // If user asked about a specific Canadian ticker not in screener (e.g., ZEB, HHIC, VDY)
        if (matchedStocks.length === 0) {
          const stopWords = new Set([
            "WHAT", "HOW", "WHY", "WHO", "WHEN", "WHERE", "IS", "ARE", "THE", "FOR",
            "AND", "OR", "VS", "ABOUT", "TELL", "ME", "CAN", "YOU", "BEST", "GOOD",
            "STOCK", "ETF", "TSX", "CANADA", "CANADIAN", "PRICE", "YIELD", "DIVIDEND",
            "COMPARE", "EXPLAIN", "FREE", "HELP", "MONEY", "BUY", "SELL", "HOLD",
          ]);
          const candidateTickers = tokens.filter(
            (t) => /^[A-Z]{2,5}(\.TO)?$/.test(t) && !stopWords.has(t)
          );
          if (candidateTickers.length > 0 && candidateTickers.length <= 2) {
            for (const cand of candidateTickers) {
              const fetched = await fetchCustomCanadianStock(cand);
              if (fetched) matchedStocks.push(fetched);
            }
          }
        }

        if (matchedStocks.length >= 2) {
          const [a, b] = matchedStocks;
          reply = [
            `Side-by-Side Comparison: ${a.shortTicker} vs ${b.shortTicker}`,
            "",
            formatStockSummary(a),
            "",
            formatStockSummary(b),
          ].join("\n");
        } else if (matchedStocks.length === 1) {
          reply = formatStockSummary(matchedStocks[0]);
        }
      }

      // 4) Built-in Canadian Finance Knowledge Base
      if (!reply) {
        const hit = FINANCE_KB.find((item) => item.keywords.test(q));
        if (hit) {
          reply = hit.answer;
        }
      }

      // 5) Any Other Topic -> Free Perplexity Web AI handoff
      if (!reply) {
        reply = `That is a great general question outside the built-in TSX finance database. Click the free button below to get a full AI answer on "${q}" right away at zero cost.`;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: reply,
          webQuery: q,
        },
      ]);
    } finally {
      setThinking(false);
    }
  };

  return (
    <div
      className="fixed bottom-4 right-4 z-50 w-[min(430px,calc(100vw-24px))] rounded-2xl border-2 border-red-500/50 bg-card text-card-foreground shadow-2xl flex flex-col overflow-hidden"
      style={{ maxHeight: "min(620px, calc(100vh - 96px))" }}
      data-testid="papabinz-ai-modal"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-gradient-to-r from-red-600 to-rose-600 text-white">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-9 h-9 rounded-full bg-white/15 border border-white/30 flex items-center justify-center shrink-0">
            <WavingOldManSvg className="w-9 h-9" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold leading-tight flex items-center gap-1.5">
              <span>PapaBinZ AI Helper</span>
              <Badge className="text-[10px] px-1.5 py-0 h-4 bg-white/20 text-white border-0">
                100% Free
              </Badge>
            </div>
            <div className="text-[11px] text-red-100 truncate">
              Live TSX · Private Portfolio · Any Topic
            </div>
          </div>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={onClose}
          className="h-7 w-7 text-white hover:bg-white/20 shrink-0"
          aria-label="Close PapaBinZ AI"
          data-testid="btn-close-papabinz-ai"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      {/* Quick Starter Chips */}
      <div className="px-3 py-2 border-b bg-muted/30 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => void answerQuestion(prompt)}
            className="text-[11px] font-medium px-2 py-0.5 rounded-full border bg-background hover:bg-red-500/10 hover:border-red-500/40 transition-colors cursor-pointer"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
          >
            <div
              className={`max-w-[90%] rounded-xl px-3 py-2 whitespace-pre-line leading-relaxed ${
                m.role === "user"
                  ? "bg-red-600 text-white font-medium"
                  : "bg-muted/70 text-foreground border"
              }`}
            >
              {m.text}
              {m.role === "assistant" && m.webQuery && (
                <div className="mt-2 pt-2 border-t border-border/60">
                  <a
                    href={`https://www.perplexity.ai/search?q=${encodeURIComponent(m.webQuery)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline"
                    data-testid="link-ask-free-web-ai"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Ask Free Perplexity AI (Full Web Answer)</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
          </div>
        ))}
        {thinking && (
          <div className="flex items-center gap-1.5 text-muted-foreground text-xs px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Checking live TSX data...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void answerQuestion(input);
        }}
        className="p-2.5 border-t bg-card flex items-center gap-2"
      >
        <Input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about any TSX stock, your portfolio, or any topic..."
          className="h-9 text-xs flex-1"
          data-testid="input-papabinz-ai-question"
        />
        <Button
          type="submit"
          size="sm"
          disabled={thinking || !input.trim()}
          className="h-9 px-3 bg-red-600 hover:bg-red-700 text-white border-0 shrink-0 gap-1"
          data-testid="btn-send-papabinz-ai"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Ask</span>
        </Button>
      </form>

      <div className="px-3 py-1 bg-muted/40 border-t text-[10px] text-muted-foreground text-center">
        For informational and educational purposes only. Not financial advice.
      </div>
    </div>
  );
}
