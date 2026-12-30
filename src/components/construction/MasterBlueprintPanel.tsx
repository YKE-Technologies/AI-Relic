import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Download,
  Layers,
  MapPin,
  Route,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  buildMasterPlanStageBatch,
  deriveEraCompletion,
  findMatchingExistingPlan,
  isMasterPlanItem,
  loadEraOverrides,
  MASTER_PLAN_ARTERIES,
  MASTER_PLAN_ERAS,
  MASTER_PLAN_META,
  resolveEraCompletion,
  saveEraOverride,
  SUNGATE_PLAN_ID,
  TWO_LIGHT_ACCORD_PLAN,
  type EraCompletionOverride,
  type EraCompletionState,
  type EraOverrideMap,
  type MasterPlanEraId,
} from "../../lib/trailblazers/masterPlan";
import type {
  ConstructionPlanItem,
  TrailblazersFacility,
} from "../../lib/trailblazers/planner";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import type { DataLayer, SystemBody } from "../../lib/types";

interface MasterBlueprintPanelProps {
  plans: readonly ConstructionPlanItem[];
  bodyById: ReadonlyMap<number, SystemBody>;
  facByKey: ReadonlyMap<string, TrailblazersFacility>;
  systemAddress: number;
  systemName?: string;
  activeLayer: DataLayer;
  cmdrName: string | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectBody: (bodyId: number) => void;
  onStageBatch: (items: ConstructionPlanItem[], label: string) => Promise<void>;
  onRemoveIds: (ids: string[], label: string) => Promise<void>;
  onSetPlanStatus: (
    item: ConstructionPlanItem,
    nextStatus: ConstructionPlanItem["status"]
  ) => Promise<void>;
  busyLabel: string | null;
}

function shortBody(
  body: SystemBody | undefined,
  bodyId: number,
  systemName: string
): string {
  if (!body) return `Body #${bodyId}`;
  return shortBodyLabel(body.name, systemName);
}

function eraCompletionBadgeText(
  state: EraCompletionState,
  built: number,
  total: number
): string {
  if (state === "done") return "Done";
  if (state === "in_progress") return `In Progress ${built}/${total} built`;
  return "Planned";
}

function eraCompletionBadgeClass(state: EraCompletionState): string {
  if (state === "done") {
    return "border-status-complete/60 bg-status-complete/15 text-status-complete";
  }
  if (state === "in_progress") {
    return "border-status-active/60 bg-status-active/12 text-status-active";
  }
  return "border-hairline bg-surface-panel text-ink-secondary";
}

