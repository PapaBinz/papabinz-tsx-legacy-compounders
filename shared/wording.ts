/**
 * Warren-free wording check.
 * These words must never be shown to visitors. Internal variable names (e.g. buffettScore) are fine
 * because the patterns only match whole words. The words are stored reversed so the guard itself
 * never ships the banned words as plain text.
 */
const r = (s: string) => s.split("").reverse().join("");
const W = r("nerraW"); // first name
const B = r("tteffuB"); // last name
const SB = `${r("gnortS")}[\\s\\u00a0-]+${r("yuB")}`;
const AF = `${r("tahcA")}[\\s\\u00a0]+${r("trof")}`;

export const BANNED_WORDING: { pattern: RegExp; replacement: string }[] = [
  { pattern: new RegExp(`\\b${W}[\\s\\u00a0]+E\\.?[\\s\\u00a0]*${B}\\b`, "gi"), replacement: "PapaBinZ" },
  { pattern: new RegExp(`\\b${W}[\\s\\u00a0]+${B}\\b`, "gi"), replacement: "PapaBinZ" },
  { pattern: new RegExp(`\\b${B}(['’]s)?\\b`, "gi"), replacement: "PapaBinZ$1" },
  { pattern: new RegExp(`\\b${W}\\b`, "gi"), replacement: "PapaBinZ" },
  { pattern: new RegExp(`\\b${SB}\\b`, "gi"), replacement: "Strong Value" },
  { pattern: new RegExp(`\\b${AF}\\b`, "gi"), replacement: "Valeur forte" },
];

/** Single test pattern used by the live page guard and the AI reply filter. */
export const BANNED_TEST = new RegExp(`\\b(${W}|${B}|${SB}|${AF})\\b`, "i");

export function hasBannedWording(text: string): boolean {
  return BANNED_TEST.test(text);
}

export function sanitizeWording(text: string): string {
  if (!text || !BANNED_TEST.test(text)) return text;
  let out = text;
  for (const { pattern, replacement } of BANNED_WORDING) out = out.replace(pattern, replacement);
  return out;
}
