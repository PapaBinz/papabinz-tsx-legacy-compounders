import type { Express } from "express";
import type { Server } from "node:http";
import { z } from "zod";
import {
  storage,
  recordVisitorHit,
  removeVisitorRecord,
  getVisitorStats,
} from "./storage";
import { insertSavedPlanSchema } from "@shared/schema";
import {
  getUniverseData,
  getStockDetail,
  runHistoricalBacktest,
  getCanadianEtfsData,
  getTsxIndexOverview,
  searchAllCanadianStocks,
  getCanadianLiveQuote,
  getPersonalPortfolioAnalytics,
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

  // Live TMX Money quote for ANY Canadian ticker
  app.get("/api/canadian-quote/:symbol", async (req, res) => {
    try {
      const sym = decodeURIComponent(req.params.symbol || "").trim();
      const quote = await getCanadianLiveQuote(sym);
      if (!quote) {
        return res.status(404).json({ message: "Canadian quote not found" });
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

  // Live Personal Portfolio analytics: weighted live value, daily gain/loss, breadth, and 5Y/1D history
  app.post("/api/portfolio-analytics", async (req, res) => {
    try {
      const rawHoldings = Array.isArray(req.body?.holdings) ? req.body.holdings : [];
      const data = await getPersonalPortfolioAnalytics(rawHoldings);
      res.json(data);
    } catch (err: any) {
      console.error("Error fetching /api/portfolio-analytics:", err);
      res.status(500).json({
        message: "Failed to compute personal portfolio analytics",
        detail: err?.message || String(err),
      });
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

  return httpServer;
}
