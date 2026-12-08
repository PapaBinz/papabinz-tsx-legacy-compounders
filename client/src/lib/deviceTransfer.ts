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
  try {
    if (typeof CompressionStream === "undefined") throw new Error("no compression");
    const packed = await streamBytes(json, new CompressionStream("deflate") as any);
    payload = `z${toB64Url(packed)}`;
  } catch {
    payload = `j${toB64Url(json)}`;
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
