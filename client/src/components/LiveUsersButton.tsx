import { useCallback, useEffect, useState } from "react";
import { Users } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  API_BASE,
  PRESENCE_EVENT,
  getOrCreateSessionId,
  isOwnerExcluded,
  postHeartbeat,
} from "@/lib/presence";

export function LiveUsersButton() {
  const { toast } = useToast();
  const [guestLive, setGuestLive] = useState<number>(0);
  const [isOnline, setIsOnline] = useState<boolean>(true);

  const syncPresence = useCallback(
    async (showToast = false) => {
      const excluded = isOwnerExcluded();
      const data = await postHeartbeat();
      if (data) {
        const count = data.guestLive ?? data.activeUsers ?? 0;
        setGuestLive(count);
        setIsOnline(true);
        if (showToast) {
          toast({
            title: `${count} ${count === 1 ? "Guest" : "Guests"} Online`,
            description: excluded
              ? "Your device is excluded from Guest stats."
              : "Active visitors on PapaBinZ in real time.",
          });
        }
      } else {
        setIsOnline(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void syncPresence(false);
    const interval = window.setInterval(() => {
      void syncPresence(false);
    }, 15_000);

    const handlePresenceEvent = () => {
      void syncPresence(false);
    };

    const handleLeave = () => {
      const sessionId = getOrCreateSessionId();
      try {
        const blob = new Blob([JSON.stringify({ sessionId })], {
          type: "application/json",
        });
        navigator.sendBeacon(`${API_BASE}/api/presence/leave`, blob);
      } catch {
        // ignore beacon errors
      }
    };

    window.addEventListener(PRESENCE_EVENT, handlePresenceEvent);
    window.addEventListener("pagehide", handleLeave);
    window.addEventListener("beforeunload", handleLeave);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener(PRESENCE_EVENT, handlePresenceEvent);
      window.removeEventListener("pagehide", handleLeave);
      window.removeEventListener("beforeunload", handleLeave);
    };
  }, [syncPresence]);

  return (
    <div
      className="inline-flex items-center gap-1.5 shrink-0"
      data-testid="live-counters-group"
    >
      {/* Guest Online Counter */}
      <button
        type="button"
        onClick={() => void syncPresence(true)}
        data-testid="btn-guest-live"
        title="Guest Online: external visitors active on PapaBinZ in real time"
        className={`inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-full text-xs font-bold text-white shadow-sm cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 ${
          isOnline
            ? "bg-emerald-600 hover:bg-emerald-700 animate-pulse ring-2 ring-emerald-400/70 ring-offset-1 ring-offset-card"
            : "bg-slate-600 hover:bg-slate-700"
        }`}
      >
        <span className="relative flex h-2 w-2">
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
              isOnline && guestLive > 0 ? "animate-ping bg-white" : "bg-emerald-200"
            }`}
          />
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${
              isOnline ? "bg-white" : "bg-slate-300"
            }`}
          />
        </span>
        <Users className="w-3.5 h-3.5 shrink-0" />
        <span className="num whitespace-nowrap">
          {guestLive} {guestLive > 1 ? "Guests Online" : "Guest Online"}
        </span>
      </button>
    </div>
  );
}
