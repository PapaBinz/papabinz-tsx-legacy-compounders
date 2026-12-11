import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { captureImportFromHash } from "./lib/deviceTransfer";
import { startWordingGuard } from "./lib/wordingGuard";
import { startI18n } from "./lib/i18n";
import { startHouseholdSync } from "./lib/householdSync";

captureImportFromHash();

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(<App />);
startWordingGuard();
startI18n();
startHouseholdSync();
