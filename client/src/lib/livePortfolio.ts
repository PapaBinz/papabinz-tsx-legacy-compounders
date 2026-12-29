/**
 * Holdings with a share count follow the market: value = shares x live price.
 * Prices are public data requested by ticker symbol only. Shares and amounts never leave the device
 * (except inside the encrypted copy when Sync 2 Phones is on).
 */
import { API_BASE } from "@/lib/queryClient";

const PORTFOLIO_KEY = "papabinz_personal_portfolio_v1";
const PRICE_KEY = "papabinz_live_prices_v1"; // this device only, not synced
export const LIVE_PRICES_EVENT = "papabinz-live-prices";

export interface ShareHolding {
  symbol: string;
  status: "owned" | "future";
  amountCad: number;
  shares?: number | null;
  /** CAD price per share when the share count was saved. Guards against a wrong listing or a split. */
  sharePriceRef?: number | null;
}

type PriceMap = Record<string, { p: number; at: number }>;

let prices: PriceMap | null = null;
export function getLivePrices(): PriceMap {
  if (!prices) {
    prices = {};
    try {
      const raw = JSON.parse(localStorage.getItem(PRICE_KEY) || "{}");
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        for (const [k, v] of Object.entries(raw as PriceMap)) {
          if (v && Number(v.p) > 0) prices[k] = { p: Number(v.p), at: Number(v.at) || 0 };
        }
      }
    } catch { /* start empty */ }
  }
  return prices;
}

/** Remember fresh prices and tell every open box when something moved. */
export function rememberPrices(fresh: Record<string, { quote?: { price?: number | null } }>): void {
  const map = { ...getLivePrices() };
  let moved = false;
  for (const [sym, entry] of Object.entries(fresh)) {
    const p = Number(entry?.quote?.price);
    if (!(p > 0)) continue;
    const key = sym.toUpperCase();
    if (map[key]?.p !== p) moved = true;
    map[key] = { p, at: Date.now() };
  }
  prices = map;
  try { localStorage.setItem(PRICE_KEY, JSON.stringify(map)); } catch { /* storage full */ }
  if (moved) window.dispatchEvent(new Event(LIVE_PRICES_EVENT));
}

/**
 * Typed share count. null: cleared. NaN: unreadable, or "1,000", which is a thousand in English and one in French.
 */
export function parseShares(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return Number(t) || null;
  if (/^\d{1,3}(,\d{3})+\.\d+$|^\d{1,3}(,\d{3}){2,}$/.test(t)) return Number(t.replace(/,/g, ""));
  if (/^[1-9]\d{0,2},\d{3}$/.test(t)) return NaN;
  if (/^\d*,\d+$/.test(t)) return Number(t.replace(",", ".")) || null;
  return NaN;
}

/** Only Canadian listings are quoted in CAD. A US price must never be read as Canadian dollars. */
export function isCadListing(symbol: string): boolean {
  return /\.(TO|V|NE|CN)$/i.test(symbol.trim());
}

/** "live": shares x price. "check": the price does not fit the saved shares. "fixed": no share count. */
export type FollowState = "live" | "waiting" | "check" | "fixed";

export function holdingValue(it: ShareHolding, livePrice?: number | null): { state: FollowState; value: number } {
  const saved = Math.max(0, Number(it.amountCad) || 0);
  const shares = Number(it.shares);
  if (it.status !== "owned" || !(shares > 0) || !isCadListing(it.symbol)) return { state: "fixed", value: saved };
  const price = Number(livePrice ?? getLivePrices()[it.symbol.toUpperCase()]?.p);
  if (!(price > 0)) return { state: "waiting", value: saved };
  const ref = Number(it.sharePriceRef);
  if (ref > 0 && (price / ref < 0.55 || price / ref > 1.8)) return { state: "check", value: saved };
  return { state: "live", value: Math.round(shares * price * 100) / 100 };
}

/** Same holding, with amountCad replaced by its current market value when it can be followed. */
export function withLiveValue<T extends ShareHolding>(it: T): T {
  const r = holdingValue(it);
  return r.state === "live" && r.value !== it.amountCad ? { ...it, amountCad: r.value } : it;
}

/** Weekdays 9:30 to 16:25 Toronto time: a little past the close to catch the closing price. */
export function isPriceWindow(d = new Date()): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    if (/^(Sat|Sun)/.test(get("weekday"))) return false;
    const mins = Number(get("hour")) * 60 + Number(get("minute"));
    return mins >= 570 && mins <= 985;
  } catch {
    return false;
  }
}

function followedSymbols(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(PORTFOLIO_KEY) || "[]");
    if (!Array.isArray(list)) return [];
    return Array.from(new Set(
      list
        .filter((it) => it && it.status === "owned" && Number(it.shares) > 0 && typeof it.symbol === "string" && isCadListing(it.symbol))
        .map((it) => it.symbol.trim().toUpperCase() as string),
    ));
  } catch {
    return [];
  }
}

let busy = false;
async function poll(): Promise<void> {
  if (busy || document.visibilityState !== "visible") return;
  const symbols = followedSymbols();
  if (!symbols.length) return;
  busy = true;
  try {
    // The server accepts 40 symbols at a time.
    for (let i = 0; i < symbols.length; i += 40) {
      const res = await fetch(`${API_BASE}/api/portfolio-prices`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbols: symbols.slice(i, i + 40), quotesOnly: true }),
      });
      if (res.ok) rememberPrices((await res.json())?.prices ?? {});
    }
  } catch {
    /* offline: keep the last known prices */
  } finally {
    busy = false;
  }
}

let started = false;
export function startLivePortfolio(): void {
  if (started) return;
  started = true;
  void poll();
  setInterval(() => { if (isPriceWindow()) void poll(); }, 60_000);
  document.addEventListener("visibilitychange", () => void poll());
  window.addEventListener("online", () => void poll());
  // A newly added or synced holding gets its first price right away.
  const onChange = () => {
    const known = getLivePrices();
    if (followedSymbols().some((s) => !known[s])) void poll();
  };
  window.addEventListener("papabinz-personal-portfolio-changed", onChange);
  window.addEventListener("storage", onChange);
}
