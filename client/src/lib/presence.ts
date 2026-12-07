const SESSION_KEY = "papabinz_presence_tab_id";
const VISITOR_KEY = "papabinz_visitor_anon_id";
const OWNER_KEY = "papabinz_owner_excluded";
export const PRESENCE_EVENT = "papabinz-presence-updated";

export const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

export interface PresenceStats {
  ownerLive: number;
  guestLive: number;
  activeUsers: number;
  uniqueVisitors: number;
  totalVisits: number;
  visitsToday: number;
  updatedAt?: string;
}

export function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const created = `pb_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    window.sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return `pb_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function getOrCreateVisitorId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing) return existing;
    const created = `v_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    window.localStorage.setItem(VISITOR_KEY, created);
    return created;
  } catch {
    return getOrCreateSessionId();
  }
}

export function isOwnerExcluded(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("owner") === "1") {
      window.localStorage.setItem(OWNER_KEY, "1");
      return true;
    }
    if (params.get("owner") === "0") {
      window.localStorage.removeItem(OWNER_KEY);
      return false;
    }
    return window.localStorage.getItem(OWNER_KEY) === "1";
  } catch {
    return false;
  }
}

export function setOwnerExcluded(excluded: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (excluded) {
      window.localStorage.setItem(OWNER_KEY, "1");
    } else {
      window.localStorage.removeItem(OWNER_KEY);
    }
    window.dispatchEvent(new Event(PRESENCE_EVENT));
  } catch {
    // ignore storage errors
  }
}

export async function postHeartbeat(): Promise<PresenceStats | null> {
  try {
    const res = await fetch(`${API_BASE}/api/presence/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: getOrCreateSessionId(),
        visitorId: getOrCreateVisitorId(),
        isOwner: isOwnerExcluded(),
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as PresenceStats;
    return data;
  } catch {
    return null;
  }
}

export async function postExcludeSelf(): Promise<PresenceStats | null> {
  try {
    const res = await fetch(`${API_BASE}/api/presence/exclude-self`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: getOrCreateSessionId(),
        visitorId: getOrCreateVisitorId(),
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as PresenceStats;
  } catch {
    return null;
  }
}
