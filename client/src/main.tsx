import { createRoot } from "react-dom/client";
import App from "./App";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import "./index.css";
import { captureImportFromHash } from "./lib/deviceTransfer";
import { startWordingGuard } from "./lib/wordingGuard";
import { startI18n } from "./lib/i18n";
import { startHouseholdSync } from "./lib/householdSync";
import { startLivePortfolio } from "./lib/livePortfolio";

captureImportFromHash();

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
startWordingGuard();
startI18n();
startHouseholdSync();
startLivePortfolio();
