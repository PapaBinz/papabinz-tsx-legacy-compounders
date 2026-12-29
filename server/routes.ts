import frBaseDict from "../client/src/i18n/fr.json";
import fs from "fs";
import os from "os";
import path from "path";
import { sanitizeWording } from "@shared/wording";
import type { Express } from "express";
import type { Server } from "node:http";
import { z } from "zod";
import {
  storage,
  recordVisitorHit,
  removeVisitorRecord,
  getVisitorStats,
  getHouseholdBlob,
  putHouseholdBlob,
  deleteHouseholdBlob,
} from "./storage";
import { insertSavedPlanSchema } from "@shared/schema";
import {
  getUniverseData,
  getStockDetail,
  runHistoricalBacktest,
  getCanadianEtfsData,
  getTsxIndexOverview,
  getUsIndexOverview,
  searchAllCanadianStocks,
  getCanadianLiveQuote,
  getAnyLiveQuote,
  getAllListingsForTicker,
  getPortfolioPriceHistory,
} from "./financeService";

const backtestRequestSchema = z.object({
  allocations: z
    .array(
      z.object({
        symbol: z.string().min(1),
        weight: z.number().min(0).max(100),
      })
    )
    .min(1),
  monthlyContribution: z.number().min(0).max(100000),
  startingAmount: z.number().min(0).max(10000000),
  includeEstimatedDividends: z.boolean().default(true),
});

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Anonymous real-time active visitor presence separated into Owner Live vs Guest (45s TTL)
  const activeOwnerSessions = new Map<string, number>();
  const activeGuestSessions = new Map<string, number>();
  const PRESENCE_TTL_MS = 45_000;

  const prunePresence = () => {
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    activeOwnerSessions.forEach((ts, id) => {
      if (ts < cutoff) activeOwnerSessions.delete(id);
    });
    activeGuestSessions.forEach((ts, id) => {
      if (ts < cutoff) activeGuestSessions.delete(id);
    });
  };

  app.post("/api/presence/heartbeat", (req, res) => {
    const rawId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
    const sessionId = rawId.slice(0, 64);
    const rawVisitorId = typeof req.body?.visitorId === "string" ? req.body.visitorId.trim() : "";
    const visitorId = rawVisitorId.slice(0, 64);
    const isOwner = req.body?.isOwner === true;

    let stats;
    if (isOwner) {
      if (sessionId) {
        activeGuestSessions.delete(sessionId);
        activeOwnerSessions.set(sessionId, Date.now());
      }
      stats = visitorId ? removeVisitorRecord(visitorId) : getVisitorStats();
    } else {
      if (sessionId) {
        activeOwnerSessions.delete(sessionId);
        activeGuestSessions.set(sessionId, Date.now());
      }
      stats = visitorId ? recordVisitorHit(visitorId) : getVisitorStats();
    }
    prunePresence();
    res.json({
      ownerLive: activeOwnerSessions.size,
      guestLive: activeGuestSessions.size,
      activeUsers: activeGuestSessions.size,
      ...stats,
      updatedAt: new Date().toISOString(),
    });
  });

  app.post("/api/presence/exclude-self", (req, res) => {
    const rawId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
    const rawVisitorId = typeof req.body?.visitorId === "string" ? req.body.visitorId.trim() : "";
    if (rawId) {
      const sid = rawId.slice(0, 64);
      activeGuestSessions.delete(sid);
      activeOwnerSessions.set(sid, Date.now());
    }
    const stats = rawVisitorId ? removeVisitorRecord(rawVisitorId) : getVisitorStats();
    prunePresence();
    res.json({
      ownerLive: activeOwnerSessions.size,
      guestLive: activeGuestSessions.size,
      activeUsers: activeGuestSessions.size,
      ...stats,
      updatedAt: new Date().toISOString(),
    });
  });

  app.post("/api/presence/leave", (req, res) => {
    const rawId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
    if (rawId) {
      const sid = rawId.slice(0, 64);
      activeOwnerSessions.delete(sid);
      activeGuestSessions.delete(sid);
    }
    prunePresence();
    res.json({
      ownerLive: activeOwnerSessions.size,
      guestLive: activeGuestSessions.size,
      activeUsers: activeGuestSessions.size,
    });
  });

  app.get("/api/presence", (_req, res) => {
    prunePresence();
    const stats = getVisitorStats();
    res.json({
      ownerLive: activeOwnerSessions.size,
      guestLive: activeGuestSessions.size,
      activeUsers: activeGuestSessions.size,
      ...stats,
      updatedAt: new Date().toISOString(),
    });
  });

  // Live TSX 50-year legacy dividend-growth universe
  app.get("/api/universe", async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === "1";
      const data = await getUniverseData(forceRefresh);
      res.json(data);
    } catch (err: any) {
      console.error("Error fetching /api/universe:", err);
      res.status(500).json({
        message: "Failed to fetch live TSX market data",
        detail: err?.message || String(err),
      });
    }
  });

  // Live S&P/TSX Composite Index (^TSX) quote + daily chart series
  // One-time encrypted device transfer (server only ever sees ciphertext; the key stays in the user's code)
  const transferStore = new Map<string, { blob: string; expiresAt: number; tries: number }>();
  const TRANSFER_TTL_MS = 15 * 60 * 1000;
  const cleanTransfers = () => {
    const now = Date.now();
    transferStore.forEach((v, k) => {
      if (v.expiresAt < now) transferStore.delete(k);
    });
  };
  const ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  app.post("/api/transfer", (req, res) => {
    cleanTransfers();
    const blob = typeof req.body?.blob === "string" ? req.body.blob : "";
    if (!blob || blob.length > 60000 || !/^[A-Za-z0-9_\-.]+$/.test(blob)) {
      return res.status(400).json({ message: "Invalid transfer" });
    }
    if (transferStore.size > 2000) return res.status(429).json({ message: "Too many transfers, try again later" });
    let id = "";
    do {
      id = Array.from({ length: 4 }, () => ID_ALPHABET[Math.floor(Math.random() * ID_ALPHABET.length)]).join("");
    } while (transferStore.has(id));
    transferStore.set(id, { blob, expiresAt: Date.now() + TRANSFER_TTL_MS, tries: 0 });
    res.json({ id, expiresInMinutes: 15 });
  });
  app.get("/api/transfer/:id", (req, res) => {
    cleanTransfers();
    const id = String(req.params.id || "").toUpperCase();
    const item = transferStore.get(id);
    if (!item) return res.status(404).json({ message: "Code not found or expired" });
    item.tries += 1;
    if (item.tries > 5) {
      transferStore.delete(id);
      return res.status(404).json({ message: "Code not found or expired" });
    }
    res.json({ blob: item.blob });
  });
  app.delete("/api/transfer/:id", (req, res) => {
    transferStore.delete(String(req.params.id || "").toUpperCase());
    res.json({ ok: true });
  });

  // Household sync between two phones. The server stores only ciphertext under a hashed room id.
  const syncHits = new Map<string, { n: number; t: number }>();
  const syncLimited = (ip: string) => {
    const now = Date.now();
    const h = syncHits.get(ip);
    if (!h || now - h.t > 60_000) {
      syncHits.set(ip, { n: 1, t: now });
      return false;
    }
    h.n += 1;
    return h.n > 120;
  };
  const validRoom = (r: string) => /^[a-f0-9]{40}$/.test(r);
  app.get("/api/household/:room", (req, res) => {
    if (syncLimited(String(req.ip))) return res.status(429).json({ message: "Too many requests" });
    const room = String(req.params.room || "");
    if (!validRoom(room)) return res.status(400).json({ message: "Invalid household" });
    res.setHeader("Cache-Control", "no-store");
    const row = getHouseholdBlob(room);
    if (!row) return res.status(404).json({ message: "Not found" });
    res.json(row);
  });
  app.put("/api/household/:room", (req, res) => {
    if (syncLimited(String(req.ip))) return res.status(429).json({ message: "Too many requests" });
    const room = String(req.params.room || "");
    const blob = typeof req.body?.blob === "string" ? req.body.blob : "";
    const baseVersion = Number(req.body?.baseVersion ?? 0);
    if (!validRoom(room) || !blob || blob.length > 400000 || !/^[A-Za-z0-9_\-.]+$/.test(blob) || !Number.isInteger(baseVersion) || baseVersion < 0) {
      return res.status(400).json({ message: "Invalid household data" });
    }
    const r = putHouseholdBlob(room, blob, baseVersion);
    if (!r.ok) return res.status(409).json(r.current);
    res.json({ version: r.version });
  });
  app.delete("/api/household/:room", (req, res) => {
    const room = String(req.params.room || "");
    if (validRoom(room)) deleteHouseholdBlob(room);
    res.json({ ok: true });
  });

  // Live NYSE Composite (^NYA) and NASDAQ Composite (^IXIC)
  app.get("/api/us-index/:which", async (req, res) => {
    try {
      const data = await getUsIndexOverview(String(req.params.which || ""));
      if (!data) return res.status(404).json({ message: "Unknown index" });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to fetch US index", detail: err?.message || String(err) });
    }
  });

  app.get("/api/tsx-index", async (_req, res) => {
    try {
      const data = await getTsxIndexOverview();
      res.json(data);
    } catch (err: any) {
      console.error("Error fetching /api/tsx-index:", err);
      res.status(500).json({
        message: "Failed to fetch live S&P/TSX Composite Index data",
        detail: err?.message || String(err),
      });
    }
  });

  // Search ALL Canadian-listed stocks & ETFs (TSX, TSXV, NEO, CSE - old or recent)
  app.get("/api/canadian-search", async (req, res) => {
    try {
      const q = String(req.query.q ?? "").trim();
      if (!q) {
        return res.json({ query: "", results: [] });
      }
      const results = await searchAllCanadianStocks(q);
      res.json({ query: q, results });
    } catch (err: any) {
      console.error("Error fetching /api/canadian-search:", err);
      res.status(500).json({
        message: "Failed to search Canadian stocks",
        detail: err?.message || String(err),
      });
    }
  });

  // Real historical yearly price change (no dividends) for any TSX stock or ETF, from Yahoo monthly closes.
  const histCache = new Map<string, { at: number; data: any }>();
  // Long-run total return (dividends reinvested, USD) of a US parent stock, for the US Legends CDR panel.
  const usLegendCache = new Map<string, { at: number; data: any }>();
  app.get("/api/us-legend-history/:symbol", async (req, res) => {
    try {
      const sym = decodeURIComponent(req.params.symbol || "").trim().toUpperCase().replace(/\./g, "-");
      if (!/^[A-Z\-]{1,8}$/.test(sym)) return res.status(400).json({ message: "Bad symbol" });
      const hit = usLegendCache.get(sym);
      if (hit && Date.now() - hit.at < 12 * 3600_000) return res.json(hit.data);
      const resp = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=max&interval=1mo`,
        { headers: { "User-Agent": "Mozilla/5.0" } }
      ).catch(() => null);
      if (!resp || !resp.ok) return res.status(404).json({ message: "No history" });
      const j: any = await resp.json().catch(() => null);
      const r = j?.chart?.result?.[0];
      const ts: number[] = r?.timestamp ?? [];
      const adj: (number | null)[] = r?.indicators?.adjclose?.[0]?.adjclose ?? [];
      const pts = ts
        .map((t, i) => ({ t: t * 1000, a: adj[i] }))
        .filter((x) => typeof x.a === "number" && (x.a as number) > 0) as { t: number; a: number }[];
      if (pts.length < 12) return res.status(404).json({ message: "Not enough history" });
      const last = pts[pts.length - 1];
      const YEAR = 365.25 * 86400_000;
      const cagrSince = (years: number) => {
        const target = last.t - years * YEAR;
        if (pts[0].t > target + 0.25 * YEAR) return null; // not enough history
        let p = pts[0];
        for (const x of pts) { if (x.t <= target) p = x; else break; }
        const yrs = (last.t - p.t) / YEAR;
        return yrs > 0 ? (Math.pow(last.a / p.a, 1 / yrs) - 1) * 100 : null;
      };
      const fullYears = (last.t - pts[0].t) / YEAR;
      const data = {
        symbol: sym,
        firstYear: new Date(pts[0].t).getUTCFullYear(),
        years: Number(fullYears.toFixed(1)),
        totalCagrFull: fullYears > 0 ? (Math.pow(last.a / pts[0].a, 1 / fullYears) - 1) * 100 : null,
        totalCagr30: cagrSince(30),
        totalCagr20: cagrSince(20),
        totalCagr10: cagrSince(10),
        asOf: new Date(last.t).toISOString().slice(0, 10),
      };
      usLegendCache.set(sym, { at: Date.now(), data });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ message: "Failed", detail: err?.message || String(err) });
    }
  });

  // Market Pulse: Canadian fear index (VIXC), CAD/USD and the Canada 10-year bond yield. Free sources, short cache.
  let pulseCache: { at: number; data: any } | null = null;
  let bondCache: { at: number; data: any } | null = null;
  // World indices for the scrolling ticker tape (Yahoo chart meta, 60 s cache)
  const WORLD_INDICES: Array<{ sym: string; name: string; region: string; dec?: number }> = [
    { sym: "^GSPTSE", name: "S&P/TSX", region: "CA" },
    { sym: "^DJI", name: "DOW JONES", region: "US" },
    { sym: "^GSPC", name: "S&P 500", region: "US" },
    { sym: "^IXIC", name: "NASDAQ", region: "US" },
    { sym: "BTC-CAD", name: "BITCOIN", region: "CAD", dec: 0 },
    { sym: "^RUT", name: "RUSSELL 2000", region: "US" },
    { sym: "^FCHI", name: "CAC 40", region: "FR" },
    { sym: "^GDAXI", name: "DAX", region: "DE" },
    { sym: "^FTSE", name: "FTSE 100", region: "UK" },
    { sym: "^STOXX50E", name: "EURO STOXX 50", region: "EU" },
    { sym: "^N225", name: "NIKKEI 225", region: "JP" },
    { sym: "^HSI", name: "HANG SENG", region: "HK" },
    { sym: "GC=F", name: "GOLD", region: "USD" },
    { sym: "CL=F", name: "WTI OIL", region: "USD" },
    { sym: "CADUSD=X", name: "CAD/USD", region: "FX", dec: 4 },
  ];
  let worldCache: { at: number; data: any } | null = null;
  // Intraday / history chart for the 4 market cards (TSX, S&P 500, Nasdaq, Bitcoin) and their detail window.
  const CHART_SYMS: Record<string, { yahoo: string; name: string; crypto?: boolean }> = {
    tsx: { yahoo: "^GSPTSE", name: "S&P/TSX Composite" },
    sp500: { yahoo: "^GSPC", name: "S&P 500" },
    nasdaq: { yahoo: "^IXIC", name: "NASDAQ Composite" },
    btc: { yahoo: "BTC-CAD", name: "Bitcoin (CAD)", crypto: true },
  };
  const CHART_RANGES: Record<string, { range: string; interval: string }> = {
    "1d": { range: "1d", interval: "5m" },
    "5d": { range: "5d", interval: "15m" },
    "1mo": { range: "1mo", interval: "60m" },
    "6mo": { range: "6mo", interval: "1d" },
    "1y": { range: "1y", interval: "1d" },
    "5y": { range: "5y", interval: "1wk" },
  };
  const chartCache = new Map<string, { at: number; data: any }>();
  app.get("/api/index-chart/:which", async (req, res) => {
    try {
      const cfg = CHART_SYMS[String(req.params.which || "").toLowerCase()];
      const rk = String(req.query.range || "1d").toLowerCase();
      const rg = CHART_RANGES[rk];
      if (!cfg || !rg) return res.status(400).json({ message: "Unknown chart" });
      const key = `${cfg.yahoo}|${rk}`;
      const hit = chartCache.get(key);
      const ttl = rk === "1d" ? 30_000 : rk === "5d" ? 120_000 : 15 * 60_000;
      if (hit && Date.now() - hit.at < ttl) return res.json(hit.data);
      // Crypto trades 24/7: "1 day" = the last 24 hours
      const fetchRange = cfg.crypto && rk === "1d" ? "2d" : rg.range;
      const r = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cfg.yahoo)}?range=${fetchRange}&interval=${rg.interval}`,
        { headers: { "User-Agent": "Mozilla/5.0" } }
      );
      const j: any = await r.json();
      const result = j?.chart?.result?.[0];
      const m = result?.meta;
      if (!m) return res.status(502).json({ message: "No data" });
      const ts: number[] = result.timestamp ?? [];
      const q = result.indicators?.quote?.[0] ?? {};
      let points = ts
        .map((t, i) => ({ t: t * 1000, o: q.open?.[i], h: q.high?.[i], l: q.low?.[i], c: q.close?.[i] }))
        .filter((p) => typeof p.c === "number" && Number.isFinite(p.c))
        .map((p) => ({
          t: p.t,
          c: p.c as number,
          o: typeof p.o === "number" ? p.o : (p.c as number),
          h: typeof p.h === "number" ? p.h : (p.c as number),
          l: typeof p.l === "number" ? p.l : (p.c as number),
        }));
      if (cfg.crypto && rk === "1d") {
        const since = Date.now() - 24 * 3600_000;
        points = points.filter((p) => p.t >= since);
      }
      const price = typeof m.regularMarketPrice === "number" ? m.regularMarketPrice : points[points.length - 1]?.c ?? null;
      let prevClose: number | null = null;
      if (rk === "1d") {
        if (cfg.crypto && typeof m.regularMarketChangePercent === "number" && price) prevClose = price / (1 + m.regularMarketChangePercent / 100);
        else prevClose = typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : typeof m.previousClose === "number" ? m.previousClose : null;
      } else {
        prevClose = points[0]?.c ?? null; // start of the period
      }
      const data = {
        which: req.params.which,
        name: cfg.name,
        range: rk,
        currency: m.currency || (cfg.crypto ? "CAD" : "USD"),
        price,
        base: prevClose,
        change: price !== null && prevClose ? price - prevClose : null,
        changePct: price !== null && prevClose ? ((price - prevClose) / prevClose) * 100 : null,
        dayHigh: typeof m.regularMarketDayHigh === "number" ? m.regularMarketDayHigh : null,
        dayLow: typeof m.regularMarketDayLow === "number" ? m.regularMarketDayLow : null,
        time: typeof m.regularMarketTime === "number" ? m.regularMarketTime * 1000 : null,
        crypto: !!cfg.crypto,
        points,
      };
      if (points.length) chartCache.set(key, { at: Date.now(), data });
      res.json(data);
    } catch (err) {
      console.error("Error fetching /api/index-chart:", err);
      res.status(500).json({ message: "Chart failed" });
    }
  });

  // Crypto quote (Bitcoin thermometer + crypto search). Prices in CAD with USD alongside; 24 h change.
  const CRYPTO_NAMES: Record<string, string> = {
    BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", XRP: "XRP", ADA: "Cardano", DOGE: "Dogecoin", LTC: "Litecoin",
    USDT: "Tether", USDC: "USD Coin", BNB: "BNB", DOT: "Polkadot", AVAX: "Avalanche", LINK: "Chainlink",
    SHIB: "Shiba Inu", TRX: "TRON", XLM: "Stellar", BCH: "Bitcoin Cash", MATIC: "Polygon", ATOM: "Cosmos", HBAR: "Hedera",
  };
  const cryptoCache = new Map<string, { at: number; data: any }>();
  app.get("/api/crypto-quote/:symbol", async (req, res) => {
    try {
      const sym = String(req.params.symbol || "").trim().toUpperCase().replace(/-(USD|CAD)$/, "");
      if (!/^[A-Z0-9]{2,10}$/.test(sym)) return res.status(400).json({ message: "Bad symbol" });
      const hit = cryptoCache.get(sym);
      if (hit && Date.now() - hit.at < 60_000) return res.json(hit.data);
      const get = async (pair: string) => {
        const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${pair}?range=1d&interval=15m`, {
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        return (await r.json())?.chart?.result?.[0]?.meta ?? null;
      };
      const [cad, usd] = await Promise.all([get(`${sym}-CAD`).catch(() => null), get(`${sym}-USD`).catch(() => null)]);
      const m: any = cad?.regularMarketPrice ? cad : usd;
      if (!m || typeof m.regularMarketPrice !== "number") return res.status(404).json({ message: "Crypto not found" });
      const price = m.regularMarketPrice;
      const prev = typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : null;
      const pct =
        typeof m.regularMarketChangePercent === "number" ? m.regularMarketChangePercent : prev ? ((price - prev) / prev) * 100 : null;
      const data = {
        symbol: sym,
        name: CRYPTO_NAMES[sym] ?? String(m.shortName || sym).replace(/\s+(CAD|USD)$/, ""),
        currency: m === cad ? "CAD" : "USD",
        price,
        priceUsd: typeof usd?.regularMarketPrice === "number" ? usd.regularMarketPrice : null,
        changesPercentage: pct,
        change: pct !== null ? price - price / (1 + pct / 100) : null,
        yearHigh: typeof m.fiftyTwoWeekHigh === "number" ? m.fiftyTwoWeekHigh : null,
        yearLow: typeof m.fiftyTwoWeekLow === "number" ? m.fiftyTwoWeekLow : null,
        time: typeof m.regularMarketTime === "number" ? m.regularMarketTime * 1000 : null,
      };
      cryptoCache.set(sym, { at: Date.now(), data });
      res.json(data);
    } catch (err) {
      console.error("Error fetching /api/crypto-quote:", err);
      res.status(500).json({ message: "Crypto quote failed" });
    }
  });

  // Dividend frequency + last distribution from the last ~13 months of payments (Yahoo chart events)
  const divInfoCache = new Map<string, { at: number; data: any }>();
  app.get("/api/dividend-info/:symbol", async (req, res) => {
    try {
      let sym = String(req.params.symbol || "").trim().toUpperCase().replace(/^(TSX|TSXV|CVE):/, "");
      if (!/^[A-Z0-9.\-]{1,12}$/.test(sym)) return res.status(400).json({ message: "Bad symbol" });
      if (!/\.[A-Z]{1,3}$/.test(sym)) sym = `${sym}.TO`;
      sym = sym.replace(/\.US$/, "");
      const hit = divInfoCache.get(sym);
      if (hit && Date.now() - hit.at < 6 * 3600_000) return res.json(hit.data);
      const r = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=13mo&interval=1d&events=div`,
        { headers: { "User-Agent": "Mozilla/5.0" } }
      );
      const j: any = await r.json();
      const ev = j?.chart?.result?.[0]?.events?.dividends ?? {};
      const list = Object.values(ev as Record<string, any>)
        .filter((v: any) => typeof v?.amount === "number" && typeof v?.date === "number")
        .sort((a: any, b: any) => a.date - b.date) as { amount: number; date: number }[];
      const since = Date.now() / 1000 - 365 * 86400 - 10 * 86400;
      const n = list.filter((v) => v.date >= since).length;
      const frequency = n === 0 ? null : n >= 40 ? "weekly" : n >= 10 ? "monthly" : n >= 3 ? "quarterly" : n === 2 ? "semiannual" : "annual";
      const last = list[list.length - 1];
      const data = {
        symbol: sym,
        frequency,
        paymentsPerYear: frequency === "weekly" ? 52 : frequency === "monthly" ? 12 : frequency === "quarterly" ? 4 : frequency === "semiannual" ? 2 : frequency === "annual" ? 1 : 0,
        lastAmount: last ? last.amount : null,
        lastExDate: last ? new Date(last.date * 1000).toISOString().slice(0, 10) : null,
      };
      divInfoCache.set(sym, { at: Date.now(), data });
      res.json(data);
    } catch (err) {
      console.error("Error fetching /api/dividend-info:", err);
      res.status(500).json({ frequency: null });
    }
  });

  app.get("/api/world-indices", async (_req, res) => {
    try {
      if (worldCache && Date.now() - worldCache.at < 60_000) return res.json(worldCache.data);
      const rows = await Promise.all(
        WORLD_INDICES.map(async (ix) => {
          try {
            const r = await fetch(
              `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ix.sym)}?range=1d&interval=15m`,
              { headers: { "User-Agent": "Mozilla/5.0" } }
            );
            const m: any = (await r.json())?.chart?.result?.[0]?.meta;
            const price = typeof m?.regularMarketPrice === "number" ? m.regularMarketPrice : null;
            const prev = typeof m?.previousClose === "number" ? m.previousClose : typeof m?.chartPreviousClose === "number" ? m.chartPreviousClose : null;
            if (price === null) return null;
            return {
              symbol: ix.sym,
              name: ix.name,
              region: ix.region,
              decimals: ix.dec ?? 2,
              price,
              // Crypto trades 24/7: use the 24 h change (same as the Bitcoin thermometer)
              ...(ix.sym.endsWith("-CAD") && typeof m?.regularMarketChangePercent === "number"
                ? {
                    change: price - price / (1 + m.regularMarketChangePercent / 100),
                    changePct: m.regularMarketChangePercent,
                  }
                : { change: prev ? price - prev : null, changePct: prev ? ((price - prev) / prev) * 100 : null }),
              time: typeof m?.regularMarketTime === "number" ? m.regularMarketTime * 1000 : null,
            };
          } catch {
            return null;
          }
        })
      );
      const data = { updatedAt: Date.now(), items: rows.filter(Boolean) };
      if (data.items.length) worldCache = { at: Date.now(), data };
      res.json(data);
    } catch (err) {
      console.error("Error fetching /api/world-indices:", err);
      res.status(500).json({ items: [] });
    }
  });

  app.get("/api/market-pulse", async (_req, res) => {
    try {
      if (pulseCache && Date.now() - pulseCache.at < 60_000) return res.json(pulseCache.data);
      const UA = { "User-Agent": "Mozilla/5.0" };
      const num = (v: any) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(Number(v)) ? Number(v) : null);

      const vixcP = (async () => {
        try {
          const r = await fetch(
            "https://globeandmail.pl.barchart.com/module/dataTable.json?symbols=VIXC.TO&fields=symbol,lastPrice,previousPrice,percentChange,tradeTime",
            { headers: UA }
          );
          const j: any = await r.json();
          const raw = j?.data?.[0]?.raw ?? {};
          const last = num(raw.lastPrice);
          const prev = num(raw.previousPrice);
          const value = last && last > 0 ? last : prev;
          if (!value) throw new Error("no vixc");
          const changePct = last && last > 0 && prev ? ((last - prev) / prev) * 100 : null;
          return { value, changePct, live: !!(last && last > 0), label: "VIXC", source: "S&P/TSX 60 VIX" };
        } catch {
          // Fallback: US VIX from Yahoo
          try {
            const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/%5EVIX?range=1d&interval=5m", { headers: UA });
            const m: any = (await r.json())?.chart?.result?.[0]?.meta;
            const value = num(m?.regularMarketPrice);
            const prev = num(m?.chartPreviousClose);
            if (!value) return null;
            return { value, changePct: prev ? ((value - prev) / prev) * 100 : null, live: true, label: "VIX (US)", source: "CBOE VIX" };
          } catch {
            return null;
          }
        }
      })();

      const fxP = (async () => {
        try {
          const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/CADUSD=X?range=1d&interval=5m", { headers: UA });
          const m: any = (await r.json())?.chart?.result?.[0]?.meta;
          const value = num(m?.regularMarketPrice);
          const prev = num(m?.chartPreviousClose);
          if (!value) return null;
          return { cadusd: value, usdcad: 1 / value, changePct: prev ? ((value - prev) / prev) * 100 : null };
        } catch {
          return null;
        }
      })();

      const bondP = (async () => {
        if (bondCache && Date.now() - bondCache.at < 3 * 3600_000) return bondCache.data;
        try {
          const r = await fetch("https://www.bankofcanada.ca/valet/observations/BD.CDN.10YR.DQ.YLD/json?recent=2", { headers: UA });
          const obs: any[] = (await r.json())?.observations ?? [];
          const vals = obs
            .map((o) => ({ d: o.d as string, v: num(o?.["BD.CDN.10YR.DQ.YLD"]?.v) }))
            .filter((o) => o.v !== null)
            .sort((a, b) => a.d.localeCompare(b.d));
          if (!vals.length) return null;
          const last = vals[vals.length - 1];
          const prev = vals.length > 1 ? vals[vals.length - 2] : null;
          const data = { yield: last.v, change: prev ? (last.v as number) - (prev.v as number) : null, date: last.d };
          bondCache = { at: Date.now(), data };
          return data;
        } catch {
          return null;
        }
      })();

      const [vixc, fx, bond10y] = await Promise.all([vixcP, fxP, bondP]);
      const data = { vixc, fx, bond10y, fetchedAt: new Date().toISOString() };
      pulseCache = { at: Date.now(), data };
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ message: "Failed", detail: err?.message || String(err) });
    }
  });

  app.get("/api/price-history-stats/:symbol", async (req, res) => {
    try {
      const raw = decodeURIComponent(req.params.symbol || "").trim().toUpperCase();
      if (!raw || !/^[A-Z0-9.\-]{1,15}$/.test(raw)) return res.status(400).json({ message: "Bad symbol" });
      const hit = histCache.get(raw);
      if (hit && Date.now() - hit.at < 6 * 3600_000) return res.json(hit.data);
      const base = raw.replace(/\.(TO|V|NE|CN)$/, "").replace(/\./g, "-");
      const tries = /\.(TO|V|NE|CN)$/.test(raw) ? [raw] : [`${base}.TO`, `${base}.V`, `${base}.NE`];
      let r: any = null;
      let used = "";
      for (const y of tries) {
        const resp = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?range=max&interval=1mo`,
          { headers: { "User-Agent": "Mozilla/5.0" } }
        ).catch(() => null);
        if (!resp || !resp.ok) continue;
        const j: any = await resp.json().catch(() => null);
        const rr = j?.chart?.result?.[0];
        if (rr?.timestamp?.length > 2) { r = rr; used = y; break; }
      }
      if (!r) return res.status(404).json({ message: "No price history found" });
      const ts: number[] = r.timestamp;
      const close: (number | null)[] = r.indicators?.quote?.[0]?.close ?? [];
      const adj: (number | null)[] = r.indicators?.adjclose?.[0]?.adjclose ?? [];
      const pts = ts
        .map((t, i) => ({ d: new Date(t * 1000), c: close[i], a: adj[i] ?? null }))
        .filter((x) => typeof x.c === "number" && (x.c as number) > 0) as { d: Date; c: number; a: number | null }[];
      if (pts.length < 3) return res.status(404).json({ message: "Not enough history" });
      const first = pts[0], last = pts[pts.length - 1];
      const years = (last.d.getTime() - first.d.getTime()) / (365.25 * 86400_000);
      const priceCagr = years > 0 ? (Math.pow(last.c / first.c, 1 / years) - 1) * 100 : 0;
      const totalCagr =
        years > 0 && first.a && last.a ? (Math.pow(last.a / first.a, 1 / years) - 1) * 100 : null;
      // calendar-year price changes (full years only)
      const yearEnd = new Map<number, number>();
      for (const x of pts) yearEnd.set(x.d.getUTCFullYear(), x.c);
      const yrs = [...yearEnd.keys()].sort();
      const nowY = new Date().getUTCFullYear();
      const yearly: { year: number; pct: number }[] = [];
      for (let i = 1; i < yrs.length; i++) {
        if (yrs[i] !== yrs[i - 1] + 1 || yrs[i] >= nowY) continue;
        yearly.push({ year: yrs[i], pct: (yearEnd.get(yrs[i])! / yearEnd.get(yrs[i - 1])! - 1) * 100 });
      }
      const downs = yearly.filter((y) => y.pct < 0);
      const round = (v: number | null) => (v == null || !Number.isFinite(v) ? null : Number(v.toFixed(2)));
      const data = {
        symbol: used,
        firstDate: first.d.toISOString().slice(0, 10),
        lastDate: last.d.toISOString().slice(0, 10),
        years: round(years),
        priceCagr: round(priceCagr), // + = price grew, - = price fell, per year
        yearlyPriceLoss: round(-priceCagr), // + = average yearly price loss
        totalReturnCagr: round(totalCagr),
        fullYears: yearly.length,
        downYears: downs.length,
        avgLossInDownYears: downs.length ? round(downs.reduce((a, b) => a + b.pct, 0) / downs.length) : 0,
        worstYear: yearly.length ? yearly.reduce((a, b) => (b.pct < a.pct ? b : a)) : null,
      };
      histCache.set(raw, { at: Date.now(), data });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ message: "History lookup failed", detail: err?.message || String(err) });
    }
  });

  // Live TMX Money quote for ANY Canadian ticker
  app.get("/api/canadian-quote/:symbol", async (req, res) => {
    try {
      const sym = decodeURIComponent(req.params.symbol || "").trim();
      const quote = await getAnyLiveQuote(sym);
      if (!quote) {
        return res.status(404).json({ message: "Quote not found on supported exchanges" });
      }
      res.json(quote);
    } catch (err: any) {
      console.error("Error fetching /api/canadian-quote:", err);
      res.status(500).json({
        message: "Failed to fetch live Canadian quote",
        detail: err?.message || String(err),
      });
    }
  });

  // USD to CAD rate, used only to convert US holdings from a Wealthsimple holdings report.
  let fxCache: { at: number; rate: number } | null = null;
  app.get("/api/fx/usdcad", async (_req, res) => {
    try {
      if (fxCache && Date.now() - fxCache.at < 30 * 60_000) return res.json({ rate: fxCache.rate });
      const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/CAD=X?range=1d&interval=1d", {
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      const j: any = await r.json();
      const rate = Number(j?.chart?.result?.[0]?.meta?.regularMarketPrice);
      if (!isFinite(rate) || rate < 0.8 || rate > 2) throw new Error("bad rate");
      fxCache = { at: Date.now(), rate };
      res.json({ rate });
    } catch {
      res.status(502).json({ message: "Rate unavailable" });
    }
  });

  // Monthly distribution history (ex-dates and amounts) for one fund, from Yahoo dividend events.
  const distCache = new Map<string, { at: number; data: any }>();
  app.get("/api/distribution-history/:symbol", async (req, res) => {
    try {
      const raw = String(req.params.symbol || "").toUpperCase().replace(/[^A-Z0-9.\-]/g, "").slice(0, 15);
      if (!raw) return res.status(400).json({ message: "Missing symbol" });
      const ysym = /\.[A-Z]{1,2}$/.test(raw) ? raw : `${raw}.TO`;
      const hit = distCache.get(ysym);
      if (hit && Date.now() - hit.at < 30 * 60_000) return res.json(hit.data);
      const r = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ysym)}?range=2y&interval=1d&events=div`,
        { headers: { "User-Agent": "Mozilla/5.0" } }
      );
      const j: any = r.ok ? await r.json() : null;
      const ev = j?.chart?.result?.[0]?.events?.dividends ?? {};
      const history = Object.values(ev)
        .map((d: any) => ({
          exDate: new Date(Number(d.date) * 1000).toLocaleDateString("en-CA", { timeZone: "America/Toronto" }),
          amount: Math.round(Number(d.amount) * 10000) / 10000,
        }))
        .filter((d) => d.amount > 0)
        .sort((a, b) => a.exDate.localeCompare(b.exDate));
      const data = { symbol: raw, history, fetchedAt: new Date().toISOString() };
      distCache.set(ysym, { at: Date.now(), data });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ message: "Failed to fetch distribution history", detail: err?.message || String(err) });
    }
  });

  // Public price history for the Personal Portfolio. Takes ticker symbols only (no amounts):
  // the visitor's browser does all the math with their private dollar amounts.
  app.post("/api/portfolio-prices", async (req, res) => {
    try {
      const symbols = Array.isArray(req.body?.symbols) ? req.body.symbols : [];
      res.json(await getPortfolioPriceHistory(symbols, req.body?.quotesOnly === true));
    } catch (err: any) {
      console.error("Error fetching /api/portfolio-prices:", err);
      res.status(500).json({ message: "Failed to fetch portfolio prices", detail: err?.message || String(err) });
    }
  });

  // Oldest, lowest-MER, and highest-yielding 100% Canadian equity ETFs
  app.get("/api/canadian-etfs", async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === "1";
      const data = await getCanadianEtfsData(forceRefresh);
      res.json(data);
    } catch (err: any) {
      console.error("Error fetching /api/canadian-etfs:", err);
      res.status(500).json({
        message: "Failed to fetch Canadian ETF data",
        detail: err?.message || String(err),
      });
    }
  });

  // Single stock deep-dive (20Y monthly prices + 5Y annual financials)
  app.get("/api/stocks/:symbol", async (req, res) => {
    try {
      const detail = await getStockDetail(req.params.symbol);
      if (!detail) {
        return res.status(404).json({ message: "Stock not found in TSX Legacy Universe" });
      }
      res.json(detail);
    } catch (err: any) {
      console.error("Error fetching /api/stocks/:symbol:", err);
      res.status(500).json({
        message: "Failed to fetch stock details",
        detail: err?.message || String(err),
      });
    }
  });

  // 20-year historical monthly DCA backtest vs XIU.TO
  app.post("/api/backtest", async (req, res) => {
    try {
      const parsed = backtestRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid backtest parameters",
          errors: parsed.error.flatten(),
        });
      }
      const result = await runHistoricalBacktest(parsed.data);
      res.json(result);
    } catch (err: any) {
      console.error("Error running /api/backtest:", err);
      res.status(500).json({
        message: "Failed to run 20-year historical backtest",
        detail: err?.message || String(err),
      });
    }
  });

  // Saved portfolio plans (SQLite)
  app.get("/api/plans", async (_req, res) => {
    try {
      const plans = await storage.getSavedPlans();
      res.json(plans);
    } catch (err: any) {
      console.error("Error fetching /api/plans:", err);
      res.status(500).json({ message: "Failed to load saved plans" });
    }
  });

  app.post("/api/plans", async (req, res) => {
    try {
      const parsed = insertSavedPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: "Invalid plan payload",
          errors: parsed.error.flatten(),
        });
      }
      const created = await storage.createSavedPlan(parsed.data);
      res.status(201).json(created);
    } catch (err: any) {
      console.error("Error creating /api/plans:", err);
      res.status(500).json({ message: "Failed to save plan" });
    }
  });

  app.delete("/api/plans/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "Invalid plan ID" });
      }
      const deleted = await storage.deleteSavedPlan(id);
      if (!deleted) {
        return res.status(404).json({ message: "Plan not found" });
      }
      res.json({ deleted: true });
    } catch (err: any) {
      console.error("Error deleting /api/plans/:id:", err);
      res.status(500).json({ message: "Failed to delete plan" });
    }
  });

  // ---------- French mode: English -> Quebec French translation (Groq, cached) ----------
  const FR_GLOSSARY = [
    "Translate English user-interface text of a Canadian investing app into natural, professional Quebec French (fr-CA).",
    "Rules:",
    "- Keep placeholders like {0} {1} exactly as they are, in a sensible position.",
    "- Keep tickers (e.g. HHIC, ENB, TSX:PG, XIU), numbers, symbols, URLs and the brand name PapaBinZ unchanged.",
    "- Keep company, fund and index names unchanged (e.g. Johnson & Johnson, Royal Bank of Canada, S&P/TSX Composite, NASDAQ Composite).",
    "- Glossary: TFSA=CELI, RRSP=REER, FHSA=CELIAPP, RRIF=FERR, RESP=REEE, ETF=FNB, ETFs=FNB, MER=RFG, dividend=dividende, yield=rendement, dividend yield=rendement du dividende, payout ratio=ratio de distribution, Basket=Panier, Watchlist=Liste de surveillance, stock=action, stocks=actions, share/shares=action(s), market cap=capitalisation boursière, ex-dividend date=date ex-dividende, covered call=options d'achat couvertes, return of capital=remboursement de capital, compounding=intérêts composés, backtest=test historique, Strong Value=Valeur forte, Fair Value=Juste valeur, Hold / Watch=Conserver / Surveiller, Very Weak=Très faible, Weak=Faible, Neutral=Neutre, Strong=Fort, Very Strong=Très fort, Quote of the Day=Citation du jour, Close (button)=Fermer.",
    "- Keep the same capitalization style (ALL CAPS stays ALL CAPS, Title Case may become normal French sentence case).",
    "- Keep it short; UI labels must stay about the same length. Never add explanations.",
    "- Never write the words Warren, Buffett or Strong Buy (or Achat fort).",
    'Return JSON only: {"t": ["translation 1", "translation 2", ...]} with exactly one translation per input, same order.',
  ].join("\n");
  const frCache = new Map<string, string>(Object.entries(frBaseDict as Record<string, string>));
  const frCacheFile = path.join(os.tmpdir(), "papabinz-fr-cache.json");
  try {
    const saved = JSON.parse(fs.readFileSync(frCacheFile, "utf-8"));
    for (const [k, v] of Object.entries(saved)) if (typeof v === "string") frCache.set(k, v);
  } catch { /* first run */ }
  let frSaveTimer: NodeJS.Timeout | null = null;
  const saveFrCache = () => {
    if (frSaveTimer) return;
    frSaveTimer = setTimeout(() => {
      frSaveTimer = null;
      try { fs.writeFileSync(frCacheFile, JSON.stringify(Object.fromEntries(frCache))); } catch { /* ignore */ }
    }, 3000);
  };
  const frInflight = new Map<string, Promise<void>>();

  async function groqTranslateBatch(texts: string[]): Promise<string[] | null> {
    const base = process.env.CUSTOM_CRED_API_GROQ_COM_URL?.trim();
    const key = process.env.CUSTOM_CRED_API_GROQ_COM_PROXY_AUTH_KEY?.trim();
    if (!base || !key) return null;
    const endpoint = `${base.replace(/\/$/, "")}/openai/v1/chat/completions`;
    for (const model of ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"]) {
      try {
        const payload: Record<string, any> = {
          model,
          temperature: 0,
          max_tokens: 4000,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: FR_GLOSSARY },
            { role: "user", content: JSON.stringify({ texts }) },
          ],
        };
        if (model.startsWith("openai/")) payload.reasoning_effort = "low";
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": key },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(45000),
        });
        if (!r.ok) { console.warn(`[translate] ${model} HTTP ${r.status}`); continue; }
        const j: any = await r.json();
        const out = JSON.parse(j?.choices?.[0]?.message?.content || "{}")?.t;
        if (Array.isArray(out) && out.length === texts.length) return out.map((x: any) => String(x ?? ""));
        console.warn(`[translate] ${model} returned ${Array.isArray(out) ? out.length : "no"} items for ${texts.length}`);
      } catch (e: any) {
        console.warn(`[translate] ${model} failed:`, e?.message || e);
      }
    }
    return null;
  }

  const frRate = new Map<string, { at: number; n: number }>();
  app.post("/api/translate", async (req, res) => {
    try {
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?").split(",")[0].trim();
      const r0 = frRate.get(ip);
      const nowMs = Date.now();
      if (!r0 || nowMs - r0.at > 60_000) frRate.set(ip, { at: nowMs, n: 1 });
      else if (++r0.n > 40) return res.status(429).json({ ok: false, message: "Too many requests" });
      const raw: unknown[] = Array.isArray(req.body?.texts) ? req.body.texts : [];
      const texts = Array.from(
        new Set(raw.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter((t) => t.length > 1 && t.length <= 400))
      ).slice(0, 60);
      const result: Record<string, string> = {};
      const missing: string[] = [];
      for (const t of texts) {
        const hit = frCache.get(t);
        if (hit !== undefined) result[t] = hit;
        else missing.push(t);
      }
      for (let i = 0; i < missing.length; i += 30) {
        const batch = missing.slice(i, i + 30).filter((t) => !frInflight.has(t));
        if (!batch.length) continue;
        const job = (async () => {
          const out = await groqTranslateBatch(batch);
          if (out) {
            batch.forEach((t, k) => {
              const fr = sanitizeWording(out[k].trim());
              if (fr) frCache.set(t, fr);
            });
            saveFrCache();
          }
        })();
        batch.forEach((t) => frInflight.set(t, job));
        await job;
        batch.forEach((t) => frInflight.delete(t));
      }
      // Wait for other requests already translating the same text
      await Promise.all(missing.map((t) => frInflight.get(t)).filter(Boolean));
      for (const t of missing) {
        const hit = frCache.get(t);
        if (hit !== undefined) result[t] = hit;
      }
      res.json({ ok: true, t: result });
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || String(err) });
    }
  });

  // Full dictionary snapshot (used once to bake the French dictionary into the app)
  app.get("/api/translate/dump", (_req, res) => {
    res.json(Object.fromEntries(frCache));
  });

  // PapaBinZ AI Helper endpoint powered by Groq (with live TSX market context)

  /* ---------------- World news tape (headlines only, no links) ---------------- */
  const NEWS_FEEDS: Record<"en" | "fr", { url: string; tag: string; take: number }[]> = {
    en: [
      { url: "https://www.cbc.ca/webfeed/rss/rss-business", tag: "MARKETS", take: 9 },
      { url: "https://www.cbc.ca/webfeed/rss/rss-world", tag: "WORLD", take: 6 },
      { url: "https://www.cbc.ca/webfeed/rss/rss-topstories", tag: "CANADA", take: 4 },
    ],
    fr: [
      { url: "https://ici.radio-canada.ca/rss/5717", tag: "ÉCONOMIE", take: 9 },
      { url: "https://ici.radio-canada.ca/rss/96", tag: "MONDE", take: 6 },
      { url: "https://ici.radio-canada.ca/rss/4159", tag: "CANADA", take: 4 },
    ],
  };
  const NEWS_BLOCK = /\b(porn|nude|nudes|sexual|rape|pornograph|agression sexuelle|nudit)/i;
  const newsCache: Record<string, { at: number; items: any[] }> = {};
  const decodeXml = (v: string) =>
    v
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  app.get("/api/news", async (req, res) => {
    const lang: "en" | "fr" = req.query.lang === "fr" ? "fr" : "en";
    const hit = newsCache[lang];
    if (hit && Date.now() - hit.at < 15 * 60_000) return res.json({ lang, items: hit.items, cached: true });
    const outlet = lang === "fr" ? "Radio-Canada" : "CBC News";
    const results = await Promise.all(
      NEWS_FEEDS[lang].map(async (f) => {
        try {
          const r = await fetch(f.url, { headers: { "User-Agent": "Mozilla/5.0 PapaBinZ" }, signal: AbortSignal.timeout(8000) });
          if (!r.ok) return [];
          const xml = await r.text();
          const items = xml.split(/<item[\s>]/).slice(1);
          const out: any[] = [];
          for (const it of items) {
            const title = decodeXml((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "");
            if (!title || NEWS_BLOCK.test(title)) continue;
            const desc = decodeXml((it.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || "").slice(0, 400);
            const pd = (it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
            const t = pd ? Date.parse(pd.trim()) : NaN;
            out.push({ title, summary: desc, tag: f.tag, source: outlet, time: Number.isFinite(t) ? new Date(t).toISOString() : null });
            if (out.length >= f.take) break;
          }
          return out;
        } catch {
          return [];
        }
      }),
    );
    const seen = new Set<string>();
    const items = results
      .flat()
      .filter((x) => (seen.has(x.title) ? false : (seen.add(x.title), true)))
      .sort((a, b) => (b.time || "").localeCompare(a.time || ""))
      .slice(0, 18);
    if (items.length) newsCache[lang] = { at: Date.now(), items };
    else if (hit) return res.json({ lang, items: hit.items, cached: true });
    res.json({ lang, items });
  });

  app.post("/api/ai-chat", async (req, res) => {
    const question =
      typeof req.body?.question === "string" ? req.body.question.trim().slice(0, 1500) : "";
    if (!question) {
      return res.status(400).json({ ok: false, message: "Question is required" });
    }

    const groqBaseUrl = process.env.CUSTOM_CRED_API_GROQ_COM_URL?.trim();
    const groqProxyKey = process.env.CUSTOM_CRED_API_GROQ_COM_PROXY_AUTH_KEY?.trim();

    if (!groqBaseUrl || !groqProxyKey) {
      return res.json({ ok: false, fallback: true, reason: "ai_provider_not_configured" });
    }

    try {
      // Pull the EXACT same cached data feeds the app displays (same functions as /api/universe, /api/etfs, /api/tsx-index)
      const [tsxIdx, universe, etfData, nyseIdx, nasdaqIdx] = await Promise.all([
        getTsxIndexOverview().catch(() => null),
        getUniverseData().catch(() => null),
        getCanadianEtfsData().catch(() => null),
        getUsIndexOverview("nyse").catch(() => null),
        getUsIndexOverview("nasdaq").catch(() => null),
      ]);

      // Same rounding as the app UI (Intl.NumberFormat), so numbers match to the cent
      const nf2 = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
      const f2 = (n: number | null | undefined) =>
        typeof n === "number" && Number.isFinite(n) ? nf2.format(n) : "N/A";
      const sgn = (n: number | null | undefined) =>
        typeof n === "number" && Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${nf2.format(n)}` : "N/A";
      // Mirrors client formatDeclaredDividend() (keeps 3 decimals like $0.625)
      const fd = (n: number | null | undefined) => {
        if (typeof n !== "number" || !Number.isFinite(n)) return "N/A";
        const r2 = Number(n.toFixed(2));
        return `$${Math.abs(n - r2) > 0.0005 ? n.toFixed(3) : n.toFixed(2)}`;
      };
      // Mirrors client formatCAD() exactly
      const fp = (n: number | null | undefined) =>
        typeof n === "number" && Number.isFinite(n)
          ? new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n)
          : "N/A";

      const contextLines: string[] = [
        `Data snapshot time (UTC): ${universe?.fetchedAt ?? new Date().toISOString()}`,
      ];

      if (tsxIdx && typeof tsxIdx.price === "number") {
        contextLines.push(
          `S&P/TSX Composite Index: ${f2(tsxIdx.price)} | Change: ${sgn(tsxIdx.change)} pts (${sgn(tsxIdx.changesPercentage)}%) | Day Range: ${f2(tsxIdx.dayLow)} - ${f2(tsxIdx.dayHigh)} | 52W Range: ${f2(tsxIdx.yearLow)} - ${f2(tsxIdx.yearHigh)}`
        );
      }

      for (const idx of [nyseIdx, nasdaqIdx]) {
        if (idx && typeof idx.price === "number") {
          contextLines.push(
            `${idx.name} (${idx.symbol}, points, USD market): ${f2(idx.price)} | Change: ${sgn(idx.change)} pts (${sgn(idx.changesPercentage)}%) | Day Range: ${f2(idx.dayLow)} - ${f2(idx.dayHigh)} | 52W Range: ${f2(idx.yearLow)} - ${f2(idx.yearHigh)}`
          );
        }
      }

      const knownTickers = new Set<string>();

      if (universe && Array.isArray(universe.stocks) && universe.stocks.length > 0) {
        const withMove = universe.stocks.filter(
          (s) => typeof s.changesPercentage === "number" && typeof s.price === "number"
        );
        const upCount = withMove.filter((s) => (s.changesPercentage ?? 0) > 0.005).length;
        const downCount = withMove.filter((s) => (s.changesPercentage ?? 0) < -0.005).length;
        const byMove = [...withMove].sort(
          (a, b) => (b.changesPercentage ?? 0) - (a.changesPercentage ?? 0)
        );
        contextLines.push(
          `Tracked TSX Dividend Leaders Breadth: ${upCount} Up, ${downCount} Down, ${withMove.length - upCount - downCount} Flat (of ${withMove.length}).`
        );
        contextLines.push(
          `Top Gainers Today: ${byMove.slice(0, 4).map((s) => `${s.shortTicker} ${sgn(s.changesPercentage)}%`).join(", ")}`
        );
        contextLines.push(
          `Biggest Pullbacks Today: ${byMove.slice(-4).reverse().map((s) => `${s.shortTicker} ${sgn(s.changesPercentage)}%`).join(", ")}`
        );

        contextLines.push("");
        contextLines.push(
          "APP STOCK TABLE (Ticker | Name | Price CAD | Change $ | Change % | Div Yield % | Est Annual Div/Share | Latest Declared Div | Ex-Div Date | Pay Date | 52W Low-High | P/E | Payout % | 20Y Price CAGR % | 5Y Div Growth % | PapaBinZ Score/100 | Verdict):"
        );
        const ranked = [...universe.stocks].sort(
          (a, b) => (b.buffettScore ?? 0) - (a.buffettScore ?? 0)
        );
        for (const s of ranked) {
          knownTickers.add(s.shortTicker.toUpperCase());
          contextLines.push(
            [
              s.shortTicker,
              s.name,
              `${fp(s.price)}`,
              sgn(s.change),
              `${sgn(s.changesPercentage)}%`,
              `${f2(s.dividendYieldTTM)}%`,
              `${fp(s.estAnnualDividend)}`,
              s.declaredDividendAmount != null
                ? `${fd(s.declaredDividendAmount)} ${s.declaredDividendCurrency ?? ""}`.trim()
                : "N/A",
              s.exDividendDate ?? "N/A",
              s.dividendPayDate ?? "N/A",
              `${fp(s.yearLow)}-${fp(s.yearHigh)}`,
              f2(s.pe),
              `${f2(s.payoutRatio)}%`,
              `${f2(s.priceCagr20Y)}%`,
              `${f2(s.dpsCagr5Y)}%`,
              typeof s.buffettScore === "number" ? s.buffettScore.toFixed(0) : "N/A",
              s.buffettVerdict,
            ].join(" | ")
          );
        }
      }

      if (etfData && Array.isArray(etfData.etfs) && etfData.etfs.length > 0) {
        contextLines.push("");
        contextLines.push(
          "APP CANADIAN ETF TABLE (Ticker | Name | Provider | Price CAD | Change % | Yield % | MER % | Distribution | 52W Low-High | 1Y Return % | 5Y Return % | Latest Distribution | Ex-Date):"
        );
        for (const e of etfData.etfs) {
          knownTickers.add(e.shortTicker.toUpperCase());
          contextLines.push(
            [
              e.shortTicker,
              e.name,
              e.provider,
              `${fp(e.price)}`,
              `${sgn(e.changesPercentage)}%`,
              `${f2(e.effectiveYieldPct)}%`,
              `${f2(e.merPct)}%`,
              e.distributionFrequency ?? "N/A",
              `${fp(e.yearLow)}-${fp(e.yearHigh)}`,
              `${f2(e.return1Y)}%`,
              `${f2(e.return5Y)}%`,
              e.latestDistributionAmount != null ? `$${e.latestDistributionAmount.toFixed(3)}` : "N/A",
              e.latestExDate ?? "N/A",
            ].join(" | ")
          );
        }
      }

      // Any other ticker mentioned (TSX, TSXV, NYSE, NASDAQ, EPA, LSE): fetch the same live quote the app's ticker search uses
      const STOP = new Set(["I", "A", "AI", "TSX", "TSXV", "NYSE", "NASDAQ", "EPA", "LSE", "LON", "ETF", "ETFS", "TFSA", "RRSP", "FHSA", "RRIF", "CELI", "REER", "USA", "US", "UK", "EU", "CAD", "USD", "EUR", "GBP", "ROC", "NAV", "MER", "PE", "EPS", "VS", "OK", "THE", "AND", "OR", "IS", "IT", "MY", "ME", "DE", "LA", "LE", "LES", "ET", "UN", "DU", "EST", "QUI", "QUE", "CE", "SP", "S&P", "CEO", "GDP", "PIB", "BMO", "CIBC", "WHAT", "HOW", "PRICE"]);
      const mentioned: string[] = [];
      const addSym = (x: string) => { if (!mentioned.includes(x)) mentioned.push(x); };
      // Prefixed forms: NASDAQ:AAPL, EPA:MC, LSE:VOD ...
      for (const m of question.matchAll(/\b(NASDAQ|NYSE|NYSEARCA|AMEX|EPA|EURONEXT|LSE|LON|TSX|TSXV|CVE)\s*:\s*([A-Za-z0-9]{1,6}(?:[.\-][A-Za-z]{1,2})?)\b/gi)) {
        addSym(`${m[1].toUpperCase()}:${m[2].toUpperCase()}`);
      }
      const stripped = question.replace(/\b(NASDAQ|NYSE|NYSEARCA|AMEX|EPA|EURONEXT|LSE|LON|TSX|TSXV|CVE)\s*:\s*[A-Za-z0-9.\-]+/gi, " ");
      const rawWords: string[] =
        stripped.match(/\b[A-Za-z0-9]{1,6}(?:[.\-][A-Za-z]{1,2})?(?:\.(?:TO|V|US|PA|L))?\b/g) ?? [];
      const LOWER_STOP = /^(price|prix|stock|stocks|quote|share|shares|today|now|what|is|the|of|for|and|a|an|how|much|cost|yield|dividend|div|news|info|tell|me|about|vs|buy|sell|hold|le|la|les|de|du|des|cours|action|actions|aujourd|hui|combien|quel|quelle|est|of|on|in|at|to|my|please|svp|give|show|compare|vs)$/i;
      const shortQuestion = question.trim().split(/\s+/).length <= 4;
      for (const w of rawWords) {
        if (shortQuestion && w !== w.toUpperCase() && LOWER_STOP.test(w)) continue;
        if (/[0-9]/.test(w) && !/\.(PA|L)$/i.test(w)) continue;
        const suffixed = /\.(TO|V|US|PA|L)$/i.test(w);
        // Short questions like "aapl" or "price ko": accept lowercase tickers too
        if (!(w === w.toUpperCase() || suffixed || shortQuestion)) continue;
        const up = w.toUpperCase();
        const base = up.replace(/\.TO$/, "");
        if (STOP.has(base)) continue;
        if (knownTickers.has(base)) continue;
        addSym(base);
      }
      // Company names (e.g. "Apple", "LVMH", "Vodafone"): resolve with the same global search the app uses
      if (mentioned.length < 2) {
        const nameWords = (stripped.match(shortQuestion ? /\b[A-Za-z][a-zA-Z&]{3,}\b/g : /\b[A-Z][a-zA-Z&]{3,}\b/g) ?? []).filter(
          (w: string) => !LOWER_STOP.test(w)
        ).filter(
          (w: string) => !STOP.has(w.toUpperCase()) && !/^(What|When|Where|Which|Should|Could|Would|Price|Stock|Share|Shares|Dividend|Yield|Today|Tell|Give|Compare|Please|Hello|Show|About|With|Does|Will|Buy|Sell|Hold)$/i.test(w)
        );
        for (const w of nameWords.slice(0, 2)) {
          try {
            const hits = await searchAllCanadianStocks(w);
            const top = hits[0];
            if (top && !knownTickers.has(top.symbol.toUpperCase().replace(/\.TO$/, ""))) addSym(top.symbol);
          } catch { /* ignore */ }
        }
      }
      const targets = mentioned.slice(0, 5);
      if (targets.length > 0) {
        const extraGroups = await Promise.all(targets.map((t) => getAllListingsForTicker(t).catch((): Awaited<ReturnType<typeof getAllListingsForTicker>> => [])));
        // If a bare ticker only matched a Canadian CDR (or nothing), also look up the main home listing by name (e.g. LVMH -> MC.PA)
        await Promise.all(
          targets.map(async (t, i) => {
            const g = extraGroups[i];
            const onlyCdr = g.length === 0 || g.every((q) => /CDR/i.test(q.exchange ?? "") || /\bCDR\b/i.test(q.name));
            if (!onlyCdr || t.includes(":") || /\.(US|PA|L|V)$/i.test(t)) return;
            try {
              const hits = await searchAllCanadianStocks(t);
              const home = hits.find((h) => /\.(US|PA|L)$/i.test(h.symbol));
              if (home) {
                const q = await getAnyLiveQuote(home.symbol);
                if (q) g.unshift(q);
              }
            } catch { /* ignore */ }
          })
        );
        const seenSym = new Set<string>();
        const extra = extraGroups.flat().filter((q) => {
          const k = `${q.symbol}|${q.exchange}`;
          if (seenSym.has(k)) return false;
          seenSym.add(k);
          return true;
        });
        const money = (v: number | null | undefined, cur: string) => {
          if (typeof v !== "number" || !Number.isFinite(v)) return "N/A";
          if (cur === "CAD") return fp(v);
          const dec = Math.abs(v) < 10 ? 4 : 2;
          return `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: dec }).format(v)} ${cur}`;
        };
        const extraLines = extra
          .filter((q) => typeof q.price === "number")
          .map((q) => {
            const cur = q.currency || "CAD";
            return `${q.symbol} | ${q.name} | ${q.exchange ?? "TSX"} | ${cur} | ${money(q.price, cur)} | ${sgn(q.change)} | ${sgn(q.changesPercentage)}% | Yield ${f2(q.dividendYield)}% | Last Div ${q.dividendAmount !== null && q.dividendAmount !== undefined ? money(q.dividendAmount, cur) : "N/A"} | Ex-Div ${q.exDividendDate ?? "N/A"} | 52W ${money(q.yearLow, cur)}-${money(q.yearHigh, cur)} | P/E ${f2(q.peRatio)}`;
          });
        if (extraLines.length > 0) {
          contextLines.push("");
          contextLines.push("EXTRA LIVE QUOTES, ALL EXCHANGES (Ticker | Name | Exchange | Currency | Price | Change | Change % | Yield | Last Div | Ex-Div | 52W | P/E):");
          contextLines.push(...extraLines);
          contextLines.push("When a ticker appears on several exchanges above (e.g. TSX and NYSE), mention both listings with their own currency.");
        }
      }

      const portfolioContext =
        typeof req.body?.portfolioContext === "string"
          ? req.body.portfolioContext.trim().slice(0, 1200)
          : "";
      if (portfolioContext) {
        contextLines.push(`Visitor's Private Browser Portfolio Snapshot:\n${portfolioContext}`);
      }

      const systemPrompt = [
        "You are PapaBinZ AI, a friendly, sharp Canadian investing and general-knowledge assistant built into the PapaBinZ TSX Legacy Compounders app (similar to Beevis on Blossom).",
        "Rules:",
        "- Reply in the same language the user writes in (English or French).",
        "- Answer directly, clearly, and concisely using short paragraphs or bullet points.",
        "- PRICE ACCURACY (critical): Every stock price, ETF price, index level, change, yield, dividend amount, date, and score you mention MUST be copied exactly from the LIVE APP DATA below, with the same decimals. These are the exact numbers shown in the PapaBinZ app.",
        "- Never use prices or figures from your own memory or training data. Never estimate, round differently, or invent a number.",
        "- If a ticker or figure is not in the LIVE APP DATA, say clearly that the live number is not available in the app right now instead of guessing.",
        "- When you quote a price, mention it is the live app price as of the data snapshot time.",
        "- Supported exchanges: TSX, TSXV, NYSE, NASDAQ, Euronext Paris (EPA) and London (LSE). Always state the exchange and the currency (CAD, USD, EUR or GBP) of every price. Never call a USD, EUR or GBP price CAD, and never convert currencies unless asked.",
        "- Never use the words 'Warren Buffett', 'Buffett', or 'Strong Buy' (use 'PapaBinZ', 'Quality & Value', or 'Strong Value' instead).",
        "- Include a brief reminder when giving investment context that this is for informational purposes only and not personal financial advice.",
        "",
        "LIVE APP DATA (exact numbers displayed in the PapaBinZ app):",
        ...contextLines,
      ].join("\n");

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const historyMessages = rawHistory
        .slice(-6)
        .filter(
          (m: any) =>
            m &&
            (m.role === "user" || m.role === "assistant") &&
            typeof m.text === "string" &&
            m.text.trim().length > 0
        )
        .map((m: any) => ({
          role: m.role as "user" | "assistant",
          content: m.text.trim().slice(0, 1200),
        }));

      const messages = [
        { role: "system", content: systemPrompt },
        ...historyMessages,
        { role: "user", content: question },
      ];

      const modelsToTry = [
        { id: "openai/gpt-oss-120b", isReasoning: true },
        { id: "openai/gpt-oss-20b", isReasoning: true },
        { id: "llama-3.3-70b-versatile", isReasoning: false },
      ];

      const endpoint = `${groqBaseUrl.replace(/\/$/, "")}/openai/v1/chat/completions`;
      let answer = "";
      let usedModel = "";

      for (const m of modelsToTry) {
        try {
          const payload: Record<string, any> = {
            model: m.id,
            messages,
            max_tokens: m.isReasoning ? 1200 : 700,
            temperature: 0.1,
          };
          if (m.isReasoning) {
            payload.reasoning_effort = "low";
          }

          const resp = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": groqProxyKey,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(25000),
          });

          if (!resp.ok) {
            console.warn(`[ai-chat] Groq model ${m.id} returned HTTP ${resp.status}`);
            continue;
          }

          const data: any = await resp.json();
          const content = data?.choices?.[0]?.message?.content;
          if (typeof content === "string" && content.trim().length > 0) {
            answer = content.trim();
            usedModel = m.id;
            break;
          }
        } catch (modelErr: any) {
          console.warn(`[ai-chat] Groq model ${m.id} failed:`, modelErr?.message || modelErr);
        }
      }

      if (!answer) {
        return res.json({ ok: false, fallback: true, reason: "groq_unavailable" });
      }

      return res.json({ ok: true, answer: sanitizeWording(answer), model: usedModel });
    } catch (err: any) {
      console.error("Error in /api/ai-chat:", err);
      return res.json({ ok: false, fallback: true, reason: "internal_error" });
    }
  });

  return httpServer;
}
