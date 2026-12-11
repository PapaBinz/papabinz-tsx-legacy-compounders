// Reads a Wealthsimple "Holdings report (CSV)" entirely on this device. Nothing is uploaded.

export interface WsHolding {
  accountKey: string;
  symbol: string;
  exchange: string;
  name: string;
  quantity: number;
  marketValue: number; // in the row currency
  currency: string;
  securityType: string;
}
export interface WsAccount {
  key: string;
  label: string; // e.g. "TFSA · Self-Directed · …1234"
  last4: string;
  holdings: WsHolding[];
}
export interface WsReport {
  accounts: WsAccount[];
  asOf: string | null;
}

/** Minimal RFC-4180 CSV reader (quotes, commas, newlines inside quotes, ; or , separators). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// English and French header names
const ALIASES: Record<string, string[]> = {
  accountName: ["account name", "nom du compte", "compte"],
  accountType: ["account type", "type de compte"],
  accountClass: ["account classification", "classification du compte"],
  accountNumber: ["account number", "numero de compte", "no de compte"],
  symbol: ["symbol", "symbole", "ticker"],
  exchange: ["exchange", "bourse", "marche"],
  name: ["name", "nom", "description", "nom du titre"],
  securityType: ["security type", "type de titre"],
  quantity: ["quantity", "quantite", "qty", "parts"],
  marketPrice: ["market price", "prix du marche", "cours du marche"],
  marketPriceCurrency: ["market price currency", "devise du prix du marche"],
  marketValue: ["market value", "valeur marchande", "valeur du marche"],
  marketValueCurrency: ["market value currency", "devise de la valeur marchande", "devise de la valeur du marche"],
  currency: ["currency", "devise"],
};

function findCol(headers: string[], key: string): number {
  const h = headers.map(norm);
  for (const a of ALIASES[key]) {
    const i = h.indexOf(a);
    if (i >= 0) return i;
  }
  return -1;
}

function num(s: string | undefined): number {
  if (!s) return NaN;
  let t = s.replace(/[\s$\u00a0\u202f]/g, "").replace(/CAD|USD/gi, "");
  // French format 1 234,56
  if (/^-?\d+(\.\d{3})*,\d+$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  return Number(t);
}

export function parseWealthsimpleHoldings(text: string): WsReport {
  const rows = parseCsv(text);
  const hi = rows.findIndex((r) => findCol(r, "symbol") >= 0 && findCol(r, "quantity") >= 0);
  if (hi < 0) {
    throw new Error(
      "This file does not look like a Wealthsimple holdings report. In Wealthsimple: Profile > Documents > Generate document > Holdings report (CSV)."
    );
  }
  const headers = rows[hi];
  const c = Object.fromEntries(Object.keys(ALIASES).map((k) => [k, findCol(headers, k)])) as Record<string, number>;
  const get = (r: string[], k: string) => (c[k] >= 0 ? (r[c[k]] ?? "").trim() : "");

  let asOf: string | null = null;
  const accounts = new Map<string, WsAccount>();
  for (const r of rows.slice(hi + 1)) {
    const joined = r.join(" ");
    const m = joined.match(/as of\s*(\d{4}-\d{2}-\d{2})|en date du\s*(\d{4}-\d{2}-\d{2})/i);
    if (m) asOf = m[1] || m[2];
    const symbol = get(r, "symbol").toUpperCase();
    const qty = num(get(r, "quantity"));
    if (!symbol || !isFinite(qty) || qty <= 0) continue;
    // Skip cash lines (Wealthsimple lists cash as symbol CAD/USD or security type CASH)
    if (/^(CAD|USD)$/.test(symbol) || /cash|especes|liquidit/i.test(norm(get(r, "securityType")))) continue;
    let mv = num(get(r, "marketValue"));
    if (!isFinite(mv)) {
      const p = num(get(r, "marketPrice"));
      mv = isFinite(p) ? p * qty : NaN;
    }
    if (!isFinite(mv) || mv <= 0) continue;
    const currency = (get(r, "marketValueCurrency") || get(r, "marketPriceCurrency") || get(r, "currency") || "CAD").toUpperCase();
    const number = get(r, "accountNumber");
    const last4 = (number.replace(/\D/g, "") || number.replace(/\s/g, "")).slice(-4);
    const accName = get(r, "accountName") || get(r, "accountType") || "Account";
    const key = `${accName}|${number || get(r, "accountType")}`;
    if (!accounts.has(key)) {
      const parts = [accName];
      const cls = get(r, "accountClass");
      if (cls && norm(cls) !== norm(accName)) parts.push(cls);
      if (last4) parts.push(`…${last4}`);
      accounts.set(key, { key, label: parts.join(" · "), last4, holdings: [] });
    }
    const acc = accounts.get(key)!;
    const existing = acc.holdings.find((h) => h.symbol === symbol);
    if (existing) {
      existing.quantity += qty;
      existing.marketValue += mv;
    } else {
      acc.holdings.push({
        accountKey: key,
        symbol,
        exchange: get(r, "exchange").toUpperCase(),
        name: get(r, "name"),
        quantity: qty,
        marketValue: mv,
        currency,
        securityType: get(r, "securityType"),
      });
    }
  }
  const list = Array.from(accounts.values()).filter((a) => a.holdings.length > 0);
  if (!list.length) throw new Error("No holdings found in this file.");
  for (const a of list) a.holdings.sort((x, y) => y.marketValue - x.marketValue);
  return { accounts: list, asOf };
}

/** Canadian exchanges get the TSX-style ticker; others keep the plain symbol. */
export function isCanadianExchange(ex: string): boolean {
  return !ex || /TSX|XTSE|TSXV|XTSX|NEO|NEOE|CBOE CANADA|XNEO|CSE|XCNQ|CNSX/.test(ex);
}
