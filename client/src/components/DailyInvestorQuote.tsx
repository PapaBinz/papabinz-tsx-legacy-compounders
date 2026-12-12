import type React from "react";
import { MiniPapaBinzWalker } from "@/components/MiniPapaBinzWalker";
import { useEffect, useState } from "react";
import { Quote } from "lucide-react";
import { sanitizeWording } from "@shared/wording";
import { useAppLang, setAppLang } from "@/lib/i18n";

interface InvestorQuote { moods: string; text: string; fr: string; author: string; who: string; whoFr: string }

// Positive, long-term quotes from renowned figures in investment history, with careful French versions.
const QUOTES: InvestorQuote[] = [
  { moods: "un", text: "The big money is not in the buying and selling, but in the waiting.", fr: "Le gros argent ne se fait pas en achetant et en vendant, mais en attendant.", author: "Charlie Munger", who: "Vice-Chairman, Berkshire Hathaway", whoFr: "Vice-président du conseil, Berkshire Hathaway" },
  { moods: "un", text: "The first rule of compounding: never interrupt it unnecessarily.", fr: "La première règle des intérêts composés : ne jamais les interrompre inutilement.", author: "Charlie Munger", who: "Vice-Chairman, Berkshire Hathaway", whoFr: "Vice-président du conseil, Berkshire Hathaway" },
  { moods: "dn", text: "Time is your friend; impulse is your enemy.", fr: "Le temps est votre ami; l'impulsivité est votre ennemie.", author: "John C. Bogle", who: "Founder of Vanguard", whoFr: "Fondateur de Vanguard" },
  { moods: "n", text: "Don't look for the needle in the haystack. Just buy the haystack.", fr: "Ne cherchez pas l'aiguille dans la botte de foin. Achetez simplement la botte de foin.", author: "John C. Bogle", who: "Founder of Vanguard", whoFr: "Fondateur de Vanguard" },
  { moods: "d", text: "Stay the course.", fr: "Gardez le cap.", author: "John C. Bogle", who: "Founder of Vanguard", whoFr: "Fondateur de Vanguard" },
  { moods: "un", text: "In the short run, the market is a voting machine, but in the long run, it is a weighing machine.", fr: "À court terme, le marché est une machine à voter, mais à long terme, c'est une machine à peser.", author: "Benjamin Graham", who: "Father of value investing", whoFr: "Père de l'investissement dans la valeur" },
  { moods: "dn", text: "The investor's chief problem, and even his worst enemy, is likely to be himself.", fr: "Le principal problème de l'investisseur, et même son pire ennemi, sera probablement lui-même.", author: "Benjamin Graham", who: "Author of The Intelligent Investor", whoFr: "Auteur de L'investisseur intelligent" },
  { moods: "du", text: "Bull markets are born on pessimism, grow on skepticism, mature on optimism and die on euphoria.", fr: "Les marchés haussiers naissent dans le pessimisme, grandissent dans le scepticisme, mûrissent dans l'optimisme et meurent dans l'euphorie.", author: "Sir John Templeton", who: "Founder of the Templeton Funds", whoFr: "Fondateur des fonds Templeton" },
  { moods: "d", text: "The time of maximum pessimism is the best time to buy.", fr: "Le moment du pessimisme maximal est le meilleur moment pour acheter.", author: "Sir John Templeton", who: "Founder of the Templeton Funds", whoFr: "Fondateur des fonds Templeton" },
  { moods: "d", text: "The real key to making money in stocks is not to get scared out of them.", fr: "La vraie clé pour gagner de l'argent en Bourse, c'est de ne pas se laisser chasser par la peur.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { moods: "un", text: "Know what you own, and know why you own it.", fr: "Sachez ce que vous possédez, et sachez pourquoi vous le possédez.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { moods: "n", text: "Behind every stock is a company. Find out what it's doing.", fr: "Derrière chaque action, il y a une entreprise. Découvrez ce qu'elle fait.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { moods: "d", text: "Far more money has been lost by investors preparing for corrections, or trying to anticipate corrections, than has been lost in corrections themselves.", fr: "Les investisseurs ont perdu bien plus d'argent à se préparer aux corrections, ou à essayer de les prévoir, que dans les corrections elles-mêmes.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { moods: "d", text: "You make most of your money in a bear market, you just don't realize it at the time.", fr: "C'est dans un marché baissier qu'on fait la plus grande partie de son argent; on ne s'en rend simplement pas compte sur le moment.", author: "Shelby Cullom Davis", who: "Investor and founder of Davis Advisors", whoFr: "Investisseur et fondateur de Davis Advisors" },
  { moods: "u", text: "The stock market is filled with individuals who know the price of everything, but the value of nothing.", fr: "La Bourse est remplie de gens qui connaissent le prix de tout, mais la valeur de rien.", author: "Philip A. Fisher", who: "Author of Common Stocks and Uncommon Profits", whoFr: "Auteur de Common Stocks and Uncommon Profits" },
  { moods: "u", text: "If the job has been correctly done when a common stock is purchased, the time to sell it is almost never.", fr: "Si le travail a été bien fait au moment d'acheter une action, le bon moment pour la vendre n'arrive presque jamais.", author: "Philip A. Fisher", who: "Author of Common Stocks and Uncommon Profits", whoFr: "Auteur de Common Stocks and Uncommon Profits" },
  { moods: "un", text: "It never was my thinking that made the big money for me. It always was my sitting.", fr: "Ce n'est jamais ma réflexion qui m'a fait gagner gros. C'est toujours ma patience à rester assis.", author: "Jesse Livermore", who: "Legendary trader, 1900s", whoFr: "Spéculateur légendaire, années 1900" },
  { moods: "n", text: "An investment in knowledge pays the best interest.", fr: "Un investissement dans le savoir rapporte toujours le meilleur intérêt.", author: "Benjamin Franklin", who: "Founding Father of the United States", whoFr: "Père fondateur des États-Unis" },
  { moods: "n", text: "Change is the investor's only certainty.", fr: "Le changement est la seule certitude de l'investisseur.", author: "Thomas Rowe Price Jr.", who: "Founder of T. Rowe Price", whoFr: "Fondateur de T. Rowe Price" },
  { moods: "dn", text: "You can't predict. You can prepare.", fr: "On ne peut pas prédire. On peut se préparer.", author: "Howard Marks", who: "Co-founder of Oaktree Capital", whoFr: "Cofondateur d'Oaktree Capital" },
  { moods: "u", text: "Value investing is at its core the marriage of a contrarian streak and a calculator.", fr: "L'investissement dans la valeur, c'est au fond le mariage d'un esprit à contre-courant et d'une calculatrice.", author: "Seth Klarman", who: "Founder of Baupost Group", whoFr: "Fondateur de Baupost Group" },
  { moods: "d", text: "The stock market is a device for transferring money from the impatient to the patient.", fr: "La Bourse est un mécanisme qui transfère l'argent des impatients vers les patients.", author: "Charlie Munger", who: "Often attributed; Berkshire Hathaway", whoFr: "Citation souvent attribuée; Berkshire Hathaway" },
  { moods: "d", text: "The stock market is a giant distraction to the business of investing.", fr: "La Bourse est une immense distraction qui nous éloigne de l'essentiel : investir.", author: "John C. Bogle", who: "Founder of Vanguard", whoFr: "Fondateur de Vanguard" },
  { moods: "du", text: "The intelligent investor is a realist who sells to optimists and buys from pessimists.", fr: "L'investisseur intelligent est un réaliste qui vend aux optimistes et achète aux pessimistes.", author: "Benjamin Graham", who: "Author of The Intelligent Investor", whoFr: "Auteur de L'investisseur intelligent" },
  { moods: "d", text: "In the stock market, the most important organ is the stomach, not the brain.", fr: "En Bourse, l'organe le plus important, c'est l'estomac, pas le cerveau.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { moods: "d", text: "To buy when others are despondently selling and to sell when others are avidly buying requires the greatest fortitude and pays the greatest reward.", fr: "Acheter quand les autres vendent dans le désespoir, et vendre quand les autres achètent avec avidité, demande le plus grand courage et procure la plus grande récompense.", author: "Sir John Templeton", who: "Founder of the Templeton Funds", whoFr: "Fondateur des fonds Templeton" },
];

const LOCK_KEY = "papabinz_daily_quote_v2"; // { day, group, idx }: the quote stays the same all day

export type QuoteMood = "very-strong" | "strong" | "neutral" | "weak" | "very-weak";
type Group = "d" | "n" | "u";
const groupOf = (m: QuoteMood): Group => (m === "weak" || m === "very-weak" ? "d" : m === "neutral" ? "n" : "u");

const GROUP_LABEL: Record<Group, { en: string; fr: string }> = {
  d: { en: "Picked to keep calm on a down day", fr: "Choisie pour garder son calme un jour de baisse" },
  n: { en: "Picked for a quiet market day", fr: "Choisie pour un marché calme" },
  u: { en: "Picked to stay disciplined on an up day", fr: "Choisie pour rester discipliné un jour de hausse" },
};

/** Day number in Toronto time, so everyone sees the same quote on the same day. */
function torontoDay(): number {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
}

/** Pick today's quote from the quotes that fit the market mood (same day + same mood = same quote for everyone). */
function pickIndex(day: number, group: Group): number {
  const pool = QUOTES.map((q, i) => (q.moods.includes(group) ? i : -1)).filter((i) => i >= 0);
  return pool[day % pool.length];
}

interface Lock { day: number; group: Group; idx: number }
function readLock(): Lock | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOCK_KEY) || "null");
    return v && typeof v.day === "number" && typeof v.idx === "number" && QUOTES[v.idx] ? v : null;
  } catch {
    return null;
  }
}

