import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Smartphone, Share2, Copy, Check, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  applyImport,
  buildTransferLink,
  collectTransferData,
  discardPendingImport,
  hasPendingImport,
  readPendingImport,
  summarizeTransfer,
} from "@/lib/deviceTransfer";

const MAX_QR_LINK = 2600;

export function SendToIphoneButton() {
  const [open, setOpen] = useState(false);
  const [includeData, setIncludeData] = useState(true);
  const [link, setLink] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const local = collectTransferData();
  const localSummary = summarizeTransfer(local);
  const hasData = Object.keys(local).length > 0;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const l = await buildTransferLink(hasData && includeData);
      if (cancelled) return;
      setLink(l);
      setCopied(false);
      if (l.length <= MAX_QR_LINK) {
        try {
          const url = await QRCode.toDataURL(l, { errorCorrectionLevel: "L", margin: 1, width: 260 });
          if (!cancelled) setQr(url);
        } catch {
          if (!cancelled) setQr(null);
        }
      } else {
        setQr(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, includeData]);

  const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";

  const doShare = async () => {
    try {
      await (navigator as any).share({ title: "PapaBinZ TSX", url: link });
    } catch { /* user cancelled */ }
  };
  const doCopy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  return (
    <>
      <Button
        size="sm"
        onClick={() => setOpen(true)}
        className="gap-1.5 text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white border-0 shadow-sm"
        data-testid="btn-send-to-iphone"
        title="Open this app on your iPhone"
      >
        <Smartphone className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Send to iPhone</span>
        <span className="sm:hidden">iPhone</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm" data-testid="dialog-send-to-iphone">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-sky-600" /> Send to iPhone
            </DialogTitle>
            <DialogDescription>
              Point your iPhone Camera at the code, then tap the link that appears.
            </DialogDescription>
          </DialogHeader>

          {hasData && (
            <label className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-sky-600"
                checked={includeData}
                onChange={(e) => setIncludeData(e.target.checked)}
                data-testid="checkbox-include-data"
              />
              <span>
                <span className="font-semibold">Include my portfolio and saved plans</span>
                <span className="block text-muted-foreground">
                  {localSummary.holdings} holdings · {localSummary.plans} saved plans. Your data travels only inside the link and is never sent to the PapaBinZ server.
                </span>
              </span>
            </label>
          )}

          <div className="flex justify-center">
            {qr ? (
              <img
                src={qr}
                alt="QR code to open PapaBinZ on your iPhone"
                className="w-[240px] h-[240px] rounded-lg border bg-white p-2"
                data-testid="img-iphone-qr"
              />
            ) : (
              <div className="w-[240px] h-[120px] rounded-lg border border-dashed flex items-center justify-center text-center text-xs text-muted-foreground px-3">
                {link
                  ? "Too much data for a QR code. Use Share (AirDrop or Messages) or Copy Link below."
                  : "Preparing..."}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {canShare && (
              <Button
                type="button"
                onClick={doShare}
                className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white border-0"
                data-testid="btn-share-link"
              >
                <Share2 className="w-4 h-4" /> Share
              </Button>
            )}
            <Button
              type="button"
              onClick={doCopy}
              className={`gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white border-0 ${canShare ? "" : "col-span-2"}`}
              data-testid="btn-copy-link"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? "Copied" : "Copy Link"}
            </Button>
          </div>

          <div className="rounded-md border bg-muted/20 px-3 py-2 text-xs space-y-1">
            <div className="font-semibold">Make it an app icon on iPhone</div>
            <div>1. Open the link in Safari.</div>
            <div>2. Tap the Share button (square with arrow).</div>
            <div>3. Tap "Add to Home Screen", then "Add".</div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Shown on the receiving device when it was opened from a transfer link. */
export function ImportFromDeviceDialog() {
  const [data, setData] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!hasPendingImport()) return;
    setOpen(true);
    readPendingImport().then((d) => {
      if (d && Object.keys(d).length > 0) setData(d);
      else setFailed(true);
    });
  }, []);

  if (!open) return null;
  const summary = data ? summarizeTransfer(data) : { holdings: 0, plans: 0 };

  const close = () => {
    discardPendingImport();
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? close() : null)}>
      <DialogContent className="max-w-sm" data-testid="dialog-import-device">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="w-4 h-4 text-emerald-600" /> Import from your other device
          </DialogTitle>
          <DialogDescription>
            {failed
              ? "This transfer link could not be read. Please create a new one on the other device."
              : data
              ? `${summary.holdings} holdings and ${summary.plans} saved plans will replace the data on this device.`
              : "Reading transfer..."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={close}
            className="bg-slate-600 hover:bg-slate-700 text-white border-0"
            data-testid="btn-cancel-import"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!data}
            onClick={() => {
              if (!data) return;
              applyImport(data);
              window.location.reload();
            }}
            className="bg-emerald-600 hover:bg-emerald-700 text-white border-0"
            data-testid="btn-confirm-import"
          >
            Import
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
