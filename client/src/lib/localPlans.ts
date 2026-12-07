import type { SavedPlan } from "@shared/schema";

const STORAGE_KEY = "papabinz_private_saved_plans_v1";
export const PLANS_UPDATED_EVENT = "papabinz-private-plans-updated";

export function getLocalPlans(): SavedPlan[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedPlan[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalPlan(
  input: Omit<SavedPlan, "id" | "createdAt">
): SavedPlan {
  const existing = getLocalPlans();
  const nextId =
    existing.length > 0
      ? Math.max(...existing.map((p) => Number(p.id) || 0)) + 1
      : 1;
  const created: SavedPlan = {
    ...input,
    id: nextId,
    createdAt: new Date().toISOString(),
  };
  const updated = [created, ...existing];
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  window.dispatchEvent(new Event(PLANS_UPDATED_EVENT));
  return created;
}

export function deleteLocalPlan(id: number): boolean {
  const existing = getLocalPlans();
  const filtered = existing.filter((p) => p.id !== id);
  if (filtered.length === existing.length) return false;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
  window.dispatchEvent(new Event(PLANS_UPDATED_EVENT));
  return true;
}
