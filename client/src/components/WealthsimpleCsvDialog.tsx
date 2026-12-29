import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FileSpreadsheet, Loader2, Lock, Upload } from "lucide-react";
import { API_BASE } from "@/lib/queryClient";
import { parseWealthsimpleHoldings, isCanadianExchange, type WsReport } from "@/lib/wealthsimpleCsv";

export type Owner = "Pierre" | "Flora" | "";
export interface CsvImportGroup {
  owner: Owner;
  rows: { ticker: string; name: string; amountCad: number; canadian: boolean; shares: number | null }[];
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirm: (
    groups: CsvImportGroup[],
    removeMissing: boolean,
    clearOther: boolean,
  ) => Promise<{ added: number; updated: number; removed: number }>;
  countMissing: (groups: CsvImportGroup[]) => number;
  otherTickers: string[]; // owned holdings currently without an owner ("Other")
}

const OWNER_KEY = "papabinz_ws_account_owner_v1";
function loadOwners(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(OWNER_KEY) || "{}") || {};
  } catch {
    return {};
  }
}
// Stored as "Pierre" | "Flora" | "Other"; anything else means "not chosen yet"
const fromMemo = (v: string | undefined): Owner | undefined =>
  v === "Pierre" || v === "Flora" ? v : v === "Other" ? "" : undefined;
const ownerMemoKey = (label: string) => label; // label holds account name and last 4 digits only

