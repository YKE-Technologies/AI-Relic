import { useCallback, useEffect, useState } from "react";
import { FolderOpen, RefreshCw } from "lucide-react";
import {
  getLocalDirectoriesStatus,
  openLocalDirectory,
  type LocalDirectoryStatus,
} from "../../lib/ipc";

/**
 * Plan 92 Pillar 10 — Local Directories & Storage status with 1-click Open Folder.
 */
export function LocalDirectoriesPanel() {
  const [dirs, setDirs] = useState<LocalDirectoryStatus[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getLocalDirectoriesStatus();
      setDirs(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (dirs.length === 0 && !loading) return null;

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
            Local Directories &amp; Storage
          </h3>
          <p className="text-caption font-sans text-ink-secondary">
            Direct access to local Elite journals, F10 screenshots, sound packs, and YKE Network data.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="px-2.5 py-1 text-micro uppercase border border-hairline bg-surface-canvas hover:border-accent text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="divide-y divide-hairline border border-hairline bg-surface-canvas">
        {dirs.map((d) => (
          <div
            key={d.key}
            className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-ink font-medium">{d.label}</span>
                <span
                  className={`px-1.5 py-0.5 text-micro uppercase border ${
                    d.exists
                      ? "border-status-complete/45 text-status-complete"
                      : "border-hairline text-ink-tertiary"
                  }`}
                >
                  {d.exists ? `${d.fileCount} items` : "Not created yet"}
                </span>
              </div>
              <div className="text-micro text-ink-tertiary truncate">{d.path}</div>
            </div>
            <button
              type="button"
              onClick={() => void openLocalDirectory(d.path)}
              className="px-2.5 py-1 text-micro uppercase border border-hairline bg-surface-panel hover:border-accent text-ink inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <FolderOpen className="w-3 h-3 text-accent-hi" />
              <span>Open</span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
