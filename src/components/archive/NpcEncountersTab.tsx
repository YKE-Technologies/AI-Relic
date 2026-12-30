import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, Radar, RefreshCw, Search, Users } from "lucide-react";
import {
  getNpcDossier,
  getNpcRegistryPrefs,
  listNpcEncounters,
  listRecentNpcEncounters,
  setNpcRegistryPrefs,
  subscribeJournalPushEvents,
  syncNpcEncounters,
} from "../../lib/ipc";
import type {
  NpcDossier,
  NpcEncounter,
  NpcRegistryPrefs,
} from "../../lib/types";

type RegistryView = "registry" | "recent";
type Scope = "mine" | "global";

function formatTime(iso: string | null | undefined, utc: boolean): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  if (utc) {
    return d.toISOString().slice(0, 19).replace("T", " ") + " UTC";
  }
  const zone =
    Intl.DateTimeFormat().resolvedOptions().timeZone ?? "local";
  return (
    d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }) + " (" + zone + ")"
  );
}

function place(e: NpcEncounter): string {
  const parts = [e.systemName ?? "Unknown system"];
  if (e.bodyName && e.bodyName !== e.systemName) parts.push(e.bodyName);
  if (e.stationName) parts.push(e.stationName);
  return parts.join(" / ");
}

function sharingLabel(prefs: NpcRegistryPrefs | null): string {
  if (!prefs) return "";
  if (prefs.localOnlyMode) return "Hard Local-Only Mode: nothing uploaded";
  return prefs.share ? "Sharing on" : "Local only";
}

export function NpcKillerBadge({
  count,
  timestamps,
  utc = false,
  className = "",
}: {
  count?: number | null;
  timestamps?: string[] | null;
  utc?: boolean;
  className?: string;
}) {
  if (!count || count <= 0) return null;
  const formatted = (timestamps ?? [])
    .map((ts) => formatTime(ts, utc))
    .join(", ");
  return (
    <span
      data-testid="npc-killer-badge"
      title={formatted ? "Killed you at: " + formatted : undefined}
      className={
        "inline-flex items-center px-1.5 py-0.5 border border-status-warning/50 bg-status-warning/15 text-status-warning text-micro font-mono-tabular uppercase tracking-[0.08em] " +
        className
      }
    >
      Killed you ×{count}
    </span>
  );
}

