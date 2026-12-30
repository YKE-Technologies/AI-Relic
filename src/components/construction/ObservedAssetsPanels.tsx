import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Link2,
  Plus,
  Radar,
  RefreshCw,
  Unlink,
} from "lucide-react";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import { resolveObservedAssetPlanLink } from "../../lib/construction/depotPlanLink";
import type {
  ConstructionPlanItem,
  ObservedBodyAsset,
  TrailblazersFacility,
} from "../../lib/trailblazers/planner";
import type { ActiveDepot, DataLayer, SystemBody } from "../../lib/types";
import { PlannedNameSubtag } from "./PlannedNameSubtag";
import { CopyNameButton } from "../ui";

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
  /** False when the active system is not HIP 88323 (public sync is HIP 88323-only). */
  publicSyncAvailable?: boolean;
  systemName?: string;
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
  publicSyncAvailable = true,
  systemName = "HIP 88323",
}: ObservedAssetsBarProps) {
  return (
    <section className="bg-surface-panel border border-hairline px-3.5 py-2.5 font-mono-tabular space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-caption">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Radar className="w-3.5 h-3.5 text-accent-hi shrink-0" />
          <span className="uppercase tracking-[0.14em] text-ink text-micro">
            Observed Colony Assets
          </span>
          <span className="px-1.5 py-0.5 text-micro border border-status-complete/40 bg-status-complete/10 text-status-complete">
            {builtCount} built
          </span>
          <span className="px-1.5 py-0.5 text-micro border border-status-critical/45 bg-status-critical/12 text-status-critical">
            {activeCount} live depot{activeCount === 1 ? "" : "s"}
          </span>
          <span className="text-micro text-ink-secondary">
            across {bodiesWithBuilds} bod{bodiesWithBuilds === 1 ? "y" : "ies"}
            {unlinked.length > 0 ? ` · ${unlinked.length} unlinked` : ""}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-micro text-ink-tertiary hidden sm:inline">
            {publicAssetsSyncedAt
              ? `Public cache: ${new Date(publicAssetsSyncedAt).toLocaleString()}`
              : "Public cache: not synced"}
          </span>
          <button
            type="button"
            disabled={syncingPublic || localOnlyMode || !publicSyncAvailable}
            title={
              localOnlyMode
                ? "Local-Only Mode is enabled: read-only Spansh/Ardent lookups are paused."
                : !publicSyncAvailable
                  ? "Sync Spansh / Ardent currently syncs HIP 88323 observed assets only. Switch to HIP 88323 to use it."
                  : "One-way read-only refresh from Spansh + Ardent (Local Journal always takes precedence)"
            }
            onClick={onSyncPublic}
            className="px-2.5 py-1 text-micro border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RefreshCw
              className={`w-3 h-3 ${syncingPublic ? "animate-spin" : ""}`}
            />
            <span>{syncingPublic ? "Syncing..." : "Sync Spansh / Ardent"}</span>
          </button>
        </div>
      </div>

      {syncNote && (
        <div className="text-micro text-status-complete border-t border-hairline/70 pt-1.5">
          {syncNote}
        </div>
      )}

      {unlinked.length > 0 && (
        <div className="border-t border-hairline/70 pt-2 space-y-1.5">
          <button
            type="button"
            onClick={onToggleUnlinkedCollapse}
            className="w-full flex items-center justify-between text-left text-micro uppercase tracking-[0.14em] text-status-active cursor-pointer"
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
            <span className="text-micro text-ink-secondary">
              {unlinkedCollapsed ? "SHOW" : "HIDE"}
            </span>
          </button>

          {!unlinkedCollapsed && (
            <div className="space-y-1.5 pt-1">
              {unlinked.map((asset) => (
                <div
                  key={asset.key}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-surface-canvas border border-hairline text-caption"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <span
                      className="text-ink font-medium"
                      data-copy-value={asset.cleanName}
                    >
                      {asset.cleanName}
                    </span>
                    <CopyNameButton
                      value={asset.cleanName}
                      title={`Copy asset name "${asset.cleanName}"`}
                    />
                    <PlannedNameSubtag
                      target={{
                        key: asset.key,
                        marketId: asset.marketId ?? null,
                        bodyId: asset.bodyId,
                        realName: asset.cleanName,
                        kind: asset.kind,
                      }}
                    />
                    <span className="text-micro text-ink-secondary">
                      {asset.stationType}
                      {asset.primaryEconomy ? ` · ${asset.primaryEconomy}` : ""}
                    </span>
                    <span className="px-1 py-0.25 text-micro uppercase border border-hairline text-ink-secondary">
                      {asset.source === "journal_fss" ? "FSS" : asset.source}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      value={bindSelections[asset.key] ?? selectedBodyId ?? ""}
                      onChange={(e) =>
                        onChangeBindSelection(asset.key, Number(e.target.value))
                      }
                      className="bg-surface-panel border border-hairline px-2 py-1 text-micro text-ink"
                    >
                      {physicalBodies.map((b) => (
                        <option key={b.bodyId} value={b.bodyId}>
                          {shortBodyLabel(b.name, systemName)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => onBindUnlinked(asset)}
                      className="px-2 py-1 text-micro border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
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
  bodyPlans: readonly ConstructionPlanItem[];
  depots: readonly ActiveDepot[];
  planById: ReadonlyMap<string, ConstructionPlanItem>;
  facByKey: ReadonlyMap<string, TrailblazersFacility>;
  activeLayer: DataLayer;
  saving: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onImportAsset: (asset: ObservedBodyAsset) => void;
  onSetDepotPlanLink: (marketId: number, planId: string | null) => void;
  systemName?: string;
}

export function BodyObservedAssetsPanel({
  body,
  assets,
  humanSignalCount,
  plannedCleanNames,
  bodyPlans,
  depots,
  planById,
  facByKey,
  activeLayer,
  saving,
  collapsed,
  onToggleCollapse,
  onImportAsset,
  onSetDepotPlanLink,
  systemName = "HIP 88323",
}: BodyObservedAssetsPanelProps) {
  const [linkDrafts, setLinkDrafts] = useState<Record<number, string>>({});
  const surfObsCount = assets.filter((a) => a.slotKind === "surface").length;
  const unexplainedHuman = Math.max(0, humanSignalCount - surfObsCount);
  if (assets.length === 0 && humanSignalCount === 0) {
    return null;
  }

  return (
    <section className="bg-surface-panel border border-hairline p-3.5 space-y-2.5 font-mono-tabular">
      <button
        type="button"
        onClick={onToggleCollapse}
        className="w-full flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2 text-left cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-ink">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
          )}
          <span>
            Observed Live Assets on {shortBodyLabel(body.name, systemName)} ({assets.length})
          </span>
        </span>
        <span className="text-micro text-ink-secondary">
          JOURNAL &gt; SPANSH &gt; ARDENT
        </span>
      </button>

      {!collapsed && (
        <div className="space-y-1.5">
          {assets.map((asset) => {
            const linkState = resolveObservedAssetPlanLink(
              asset,
              bodyPlans,
              depots,
              planById,
              plannedCleanNames
            );
            const isDepotAsset = asset.kind === "depot" && asset.marketId != null;
            const selectedLinkPlanId = isDepotAsset
              ? linkDrafts[asset.marketId!] ??
                linkState.suggestedPlanId ??
                linkState.linkablePlans[0]?.id ??
                ""
              : "";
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
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-surface-canvas border border-hairline border-l-2 text-xs ${
                  asset.state === "active"
                    ? "border-l-status-critical"
                    : "border-l-status-complete"
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-1.5 py-0.25 text-micro uppercase border ${
                        asset.state === "active"
                          ? "border-status-critical/55 bg-status-critical/12 text-status-critical"
                          : "border-status-complete/55 bg-status-complete/10 text-status-complete"
                      }`}
                    >
                      {asset.state === "active"
                        ? `LIVE ${Math.round((asset.progress ?? 0) * 100)}%`
                        : "BUILT"}
                    </span>
                    <span
                      className="text-ink font-medium"
                      data-copy-value={asset.cleanName}
                    >
                      {asset.cleanName}
                    </span>
                    <CopyNameButton
                      value={asset.cleanName}
                      title={`Copy asset name "${asset.cleanName}"`}
                    />
                    <span className="text-micro uppercase text-ink-secondary">
                      {asset.slotKind} · {asset.stationType}
                    </span>
                    {asset.primaryEconomy && (
                      <span className="px-1 text-micro border border-hairline text-ink">
                        {asset.primaryEconomy}
                      </span>
                    )}
                    {asset.landingPadsSummary && (
                      <span className="text-micro text-accent-hi">
                        Pads {asset.landingPadsSummary}
                      </span>
                    )}
                    <span
                      className={`px-1 text-micro border ${
                        asset.source === "local_journal" ||
                        asset.source === "journal_fss"
                          ? "border-accent/40 text-accent-hi"
                          : "border-hairline text-ink-secondary"
                      }`}
                    >
                      {sourceLabel}
                    </span>
                  </div>
                  <PlannedNameSubtag
                    editable
                    target={{
                      key: asset.key,
                      marketId: asset.marketId ?? null,
                      bodyId: asset.bodyId,
                      realName: asset.cleanName,
                      kind: asset.kind,
                    }}
                  />
                  {asset.maybeStaleDepot && (
                    <div className="text-micro text-status-active">
                      Public cache still shows Construction Services
                      {asset.updatedAt ? ` (${asset.updatedAt.slice(0, 10)})` : ""}
                      ; dock locally to confirm current state.
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex flex-wrap items-center gap-1.5">
                  {linkState.badge.kind === "in_plan" ? (
                    <>
                      <span
                        title={
                          linkState.badge.plan
                            ? `Linked to plan: ${linkState.badge.plan.customName || linkState.badge.plan.facilityKey}`
                            : "Matched in plan"
                        }
                        className="px-2 py-1 text-micro border border-status-complete/40 bg-status-complete/10 text-status-complete inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>
                          IN PLAN
                          {linkState.badge.plan?.customName
                            ? ` · ${linkState.badge.plan.customName}`
                            : ""}
                        </span>
                      </span>
                      {isDepotAsset && linkState.badge.plan && (
                        <button
                          type="button"
                          disabled={saving}
                          title="Unlink this depot from its construction plan"
                          onClick={() => onSetDepotPlanLink(asset.marketId!, null)}
                          className="px-2 py-1 text-micro border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Unlink className="w-3 h-3" />
                          <span>Unlink</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {linkState.badge.kind === "suggested_link" && (
                        <span className="px-2 py-1 text-micro border border-status-active/45 bg-status-active/10 text-status-active inline-flex items-center gap-1">
                          <span>SUGGESTED LINK</span>
                        </span>
                      )}
                      {isDepotAsset && linkState.linkablePlans.length > 0 && (
                        <div className="inline-flex items-center gap-1">
                          <select
                            aria-label={`Select plan to link with ${asset.cleanName}`}
                            value={selectedLinkPlanId}
                            disabled={saving}
                            onChange={(e) =>
                              setLinkDrafts((prev) => ({
                                ...prev,
                                [asset.marketId!]: e.target.value,
                              }))
                            }
                            className="max-w-44 truncate px-1.5 py-1 text-micro bg-surface-panel border border-hairline text-ink"
                          >
                            {linkState.linkablePlans.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.customName ||
                                  facByKey.get(p.facilityKey)?.name ||
                                  p.facilityKey}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={saving || !selectedLinkPlanId}
                            onClick={() =>
                              onSetDepotPlanLink(
                                asset.marketId!,
                                selectedLinkPlanId
                              )
                            }
                            className="px-2 py-1 text-micro border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>Link</span>
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={saving}
                        title={
                          suggestedFac
                            ? `Import into ${activeLayer.toUpperCase()} plan as ${suggestedFac.name}`
                            : "Import into plan"
                        }
                        onClick={() => onImportAsset(asset)}
                        className="px-2 py-1 text-micro border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-3 h-3" />
                        <span>
                          Add as {asset.state === "active" ? "Active" : "Built"}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {unexplainedHuman > 0 && (
            <div className="px-2.5 py-1.5 bg-status-active/10 border border-status-active/35 text-micro text-status-active">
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
