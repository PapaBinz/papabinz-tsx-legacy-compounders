import { useState } from "react";
import { usePaydaysDue } from "@/components/PaydayBanner";

/**
 * Mini PapaBinZ: appears ONLY on a dividend payday. He pushes a gold sign with the ticker and the
 * estimated amount (e.g. "HHIC $1,622") along the top line of the Quote of the Day, then disappears
 * when he reaches the blue A button. One pass about every 40 s; several payments take turns, one sign per owner (Pierre, then Flora).
 * Hidden for people who ask their device for reduced motion. Amounts are estimates, not guaranteed.
 */
function Glasses() {
  // Two clinking champagne glasses (drawn, no emoji)
  return (
    <svg viewBox="0 0 22 18" width="20" height="16" aria-hidden="true">
      <g transform="rotate(-14 7 9)">
        <path d="M3.5 1.5 h6 l-0.6 5.2 a2.4 2.4 0 0 1 -4.8 0 Z" fill="#fde68a" stroke="#92400e" strokeWidth="0.9" />
        <path d="M4.2 3.4 h4.6 l-0.35 3 a1.9 1.9 0 0 1 -3.8 0 Z" fill="#f59e0b" opacity="0.8" />
        <line x1="6.5" y1="9" x2="6.5" y2="14.5" stroke="#92400e" strokeWidth="1" />
        <line x1="4.5" y1="15" x2="8.5" y2="15" stroke="#92400e" strokeWidth="1.1" strokeLinecap="round" />
      </g>
      <g transform="rotate(14 15 9)">
        <path d="M12.5 1.5 h6 l-0.6 5.2 a2.4 2.4 0 0 1 -4.8 0 Z" fill="#fde68a" stroke="#92400e" strokeWidth="0.9" />
        <path d="M13.2 3.4 h4.6 l-0.35 3 a1.9 1.9 0 0 1 -3.8 0 Z" fill="#f59e0b" opacity="0.8" />
        <line x1="15.5" y1="9" x2="15.5" y2="14.5" stroke="#92400e" strokeWidth="1" />
        <line x1="13.5" y1="15" x2="17.5" y2="15" stroke="#92400e" strokeWidth="1.1" strokeLinecap="round" />
      </g>
      <circle cx="11" cy="1.2" r="0.9" fill="#fef08a" />
      <circle cx="9.3" cy="0.6" r="0.6" fill="#fef08a" />
      <circle cx="12.8" cy="0.5" r="0.6" fill="#fef08a" />
    </svg>
  );
}

function MiniBody() {
  return (
    <svg viewBox="0 0 36 40" width="36" height="40" overflow="visible" aria-hidden="true" className="shrink-0">
      <defs>
        <clipPath id="pbMiniHead">
          <circle cx="15" cy="8" r="7.5" />
        </clipPath>
      </defs>
      <line x1="2" y1="31" x2="8" y2="31" stroke="#22c55e" strokeOpacity="0.5" strokeWidth="1.2" strokeLinecap="round" />
      <line x1="0" y1="35" x2="7" y2="35" stroke="#22c55e" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round" />
      <g className="pb-leg-b" style={{ transformOrigin: "19px 26px" }}>
        <line x1="19" y1="26" x2="15" y2="37" stroke="#1e3a8a" strokeWidth="3.2" strokeLinecap="round" />
        <line x1="15" y1="37" x2="18.5" y2="38.5" stroke="#92400e" strokeWidth="3" strokeLinecap="round" />
      </g>
      <path d="M14 15 L22 14.5 L23.5 27 L16.5 27.5 Z" fill="#16a34a" stroke="#065f46" strokeWidth="0.8" strokeLinejoin="round" />
      <line x1="20" y1="17" x2="34" y2="21" stroke="#16a34a" strokeWidth="3" strokeLinecap="round" />
      <line x1="19" y1="19.5" x2="34" y2="25" stroke="#15803d" strokeWidth="3" strokeLinecap="round" />
      <circle cx="34.5" cy="21" r="1.8" fill="#fdba74" />
      <circle cx="34.5" cy="25" r="1.8" fill="#fdba74" />
      <g className="pb-leg-f" style={{ transformOrigin: "20px 26px" }}>
        <line x1="20" y1="26" x2="25" y2="37" stroke="#1d4ed8" strokeWidth="3.2" strokeLinecap="round" />
        <line x1="25" y1="37" x2="28.5" y2="38.5" stroke="#92400e" strokeWidth="3" strokeLinecap="round" />
      </g>
      <g className="pb-mini-bob">
        <circle cx="15" cy="8" r="8.3" fill="#ffffff" />
        <image href="/papabinz-avatar.png" x="7.5" y="0.5" width="15" height="15" clipPath="url(#pbMiniHead)" preserveAspectRatio="xMidYMid slice" />
      </g>
    </svg>
  );
}

export function MiniPapaBinzWalker() {
  const { due, today, fr } = usePaydaysDue();
  const paidToday = due.filter((d) => d.date === today);
  const [turn, setTurn] = useState(0);
  if (!paidToday.length) return null;

  // One sign per owner: Pierre and Flora each get their own amount (household split by holding note)
  const order = ["Pierre", "Flora"];
  const signs = paidToday.flatMap((p) =>
    Object.entries(p.byOwner)
      .sort(([a], [b]) => (order.indexOf(a) < 0 ? 9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 9 : order.indexOf(b)))
      .map(([owner, amount]) => ({ ticker: p.ticker, owner, amount })),
  );
  if (!signs.length) return null;
  const d = signs[turn % signs.length];
  const amt = Math.round(d.amount);
  const money = fr ? `${amt.toLocaleString("fr-CA")} $` : `$${amt.toLocaleString("en-CA")}`;
  const tag =
    d.owner === "Pierre"
      ? "bg-sky-600 text-white border-sky-800"
      : d.owner === "Flora"
        ? "bg-rose-600 text-white border-rose-800"
        : "bg-slate-600 text-white border-slate-800";

  return (
    <div
      className="pb-walker pointer-events-none absolute -bottom-2 left-0 z-10 flex items-end"
      onAnimationIteration={(e) => {
        if (e.animationName === "pbWalkAcross") setTurn((t) => t + 1);
      }}
      aria-hidden="true"
      data-testid="mini-papabinz-walker"
    >
      <MiniBody />
      <div
        className="mb-[1px] -ml-0.5 flex items-center gap-1 rounded-md border border-amber-700 bg-gradient-to-br from-yellow-100 via-yellow-300 to-amber-500 px-1.5 h-[24px] shadow-[0_2px_4px_rgba(0,0,0,.45)] whitespace-nowrap"
        data-testid="mini-papabinz-sign"
      >
        <span
          className={`rounded border px-1 py-[1px] text-[10px] font-bold leading-none ${tag}`}
          data-testid="mini-papabinz-owner"
        >
          {d.owner}
        </span>
        <span className="font-mono text-[12px] font-black text-emerald-900 leading-none">
          {d.ticker}/{money}
        </span>
        <Glasses />
      </div>
    </div>
  );
}
