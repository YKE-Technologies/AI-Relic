import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import App from "./App";
import { ErrorBoundary } from "./components/shell/ErrorBoundary";
import { installGlobalErrorHandlers } from "./lib/diagnostics/errorReporter";
import {
  DEFAULT_APPEARANCE_CONFIG,
  loadCachedAppearanceConfig,
  saveCachedAppearanceConfig,
  sanitizeAppearanceConfig,
} from "./lib/appearance/appearanceConfig";
import { applyAppearanceTokens } from "./lib/appearance/colorEngine";
import { applyElementScale, loadElementScale } from "./lib/display/elementScale";
import { loadAppearanceConfig, saveAppearanceConfig } from "./lib/ipc";

installGlobalErrorHandlers();

// Plan 91 M91.4: Synchronous zero-FOUC boot from cached appearance config,
// followed by async reconciliation with `%APPDATA%\YTEC\AI-Relic\appearance.json`.
const bootAppearance = loadCachedAppearanceConfig() ?? DEFAULT_APPEARANCE_CONFIG;
applyAppearanceTokens(bootAppearance);
applyElementScale(loadElementScale());

void loadAppearanceConfig()
  .then((res) => {
    if (!res) return;
    if (res.exists && res.rawJson) {
      const parsed = sanitizeAppearanceConfig(JSON.parse(res.rawJson));
      saveCachedAppearanceConfig(parsed);
      applyAppearanceTokens(parsed);
    } else if (!res.exists) {
      saveCachedAppearanceConfig(bootAppearance);
      void saveAppearanceConfig(JSON.stringify(bootAppearance, null, 2)).catch(
        () => {}
      );
    }
  })
  .catch(() => {});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
