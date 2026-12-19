/**
 * PapaBinZ French mode.
 * The app is written in English. When French is chosen, this translator swaps visible English text for
 * Quebec French in place (same DOM text nodes), so React keeps updating live numbers normally.
 *  1. Baked dictionary (client/src/i18n/fr.json) for instant results.
 *  2. Anything new is translated once by the app server and remembered (server + this browser).
 * Elements marked translate="no" or .notranslate (tickers, the hand-written French quote) are left alone.
 */
import { useEffect, useState } from "react";
import baseDict from "@/i18n/fr.json";
import { API_BASE } from "@/lib/queryClient";

export type AppLang = "en" | "fr";
const LANG_KEY = "papabinz_app_lang_v1";
const LEARNED_KEY = "papabinz_fr_learned_v1";
const EVENT = "papabinz-lang-changed";

const dict: Record<string, string> = {};
try {
  Object.assign(dict, JSON.parse(localStorage.getItem(LEARNED_KEY) || "{}"));
} catch { /* ignore */ }
// Hand-checked translations always win over anything learned earlier.
Object.assign(dict, baseDict as Record<string, string>);

/* ---------------- language state ---------------- */

export function getAppLang(): AppLang {
  try {
    return localStorage.getItem(LANG_KEY) === "fr" ? "fr" : "en";
  } catch {
    return "en";
  }
}

export function setAppLang(lang: AppLang) {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
  applyLang(lang);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: lang }));
}

