import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Compass, Globe2, Search } from "lucide-react";
import {
  groupAssetLedger,
  type AssetGroupMode,
  type AssetLedgerRowLike,
  type AssetStatusFilter,
} from "../../lib/status/assetLedgerGrouping";

export interface SystemAssetManifestProps<T extends AssetLedgerRowLike> {
  rows: readonly T[];
  activeSystemName: string;
  resolveBodyLabel: (bodyId: number | null) => string;
  onFocusBody: (bodyId: number) => void;
  onOpenPlanning?: () => void;
  catalogFacilities?: ReadonlyArray<{
    key: string;
    name: string;
    tier: number;
    location: string;
  }>;
  onOverrideRetroFacility?: (rowKey: string, facilityKey: string) => void;
}

const STAT_META: ReadonlyArray<{
  key: keyof AssetLedgerRowLike["stats"];
  short: string;
  label: string;
  tone: string;
  bar: string;
}> = [
  { key: "developmentLevel", short: "DEV", label: "Development", tone: "text-status-complete", bar: "bg-status-complete" },
  { key: "techLevel", short: "TEC", label: "Tech Level", tone: "text-accent-hi", bar: "bg-accent" },
  { key: "wealth", short: "WLT", label: "Wealth", tone: "text-ink", bar: "bg-ink-secondary" },
  { key: "standardOfLiving", short: "SOL", label: "Standard of Living", tone: "text-ink", bar: "bg-ink-secondary" },
  { key: "security", short: "SEC", label: "Security", tone: "text-status-active", bar: "bg-status-active" },
  { key: "population", short: "POP", label: "Population", tone: "text-accent-hi", bar: "bg-accent-hi" },
];