export function MasterBlueprintPanel({
  plans,
  bodyById,
  facByKey,
  systemAddress,
  systemName = "HIP 88323",
  activeLayer,
  cmdrName,
  collapsed,
  onToggleCollapse,
  onSelectBody,
  onStageBatch,
  onRemoveIds,
  onSetPlanStatus,
  busyLabel,
}: MasterBlueprintPanelProps) {
  const [viewMode, setViewMode] = useState<"eras" | "arteries">("eras");
  const [eraOverrides, setEraOverrides] = useState<EraOverrideMap>(() =>
    loadEraOverrides(systemAddress, activeLayer)
  );
  const [selectedEra, setSelectedEra] = useState<MasterPlanEraId | null>(null);
  const [expandedDoneEras, setExpandedDoneEras] = useState<
    Partial<Record<MasterPlanEraId, boolean>>
  >({});

  useEffect(() => {
    setEraOverrides(loadEraOverrides(systemAddress, activeLayer));
    setSelectedEra(null);
    setExpandedDoneEras({});
  }, [systemAddress, activeLayer]);

  const eraSummaries = useMemo(() => {
    return MASTER_PLAN_ERAS.map((era) => {
      const entries = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era === era.id);
      const derived = deriveEraCompletion(era.id, plans);
      const override = eraOverrides[era.id];
      const completion = resolveEraCompletion(derived, override);
      let totalTons = 0;
      for (const entry of entries) {
        totalTons += facByKey.get(entry.facilityKey)?.estimatedTons ?? 0;
      }
      return {
        ...era,
        entries,
        total: derived.total,
        loaded: derived.loaded,
        built: derived.built,
        missing: derived.total - derived.loaded,
        totalTons,
        override,
        completion,
      };
    });
  }, [plans, facByKey, eraOverrides]);

  const defaultEraId: MasterPlanEraId = useMemo(() => {
    const firstOpen = eraSummaries.find((e) => e.completion.state !== "done");
    return firstOpen?.id ?? 1;
  }, [eraSummaries]);

  const effectiveSelectedEra: MasterPlanEraId = selectedEra ?? defaultEraId;

  const totals = useMemo(() => {
    let loaded = 0;
    let built = 0;
    for (const s of eraSummaries) {
      loaded += s.loaded;
      built += s.built;
    }
    const unbuiltAccordIds = plans
      .filter((p) => isMasterPlanItem(p) && p.status !== "built")
      .map((p) => p.id);
    return {
      total: TWO_LIGHT_ACCORD_PLAN.length,
      loaded,
      built,
      missing: TWO_LIGHT_ACCORD_PLAN.length - loaded,
      unbuiltAccordIds,
    };
  }, [eraSummaries, plans]);

  const activeEraSummary =
    eraSummaries.find((e) => e.id === effectiveSelectedEra) ?? eraSummaries[1];

  const handleEraOverrideChange = (
    eraId: MasterPlanEraId,
    nextOverride: EraCompletionOverride
  ) => {
    const updated = saveEraOverride(
      systemAddress,
      activeLayer,
      eraId,
      nextOverride
    );
    setEraOverrides(updated);
  };

  const handleToggleDoneEraExpand = (eraId: MasterPlanEraId) => {
    setExpandedDoneEras((prev) => ({ ...prev, [eraId]: !prev[eraId] }));
  };

  const handleStageEntries = async (
    entries: typeof TWO_LIGHT_ACCORD_PLAN,
    label: string
  ) => {
    const batch = buildMasterPlanStageBatch(
      entries,
      plans,
      activeLayer,
      cmdrName
    );
    if (batch.length === 0) return;
    await onStageBatch(batch, label);
  };

  const handleStageUpToEra = async (eraId: MasterPlanEraId) => {
    const subset = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era <= eraId);
    const meta = MASTER_PLAN_ERAS.find((e) => e.id === eraId);
    await handleStageEntries(
      subset,
      `Staging ${meta?.code ?? `Era ${eraId}`} (including prerequisites)`
    );
  };

  const handleStageSingleEra = async (eraId: MasterPlanEraId) => {
    const subset = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era === eraId);
    const meta = MASTER_PLAN_ERAS.find((e) => e.id === eraId);
    await handleStageEntries(subset, `Staging ${meta?.code ?? `Era ${eraId}`}`);
  };

  const handleStageAll = async () => {
    await handleStageEntries(
      TWO_LIGHT_ACCORD_PLAN,
      "Staging Full Two-Light Accord Master Plan"
    );
  };

  const handleClearUnbuilt = async () => {
    if (totals.unbuiltAccordIds.length === 0) return;
    await onRemoveIds(
      totals.unbuiltAccordIds,
      `Clearing ${totals.unbuiltAccordIds.length} unbuilt blueprint slots`
    );
  };

  const isBusy = busyLabel !== null;
  const activeEraIsDone = activeEraSummary?.completion.state === "done";
  const showActiveEraSlots =
    !activeEraIsDone || Boolean(expandedDoneEras[activeEraSummary.id]);

  return (
    <section className="relic-panel relic-hud-frame border-l-2 border-l-accent">
      <div className="px-4 py-2.5 border-b border-hairline flex flex-wrap items-center justify-between gap-2 bg-surface-panel">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="inline-flex items-center gap-2 text-left cursor-pointer group"
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4 text-ink-secondary group-hover:text-ink" />
          ) : (
            <ChevronDown className="w-4 h-4 text-ink-secondary group-hover:text-ink" />
          )}
          <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink font-semibold">
            {MASTER_PLAN_META.title}
          </span>
          <span className="hidden sm:inline text-micro font-mono-tabular text-ink-secondary">
            // {MASTER_PLAN_META.subtitle}
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
          <span className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary">
            <span className="text-status-complete font-semibold">{totals.built}</span>{" "}
            built ·{" "}
            <span className="text-accent-hi font-semibold">{totals.loaded}</span>
            /{totals.total} staged · 37 reserve
          </span>
          <span
            className={`px-2 py-0.5 border uppercase ${
              activeLayer === "global"
                ? "border-accent/50 bg-accent/12 text-accent-hi"
                : "border-status-active/45 bg-status-active/10 text-status-active"
            }`}
          >
            Target: {activeLayer === "global" ? "Global YTEC" : "Local Sandbox"}
          </span>
        </div>
      </div>

      {!collapsed && (
        <div className="p-3.5 space-y-3.5">
          {/* Top Action & View Switcher Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 font-mono-tabular text-micro">
            <div className="inline-flex border border-hairline bg-surface-canvas">
              <button
                type="button"
                onClick={() => setViewMode("eras")}
                className={`px-2.5 py-1.5 inline-flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "eras"
                    ? "bg-accent/20 text-ink"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Layers className="w-3 h-3 text-accent-hi" />
                <span>Four-Era Blueprint (77 Slots)</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("arteries")}
                className={`px-2.5 py-1.5 border-l border-hairline inline-flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "arteries"
                    ? "bg-accent/20 text-ink"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Route className="w-3 h-3 text-status-active" />
                <span>Trade Arteries &amp; Distance Physics</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {busyLabel && (
                <span className="text-accent-hi animate-pulse">{busyLabel}</span>
              )}
              <button
                type="button"
                disabled={isBusy || eraSummaries[0].missing + eraSummaries[1].missing === 0}
                onClick={() => void handleStageUpToEra(1)}
                title="Loads Era 0 built baseline + Era I Bright Gate & A 2 Ocellus (skips already-present assets)"
                className="px-2.5 py-1.5 border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/25 text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Compass className="w-3 h-3 text-status-complete" />
                <span>Stage Era 0 + Era I</span>
              </button>
              <button
                type="button"
                disabled={isBusy || totals.missing === 0}
                onClick={() => void handleStageAll()}
                title="Stages all 77 verified slots (Era 0 through Era IV) into the active layer without duplicating existing assets"
                className="px-2.5 py-1.5 border border-accent/60 bg-accent/18 hover:bg-accent/28 text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Download className="w-3 h-3 text-accent-hi" />
                <span>
                  {totals.missing === 0
                    ? "Full Plan Staged"
                    : `Stage Full Plan (+${totals.missing})`}
                </span>
              </button>
              {totals.unbuiltAccordIds.length > 0 && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleClearUnbuilt()}
                  title="Removes only unbuilt Two-Light Accord items from the active layer (preserves Built and custom plans)"
                  className="px-2.5 py-1.5 border border-status-critical/45 bg-status-critical/10 hover:bg-status-critical/20 text-status-critical inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear Unbuilt ({totals.unbuiltAccordIds.length})</span>
                </button>
              )}
            </div>
          </div>

          {viewMode === "eras" ? (
            <div className="space-y-3">
              {/* 5-Era Selector Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5 font-mono-tabular">
                {eraSummaries.map((era) => {
                  const isSel = era.id === effectiveSelectedEra;
                  const isDone = era.completion.state === "done";
                  const builtPct =
                    era.total > 0 ? Math.round((era.built / era.total) * 100) : 0;
                  const cardTone = isDone
                    ? isSel
                      ? "bg-status-complete/14 border-status-complete/85"
                      : "bg-status-complete/7 border-status-complete/45 hover:bg-status-complete/12"
                    : isSel
                      ? "bg-surface-elevated border-accent/70"
                      : "bg-surface-canvas border-hairline hover:bg-surface-panel";
                  return (
                    <div
                      key={era.id}
                      className={`p-2.5 border transition-colors flex flex-col justify-between gap-2 ${cardTone}`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedEra(era.id)}
                        className="text-left space-y-1.5 cursor-pointer w-full"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className="text-micro font-semibold uppercase tracking-wider inline-flex items-center gap-1"
                            style={{ color: isDone ? "#4FB39A" : era.accent }}
                          >
                            {isDone && (
                              <CheckCircle2 className="w-3 h-3 text-status-complete shrink-0" />
                            )}
                            <span>{era.code}</span>
                          </span>
                          <span className="text-micro text-ink-secondary">
                            {era.loaded}/{era.total} staged
                          </span>
                        </div>
                        <div className="text-caption font-sans font-semibold text-ink leading-snug line-clamp-2">
                          {era.title}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span
                            className={`px-1.5 py-0.5 text-micro uppercase border inline-flex items-center gap-1 ${eraCompletionBadgeClass(
                              era.completion.state
                            )}`}
                          >
                            {isDone && <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />}
                            <span>
                              {eraCompletionBadgeText(
                                era.completion.state,
                                era.built,
                                era.total
                              )}
                            </span>
                          </span>
                          <span className="text-micro text-ink-tertiary">
                            ~{Math.round(era.totalTons / 1000).toLocaleString()}k t
                          </span>
                        </div>
                        <div
                          className="h-1 w-full bg-surface-elevated overflow-hidden"
                          title={`${era.built}/${era.total} built (${builtPct}%)`}
                        >
                          <div
                            className="h-full transition-all"
                            style={{
                              width: `${builtPct}%`,
                              backgroundColor: isDone ? "#4FB39A" : era.accent,
                            }}
                          />
                        </div>
                      </button>

                      <div className="pt-1 border-t border-hairline/70 flex items-center justify-between gap-1.5 text-micro">
                        <span className="text-ink-tertiary uppercase">
                          {era.completion.isOverridden ? "Override" : "Auto"}
                        </span>
                        <select
                          aria-label={`${era.code} completion override`}
                          value={era.override ?? "auto"}
                          onChange={(e) =>
                            handleEraOverrideChange(
                              era.id,
                              e.target.value as EraCompletionOverride
                            )
                          }
                          className="bg-surface-canvas border border-hairline px-1.5 py-0.5 text-micro text-ink cursor-pointer focus:outline-none focus:border-accent"
                        >
                          <option value="auto">Auto</option>
                          <option value="planned">Planned</option>
                          <option value="in_progress">In Progress</option>
                          <option value="done">Done</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Selected Era Detail & Slot Preview */}
              {activeEraSummary && (
                <div
                  className={`bg-surface-canvas border p-3 space-y-2.5 ${
                    activeEraIsDone
                      ? "border-status-complete/50"
                      : "border-hairline"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-hairline pb-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="text-micro font-mono-tabular font-semibold uppercase px-1.5 py-0.5 border inline-flex items-center gap-1"
                          style={{
                            color: activeEraIsDone
                              ? "#4FB39A"
                              : activeEraSummary.accent,
                            borderColor: `${
                              activeEraIsDone
                                ? "#4FB39A"
                                : activeEraSummary.accent
                            }66`,
                            backgroundColor: `${
                              activeEraIsDone
                                ? "#4FB39A"
                                : activeEraSummary.accent
                            }18`,
                          }}
                        >
                          {activeEraIsDone && (
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                          )}
                          <span>{activeEraSummary.code}</span>
                        </span>
                        <span className="text-xs font-display font-semibold text-ink">
                          {activeEraSummary.title}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-micro font-mono-tabular uppercase border ${eraCompletionBadgeClass(
                            activeEraSummary.completion.state
                          )}`}
                        >
                          {eraCompletionBadgeText(
                            activeEraSummary.completion.state,
                            activeEraSummary.built,
                            activeEraSummary.total
                          )}
                        </span>
                        <span className="text-micro font-mono-tabular text-ink-secondary">
                          {activeEraSummary.targetStatsNote}
                        </span>
                      </div>
                      <p className="text-caption text-ink-secondary leading-relaxed">
                        {activeEraSummary.goal}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeEraIsDone && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleDoneEraExpand(activeEraSummary.id)
                          }
                          className="px-2 py-1 text-micro font-mono-tabular border border-status-complete/50 bg-status-complete/10 hover:bg-status-complete/20 text-status-complete inline-flex items-center gap-1 cursor-pointer"
                        >
                          {showActiveEraSlots ? (
                            <>
                              <ChevronDown className="w-3 h-3" />
                              <span>Collapse Slots</span>
                            </>
                          ) : (
                            <>
                              <ChevronRight className="w-3 h-3" />
                              <span>Expand {activeEraSummary.total} Slots</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy || activeEraSummary.missing === 0}
                        onClick={() => void handleStageSingleEra(activeEraSummary.id)}
                        className="px-2.5 py-1 text-micro font-mono-tabular border border-accent/55 bg-accent/15 hover:bg-accent/25 text-ink inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {activeEraSummary.missing === 0 ? (
                          <>
                            <CheckCircle2 className="w-3 h-3 text-status-complete" />
                            <span>{activeEraSummary.code} Loaded</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3 text-accent-hi" />
                            <span>
                              Stage {activeEraSummary.code} (+{activeEraSummary.missing})
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {!showActiveEraSlots ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleDoneEraExpand(activeEraSummary.id)
                      }
                      className="w-full py-2 px-2.5 bg-status-complete/8 border border-status-complete/30 hover:bg-status-complete/14 text-left flex items-center justify-between gap-2 font-mono-tabular text-micro text-status-complete cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {activeEraSummary.code} marked Done (
                          {activeEraSummary.built}/{activeEraSummary.total} built
                          · {activeEraSummary.loaded}/{activeEraSummary.total}{" "}
                          staged)
                        </span>
                      </span>
                      <span className="text-micro text-ink-secondary">
                        Click to expand slots
                      </span>
                    </button>
                  ) : (
                    <div className="max-h-[220px] overflow-y-auto divide-y divide-hairline/50 font-mono-tabular text-micro">
                      {activeEraSummary.entries.map((entry) => {
                        const body = bodyById.get(entry.bodyId);
                        const fac = facByKey.get(entry.facilityKey);
                        const existing = findMatchingExistingPlan(entry, plans);
                        const showSunGateBuiltAction =
                          entry.id === SUNGATE_PLAN_ID &&
                          Boolean(existing) &&
                          existing!.status !== "built";
                        return (
                          <div
                            key={entry.id}
                            className="py-1.5 px-1.5 flex flex-wrap items-center justify-between gap-2 hover:bg-surface-elevated/60"
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                              {existing ? (
                                <select
                                  aria-label={`Status for ${entry.customName}`}
                                  disabled={isBusy}
                                  value={
                                    existing.status === "built" ||
                                    existing.status === "active"
                                      ? existing.status
                                      : "planned"
                                  }
                                  onChange={(e) =>
                                    void onSetPlanStatus(
                                      existing,
                                      e.target.value as ConstructionPlanItem["status"]
                                    )
                                  }
                                  className={`px-1.5 py-0.5 text-micro uppercase border cursor-pointer focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed ${
                                    existing.status === "built"
                                      ? "border-status-complete/60 bg-status-complete/12 text-status-complete"
                                      : existing.status === "active"
                                        ? "border-status-active/60 bg-status-active/12 text-status-active"
                                        : "border-accent/50 bg-accent/12 text-accent-hi"
                                  }`}
                                >
                                  <option value="planned">Planned</option>
                                  <option value="active">In Progress</option>
                                  <option value="built">Done (Built)</option>
                                </select>
                              ) : (
                                <span className="px-1 py-0.25 text-micro uppercase border border-hairline bg-surface-panel text-ink-tertiary">
                                  unloaded
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => onSelectBody(entry.bodyId)}
                                className="text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <MapPin className="w-2.5 h-2.5" />
                                <span>{shortBody(body, entry.bodyId, systemName)}</span>
                              </button>
                              <span className="text-ink font-medium">
                                {entry.customName}
                              </span>
                              <span className="text-micro text-ink-secondary">
                                {fac?.name ?? entry.facilityKey} · {entry.slotKind}
                              </span>
                              {showSunGateBuiltAction && existing && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void onSetPlanStatus(existing, "built")
                                  }
                                  className="px-2 py-0.5 text-micro border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/28 text-ink inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <CheckCircle2 className="w-2.5 h-2.5 text-status-complete" />
                                  <span>Mark Sun-Gate Built</span>
                                </button>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-micro text-ink-secondary shrink-0">
                              <span className="text-ink-tertiary hidden md:inline">
                                {entry.realm}
                              </span>
                              <span>
                                {fac
                                  ? `${(fac.estimatedTons / 1000).toFixed(1)}k t`
                                  : "--"}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="text-micro font-mono-tabular text-ink-tertiary">
                {MASTER_PLAN_META.reserveSlotsNote}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {MASTER_PLAN_ARTERIES.map((art) => (
                <div
                  key={art.id}
                  className="bg-surface-canvas border border-hairline p-3 space-y-1.5"
                  style={{ borderLeft: `2px solid ${art.accent}` }}
                >
                  <div className="flex items-center justify-between gap-2 font-mono-tabular">
                    <span className="text-xs font-semibold text-ink">
                      {art.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectBody(art.focusBodyId)}
                      className="px-1.5 py-0.5 text-micro border border-hairline bg-surface-panel text-accent-hi hover:border-accent cursor-pointer"
                    >
                      {art.distanceLabel} · Inspect
                    </button>
                  </div>
                  <div className="text-micro font-mono-tabular text-ink-secondary">
                    {art.route}
                  </div>
                  <div className="text-micro font-mono-tabular text-accent-hi">
                    Hulls: {art.shipProfile}
                  </div>
                  <p className="text-caption text-ink leading-snug">
                    <strong className="text-ink">Mechanics:</strong>{" "}
                    {art.mechanicalRole}
                  </p>
                  <p className="text-caption text-ink-secondary leading-snug">
                    <strong className="text-ink">Identity:</strong>{" "}
                    {art.narrativeRole}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
