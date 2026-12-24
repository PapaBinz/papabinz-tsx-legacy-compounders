import { Component, type ReactNode } from "react";
import { getAppLang } from "@/lib/i18n";

/** Shows a reload screen instead of a blank page if the app crashes. Saved data is left untouched. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; detail: string }> {
  state = { failed: false, detail: "" };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, detail: String((error as Error)?.message ?? error).slice(0, 160) };
  }

  componentDidCatch(error: unknown) {
    console.error("PapaBinZ crashed", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const fr = getAppLang() === "fr";
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-5 p-6 text-center bg-background text-foreground" data-testid="app-crash-screen">
        <img src="./apple-touch-icon.png" alt="" width={84} height={84} className="rounded-2xl" />
        <p className="max-w-xs text-lg font-semibold">
          {fr ? "Un problème est survenu. Vos données enregistrées sont conservées sur cet appareil." : "Something went wrong. Your saved data is still on this device."}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-xl bg-emerald-500 px-7 py-3.5 font-bold text-slate-950 hover:bg-emerald-400"
          data-testid="btn-crash-reload"
        >
          {fr ? "Recharger" : "Reload"}
        </button>
        <p className="notranslate max-w-xs break-words font-mono text-xs text-muted-foreground" translate="no">{this.state.detail}</p>
      </div>
    );
  }
}
