import { invoke } from "@tauri-apps/api/core";
import pkg from "../../../package.json";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";

export interface DiagnosticErrorEntry {
  id: string;
  timestamp: string;
  source: "react_boundary" | "window_error" | "unhandled_rejection" | "app_error";
  title: string;
  message: string;
  stack?: string;
  activeView: string;
  activeLayer: string;
  signedIn: boolean;
}

export const APP_VERSION = pkg.version || "1.9.0";

function forwardDiagnosticToRust(
  level: "ERROR" | "WARN" | "INFO",
  scope: string,
  message: string,
  elapsedMs?: number,
): void {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  void invoke("log_frontend_diagnostic", {
    level,
    scope,
    message: sanitizeText(message).slice(0, 2000),
    elapsedMs: elapsedMs ?? null,
  }).catch(() => {
    // Never recurse on logging transport failures
  });
}

/** Plan 52 F-14: record non-benign background/IPC catch errors without spamming user toasts. */
export function logSilentError(scope: string, err: unknown): void {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "Unknown background error";
  const stack = err instanceof Error ? err.stack : undefined;
  recordDiagnosticError({
    source: "app_error",
    title: `Background Error (${scope})`,
    message: msg,
    stack,
    pushToast: false,
  });
}
const MAX_ERRORS = 25;
const recentErrors: DiagnosticErrorEntry[] = [];
let handlersInstalled = false;

function sanitizeText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/apikey[=:]\s*[A-Za-z0-9._-]+/gi, "apikey=[REDACTED]")
    .replace(/[A-Za-z]:\\Users\\[^\\/\s]+/gi, "<USER_HOME>");
}

export function getRecentDiagnosticErrors(): readonly DiagnosticErrorEntry[] {
  return recentErrors;
}

export function formatDiagnosticReport(entry: {
  title: string;
  message: string;
  source?: string;
  stack?: string;
  timestamp?: string;
}): string {
  const app = useAppStore.getState();
  const lines = [
    `YKE Network Diagnostic Report (v${APP_VERSION})`,
    `Time: ${entry.timestamp ?? new Date().toISOString()}`,
    `Source: ${entry.source ?? "toast"}`,
    `View: ${app.activeView} | Layer: ${app.activeLayer} | SignedIn: ${Boolean(app.authStatus?.ytec.signedIn)}`,
    `Title: ${sanitizeText(entry.title)}`,
    `Error: ${sanitizeText(entry.message)}`,
  ];
  if (entry.stack) {
    lines.push("Stack:", sanitizeText(entry.stack).slice(0, 1200));
  }
  return lines.join("\n");
}

export function recordDiagnosticError(opts: {
  source: DiagnosticErrorEntry["source"];
  title: string;
  message: string;
  stack?: string;
  pushToast?: boolean;
}): DiagnosticErrorEntry {
  const app = useAppStore.getState();
  const entry: DiagnosticErrorEntry = {
    id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    source: opts.source,
    title: sanitizeText(opts.title),
    message: sanitizeText(opts.message),
    stack: opts.stack ? sanitizeText(opts.stack) : undefined,
    activeView: app.activeView,
    activeLayer: app.activeLayer,
    signedIn: Boolean(app.authStatus?.ytec.signedIn),
  };
  recentErrors.unshift(entry);
  if (recentErrors.length > MAX_ERRORS) recentErrors.length = MAX_ERRORS;
  forwardDiagnosticToRust("ERROR", entry.source, `${entry.title}: ${entry.message}`);

  if (opts.pushToast !== false) {
    useToastStore.getState().pushSimpleToast({
      type: "system_info",
      category: "system",
      severity: "critical",
      title: entry.title,
      detail: entry.message,
      durationMs: 12_000,
      dedupeKey: `diag:${entry.source}:${entry.message.slice(0, 60)}`,
    });
  }
  return entry;
}

export function installGlobalErrorHandlers(): void {
  if (handlersInstalled || typeof window === "undefined") return;
  handlersInstalled = true;

  window.addEventListener("error", (ev) => {
    const msg = ev.error instanceof Error ? ev.error.message : ev.message || "Unexpected runtime error";
    const stack = ev.error instanceof Error ? ev.error.stack : undefined;
    recordDiagnosticError({
      source: "window_error",
      title: "Runtime Error",
      message: msg,
      stack,
    });
  });

  window.addEventListener("unhandledrejection", (ev) => {
    const reason = ev.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === "string"
          ? reason
          : "Unhandled async error";
    const stack = reason instanceof Error ? reason.stack : undefined;
    recordDiagnosticError({
      source: "unhandled_rejection",
      title: "Operation Failed",
      message: msg,
      stack,
    });
  });
}
