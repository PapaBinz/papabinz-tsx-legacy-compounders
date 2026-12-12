import type React from "react";
import { useRef, useState } from "react";
import { Search, X, Loader2 } from "lucide-react";
import { API_BASE } from "@/lib/presence";
import { useAppLang } from "@/lib/i18n";
import { WavingOldManSvg } from "@/components/PapaBinzAiHelper";

/**
 * "Search a Ticker or ETF" bar (mobile first). Type a symbol (HHIC, ZEB, CNR), press Enter or the
 * magnifier, and PapaBinZ AI answers right below with price, day change, yield, distribution and
 * frequency. Everything stays inside the app. For information only, never guaranteed.
 */

type Quote = {
  symbol?: string;
  tmxSymbol?: string;
  name?: string;
  price?: number | null;
  change?: number | null;
  changesPercentage?: number | null;
  dividendYield?: number | null;
  dividendAmount?: number | null;
  exDividendDate?: string | null;
  dividendPayDate?: string | null;
  currency?: string;
  exchange?: string;
};
type DivInfo = { frequency: string | null; paymentsPerYear: number; lastAmount: number | null; lastExDate: string | null };
type Result = { ticker: string; q: Quote; d: DivInfo | null };

const FREQ: Record<string, { en: string; fr: string }> = {
  weekly: { en: "Weekly", fr: "Hebdomadaire" },
  monthly: { en: "Monthly", fr: "Mensuelle" },
  quarterly: { en: "Quarterly", fr: "Trimestrielle" },
  semiannual: { en: "Twice a year", fr: "Semestrielle" },
  annual: { en: "Once a year", fr: "Annuelle" },
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function TickerSearchBar() {
  const fr = useAppLang() === "fr";
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const T = {
    placeholder: fr ? "Rechercher un Ticker ou FNB" : "Search a Ticker or ETF",
    search: fr ? "Rechercher" : "Search",
    try: fr ? "Essayez :" : "Try:",
    intro: (t: string) => (fr ? `Voici mon résumé de ${t}` : `Here is my summary of ${t}`),
    price: fr ? "Prix" : "Price",
    day: fr ? "Variation du jour" : "Day change",
    yld: fr ? "Rendement" : "Yield",
    dist: fr ? "Distribution" : "Distribution",
    freq: fr ? "Fréquence" : "Frequency",
    perPay: fr ? "par versement" : "per payment",
    ex: fr ? "Date ex-dividende" : "Ex-dividend date",
    payNext: fr ? "Prochain paiement" : "Next pay date",
    payLast: fr ? "Dernier paiement" : "Last pay date",
    none: fr ? "Aucune distribution récente" : "No recent distribution",
    na: fr ? "N/D" : "N/A",
    notFound: (t: string) =>
      fr
        ? `Je ne trouve pas « ${t} ». Vérifiez le symbole (ex. : HHIC, ZEB, CNR).`
        : `I can't find "${t}". Please check the symbol (e.g. HHIC, ZEB, CNR).`,
    empty: fr ? "Écrivez un symbole d'abord (ex. : HHIC)." : "Type a symbol first (e.g. HHIC).",
    note: fr
      ? "À titre informatif seulement. Les distributions ne sont jamais garanties. Faites vos propres recherches."
      : "For information only. Distributions are never guaranteed. Do your own research.",
    close: fr ? "Fermer" : "Close",
    clear: fr ? "Effacer" : "Clear",
  };

  const money = (v: number | null, cur = "CAD", dec = 2) => {
    if (v === null) return T.na;
    const s = v.toLocaleString(fr ? "fr-CA" : "en-CA", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    const c = cur && cur !== "CAD" ? ` ${cur}` : "";
    return fr ? `${s} $${c}` : `$${s}${c}`;
  };
  const pct = (v: number | null, sign = false) => {
    if (v === null) return T.na;
    const s = Math.abs(v).toLocaleString(fr ? "fr-CA" : "en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const pre = sign ? (v > 0 ? "+" : v < 0 ? "-" : "") : v < 0 ? "-" : "";
    return fr ? `${pre}${s} %` : `${pre}${s}%`;
  };
  const date = (iso: string | null | undefined) => {
    if (!iso || iso.length < 10) return null;
    const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
    return d.toLocaleDateString(fr ? "fr-CA" : "en-CA", { day: "numeric", month: "long", year: "numeric" });
  };

  async function run(raw?: string) {
    const cleaned = (raw ?? text).trim().toUpperCase().replace(/\s+/g, "").replace(/^(TSX|TSXV|CVE):/, "");
    if (raw) setText(cleaned);
    if (!cleaned) {
      setRes(null);
      setErr(T.empty);
      return;
    }
    inputRef.current?.blur(); // close the phone keyboard so the answer is visible
    const sym = cleaned.replace(/\.TO$/, "");
    setBusy(true);
    setErr(null);
    setRes(null);
    try {
      const [qr, dr] = await Promise.all([
        fetch(`${API_BASE}/api/canadian-quote/${encodeURIComponent(sym)}`),
        fetch(`${API_BASE}/api/dividend-info/${encodeURIComponent(sym)}`).catch(() => null),
      ]);
      if (!qr.ok) throw new Error("nf");
      const q: Quote = await qr.json();
      if (num(q.price) === null) throw new Error("nf");
      let d: DivInfo | null = null;
      try {
        if (dr && dr.ok) d = await dr.json();
      } catch {
        d = null;
      }
      setRes({ ticker: String(q.tmxSymbol || sym).toUpperCase(), q, d });
    } catch {
      setErr(T.notFound(cleaned));
    } finally {
      setBusy(false);
    }
  }

  // ---- derived values for the answer ----
  let body: React.ReactNode = null;
  if (res) {
    const { q, d, ticker } = res;
    const cur = q.currency || "CAD";
    const price = num(q.price);
    const chg = num(q.change);
    const chgPct = num(q.changesPercentage);
    const perPay = (num(q.dividendAmount) && (q.dividendAmount as number) > 0 ? q.dividendAmount : null) ?? d?.lastAmount ?? null;
    const ppy = d?.paymentsPerYear || 0;
    let yld = num(q.dividendYield);
    if ((!yld || yld <= 0) && perPay && ppy && price) yld = ((perPay * ppy) / price) * 100;
    const freq = d?.frequency ? FREQ[d.frequency]?.[fr ? "fr" : "en"] ?? null : null;
    const ex = date(d?.lastExDate || q.exDividendDate);
    const pay = date(q.dividendPayDate);
    const up = (chgPct ?? 0) > 0;
    const down = (chgPct ?? 0) < 0;
    const rows: { k: string; v: React.ReactNode; id: string }[] = [
      { id: "price", k: T.price, v: money(price, cur) },
      {
        id: "day",
        k: T.day,
        v: (
          <span className={up ? "text-emerald-400" : down ? "text-red-400" : ""}>
            {chg !== null ? `${chg > 0 ? "+" : chg < 0 ? "-" : ""}${money(Math.abs(chg), cur)} ` : ""}({pct(chgPct, true)})
          </span>
        ),
      },
      { id: "yield", k: T.yld, v: yld && yld > 0 ? pct(yld) : T.none },
      {
        id: "dist",
        k: T.dist,
        v: perPay ? `${money(perPay, cur, perPay < 0.1 ? 4 : 3)} ${T.perPay}` : T.none,
      },
      { id: "freq", k: T.freq, v: freq ?? T.na },
    ];
    if (ex && perPay) rows.push({ id: "ex", k: T.ex, v: ex });
    if (pay && perPay) {
      const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
      rows.push({ id: "pay", k: String(q.dividendPayDate).slice(0, 10) >= todayIso ? T.payNext : T.payLast, v: pay });
    }

    body = (
      <>
        <div className="flex items-start gap-3">
          <WavingOldManSvg className="w-12 h-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold uppercase tracking-wide text-sky-300">PapaBinZ AI</div>
            <div className="text-base sm:text-lg font-bold leading-snug">{T.intro(ticker)}</div>
            {q.name && <div className="text-sm text-muted-foreground truncate">{q.name}</div>}
          </div>
          <button
            type="button"
            onClick={() => setRes(null)}
            className="shrink-0 h-10 w-10 rounded-lg bg-slate-700 text-white flex items-center justify-center hover:bg-slate-600"
            aria-label={T.close}
            data-testid="ticker-search-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
          {rows.map((r) => (
            <div key={r.id} className="flex items-baseline justify-between gap-3 border-b border-border/40 py-1" data-testid={`ticker-row-${r.id}`}>
              <dt className="text-sm text-muted-foreground">{r.k}</dt>
              <dd className="text-base font-bold tabular-nums text-right whitespace-nowrap">{r.v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-amber-200/90">{T.note}</p>
      </>
    );
  }

  return (
    <div className="mb-4 w-full" data-testid="ticker-search">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
        className="flex w-full items-stretch gap-2"
      >
        <div className="relative flex-1 min-w-0">
          <input
            ref={inputRef}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value.toUpperCase())}
            placeholder={T.placeholder}
            aria-label={T.placeholder}
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            maxLength={16}
            className="h-14 w-full rounded-xl border-2 border-sky-500/70 bg-background/80 pl-4 pr-12 text-lg sm:text-xl font-bold uppercase tracking-wide placeholder:normal-case placeholder:font-medium placeholder:tracking-normal placeholder:text-muted-foreground/80 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/40 [&::-webkit-search-cancel-button]:hidden"
            data-testid="ticker-search-input"
          />
          {text && (
            <button
              type="button"
              onClick={() => {
                setText("");
                setErr(null);
                inputRef.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 h-10 w-10 rounded-lg text-muted-foreground hover:text-foreground flex items-center justify-center"
              aria-label={T.clear}
              data-testid="ticker-search-clear"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={busy}
          className="h-14 w-14 shrink-0 rounded-xl bg-emerald-500 text-emerald-950 hover:bg-emerald-400 active:scale-95 disabled:opacity-70 flex items-center justify-center shadow-md"
          aria-label={T.search}
          title={T.search}
          data-testid="ticker-search-button"
        >
          {busy ? <Loader2 className="h-7 w-7 animate-spin" /> : <Search className="h-7 w-7" strokeWidth={2.75} />}
        </button>
      </form>

      {!res && !err && !busy && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{T.try}</span>
          {[
            ["HHIC", "bg-amber-400 text-amber-950"],
            ["ZEB", "bg-sky-500 text-sky-950"],
            ["CNR", "bg-rose-500 text-white"],
          ].map(([t, c]) => (
            <button
              key={t}
              type="button"
              onClick={() => run(t)}
              className={`h-9 px-3 rounded-lg font-bold font-mono ${c}`}
              data-testid={`ticker-search-try-${t}`}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {err && (
        <div className="mt-2 rounded-xl border border-red-500/50 bg-red-950/40 px-3 py-2 text-base text-red-200" data-testid="ticker-search-error" role="alert">
          {err}
        </div>
      )}

      {res && (
        <div className="mt-3 rounded-xl border-2 border-sky-500/50 bg-slate-900/70 p-3 sm:p-4" data-testid="ticker-search-result" aria-live="polite">
          {body}
        </div>
      )}
    </div>
  );
}
