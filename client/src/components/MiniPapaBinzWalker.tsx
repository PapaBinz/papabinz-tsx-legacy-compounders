/**
 * Mini PapaBinZ: a tiny full-body PapaBinZ pushing a gold $ along the top line of the Quote of the Day.
 * He walks left to right, then disappears when he reaches the blue A button. Runs about every 40 s
 * (not non-stop), and is hidden for people who ask their device for reduced motion.
 */
export function MiniPapaBinzWalker() {
  return (
    <div className="pb-walker pointer-events-none absolute -bottom-2 left-0 z-10" aria-hidden="true" data-testid="mini-papabinz-walker">
      <svg viewBox="0 0 64 40" width="64" height="40" overflow="visible">
        <defs>
          <clipPath id="pbMiniHead">
            <circle cx="15" cy="8" r="7.5" />
          </clipPath>
          <radialGradient id="pbMiniCoin" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#fff7c2" />
            <stop offset="55%" stopColor="#facc15" />
            <stop offset="100%" stopColor="#b45309" />
          </radialGradient>
        </defs>

        {/* Back leg */}
        <g className="pb-leg-b" style={{ transformOrigin: "19px 26px" }}>
          <line x1="19" y1="26" x2="15" y2="37" stroke="#1e3a8a" strokeWidth="3.2" strokeLinecap="round" />
          <line x1="15" y1="37" x2="18.5" y2="38.5" stroke="#92400e" strokeWidth="3" strokeLinecap="round" />
        </g>

        {/* Body leaning forward (pushing) */}
        <path d="M14 15 L22 14.5 L23.5 27 L16.5 27.5 Z" fill="#16a34a" stroke="#065f46" strokeWidth="0.8" strokeLinejoin="round" />
        {/* Arms reaching to the $ */}
        <line x1="20" y1="17" x2="33" y2="21" stroke="#16a34a" strokeWidth="3" strokeLinecap="round" />
        <line x1="19" y1="19.5" x2="33" y2="25" stroke="#15803d" strokeWidth="3" strokeLinecap="round" />
        <circle cx="33.5" cy="21" r="1.8" fill="#fdba74" />
        <circle cx="33.5" cy="25" r="1.8" fill="#fdba74" />

        {/* Front leg */}
        <g className="pb-leg-f" style={{ transformOrigin: "20px 26px" }}>
          <line x1="20" y1="26" x2="25" y2="37" stroke="#1d4ed8" strokeWidth="3.2" strokeLinecap="round" />
          <line x1="25" y1="37" x2="28.5" y2="38.5" stroke="#92400e" strokeWidth="3" strokeLinecap="round" />
        </g>

        {/* Head: the real PapaBinZ face */}
        <g className="pb-mini-bob">
          <circle cx="15" cy="8" r="8.3" fill="#ffffff" />
          <image href="/papabinz-avatar.png" x="7.5" y="0.5" width="15" height="15" clipPath="url(#pbMiniHead)" preserveAspectRatio="xMidYMid slice" />
        </g>

        {/* The $ he pushes (slides along the line) */}
        <g>
          <rect x="35" y="16.5" width="20" height="23" rx="5" fill="url(#pbMiniCoin)" stroke="#92400e" strokeWidth="1.2" />
          <text x="45" y="34" textAnchor="middle" fontSize="17" fontWeight="900" fill="#14532d" fontFamily="Arial, sans-serif">$</text>
          {/* little speed lines behind */}
        </g>
        <line x1="2" y1="31" x2="8" y2="31" stroke="#22c55e" strokeOpacity="0.5" strokeWidth="1.2" strokeLinecap="round" className="pb-speed" />
        <line x1="0" y1="35" x2="7" y2="35" stroke="#22c55e" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round" className="pb-speed" />
      </svg>
    </div>
  );
}