export function NpcDossierKillerSummary({
  count,
  timestamps,
  utc = false,
}: {
  count?: number | null;
  timestamps?: string[] | null;
  utc?: boolean;
}) {
  if (!count || count <= 0) return null;
  const list = timestamps ?? [];
  return (
    <div
      data-testid="npc-dossier-killer-summary"
      className="border border-status-warning/40 bg-status-warning/10 p-2 space-y-1 text-micro"
    >
      <div>
        <NpcKillerBadge count={count} timestamps={list} utc={utc} />
      </div>
      {list.length > 0 && (
        <ul className="space-y-0.5 text-status-warning">
          {list.map((ts, idx) => (
            <li key={ts + "-" + idx}>{formatTime(ts, utc)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function NpcEncountersTab() {
  const [view, setView] = useState<RegistryView>("registry");
  const [scope, setScope] = useState<Scope>("mine");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<NpcEncounter[]>([]);
  const [recent, setRecent] = useState<NpcEncounter[]>([]);
  const [dossier, setDossier] = useState<NpcDossier | null>(null);
  const [prefs, setPrefs] = useState<NpcRegistryPrefs | null>(null);
  const [utc, setUtc] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [list, feed, p] = await Promise.all([
        listNpcEncounters({ query: query.trim() || null }, scope, 500, 0),
        listRecentNpcEncounters(40),
        getNpcRegistryPrefs(),
      ]);
      setRows(list);
      setRecent(feed);
      setPrefs(p);
      setError(null);
    } catch (e) {
      setError("Couldn't load NPC encounters: " + String(e));
    } finally {
      setLoading(false);
    }
  }, [query, scope]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void refresh();
    }, 120);
    return () => window.clearTimeout(t);
  }, [refresh]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void subscribeJournalPushEvents(() => {
      void refresh();
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch((err) => {
        if (!cancelled) {
          setError("Couldn't subscribe to journal updates: " + String(err));
        }
      });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [refresh]);

  const openDossier = async (e: NpcEncounter) => {
    try {
      const d = await getNpcDossier(e.npcKey || e.npcName);
      setDossier(d);
      setError(null);
    } catch (err) {
      setError("Couldn't load NPC dossier: " + String(err));
    }
  };

  const toggleShare = async () => {
    if (!prefs) return;
    try {
      const next = await setNpcRegistryPrefs(!prefs.share, null, null);
      setPrefs(next);
    } catch (e) {
      setError(String(e));
    }
  };

  const toggleRoles = async () => {
    if (!prefs) return;
    try {
      const next = await setNpcRegistryPrefs(null, !prefs.includeRoleNpcs, null);
      setPrefs(next);
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  };

  const runSync = async () => {
    try {
      const res = await syncNpcEncounters(true);
      setSyncNote(
        res.message + " · uploaded " + res.uploaded + " · pulled " + res.pulled
      );
      setPrefs(res.prefs);
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  };

  const distinctNpcs = useMemo(
    () => new Set(rows.map((r) => r.npcName.toLowerCase())).size,
    [rows]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Radar className="w-4 h-4 text-accent-hi shrink-0" />
              <span>NPC Encounters</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {rows.length} sightings / {distinctNpcs} NPCs
              </span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              NPC ships scanned by commanders: who met which NPC, when, and where. Player CMDRs are never recorded.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro uppercase">
            <span
              className={
                "px-2 py-1 border " +
                (prefs?.localOnlyMode
                  ? "border-status-active/50 text-status-active bg-status-active/12"
                  : prefs?.share
                    ? "border-status-complete/50 text-status-complete bg-status-complete/12"
                    : "border-hairline text-ink-secondary bg-surface-canvas")
              }
            >
              {sharingLabel(prefs)}
            </span>
            <button
              type="button"
              onClick={() => void toggleShare()}
              disabled={!prefs}
              className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
            >
              {prefs?.share ? "Turn sharing off" : "Share my sightings"}
            </button>
            <button
              type="button"
              onClick={() => void toggleRoles()}
              disabled={!prefs}
              className={
                "px-2 py-1 border cursor-pointer " +
                (prefs?.includeRoleNpcs
                  ? "border-accent/50 bg-accent/20 text-ink"
                  : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink")
              }
            >
              Role NPCs {prefs?.includeRoleNpcs ? "on" : "off"}
            </button>
            <button
              type="button"
              onClick={() => void runSync()}
              className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Sync
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro uppercase">
          <div className="inline-flex border border-hairline">
            {(
              [
                ["registry", "Registry"],
                ["recent", "Recent feed"],
              ] as const
            ).map(([id, label], idx) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={
                  "px-2.5 py-1 cursor-pointer " +
                  (idx > 0 ? "border-l border-hairline " : "") +
                  (view === id
                    ? "bg-accent/20 text-ink"
                    : "bg-surface-canvas text-ink-secondary hover:text-ink")
                }
              >
                {label}
              </button>
            ))}
          </div>
          {view === "registry" && (
            <div className="inline-flex border border-hairline">
              {(
                [
                  ["mine", "Mine"],
                  ["global", "Global"],
                ] as const
              ).map(([id, label], idx) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScope(id)}
                  className={
                    "px-2.5 py-1 cursor-pointer " +
                    (idx > 0 ? "border-l border-hairline " : "") +
                    (scope === id
                      ? "bg-accent/20 text-ink"
                      : "bg-surface-canvas text-ink-secondary hover:text-ink")
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search NPC, commander, system, faction, ship..."
              className="w-64 sm:w-80 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs normal-case text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
          </div>
          <button
            type="button"
            onClick={() => setUtc((v) => !v)}
            className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer inline-flex items-center gap-1"
          >
            <Clock className="w-3 h-3" /> {utc ? "UTC" : "Local time"}
          </button>
          {loading && <span className="text-ink-tertiary">Loading…</span>}
        </div>
        {(error || syncNote) && (
          <div className="text-caption font-mono-tabular" role={error ? "alert" : undefined}>
            {error && <span className="text-status-warning">{error}</span>}
            {!error && syncNote && <span className="text-ink-secondary">{syncNote}</span>}
          </div>
        )}
      </header>

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 overflow-auto">
          {view === "registry" ? (
            <table className="w-full text-left text-caption font-mono-tabular">
              <thead className="sticky top-0 bg-surface-inset text-micro uppercase tracking-[0.14em] text-ink-tertiary">
                <tr>
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">NPC</th>
                  <th className="px-3 py-2">Rank</th>
                  <th className="px-3 py-2">Ship</th>
                  <th className="px-3 py-2">Faction</th>
                  <th className="px-3 py-2">Legal</th>
                  <th className="px-3 py-2 text-right">Bounty</th>
                  <th className="px-3 py-2">Commander</th>
                  <th className="px-3 py-2">System / body / station</th>
                  <th className="px-3 py-2 text-right">Scans</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr
                    key={e.encounterId}
                    className="border-t border-hairline hover:bg-surface-panel"
                  >
                    <td className="px-3 py-1.5 text-ink-secondary whitespace-nowrap">
                      {formatTime(e.firstSeenAt, utc)}
                    </td>
                    <td className="px-3 py-1.5">
                      <button
                        type="button"
                        onClick={() => void openDossier(e)}
                        className="text-accent-hi hover:underline cursor-pointer"
                      >
                        {e.npcName}
                      </button>
                      {e.npcKind === "role_npc" && (
                        <span className="ml-1.5 text-micro uppercase text-ink-tertiary">role</span>
                      )}
                      <NpcKillerBadge
                        count={e.killedCommanderCount}
                        timestamps={e.killedCommanderAt}
                        utc={utc}
                        className="ml-1.5"
                      />
                    </td>
                    <td className="px-3 py-1.5 text-ink">{e.pilotRank ?? "—"}</td>
                    <td className="px-3 py-1.5 text-ink">{e.shipLocalised ?? e.ship ?? "—"}</td>
                    <td className="px-3 py-1.5 text-ink">{e.faction ?? "—"}</td>
                    <td className="px-3 py-1.5 text-ink">{e.legalStatus ?? "—"}</td>
                    <td className="px-3 py-1.5 text-right text-ink">
                      {e.bounty > 0 ? e.bounty.toLocaleString() : "—"}
                    </td>
                    <td className="px-3 py-1.5 text-ink">CMDR {e.observerCmdr}</td>
                    <td className="px-3 py-1.5 text-ink">{place(e)}</td>
                    <td className="px-3 py-1.5 text-right text-ink-secondary">{e.scanCount}</td>
                  </tr>
                ))}
                {rows.length === 0 && !loading && !error && (
                  <tr>
                    <td colSpan={10} className="px-3 py-6 text-center text-ink-tertiary">
                      No NPC encounters recorded yet. Scan an NPC ship to stage 3 and it appears here.
                    </td>
                  </tr>
                )}
                {rows.length === 0 && !loading && error && (
                  <tr>
                    <td colSpan={10} className="px-3 py-6 text-center text-status-warning" role="alert">
                      {error}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <ul className="divide-y divide-hairline">
              {recent.map((e) => (
                <li key={e.encounterId} className="px-5 py-2.5 text-caption font-mono-tabular">
                  <div className="text-ink">
                    CMDR {e.observerCmdr} met{" "}
                    <button
                      type="button"
                      onClick={() => void openDossier(e)}
                      className="text-accent-hi hover:underline cursor-pointer"
                    >
                      {e.npcName}
                    </button>
                    <NpcKillerBadge
                      count={e.killedCommanderCount}
                      timestamps={e.killedCommanderAt}
                      utc={utc}
                      className="ml-1.5"
                    />{" "}
                    · {formatTime(e.firstSeenAt, utc)} · {place(e)}
                  </div>
                  <div className="text-ink-tertiary mt-0.5">
                    {[e.pilotRank, e.shipLocalised ?? e.ship, e.faction, e.legalStatus]
                      .filter(Boolean)
                      .join(" · ")}
                    {e.outcome === "killed" ? " · killed" : ""}
                    {e.source === "global_ytec" ? " · shared" : ""}
                  </div>
                </li>
              ))}
              {recent.length === 0 && !loading && !error && (
                <li className="px-5 py-6 text-center text-ink-tertiary text-caption font-mono-tabular">
                  No recent NPC encounters.
                </li>
              )}
              {recent.length === 0 && !loading && error && (
                <li className="px-5 py-6 text-center text-status-warning text-caption font-mono-tabular" role="alert">
                  {error}
                </li>
              )}
            </ul>
          )}
        </div>

        {dossier && (
          <aside className="w-[340px] shrink-0 border-l border-hairline bg-surface-inset overflow-auto p-4 space-y-3 font-mono-tabular">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-micro uppercase tracking-[0.14em] text-status-complete flex items-center gap-1.5">
                  <Users className="w-3 h-3" /> NPC dossier
                </div>
                <div className="text-sm text-ink mt-1">{dossier.npcName}</div>
              </div>
              <button
                type="button"
                onClick={() => setDossier(null)}
                className="text-micro uppercase text-ink-secondary hover:text-ink cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-micro uppercase text-ink-secondary">
              <div className="border border-hairline bg-surface-canvas p-2">
                <div>Sightings</div>
                <div className="text-ink text-sm">{dossier.sightings}</div>
              </div>
              <div className="border border-hairline bg-surface-canvas p-2">
                <div>Commanders</div>
                <div className="text-ink text-sm">{dossier.distinctCommanders}</div>
              </div>
              <div className="border border-hairline bg-surface-canvas p-2">
                <div>Systems</div>
                <div className="text-ink text-sm">{dossier.distinctSystems}</div>
              </div>
            </div>
            <NpcDossierKillerSummary
              count={dossier.killedCommanderCount}
              timestamps={dossier.killedCommanderAt}
              utc={utc}
            />
            <div className="text-micro text-ink-secondary space-y-0.5">
              <div>First seen: {formatTime(dossier.firstSeenAt, utc)}</div>
              <div>Last seen: {formatTime(dossier.lastSeenAt, utc)}</div>
              {dossier.ships.length > 0 && <div>Ships: {dossier.ships.join(", ")}</div>}
              {dossier.factions.length > 0 && <div>Factions: {dossier.factions.join(", ")}</div>}
              <div className="text-ink-tertiary pt-1">
                Attacker identity is not recorded by UnderAttack events.
              </div>
            </div>
            <ol className="space-y-2">
              {dossier.timeline.map((e) => (
                <li key={e.encounterId} className="border-l-2 border-accent/50 pl-2.5 text-caption">
                  <div className="text-ink">
                    CMDR {e.observerCmdr} met {e.npcName}
                  </div>
                  <div className="text-ink-secondary">
                    {formatTime(e.firstSeenAt, utc)} · {place(e)}
                  </div>
                  <div className="text-ink-tertiary">
                    {[e.pilotRank, e.shipLocalised ?? e.ship, e.faction]
                      .filter(Boolean)
                      .join(" · ")}
                    {e.scanCount > 1 ? " · " + e.scanCount + " scans" : ""}
                    {e.outcome === "killed"
                      ? " · killed" + (e.bountyReward ? " (" + e.bountyReward.toLocaleString() + " CR)" : "")
                      : ""}
                  </div>
                  {e.commsLines.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-ink-secondary italic">
                      {e.commsLines.map((line, i) => (
                        <li key={i}>“{line}”</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>
    </div>
  );
}
