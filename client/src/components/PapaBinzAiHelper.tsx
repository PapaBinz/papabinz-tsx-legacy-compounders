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
 * Animated Waving Old Man SVG Avatar (PapaBinZ AI)
 */
export function WavingOldManSvg({ className = "w-11 h-11" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Subtle motion lines near waving hand */}
      <path
        d="M55 15 C57 17, 58 19, 58 22"
        stroke="#fef08a"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M59 12 C61 15, 62 18, 62 21"
        stroke="#fde047"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.85"
      />

      {/* Torso / Sweater */}
      <path
        d="M14 58 C14 47, 21 43, 30 43 C39 43, 46 47, 46 58 Z"
        fill="#1e3a8a"
      />
      {/* White shirt collar & red bow tie */}
      <path d="M25 43 L30 49 L35 43 Z" fill="#f8fafc" />
      <path d="M26 48 L30 46.5 L26 45 Z" fill="#ef4444" />
      <path d="M34 48 L30 46.5 L34 45 Z" fill="#ef4444" />
      <circle cx="30" cy="46.5" r="1.4" fill="#fca5a5" />

      {/* Waving Right Arm & Hand */}
      <g className="papabinz-waving-arm">
        <path
          d="M44 48 C49 42, 51 35, 51 27"
          stroke="#1e3a8a"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        {/* Hand */}
        <circle cx="51" cy="24" r="4.5" fill="#fed7aa" />
        {/* Friendly fingers */}
        <path
          d="M48.5 21 L47.5 18 M50.5 20 L50.5 17 M52.8 20.5 L53.5 17.8"
          stroke="#fed7aa"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>

      {/* Head with gentle bob */}
      <g className="papabinz-head-bob">
        {/* Ears */}
        <circle cx="17.5" cy="29" r="3" fill="#fdba74" />
        <circle cx="42.5" cy="29" r="3" fill="#fdba74" />

        {/* Side tufts of white hair */}
        <circle cx="17" cy="24" r="4.2" fill="#f1f5f9" />
        <circle cx="43" cy="24" r="4.2" fill="#f1f5f9" />
        <path
          d="M20 17 C24 13, 36 13, 40 17"
          stroke="#e2e8f0"
          strokeWidth="3.5"
          strokeLinecap="round"
        />

        {/* Face */}
        <ellipse cx="30" cy="28" rx="12.5" ry="13.5" fill="#fed7aa" />

        {/* Rosy cheeks */}
        <circle cx="22.5" cy="31" r="2" fill="#fb7185" opacity="0.45" />
        <circle cx="37.5" cy="31" r="2" fill="#fb7185" opacity="0.45" />

        {/* White fluffy beard */}
        <path
          d="M18.5 31 C18.5 41, 24 45.5, 30 45.5 C36 45.5, 41.5 41, 41.5 31 C39 34, 35 35, 30 35 C25 35, 21 34, 18.5 31 Z"
          fill="#f8fafc"
        />
        {/* Mustache */}
        <path
          d="M23 34 C25.5 31.8, 28.5 32.5, 30 34 C31.5 32.5, 34.5 31.8, 37 34 C35 35.8, 32 36, 30 34.8 C28 36, 25 35.8, 23 34 Z"
          fill="#ffffff"
        />
        {/* Warm smile */}
        <path
          d="M27.2 36.8 Q30 39.2 32.8 36.8"
          stroke="#9a3412"
          strokeWidth="1.6"
          strokeLinecap="round"
          fill="none"
        />

        {/* Glasses */}
        <circle
          cx="25"
          cy="27"
          r="3.8"
          fill="#ffffff"
          fillOpacity="0.45"
          stroke="#334155"
          strokeWidth="1.5"
        />
        <circle
          cx="35"
          cy="27"
          r="3.8"
          fill="#ffffff"
          fillOpacity="0.45"
          stroke="#334155"
          strokeWidth="1.5"
        />
        <line x1="28.8" y1="27" x2="31.2" y2="27" stroke="#334155" strokeWidth="1.5" />

        {/* Eyes */}
        <circle cx="25" cy="27" r="1.4" fill="#0f172a" />
        <circle cx="35" cy="27" r="1.4" fill="#0f172a" />

        {/* Friendly white eyebrows */}
        <path
          d="M21.5 22 Q25 20.5 28 22"
          stroke="#f8fafc"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M32 22 Q35 20.5 38.5 22"
          stroke="#f8fafc"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

/**
 * Prominent Red Flashing Waving Old Man "PapaBinZ AI" Button
 */
export function PapaBinzAiButton({
  onClick,
  isOpen,
}: {
  onClick: () => void;
  isOpen: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Ask PapaBinZ AI about TSX stocks, your portfolio, finance, or any topic (100% Free)"
      aria-label="Open PapaBinZ AI Helper"
      data-testid="btn-papabinz-ai"
      className={`group relative inline-flex items-center gap-2 pl-2 pr-3.5 py-1 rounded-full btn-papabinz-red-flash text-white border-2 border-white/90 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 ${
        isOpen ? "ring-4 ring-offset-2 ring-red-400 scale-105" : ""
      }`}
    >
      <div className="relative flex items-center justify-center w-11 h-11 rounded-full bg-white/15 border border-white/30 overflow-visible">
        <WavingOldManSvg className="w-11 h-11 drop-shadow" />
      </div>
      <div className="flex flex-col items-start text-left leading-tight">
        <span className="text-xs sm:text-sm font-extrabold tracking-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          PapaBinZ AI
        </span>
        <span className="text-[10px] font-bold text-yellow-200 tracking-wide uppercase">
          Free · Ask Me
        </span>
      </div>
    </button>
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
