import { useEffect } from "react";
import { Download, RefreshCw, ShieldCheck, WifiOff } from "lucide-react";
import { useUpdaterStore } from "../../store/updaterStore";
import type { UpdateChannel } from "../../lib/ipc";

export function AppUpdatesPanel() {
  const channelState = useUpdaterStore((s) => s.channelState);
  const checkResult = useUpdaterStore((s) => s.checkResult);
  const checking = useUpdaterStore((s) => s.checking);
  const installing = useUpdaterStore((s) => s.installing);
  const progress = useUpdaterStore((s) => s.progress);
  const installError = useUpdaterStore((s) => s.installError);
  const refreshChannelState = useUpdaterStore((s) => s.refreshChannelState);
  const switchChannel = useUpdaterStore((s) => s.switchChannel);
  const runCheck = useUpdaterStore((s) => s.runCheck);
  const installAvailableUpdate = useUpdaterStore((s) => s.installAvailableUpdate);

  useEffect(() => {
    void refreshChannelState();
  }, [refreshChannelState]);

  const activeChannel: UpdateChannel = channelState?.channel ?? "stable";
  const localOnly = channelState?.localOnlyMode ?? false;
  const currentVersion = channelState?.currentVersion ?? "1.9.0";
  const updateAvailable =
    checkResult?.status === "available" && Boolean(checkResult.availableVersion);

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-accent-hi shrink-0" />
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Updates &amp; Release Channel
            </h3>
            <p className="text-caption font-sans text-ink-secondary">
              Cryptographically signed Ed25519 updates delivered inside YKE Network.
            </p>
          </div>
        </div>

        <span className="px-2 py-0.5 text-caption border border-hairline bg-surface-canvas text-ink">
          Installed v{currentVersion}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="inline-flex border border-hairline bg-surface-canvas text-caption">
          {(["stable", "nightly"] as const).map((ch) => (
            <button
              key={ch}
              type="button"
              disabled={checking || installing}
              onClick={() => void switchChannel(ch)}
              className={`px-3 py-1.5 uppercase tracking-wider cursor-pointer disabled:opacity-50 ${
                activeChannel === ch
                  ? "bg-accent/20 text-accent-hi font-semibold"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              {ch === "stable" ? "Stable (Default)" : "Nightly (Testers)"}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={checking || installing || localOnly}
          onClick={() => void runCheck(true)}
          className="px-3 py-1.5 text-caption uppercase tracking-wider border border-line-strong bg-surface-elevated hover:border-accent text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} />
          <span>{checking ? "Checking..." : "Check for Updates"}</span>
        </button>
      </div>

      {localOnly && (
        <div className="px-3 py-2 border border-hairline bg-surface-canvas text-caption text-ink-secondary flex items-center gap-2">
          <WifiOff className="w-3.5 h-3.5 text-status-active shrink-0" />
          <span>
            Local-Only Mode is active. Automatic and manual update checks stay disabled while offline.
          </span>
        </div>
      )}

      {!localOnly && updateAvailable && checkResult && (
        <div className="p-3 border border-accent/60 bg-accent/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-ink font-semibold">
              YKE Network v{checkResult.availableVersion} is ready ({checkResult.channel})
            </div>
            <button
              type="button"
              disabled={installing}
              onClick={() => void installAvailableUpdate()}
              className="px-3 py-1.5 text-caption uppercase tracking-wider border border-accent bg-accent/25 hover:bg-accent/35 text-accent-hi inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{installing ? "Downloading & Verifying..." : "Download & Restart"}</span>
            </button>
          </div>

          {checkResult.body && (
            <pre className="text-caption font-sans text-ink-secondary whitespace-pre-wrap max-h-36 overflow-y-auto bg-surface-canvas/70 border border-hairline p-2">
              {checkResult.body}
            </pre>
          )}

          {installing && progress && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-micro text-ink-secondary">
                <span className="uppercase">{progress.stage}</span>
                <span>
                  {progress.percent != null ? `${Math.round(progress.percent)}%` : "..."}
                </span>
              </div>
              <div className="h-1.5 w-full bg-surface-canvas border border-hairline overflow-hidden">
                <div
                  className="h-full bg-accent transition-all"
                  style={{ width: `${Math.min(100, Math.max(4, progress.percent ?? 15))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {!localOnly && checkResult && !updateAvailable && checkResult.message && (
        <div
          className={`px-3 py-2 border text-caption ${
            checkResult.status === "error"
              ? "border-status-critical/50 bg-status-critical/10 text-status-critical"
              : "border-hairline bg-surface-canvas text-ink-secondary"
          }`}
        >
          {checkResult.message}
        </div>
      )}

      {installError && (
        <div className="px-3 py-2 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical">
          {installError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-tertiary">
        <span>
          Channel endpoint: {activeChannel === "nightly" ? "releases/download/nightly" : "releases/latest"}
        </span>
        {channelState?.lastCheckedAt && (
          <span>Last checked: {new Date(channelState.lastCheckedAt).toLocaleString()}</span>
        )}
      </div>
    </section>
  );
}
