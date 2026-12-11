/**
 * On-device screenshot reader for brokerage holdings (built for Wealthsimple).
 * Everything runs in the visitor's browser: the image is never uploaded.
 * The OCR engine and English language file are served from this app (/ocr/),
 * so no third-party service sees anything either.
 */
import type { StockScreenerRow } from "@shared/schema";

export interface ParsedHolding {
  ticker: string;
  name: string;
  amount: number | null;
  shares: number | null;
  known: boolean;
}

const ocrBase = () => new URL("ocr/", document.baseURI).href;

/** Upscale small screenshots, convert to grayscale, and invert dark mode so OCR reads better. */
async function prepareImage(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("Could not open this image"));
      i.src = url;
    });
    const scale = img.width < 1400 ? Math.min(3, 1400 / img.width) : 1;
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const px = d.data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      px[i] = px[i + 1] = px[i + 2] = g;
      sum += g;
    }
    const dark = sum / (px.length / 4) < 115;
    if (dark) for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 255 - px[i];
    ctx.putImageData(d, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Read all text lines from the screenshots, entirely on this device. */
export async function readScreenshots(
  files: File[],
  onProgress: (pct: number, label: string) => void
): Promise<string[]> {
  onProgress(2, "Loading the private text reader (first time only)...");
  const { createWorker } = await import("tesseract.js");
  const base = ocrBase();
  const worker = await createWorker("eng", 1, {
    workerPath: base + "worker.min.js",
    corePath: base,
    langPath: base.replace(/\/$/, ""),
    gzip: true,
    workerBlobURL: false,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") onProgress(-1, `Reading... ${Math.round(m.progress * 100)}%`);
    },
  });
  const lines: string[] = [];
  try {
    for (let i = 0; i < files.length; i++) {
      onProgress(10 + Math.round((i / files.length) * 85), `Reading screenshot ${i + 1} of ${files.length}...`);
      const canvas = await prepareImage(files[i]);
      const { data } = await worker.recognize(canvas);
      lines.push(...data.text.split(/\n+/).map((l) => l.trim()).filter(Boolean));
    }
  } finally {
    await worker.terminate();
  }
  onProgress(100, "Done");
  return lines;
}

/* ------------------------------ parsing ------------------------------ */

// Uppercase words that look like tickers but are not holdings.
const NOT_TICKERS = new Set(
  ("CAD USD TFSA RRSP FHSA RRIF RESP LIRA CELI REER CELIAPP FERR ETF FNB NYSE TSX TSXV NASDAQ NEO CBOE CSE " +
    "AM PM ET EST EDT MO YR YTD ALL DAY WEEK MONTH YEAR MAX TOTAL BUY SELL OK THE AND FOR INC LTD CORP CO OF " +
    "CDR DRIP NAV MER ID US CA GO NEW TOP ROC APY APR PDF Q A I").split(" ")
);
const NAME_STOP = new Set(["inc", "inc.", "corp", "corp.", "corporation", "ltd", "ltd.", "limited", "the", "of", "co", "co.", "company", "group", "trust", "fund", "etf", "index", "&", "-"]);

function nameKey(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9&.\- ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !NAME_STOP.has(w));
  return words.slice(0, 2).join(" ");
}

