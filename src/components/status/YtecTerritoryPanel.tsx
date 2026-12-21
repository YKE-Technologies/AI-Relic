import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Globe2,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import { listYtecTerritory, syncYtecTerritory } from "../../lib/ipc";
import { shareOpsCardToComms } from "../../lib/comms/shareCard";
import type { YtecTerritorySystem } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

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

  useEffect(() => {
    void listYtecTerritory()
      .then(setSystems)
      .catch(() => {});
  }, []);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    setStatusMsg(null);
    try {
      const updated = await syncYtecTerritory();
      setSystems(updated);
      setStatusMsg(
        `Synced ${updated.length} YKE Technologies star systems from Spansh (read-only).`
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
  }, [systems, filter, query, sortCol, sortDir]);

  const SortIcon = ({ col }: { col: SortCol }) => {
    if (sortCol !== col) {
      return <ArrowUpDown className="w-3 h-3 text-[#5A6275] shrink-0" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-[#6CC6FF] shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#6CC6FF] shrink-0" />
    );
  };

  return (
    <div className="space-y-4 font-mono-tabular">
      {/* Header & Controls */}
      <div className="bg-[#101218] border border-[#242936] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA] flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#6CC6FF]" />
              <span>YKE Technologies Galactic Territory Watchlist</span>
            </div>
            <p className="text-[11px] text-[#8B93A7] mt-0.5">
              Lightweight Tier-1 BGS index of all YTEC-controlled and YTEC-present star systems (one-way read-only Spansh sync).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#656E85] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter system or state..."
                className="w-48 sm:w-60 pl-8 pr-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-xs text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
              />
            </div>

            <button
              type="button"
              disabled={syncing || localOnlyMode}
              onClick={() => void handleSync()}
              className="px-3 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing Spansh..." : "Sync Territory"}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase">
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
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/18 text-[#EDF2FA]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {statusMsg && (
            <span className="text-[#4FB39A] normal-case text-[11px]">
              {statusMsg}
            </span>
          )}
        </div>
      </div>

      {/* Territory Table */}
      <div className="bg-[#101218] border border-[#242936] overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-6 text-xs text-[#8B93A7]">
            {systems.length === 0
              ? "No territory data cached yet. Click Sync Territory to pull all YKE Technologies systems from Spansh."
              : "No star systems match your current filter."}
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-[11px]">
            <thead className="bg-[#161922] text-[#8B93A7] uppercase text-[10px] tracking-wider border-b border-[#242936] select-none">
              <tr>
                {(
                  [
                    ["name", "System", "left"],
                    ["status", "Status", "left"],
                    ["influence", "YTEC Inf", "right"],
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
                      className={`w-full py-2 px-3 inline-flex items-center gap-1.5 uppercase tracking-wider hover:text-[#EDF2FA] hover:bg-[#1D2230]/70 cursor-pointer ${
                        align === "right" ? "justify-end" : "justify-start"
                      } ${sortCol === col ? "text-[#6CC6FF]" : ""}`}
                    >
                      <span>{label}</span>
                      <SortIcon col={col} />
                    </button>
                  </th>
                ))}
                <th className="py-2 px-2 text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A202D]">
              {filtered.map((s) => {
                const lowInf = s.ytecInfluence > 0 && s.ytecInfluence < 0.1;
                const infPct = (s.ytecInfluence * 100).toFixed(1);
                const distLy = distFromHip(s);
                return (
                  <tr
                    key={s.systemAddress}
                    className="hover:bg-[#161922]/70 transition-colors"
                  >
                    <td className="py-2 px-3 font-medium text-[#EDF2FA]">
                      {s.name}
                    </td>
                    <td className="py-2 px-3">
                      {s.ytecControlling ? (
                        <span className="px-1.5 py-0.5 text-[9px] uppercase border border-[#4FB39A]/50 bg-[#4FB39A]/12 text-[#4FB39A] inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Controlled</span>
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 text-[9px] uppercase border border-[#32394B] bg-[#090A0D] text-[#8B93A7]">
                          Present
                        </span>
                      )}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-semibold ${
                        lowInf
                          ? "text-[#F04E5E]"
                          : s.ytecControlling
                            ? "text-[#4FB39A]"
                            : "text-[#6CC6FF]"
                      }`}
                    >
                      {s.ytecInfluence > 0 ? `${infPct}%` : "--"}
                    </td>
                    <td className="py-2 px-3 text-right text-[#8B93A7]">
                      {distLy < 0.1 ? "0.0" : distLy.toFixed(1)}
                    </td>
                    <td className="py-2 px-3">
                      {s.conflictState ? (
                        <span className="text-[#F04E5E] inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{s.conflictState}</span>
                        </span>
                      ) : (
                        <span className="text-[#C5CCD9]">{s.activeState}</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[#8B93A7] truncate max-w-[220px]">
                      {s.controllingFaction || "--"}
                    </td>
                    <td className="py-2 px-3 text-right text-[#8B93A7]">
                      {s.population > 0 ? s.population.toLocaleString() : "--"}
                    </td>
                    <td className="py-2 px-2 text-right">
                      <button
                        type="button"
                        title="Share system BGS status to Comms #general"
                        onClick={() =>
                          void shareOpsCardToComms({
                            roomId: "general",
                            tag: s.conflictState ? "BGS ALERT" : "TERRITORY",
                            title: `${s.name} (${distLy.toFixed(1)} LY from HIP 88323)`,
                            summary: `YTEC ${s.ytecControlling ? "Controlling" : "Present"} · INF ${infPct}% · State: ${s.conflictState || s.activeState} · Ctrl: ${s.controllingFaction || "--"}`,
                            jumpView: "territory",
                          })
                        }
                        className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
