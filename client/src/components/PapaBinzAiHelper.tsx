import { useEffect, useRef, useState } from "react";
import type { StockScreenerRow } from "@shared/schema";
import { formatCAD, formatPct } from "@/lib/compounding";
import { computeStockRisk } from "@/components/RiskBadge";
import { fetchCustomCanadianStock } from "@/lib/customTicker";
import { API_BASE } from "@/lib/presence";
import { loadPersonalPortfolio } from "@/components/PersonalPortfolioPanel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useAppLang } from "@/lib/i18n";
import { useMarketMood } from "@/components/MarketThermometer";
import { ExternalLink, Send, X, Sparkles, Loader2, Minus, Maximize2, Move } from "lucide-react";

/**
 * Custom PapaBinZ Portrait Avatar with Animated 3D Waving Hand
 */
function MoodNote() {
  const { avg, label } = useMarketMood();
  if (avg === null) return null;
  return (
    <span className="font-normal opacity-90">
      Market today: {label} ({avg >= 0 ? "+" : ""}
      {avg.toFixed(2)}%)
    </span>
  );
}


export function WavingOldManSvg({ className = "w-12 h-12" }: { className?: string }) {
  return (
    <div className={`relative inline-flex items-center justify-center ${className}`}>
      {/* Circular 3D Glossy Portrait Frame */}
      <div className="w-full h-full rounded-full overflow-hidden border-2 border-white/85 shadow-[0_3px_10px_rgba(0,0,0,0.45),inset_0_2px_4px_rgba(255,255,255,0.5)] bg-slate-100 papabinz-head-bob">
        {/* The AI button keeps the original PapaBinZ face and a green ring, for positivity. */}
        <img
          src="/papabinz-avatar.png"
          alt="PapaBinZ AI"
          className="w-full h-full object-cover scale-105 papabinz-face-fade"
          draggable={false}
          data-testid="img-papabinz-face"
        />
      </div>

      {/* Animated 3D Waving Hand Badge overlapping bottom-right */}
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-7 h-7 absolute -right-2 -bottom-1.5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.55)] pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="pbHandSkin" cx="35%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#ffedd5" />
            <stop offset="55%" stopColor="#fdba74" />
            <stop offset="100%" stopColor="#ea580c" />
          </radialGradient>
        </defs>
        {/* Motion wave arcs */}
        <path
          d="M27.5 6.5 C30 8.5, 31 11, 31 13.5"
          stroke="#fef08a"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M30.5 4.2 C33.2 6.8, 34.4 10, 34.2 13"
          stroke="#fde047"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.9"
        />
        {/* Animated Waving Hand */}
        <g
          style={{
            transformOrigin: "16px 28px",
            animation: "papabinzWave 1.3s ease-in-out infinite",
          }}
        >
          {/* Wrist */}
          <rect x="13" y="22" width="7" height="7" rx="3" fill="#1e293b" stroke="#ffffff" strokeWidth="1.2" />
          {/* Palm */}
          <ellipse cx="16.5" cy="19.5" rx="6.5" ry="6.2" fill="url(#pbHandSkin)" stroke="#9a3412" strokeWidth="1" />
          {/* Fingers */}
          <rect x="10.2" y="10.5" width="3" height="8.5" rx="1.5" transform="rotate(-14 10.2 10.5)" fill="url(#pbHandSkin)" stroke="#9a3412" strokeWidth="0.9" />
          <rect x="13.8" y="8.2" width="3" height="9.8" rx="1.5" transform="rotate(-4 13.8 8.2)" fill="url(#pbHandSkin)" stroke="#9a3412" strokeWidth="0.9" />
          <rect x="17.5" y="8.6" width="3" height="9.5" rx="1.5" transform="rotate(6 17.5 8.6)" fill="url(#pbHandSkin)" stroke="#9a3412" strokeWidth="0.9" />
          <rect x="20.8" y="10.8" width="2.8" height="8" rx="1.4" transform="rotate(16 20.8 10.8)" fill="url(#pbHandSkin)" stroke="#9a3412" strokeWidth="0.9" />
          {/* Thumb */}
          <rect x="7.8" y="17" width="3.2" height="6.8" rx="1.6" transform="rotate(-48 7.8 17)" fill="url(#pbHandSkin)" stroke="#9a3412" strokeWidth="0.9" />
          {/* 3D specular highlight on palm */}
          <ellipse cx="15.2" cy="18.2" rx="2.4" ry="1.6" fill="#ffffff" opacity="0.45" />
        </g>
      </svg>
    </div>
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
  return (
    <div className="relative inline-flex items-center group">
      {/* Hover-only Speech-Bubble Tooltip */}
      {!isOpen && (
        <div
          className="pointer-events-none absolute -top-11 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap rounded-xl border border-red-400/50 bg-slate-900 text-white px-3 py-1.5 text-[11px] font-semibold shadow-xl transition-all duration-200 opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0"
          data-testid="papabinz-ai-welcome-tooltip"
        >
          <span>Hi, I am PapaBinZ AI. <MoodNote /></span>
          {/* Speech bubble arrow */}
          <span className="absolute left-1/2 -translate-x-1/2 -bottom-1.5 w-3 h-3 rotate-45 bg-slate-900 border-r border-b border-red-400/50" />
        </div>
      )}

      <button
        type="button"
        onClick={onClick}
        aria-label="Open PapaBinZ AI Helper"
        data-testid="btn-papabinz-ai"
        className={`relative inline-flex items-center justify-center w-14 h-14 p-0.5 rounded-full btn-papabinz-mood-flash papabinz-ai-ring-green border-2 border-white/95 cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 overflow-visible ${
          isOpen ? "ring-4 ring-offset-2 ring-red-400 scale-105" : ""
        }`}
      >
        <WavingOldManSvg className="w-full h-full" />
      </button>
    </div>
  );
}

