import { useRef, useState } from "react";
import type { StockScreenerRow } from "@shared/schema";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Camera, ImagePlus, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { parseHoldings, parseMoney, readScreenshots } from "@/lib/screenshotOcr";

export interface ImportRow {
  key: string;
  include: boolean;
  ticker: string;
  name: string;
  amountText: string;
  shares: number | null;
  known: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  stocks: StockScreenerRow[];
  ownedTickers: Set<string>;
  onConfirm: (rows: { ticker: string; amountCad: number }[], note: string) => Promise<void> | void;
}

export function ScreenshotImportDialog({ open, onOpenChange, stocks, ownedTickers, onConfirm }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [label, setLabel] = useState("");
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setRows(null);
    setError("");
    setPct(0);
    setLabel("");
    setNote("");
  };

  const handleFiles = async (list: FileList | null) => {
    const files = Array.from(list || []).filter((f) => f.type.startsWith("image/"));
    if (fileRef.current) fileRef.current.value = "";
    if (!files.length) return;
    setBusy(true);
    setError("");
    try {
      const lines = await readScreenshots(files, (p, l) => {
        if (p >= 0) setPct(p);
        setLabel(l);
      });
      const parsed = parseHoldings(lines, stocks);
      const fresh: ImportRow[] = parsed.map((h, i) => ({
        key: `${h.ticker}-${Date.now()}-${i}`,
        include: h.amount !== null,
        ticker: h.ticker,
        name: h.name,
        amountText: h.amount !== null ? h.amount.toFixed(2) : "",
        shares: h.shares,
        known: h.known,
      }));
      setRows((prev) => {
        const merged = [...(prev || [])];
        for (const r of fresh) if (!merged.some((m) => m.ticker === r.ticker)) merged.push(r);
        return merged;
      });
      if (!parsed.length)
        setError(
          "No holdings were recognized. Try a clearer, full-screen screenshot of your Wealthsimple holdings list, or add the lines by hand below."
        );
    } catch (e) {
      setError(`The screenshot could not be read on this device (${(e as Error).message}). You can add the lines by hand below.`);
      setRows((prev) => prev || []);
    } finally {
      setBusy(false);
    }
  };

  const update = (key: string, patch: Partial<ImportRow>) =>
    setRows((rs) => (rs || []).map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const chosen = (rows || [])
    .filter((r) => r.include && r.ticker.trim())
    .map((r) => ({ ticker: r.ticker.trim().toUpperCase(), amountCad: parseMoney(r.amountText) ?? 0 }));

  const confirm = async () => {
    setSaving(true);
    try {
      await onConfirm(chosen, note.trim());
      reset();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !busy) reset();
        if (!busy) onOpenChange(v);
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="dialog-screenshot-import">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-sky-500" /> Import from Screenshot
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Take a screenshot of your holdings in Wealthsimple (or another broker), then choose it here. The app reads the
            tickers and dollar amounts, and you review everything before it is saved.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs">
          <Lock className="w-4 h-4 mt-0.5 shrink-0 text-emerald-500" />
          <span>
            Private: the picture is read right on this device and is never uploaded. Nothing is sent to PapaBinZ, an AI
            service or anyone else.
          </span>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
          data-testid="input-screenshot-file"
        />

        {busy ? (
          <div className="space-y-2 py-3">
            <div className="flex items-center gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-sky-500" /> {label}
            </div>
            <Progress value={pct} />
            <p className="text-[11px] text-muted-foreground">
              The first time, the reader downloads about 7 MB from this app. After that it is much faster.
            </p>
          </div>
        ) : (
          <Button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full gap-2 bg-sky-600 hover:bg-sky-700 text-white font-semibold"
            data-testid="btn-choose-screenshot"
          >
            <ImagePlus className="w-4 h-4" />
            {rows && rows.length ? "Add another screenshot" : "Choose screenshot(s)"}
          </Button>
        )}

        {!rows && !busy && (
          <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
            <li>Open Wealthsimple, go to your account holdings list, and take a full-screen screenshot.</li>
            <li>Make sure each ticker (for example ENB) and its dollar value are visible.</li>
            <li>Long list? Take several screenshots and add them one after another.</li>
            <li>Light or dark mode both work. Do not crop the text too tightly.</li>
          </ul>
        )}

        {error && <p className="text-xs text-amber-600 dark:text-amber-400">{error}</p>}

        {rows && (
          <div className="space-y-2">
            <p className="text-xs font-semibold">
              Review what was found. Fix any ticker or amount, untick lines you do not want, then save.
            </p>
            <div className="rounded-md border divide-y">
              <div className="grid grid-cols-[24px_1fr_110px_28px] gap-2 px-2 py-1.5 text-[11px] font-semibold text-muted-foreground">
                <span />
                <span>Ticker</span>
                <span>Value ($)</span>
                <span />
              </div>
              {rows.map((r) => {
                const exists = ownedTickers.has(r.ticker.trim().toUpperCase());
                return (
                  <div key={r.key} className="grid grid-cols-[24px_1fr_110px_28px] gap-2 px-2 py-1.5 items-center">
                    <input
                      type="checkbox"
                      checked={r.include}
                      onChange={(e) => update(r.key, { include: e.target.checked })}
                      className="w-4 h-4 accent-emerald-600"
                      aria-label={`Include ${r.ticker}`}
                    />
                    <div className="min-w-0">
                      <Input
                        value={r.ticker}
                        onChange={(e) => update(r.key, { ticker: e.target.value.toUpperCase(), known: false })}
                        className="h-7 text-xs font-mono"
                        aria-label="Ticker"
                      />
                      <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                        {r.known ? r.name : "Not in the PapaBinZ list, will be looked up"}
                        {r.shares ? ` · ${r.shares} shares` : ""}
                        {exists ? " · will update your existing amount" : ""}
                      </p>
                    </div>
                    <Input
                      value={r.amountText}
                      onChange={(e) => update(r.key, { amountText: e.target.value })}
                      placeholder="0.00"
                      inputMode="decimal"
                      className={`h-7 text-xs font-mono ${!r.amountText ? "border-amber-500" : ""}`}
                      aria-label="Value in dollars"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={() => setRows((rs) => (rs || []).filter((x) => x.key !== r.key))}
                      aria-label={`Remove ${r.ticker}`}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    </Button>
                  </div>
                );
              })}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1 border-violet-500/40 hover:bg-violet-500/10"
              onClick={() =>
                setRows((rs) => [
                  ...(rs || []),
                  { key: `new-${Date.now()}`, include: true, ticker: "", name: "", amountText: "", shares: null, known: false },
                ])
              }
              data-testid="btn-add-import-row"
            >
              <Plus className="w-3.5 h-3.5 text-violet-500" /> Add a line by hand
            </Button>
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground">Note for these holdings (optional)</label>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Example: TFSA Pierre"
                className="h-8 text-xs mt-1"
                data-testid="input-import-note"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Lines are saved as Owned. Amounts are taken as shown on the screenshot. US holdings shown in USD are not
              converted, so adjust them if needed.
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1 pb-1">
              <Button type="button" variant="outline" size="sm" onClick={() => { reset(); onOpenChange(false); }}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!chosen.length || saving}
                onClick={() => void confirm()}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1"
                data-testid="btn-confirm-screenshot-import"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save {chosen.length} holding{chosen.length === 1 ? "" : "s"} to my portfolio
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
