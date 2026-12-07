import { useCallback, useEffect, useState } from "react";
import { Users } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";
const SESSION_KEY = "papabinz_presence_tab_id";

function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const created = `pb_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    window.sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return `pb_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function LiveUsersButton() {
  const { toast } = useToast();
  const [activeUsers, setActiveUsers] = useState<number>(1);
  const [isOnline, setIsOnline] = useState<boolean>(true);

  const sendHeartbeat = useCallback(async (showToast = false) => {
    const sessionId = getOrCreateSessionId();
    try {
      const res = await fetch(`${API_BASE}/api/presence/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      if (res.ok) {
        const data = (await res.json()) as { activeUsers?: number };
        const count =
          typeof data.activeUsers === "number" && data.activeUsers >= 1
            ? data.activeUsers
            : 1;
        setActiveUsers(count);
        setIsOnline(true);
        if (showToast) {
          toast({
            title: `${count} ${count === 1 ? "user" : "users"} online now`,
            description:
              "Real-time anonymous count of visitors currently viewing PapaBinZ.",
          });
        }
      }
    } catch {
      setIsOnline(false);
    }
  }, [toast]);

  useEffect(() => {
    void sendHeartbeat(false);
    const interval = window.setInterval(() => {
      void sendHeartbeat(false);
    }, 15_000);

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

    window.addEventListener("pagehide", handleLeave);
    window.addEventListener("beforeunload", handleLeave);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", handleLeave);
      window.removeEventListener("beforeunload", handleLeave);
    };
  }, [sendHeartbeat]);

  return (
    <button
      type="button"
      onClick={() => void sendHeartbeat(true)}
      data-testid="btn-live-users"
      title="Real-time active visitors currently using PapaBinZ (click to refresh)"
      className={`inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-full text-xs font-bold text-white shadow-sm cursor-pointer shrink-0 transition-transform hover:scale-105 active:scale-95 ${
        isOnline
          ? "bg-emerald-600 hover:bg-emerald-700 animate-pulse ring-2 ring-emerald-400/70 ring-offset-1 ring-offset-card"
          : "bg-slate-600 hover:bg-slate-700"
      }`}
    >
      <span className="relative flex h-2 w-2">
        <span
          className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
            isOnline ? "animate-ping bg-white" : "bg-slate-300"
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
        {activeUsers}{" "}
        <span className="hidden sm:inline">
          {activeUsers === 1 ? "User Live" : "Users Live"}
        </span>
        <span className="sm:hidden">Live</span>
      </span>
    </button>
  );
}
