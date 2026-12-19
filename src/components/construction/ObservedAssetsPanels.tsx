import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Link2,
  Plus,
  Radar,
  RefreshCw,
} from "lucide-react";
import type {
  ObservedBodyAsset,
  TrailblazersFacility,
} from "../../lib/trailblazers/planner";
import type { DataLayer, SystemBody } from "../../lib/types";

function shortBodyLabel(name: string): string {
  return name.replace(/^HIP 88323\s*/i, "").trim() || name;
}

interface ObservedAssetsBarProps {
  builtCount: number;
  activeCount: number;
  bodiesWithBuilds: number;
  unlinked: readonly ObservedBodyAsset[];
  physicalBodies: readonly SystemBody[];
  selectedBodyId: number | null;
  bindSelections: Readonly<Record<string, number>>;
  onChangeBindSelection: (assetKey: string, bodyId: number) => void;
  onBindUnlinked: (asset: ObservedBodyAsset) => void;
  publicAssetsSyncedAt: string | null;
  localOnlyMode: boolean;
  syncingPublic: boolean;
  syncNote: string | null;
  saving: boolean;
  unlinkedCollapsed: boolean;
  onToggleUnlinkedCollapse: () => void;
  onSyncPublic: () => void;
}

export function ObservedAssetsBar({
  builtCount,
  activeCount,
  bodiesWithBuilds,
  unlinked,
  physicalBodies,
  selectedBodyId,
  bindSelections,
  onChangeBindSelection,
  onBindUnlinked,
  publicAssetsSyncedAt,
  localOnlyMode,
  syncingPublic,
  syncNote,
  saving,
  unlinkedCollapsed,
  onToggleUnlinkedCollapse,
  onSyncPublic,
}: ObservedAssetsBarProps) {
  return (
    <section className="bg-[#101218] border border-[#242936] px-3.5 py-2.5 font-mono-tabular space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Radar className="w-3.5 h-3.5 text-[#6CC6FF] shrink-0" />
          <span className="uppercase tracking-[0.14em] text-[#EDF2FA] text-[10px]">
            Observed Colony Assets
          </span>
          <span className="px-1.5 py-0.5 text-[10px] border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A]">
            {builtCount} built
          </span>
          <span className="px-1.5 py-0.5 text-[10px] border border-[#D93848]/45 bg-[#D93848]/12 text-[#FF8A95]">
            {activeCount} live depot{activeCount === 1 ? "" : "s"}
          </span>
          <span className="text-[10px] text-[#8B93A7]">
            across {bodiesWithBuilds} bod{bodiesWithBuilds === 1 ? "y" : "ies"}
            {unlinked.length > 0 ? ` · ${unlinked.length} unlinked` : ""}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-[10px] text-[#5A6275] hidden sm:inline">
            {publicAssetsSyncedAt
              ? `Public cache: ${new Date(publicAssetsSyncedAt).toLocaleString()}`
              : "Public cache: not synced"}
          </span>
          <button
            type="button"
            disabled={syncingPublic || localOnlyMode}
            title={
              localOnlyMode
                ? "Local-Only Mode is enabled: read-only Spansh/Ardent lookups are paused."
                : "One-way read-only refresh from Spansh + Ardent (Local Journal always takes precedence)"
            }
            onClick={onSyncPublic}
            className="px-2.5 py-1 text-[10px] border border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={`w-3 h-3 ${syncingPublic ? "animate-spin" : ""}`}
            />
            <span>{syncingPublic ? "Syncing..." : "Sync Spansh / Ardent"}</span>
          </button>
        </div>
      </div>

      {syncNote && (
        <div className="text-[10px] text-[#4FB39A] border-t border-[#242936]/70 pt-1.5">
          {syncNote}
        </div>
      )}

      {unlinked.length > 0 && (
        <div className="border-t border-[#242936]/70 pt-2 space-y-1.5">
          <button
            type="button"
            onClick={onToggleUnlinkedCollapse}
            className="w-full flex items-center justify-between text-left text-[10px] uppercase tracking-[0.14em] text-[#F5C97B] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {unlinkedCollapsed ? (
                <ChevronRight className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
              <span>
                Unlinked System Assets ({unlinked.length}) - Drop in-game to auto-bind or assign a planet
              </span>
            </span>
            <span className="text-[9px] text-[#8B93A7]">
              {unlinkedCollapsed ? "SHOW" : "HIDE"}
            </span>
          </button>

          {!unlinkedCollapsed && (
            <div className="space-y-1.5 pt-1">
              {unlinked.map((asset) => (
                <div
                  key={asset.key}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <span className="text-[#EDF2FA] font-medium">
                      {asset.cleanName}
                    </span>
                    <span className="text-[10px] text-[#8B93A7]">
                      {asset.stationType}
                      {asset.primaryEconomy ? ` · ${asset.primaryEconomy}` : ""}
                    </span>
                    <span className="px-1 py-0.25 text-[9px] uppercase border border-[#242936] text-[#8B93A7]">
                      {asset.source === "journal_fss" ? "FSS" : asset.source}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      value={bindSelections[asset.key] ?? selectedBodyId ?? ""}
                      onChange={(e) =>
                        onChangeBindSelection(asset.key, Number(e.target.value))
                      }
                      className="bg-[#101218] border border-[#242936] px-2 py-1 text-[10px] text-[#E6E8EE]"
                    >
                      {physicalBodies.map((b) => (
                        <option key={b.bodyId} value={b.bodyId}>
                          {shortBodyLabel(b.name)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => onBindUnlinked(asset)}
                      className="px-2 py-1 text-[10px] border border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Bind</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

interface BodyObservedAssetsPanelProps {
  body: SystemBody;
  assets: readonly ObservedBodyAsset[];
  humanSignalCount: number;
  plannedCleanNames: ReadonlySet<string>;
  facByKey: ReadonlyMap<string, TrailblazersFacility>;
  activeLayer: DataLayer;
  saving: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onImportAsset: (asset: ObservedBodyAsset) => void;
}

export function BodyObservedAssetsPanel({
  body,
  assets,
  humanSignalCount,
  plannedCleanNames,
  facByKey,
  activeLayer,
  saving,
  collapsed,
  onToggleCollapse,
  onImportAsset,
}: BodyObservedAssetsPanelProps) {
  const surfObsCount = assets.filter((a) => a.slotKind === "surface").length;
  const unexplainedHuman = Math.max(0, humanSignalCount - surfObsCount);
  if (assets.length === 0 && humanSignalCount === 0) {
    return null;
  }

  return (
    <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-2.5 font-mono-tabular">
      <button
        type="button"
        onClick={onToggleCollapse}
        className="w-full flex flex-wrap items-center justify-between gap-2 border-b border-[#242936] pb-2 text-left cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
          )}
          <span>
            Observed Live Assets on {shortBodyLabel(body.name)} ({assets.length})
          </span>
        </span>
        <span className="text-[10px] text-[#8B93A7]">
          JOURNAL &gt; SPANSH &gt; ARDENT
        </span>
      </button>

      {!collapsed && (
        <div className="space-y-1.5">
          {assets.map((asset) => {
            const alreadyPlanned = plannedCleanNames.has(
              asset.cleanName.toLowerCase()
            );
            const suggestedFac = facByKey.get(asset.suggestedFacilityKey);
            const sourceLabel =
              asset.source === "local_journal"
                ? "JOURNAL"
                : asset.source === "journal_fss"
                  ? "FSS"
                  : asset.source.toUpperCase();
            return (
              <div
                key={asset.key}
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#090A0D] border border-[#242936] border-l-2 text-xs ${
                  asset.state === "active"
                    ? "border-l-[#D93848]"
                    : "border-l-[#4FB39A]"
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-1.5 py-0.25 text-[9px] uppercase border ${
                        asset.state === "active"
                          ? "border-[#D93848]/55 bg-[#D93848]/12 text-[#FF8A95]"
                          : "border-[#4FB39A]/55 bg-[#4FB39A]/10 text-[#4FB39A]"
                      }`}
                    >
                      {asset.state === "active"
                        ? `LIVE ${Math.round((asset.progress ?? 0) * 100)}%`
                        : "BUILT"}
                    </span>
                    <span className="text-[#EDF2FA] font-medium">
                      {asset.cleanName}
                    </span>
                    <span className="text-[10px] uppercase text-[#8B93A7]">
                      {asset.slotKind} · {asset.stationType}
                    </span>
                    {asset.primaryEconomy && (
                      <span className="px-1 text-[9px] border border-[#242936] text-[#E6E8EE]">
                        {asset.primaryEconomy}
                      </span>
                    )}
                    {asset.landingPadsSummary && (
                      <span className="text-[10px] text-[#6CC6FF]">
                        Pads {asset.landingPadsSummary}
                      </span>
                    )}
                    <span
                      className={`px-1 text-[9px] border ${
                        asset.source === "local_journal" ||
                        asset.source === "journal_fss"
                          ? "border-[#3B9EFF]/40 text-[#6CC6FF]"
                          : "border-[#242936] text-[#8B93A7]"
                      }`}
                    >
                      {sourceLabel}
                    </span>
                  </div>
                  {asset.maybeStaleDepot && (
                    <div className="text-[10px] text-[#D99B38]">
                      Public cache still shows Construction Services
                      {asset.updatedAt ? ` (${asset.updatedAt.slice(0, 10)})` : ""}
                      ; dock locally to confirm current state.
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {alreadyPlanned ? (
                    <span className="px-2 py-1 text-[10px] border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>IN PLAN</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={saving}
                      title={
                        suggestedFac
                          ? `Import into ${activeLayer.toUpperCase()} plan as ${suggestedFac.name}`
                          : "Import into plan"
                      }
                      onClick={() => onImportAsset(asset)}
                      className="px-2 py-1 text-[10px] border border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3 h-3" />
                      <span>
                        Add as {asset.state === "active" ? "Active" : "Built"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {unexplainedHuman > 0 && (
            <div className="px-2.5 py-1.5 bg-[#D99B38]/10 border border-[#D99B38]/35 text-[10px] text-[#F5C97B]">
              DSS detected {humanSignalCount} Human surface signal
              {humanSignalCount === 1 ? "" : "s"} on this body ({unexplainedHuman} not
              matched to a recorded settlement yet; may include unvisited builds or
              random surface POIs).
            </div>
          )}
        </div>
      )}
    </section>
  );
}
