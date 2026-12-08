import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Smartphone, Share2, Copy, Check, Download, KeyRound, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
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
  createTransferCode,
  discardPendingImport,
  receiveTransferCode,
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
  const [code, setCode] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [recvInput, setRecvInput] = useState("");
  const [recvBusy, setRecvBusy] = useState(false);
  const [recvMsg, setRecvMsg] = useState<string | null>(null);
  const [recvData, setRecvData] = useState<Record<string, string> | null>(null);
  const isHomeScreenApp =
    typeof window !== "undefined" &&
    (((navigator as any).standalone === true) || window.matchMedia?.("(display-mode: standalone)").matches);
  const local = collectTransferData();
  const localSummary = summarizeTransfer(local);
  const hasData = localSummary.holdings + localSummary.plans > 0;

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

  const makeCode = async () => {
    setCodeBusy(true);
    setCodeErr(null);
    try {
      const r = await createTransferCode();
      setCode(r.code);
    } catch (e: any) {
      setCodeErr(e?.message || "Could not create a code.");
    } finally {
      setCodeBusy(false);
    }
  };

  const receive = async () => {
    setRecvBusy(true);
    setRecvMsg(null);
    setRecvData(null);
    try {
      const d = await receiveTransferCode(recvInput);
      if (Object.keys(d).length === 0) {
        setRecvMsg("The other device had no portfolio or plans to send.");
      } else {
        setRecvData(d);
      }
    } catch (e: any) {
      setRecvMsg(e?.message || "Could not receive.");
    } finally {
      setRecvBusy(false);
    }
  };

  const receiveSection = (
    <div className="rounded-md border-2 border-violet-400/60 bg-violet-50/60 dark:bg-violet-950/20 px-3 py-2.5 space-y-2" data-testid="section-receive-code">
      <div className="text-xs font-semibold flex items-center gap-1.5">
        <KeyRound className="w-3.5 h-3.5 text-violet-600" /> Receive with a transfer code
      </div>
      <div className="flex gap-2">
        <Input
          value={recvInput}
          onChange={(e) => setRecvInput(e.target.value.toUpperCase())}
          placeholder="ABCD-EFGHJK"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          className="h-9 text-sm font-mono tracking-widest uppercase"
          data-testid="input-transfer-code"
        />
        <Button
          type="button"
          onClick={receive}
          disabled={recvBusy || recvInput.replace(/[^A-Za-z0-9]/g, "").length < 10}
          className="h-9 bg-violet-600 hover:bg-violet-700 text-white border-0 shrink-0"
          data-testid="btn-receive-code"
        >
          {recvBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Receive"}
        </Button>
      </div>
      {recvMsg && <div className="text-xs text-rose-600 dark:text-rose-400">{recvMsg}</div>}
      {recvData && (
        <div className="space-y-2">
          <div className="text-xs">
            {summarizeTransfer(recvData).holdings} holdings and {summarizeTransfer(recvData).plans} saved plans will replace the data on this device.
          </div>
          <Button
            type="button"
            onClick={() => {
              applyImport(recvData);
              window.location.reload();
            }}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white border-0"
            data-testid="btn-confirm-code-import"
          >
            Import Now
          </Button>
        </div>
      )}
    </div>
  );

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
        <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto" data-testid="dialog-send-to-iphone">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-sky-600" /> Send to iPhone
            </DialogTitle>
            <DialogDescription>
              Point your iPhone Camera at the code, then tap the link that appears.
            </DialogDescription>
          </DialogHeader>

          {isHomeScreenApp && receiveSection}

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

          {hasData && (
            <div className="rounded-md border-2 border-amber-400/60 bg-amber-50/60 dark:bg-amber-950/20 px-3 py-2.5 space-y-2">
              <div className="text-xs">
                <span className="font-semibold">Using the PapaBinZ icon on your iPhone Home Screen?</span>{" "}
                iPhone keeps that icon separate from Safari, so use a transfer code instead.
              </div>
              {code ? (
                <div className="text-center">
                  <div className="font-mono text-2xl font-bold tracking-[0.2em] text-amber-700 dark:text-amber-300" data-testid="text-transfer-code">
                    {code}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    On the iPhone icon tap iPhone, type this code and tap Receive. Valid 15 minutes, one use.
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  onClick={makeCode}
                  disabled={codeBusy}
                  className="w-full gap-1.5 bg-amber-500 hover:bg-amber-600 text-white border-0"
                  data-testid="btn-create-transfer-code"
                >
                  {codeBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                  Create Transfer Code
                </Button>
              )}
              {codeErr && <div className="text-xs text-rose-600">{codeErr}</div>}
            </div>
          )}

          {!isHomeScreenApp && receiveSection}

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