export function useAppLang(): AppLang {
  const [lang, setLang] = useState<AppLang>(getAppLang);
  useEffect(() => {
    const h = () => setLang(getAppLang());
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, []);
  return lang;
}

/* ---------------- lookup ---------------- */

const NUM_RE = /\d+(?:[.,]\d+)*/g;
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

// Keys with {0}, {1}... also work as patterns (e.g. "Closes in {0}" matches "Closes in 2h 15m").
let patterns: { re: RegExp; key: string; slots: string[] }[] = [];
function rebuildPatterns() {
  patterns = Object.keys(dict)
    .filter((k) => /\{\d+\}/.test(k) && /[A-Za-z]{2}/.test(k.replace(/\{\d+\}/g, "")))
    .map((k) => {
      const slots: string[] = [];
      const src = k
        .split(/(\{\d+\})/)
        .map((part) => {
          if (/^\{\d+\}$/.test(part)) {
            slots.push(part);
            return "(.+?)";
          }
          return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        })
        .join("");
      return { re: new RegExp(`^${src}$`), key: k, slots };
    })
    // Longer, more specific patterns first
    .sort((a, b) => b.key.length - a.key.length);
}
rebuildPatterns();

const resultCache = new Map<string, string | null>();

function fill(template: string, values: string[]): string {
  return template.replace(/\{(\d+)\}/g, (_, i) => values[Number(i)] ?? "");
}

function templatize(s: string): { key: string; nums: string[] } {
  const nums: string[] = [];
  const key = s.replace(NUM_RE, (m) => `{${nums.push(m) - 1}}`);
  return { key, nums };
}

function needsTranslation(s: string): boolean {
  if (s.length < 2 || s.length > 400) return false;
  if (!/[A-Za-z]{2}/.test(s)) return false; // numbers, symbols
  if (/^[A-Z0-9.:\-/&^]{1,12}$/.test(s)) return false; // tickers like HHIC, TSX:PG, ^TSX
  if (/^(https?:|www\.)/i.test(s)) return false;
  return true;
}

/** French text for one English string, or null when not known yet. */
function lookup(text: string): string | null {
  const s = norm(text);
  if (resultCache.has(s)) return resultCache.get(s)!;
  let out: string | null = dict[s] ?? null;
  if (out === null) {
    const { key, nums } = templatize(s);
    if (nums.length && dict[key] !== undefined) out = fill(dict[key], nums);
  }
  if (out === null) {
    for (const p of patterns) {
      const m = s.match(p.re);
      if (m) {
        // Captured pieces may themselves be translatable words (e.g. "Monday")
        const vals = m.slice(1).map((v) => dict[norm(v)] ?? v);
        const order = p.slots.map((slot) => Number(slot.slice(1, -1)));
        const byIndex: string[] = [];
        order.forEach((idx, k) => (byIndex[idx] = vals[k]));
        out = fill(dict[p.key], byIndex);
        break;
      }
    }
  }
  if (out !== null || !needsTranslation(s)) resultCache.set(s, out);
  return out;
}

/* ---------------- learning unknown text from the server ---------------- */

const pending = new Set<string>();
const asked = new Set<string>();
let flushTimer: number | null = null;

function queue(text: string) {
  const s = norm(text);
  if (!needsTranslation(s)) return;
  const { key } = templatize(s);
  if (asked.has(key) || dict[key] !== undefined) return;
  pending.add(key);
  if (flushTimer === null) flushTimer = window.setTimeout(flush, 700);
}

async function flush() {
  flushTimer = null;
  const batch = Array.from(pending).slice(0, 60);
  batch.forEach((k) => {
    pending.delete(k);
    asked.add(k);
  });
  if (!batch.length) return;
  try {
    const r = await fetch(`${API_BASE}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts: batch }),
    });
    const j = await r.json();
    const got: Record<string, string> = j?.t ?? {};
    if (Object.keys(got).length) {
      Object.assign(dict, got);
      try {
        const learned = JSON.parse(localStorage.getItem(LEARNED_KEY) || "{}");
        Object.assign(learned, got);
        localStorage.setItem(LEARNED_KEY, JSON.stringify(learned));
      } catch { /* quota */ }
      resultCache.clear();
      rebuildPatterns();
      if (currentLang === "fr") scheduleScan();
    }
  } catch { /* offline: stay in English for those words */ }
  if (pending.size) flushTimer = window.setTimeout(flush, 400);
}

/* ---------------- DOM translation ---------------- */

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "CODE", "NOSCRIPT", "SVG"]);
const ATTRS = ["title", "placeholder", "aria-label"] as const;
const nodeState = new WeakMap<Text, { en: string; fr: string }>();
const touched = new Set<Text>();
const touchedEls = new Set<Element>();
let currentLang: AppLang = "en";

function skipEl(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName.toUpperCase())) return true;
  return !!el.closest('[translate="no"], .notranslate, [contenteditable="true"]');
}

function translateTextNode(n: Text) {
  const v = n.nodeValue ?? "";
  const st = nodeState.get(n);
  if (st && v === st.fr) return; // already French
  if (!/[A-Za-z]{2}/.test(v)) return;
  if (skipEl(n.parentElement)) return;
  const fr = lookup(v);
  if (fr === null) {
    queue(v);
    return;
  }
  const lead = v.match(/^\s*/)?.[0] ?? "";
  const trail = v.match(/\s*$/)?.[0] ?? "";
  const out = lead + fr + trail;
  nodeState.set(n, { en: v, fr: out });
  touched.add(n);
  if (out !== v) n.nodeValue = out;
}

function translateAttrs(el: Element) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v || !/[A-Za-z]{2}/.test(v)) continue;
    const prevFr = el.getAttribute(`data-fr-${a}`);
    if (prevFr === v) continue;
    const fr = lookup(v);
    if (fr === null) {
      queue(v);
      continue;
    }
    el.setAttribute(`data-en-${a}`, v);
    el.setAttribute(`data-fr-${a}`, fr);
    el.setAttribute(a, fr);
    touchedEls.add(el);
  }
}

function scan(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) translateTextNode(n as Text);
  if (root instanceof Element || root instanceof Document) {
    const els = (root as Element).querySelectorAll?.("[title],[placeholder],[aria-label]");
    // Inputs keep their typed value, but their placeholder / tooltip text is still translated.
    els?.forEach((el) => !el.closest('[translate="no"], .notranslate') && translateAttrs(el));
  }
  if (document.title && !document.title.startsWith("PapaBinZ ·")) {
    const t = lookup(document.title);
    if (t) document.title = t;
  }
}

function revertAll() {
  touched.forEach((n) => {
    const st = nodeState.get(n);
    if (st && n.nodeValue === st.fr) n.nodeValue = st.en;
    nodeState.delete(n);
  });
  touched.clear();
  touchedEls.forEach((el) => {
    for (const a of ATTRS) {
      const en = el.getAttribute(`data-en-${a}`);
      if (en !== null && el.getAttribute(a) === el.getAttribute(`data-fr-${a}`)) el.setAttribute(a, en);
      el.removeAttribute(`data-en-${a}`);
      el.removeAttribute(`data-fr-${a}`);
    }
  });
  touchedEls.clear();
}

let scanScheduled = false;
function scheduleScan() {
  if (scanScheduled) return;
  scanScheduled = true;
  requestAnimationFrame(() => {
    scanScheduled = false;
    if (currentLang === "fr") scan(document.body);
  });
}

let observer: MutationObserver | null = null;
function applyLang(lang: AppLang) {
  currentLang = lang;
  document.documentElement.setAttribute("lang", lang === "fr" ? "fr-CA" : "en");
  if (lang === "fr") {
    if (!observer) {
      observer = new MutationObserver(() => scheduleScan());
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...ATTRS],
      });
    }
    scan(document.body);
  } else {
    observer?.disconnect();
    observer = null;
    revertAll();
  }
}

/** Call once at startup. */
export function startI18n() {
  applyLang(getAppLang());
}
