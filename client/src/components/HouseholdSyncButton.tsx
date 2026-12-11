import { useEffect, useState } from "react";
import { Users, Copy, Check, Share2, Loader2, RefreshCw, ShieldCheck, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getAppLang } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  SYNC_STATUS_EVENT,
  createHousehold,
  deleteHouseholdOnline,
  formatCode,
  getHouseholdCode,
  getSyncStatus,
  joinHousehold,
  leaveHousehold,
  previewHousehold,
  syncNow,
  type SyncStatus,
} from "@/lib/householdSync";

function useSync(): { code: string | null; status: SyncStatus } {
  const [, force] = useState(0);
  useEffect(() => {
    const h = () => force((n) => n + 1);
    window.addEventListener(SYNC_STATUS_EVENT, h);
    const t = setInterval(h, 15000); // keeps "x s ago" fresh
    return () => {
      window.removeEventListener(SYNC_STATUS_EVENT, h);
      clearInterval(t);
    };
  }, []);
  return { code: getHouseholdCode(), status: getSyncStatus() };
}

function ago(at: number | null): string {
  if (!at) return "";
  const fr = getAppLang() === "fr";
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return fr ? "à l'instant" : "just now";
  const m = Math.round(s / 60);
  if (m < 60) return fr ? `il y a ${m} min` : `${m} min ago`;
  return fr ? `il y a ${Math.round(m / 60)} h` : `${Math.round(m / 60)} h ago`;
}

function statusLine(code: string | null, st: SyncStatus): { text: string; color: string } {
  if (!code) return { text: "Off", color: "text-muted-foreground" };
  if (st.kind === "ok") return { text: `${getAppLang() === "fr" ? "Synchronisé" : "Synced"} ${ago(st.at)}`, color: "text-emerald-500" };
  if (st.kind === "syncing") return { text: "Syncing…", color: "text-sky-500" };
  if (st.kind === "offline") return { text: "No internet, will sync later", color: "text-amber-500" };
  if (st.kind === "error") return { text: st.message, color: "text-red-500" };
  return { text: "Starting…", color: "text-muted-foreground" };
}

