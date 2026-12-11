import { savedPlans } from "@shared/schema";
import type { SavedPlan, InsertSavedPlan } from "@shared/schema";
import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { eq, desc } from "drizzle-orm";

const sqlite = new Database("data.db");
sqlite.pragma("journal_mode = WAL");

sqlite.exec(`
  CREATE TABLE IF NOT EXISTS saved_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tickers_json TEXT NOT NULL,
    monthly_contribution REAL NOT NULL DEFAULT 1000,
    starting_amount REAL NOT NULL DEFAULT 10000,
    horizon_years INTEGER NOT NULL DEFAULT 20,
    drip_enabled INTEGER NOT NULL DEFAULT 1,
    account_type TEXT NOT NULL DEFAULT 'TFSA',
    scenario TEXT NOT NULL DEFAULT 'BASE',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS visitor_log (
    visitor_id TEXT PRIMARY KEY,
    first_seen_date TEXT NOT NULL,
    last_seen_date TEXT NOT NULL,
    visit_count INTEGER NOT NULL DEFAULT 1
  );
`);

export interface VisitorStats {
  uniqueVisitors: number;
  totalVisits: number;
  visitsToday: number;
}

function getTorontoDateStr(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function recordVisitorHit(visitorId: string): VisitorStats {
  const cleanId = visitorId.trim().slice(0, 64);
  const today = getTorontoDateStr();
  if (cleanId) {
    const existing = sqlite
      .prepare("SELECT visitor_id, last_seen_date, visit_count FROM visitor_log WHERE visitor_id = ?")
      .get(cleanId) as { visitor_id: string; last_seen_date: string; visit_count: number } | undefined;

    if (!existing) {
      sqlite
        .prepare(
          "INSERT INTO visitor_log (visitor_id, first_seen_date, last_seen_date, visit_count) VALUES (?, ?, ?, 1)"
        )
        .run(cleanId, today, today);
    } else if (existing.last_seen_date !== today) {
      sqlite
        .prepare(
          "UPDATE visitor_log SET last_seen_date = ?, visit_count = visit_count + 1 WHERE visitor_id = ?"
        )
        .run(today, cleanId);
    }
  }
  return getVisitorStats();
}

export function removeVisitorRecord(visitorId: string): VisitorStats {
  const cleanId = visitorId.trim().slice(0, 64);
  if (cleanId) {
    sqlite.prepare("DELETE FROM visitor_log WHERE visitor_id = ?").run(cleanId);
  }
  return getVisitorStats();
}

export function getVisitorStats(): VisitorStats {
  const today = getTorontoDateStr();
  const totals = sqlite
    .prepare(
      "SELECT COUNT(*) AS uniqueVisitors, COALESCE(SUM(visit_count), 0) AS totalVisits FROM visitor_log"
    )
    .get() as { uniqueVisitors: number; totalVisits: number };
  const todayRow = sqlite
    .prepare("SELECT COUNT(*) AS visitsToday FROM visitor_log WHERE last_seen_date = ?")
    .get(today) as { visitsToday: number };
  return {
    uniqueVisitors: Number(totals?.uniqueVisitors ?? 0),
    totalVisits: Number(totals?.totalVisits ?? 0),
    visitsToday: Number(todayRow?.visitsToday ?? 0),
  };
}

export const db = drizzle(sqlite);

export interface IStorage {
  getSavedPlans(): Promise<SavedPlan[]>;
  getSavedPlan(id: number): Promise<SavedPlan | undefined>;
  createSavedPlan(plan: InsertSavedPlan): Promise<SavedPlan>;
  deleteSavedPlan(id: number): Promise<boolean>;
}

export class DatabaseStorage implements IStorage {
  async getSavedPlans(): Promise<SavedPlan[]> {
    return db
      .select()
      .from(savedPlans)
      .orderBy(desc(savedPlans.id))
      .all();
  }

  async getSavedPlan(id: number): Promise<SavedPlan | undefined> {
    return db
      .select()
      .from(savedPlans)
      .where(eq(savedPlans.id, id))
      .get();
  }

  async createSavedPlan(plan: InsertSavedPlan): Promise<SavedPlan> {
    const createdAt = new Date().toISOString();
    return db
      .insert(savedPlans)
      .values({ ...plan, createdAt })
      .returning()
      .get();
  }

  async deleteSavedPlan(id: number): Promise<boolean> {
    const res = db
      .delete(savedPlans)
      .where(eq(savedPlans.id, id))
      .run();
    return res.changes > 0;
  }
}

export const storage = new DatabaseStorage();

// ===== Household sync: stores ONLY encrypted blobs. The key never leaves the users' phones. =====
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS household_sync (
    room_id TEXT PRIMARY KEY,
    blob TEXT NOT NULL,
    version INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

export function getHouseholdBlob(roomId: string): { blob: string; version: number; updatedAt: string } | null {
  const row = sqlite
    .prepare("SELECT blob, version, updated_at AS updatedAt FROM household_sync WHERE room_id = ?")
    .get(roomId) as { blob: string; version: number; updatedAt: string } | undefined;
  return row ?? null;
}

/** Saves only if baseVersion matches the stored version (0 = new). Returns the new version or the conflict row. */
export function putHouseholdBlob(
  roomId: string,
  blob: string,
  baseVersion: number,
): { ok: true; version: number } | { ok: false; current: { blob: string; version: number; updatedAt: string } } {
  const tx = sqlite.transaction(() => {
    const cur = getHouseholdBlob(roomId);
    const curVersion = cur?.version ?? 0;
    if (cur && curVersion !== baseVersion) return { ok: false as const, current: cur };
    const version = curVersion + 1;
    sqlite
      .prepare(
        "INSERT INTO household_sync (room_id, blob, version, updated_at) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT(room_id) DO UPDATE SET blob = excluded.blob, version = excluded.version, updated_at = excluded.updated_at",
      )
      .run(roomId, blob, version, new Date().toISOString());
    return { ok: true as const, version };
  });
  return tx();
}

export function deleteHouseholdBlob(roomId: string): void {
  sqlite.prepare("DELETE FROM household_sync WHERE room_id = ?").run(roomId);
}