/** Parse "$5,123.45", "5 123,45 $", "5123.45" into a number. */
export function parseMoney(raw: string): number | null {
  let s = raw.replace(/[$\s\u00a0\u202f]/g, "").replace(/CAD|USD/gi, "");
  if (!/\d/.test(s)) return null;
  if (/,\d{2}$/.test(s) && !/\.\d{2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// A dollar figure that is not a gain/loss (+/-) and not a percentage.
const MONEY_RE =
  /(^|[^+\-−\d.,])\$?\s?(\d{1,3}(?:[ ,\u00a0\u202f]\d{3})*(?:[.,]\d{2})|\d+(?:[.,]\d{2}))\s?\$?(?!\s?%)(?![\d.,])/g;

function findMoney(line: string): number | null {
  if (/%/.test(line) && !/\$/.test(line)) return null;
  MONEY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let best: number | null = null;
  while ((m = MONEY_RE.exec(line))) {
    const before = line.slice(Math.max(0, m.index - 2), m.index + m[1].length);
    if (/[+\-−]\s?\$?$/.test(before)) continue;
    const v = parseMoney(m[2]);
    if (v === null) continue;
    const hasDollar = /\$/.test(line.slice(m.index, m.index + m[0].length + 2));
    if (hasDollar) return v;
    if (best === null) best = v;
  }
  return best;
}

function findShares(line: string): number | null {
  const m = line.match(/(\d+(?:[.,]\d+)?)\s*(shares?|actions?|parts?|units?)\b/i);
  return m ? Number(m[1].replace(",", ".")) : null;
}

/** Turn OCR lines into holdings by spotting tickers or company names, then the next dollar value. */
export function parseHoldings(lines: string[], stocks: StockScreenerRow[]): ParsedHolding[] {
  const byTicker = new Map<string, StockScreenerRow>();
  const byName: { key: string; row: StockScreenerRow }[] = [];
  for (const s of stocks) {
    byTicker.set(s.shortTicker.toUpperCase(), s);
    const k = nameKey(s.name);
    if (k.length >= 4) byName.push({ key: k, row: s });
  }
  byName.sort((a, b) => b.key.length - a.key.length);

  const detect = (line: string): { ticker: string; name: string; known: boolean } | null => {
    const tokens = line.match(/\b[A-Z]{1,5}(?:\.[A-Z]{1,2})?\b/g) || [];
    for (const t of tokens) {
      const clean = t.replace(/\.(TO|V|NE|CN|UN|U)$/i, "");
      if (NOT_TICKERS.has(clean)) continue;
      const row = byTicker.get(clean) || byTicker.get(t);
      if (row) return { ticker: row.shortTicker.toUpperCase(), name: row.name, known: true };
    }
    const low = " " + line.toLowerCase().replace(/[^a-z0-9&.\- ]/g, " ").replace(/\s+/g, " ") + " ";
    for (const { key, row } of byName) {
      if (low.includes(" " + key + " ")) return { ticker: row.shortTicker.toUpperCase(), name: row.name, known: true };
    }
    // A line that is only a ticker-like word (Wealthsimple shows the symbol on its own line).
    const solo =
      line.trim().match(/^([A-Z]{2,5}(?:\.[A-Z]{1,2})?)$/) ||
      line.trim().match(/^([A-Z]{2,5}(?:\.[A-Z]{1,2})?)\s+(?=\$|\d|[A-Z][a-z])/);
    if (solo && !NOT_TICKERS.has(solo[1])) {
      const t = solo[1].replace(/\.(TO|V|NE|CN)$/i, "");
      return { ticker: t, name: `${t} (TSX)`, known: false };
    }
    return null;
  };

  const found = new Map<string, ParsedHolding>();
  const hits: { i: number; h: { ticker: string; name: string; known: boolean } }[] = [];
  lines.forEach((line, i) => {
    const h = detect(line);
    if (h) hits.push({ i, h });
  });
  hits.forEach(({ i, h }, n) => {
    const end = Math.min(lines.length, n + 1 < hits.length ? hits[n + 1].i : i + 4, i + 4);
    let amount: number | null = null;
    let shares: number | null = null;
    for (let j = i; j < end; j++) {
      const line = j === i ? lines[j].replace(h.ticker, " ") : lines[j];
      if (amount === null) amount = findMoney(line);
      if (shares === null) shares = findShares(line);
    }
    const prev = found.get(h.ticker);
    if (!prev || (prev.amount === null && amount !== null)) {
      found.set(h.ticker, { ticker: h.ticker, name: h.name, amount, shares, known: h.known });
    }
  });
  return [...found.values()];
}
