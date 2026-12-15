import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sparkles, ArrowLeft } from "lucide-react";
import { TapeShell } from "@/components/WorldTickerTape";
import { useAppLang } from "@/lib/i18n";
import { API_BASE } from "@/lib/queryClient";

/**
 * Slim world news tape above the search bar. Headlines only, no outside links:
 * tapping a headline opens a small window inside the app with an optional PapaBinZ AI explanation.
 * EN = CBC News, FR = Radio-Canada. Refreshed about every 15 minutes.
 */
type NewsItem = { title: string; summary: string; tag: string; source: string; time: string | null };

const TAG_COLOR: Record<string, string> = {
  MARKETS: "text-emerald-300 border-emerald-400/50",
  "ÉCONOMIE": "text-emerald-300 border-emerald-400/50",
  WORLD: "text-sky-300 border-sky-400/50",
  MONDE: "text-sky-300 border-sky-400/50",
  CANADA: "text-rose-300 border-rose-400/50",
};

function ago(iso: string | null, fr: boolean) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 60) return fr ? `il y a ${m} min` : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return fr ? `il y a ${h} h` : `${h} h ago`;
  const d = Math.round(h / 24);
  return fr ? `il y a ${d} j` : `${d} d ago`;
}

export function NewsTape() {
  const fr = useAppLang() === "fr";
  const lang = fr ? "fr" : "en";
  const { data } = useQuery<{ items: NewsItem[] }>({
    queryKey: [`/api/news?lang=${lang}`],
    staleTime: 10 * 60_000,
    refetchInterval: 15 * 60_000,
    retry: 1,
  });
  const items = data?.items ?? [];
  const [open, setOpen] = useState<NewsItem | null>(null);
  const [ai, setAi] = useState<{ loading: boolean; text: string }>({ loading: false, text: "" });

  const openItem = (n: NewsItem) => {
    setOpen(n);
    setAi({ loading: false, text: "" });
  };

  const askAi = async () => {
    if (!open) return;
    setAi({ loading: true, text: "" });
    const q = fr
      ? `Réponds en français, en 4 phrases simples maximum. Nouvelle : « ${open.title} ». ${open.summary} Explique ce que ça veut dire et ce que ça pourrait signifier pour un investisseur canadien en actions à dividendes. À titre informatif seulement, pas un conseil.`
      : `Answer in English, in 4 simple sentences at most. News: "${open.title}". ${open.summary} Explain what it means and what it could mean for a Canadian dividend investor. For information only, not advice.`;
    try {
      const r = await fetch(`${API_BASE}/api/ai-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const j = r.ok ? await r.json() : null;
      const text = j?.ok && typeof j.answer === "string" && j.answer.trim() ? j.answer.trim() : "";
      setAi({ loading: false, text: text || (fr ? "PapaBinZ AI n'est pas disponible pour le moment. Réessayez plus tard." : "PapaBinZ AI is not available right now. Please try again later.") });
    } catch {
      setAi({ loading: false, text: fr ? "PapaBinZ AI n'est pas disponible pour le moment. Réessayez plus tard." : "PapaBinZ AI is not available right now. Please try again later." });
    }
  };

  if (!items.length) return <div className="flex-1 min-w-0" />;

  return (
    <>
      <TapeShell
        testId="news-tape"
        title={fr ? "Nouvelles : touchez un titre pour plus de détails." : "News: tap a headline for details."}
        label={fr ? "INFOS" : "NEWS"}
        labelClass="text-amber-300"
        className="flex-1 min-w-0 h-8 lg:h-9"
        speed={33}
      >
        {(c) =>
          items.map((n, i) => (
            <button
              key={`${c}-${i}`}
              type="button"
              onClick={() => openItem(n)}
              className="flex items-center gap-2 px-3 whitespace-nowrap text-left hover:bg-white/5 rounded"
              data-testid={c === 0 ? `news-item-${i}` : undefined}
            >
              <span className={`text-[9px] lg:text-[11px] font-bold border rounded px-1 leading-4 lg:leading-5 ${TAG_COLOR[n.tag] ?? "text-cyan-300 border-cyan-400/40"}`}>{n.tag}</span>
              <span className="text-[13px] lg:text-[15px] font-semibold text-slate-100 font-sans">{n.title}</span>
              <span className="text-[10px] lg:text-[12px] text-slate-400 font-sans">{ago(n.time, fr)}</span>
              <span className="text-cyan-500/40 pl-1">|</span>
            </button>
          ))
        }
      </TapeShell>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="w-[94vw] max-w-lg p-4 sm:p-5 gap-3" data-testid="news-detail">
          {open && (
            <>
              <div className="flex items-center gap-2 text-[11px]">
                <span className={`font-bold border rounded px-1.5 leading-5 ${TAG_COLOR[open.tag] ?? "text-cyan-300 border-cyan-400/40"}`}>{open.tag}</span>
                <span className="text-muted-foreground">{open.source} · {ago(open.time, fr)}</span>
              </div>
              <DialogTitle className="text-lg sm:text-xl font-extrabold leading-snug">{open.title}</DialogTitle>
              <DialogDescription className="text-sm text-foreground/85">
                {open.summary || (fr ? "Aucun résumé fourni par la source." : "No summary provided by the source.")}
              </DialogDescription>
              {ai.text ? (
                <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 p-3 text-sm whitespace-pre-line" data-testid="news-ai-answer">
                  <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-violet-300 mb-1">
                    <Sparkles className="w-3.5 h-3.5" /> PapaBinZ AI
                  </div>
                  {ai.text}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={askAi}
                  disabled={ai.loading}
                  className="h-11 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                  data-testid="news-ask-ai"
                >
                  <Sparkles className="w-4 h-4" />
                  {ai.loading ? (fr ? "PapaBinZ AI réfléchit…" : "PapaBinZ AI is thinking…") : fr ? "Qu'est-ce que ça veut dire pour moi ?" : "What does this mean for me?"}
                </button>
              )}
              <p className="text-[10px] text-muted-foreground">
                {fr ? "Source : Radio-Canada. À titre informatif seulement, pas un conseil financier." : "Source: CBC News. For information only, not financial advice."}
              </p>
              <button
                type="button"
                onClick={() => setOpen(null)}
                className="h-11 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-sm inline-flex items-center justify-center gap-2"
                data-testid="news-detail-close"
              >
                <ArrowLeft className="w-4 h-4" /> {fr ? "Retour" : "Back"}
              </button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
