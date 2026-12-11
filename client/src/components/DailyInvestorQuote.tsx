import { useEffect, useMemo, useState } from "react";
import { Quote, ChevronLeft, ChevronRight } from "lucide-react";
import { sanitizeWording } from "@shared/wording";

interface InvestorQuote { text: string; fr: string; author: string; who: string; whoFr: string }

// Positive, long-term quotes from renowned figures in investment history, with careful French versions.
const QUOTES: InvestorQuote[] = [
  { text: "The big money is not in the buying and selling, but in the waiting.", fr: "Le gros argent ne se fait pas en achetant et en vendant, mais en attendant.", author: "Charlie Munger", who: "Vice-Chairman, Berkshire Hathaway", whoFr: "Vice-président du conseil, Berkshire Hathaway" },
  { text: "The first rule of compounding: never interrupt it unnecessarily.", fr: "La première règle des intérêts composés : ne jamais les interrompre inutilement.", author: "Charlie Munger", who: "Vice-Chairman, Berkshire Hathaway", whoFr: "Vice-président du conseil, Berkshire Hathaway" },
  { text: "Time is your friend; impulse is your enemy.", fr: "Le temps est votre ami; l'impulsivité est votre ennemie.", author: "John C. Bogle", who: "Founder of Vanguard", whoFr: "Fondateur de Vanguard" },
  { text: "Don't look for the needle in the haystack. Just buy the haystack.", fr: "Ne cherchez pas l'aiguille dans la botte de foin. Achetez simplement la botte de foin.", author: "John C. Bogle", who: "Founder of Vanguard", whoFr: "Fondateur de Vanguard" },
  { text: "Stay the course.", fr: "Gardez le cap.", author: "John C. Bogle", who: "Founder of Vanguard", whoFr: "Fondateur de Vanguard" },
  { text: "In the short run, the market is a voting machine, but in the long run, it is a weighing machine.", fr: "À court terme, le marché est une machine à voter, mais à long terme, c'est une machine à peser.", author: "Benjamin Graham", who: "Father of value investing", whoFr: "Père de l'investissement dans la valeur" },
  { text: "The investor's chief problem, and even his worst enemy, is likely to be himself.", fr: "Le principal problème de l'investisseur, et même son pire ennemi, sera probablement lui-même.", author: "Benjamin Graham", who: "Author of The Intelligent Investor", whoFr: "Auteur de L'investisseur intelligent" },
  { text: "Bull markets are born on pessimism, grow on skepticism, mature on optimism and die on euphoria.", fr: "Les marchés haussiers naissent dans le pessimisme, grandissent dans le scepticisme, mûrissent dans l'optimisme et meurent dans l'euphorie.", author: "Sir John Templeton", who: "Founder of the Templeton Funds", whoFr: "Fondateur des fonds Templeton" },
  { text: "The time of maximum pessimism is the best time to buy.", fr: "Le moment du pessimisme maximal est le meilleur moment pour acheter.", author: "Sir John Templeton", who: "Founder of the Templeton Funds", whoFr: "Fondateur des fonds Templeton" },
  { text: "The real key to making money in stocks is not to get scared out of them.", fr: "La vraie clé pour gagner de l'argent en Bourse, c'est de ne pas se laisser chasser par la peur.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { text: "Know what you own, and know why you own it.", fr: "Sachez ce que vous possédez, et sachez pourquoi vous le possédez.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { text: "Behind every stock is a company. Find out what it's doing.", fr: "Derrière chaque action, il y a une entreprise. Découvrez ce qu'elle fait.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { text: "Far more money has been lost by investors preparing for corrections, or trying to anticipate corrections, than has been lost in corrections themselves.", fr: "Les investisseurs ont perdu bien plus d'argent à se préparer aux corrections, ou à essayer de les prévoir, que dans les corrections elles-mêmes.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund", whoFr: "Gestionnaire du fonds Fidelity Magellan" },
  { text: "You make most of your money in a bear market, you just don't realize it at the time.", fr: "C'est dans un marché baissier qu'on fait la plus grande partie de son argent; on ne s'en rend simplement pas compte sur le moment.", author: "Shelby Cullom Davis", who: "Investor and founder of Davis Advisors", whoFr: "Investisseur et fondateur de Davis Advisors" },
  { text: "The stock market is filled with individuals who know the price of everything, but the value of nothing.", fr: "La Bourse est remplie de gens qui connaissent le prix de tout, mais la valeur de rien.", author: "Philip A. Fisher", who: "Author of Common Stocks and Uncommon Profits", whoFr: "Auteur de Common Stocks and Uncommon Profits" },
  { text: "If the job has been correctly done when a common stock is purchased, the time to sell it is almost never.", fr: "Si le travail a été bien fait au moment d'acheter une action, le bon moment pour la vendre n'arrive presque jamais.", author: "Philip A. Fisher", who: "Author of Common Stocks and Uncommon Profits", whoFr: "Auteur de Common Stocks and Uncommon Profits" },
  { text: "It never was my thinking that made the big money for me. It always was my sitting.", fr: "Ce n'est jamais ma réflexion qui m'a fait gagner gros. C'est toujours ma patience à rester assis.", author: "Jesse Livermore", who: "Legendary trader, 1900s", whoFr: "Spéculateur légendaire, années 1900" },
  { text: "An investment in knowledge pays the best interest.", fr: "Un investissement dans le savoir rapporte toujours le meilleur intérêt.", author: "Benjamin Franklin", who: "Founding Father of the United States", whoFr: "Père fondateur des États-Unis" },
  { text: "Change is the investor's only certainty.", fr: "Le changement est la seule certitude de l'investisseur.", author: "Thomas Rowe Price Jr.", who: "Founder of T. Rowe Price", whoFr: "Fondateur de T. Rowe Price" },
  { text: "You can't predict. You can prepare.", fr: "On ne peut pas prédire. On peut se préparer.", author: "Howard Marks", who: "Co-founder of Oaktree Capital", whoFr: "Cofondateur d'Oaktree Capital" },
  { text: "Value investing is at its core the marriage of a contrarian streak and a calculator.", fr: "L'investissement dans la valeur, c'est au fond le mariage d'un esprit à contre-courant et d'une calculatrice.", author: "Seth Klarman", who: "Founder of Baupost Group", whoFr: "Fondateur de Baupost Group" },
  { text: "The stock market is a device for transferring money from the impatient to the patient.", fr: "La Bourse est un mécanisme qui transfère l'argent des impatients vers les patients.", author: "Charlie Munger", who: "Often attributed; Berkshire Hathaway", whoFr: "Citation souvent attribuée; Berkshire Hathaway" },
];

const LANG_KEY = "papabinz_quote_lang_v1"; // "auto" | "en" | "fr", private to this browser

/** Day number in Toronto time, so everyone sees the same quote on the same day. */
function torontoDayIndex(): number {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
}

/** True when the browser has translated the page to French (Chrome, Edge, Safari set <html lang="fr...">). */
function pageIsFrench(): boolean {
  const html = document.documentElement;
  return (html.getAttribute("lang") || "").toLowerCase().startsWith("fr");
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

export function DailyInvestorQuote() {
  const base = useMemo(() => torontoDayIndex() % QUOTES.length, []);
  const [offset, setOffset] = useState(0);
  const [pref, setPref] = useState<"auto" | "en" | "fr">(() => {
    try {
      const v = localStorage.getItem(LANG_KEY);
      return v === "en" || v === "fr" ? v : "auto";
    } catch {
      return "auto";
    }
  });
  const pageFr = usePageFrench();
  const fr = pref === "fr" || (pref === "auto" && pageFr);

  const toggleLang = () => {
    const next = fr ? "en" : "fr";
    setPref(next);
    try { localStorage.setItem(LANG_KEY, next); } catch { /* private mode */ }
  };

  const idx = (((base + offset) % QUOTES.length) + QUOTES.length) % QUOTES.length;
  const q = QUOTES[idx];
  const text = sanitizeWording(fr ? q.fr : q.text);
  const who = sanitizeWording(fr ? q.whoFr : q.who);
  const title = offset === 0 ? (fr ? "Citation du jour" : "Quote of the Day") : fr ? "Plus de sagesse" : "More Wisdom";

  return (
    <figure
      // translate="no" keeps the hand-written French exact when the browser translates the page.
      translate="no"
      lang={fr ? "fr" : "en"}
      className="notranslate relative w-full max-w-xl mx-auto rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-sky-500/10 to-amber-500/10 px-4 py-3 sm:px-5 sm:py-4"
      data-testid="daily-investor-quote"
      data-lang={fr ? "fr" : "en"}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
          <Quote className="w-3.5 h-3.5" /> {title}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleLang}
            aria-label={fr ? "Show quote in English" : "Afficher la citation en français"}
            title={fr ? "Show in English" : "Afficher en français"}
            data-testid="btn-quote-lang"
            className="h-7 px-2.5 rounded-full bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-extrabold"
          >
            {fr ? "EN" : "FR"}
          </button>
          <button
            type="button"
            onClick={() => setOffset((o) => o - 1)}
            aria-label={fr ? "Citation précédente" : "Previous quote"}
            data-testid="btn-quote-prev"
            className="w-7 h-7 rounded-full bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setOffset((o) => o + 1)}
            aria-label={fr ? "Citation suivante" : "Next quote"}
            data-testid="btn-quote-next"
            className="w-7 h-7 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <blockquote className="text-sm sm:text-base font-semibold leading-snug text-foreground" data-testid="text-quote">
        {fr ? `« ${text} »` : `“${text}”`}
      </blockquote>
      <figcaption className="mt-1.5 text-xs text-muted-foreground" data-testid="text-quote-author">
        <span className="font-bold text-amber-600 dark:text-amber-400">{q.author}</span> · {who}
      </figcaption>
    </figure>
  );
}
