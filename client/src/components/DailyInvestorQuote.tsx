import { useMemo, useState } from "react";
import { Quote, ChevronLeft, ChevronRight } from "lucide-react";

interface InvestorQuote { text: string; author: string; who: string }

// Positive, long-term quotes from renowned figures in investment history.
const QUOTES: InvestorQuote[] = [
  { text: "The big money is not in the buying and selling, but in the waiting.", author: "Charlie Munger", who: "Vice-Chairman, Berkshire Hathaway" },
  { text: "The first rule of compounding: never interrupt it unnecessarily.", author: "Charlie Munger", who: "Vice-Chairman, Berkshire Hathaway" },
  { text: "Time is your friend; impulse is your enemy.", author: "John C. Bogle", who: "Founder of Vanguard" },
  { text: "Don't look for the needle in the haystack. Just buy the haystack.", author: "John C. Bogle", who: "Founder of Vanguard" },
  { text: "Stay the course.", author: "John C. Bogle", who: "Founder of Vanguard" },
  { text: "In the short run, the market is a voting machine, but in the long run, it is a weighing machine.", author: "Benjamin Graham", who: "Father of value investing" },
  { text: "The investor's chief problem, and even his worst enemy, is likely to be himself.", author: "Benjamin Graham", who: "Author of The Intelligent Investor" },
  { text: "Bull markets are born on pessimism, grow on skepticism, mature on optimism and die on euphoria.", author: "Sir John Templeton", who: "Founder of the Templeton Funds" },
  { text: "The time of maximum pessimism is the best time to buy.", author: "Sir John Templeton", who: "Founder of the Templeton Funds" },
  { text: "The real key to making money in stocks is not to get scared out of them.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund" },
  { text: "Know what you own, and know why you own it.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund" },
  { text: "Behind every stock is a company. Find out what it's doing.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund" },
  { text: "Far more money has been lost by investors preparing for corrections, or trying to anticipate corrections, than has been lost in corrections themselves.", author: "Peter Lynch", who: "Manager of the Fidelity Magellan Fund" },
  { text: "You make most of your money in a bear market, you just don't realize it at the time.", author: "Shelby Cullom Davis", who: "Investor and founder of Davis Advisors" },
  { text: "The stock market is filled with individuals who know the price of everything, but the value of nothing.", author: "Philip A. Fisher", who: "Author of Common Stocks and Uncommon Profits" },
  { text: "If the job has been correctly done when a common stock is purchased, the time to sell it is almost never.", author: "Philip A. Fisher", who: "Author of Common Stocks and Uncommon Profits" },
  { text: "It never was my thinking that made the big money for me. It always was my sitting.", author: "Jesse Livermore", who: "Legendary trader, 1900s" },
  { text: "An investment in knowledge pays the best interest.", author: "Benjamin Franklin", who: "Founding Father of the United States" },
  { text: "Change is the investor's only certainty.", author: "Thomas Rowe Price Jr.", who: "Founder of T. Rowe Price" },
  { text: "You can't predict. You can prepare.", author: "Howard Marks", who: "Co-founder of Oaktree Capital" },
  { text: "Value investing is at its core the marriage of a contrarian streak and a calculator.", author: "Seth Klarman", who: "Founder of Baupost Group" },
  { text: "The stock market is a device for transferring money from the impatient to the patient.", author: "Charlie Munger", who: "Often attributed; Berkshire Hathaway" },
];

/** Day number in Toronto time, so everyone sees the same quote on the same day. */
function torontoDayIndex(): number {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
}

export function DailyInvestorQuote() {
  const base = useMemo(() => torontoDayIndex() % QUOTES.length, []);
  const [offset, setOffset] = useState(0);
  const idx = (((base + offset) % QUOTES.length) + QUOTES.length) % QUOTES.length;
  const q = QUOTES[idx];

  return (
    <figure
      className="relative w-full max-w-xl mx-auto rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/10 via-sky-500/10 to-amber-500/10 px-4 py-3 sm:px-5 sm:py-4"
      data-testid="daily-investor-quote"
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
          <Quote className="w-3.5 h-3.5" /> {offset === 0 ? "Quote of the Day" : "More Wisdom"}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setOffset((o) => o - 1)}
            aria-label="Previous quote"
            data-testid="btn-quote-prev"
            className="w-7 h-7 rounded-full bg-sky-600 hover:bg-sky-500 text-white inline-flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setOffset((o) => o + 1)}
            aria-label="Next quote"
            data-testid="btn-quote-next"
            className="w-7 h-7 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <blockquote className="text-sm sm:text-base font-semibold leading-snug text-foreground" data-testid="text-quote">
        “{q.text}”
      </blockquote>
      <figcaption className="mt-1.5 text-xs text-muted-foreground" data-testid="text-quote-author">
        <span className="font-bold text-amber-600 dark:text-amber-400">{q.author}</span> · {q.who}
      </figcaption>
    </figure>
  );
}
