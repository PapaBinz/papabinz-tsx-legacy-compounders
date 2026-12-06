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
`);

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
