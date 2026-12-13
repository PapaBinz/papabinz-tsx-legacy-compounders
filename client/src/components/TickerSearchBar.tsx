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
type Crypto = { symbol: string; name: string; currency: string; price: number; priceUsd: number | null; change: number | null; changesPercentage: number | null; yearHigh: number | null; yearLow: number | null };
type Result = { ticker: string; q: Quote; d: DivInfo | null; crypto?: Crypto };

// Crypto: well-known symbols and names (English and French) -> symbol
const CRYPTO_SYMS = new Set(["BTC", "ETH", "SOL", "XRP", "ADA", "DOGE", "LTC", "USDT", "USDC", "BNB", "DOT", "AVAX", "LINK", "SHIB", "TRX", "XLM", "BCH", "MATIC", "ATOM", "HBAR"]);
const CRYPTO_NAMES: [RegExp, string][] = [
  [/^bitcoin cash$/, "BCH"],
  [/^bitcoin$/, "BTC"],
  [/^(ethereum|ether)$/, "ETH"],
  [/^solana$/, "SOL"],
  [/^(ripple|xrp)$/, "XRP"],
  [/^cardano$/, "ADA"],
  [/^dogecoin$/, "DOGE"],
  [/^litecoin$/, "LTC"],
  [/^tether$/, "USDT"],
  [/^usd coin$/, "USDC"],
  [/^(binance coin|bnb)$/, "BNB"],
  [/^polkadot$/, "DOT"],
  [/^avalanche$/, "AVAX"],
  [/^chainlink$/, "LINK"],
  [/^shiba( inu)?$/, "SHIB"],
  [/^tron$/, "TRX"],
  [/^stellar$/, "XLM"],
  [/^polygon$/, "MATIC"],
  [/^cosmos$/, "ATOM"],
  [/^hedera$/, "HBAR"],
];
function cryptoSymbol(q: string): string | null {
  const up = q.trim().toUpperCase().replace(/\s+/g, " ");
  const pair = up.match(/^([A-Z0-9]{2,10})-(USD|CAD)$/);
  if (pair) return pair[1];
  if (CRYPTO_SYMS.has(up)) return up;
  const k = up.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  for (const [re, sym] of CRYPTO_NAMES) if (re.test(k)) return sym;
  return null;
}

const FREQ: Record<string, { en: string; fr: string }> = {
  weekly: { en: "Weekly", fr: "Hebdomadaire" },
  monthly: { en: "Monthly", fr: "Mensuelle" },
  quarterly: { en: "Quarterly", fr: "Trimestrielle" },
  semiannual: { en: "Twice a year", fr: "Semestrielle" },
  annual: { en: "Once a year", fr: "Annuelle" },
};