const fmt = (v: number) =>
  v.toLocaleString("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 0, maximumFractionDigits: 0 });

export function WealthsimpleCsvDialog({ open, onOpenChange, onConfirm, countMissing, otherTickers }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<WsReport | null>(null);
  const [owners, setOwners] = useState<Record<string, Owner | undefined>>({});
  const [clearOther, setClearOther] = useState(true);
  const [skip, setSkip] = useState<Record<string, boolean>>({});
  const [fx, setFx] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removeMissing, setRemoveMissing] = useState(true);
  const [done, setDone] = useState<{ added: number; updated: number; removed: number } | null>(null);

  const reset = () => {
    setReport(null);
    setOwners({});
    setSkip({});
    setError("");
    setDone(null);
  };

  const handleFile = async (f: File | null) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!f) return;
    setError("");
    setDone(null);
    try {
      const text = await f.text();
      const rep = parseWealthsimpleHoldings(text);
      const memo = loadOwners();
      const o: Record<string, Owner | undefined> = {};
      for (const a of rep.accounts) o[a.key] = fromMemo(memo[ownerMemoKey(a.label)]);
      setOwners(o);
      setSkip({});
      setReport(rep);
      if (rep.accounts.some((a) => a.holdings.some((h) => h.currency === "USD"))) {
        try {
          const r = await fetch(`${API_BASE}/api/fx/usdcad`);
          if (r.ok) setFx(Number((await r.json()).rate) || null);
        } catch { /* keep null */ }
      }
    } catch (e: any) {
      setReport(null);
      setError(e?.message || "Could not read this file.");
    }
  };

  const toCad = (v: number, cur: string) => (cur === "USD" ? (fx ? v * fx : NaN) : v);

  const buildGroups = (): CsvImportGroup[] => {
    if (!report) return [];
    const map = new Map<Owner, Map<string, { ticker: string; name: string; amountCad: number; canadian: boolean; shares: number | null }>>();
    for (const a of report.accounts) {
      const owner = owners[a.key] ?? "";
      if (!map.has(owner)) map.set(owner, new Map());
      const g = map.get(owner)!;
      for (const h of a.holdings) {
        if (skip[`${a.key}|${h.symbol}`]) continue;
        const cad = toCad(h.marketValue, h.currency);
        if (!isFinite(cad)) continue;
        const ticker = h.symbol.replace(/\.(TO|V|NE|CN)$/i, "");
        const cur = g.get(ticker);
        // Only Canadian listings in Canadian dollars can follow the live CAD price.
        const canadian = isCanadianExchange(h.exchange);
        const shares = canadian && h.currency === "CAD" ? h.quantity : null;
        if (cur) {
          cur.amountCad += cad;
          cur.shares = cur.shares !== null && shares !== null ? cur.shares + shares : null;
        } else g.set(ticker, { ticker, name: h.name, amountCad: cad, canadian, shares });
      }
    }
    return Array.from(map.entries()).map(([owner, g]) => ({
      owner,
      rows: Array.from(g.values()).map((r) => ({ ...r, amountCad: Math.round(r.amountCad * 100) / 100 })),
    }));
  };

  const groups = report ? buildGroups() : [];
  const total = groups.reduce((s, g) => s + g.rows.reduce((t, r) => t + r.amountCad, 0), 0);
  const missing = report ? countMissing(groups) : 0;
  const allChosen = !!report && report.accounts.every((a) => owners[a.key] !== undefined);
  const importsOther = !!report && report.accounts.some((a) => owners[a.key] === "");
  const showClearOther = allChosen && !importsOther && otherTickers.length > 0;

  const save = async () => {
    if (!report) return;
    setBusy(true);
    try {
      const memo = loadOwners();
      for (const a of report.accounts) {
        const o = owners[a.key];
        if (o !== undefined) memo[ownerMemoKey(a.label)] = o === "" ? "Other" : o;
      }
      try {
        localStorage.setItem(OWNER_KEY, JSON.stringify(memo));
      } catch { /* ignore */ }
      setDone(await onConfirm(groups, removeMissing, showClearOther && clearOther));
      setReport(null);
    } finally {
      setBusy(false);
    }
  };

  const ownerBtn = (accKey: string, val: Owner, label: string, color: string) => {
    const selected = owners[accKey] === val;
    return (
      <button
        type="button"
        onClick={() => setOwners((o) => ({ ...o, [accKey]: val }))}
        className={`flex-1 h-10 rounded-lg text-sm font-extrabold text-white transition ${color} ${
          selected ? "ring-2 ring-offset-2 ring-offset-background ring-white scale-[1.03]" : owners[accKey] === undefined ? "" : "opacity-40"
        }`}
        data-testid={`btn-owner-${label.toLowerCase()}`}
        aria-pressed={selected}
      >
        {selected ? "✓ " : ""}
        {label}
      </button>
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="dialog-ws-csv">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-lime-500" /> Import Wealthsimple Report
          </DialogTitle>
          <DialogDescription>
            Share counts and amounts from your Wealthsimple holdings report. The file is read only on this device.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv,text/comma-separated-values,application/vnd.ms-excel"
          className="hidden"
          onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
          data-testid="input-ws-csv-file"
        />

        {!report && (
          <div className="space-y-3">
            {done && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-500" data-testid="text-ws-done">
                Saved: {done.added} added, {done.updated} updated{done.removed ? `, ${done.removed} removed` : ""}.
              </div>
            )}
            <Button onClick={() => fileRef.current?.click()} className="w-full h-11 gap-2 bg-lime-600 hover:bg-lime-700 text-white font-bold" data-testid="btn-ws-choose-file">
              <Upload className="w-4 h-4" /> Choose the CSV file
            </Button>
            {error && <p className="text-xs font-semibold text-red-500" data-testid="text-ws-error">{error}</p>}
            <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs space-y-1">
              <div className="font-bold">How to get the file (about 1 minute)</div>
              <ol className="list-decimal pl-4 space-y-0.5 text-muted-foreground">
                <li>Log in to Wealthsimple (web browser works best, also on iPhone Safari).</li>
                <li>Profile menu, then Documents.</li>
                <li>Generate document, then Holdings report (CSV).</li>
                <li>Pick today's date and select all your accounts (you can include Flora's if they are in the same login).</li>
                <li>Download CSV, then come back here and choose the file.</li>
              </ol>
            </div>
          </div>
        )}

        {report && (
          <div className="space-y-3">
            {report.asOf && <div className="text-xs text-muted-foreground">Report date: {report.asOf}</div>}
            <p className="text-xs text-muted-foreground">Tell the app whose account each one is, so the Pierre and Flora totals stay right.</p>
            {report.accounts.map((a) => (
              <div key={a.key} className={`rounded-xl border-2 p-2.5 space-y-2 ${owners[a.key] === undefined ? "border-amber-500/70" : "border-border"}`} data-testid="ws-account">
                <div className="text-sm font-bold">{a.label}</div>
                <div className="text-xs font-bold text-amber-500">Whose account is this? Tap a name:</div>
                <div className="flex gap-2">
                  {ownerBtn(a.key, "Pierre", "Pierre", "bg-sky-600 hover:bg-sky-700")}
                  {ownerBtn(a.key, "Flora", "Flora", "bg-rose-600 hover:bg-rose-700")}
                  {ownerBtn(a.key, "", "Other", "bg-slate-600 hover:bg-slate-700")}
                </div>
                <div className="space-y-1">
                  {a.holdings.map((h) => {
                    const k = `${a.key}|${h.symbol}`;
                    const cad = toCad(h.marketValue, h.currency);
                    return (
                      <label key={k} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-lime-600"
                          checked={!skip[k] && isFinite(cad)}
                          disabled={!isFinite(cad)}
                          onChange={(e) => setSkip((s) => ({ ...s, [k]: !e.target.checked }))}
                        />
                        <span className="font-bold w-14 shrink-0">{h.symbol}</span>
                        <span className="text-muted-foreground truncate flex-1">
                          {h.quantity.toLocaleString("en-CA", { maximumFractionDigits: 4 })} units
                          {h.currency === "USD" ? " · USD" : ""}
                        </span>
                        <span className="num font-semibold">{isFinite(cad) ? fmt(cad) : "USD rate unavailable"}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between text-sm font-bold">
              <span>Total to import</span>
              <span className="num" data-testid="text-ws-total">{fmt(total)}</span>
            </div>
            {!allChosen && (
              <p className="text-xs font-bold text-amber-500" data-testid="text-ws-choose-owner">
                Choose Pierre, Flora or Other for each account above.
              </p>
            )}
            {showClearOther && (
              <label className="flex items-start gap-2 rounded-md border border-violet-500/40 bg-violet-500/5 px-3 py-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-violet-600"
                  checked={clearOther}
                  onChange={(e) => setClearOther(e.target.checked)}
                  data-testid="checkbox-ws-clear-other"
                />
                <span>
                  Replace the {otherTickers.length} holding{otherTickers.length === 1 ? "" : "s"} now listed under Other
                  ({otherTickers.join(", ")}). Use this if they came from an earlier import.
                </span>
              </label>
            )}
            {missing > 0 && (
              <label className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-amber-600"
                  checked={removeMissing}
                  onChange={(e) => setRemoveMissing(e.target.checked)}
                  data-testid="checkbox-ws-remove-missing"
                />
                <span>
                  Remove {missing} owned holding{missing === 1 ? "" : "s"} that {missing === 1 ? "is" : "are"} no longer in this report
                  (for the same owners). Future purchases are never touched.
                </span>
              </label>
            )}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={reset} data-testid="btn-ws-cancel">
                Cancel
              </Button>
              <Button onClick={save} disabled={busy || total <= 0 || !allChosen} className="flex-1 gap-2 bg-lime-600 hover:bg-lime-700 text-white font-bold" data-testid="btn-ws-save">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Update my portfolio
              </Button>
            </div>
          </div>
        )}
        <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>Account numbers are not saved, only the last 4 digits to remember the owner. If Sync 2 Phones is on, the updated portfolio goes to the other phone.</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