/**
 * Floating PapaBinZ AI face button: always visible (fixed on screen),
 * defaults to the right edge, can be dragged anywhere. Position is saved
 * privately in this browser. Double-click resets to the default spot.
 */
const FAB_POS_KEY = "papabinz_ai_fab_pos_v1";
const FAB_SIZE = 64;

function clampFab(x: number, y: number) {
  const w = typeof window !== "undefined" ? window.innerWidth : 1024;
  const h = typeof window !== "undefined" ? window.innerHeight : 768;
  return {
    x: Math.min(Math.max(8, x), Math.max(8, w - FAB_SIZE - 8)),
    y: Math.min(Math.max(8, y), Math.max(8, h - FAB_SIZE - 8)),
  };
}

function defaultFabPos() {
  const w = typeof window !== "undefined" ? window.innerWidth : 1024;
  const h = typeof window !== "undefined" ? window.innerHeight : 768;
  return clampFab(w - FAB_SIZE - 16, Math.round(h * 0.55));
}

export function FloatingPapaBinzAiButton({
  onClick,
  isOpen,
}: {
  onClick: () => void;
  isOpen: boolean;
}) {
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = localStorage.getItem(FAB_POS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p?.x === "number" && typeof p?.y === "number") return clampFab(p.x, p.y);
      }
    } catch {}
    return defaultFabPos();
  });
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const fix = () => setPos((p) => clampFab(p.x, p.y));
    window.addEventListener("resize", fix);
    return () => window.removeEventListener("resize", fix);
  }, []);

  const save = (p: { x: number; y: number }) => {
    try {
      localStorage.setItem(FAB_POS_KEY, JSON.stringify(p));
    } catch {}
  };

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 6) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    setPos(clampFab(e.clientX - d.dx, e.clientY - d.dy));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (d?.moved) {
      setDragging(false);
      setPos((p) => {
        save(p);
        return p;
      });
    } else {
      onClick();
    }
  };

  return (
    <div
      className="fixed z-40 group select-none"
      style={{ left: pos.x, top: pos.y, width: FAB_SIZE, height: FAB_SIZE, touchAction: "none" }}
      data-testid="papabinz-ai-fab"
    >
      {!isOpen && !dragging && (
        <div
          className="pointer-events-none absolute -top-11 right-0 z-30 whitespace-nowrap rounded-xl border border-red-400/50 bg-slate-900 text-white px-3 py-1.5 text-[11px] font-semibold shadow-xl transition-all duration-200 opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0"
          data-testid="papabinz-ai-welcome-tooltip"
        >
          <span>Hi, I am PapaBinZ AI. <MoodNote /></span>
        </div>
      )}
      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
        onDoubleClick={() => {
          const p = defaultFabPos();
          setPos(p);
          save(p);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onClick();
          }
        }}
        aria-label="Open PapaBinZ AI Helper (drag to move)"
        title="PapaBinZ AI - click to chat, drag to move"
        data-testid="btn-papabinz-ai"
        className={`relative inline-flex items-center justify-center w-full h-full p-0.5 rounded-full btn-papabinz-mood-flash papabinz-ai-ring-green border-2 border-white/95 overflow-visible ${
          dragging ? "cursor-grabbing scale-110" : "cursor-pointer hover:scale-105"
        } transition-transform ${isOpen ? "ring-4 ring-offset-2 ring-red-400" : ""}`}
      >
        <WavingOldManSvg className="w-full h-full pointer-events-none" />
      </button>
    </div>
  );
}

