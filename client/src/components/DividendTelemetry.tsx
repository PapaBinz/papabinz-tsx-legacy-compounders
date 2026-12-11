import { useEffect, useState } from "react";

/** Seconds since midnight in Toronto. */
function torontoSecondsToday(d: Date): number {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return (g("hour") % 24) * 3600 + g("minute") * 60 + g("second") + d.getMilliseconds() / 1000;
}

/** One row of glowing digits, each in its own little window, like a 1969 mission-control readout. */
function Readout({ value, decimals, color, testId, sign }: { value: number; decimals: number; color: "amber" | "green" | "red"; testId: string; sign?: string }) {
  const text = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const glow =
    color === "amber"
      ? "text-[#ffb000] [text-shadow:0_0_4px_#ffb000,0_0_10px_rgba(255,176,0,0.55)]"
      : color === "red"
      ? "text-[#ff4040] [text-shadow:0_0_4px_#ff4040,0_0_10px_rgba(255,64,64,0.55)]"
      : "text-[#39ff6a] [text-shadow:0_0_4px_#39ff6a,0_0_10px_rgba(57,255,106,0.5)]";
  return (
    <div className="flex items-center justify-end gap-[2px]" data-testid={testId} translate="no">
      <span className={`font-mono text-[12px] font-bold mr-0.5 ${glow}`}>{sign ?? ""}$</span>
      {text.split("").map((ch, i) =>
        /\d/.test(ch) ? (
          <span
            key={i}
            className={`inline-flex items-center justify-center w-[13px] h-[19px] rounded-[2px] bg-black border border-white/10 shadow-[inset_0_2px_3px_rgba(0,0,0,0.9)] font-mono text-[13px] font-bold leading-none ${glow}`}
          >
            {ch}
          </span>
        ) : (
          <span key={i} className={`font-mono text-[12px] font-bold w-[4px] text-center ${glow}`}>
            {ch === "," ? "," : "."}
          </span>
        )
      )}
    </div>
  );
}

export function DividendTelemetry({ monthly, move, movePct }: { monthly: number; move: number | null; movePct: number | null }) {
  const perYear = monthly * 12;
  const perDay = perYear / 365;
  const perHour = perDay / 24;
  const perSecond = perDay / 86400;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 250);
    return () => window.clearInterval(id);
  }, []);
  const today = perSecond * torontoSecondsToday(now);
  const clock = now.toLocaleTimeString("en-CA", { timeZone: "America/Toronto", hour12: false });

  return (
    <div
      className="relative overflow-hidden rounded-xl border-2 border-[#5b5f66] bg-gradient-to-b from-[#2b2e33] to-[#1a1c20] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_6px_rgba(0,0,0,0.5)]"
      data-testid="dividend-telemetry"
    >
      {/* faint CRT scanlines */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background:repeating-linear-gradient(0deg,#fff_0px,#fff_1px,transparent_1px,transparent_3px)]" />
      <div className="relative flex items-center justify-between">
        <span className="font-mono text-[9px] font-bold tracking-[0.18em] text-[#c9ccd1]">DIVIDEND TELEMETRY</span>
        <span className="flex items-center gap-1 font-mono text-[9px] font-bold text-[#ff4d4d]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#ff3b3b] shadow-[0_0_6px_#ff3b3b] animate-pulse" /> LIVE
        </span>
      </div>
      <div className="relative mt-1.5 space-y-1.5">
        {[
          { label: "PER HOUR", v: perHour, d: 2, c: "amber" as const, id: "readout-hour" },
          { label: "PER DAY", v: perDay, d: 2, c: "amber" as const, id: "readout-day" },
          { label: "EARNED TODAY", v: today, d: 4, c: "green" as const, id: "readout-today" },
        ].map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-1.5">
            <span className="font-mono text-[8.5px] font-bold tracking-wider text-[#9aa0a8] leading-tight">{r.label}</span>
            <Readout value={r.v} decimals={r.d} color={r.c} testId={r.id} />
          </div>
        ))}
      </div>
      {move !== null && (
        <div className="relative mt-1.5 border-t border-dashed border-white/15 pt-1.5" data-testid="market-move-today">
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-mono text-[8.5px] font-bold tracking-wider text-[#9aa0a8] leading-tight">
              MARKET MOVE
              <br />
              TODAY
            </span>
            <Readout
              value={move}
              decimals={2}
              color={move < 0 ? "red" : "green"}
              sign={move < 0 ? "−" : "+"}
              testId="readout-market-move"
            />
          </div>
          <div className="mt-0.5 flex items-center justify-between font-mono text-[8.5px] text-[#7d838b]">
            <span>PAPER CHANGE · DIVIDENDS UNCHANGED</span>
            {movePct !== null && (
              <span translate="no" className={move < 0 ? "text-[#ff6b6b]" : "text-[#39ff6a]"}>
                {move < 0 ? "−" : "+"}
                {Math.abs(movePct).toFixed(2)}%
              </span>
            )}
          </div>
        </div>
      )}
      <div className="relative mt-1.5 flex items-center justify-between border-t border-white/10 pt-1 font-mono text-[8.5px] text-[#7d838b]">
        <span>
          <span className="text-[#39ff6a]">GO</span> · SINCE MIDNIGHT ET
        </span>
        <span translate="no">{clock}</span>
      </div>
    </div>
  );
}
