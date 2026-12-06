import React from "react";

interface PapaBinzLogoProps {
  compact?: boolean;
}

export function PapaBinzMark({ className = "w-9 h-9" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pbHeaderBg" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0E7C61" />
          <stop offset="100%" stopColor="#064536" />
        </linearGradient>
        <linearGradient id="pbHeaderGold" x1="12" y1="52" x2="54" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#pbHeaderBg)" />
      <rect
        x="3.5"
        y="3.5"
        width="57"
        height="57"
        rx="12.5"
        stroke="#34D399"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
      {/* Classic Canadian maple leaf accent */}
      <path
        d="M50.5 9.2 L51.7 12.1 L53.4 11.4 L52.6 14.3 L55.4 13.5 L54.6 15.1 L56.0 16.0 L53.2 17.4 L53.6 18.7 L51.1 18.2 L51.1 20.5 L49.9 20.5 L49.9 18.2 L47.4 18.7 L47.8 17.4 L45.0 16.0 L46.4 15.1 L45.6 13.5 L48.4 14.3 L47.6 11.4 L49.3 12.1 Z"
        fill="#EF4444"
      />
      <text
        x="10.5"
        y="39"
        fill="#FFFFFF"
        fontFamily="Inter, system-ui, -apple-system, sans-serif"
        fontSize="27"
        fontWeight="800"
        letterSpacing="-1.5"
      >
        PB
      </text>
      <path
        d="M11 51 C22 50, 31 46, 40 39 C44.5 35.5, 48.5 30.5, 52.5 25"
        stroke="url(#pbHeaderGold)"
        strokeWidth="3.6"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M46.5 24.8 L53.2 24.2 L52.6 31"
        stroke="#F59E0B"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

export function PapaBinzLogo({ compact = false }: PapaBinzLogoProps) {
  return (
    <div className="flex items-center gap-3 min-w-0" data-testid="brand-papabinz-logo">
      <PapaBinzMark className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 shadow-sm rounded-[10px]" />
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-base sm:text-lg font-bold tracking-tight text-foreground leading-none">
            Papa<span className="text-primary">BinZ</span>
          </span>
          <span className="hidden xs:inline-block text-muted-foreground/50 font-light select-none">|</span>
          <h1 className="text-sm sm:text-base font-semibold tracking-tight text-foreground/90 truncate leading-none">
            TSX Legacy Compounders
          </h1>
        </div>
        {!compact && (
          <p className="text-xs text-muted-foreground truncate hidden sm:block mt-0.5">
            Canadian Dividend-Growth Leaders · 20-Year Monthly Simulator
          </p>
        )}
      </div>
    </div>
  );
}