/** Light formatter: **bold**, strips stray markdown symbols and table pipes */
function renderRichText(text: string) {
  const clean = text
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}.*\n?/gm, "")
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_m, row: string) =>
      row.split("|").map((c) => c.trim()).filter(Boolean).join(" · ")
    )
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^[ \t]*[-*][ \t]+/gm, "• ")
    .replace(/(^|[^*])\*(?!\*)([^*\n]+)\*(?!\*)/g, "$1$2")
    .replace(/\n{3,}/g, "\n\n");
  const parts = clean.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-bold">{part.slice(2, -2)}</strong>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  text: string;
  webQuery?: string;
  /** About the visitor's portfolio: stays on this device, never sent to the AI or to the translator. */
  isPrivate?: boolean;
}

const PORTFOLIO_QUESTION =
  /\b(my portfolio|portfolio|portefeuille|pierre|flora|my dividend|my holdings|how much do i|my total)\b/i;

const QUICK_PROMPTS = [
  "How is the stock market today?",
  "My portfolio total & dividends",
  "Top 5 safest TSX stocks",
  "Highest dividend yield TSX",
  "Compare RY vs TD",
  "Explain TFSA vs RRSP",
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

const RISK_FR: Record<string, string> = { "Very Low": "Très faible", Low: "Faible", Moderate: "Modéré", Elevated: "Élevé", High: "Très élevé" };

function formatStockSummary(s: StockScreenerRow, fr = false): string {
  const risk = computeStockRisk(s);
  const x = s as StockScreenerRow & { dividendGrowth5Y?: number | null; payoutMonths?: string | null };
  const chg = typeof s.changesPercentage === "number" ? s.changesPercentage : 0;
  const na = fr ? "N/D" : "N/A";
  const parts: string[] = [
    `${s.shortTicker} — ${s.name}`,
    fr
      ? `• Prix : ${formatCAD(s.price)} (${chg >= 0 ? "+" : ""}${chg.toFixed(2)} % aujourd'hui)`
      : `• Price: ${formatCAD(s.price)} (${chg >= 0 ? "+" : ""}${chg.toFixed(2)}% today)`,
    `• ${fr ? "Rendement du dividende :" : "Dividend Yield:"} ${s.dividendYieldTTM != null ? formatPct(s.dividendYieldTTM) : na}`,
  ];
  if (typeof x.dividendGrowth5Y === "number") {
    parts.push(fr ? `• Croissance du dividende 5 ans : ${formatPct(x.dividendGrowth5Y)}/an` : `• 5Y Dividend Growth: ${formatPct(x.dividendGrowth5Y)}/yr`);
  }
  if (typeof s.pe === "number") {
    parts.push(fr ? `• Ratio cours/bénéfice : ${s.pe.toFixed(1)}x` : `• P/E Ratio: ${s.pe.toFixed(1)}x`);
  }
  parts.push(fr ? `• Niveau de risque : ${risk.level}/5 (${RISK_FR[risk.label] ?? risk.label})` : `• Risk Rating: ${risk.level}/5 (${risk.label})`);
  if (s.exDividendDate) {
    parts.push(fr ? `• Date ex-dividende (prochaine ou récente) : ${s.exDividendDate}` : `• Next/Recent Ex-Div: ${s.exDividendDate}`);
  }
  if (x.payoutMonths) {
    parts.push(fr ? `• Versements : ${x.payoutMonths}` : `• Pays: ${x.payoutMonths}`);
  }
  return parts.join("\n");
}

export function PapaBinzAiChatModal({
  open,
  onClose,
  stocks,
  docked = false,
}: {
  open: boolean;
  onClose: () => void;
  stocks: StockScreenerRow[];
  /** Docked = always-open chat box inside the page (PC main page), no drag, no close. */
  docked?: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number; id: number } | null>(null);
  const POS_KEY = "papabinz_ai_box_pos_v1";
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const raw = localStorage.getItem(POS_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      return typeof p?.x === "number" && typeof p?.y === "number" ? p : null;
    } catch {
      return null;
    }
  });
  const [minimized, setMinimized] = useState(false);
  const lang = useAppLang();
  const [expanded, setExpanded] = useState(false);
  // Docked box: its bottom lines up exactly with the bottom of the Dividend Telemetry box (PC symmetry)
  const dockRef = useRef<HTMLDivElement | null>(null);
  const [dockH, setDockH] = useState<number | null>(null);
  useEffect(() => {
    if (!docked) return;
    const fit = () => {
      const box = dockRef.current;
      const tel = (document.querySelector('[data-testid="dividend-telemetry"]') ??
        document.querySelector('[data-testid="thermo-right-extras"] > :last-child')) as HTMLElement | null;
      if (!box || !box.offsetParent) return;
      if (!tel) return setDockH(330);
      const target = Math.round(tel.getBoundingClientRect().bottom - box.getBoundingClientRect().top);
      setDockH(target >= 260 ? target : 260);
    };
    fit();
    const ro = new ResizeObserver(fit);
    const right = document.querySelector('[data-testid="thermo-right-extras"]');
    if (right) ro.observe(right);
    if (document.body) ro.observe(document.body);
    window.addEventListener("resize", fit);
    const t = window.setInterval(fit, 3000); // panels above can change height (live data, sync)
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
      window.clearInterval(t);
    };
  }, [docked, expanded]);

  const clampPos = (x: number, y: number) => {
    const el = boxRef.current;
    const w = el?.offsetWidth ?? 320;
    const h = el?.offsetHeight ?? 80;
    const maxX = Math.max(4, window.innerWidth - w - 4);
    const maxY = Math.max(4, window.innerHeight - Math.min(h, 72) - 4);
    return { x: Math.min(Math.max(4, x), maxX), y: Math.min(Math.max(4, y), maxY) };
  };

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    setPos(clampPos(e.clientX - d.dx, e.clientY - d.dy));
  };
  const onDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch { /* ignore */ }
  };

  // Save position privately in this browser
  useEffect(() => {
    try {
      if (pos) localStorage.setItem(POS_KEY, JSON.stringify(pos));
      else localStorage.removeItem(POS_KEY);
    } catch { /* ignore */ }
  }, [pos]);

  // Keep the box on screen when the window is resized or the box changes size
  useEffect(() => {
    if (!open) return;
    const fix = () => setPos((p) => (p ? clampPos(p.x, p.y) : p));
    fix();
    window.addEventListener("resize", fix);
    return () => window.removeEventListener("resize", fix);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, minimized]);

  useEffect(() => {
    // Scroll only inside the chat list (never the whole page)
    const el = listRef.current;
    if ((open || docked) && !minimized && el) el.scrollTop = el.scrollHeight;
  }, [messages, open, minimized, thinking, docked]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  if (!open && !docked) return null;

  const answerQuestion = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q) return;

    const isPrivate = PORTFOLIO_QUESTION.test(q);
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      text: q,
      isPrivate,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setThinking(true);

    try {
      const lower = q.toLowerCase();
      let reply = "";
      let answeredByLiveAi = false;

      // 1) Private Portfolio Questions (kept strictly in browser localStorage)
      if (isPrivate) {
        const saved = loadPersonalPortfolio();
        if (saved.length === 0) {
          reply = lang === "fr"
            ? "Votre portefeuille est vide dans ce navigateur. Cliquez sur le bouton du portefeuille personnel pour ajouter vos titres et leurs montants, et je pourrai résumer vos totaux et vos dividendes."
            : "Your Personal Investment Portfolio in this browser is currently empty. Click the Personal Investment Portfolio button to add your tickers and exact dollar amounts, and I can summarize your totals and dividend income anytime.";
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
            const m2 = (v: number) => v.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " $";
            const m0 = (v: number) => Math.round(v).toLocaleString("fr-CA") + " $";
            reply = lang === "fr" ? [
              "Résumé privé du portefeuille (dans votre navigateur seulement) :",
              `• Pierre (${p.count} titres) : ${m2(p.total)} | Div. estimés : ${m0(p.annualDiv)}/an (${m0(p.monthlyDiv)}/mois)`,
              `• Flora (${f.count} titres) : ${m2(f.total)} | Div. estimés : ${m0(f.annualDiv)}/an (${m0(f.monthlyDiv)}/mois)`,
              `• Pierre + Flora (${p.count + f.count} titres) : ${m2(combTotal)} | Div. estimés : ${m0(combDiv)}/an (${m0(combDiv / 12)}/mois)`,
            ].join("\n") : [
              "Private Portfolio Summary (from your browser only):",
              `• Pierre Portfolio (${p.count} tickers): $${p.total.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Est. Div: $${Math.round(p.annualDiv).toLocaleString("en-CA")}/yr ($${Math.round(p.monthlyDiv).toLocaleString("en-CA")}/mo)`,
              `• Flora Portfolio (${f.count} tickers): $${f.total.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Est. Div: $${Math.round(f.annualDiv).toLocaleString("en-CA")}/yr ($${Math.round(f.monthlyDiv).toLocaleString("en-CA")}/mo)`,
              `• Pierre + Flora Combined (${p.count + f.count} tickers): $${combTotal.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | Est. Div: $${Math.round(combDiv).toLocaleString("en-CA")}/yr ($${Math.round(combDiv / 12).toLocaleString("en-CA")}/mo)`,
            ].join("\n");
          } else {
            const m2 = (v: number) => v.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " $";
            const m0 = (v: number) => Math.round(v).toLocaleString("fr-CA") + " $";
            reply = lang === "fr" ? [
              `Votre portefeuille privé (${allStats.count} titres) :`,
              `• Valeur totale : ${m2(allStats.total)}`,
              `• Dividendes annuels estimés : ${m0(allStats.annualDiv)}/an (${m0(allStats.monthlyDiv)}/mois)`,
              `• Titres : ${saved.map((s) => s.shortTicker).join(", ")}`,
            ].join("\n") : [
              `Your Private Portfolio (${allStats.count} saved tickers):`,
              `• Total Value: $${allStats.total.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
              `• Est. Annual Dividends: $${Math.round(allStats.annualDiv).toLocaleString("en-CA")}/yr ($${Math.round(allStats.monthlyDiv).toLocaleString("en-CA")}/mo)`,
              `• Tickers: ${saved.map((s) => s.shortTicker).join(", ")}`,
            ].join("\n");
          }
        }
      }

      // 1A) Full Conversational AI via Groq backend (with live TSX market context)
      if (!reply && !isPrivate) {
        try {
          const aiRes = await fetch(`${API_BASE}/api/ai-chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              question: q,
              history: messages.filter((m) => !m.isPrivate).slice(-6).map((m) => ({ role: m.role, text: m.text })),
            }),
          });
          if (aiRes.ok) {
            const aiData = await aiRes.json();
            if (aiData?.ok && typeof aiData.answer === "string" && aiData.answer.trim()) {
              reply = aiData.answer.trim();
              answeredByLiveAi = true;
            }
          }
        } catch {
          // Gracefully fall back to built-in free market helper below
        }
      }

      // 1B) Fallback: Live Stock Market Today / TSX Summary / Top Gainers & Losers
      if (
        !reply &&
        /\b(stock market|market today|tsx today|how is the market|market doing|gainers|losers|biggest movers|market summary|sectors today|bourse)\b/i.test(
          q
        )
      ) {
        let tsxLine = "";
        try {
          const idxRes = await fetch(`${API_BASE}/api/tsx-index`);
          if (idxRes.ok) {
            const idx = await idxRes.json();
            if (typeof idx?.price === "number") {
              const chg = typeof idx.change === "number" ? idx.change : 0;
              const pct = typeof idx.changesPercentage === "number" ? idx.changesPercentage : 0;
              const dir = chg >= 0 ? "UP" : "DOWN";
              tsxLine = `• S&P/TSX Composite: ${idx.price.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${chg >= 0 ? "+" : ""}${chg.toFixed(2)} pts / ${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%) — Market is ${dir} today`;
            }
          }
        } catch {
          // fall back to screener breadth
        }

        const withMove = stocks.filter((s) => typeof s.changesPercentage === "number");
        const upCount = withMove.filter((s) => s.changesPercentage > 0.005).length;
        const downCount = withMove.filter((s) => s.changesPercentage < -0.005).length;
        const sortedByMove = [...withMove].sort(
          (a, b) => b.changesPercentage - a.changesPercentage
        );
        const topGainers = sortedByMove.slice(0, 3);
        const topLosers = sortedByMove.slice(-3).reverse();

        // Sector averages
        const sectorMap = new Map<string, number[]>();
        for (const s of withMove) {
          if (!s.sector) continue;
          const arr = sectorMap.get(s.sector) ?? [];
          arr.push(s.changesPercentage);
          sectorMap.set(s.sector, arr);
        }
        const sectorAvgs = Array.from(sectorMap.entries())
          .map(([sec, vals]) => ({
            sec,
            avg: vals.reduce((a, b) => a + b, 0) / vals.length,
          }))
          .sort((a, b) => b.avg - a.avg);

        const lines: string[] = ["Live Canadian Stock Market Summary Today:"];
        if (tsxLine) lines.push(tsxLine);
        lines.push(
          `• TSX Dividend Leaders Breadth: ${upCount} Up · ${downCount} Down (${withMove.length} tracked)`
        );
        if (topGainers.length > 0) {
          lines.push(
            "• Top Gainers Today: " +
              topGainers
                .map(
                  (s) =>
                    `${s.shortTicker} (${s.changesPercentage >= 0 ? "+" : ""}${s.changesPercentage.toFixed(2)}%)`
                )
                .join(", ")
          );
        }
        if (topLosers.length > 0) {
          lines.push(
            "• Biggest Pullbacks Today: " +
              topLosers
                .map(
                  (s) =>
                    `${s.shortTicker} (${s.changesPercentage >= 0 ? "+" : ""}${s.changesPercentage.toFixed(2)}%)`
                )
                .join(", ")
          );
        }
        if (sectorAvgs.length > 0) {
          const bestSec = sectorAvgs[0];
          const worstSec = sectorAvgs[sectorAvgs.length - 1];
          lines.push(
            `• Leading Sector: ${bestSec.sec} (${bestSec.avg >= 0 ? "+" : ""}${bestSec.avg.toFixed(2)}%) | Softest Sector: ${worstSec.sec} (${worstSec.avg >= 0 ? "+" : ""}${worstSec.avg.toFixed(2)}%)`
          );
        }
        reply = lines.join("\n");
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
            lang === "fr" ? `Comparaison : ${a.shortTicker} et ${b.shortTicker}` : `Side-by-Side Comparison: ${a.shortTicker} vs ${b.shortTicker}`,
            "",
            formatStockSummary(a, lang === "fr"),
            "",
            formatStockSummary(b, lang === "fr"),
          ].join("\n");
        } else if (matchedStocks.length === 1) {
          reply = formatStockSummary(matchedStocks[0], lang === "fr");
        }
      }

      // 4) Built-in Canadian Finance Knowledge Base
      if (!reply) {
        const hit = FINANCE_KB.find((item) => item.keywords.test(q));
        if (hit) {
          reply = hit.answer;
        }
      }

      // 5) Nothing found: answer inside the box (never send the user out of the app)
      if (!reply) {
        reply =
          lang === "fr"
            ? "Je n'ai pas trouvé de réponse fiable à cette question pour le moment. Essayez de la reformuler, ou demandez-moi un symbole TSX (ex. ENB), un FNB, les dividendes ou votre portefeuille."
            : "I could not find a reliable answer to that right now. Try rephrasing it, or ask me about a TSX ticker (e.g. ENB), an ETF, dividends or your portfolio.";
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: reply,
          isPrivate,
        },
      ]);
    } finally {
      setThinking(false);
    }
  };

  const messageList = (heightClass: string) => (
    <div ref={listRef} className={`overflow-y-auto p-3 space-y-2.5 text-xs ${heightClass}`} data-testid="papabinz-ai-messages">
      {messages.map((m) => (
        <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
          <div
            translate={m.isPrivate ? "no" : undefined}
            className={`max-w-[92%] rounded-xl px-3 py-2 whitespace-pre-line leading-relaxed break-words ${
              m.role === "user" ? "bg-red-600 text-white font-medium" : "bg-muted/70 text-foreground border"
            }`}
          >
            {m.role === "assistant" ? renderRichText(m.text) : m.text}
          </div>
        </div>
      ))}
      {thinking && (
        <div className="flex items-center gap-1.5 text-muted-foreground text-xs px-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        </div>
      )}
      <div ref={endRef} />
    </div>
  );

  const inputForm = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void answerQuestion(input);
      }}
      className="p-2.5 bg-card flex items-center gap-2"
    >
      <Input
        type="text"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={lang === "fr" ? "Votre question..." : "Ask anything..."}
        className="h-9 text-xs flex-1 min-w-0"
        data-testid="input-papabinz-ai-question"
      />
      <Button
        type="submit"
        size="sm"
        disabled={thinking || !input.trim()}
        className="h-9 px-3 bg-red-600 hover:bg-red-700 text-white border-0 shrink-0 gap-1"
        data-testid="btn-send-papabinz-ai"
        aria-label={lang === "fr" ? "Envoyer" : "Send"}
        title={lang === "fr" ? "Envoyer" : "Send"}
      >
        <Send className="w-3.5 h-3.5" />
        {!docked && <span>Ask</span>}
      </Button>
    </form>
  );

  if (docked) {
    return (
      <>
      {expanded && (
        <div
          className="fixed inset-0 z-50 bg-black/60"
          onClick={() => setExpanded(false)}
          aria-hidden="true"
          data-testid="ai-expand-backdrop"
        />
      )}
      <div
        className={
          expanded
            ? "fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(760px,calc(100vw-32px))] h-[min(82vh,760px)] rounded-2xl border-2 border-emerald-500/60 bg-card text-card-foreground shadow-2xl flex flex-col overflow-hidden"
            : "w-full rounded-2xl border-2 border-emerald-500/45 bg-card text-card-foreground shadow-md flex flex-col overflow-hidden"
        }
        ref={dockRef}
        style={!expanded ? { height: dockH ?? 330 } : undefined}
        data-testid="papabinz-ai-docked"
      >
        <div className="flex items-center gap-2.5 px-3 pt-3 pb-2 border-b border-border/60">
          <div className="relative w-14 h-14 shrink-0 p-0.5 rounded-full bg-emerald-500 border-2 border-white/95 shadow-md">
            <WavingOldManSvg className="w-full h-full" />
          </div>
          <div className="flex-1 text-lg font-extrabold text-emerald-500 leading-tight" data-testid="text-ai-docked-title">
            {lang === "fr" ? "Question ?" : "Question?"}
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className={`h-8 px-2 inline-flex items-center gap-1 rounded-md text-white text-[11px] font-bold shrink-0 ${
              expanded ? "bg-amber-600 hover:bg-amber-700" : "bg-sky-600 hover:bg-sky-700"
            }`}
            aria-label={expanded ? (lang === "fr" ? "Réduire" : "Shrink") : (lang === "fr" ? "Agrandir" : "Enlarge")}
            title={expanded ? (lang === "fr" ? "Réduire" : "Shrink") : (lang === "fr" ? "Agrandir" : "Enlarge")}
            data-testid="btn-ai-expand"
          >
            {expanded ? <Minus className="w-4 h-4" /> : <Maximize2 className="w-3.5 h-3.5" />}
            {expanded && <span>{lang === "fr" ? "Réduire" : "Shrink"}</span>}
          </button>
        </div>
        {messages.length === 0 && !thinking ? (
          <div className="flex-1 min-h-0 p-3 flex flex-col gap-1 justify-end" data-testid="papabinz-ai-docked-empty">
            <div className="text-[10px] text-muted-foreground">Try a question:</div>
            {(lang === "fr"
              ? ["Comment va le marché aujourd'hui ?", "Quel est le total de mon portefeuille ?", "Compare ENB et TRP"]
              : ["How is the market today?", "What is my portfolio total?", "Compare ENB and TRP"]
            ).map((q, i) => (
              <button
                key={q}
                type="button"
                onClick={() => void answerQuestion(q)}
                className={`text-left rounded-md px-2 py-0.5 text-[10px] font-semibold leading-tight text-white truncate ${
                  ["bg-sky-600 hover:bg-sky-700", "bg-violet-600 hover:bg-violet-700", "bg-amber-600 hover:bg-amber-700"][i]
                }`}
                data-testid={`btn-ai-suggest-${i}`}
              >
                {q}
              </button>
            ))}
          </div>
        ) : (
          messageList(expanded ? "flex-1 min-h-0 text-sm" : "flex-1 min-h-0 basis-0")
        )}
        <div className="border-t border-border/60">{inputForm}</div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => { setMessages([]); setExpanded(false); }}
            className="mx-2.5 mb-2 h-7 rounded-md bg-slate-600 hover:bg-slate-700 text-white text-[11px] font-bold"
            data-testid="btn-ai-clear-chat"
          >
            Clear conversation
          </button>
        )}
        <div className="px-3 pb-2 text-[10px] text-muted-foreground">For information only. Not financial advice.</div>
      </div>
      </>
    );
  }

  return (
    <div
      ref={boxRef}
      className={`fixed z-50 rounded-2xl border-2 border-red-500/50 bg-card text-card-foreground shadow-2xl flex flex-col overflow-hidden ${
        pos ? "" : "bottom-4 right-4"
      } ${minimized ? "w-auto" : "w-[min(430px,calc(100vw-24px))]"}`}
      style={{
        maxHeight: "min(620px, calc(100vh - 96px))",
        ...(pos ? { left: pos.x, top: pos.y } : {}),
      }}
      data-testid="papabinz-ai-modal"
    >
      {/* Header: drag anywhere here to move the box */}
      <div
        className="flex items-center justify-between gap-2 px-2.5 pt-2.5 pb-1 cursor-move select-none"
        style={{ touchAction: "none" }}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        onDoubleClick={() => setPos(null)}
        title="Drag to move. Double-click to reset position."
        data-testid="papabinz-ai-drag-handle"
      >
        <div className="flex items-center gap-1.5">
          <WavingOldManSvg className={minimized ? "w-9 h-9" : "w-11 h-11"} />
          <Move className="w-3.5 h-3.5 text-muted-foreground/70" aria-hidden="true" />
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            className={`h-7 w-7 inline-flex items-center justify-center rounded-full text-white transition-colors ${
              minimized ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-500 hover:bg-amber-600"
            }`}
            aria-label={minimized ? "Expand PapaBinZ AI" : "Minimize PapaBinZ AI"}
            title={minimized ? "Expand" : "Minimize"}
            data-testid="btn-minimize-papabinz-ai"
          >
            {minimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minus className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 inline-flex items-center justify-center rounded-full bg-red-600 hover:bg-red-700 text-white transition-colors"
            aria-label="Close PapaBinZ AI"
            title="Close"
            data-testid="btn-close-papabinz-ai"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!minimized && (
      <>
      {(messages.length > 0 || thinking) && messageList("flex-1")}
      {inputForm}
      </>
      )}

    </div>
  );
}
