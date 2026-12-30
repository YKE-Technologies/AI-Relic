/**
 * Plan 87 M87.2 — Commander Flight Logs, Shared Stories & YTEC Chronicle.
 *
 * Gives pilots an authentic captain's logbook and squadron narrative feed:
 * - Auto-prefills live system, ship, and commander callsign from journals.
 * - Links entries to active Squadron Initiatives and local F10 screenshots.
 * - Renders narrative prose in Plan 85's humanist `.relic-prose` channel.
 * - Keeps squadron sharing strictly opt-in per entry (private by default).
 */

import { useMemo, useState } from "react";
import {
  BookOpen,
  Eye,
  EyeOff,
  MapPin,
  Pin,
  Plus,
  Search,
  Send,
  Ship,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  createFlightLogEntry,
  deleteFlightLogEntry,
  updateFlightLogEntry,
} from "../../lib/ipc";
import {
  CORPORATE_DIVISIONS,
  resolveDivisionSpec,
  type CorporateDivisionId,
} from "../../lib/social/corporateDivisions";
import { shareOpsCardToComms } from "../../lib/comms/shareCard";
import type { FlightLogEntry, SquadronInitiative } from "../../lib/types";

const ENTRY_KIND_LABELS: Record<string, string> = {
  flight_log: "Flight Log",
  story: "Shared Story",
  dispatch: "Corporate Dispatch",
  expedition: "Expedition Note",
};

function formatLogStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FlightChroniclePanel({
  logs,
  initiatives,
  cmdrName,
  defaultSystem,
  defaultShip,
  initialInitiativeId,
  onReload,
}: {
  logs: FlightLogEntry[];
  initiatives: SquadronInitiative[];
  cmdrName: string;
  defaultSystem: string;
  defaultShip: string | null;
  initialInitiativeId?: string | null;
  onReload: () => Promise<void>;
}) {
  const [composerOpen, setComposerOpen] = useState(Boolean(initialInitiativeId));
  const [entryKind, setEntryKind] = useState("flight_log");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [division, setDivision] = useState<CorporateDivisionId>("astrometry");
  const [systemName, setSystemName] = useState(defaultSystem);
  const [bodyName, setBodyName] = useState("");
  const [shipName, setShipName] = useState(defaultShip ?? "");
  const [tagsRaw, setTagsRaw] = useState("");
  const [initiativeId, setInitiativeId] = useState(initialInitiativeId ?? "");
  const [pinned, setPinned] = useState(false);
  const [squadronShared, setSquadronShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [kindFilter, setKindFilter] = useState<string>("all");
  const [divisionFilter, setDivisionFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

  const initiativeById = useMemo(
    () => new Map(initiatives.map((i) => [i.id, i])),
    [initiatives]
  );

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (kindFilter !== "all" && entry.entryKind !== kindFilter) return false;
      if (divisionFilter !== "all" && entry.division !== divisionFilter) return false;
      if (!q) return true;
      const hay = [
        entry.title,
        entry.body,
        entry.cmdrName,
        entry.systemName ?? "",
        entry.shipName ?? "",
        ...entry.tags,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [logs, kindFilter, divisionFilter, query]);

  const handlePublish = async () => {
    if (!title.trim() || !body.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const tags = tagsRaw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await createFlightLogEntry({
        entryKind,
        title: title.trim(),
        body: body.trim(),
        cmdrName,
        division,
        systemName: systemName.trim() || null,
        bodyName: bodyName.trim() || null,
        shipName: shipName.trim() || null,
        tags,
        initiativeId: initiativeId || null,
        pinned,
        squadronShared,
      });
      setTitle("");
      setBody("");
      setBodyName("");
      setTagsRaw("");
      setPinned(false);
      setComposerOpen(false);
      setNotice("Entry recorded in YTEC Flight Chronicle.");
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePin = async (entry: FlightLogEntry) => {
    try {
      await updateFlightLogEntry({ id: entry.id, pinned: !entry.pinned });
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleToggleShare = async (entry: FlightLogEntry) => {
    try {
      await updateFlightLogEntry({
        id: entry.id,
        squadronShared: !entry.squadronShared,
      });
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDispatchToComms = (entry: FlightLogEntry) => {
    const loc = entry.systemName ? ` [${entry.systemName}]` : "";
    const excerpt =
      entry.body.length > 220 ? `${entry.body.slice(0, 217)}...` : entry.body;
    void shareOpsCardToComms({
      roomId: "channel:colony-ops",
      tag: ENTRY_KIND_LABELS[entry.entryKind] ?? "LOG",
      title: `${entry.title}${loc}`,
      summary: `CMDR ${entry.cmdrName}: ${excerpt}`,
      jumpView: "squadron",
    });
    setNotice(`Dispatched "${entry.title}" to #colony-ops.`);
  };

  return (
    <div className="space-y-4">
      {err && (
        <div className="p-2.5 border border-status-critical/55 bg-status-critical/10 text-caption font-mono-tabular text-status-warning">
          {err}
        </div>
      )}
      {notice && (
        <div className="p-2.5 border border-accent/45 bg-accent/10 text-caption font-mono-tabular text-accent-hi flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 font-mono-tabular">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-ink font-semibold">
            <BookOpen className="w-4 h-4 text-accent-hi" />
            <span>Commander Flight Logs &amp; YTEC Chronicle ({filteredLogs.length})</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setComposerOpen((v) => !v)}
          className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase inline-flex items-center gap-1.5 cursor-pointer"
        >
          {composerOpen ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
          <span>{composerOpen ? "Close Composer" : "New Flight Log"}</span>
        </button>
      </div>

      {/* Composer */}
      {composerOpen && (
        <div className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular text-caption">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="uppercase tracking-[0.14em] text-accent-hi">
              Captain&apos;s Log &amp; Roleplay Dispatch Composer
            </span>
            <span className="text-micro text-ink-tertiary">
              Author: CMDR {cmdrName}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <label className="space-y-1 md:col-span-2">
              <span className="text-micro text-ink-secondary uppercase">Headline</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Dawn over Evangelisti Reach — Final Steel Run"
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">Entry Kind</span>
              <select
                value={entryKind}
                onChange={(e) => setEntryKind(e.target.value)}
                className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              >
                {Object.entries(ENTRY_KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">Division</span>
              <select
                value={division}
                onChange={(e) => setDivision(e.target.value as CorporateDivisionId)}
                className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              >
                {CORPORATE_DIVISIONS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">System</span>
              <input
                type="text"
                value={systemName}
                onChange={(e) => setSystemName(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">Vessel</span>
              <input
                type="text"
                value={shipName}
                onChange={(e) => setShipName(e.target.value)}
                placeholder="e.g., Imperial Cutter"
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">Linked Initiative</span>
              <select
                value={initiativeId}
                onChange={(e) => setInitiativeId(e.target.value)}
                className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              >
                <option value="">Standalone entry</option>
                {initiatives.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.code} · {i.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">Body / Station (Optional)</span>
              <input
                type="text"
                value={bodyName}
                onChange={(e) => setBodyName(e.target.value)}
                placeholder="e.g., HIP 88323 A 1"
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">Tags (comma separated)</span>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="Two-Light Accord, XPA, Survey"
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
              />
            </label>
          </div>

          <textarea
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Record your flight log, encounter, expedition journal, or corporate dispatch..."
            className="w-full px-3 py-2 bg-surface-canvas border border-hairline text-ink relic-prose text-xs leading-relaxed focus:outline-none focus:border-accent"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-micro text-ink-secondary">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="accent-[var(--relic-accent)]"
                />
                <span>Pin to my Commander Dossier</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={squadronShared}
                  onChange={(e) => setSquadronShared(e.target.checked)}
                  className="accent-[var(--relic-accent)]"
                />
                <span>Mark ready for Squadron Chronicle sharing</span>
              </label>
            </div>
            <button
              type="button"
              disabled={busy || !title.trim() || !body.trim()}
              onClick={() => void handlePublish()}
              className="px-3.5 py-1.5 border border-accent bg-accent/20 text-accent-hi hover:bg-accent/30 text-micro uppercase cursor-pointer disabled:opacity-40"
            >
              Record Log Entry
            </button>
          </div>
        </div>
      )}

      {/* Search + Filters */}
      <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs by title, system, vessel, or tag..."
            className="w-full pl-8 pr-2.5 py-1.5 bg-surface-panel border border-hairline text-caption text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
          />
        </div>
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className="px-2 py-1.5 bg-surface-panel border border-hairline text-ink"
        >
          <option value="all">All Entry Kinds</option>
          {Object.entries(ENTRY_KIND_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={divisionFilter}
          onChange={(e) => setDivisionFilter(e.target.value)}
          className="px-2 py-1.5 bg-surface-panel border border-hairline text-ink"
        >
          <option value="all">All Divisions</option>
          {CORPORATE_DIVISIONS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.shortLabel}
            </option>
          ))}
        </select>
      </div>

      {/* Chronicle Feed */}
      {filteredLogs.length === 0 ? (
        <div className="relic-panel p-6 space-y-2 text-center">
          <BookOpen className="w-6 h-6 text-accent-hi/70 mx-auto" />
          <div className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
            Flight Chronicle Ready
          </div>
          <p className="text-xs font-sans text-ink-secondary max-w-lg mx-auto leading-relaxed">
            Record mission dispatches, colony milestones, and exploration stories tied directly to your active star system, ship, and YTEC Squadron Initiatives. Pinned logs appear automatically on your Commander Dossier.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredLogs.map((entry) => {
            const div = resolveDivisionSpec(entry.division);
            const linkedInit = entry.initiativeId
              ? initiativeById.get(entry.initiativeId)
              : null;
            return (
              <article
                key={entry.id}
                className={`relic-panel p-4 space-y-2.5 ${
                  entry.pinned ? "border-accent/50" : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2 font-mono-tabular">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`px-1.5 py-0.5 text-micro uppercase border ${div.badgeClass}`}>
                        {div.shortLabel}
                      </span>
                      <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary">
                        {ENTRY_KIND_LABELS[entry.entryKind] ?? entry.entryKind}
                      </span>
                      {linkedInit && (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-accent/40 bg-accent/10 text-accent-hi">
                          {linkedInit.code}
                        </span>
                      )}
                      {entry.pinned && (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-status-active/50 bg-status-active/12 text-status-active">
                          Pinned Dossier
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 text-micro uppercase border ${
                          entry.synced
                            ? "border-status-complete/50 bg-status-complete/12 text-status-complete"
                            : entry.squadronShared
                              ? "border-accent/50 bg-accent/12 text-accent-hi"
                              : "border-hairline bg-surface-canvas text-ink-tertiary"
                        }`}
                      >
                        {entry.synced
                          ? "Synced · YTEC"
                          : entry.squadronShared
                            ? "Pending Sync"
                            : "Private Local"}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-ink">
                      {entry.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTogglePin(entry)}
                      title={entry.pinned ? "Unpin from Commander Dossier" : "Pin to Commander Dossier"}
                      className={`p-1.5 border cursor-pointer ${
                        entry.pinned
                          ? "border-status-active/60 bg-status-active/15 text-status-active"
                          : "border-hairline bg-surface-canvas text-ink-tertiary hover:text-ink"
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleShare(entry)}
                      title={entry.squadronShared ? "Marked for Squadron sharing" : "Private local log"}
                      className={`p-1.5 border cursor-pointer ${
                        entry.squadronShared
                          ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                          : "border-hairline bg-surface-canvas text-ink-tertiary hover:text-ink"
                      }`}
                    >
                      {entry.squadronShared ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDispatchToComms(entry)}
                      title="Share dispatch to #colony-ops"
                      className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteFlightLogEntry(entry.id).then(onReload)}
                      title="Delete flight log entry"
                      className="p-1.5 border border-hairline bg-surface-canvas text-ink-tertiary hover:text-status-warning cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="relic-prose text-xs text-ink leading-relaxed whitespace-pre-wrap">
                  {entry.body}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline/70 text-micro font-mono-tabular text-ink-tertiary">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-ink-secondary">CMDR {entry.cmdrName}</span>
                    <span>{formatLogStamp(entry.loggedAt)}</span>
                    {entry.systemName && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-accent-hi" />
                        <span>
                          {entry.systemName}
                          {entry.bodyName ? ` · ${entry.bodyName}` : ""}
                        </span>
                      </span>
                    )}
                    {entry.shipName && (
                      <span className="inline-flex items-center gap-1">
                        <Ship className="w-3 h-3 text-accent-hi" />
                        <span>{entry.shipName}</span>
                      </span>
                    )}
                  </div>
                  {entry.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <Tag className="w-3 h-3 text-ink-muted" />
                      {entry.tags.map((t) => (
                        <span
                          key={t}
                          className="px-1.5 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