export function HouseholdSyncButton() {
  const { code, status } = useSync();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"menu" | "join">("menu");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [preview, setPreview] = useState<{ code: string; holdings: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [smsTo, setSmsTo] = useState<string>(() => {
    try {
      return localStorage.getItem("papabinz_household_sms_to_v1") || "";
    } catch {
      return "";
    }
  });

  const line = statusLine(code, status);
  const localCount = (() => {
    if (!open) return 0;
    try {
      const a = JSON.parse(localStorage.getItem("papabinz_personal_portfolio_v1") || "[]");
      return Array.isArray(a) ? a.length : 0;
    } catch {
      return 0;
    }
  })();

  const reset = () => {
    setMode("menu");
    setErr(null);
    setTyped("");
    setPreview(null);
    setConfirmDelete(false);
  };

  const doCreate = async () => {
    setBusy(true);
    setErr(null);
    try {
      await createHousehold();
    } catch (e: any) {
      setErr(e?.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const doCheck = async () => {
    setBusy(true);
    setErr(null);
    setPreview(null);
    try {
      setPreview(await previewHousehold(typed));
    } catch (e: any) {
      setErr(e?.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const doJoin = async () => {
    if (!preview) return;
    setBusy(true);
    setErr(null);
    try {
      await joinHousehold(preview.code);
      reset();
    } catch (e: any) {
      setErr(e?.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const shareText = code
    ? `PapaBinZ household code: ${formatCode(code)}\nOpen https://papabinz-tsx.pplx.app > Personal Investment Portfolio > Sync 2 Phones > Join with a code.`
    : "";
  const doCopy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(formatCode(code));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };
  const smsBody = code
    ? getAppLang() === "fr"
      ? `Code du foyer PapaBinZ : ${formatCode(code)}\nOuvre https://papabinz-tsx.pplx.app > Personal Investment Portfolio > Synchro 2 téléphones > Rejoindre avec un code, puis entre ce code.`
      : `PapaBinZ household code: ${formatCode(code)}\nOpen https://papabinz-tsx.pplx.app > Personal Investment Portfolio > Sync 2 Phones > Join with a code, then type this code.`
    : "";
  const doText = () => {
    const num = smsTo.replace(/[^0-9+]/g, "");
    try {
      localStorage.setItem("papabinz_household_sms_to_v1", smsTo.trim());
    } catch { /* ignore */ }
    const isApple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
    const sep = isApple ? "&" : "?";
    window.location.href = `sms:${num}${sep}body=${encodeURIComponent(smsBody)}`;
  };
  const canShare = typeof navigator !== "undefined" && typeof (navigator as any).share === "function";

  return (
    <>
      <Button
        type="button"
        size="sm"
        onClick={() => {
          reset();
          setOpen(true);
        }}
        className="h-7 px-2.5 text-xs gap-1 bg-teal-600 hover:bg-teal-700 text-white font-semibold"
        data-testid="btn-household-sync"
        title="Keep the same private portfolio on two phones"
      >
        <Users className="w-3.5 h-3.5" />
        <span>Sync 2 Phones</span>
        <span
          className={`ml-0.5 h-2 w-2 rounded-full ${
            !code ? "bg-white/40" : status.kind === "ok" ? "bg-emerald-300" : status.kind === "error" ? "bg-red-400" : "bg-amber-300"
          }`}
        />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto" data-testid="dialog-household-sync">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-500" /> Sync 2 Phones
            </DialogTitle>
            <DialogDescription>
              Keep the same portfolio, income goal and saved plans on both phones. A change on one phone shows up on the
              other within about 20 seconds.
            </DialogDescription>
          </DialogHeader>

          {code ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-teal-500/40 bg-teal-500/5 p-3 text-center">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-teal-500">Household code</div>
                <div className="mt-1 text-xl font-extrabold num tracking-widest" data-testid="text-household-code">
                  {formatCode(code)}
                </div>
                <div className={`mt-1 text-xs font-semibold ${line.color}`} data-testid="text-sync-status">
                  {line.text}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-2.5 space-y-2">
                <Input
                  type="tel"
                  inputMode="tel"
                  value={smsTo}
                  onChange={(e) => setSmsTo(e.target.value)}
                  placeholder="Phone number (optional)"
                  className="h-9 text-sm"
                  data-testid="input-household-sms-to"
                />
                <Button onClick={doText} className="w-full h-10 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold" data-testid="btn-text-household-code">
                  <MessageSquare className="w-4 h-4" /> Text the code
                </Button>
                <p className="text-[11px] text-muted-foreground">
                  Opens Messages with the code already written. Add the number once, or pick the person in Messages. The number stays on this phone only.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={doCopy} className="flex-1 gap-1 bg-sky-600 hover:bg-sky-700 text-white" data-testid="btn-copy-household-code">
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? "Copied" : "Copy code"}
                </Button>
                {canShare && (
                  <Button
                    size="sm"
                    onClick={() => (navigator as any).share({ title: "PapaBinZ", text: shareText }).catch(() => {})}
                    className="flex-1 gap-1 bg-indigo-600 hover:bg-indigo-700 text-white"
                    data-testid="btn-share-household-code"
                  >
                    <Share2 className="w-3.5 h-3.5" /> Send code
                  </Button>
                )}
                <Button size="sm" onClick={() => void syncNow()} className="flex-1 gap-1 bg-teal-600 hover:bg-teal-700 text-white" data-testid="btn-sync-now">
                  <RefreshCw className="w-3.5 h-3.5" /> Sync now
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                On the other phone: open the app, tap Personal Investment Portfolio, then Sync 2 Phones, then Join with a code.
              </p>
              <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-500" />
                <span>
                  Your data is locked with this code on the phone before it is sent. The server only keeps a scrambled copy
                  it cannot read. Share the code only with your household.
                </span>
              </div>
              <div className="flex flex-col gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => leaveHousehold()} data-testid="btn-leave-household">
                  Stop syncing on this phone
                </Button>
                {!confirmDelete ? (
                  <Button size="sm" variant="outline" className="border-red-500/50 text-red-500 hover:bg-red-500/10" onClick={() => setConfirmDelete(true)} data-testid="btn-delete-household">
                    Stop and delete the online copy
                  </Button>
                ) : (
                  <Button size="sm" className="bg-red-600 hover:bg-red-700 text-white" onClick={() => void deleteHouseholdOnline()} data-testid="btn-confirm-delete-household">
                    Yes, delete it (each phone keeps its own copy)
                  </Button>
                )}
              </div>
            </div>
          ) : mode === "menu" ? (
            <div className="space-y-3">
              <Button onClick={doCreate} disabled={busy} className="w-full h-11 gap-2 bg-teal-600 hover:bg-teal-700 text-white font-bold" data-testid="btn-create-household">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />} Start on this phone
              </Button>
              <p className="text-xs text-muted-foreground -mt-1">
                Use this on the phone that already has your portfolio ({localCount} holding{localCount === 1 ? "" : "s"} here). You will get a code to type on the other phone.
              </p>
              <Button onClick={() => setMode("join")} className="w-full h-11 gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold" data-testid="btn-join-household">
                Join with a code
              </Button>
              <p className="text-xs text-muted-foreground -mt-1">Use this on the second phone.</p>
              {err && <p className="text-xs font-semibold text-red-500">{err}</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <Input
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  setPreview(null);
                }}
                placeholder="ABCD-EFGH-JKLM"
                autoCapitalize="characters"
                autoComplete="off"
                className="text-center text-lg font-bold tracking-widest uppercase"
                data-testid="input-household-code"
              />
              {!preview ? (
                <Button onClick={doCheck} disabled={busy || typed.replace(/[^A-Za-z0-9]/g, "").length < 12} className="w-full gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold" data-testid="btn-check-household">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} Check code
                </Button>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm">
                    Code found: the household has <b>{preview.holdings}</b> holding{preview.holdings === 1 ? "" : "s"}.
                    {localCount > 0 && (
                      <> It will replace the {localCount} holding{localCount === 1 ? "" : "s"} on this phone.</>
                    )}
                  </p>
                  <Button onClick={doJoin} disabled={busy} className="w-full gap-2 bg-orange-600 hover:bg-orange-700 text-white font-bold" data-testid="btn-confirm-join">
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />} Join and sync
                  </Button>
                </div>
              )}
              <Button variant="outline" size="sm" className="w-full" onClick={reset} data-testid="btn-household-back">
                Back
              </Button>
              {err && <p className="text-xs font-semibold text-red-500">{err}</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
