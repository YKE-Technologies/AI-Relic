import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Database,
  FolderOpen,
  RefreshCw,
  Terminal,
} from "lucide-react";
import {
  getDiagnosticsSummary,
  openLogsFolder,
  type DiagnosticsSummary,
} from "../../lib/ipc";
import {
  getRecentDiagnosticErrors,
  logSilentError,
} from "../../lib/diagnostics/errorReporter";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DiagnosticsPanel() {
  const [summary, setSummary] = useState<DiagnosticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [logView, setLogView] = useState<"app" | "boot" | "crash">("app");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getDiagnosticsSummary();
      setSummary(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      logSilentError("diagnostics.load", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCopyBundle = async () => {
    if (!summary) return;
    const uiErrors = getRecentDiagnosticErrors();
    const lines = [
      `=== YKE Network Sanitized Diagnostic Bundle (v${summary.appVersion}) ===`,
      `Captured: ${new Date().toISOString()}`,
      `Logs Dir: ${summary.logsDir}`,
      `DB: ${formatBytes(summary.dbSizeBytes)} | WAL: ${formatBytes(summary.walSizeBytes)} | SHM: ${formatBytes(summary.shmSizeBytes)}`,
      "",
      "--- Backfill Flags ---",
      ...summary.backfillFlags.map((f) => `  ${f.key}: ${f.done ? "done" : "pending"}`),
      "",
      "--- Table Counts ---",
      ...summary.tableCounts.map((t) => `  ${t.table}: ${t.count}`),
      "",
      "--- Boot Stages ---",
      ...summary.bootStages.map((s) => `  [+${String(s.elapsedMs).padStart(5, " ")} ms] ${s.stage}`),
      "",
      "--- Network Etiquette (Session) ---",
      ...((summary.networkEtiquette ?? []).length === 0
        ? ["  (no outbound requests recorded this session)"]
        : (summary.networkEtiquette ?? []).map(
            (n) =>
              `  ${n.host} [${n.category}]: req=${n.requests} ok=${n.ok2xx} cacheSkips=${n.cacheHits} 429=${n.rateLimited429} 5xx=${n.serverErrors5xx} err=${n.networkErrors}${n.cooldownRemainingSecs > 0 ? ` cooldown=${n.cooldownRemainingSecs}s` : ""}`
          )),
      "",
      "--- Recent UI Errors ---",
      ...(uiErrors.length === 0
        ? ["  (none)"]
        : uiErrors.slice(0, 15).map((e) => `  [${e.timestamp}] [${e.source}] ${e.title}: ${e.message}`)),
      "",
      "--- app.log (tail) ---",
      ...summary.appLogTail.slice(-60),
    ];
    if (summary.crashLogPresent && summary.crashLogTail.length > 0) {
      lines.push("", "--- crash.log (tail) ---", ...summary.crashLogTail);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      logSilentError("diagnostics.copy", e);
    }
  };

  const handleOpenFolder = async () => {
    try {
      await openLogsFolder();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const uiErrors = getRecentDiagnosticErrors();
  const activeLines =
    logView === "boot"
      ? summary?.bootLogTail ?? []
      : logView === "crash"
        ? summary?.crashLogTail ?? []
        : summary?.appLogTail ?? [];

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-4 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <Activity className="w-4 h-4 text-accent" />
          <span>Local Diagnostics &amp; Logs</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-caption">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="px-2.5 py-1 border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyBundle()}
            disabled={!summary}
            className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-40"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-status-complete" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy Sanitized Bundle</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleOpenFolder()}
            className="px-2.5 py-1 border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 uppercase cursor-pointer"
          >
            <FolderOpen className="w-3 h-3" />
            <span>Open Logs Folder</span>
          </button>
        </div>
      </div>

      <p className="text-caption font-sans text-ink-secondary">
        100% local rotating logs (5 MB × 5 files max) stored in{" "}
        <span className="font-mono-tabular text-ink">{summary?.logsDir ?? "%APPDATA%/YTEC/YKE-Network/logs"}</span>.
        Tokens and user home paths are redacted automatically. Nothing is uploaded.
      </p>

      {error && (
        <div className="p-2.5 border border-status-critical/60 bg-status-critical/10 text-caption text-status-critical">
          {error}
        </div>
      )}

      {summary?.crashLogPresent && (
        <div className="p-2.5 border border-status-active/60 bg-status-active/10 text-caption text-status-active flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>A previous Rust crash report was recorded in logs/crash.log.</span>
          </span>
          <button
            type="button"
            onClick={() => setLogView("crash")}
            className="px-2 py-0.5 border border-status-active/60 uppercase text-micro cursor-pointer"
          >
            View Crash Log
          </button>
        </div>
      )}

      {summary && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-caption">
            <div className="p-2.5 bg-surface-inset border border-hairline">
              <div className="text-ink-muted uppercase text-micro">Version</div>
              <div className="text-ink font-semibold mt-0.5">v{summary.appVersion}</div>
            </div>
            <div className="p-2.5 bg-surface-inset border border-hairline">
              <div className="text-ink-muted uppercase text-micro">SQLite DB</div>
              <div className="text-ink font-semibold mt-0.5">{formatBytes(summary.dbSizeBytes)}</div>
            </div>
            <div className="p-2.5 bg-surface-inset border border-hairline">
              <div className="text-ink-muted uppercase text-micro">WAL Size</div>
              <div className="text-ink font-semibold mt-0.5">{formatBytes(summary.walSizeBytes)}</div>
            </div>
            <div className="p-2.5 bg-surface-inset border border-hairline">
              <div className="text-ink-muted uppercase text-micro">Backfills</div>
              <div className="text-ink font-semibold mt-0.5">
                {summary.backfillFlags.filter((f) => f.done).length}/{summary.backfillFlags.length} done
              </div>
            </div>
          </div>

          {/* Boot Stage Waterfall */}
          {summary.bootStages.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-caption uppercase tracking-[0.12em] text-ink-secondary">
                Boot Timing Waterfall
              </div>
              <div className="bg-surface-inset border border-hairline p-2.5 space-y-1 max-h-40 overflow-y-auto text-caption">
                {summary.bootStages.map((s, idx) => (
                  <div key={idx} className="flex items-center gap-3">
                    <span className="text-accent-hi w-20 shrink-0 text-right tabular-nums">
                      +{s.elapsedMs} ms
                    </span>
                    <span className="text-ink truncate">{s.stage}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Network Etiquette & Session Traffic */}
          <div className="space-y-1.5">
            <div className="text-caption uppercase tracking-[0.12em] text-ink-secondary">
              Network Etiquette &amp; Session Traffic
            </div>
            {(summary.networkEtiquette ?? []).length === 0 ? (
              <div className="bg-surface-inset border border-hairline px-2.5 py-2 text-caption text-ink-muted">
                No outbound requests recorded yet in this session.
              </div>
            ) : (
              <div className="bg-surface-inset border border-hairline divide-y divide-hairline/60 text-caption">
                {(summary.networkEtiquette ?? []).map((n) => (
                  <div
                    key={n.host}
                    className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-ink font-semibold truncate">{n.host}</span>
                      <span className="text-micro uppercase text-ink-muted">
                        {n.category}
                      </span>
                      {n.cooldownRemainingSecs > 0 && (
                        <span className="px-1.5 py-0.25 border border-status-warning/50 text-status-warning text-micro uppercase">
                          Cooldown {n.cooldownRemainingSecs}s
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-micro text-ink-secondary tabular-nums">
                      <span>{n.requests} req</span>
                      <span className="text-status-complete">{n.cacheHits} skipped</span>
                      {n.rateLimited429 > 0 && (
                        <span className="text-status-warning">{n.rateLimited429} 429</span>
                      )}
                      {(n.serverErrors5xx > 0 || n.networkErrors > 0) && (
                        <span className="text-status-critical">
                          {n.serverErrors5xx + n.networkErrors} err
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* SQLite Table Counts */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-caption uppercase tracking-[0.12em] text-ink-secondary">
              <Database className="w-3.5 h-3.5 text-ink-muted" />
              <span>SQLite Table Row Counts</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-caption">
              {summary.tableCounts.map((t) => (
                <div
                  key={t.table}
                  className="px-2.5 py-1.5 bg-surface-inset border border-hairline flex items-center justify-between gap-2"
                >
                  <span className="text-ink-secondary truncate">{t.table}</span>
                  <span className="text-ink tabular-nums">{t.count.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Log Viewer */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-caption uppercase tracking-[0.12em] text-ink-secondary">
                <Terminal className="w-3.5 h-3.5 text-ink-muted" />
                <span>Log Tail</span>
              </div>
              <div className="flex items-center gap-1 text-micro uppercase">
                {(["app", "boot", "crash"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setLogView(tab)}
                    className={`px-2 py-0.5 border cursor-pointer ${
                      logView === tab
                        ? "border-accent/60 bg-accent/15 text-accent-hi"
                        : "border-hairline bg-surface-inset text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {tab === "app" ? "app.log" : tab === "boot" ? "boot.log" : "crash.log"}
                  </button>
                ))}
              </div>
            </div>
            <pre className="bg-surface-inset border border-hairline p-2.5 text-micro text-ink-secondary max-h-60 overflow-auto whitespace-pre-wrap break-all leading-relaxed">
              {activeLines.length > 0 ? activeLines.join("\n") : "(no log entries yet)"}
            </pre>
          </div>

          {uiErrors.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-caption uppercase tracking-[0.12em] text-ink-secondary">
                Session UI Errors ({uiErrors.length})
              </div>
              <div className="bg-surface-inset border border-hairline p-2.5 space-y-1.5 max-h-40 overflow-y-auto text-caption">
                {uiErrors.map((e) => (
                  <div key={e.id} className="border-b border-hairline/40 pb-1 last:border-b-0">
                    <div className="text-status-critical">
                      [{e.source}] {e.title}: {e.message}
                    </div>
                    <div className="text-micro text-ink-muted">
                      {e.timestamp} · view={e.activeView}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
