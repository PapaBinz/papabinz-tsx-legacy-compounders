import { API_BASE } from "@/lib/presence";

// Household sync: keeps the private portfolio identical on two phones.
// Everything is encrypted on the phone with the household code before it leaves.
// The server only stores a scrambled blob under a hashed id; it never sees the code or any amount.

export const SYNC_KEYS = [
  "papabinz_personal_portfolio_v1",
  "papabinz_income_goal_v1",
  "papabinz_private_saved_plans_v1",
  "papabinz_hhic_baseline_v1",
];
const STATE_KEY = "papabinz_household_v1";
export const SYNC_EVENT = "papabinz-household-synced";
export const SYNC_STATUS_EVENT = "papabinz-household-status";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

interface SyncState {
  code: string;
  version: number;
  lastJson: string; // JSON of the data as last agreed with the server
}

export type SyncStatus =
  | { kind: "off" }
  | { kind: "syncing" }
  | { kind: "ok"; at: number }
  | { kind: "offline"; at: number | null }
  | { kind: "error"; message: string };

let status: SyncStatus = { kind: "off" };
let lastOkAt: number | null = null;

function setStatus(s: SyncStatus) {
  status = s;
  if (s.kind === "ok") lastOkAt = s.at;
  window.dispatchEvent(new Event(SYNC_STATUS_EVENT));
}
export function getSyncStatus(): SyncStatus {
  return status;
}

function loadState(): SyncState | null {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s && typeof s.code === "string" ? s : null;
  } catch {
    return null;
  }
}
function saveState(s: SyncState | null) {
  try {
    if (s) localStorage.setItem(STATE_KEY, JSON.stringify(s));
    else localStorage.removeItem(STATE_KEY);
  } catch { /* private mode */ }
}
export function getHouseholdCode(): string | null {
  return loadState()?.code ?? null;
}

