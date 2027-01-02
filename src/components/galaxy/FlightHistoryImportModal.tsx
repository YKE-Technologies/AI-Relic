import { useState } from "react";
import { CheckCircle2, FolderArchive, ShieldCheck, Upload, X } from "lucide-react";
import {
  importFlightHistorySource,
  type FlightHistoryImportReport,
  type FlightHistorySourceKind,
} from "../../lib/ipc";

export interface FlightHistoryImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

const SOURCE_OPTIONS: Array<{
  id: FlightHistorySourceKind;
  label: string;
  hint: string;
}> = [
  {
    id: "archived_journals",
    label: "Archived Journal.*.log Folder",
    hint: "Directory containing pre-reinstall Elite Dangerous Journal.*.log files (richest metadata).",
  },
  {
    id: "edsm_json",
    label: "EDSM Flight Log JSON",
    hint: "Offline EDSM flight log export (.json). Never overwrites richer local journal coordinates.",
  },
  {
    id: "csv_flight_log",
    label: "EDDiscovery / Inara CSV",
    hint: "CSV flight log with StarSystem/System, Timestamp/Date, and optional X/Y/Z columns.",
  },
  {
    id: "visited_stars_txt",
    label: "VisitedStars / ImportStars.txt",
    hint: "Line-delimited star names. Resolves local DB first and queues unknown coords locally.",
  },
];

export function FlightHistoryImportModal({
  open,
  onClose,
  onImported,
}: FlightHistoryImportModalProps) {
  const [sourceKind, setSourceKind] = useState<FlightHistorySourceKind>("archived_journals");
  const [pathInput, setPathInput] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<FlightHistoryImportReport | null>(null);

  if (!open) return null;

  const activeMeta = SOURCE_OPTIONS.find((s) => s.id === sourceKind) ?? SOURCE_OPTIONS[0];

  const handleImport = async () => {
    if (!pathInput.trim()) return;
    setRunning(true);
    setError(null);
    setReport(null);
    try {
      const res = await importFlightHistorySource(sourceKind, pathInput.trim());
      setReport(res);
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-sm border border-relic-border bg-relic-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-relic-border px-4 py-3">
          <div className="flex items-center gap-2">
            <FolderArchive className="h-4 w-4 text-relic-accent" />
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-relic-text">
              Inbound Flight History Importer
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-relic-text-muted hover:text-relic-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div className="flex items-center gap-2 rounded-sm border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-mono text-caption text-emerald-300">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              Strictly one-way local ingest. Zero outbound telemetry; personal jump trails remain 100% on-device.
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {SOURCE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSourceKind(opt.id)}
                className={`rounded-sm border px-2.5 py-2 text-left font-mono text-caption transition-colors ${
                  sourceKind === opt.id
                    ? "border-relic-accent bg-relic-accent/15 text-relic-text"
                    : "border-relic-border bg-relic-void/50 text-relic-text-dim hover:text-relic-text"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="font-mono text-caption text-relic-text-muted">
            {activeMeta.hint}
          </div>

          <div>
            <label className="mb-1 block font-mono text-micro uppercase tracking-wider text-relic-text-muted">
              Local File or Folder Path
            </label>
            <input
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder={
                sourceKind === "archived_journals"
                  ? "D:\\Backups\\EliteDangerous\\Journals"
                  : "D:\\Exports\\edsm-flight-log.json"
              }
              className="w-full rounded-sm border border-relic-border bg-relic-void px-3 py-2 font-mono text-xs text-relic-text outline-none focus:border-relic-accent"
            />
          </div>

          {error && (
            <div className="rounded-sm border border-red-500/40 bg-red-500/10 px-3 py-2 font-mono text-caption text-red-300">
              {error}
            </div>
          )}

          {report && (
            <div className="rounded-sm border border-relic-accent/40 bg-relic-accent/10 p-3 font-mono text-caption text-relic-text">
              <div className="mb-1 flex items-center gap-1.5 text-relic-accent">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Import Complete ({report.sourceKind})
              </div>
              <div className="grid grid-cols-2 gap-1 text-micro text-relic-text-dim">
                <div>Systems updated: {report.systemsAddedOrUpdated}</div>
                <div>Jumps added: {report.jumpsAdded}</div>
                <div>Queued for hydration: {report.queuedForHydration}</div>
                <div>Higher provenance kept: {report.skippedLowerProvenance}</div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm border border-relic-border px-3 py-1.5 font-mono text-caption text-relic-text-dim hover:text-relic-text"
            >
              Close
            </button>
            <button
              type="button"
              disabled={running || !pathInput.trim()}
              onClick={() => void handleImport()}
              className="flex items-center gap-1.5 rounded-sm border border-relic-accent bg-relic-accent/20 px-3 py-1.5 font-mono text-caption text-relic-text hover:bg-relic-accent/30 disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5" />
              {running ? "Importing..." : "Run Local Import"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