function fmtSigned(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

/**
 * Plan 112 M112.2 — Body-Grouped Architectural Manifest & Sticky Economic Inspector.
 * Replaces the stretched 84-row wide-screen table with proportional body clusters
 * and a right-hand architectural breakdown inspector (zero dead horizontal rivers).
 */
export function SystemAssetManifest<T extends AssetLedgerRowLike>({
  rows,
  activeSystemName,
  resolveBodyLabel,
  onFocusBody,
  onOpenPlanning,
  catalogFacilities,
  onOverrideRetroFacility,
}: SystemAssetManifestProps<T>) {
  const [groupMode, setGroupMode] = useState<AssetGroupMode>("body");
  const [statusFilter, setStatusFilter] = useState<AssetStatusFilter>("all");
  const [query, setQuery] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const counts = useMemo(() => {
    let built = 0;
    let active = 0;
    let planned = 0;
    for (const r of rows) {
      if (r.state === "built") built++;
      else if (r.state === "active") active++;
      else planned++;
    }
    return { all: rows.length, built, active, planned };
  }, [rows]);

  const groups = useMemo(
    () => groupAssetLedger(rows, resolveBodyLabel, groupMode, statusFilter, query),
    [rows, resolveBodyLabel, groupMode, statusFilter, query]
  );

  const flatVisible = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const selectedRow = useMemo(
    () => flatVisible.find((r) => r.key === selectedKey) ?? flatVisible[0] ?? null,
    [flatVisible, selectedKey]
  );

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (rows.length === 0) {
    return (
      <div className="p-3.5">
        <div className="bg-surface-canvas border border-hairline p-3 text-xs font-mono-tabular text-ink-secondary">
          No built, observed, or planned {activeSystemName} assets recorded yet.
        </div>
      </div>
    );
  }

  return (
    <div className="p-3.5 space-y-3 font-mono-tabular">
      {/* Compact Filter & Grouping Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter asset, body, or facility..."
              className="pl-7 pr-2.5 py-1 text-caption bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent w-56"
            />
          </div>

          <div className="inline-flex border border-hairline bg-surface-canvas text-micro uppercase">
            {(
              [
                ["all", `All ${counts.all}`],
                ["built", `Built ${counts.built}`],
                ["active", `Active ${counts.active}`],
                ["planned", `Planned ${counts.planned}`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-2 py-1 cursor-pointer ${
                  statusFilter === k
                    ? "bg-accent/20 text-accent-hi font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="inline-flex border border-hairline bg-surface-canvas text-micro uppercase">
          {(
            [
              ["body", "By Body"],
              ["facility", "By Class"],
              ["flat", "Flat"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setGroupMode(mode)}
              className={`px-2 py-1 cursor-pointer ${
                groupMode === mode
                  ? "bg-accent/20 text-accent-hi font-semibold"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Master-Detail Split: Left Body-Grouped Manifest + Right Sticky Economic Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
        <div className="xl:col-span-8 space-y-2 max-h-[62vh] overflow-y-auto pr-1">
          {groups.length === 0 ? (
            <div className="p-4 border border-hairline bg-surface-canvas text-xs text-ink-tertiary">
              No system assets match the active filter.
            </div>
          ) : (
            groups.map((grp) => {
              const isCollapsed = collapsedGroups.has(grp.groupKey);
              return (
                <div key={grp.groupKey} className="border border-hairline bg-surface-canvas">
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.groupKey)}
                    className="w-full px-3 py-1.5 bg-surface-panel border-b border-hairline/80 flex flex-wrap items-center justify-between gap-2 hover:bg-surface-elevated/60 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
                      )}
                      <span className="font-semibold text-ink">{grp.label}</span>
                      <span className="text-micro text-ink-tertiary">
                        {grp.rows.length} ({grp.orbitalCount} orb · {grp.surfaceCount} surf)
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-micro">
                      <span className="text-status-complete">DEV {fmtSigned(grp.totals.developmentLevel)}</span>
                      <span className="text-accent-hi">TEC {fmtSigned(grp.totals.techLevel)}</span>
                      <span className="text-ink-secondary">WLT {fmtSigned(grp.totals.wealth)}</span>
                      <span className="text-ink-secondary">POP {fmtSigned(grp.totals.population)}</span>
                    </div>
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-hairline/50">
                      {grp.rows.map((row) => {
                        const isSelected = selectedRow?.key === row.key;
                        return (
                          <button
                            key={row.key}
                            type="button"
                            onClick={() => setSelectedKey(row.key)}
                            className={`w-full px-3 py-1.5 text-left flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
                              isSelected
                                ? "bg-accent/14 border-l-2 border-l-accent"
                                : "hover:bg-surface-hover/50 border-l-2 border-l-transparent"
                            }`}
                          >
                            <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2">
                              <span className="text-xs font-medium text-ink truncate">
                                {row.name}
                              </span>
                              <span className="text-micro uppercase text-ink-tertiary">
                                {row.slotKind === "orbital" ? "ORB" : "SURF"}
                              </span>
                              <span className="text-micro text-ink-secondary truncate">
                                · {row.facilityName}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 text-micro">
                              <span
                                className={`px-1 py-0.25 uppercase border ${
                                  row.origin === "retroactive"
                                    ? "border-status-active/45 text-status-active"
                                    : row.state === "built"
                                      ? "border-status-complete/45 text-status-complete"
                                      : "border-accent/45 text-accent-hi"
                                }`}
                              >
                                {row.state}
                              </span>
                              <span className="w-8 text-right text-status-complete">
                                {fmtSigned(row.stats.developmentLevel)}
                              </span>
                              <span className="w-8 text-right text-accent-hi">
                                {fmtSigned(row.stats.techLevel)}
                              </span>
                              <span className="w-8 text-right text-ink-secondary">
                                {fmtSigned(row.stats.wealth)}
                              </span>
                              <span className="w-8 text-right text-ink-secondary">
                                {fmtSigned(row.stats.population)}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Right: Sticky Asset & Body Economic Inspector */}
        <aside className="xl:col-span-4 border border-hairline bg-surface-canvas p-4 space-y-4">
          {selectedRow ? (
            <>
              <div className="space-y-1 border-b border-hairline pb-3">
                <div className="flex items-center justify-between gap-2 text-micro uppercase text-ink-tertiary">
                  <span>
                    {selectedRow.slotKind === "orbital" ? "Orbital Slot" : "Surface Slot"} ·{" "}
                    {resolveBodyLabel(selectedRow.bodyId)}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 border ${
                      selectedRow.state === "built"
                        ? "border-status-complete/50 text-status-complete"
                        : "border-accent/50 text-accent-hi"
                    }`}
                  >
                    {selectedRow.origin === "retroactive"
                      ? `RETRO · ${selectedRow.state}`
                      : selectedRow.state}
                  </span>
                </div>
                <h4 className="text-sm font-semibold text-ink">{selectedRow.name}</h4>
                <div className="text-caption font-sans text-ink-secondary">
                  {selectedRow.facilityName}
                </div>
              </div>

              {selectedRow.origin === "retroactive" &&
                catalogFacilities &&
                onOverrideRetroFacility && (
                  <div className="space-y-1">
                    <label className="text-micro uppercase text-ink-tertiary block">
                      Retroactive Facility Classification
                    </label>
                    <select
                      aria-label={`Override facility type for ${selectedRow.name}`}
                      value={selectedRow.facilityKey}
                      onChange={(e) =>
                        onOverrideRetroFacility(selectedRow.key, e.target.value)
                      }
                      className="w-full bg-surface-panel border border-hairline px-2 py-1 text-caption text-ink cursor-pointer"
                    >
                      {catalogFacilities
                        .filter((f) => f.location === selectedRow.slotKind)
                        .map((f) => (
                          <option key={f.key} value={f.key}>
                            T{f.tier} {f.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

              <div className="space-y-2">
                <div className="text-micro uppercase tracking-wider text-ink-tertiary">
                  6-Stat Contribution Profile
                </div>
                {STAT_META.map((st) => {
                  const val = selectedRow.stats[st.key];
                  const pct = Math.min(100, Math.abs(val) * 10);
                  return (
                    <div key={st.key} className="space-y-0.5">
                      <div className="flex items-center justify-between text-micro">
                        <span className="text-ink-secondary">{st.label}</span>
                        <span className={val < 0 ? "text-status-warning" : st.tone}>
                          {fmtSigned(val)}
                        </span>
                      </div>
                      <div className="h-1 w-full bg-surface-panel overflow-hidden">
                        <div
                          className={`h-full ${val < 0 ? "bg-status-critical" : st.bar}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-hairline flex flex-wrap gap-2">
                {selectedRow.bodyId != null && (
                  <button
                    type="button"
                    onClick={() => onFocusBody(selectedRow.bodyId!)}
                    className="flex-1 px-2.5 py-1.5 text-micro uppercase border border-accent/50 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Globe2 className="w-3.5 h-3.5" />
                    <span>Focus in 3D Map</span>
                  </button>
                )}
                {onOpenPlanning && (
                  <button
                    type="button"
                    onClick={onOpenPlanning}
                    className="flex-1 px-2.5 py-1.5 text-micro uppercase border border-hairline bg-surface-panel text-ink hover:border-accent inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Open Planning</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="text-xs text-ink-tertiary">
              Select an asset on the left to inspect its 6-stat profile.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