// ---------- helpers ----------
function toB64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64Url(s: string): Uint8Array {
  const b = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b + "===".slice((b.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function normalizeCode(raw: string): string | null {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (c.length !== 12) return null;
  for (const ch of c) if (!ALPHABET.includes(ch)) return null;
  return c;
}
export function formatCode(c: string): string {
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`;
}
function newCode(): string {
  const buf = new Uint32Array(12);
  crypto.getRandomValues(buf);
  return Array.from(buf, (v) => ALPHABET[v % ALPHABET.length]).join("");
}

async function roomId(code: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`papabinz-household-room|${code}`));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}
const keyCache = new Map<string, Promise<CryptoKey>>();
function key(code: string): Promise<CryptoKey> {
  let k = keyCache.get(code);
  if (!k) {
    k = (async () => {
      const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
      return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: new TextEncoder().encode("papabinz-household-key-v1"), iterations: 200000, hash: "SHA-256" },
        base,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
    })();
    keyCache.set(code, k);
  }
  return k;
}
async function encrypt(code: string, json: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(code), new TextEncoder().encode(json)));
  return `${toB64Url(iv)}.${toB64Url(enc)}`;
}
async function decrypt(code: string, blob: string): Promise<string> {
  const [ivS, encS] = blob.split(".");
  const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64Url(ivS) }, await key(code), fromB64Url(encS));
  return new TextDecoder().decode(dec);
}

function collectJson(): string {
  const data: Record<string, string> = {};
  for (const k of SYNC_KEYS) {
    try {
      const v = localStorage.getItem(k);
      if (v !== null) data[k] = v;
    } catch { /* ignore */ }
  }
  return JSON.stringify(data);
}
function applyJson(json: string) {
  let obj: Record<string, unknown> = {};
  try {
    obj = JSON.parse(json) || {};
  } catch {
    return;
  }
  for (const k of SYNC_KEYS) {
    const v = obj[k];
    try {
      if (typeof v === "string") {
        if (localStorage.getItem(k) !== v) localStorage.setItem(k, v);
      } else if (localStorage.getItem(k) !== null) {
        localStorage.removeItem(k);
      }
    } catch { /* ignore */ }
  }
  window.dispatchEvent(new CustomEvent("papabinz-personal-portfolio-changed"));
  window.dispatchEvent(new Event("papabinz-private-plans-updated"));
  window.dispatchEvent(new Event(SYNC_EVENT));
}

async function fetchRemote(code: string): Promise<{ blob: string; version: number } | null> {
  const res = await fetch(`${API_BASE}/api/household/${await roomId(code)}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function putRemote(code: string, json: string, baseVersion: number) {
  const res = await fetch(`${API_BASE}/api/household/${await roomId(code)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ blob: await encrypt(code, json), baseVersion }),
  });
  if (res.status === 409) return { conflict: (await res.json()) as { blob: string; version: number } };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { version: Number((await res.json()).version) };
}

// ---------- sync loop ----------
let running = false;
let again = false;

/** One full round: pull newer data from the other phone, then push local changes. */
export async function syncNow(): Promise<void> {
  const st = loadState();
  if (!st) {
    setStatus({ kind: "off" });
    return;
  }
  if (running) {
    again = true;
    return;
  }
  running = true;
  if (status.kind !== "ok") setStatus({ kind: "syncing" });
  try {
    let state = st;
    const remote = await fetchRemote(state.code);
    if (remote && remote.version !== state.version) {
      const remoteJson = await decrypt(state.code, remote.blob);
      const localJson = collectJson();
      if (localJson === state.lastJson || localJson === remoteJson) {
        // Only the other phone changed: take its version.
        applyJson(remoteJson);
        state = { ...state, version: remote.version, lastJson: remoteJson };
        saveState(state);
      } else {
        // Both changed since the last sync: keep this phone's changes, merged on top of the other phone's.
        const merged = mergeJson(state.lastJson, localJson, remoteJson);
        applyJson(merged);
        state = { ...state, version: remote.version, lastJson: remoteJson };
        saveState(state);
      }
    } else if (!remote) {
      // Nothing online yet (new household or the online copy was reset): this phone uploads its copy.
      state = { ...state, version: 0 };
    }
    const localJson = collectJson();
    if (localJson !== state.lastJson || !remote) {
      const r = await putRemote(state.code, localJson, state.version);
      if ("conflict" in r) {
        again = true; // the other phone saved at the same moment; go around once more
      } else {
        state = { ...state, version: r.version, lastJson: localJson };
        saveState(state);
      }
    }
    setStatus({ kind: "ok", at: Date.now() });
  } catch (e: any) {
    if (e?.name === "OperationError") setStatus({ kind: "error", message: "Wrong household code on this phone." });
    else setStatus({ kind: "offline", at: lastOkAt });
  } finally {
    running = false;
    if (again) {
      again = false;
      setTimeout(() => void syncNow(), 300);
    }
  }
}

/** Merges two changed copies. Portfolio holdings are merged by id; other values keep this phone's change. */
function mergeJson(baseJson: string, localJson: string, remoteJson: string): string {
  const base = safeParse(baseJson);
  const local = safeParse(localJson);
  const remote = safeParse(remoteJson);
  const out: Record<string, string> = { ...remote };
  for (const k of SYNC_KEYS) {
    if (local[k] === base[k]) continue; // this phone did not touch it
    if (k === "papabinz_personal_portfolio_v1" || k === "papabinz_private_saved_plans_v1") {
      out[k] = mergeList(base[k], local[k], remote[k]);
    } else if (local[k] === undefined) delete out[k];
    else out[k] = local[k];
  }
  return JSON.stringify(out);
}
function safeParse(j: string): Record<string, string> {
  try {
    return JSON.parse(j) || {};
  } catch {
    return {};
  }
}
function mergeList(baseS?: string, localS?: string, remoteS?: string): string {
  const arr = (s?: string): any[] => {
    try {
      const a = JSON.parse(s || "[]");
      return Array.isArray(a) ? a : [];
    } catch {
      return [];
    }
  };
  const base = new Map(arr(baseS).map((x) => [String(x.id), JSON.stringify(x)]));
  const local = arr(localS);
  const remote = arr(remoteS);
  const localIds = new Set(local.map((x) => String(x.id)));
  const result = [...local];
  for (const r of remote) {
    const id = String(r.id);
    if (localIds.has(id)) continue;
    // Skip items this phone deleted (they existed at the last sync); keep items the other phone added.
    if (base.has(id)) continue;
    result.push(r);
  }
  return JSON.stringify(result);
}

// ---------- public actions ----------
export async function createHousehold(): Promise<string> {
  const code = newCode();
  saveState({ code, version: 0, lastJson: "" });
  await syncNow();
  for (let i = 0; i < 40 && (running || status.kind === "syncing"); i++) await new Promise((r) => setTimeout(r, 250));
  if (status.kind !== "ok") {
    saveState(null);
    setStatus({ kind: "off" });
    throw new Error("Could not reach the server. Check your internet connection and try again.");
  }
  return code;
}

/** Checks a code typed on the second phone. Returns how many holdings the household has. */
export async function previewHousehold(raw: string): Promise<{ code: string; holdings: number }> {
  const code = normalizeCode(raw);
  if (!code) throw new Error("The code has 12 characters, like ABCD-EFGH-JKLM.");
  let remote;
  try {
    remote = await fetchRemote(code);
  } catch {
    throw new Error("Could not reach the server. Check your internet connection.");
  }
  if (!remote) throw new Error("No household found with this code. Open the app on the other phone first, then try again.");
  let json: string;
  try {
    json = await decrypt(code, remote.blob);
  } catch {
    throw new Error("Wrong code. Please check the letters and try again.");
  }
  let holdings = 0;
  try {
    const p = JSON.parse(JSON.parse(json)["papabinz_personal_portfolio_v1"] || "[]");
    if (Array.isArray(p)) holdings = p.length;
  } catch { /* ignore */ }
  return { code, holdings };
}

/** Joins: replaces this phone's private data with the household copy. */
export async function joinHousehold(code: string): Promise<void> {
  const remote = await fetchRemote(code);
  if (!remote) throw new Error("No household found with this code.");
  const json = await decrypt(code, remote.blob);
  applyJson(json);
  saveState({ code, version: remote.version, lastJson: json });
  setStatus({ kind: "ok", at: Date.now() });
}

/** Stops syncing on this phone. The portfolio stays on this phone. */
export function leaveHousehold(): void {
  saveState(null);
  setStatus({ kind: "off" });
}

/** Stops syncing and erases the encrypted online copy (the other phone keeps its own copy and stops receiving changes). */
export async function deleteHouseholdOnline(): Promise<void> {
  const st = loadState();
  if (st) {
    try {
      await fetch(`${API_BASE}/api/household/${await roomId(st.code)}`, { method: "DELETE" });
    } catch { /* ignore */ }
  }
  leaveHousehold();
}

let started = false;
export function startHouseholdSync(): void {
  if (started) return;
  started = true;
  if (loadState()) void syncNow();
  else setStatus({ kind: "off" });
  // Push local edits quickly
  let t: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (!loadState()) return;
    if (t) clearTimeout(t);
    t = setTimeout(() => void syncNow(), 1500);
  };
  window.addEventListener("papabinz-personal-portfolio-changed", soon);
  window.addEventListener("papabinz-private-plans-updated", soon);
  // Catch any other change (goal, HHIC baseline) and pick up the other phone's edits
  setInterval(() => {
    const st = loadState();
    if (!st || document.visibilityState !== "visible") return;
    if (collectJson() !== st.lastJson) soon();
  }, 4000);
  setInterval(() => {
    if (loadState() && document.visibilityState === "visible") void syncNow();
  }, 20000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && loadState()) void syncNow();
  });
  window.addEventListener("online", () => void syncNow());
}
