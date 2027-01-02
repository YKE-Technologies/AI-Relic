import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Plug, RefreshCw } from "lucide-react";
import {
  getControlBridgeStatus,
  regenerateControlBridgeToken,
  setControlBridgeEnabled,
  subscribeControlBridgeStatus,
} from "../../lib/ipc";
import type { ControlBridgeStatus } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

/**
 * Plan 53 M53.1 — Local Control Bridge settings card.
 * Rendered on Settings -> Diagnostics, completely outside <AiGate> so it stays
 * reachable in release builds and in Zero-AI Mode.
 */
export function ControlBridgePanel() {
  const activeUserId = useAppStore(
    (s) => s.snapshot?.activeProfile?.userId ?? "local:default"
  );
  const [status, setStatus] = useState<ControlBridgeStatus | null>(null);
  const [portDraft, setPortDraft] = useState("47321");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const st = await getControlBridgeStatus();
      setStatus(st);
      setPortDraft(String(st.port || 47321));
      setError(st.lastError ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unsub: (() => void) | null = null;
    void refresh();
    void subscribeControlBridgeStatus((st) => {
      if (!cancelled) {
        setStatus(st);
        setPortDraft(String(st.port || 47321));
        setError(st.lastError ?? null);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unsub = fn;
    });
    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [refresh, activeUserId]);

  const handleToggle = async (nextEnabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const parsedPort = Math.max(
        1024,
        Math.min(65535, Number.parseInt(portDraft, 10) || 47321)
      );
      const st = await setControlBridgeEnabled(nextEnabled, parsedPort);
      setStatus(st);
      setPortDraft(String(st.port));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    setError(null);
    try {
      const st = await regenerateControlBridgeToken();
      setStatus(st);
      setCopied(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyToken = async () => {
    if (!status?.bearerToken) return;
    try {
      await navigator.clipboard.writeText(status.bearerToken);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const running = Boolean(status?.running);
  const enabled = Boolean(status?.enabled);

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <Plug
            className={`w-4 h-4 ${running ? "text-status-complete" : "text-accent"}`}
          />
          <span>Local Control Bridge (Agents &amp; CLI)</span>
        </div>

        <label className="inline-flex items-center gap-2 text-caption cursor-pointer text-ink">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy || !status?.available}
            onChange={(e) => void handleToggle(e.target.checked)}
            className="accent-status-complete"
          />
          <span
            className={
              running ? "text-status-complete font-semibold" : "text-ink-secondary"
            }
          >
            {running ? "LISTENING" : "OFF (DEFAULT)"}
          </span>
        </label>
      </div>

      <p className="text-caption font-sans text-ink-secondary leading-relaxed">
        Optional loopback MCP bridge (<code className="font-mono-tabular text-ink">127.0.0.1</code> only) that lets local CLI wrappers and coding agents switch views, read UI state, inspect logs, and capture WebView2 screenshots. Strictly OFF by default, saved per account, and works independently of Nadir / Zero-AI Mode.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-caption">
        <div className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink-secondary flex items-center justify-between gap-2">
          <span className="uppercase text-ink-muted">Port</span>
          <input
            type="text"
            aria-label="Control Bridge Port"
            value={portDraft}
            disabled={running || busy}
            onChange={(e) => setPortDraft(e.target.value)}
            className="w-20 bg-transparent text-right text-ink focus:outline-none disabled:opacity-60"
          />
        </div>
        <div className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink-secondary truncate sm:col-span-2 flex items-center justify-between gap-2">
          <span className="truncate">
            {status?.endpoint ?? `http://127.0.0.1:${portDraft}/mcp`}
          </span>
          <span
            className={`px-1.5 py-0.5 text-micro uppercase border shrink-0 ${
              running
                ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                : "border-hairline bg-surface-elevated text-ink-muted"
            }`}
          >
            {running ? "ACTIVE" : "STOPPED"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-caption">
        <button
          type="button"
          disabled={!status?.bearerToken || busy}
          onClick={() => void handleCopyToken()}
          className="px-2.5 py-1.5 border border-line-strong bg-surface-elevated text-ink hover:border-accent inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-40"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-status-complete" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span>{copied ? "Token Copied" : "Copy Token"}</span>
        </button>

        <button
          type="button"
          disabled={busy || !status?.available}
          onClick={() => void handleRegenerate()}
          className="px-2.5 py-1.5 border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-40"
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>Regenerate Token</span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => void refresh()}
          className="px-2 py-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink inline-flex items-center gap-1 uppercase cursor-pointer disabled:opacity-40"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-caption text-ink-muted flex flex-wrap items-center justify-between gap-2">
        <span className="truncate">
          Discovery file:{" "}
          <span className="text-ink-secondary">
            {status?.discoveryFilePath || "%APPDATA%\\YTEC\\YKE-Network\\control-bridge.json"}
          </span>
        </span>
        <span className="text-micro uppercase shrink-0">
          {running ? "Written while active" : "Removed while off"}
        </span>
      </div>

      {error && (
        <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical">
          {error}
        </div>
      )}
    </section>
  );
}