/** True when the browser has translated the page to French (Chrome, Edge, Safari set <html lang="fr...">). */
function pageIsFrench(): boolean {
  return (document.documentElement.getAttribute("lang") || "").toLowerCase().startsWith("fr");
}

function usePageFrench(): boolean {
  const [fr, setFr] = useState(pageIsFrench);
  useEffect(() => {
    const obs = new MutationObserver(() => setFr(pageIsFrench()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["lang", "class"] });
    return () => obs.disconnect();
  }, []);
  return fr;
}

/**
 * One quote per day, matched to the market mood.
 * The mood at the moment the app is first opened that day decides the quote, then it stays locked all day,
 * even if the market changes. A new quote is chosen automatically after midnight (Toronto time).
 */
export function DailyInvestorQuote({ mood, ready, notice }: { mood: QuoteMood; ready: boolean; notice?: React.ReactNode }) {
  const [day, setDay] = useState(torontoDay);
  const [lock, setLock] = useState<Lock | null>(() => {
    const l = readLock();
    return l && l.day === torontoDay() ? l : null;
  });

  // Notice a new day while the app stays open, or when it comes back to the screen.
  useEffect(() => {
    const check = () => setDay(torontoDay());
    const t = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  // Lock today's quote as soon as the live market mood is known.
  useEffect(() => {
    if (lock && lock.day === day) return;
    if (!ready) return;
    const group = groupOf(mood);
    const next: Lock = { day, group, idx: pickIndex(day, group) };
    setLock(next);
    try { localStorage.setItem(LOCK_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }, [day, ready, mood, lock]);

  // The FR / EN button switches the whole app (see lib/i18n). The quote itself uses hand-written French.
  const appLang = useAppLang();
  const pageFr = usePageFrench();
  const fr = appLang === "fr" || pageFr;
  const appIsFr = appLang === "fr";

  const active = lock && lock.day === day ? lock : null;
  const group: Group = active?.group ?? groupOf(mood);
  const q = QUOTES[active?.idx ?? pickIndex(day, group)];
  const text = sanitizeWording(fr ? q.fr : q.text);
  const who = sanitizeWording(fr ? q.whoFr : q.who);

  return (
    <>
    {/* Language choice: English is the default. A = English, F = Français. */}
    <div
      translate="no"
      className="notranslate relative w-full max-w-xl mx-auto mb-1.5 flex items-center justify-end gap-1.5 h-10"
      style={{ ["--pb-walk-end" as string]: "calc(100% - 132px)" }}
      data-testid="lang-switch"
    >
      <MiniPapaBinzWalker />
      <button
        type="button"
        onClick={() => setAppLang("en")}
        aria-pressed={!appIsFr}
        aria-label="English"
        title="English"
        data-testid="btn-lang-en"
        className={`h-7 min-w-7 px-2 rounded-md text-[12px] font-extrabold text-white transition ${
          !appIsFr ? "bg-sky-600 ring-2 ring-sky-300" : "bg-sky-600/40 hover:bg-sky-600/70"
        }`}
      >
        A
      </button>
      <button
        type="button"
        onClick={() => setAppLang("fr")}
        aria-pressed={appIsFr}
        aria-label="Français"
        title="Français"
        data-testid="btn-lang-fr"
        className={`h-7 min-w-7 px-2 rounded-md text-[12px] font-extrabold text-white transition ${
          appIsFr ? "bg-rose-600 ring-2 ring-rose-300" : "bg-rose-600/40 hover:bg-rose-600/70"
        }`}
      >
        F
      </button>
    </div>
    {notice}
    <figure
      // translate="no" keeps the hand-written French exact when the browser translates the page.
      translate="no"
      lang={fr ? "fr" : "en"}
      className={`notranslate relative w-full max-w-xl mx-auto rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-sky-500/10 to-amber-500/10 px-4 py-3 sm:px-5 sm:py-4 transition-opacity duration-500 ${active ? "opacity-100" : "opacity-0"}`}
      data-testid="daily-investor-quote"
      data-lang={fr ? "fr" : "en"}
      data-quote-group={group}
      data-quote-locked={active ? "yes" : "no"}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
          <Quote className="w-3.5 h-3.5" /> {fr ? "Citation du jour" : "Quote of the Day"}
        </span>
      </div>
      <blockquote className="text-sm sm:text-base font-semibold leading-snug text-foreground" data-testid="text-quote">
        {fr ? `« ${text} »` : `“${text}”`}
      </blockquote>
      <figcaption className="mt-1.5 text-xs text-muted-foreground" data-testid="text-quote-author">
        <span className="font-bold text-amber-600 dark:text-amber-400">{q.author}</span> · {who}
      </figcaption>
      <div className="mt-1 text-[10px] sm:text-[11px] text-muted-foreground/80" data-testid="text-quote-mood">
        {fr ? GROUP_LABEL[group].fr : GROUP_LABEL[group].en}
      </div>
    </figure>
    </>
  );
}