// French company names -> the English name the search service knows (keys without accents, lowercase)
const FR_ALIASES: [RegExp, string][] = [
  [/^banque royale( du canada)?$/, "royal bank"],
  [/^banque (toronto[- ]dominion|td)$/, "toronto-dominion"],
  [/^banque de montreal$/, "bank of montreal"],
  [/^banque (scotia|de nouvelle[- ]ecosse)$/, "bank of nova scotia"],
  [/^banque nationale( du canada)?$/, "national bank of canada"],
  [/^banque canadienne imperiale( de commerce)?$/, "canadian imperial bank"],
  [/^banque laurentienne$/, "laurentian bank"],
  [/^(canadien national|cn|chemin de fer canadien national|compagnie des chemins de fer nationaux du canada)$/, "canadian national railway"],
  [/^(canadien pacifique|cp|canadien pacifique kansas city)$/, "canadian pacific kansas city"],
  [/^financiere sun life$/, "sun life financial"],
  [/^(financiere )?manuvie$/, "manulife"],
  [/^petroliere imperiale$/, "imperial oil"],
  [/^(alimentation )?couche[- ]tard$/, "alimentation couche-tard"],
  [/^pembina$/, "pembina pipeline"],
  [/^ressources naturelles canadiennes$/, "canadian natural resources"],
  [/^pneus canadian tire|canadian tire$/, "canadian tire"],
  [/^thomson reuters$/, "thomson reuters"],
  [/^groupe ?tmx$/, "tmx group"],
  [/^intact( corporation financiere)?$/, "intact financial"],
  [/^power corporation( du canada)?$/, "power corporation of canada"],
  [/^great[- ]west lifeco$/, "great-west lifeco"],
  [/^hydro one$/, "hydro one"],
  [/^les compagnies loblaw( limitee)?|loblaw$/, "loblaw"],
  [/^metro( inc)?$/, "metro inc"],
  [/^saputo$/, "saputo"],
  [/^cgi$/, "cgi inc"],
  [/^bce|bell canada$/, "bce inc"],
];
const noAccents = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function aliasName(q: string): string | null {
  const k = noAccents(q).toLowerCase().replace(/\s+/g, " ").trim();
  for (const [re, en] of FR_ALIASES) if (re.test(k)) return en;
  return null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function TickerSearchBar() {
  const fr = useAppLang() === "fr";
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [others, setOthers] = useState<{ sym: string; name: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const T = {
    placeholder: fr ? "Rechercher" : "Search",
    others: fr ? "Autres résultats :" : "Other matches:",
    day24: fr ? "Variation sur 24 h" : "24 h change",
    range: fr ? "Plage sur 52 semaines" : "52-week range",
    cryptoNoDist: fr ? "Aucune (pas de dividende)" : "None (no dividend)",
    cryptoNote: fr
      ? "À titre informatif seulement. Les cryptomonnaies ne versent aucun dividende et sont très volatiles. Faites vos propres recherches."
      : "For information only. Cryptocurrencies pay no dividend and are very volatile. Do your own research.",
    search: fr ? "Rechercher" : "Search",
    intro: (t: string) => (fr ? `Voici mon résumé pour ${t}` : `Here is my summary of ${t}`),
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
        ? `Je ne trouve pas « ${t} ». Essayez le symbole ou le nom de l'entreprise (ex. : CNR ou Canadien National).`
        : `I can't find "${t}". Try the symbol or the company name (e.g. CNR or Canadian National).`,
    empty: fr ? "Écrivez un symbole ou un nom d'abord (ex. : HHIC ou Enbridge)." : "Type a symbol or a name first (e.g. HHIC or Enbridge).",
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

  async function loadQuote(sym: string): Promise<Result | null> {
    const [qr, dr] = await Promise.all([
      fetch(`${API_BASE}/api/canadian-quote/${encodeURIComponent(sym)}`).catch(() => null),
      fetch(`${API_BASE}/api/dividend-info/${encodeURIComponent(sym)}`).catch(() => null),
    ]);
    if (!qr || !qr.ok) return null;
    const q: Quote = await qr.json().catch(() => ({}));
    if (num(q.price) === null) return null;
    let d: DivInfo | null = null;
    try {
      if (dr && dr.ok) d = await dr.json();
    } catch {
      d = null;
    }
    const ticker = /\.US$/i.test(sym) ? sym.toUpperCase() : String(q.tmxSymbol || sym).toUpperCase();
    return { ticker, q, d };
  }

  // Company-name search: returns the best Canadian listing first (common shares on the TSX).
  async function searchByName(query: string): Promise<{ sym: string; name: string }[]> {
    try {
      const r = await fetch(`${API_BASE}/api/canadian-search?q=${encodeURIComponent(query)}`);
      if (!r.ok) return [];
      const j = await r.json();
      const list: { symbol: string; tmxSymbol?: string; name: string }[] = j?.results ?? [];
      const score = (x: { symbol: string }) =>
        /\.TO$/i.test(x.symbol) && !/-/.test(x.symbol) ? 0 : /\.TO$/i.test(x.symbol) ? 1 : /\.(V|NE|CN)$/i.test(x.symbol) ? 2 : 3;
      const seen = new Set<string>();
      return [...list]
        .sort((a, b) => score(a) - score(b))
        .map((x) => ({
          sym: /\.US$/i.test(x.symbol) ? x.symbol.toUpperCase() : String(x.tmxSymbol || x.symbol.replace(/\.(TO|V|NE|CN)$/i, "")).toUpperCase(),
          name: x.name,
        }))
        .filter((x) => (seen.has(x.sym) ? false : (seen.add(x.sym), true)));
    } catch {
      return [];
    }
  }

  async function run(raw?: string) {
    const typed = (raw ?? text).trim().toUpperCase().replace(/\s+/g, " ").replace(/^(TSX|TSXV|CVE):/, "");
    if (raw) setText(typed);
    if (!typed) {
      setRes(null);
      setErr(T.empty);
      return;
    }
    inputRef.current?.blur(); // close the phone keyboard so the answer is visible
    setBusy(true);
    setErr(null);
    setRes(null);
    setOthers([]);
    try {
      const cs = cryptoSymbol(typed);
      if (cs) {
        const cr = await fetch(`${API_BASE}/api/crypto-quote/${encodeURIComponent(cs)}`).catch(() => null);
        if (cr && cr.ok) {
          const c: Crypto = await cr.json();
          if (num(c.price) !== null) {
            setRes({ ticker: `${c.name} (${c.symbol})`, q: { name: fr ? "Cryptomonnaie" : "Cryptocurrency" }, d: null, crypto: c });
            return;
          }
        }
      }
      const looksLikeSymbol = /^[A-Z0-9]{1,6}([.-][A-Z]{1,3})?$/.test(typed);
      const alias = aliasName(typed);
      const namesP = searchByName(alias ?? noAccents(typed));
      let result: Result | null = looksLikeSymbol && !alias ? await loadQuote(typed.replace(/\.TO$/, "")) : null;
      const bySymbol = !!result;
      const names = await namesP;
      if (!result) {
        for (const n of names.slice(0, 3)) {
          result = await loadQuote(n.sym);
          if (result) break;
        }
      }
      if (!result) throw new Error("nf");
      setRes(result);
      // "Other matches" only when the user typed a name (a symbol already points to one listing)
      setOthers(bySymbol ? [] : names.filter((n) => n.sym !== result!.ticker).slice(0, 3));
    } catch {
      setErr(T.notFound(typed));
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
    // Use the most recent ex-dividend date known by either source (one may already show the next one)
    const exA = (d?.lastExDate || "").slice(0, 10);
    const exB = (q.exDividendDate || "").slice(0, 10);
    const ex = date(exA > exB ? exA : exB || exA);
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

    if (res.crypto) {
      const c = res.crypto;
      const cp = num(c.changesPercentage);
      const cc = num(c.change);
      rows.length = 0;
      rows.push(
        { id: "price", k: `${T.price} (${c.currency})`, v: money(c.price, "CAD", c.price < 1 ? 6 : 2) },
        ...(c.priceUsd !== null && c.currency === "CAD" ? [{ id: "usd", k: `${T.price} (USD)`, v: money(c.priceUsd, "USD", c.priceUsd < 1 ? 6 : 2) }] : []),
        {
          id: "day",
          k: T.day24,
          v: (
            <span className={(cp ?? 0) > 0 ? "text-emerald-400" : (cp ?? 0) < 0 ? "text-red-400" : ""}>
              {cc !== null ? `${cc > 0 ? "+" : cc < 0 ? "-" : ""}${money(Math.abs(cc), "CAD", c.price < 1 ? 6 : 2)} ` : ""}({pct(cp, true)})
            </span>
          ),
        },
        ...(c.yearLow !== null && c.yearHigh !== null
          ? [{ id: "range", k: T.range, v: `${money(c.yearLow, "CAD", c.price < 1 ? 4 : c.price < 100 ? 2 : 0)} – ${money(c.yearHigh, "CAD", c.price < 1 ? 4 : c.price < 100 ? 2 : 0)}` }]
          : []),
        { id: "dist", k: T.dist, v: T.cryptoNoDist },
      );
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
        {others.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="ticker-search-others">
            <span className="text-sm text-muted-foreground">{T.others}</span>
            {others.map((o) => (
              <button
                key={o.sym}
                type="button"
                onClick={() => run(o.sym)}
                title={o.name}
                className="h-9 max-w-full px-3 rounded-lg bg-sky-700 text-white text-sm font-bold hover:bg-sky-600 truncate"
              >
                {o.sym} <span className="font-normal opacity-90">· {o.name.length > 26 ? `${o.name.slice(0, 25)}…` : o.name}</span>
              </button>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-amber-200/90">{res.crypto ? T.cryptoNote : T.note}</p>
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
            maxLength={40}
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
