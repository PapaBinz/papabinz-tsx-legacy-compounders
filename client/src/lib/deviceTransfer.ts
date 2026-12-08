import { API_BASE } from "@/lib/presence";

// Private device-to-device transfer.
// Data travels ONLY inside the link's #hash part, which browsers never send to any server.

export const TRANSFER_KEYS = [
  "papabinz_personal_portfolio_v1",
  "papabinz_private_saved_plans_v1",
  "papabinz_day7_alert_enabled",
];
const PENDING_KEY = "papabinz_pending_import";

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

async function streamBytes(input: Uint8Array, stream: TransformStream<Uint8Array, Uint8Array>) {
  const res = new Response(new Blob([input]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export function collectTransferData(): Record<string, string> {
  const data: Record<string, string> = {};
  for (const k of TRANSFER_KEYS) {
    try {
      const v = window.localStorage.getItem(k);
      if (v !== null && v !== "" && v !== "[]") data[k] = v;
    } catch { /* ignore */ }
  }
  return data;
}

export function hasTransferData(): boolean {
  return Object.keys(collectTransferData()).length > 0;
}

/** Builds the app link. When includeData is true, the private data is packed into the #hash. */
export async function buildTransferLink(includeData: boolean): Promise<string> {
  const base = `${window.location.origin}${window.location.pathname}`;
  if (!includeData) return `${base}#/`;
  const json = new TextEncoder().encode(JSON.stringify(collectTransferData()));
  let payload: string;
  const plain = `j${toB64Url(json)}`;
  try {
    // Plain format works on every iPhone; only compress when the link would be too long for a QR code
    if (plain.length < 2200) throw new Error("small enough");
    if (typeof CompressionStream === "undefined") throw new Error("no compression");
    const packed = await streamBytes(json, new CompressionStream("deflate") as any);
    payload = `z${toB64Url(packed)}`;
  } catch {
    payload = plain;
  }
  return `${base}#import=${payload}`;
}

/** Called once before the app renders: moves #import=... into sessionStorage and cleans the address bar. */
export function captureImportFromHash(): void {
  const h = window.location.hash || "";
  if (!h.startsWith("#import=")) return;
  try {
    window.sessionStorage.setItem(PENDING_KEY, h.slice("#import=".length));
  } catch { /* ignore */ }
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/`);
}

export function hasPendingImport(): boolean {
  try {
    return !!window.sessionStorage.getItem(PENDING_KEY);
  } catch {
    return false;
  }
}

export function discardPendingImport(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch { /* ignore */ }
}

export async function readPendingImport(): Promise<Record<string, string> | null> {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(PENDING_KEY);
  } catch { /* ignore */ }
  if (!raw) return null;
  try {
    const kind = raw[0];
    const bytes = fromB64Url(raw.slice(1));
    if (kind === "z" && typeof DecompressionStream === "undefined") return null;
    const jsonBytes =
      kind === "z" ? await streamBytes(bytes, new DecompressionStream("deflate") as any) : bytes;
    const obj = JSON.parse(new TextDecoder().decode(jsonBytes));
    if (!obj || typeof obj !== "object") return null;
    const clean: Record<string, string> = {};
    for (const k of TRANSFER_KEYS) {
      if (typeof obj[k] === "string") clean[k] = obj[k];
    }
    return clean;
  } catch {
    return null;
  }
}

export function applyImport(data: Record<string, string>): void {
  for (const [k, v] of Object.entries(data)) {
    if (TRANSFER_KEYS.includes(k)) window.localStorage.setItem(k, v);
  }
  discardPendingImport();
}

export function summarizeTransfer(data: Record<string, string>): { holdings: number; plans: number } {
  let holdings = 0;
  let plans = 0;
  try {
    const p = JSON.parse(data["papabinz_personal_portfolio_v1"] ?? "[]");
    if (Array.isArray(p)) holdings = p.length;
  } catch { /* ignore */ }
  try {
    const s = JSON.parse(data["papabinz_private_saved_plans_v1"] ?? "[]");
    if (Array.isArray(s)) plans = s.length;
  } catch { /* ignore */ }
  return { holdings, plans };
}

// ===================== One-time transfer code (works with Home Screen apps) =====================

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomChars(n: number): string {
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  return Array.from(buf, (v) => CODE_ALPHABET[v % CODE_ALPHABET.length]).join("");
}

async function deriveKey(secret: string, salt: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new TextEncoder().encode(`papabinz-${salt}`), iterations: 150000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Encrypts the private data in this browser, uploads only the ciphertext, returns a code like "ABCD-EFGHJK". */
export async function createTransferCode(): Promise<{ code: string; expiresInMinutes: number }> {
  const secret = randomChars(6);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const tmpSalt = randomChars(8);
  const key = await deriveKey(secret, tmpSalt);
  const plain = new TextEncoder().encode(JSON.stringify(collectTransferData()));
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const blob = `${tmpSalt}.${toB64Url(iv)}.${toB64Url(enc)}`;
  const res = await fetch(`${API_BASE}/api/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ blob }),
  });
  if (!res.ok) throw new Error("Could not create a transfer code. Please try again.");
  const j = await res.json();
  return { code: `${j.id}-${secret}`, expiresInMinutes: j.expiresInMinutes ?? 15 };
}

/** Downloads and decrypts the data for a transfer code typed on the other device. */
export async function receiveTransferCode(rawCode: string): Promise<Record<string, string>> {
  const clean = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 10) throw new Error("The code has 10 characters, like ABCD-EFGHJK.");
  const id = clean.slice(0, 4);
  const secret = clean.slice(4);
  const res = await fetch(`${API_BASE}/api/transfer/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error("Code not found or expired. Create a new code on the other device.");
  const { blob } = await res.json();
  const [salt, ivS, encS] = String(blob).split(".");
  try {
    const key = await deriveKey(secret, salt);
    const dec = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64Url(ivS) }, key, fromB64Url(encS));
    const obj = JSON.parse(new TextDecoder().decode(dec));
    const out: Record<string, string> = {};
    for (const k of TRANSFER_KEYS) if (typeof obj?.[k] === "string") out[k] = obj[k];
    fetch(`${API_BASE}/api/transfer/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    return out;
  } catch {
    throw new Error("Wrong code. Please check the letters and try again.");
  }
}
