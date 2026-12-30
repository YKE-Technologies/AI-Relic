import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Compass,
  Globe2,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import {
  getSquadronOverview,
  listYtecTerritory,
  syncYtecTerritory,
} from "../../lib/ipc";
import { shareOpsCardToComms } from "../../lib/comms/shareCard";
import type { SquadronOverview, YtecTerritorySystem } from "../../lib/types";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import { useAppStore } from "../../store/appStore";
import { DynamicSystemProbeDrawer } from "./DynamicSystemProbeDrawer";

type TerritoryFilter = "all" | "controlling" | "present" | "alerts";
type SortCol =
  | "name"
  | "status"
  | "influence"
  | "distance"
  | "state"
  | "controlling"
  | "population";

export function YtecTerritoryPanel() {
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const hipPos = useAppStore((s) => s.snapshot?.starPosLy ?? [0, 0, 0]);
  const [systems, setSystems] = useState<YtecTerritorySystem[]>([]);
  const [squadronOverview, setSquadronOverview] =
    useState<SquadronOverview | null>(null);
  const [factionFilter, setFactionFilter] = useState<string>("all");
  const [probingSystem, setProbingSystem] = useState<{
    name: string;
    address: number;
  } | null>(null);

  const distFromHip = (s: YtecTerritorySystem): number => {
    const dx = s.x - hipPos[0];
    const dy = s.y - hipPos[1];
    const dz = s.z - hipPos[2];
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  };
  const [filter, setFilter] = useState<TerritoryFilter>("all");
  const [query, setQuery] = useState("");
  const [sortCol, setSortCol] = useState<SortCol>("influence");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [syncing, setSyncing] = useState(false);

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir(
        col === "influence" || col === "population" || col === "status"
          ? "desc"
          : "asc"
      );
    }
  };
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [overviewLoadErr, setOverviewLoadErr] = useState<string | null>(null);

  useEffect(() => {
    void listYtecTerritory()
      .then((rows) => {
        setSystems(rows);
        setLoadErr(null);
      })
      .catch((err) => {
        logSilentError("territory:listYtecTerritory", err);
        setLoadErr("Couldn't load cached territory systems.");
      });
    void getSquadronOverview()
      .then((ov) => {
        setSquadronOverview(ov);
        setOverviewLoadErr(null);
      })
      .catch((err) => {
        logSilentError("territory:getSquadronOverview", err);
        setOverviewLoadErr("Couldn't load squadron faction metadata.");
      });
  }, []);

  const factionColorMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of squadronOverview?.factions ?? []) {
      m.set(f.factionName.toLowerCase(), f.accentHex);
    }
    return m;
  }, [squadronOverview]);

  const overseenFactionsPresent = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of systems) {
      const name = s.overseenFaction || "YKE Technologies";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [systems]);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    setStatusMsg(null);
    try {
      const updated = await syncYtecTerritory();
      setSystems(updated);
      setLoadErr(null);
      const facCount = (squadronOverview?.factions ?? []).filter(
        (f) => f.isActive
      ).length;
      setStatusMsg(
        `Synced ${updated.length} star systems across ${Math.max(1, facCount)} active overseen faction${facCount === 1 ? "" : "s"} from Spansh (read-only).`
      );
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  const counts = useMemo(() => {
    let ctrl = 0;
    let present = 0;
    let alerts = 0;
    for (const s of systems) {
      if (s.ytecControlling) ctrl++;
      else present++;
      if (s.conflictState || (s.ytecInfluence > 0 && s.ytecInfluence < 0.1)) {
        alerts++;
      }
    }
    return { total: systems.length, ctrl, present, alerts };
  }, [systems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = systems.filter((s) => {
      if (
        factionFilter !== "all" &&
        (s.overseenFaction || "YKE Technologies").toLowerCase() !==
          factionFilter.toLowerCase()
      ) {
        return false;
      }
      if (filter === "controlling" && !s.ytecControlling) return false;
      if (filter === "present" && s.ytecControlling) return false;
      if (
        filter === "alerts" &&
        !s.conflictState &&
        !(s.ytecInfluence > 0 && s.ytecInfluence < 0.1)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.controllingFaction.toLowerCase().includes(q) ||
        (s.overseenFaction || "").toLowerCase().includes(q) ||
        s.activeState.toLowerCase().includes(q)
      );
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      let cmp = 0;
      switch (sortCol) {
        case "name":
          cmp = a.name.localeCompare(b.name);
          break;
        case "status":
          cmp = Number(a.ytecControlling) - Number(b.ytecControlling);
          break;
        case "influence":
          cmp = a.ytecInfluence - b.ytecInfluence;
          break;
        case "distance":
          cmp = distFromHip(a) - distFromHip(b);
          break;
        case "state":
          cmp = (a.conflictState || a.activeState).localeCompare(
            b.conflictState || b.activeState
          );
          break;
        case "controlling":
          cmp = a.controllingFaction.localeCompare(b.controllingFaction);
          break;
        case "population":
          cmp = a.population - b.population;
          break;
      }
      return cmp !== 0 ? cmp * dir : a.name.localeCompare(b.name);
    });
  }, [systems, filter, factionFilter, query, sortCol, sortDir]);

  const SortIcon = ({ col }: { col: SortCol }) => {
    if (sortCol !== col) {
      return <ArrowUpDown className="w-3 h-3 text-ink-tertiary shrink-0" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-accent-hi shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-accent-hi shrink-0" />
    );
  };

  return (
    <div className="space-y-4 font-mono-tabular">
      {/* Header & Controls */}
      <div className="bg-surface-panel border border-hairline p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-[0.14em] text-ink flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-accent-hi" />
              <span>
                [{squadronOverview?.squadron.tag ?? "YTEC"}]{" "}
                {squadronOverview?.squadron.name ?? "YKE Technologies"} Multi-Faction Territory
              </span>
            </div>
            <p className="text-caption text-ink-secondary mt-0.5">
              Tier-1 BGS index across all active Squadron-overseen minor factions (one-way read-only Spansh sync). Click Probe on any system for live dynamic astrometry.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter system or state..."
                className="w-48 sm:w-60 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>

            <button
              type="button"
              disabled={syncing || localOnlyMode}
              onClick={() => void handleSync()}
              className="px-3 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing Spansh..." : "Sync Territory"}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-micro uppercase">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", `All (${counts.total})`],
                ["controlling", `Controlled (${counts.ctrl})`],
                ["present", `Present Only (${counts.present})`],
                ["alerts", `Conflicts / Low Inf (${counts.alerts})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`px-2.5 py-1 border cursor-pointer ${
                  filter === k
                    ? "border-accent bg-accent/18 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {statusMsg && (
            <span className="text-status-complete normal-case text-caption">
              {statusMsg}
            </span>
          )}
          {overviewLoadErr && (
            <span className="text-status-warning normal-case text-caption">
              {overviewLoadErr}
            </span>
          )}
        </div>

        {overseenFactionsPresent.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-micro border-t border-hairline pt-2.5">
            <span className="uppercase text-ink-tertiary mr-1">Overseen Faction:</span>
            <button
              type="button"
              onClick={() => setFactionFilter("all")}
              className={`px-2 py-0.5 border uppercase cursor-pointer ${
                factionFilter === "all"
                  ? "border-accent bg-accent/18 text-ink"
                  : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
              }`}
            >
              All ({systems.length})
            </button>
            {overseenFactionsPresent.map(([fname, cnt]) => {
              const hex = factionColorMap.get(fname.toLowerCase()) ?? "#4FB39A";
              const active = factionFilter.toLowerCase() === fname.toLowerCase();
              return (
                <button
                  key={fname}
                  type="button"
                  onClick={() => setFactionFilter(fname)}
                  className={`px-2 py-0.5 border inline-flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? "border-accent bg-accent/18 text-ink"
                      : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: hex }}
                  />
                  <span>
                    {fname} ({cnt})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Territory Table (sticky header inside bounded scroll container) */}
      <div className="bg-surface-panel border border-hairline max-h-[68vh] overflow-auto">
        {filtered.length === 0 ? (
          <div
            className={`p-6 text-xs ${loadErr && systems.length === 0 ? "text-status-warning" : "text-ink-secondary"}`}
          >
            {loadErr && systems.length === 0
              ? loadErr
              : systems.length === 0
                ? "No territory data cached yet. Click Sync Territory to pull all YKE Technologies systems from Spansh."
                : "No star systems match your current filter."}
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-caption">
            <thead className="sticky top-0 z-10 bg-surface-elevated text-ink-secondary uppercase text-micro tracking-wider border-b border-hairline select-none shadow-[0_1px_0_var(--border-hairline)]">
              <tr>
                {(
                  [
                    ["name", "System", "left"],
                    ["status", "Status", "left"],
                    ["influence", "Faction Inf", "right"],
                    ["distance", "Dist LY", "right"],
                    ["state", "Active State", "left"],
                    ["controlling", "Controlling Faction", "left"],
                    ["population", "Population", "right"],
                  ] as const
                ).map(([col, label, align]) => (
                  <th key={col} className="p-0">
                    <button
                      type="button"
                      onClick={() => toggleSort(col)}
                      className={`w-full py-2 px-3 inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-ink hover:bg-surface-elevated/70 cursor-pointer ${
                        align === "right" ? "justify-end" : "justify-start"
                      } ${sortCol === col ? "text-accent-hi" : ""}`}
                    >
                      <span>{label}</span>
                      <SortIcon col={col} />
                    </button>
                  </th>
                ))}
                <th className="py-2 px-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {filtered.map((s) => {
                const lowInf = s.ytecInfluence > 0 && s.ytecInfluence < 0.1;
                const infNum = Math.max(0, Math.min(100, s.ytecInfluence * 100));
                const infPct = infNum.toFixed(1);
                const distLy = distFromHip(s);
                const facName = s.overseenFaction || "YKE Technologies";
                const facHex =
                  factionColorMap.get(facName.toLowerCase()) ?? "#3B9EFF";
                const infBarColor = lowInf
                  ? "bg-status-critical"
                  : s.ytecControlling
                    ? "bg-status-complete"
                    : "bg-accent";
                return (
                  <tr
                    key={s.systemAddress}
                    className="hover:bg-surface-elevated/70 transition-colors"
                  >
                    <td className="py-2 px-3 font-medium text-ink">
                      <div>{s.name}</div>
                      <div className="flex items-center gap-1 text-micro text-ink-secondary mt-0.5">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: facHex }}
                        />
                        <span className="truncate max-w-[180px]">{facName}</span>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      {s.ytecControlling ? (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-status-complete/50 bg-status-complete/12 text-status-complete inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Controlled</span>
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-line-strong bg-surface-canvas text-ink-secondary">
                          Present
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <div
                        className={`font-semibold ${
                          lowInf
                            ? "text-status-warning"
                            : s.ytecControlling
                              ? "text-status-complete"
                              : "text-accent-hi"
                        }`}
                      >
                        {s.ytecInfluence > 0 ? `${infPct}%` : "--"}
                      </div>
                      {s.ytecInfluence > 0 && (
                        <div className="relative ml-auto mt-1 w-16 h-1 bg-surface-canvas border border-hairline/70 overflow-hidden">
                          <div
                            className={`h-full ${infBarColor}`}
                            style={{ width: `${Math.max(3, infNum)}%` }}
                          />
                          <div
                            className="pointer-events-none absolute top-0 bottom-0 w-px bg-ink/35"
                            style={{ left: "75%" }}
                          />
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right text-ink-secondary">
                      {distLy < 0.1 ? "0.0" : distLy.toFixed(1)}
                    </td>
                    <td className="py-2 px-3">
                      {s.conflictState ? (
                        <span className="px-1.5 py-0.5 border border-status-critical/50 bg-status-critical/12 text-status-warning text-micro uppercase inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{s.conflictState}</span>
                        </span>
                      ) : s.activeState && s.activeState !== "None" ? (
                        <span className="text-ink">{s.activeState}</span>
                      ) : (
                        <span className="text-ink-tertiary">Steady</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-ink-secondary truncate max-w-[220px]">
                      {s.controllingFaction || "--"}
                    </td>
                    <td className="py-2 px-3 text-right text-ink-secondary">
                      {s.population > 0 ? s.population.toLocaleString() : "--"}
                    </td>
                    <td className="py-2 px-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={localOnlyMode}
                          aria-label={`Probe ${s.name} live astrometry`}
                          title="Dynamically probe full system bodies, stations & factions (Spansh + Ardent)"
                          onClick={() =>
                            setProbingSystem({
                              name: s.name,
                              address: s.systemAddress,
                            })
                          }
                          className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-complete hover:border-status-complete/60 cursor-pointer transition-colors disabled:opacity-40"
                        >
                          <Compass className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Share ${s.name} to Comms`}
                          title="Share system BGS status to Comms #colony-ops"
                          onClick={() =>
                            void shareOpsCardToComms({
                              roomId: "channel:colony-ops",
                              tag: s.conflictState ? "BGS ALERT" : "TERRITORY",
                              title: `${s.name} (${distLy.toFixed(1)} LY from HIP 88323)`,
                              summary: `${facName} (${s.ytecControlling ? "Controlling" : "Present"}) · INF ${infPct}% · State: ${s.conflictState || s.activeState} · Ctrl: ${s.controllingFaction || "--"}`,
                              jumpView: "territory",
                            })
                          }
                          className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent cursor-pointer transition-colors"
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {probingSystem && (
        <DynamicSystemProbeDrawer
          systemName={probingSystem.name}
          systemAddress={probingSystem.address}
          onClose={() => setProbingSystem(null)}
        />
      )}
    </div>
  );
}
