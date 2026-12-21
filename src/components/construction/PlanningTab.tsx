import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Globe2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Cartographic3DView } from "../map3d/Cartographic3DView";
import {
  BodyObservedAssetsPanel,
  ObservedAssetsBar,
} from "./ObservedAssetsPanels";
import { TrailblazerSlotsPanel } from "./TrailblazerSlotsPanel";
import { RenameArxCalculatorPanel } from "./RenameArxCalculatorPanel";
import {
  formatCommodityDisplayName,
  groupByCommodityCategory,
} from "../../lib/commodities/catalog";
import { resolveSlotSurvey } from "../../lib/trailblazers/buildingSlots";
import {
  bindSignalToBody,
  bindStationToBody,
  deletePlanItem,
  isTauriRuntime,
  syncHip88323PublicAssets,
  updateBodySlots,
  upsertPlanItem,
} from "../../lib/ipc";
import {
  buildObservedAssetsIndex,
  computeSystemEconomyMatrix,
  getBodyNaturalProfile,
  predictBodyEconomy,
  stripConstructionPrefix,
  type ConstructionPlanItem,
  type ObservedBodyAsset,
  type PlanLedgerSummary,
  type TrailblazersCatalog,
} from "../../lib/trailblazers/planner";
import type {
  ActiveDepot,
  DataLayer,
  FleetCarrier,
  StationInfo,
  SurfacePoi,
  SystemBody,
  SystemSignal,
} from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { economyColor } from "../status/StationEconomiesPanel";

interface PlanningTabProps {
  bodies: readonly SystemBody[];
  stations: readonly StationInfo[];
  signals: readonly SystemSignal[];
  surfacePois: readonly SurfacePoi[];
  plans: readonly ConstructionPlanItem[];
  depots: readonly ActiveDepot[];
  carriers: readonly FleetCarrier[];
  catalog: TrailblazersCatalog | null;
  ledger: PlanLedgerSummary | null;
  activeLayer: DataLayer;
  localOnlyMode: boolean;
  publicAssetsSyncedAt: string | null;
  cmdrName: string | null;
  onRefresh: () => Promise<void>;
  onFocusBody: (bodyId: number) => void;
  onOpenSourcing: (target: { name: string; deficit: number }) => void;
}

const STAR_GROUPS = [
  { id: "A", label: "Star A" },
  { id: "B", label: "Star B" },
  { id: "C", label: "Star C" },
  { id: "BC", label: "Cluster BC" },
] as const;

function classifyStarGroup(body: SystemBody): "A" | "B" | "C" | "BC" {
  const short = body.name.replace(/^HIP 88323\s*/i, "").trim();
  if (short.startsWith("BC")) return "BC";
  if (short.startsWith("B")) return "B";
  if (short.startsWith("C")) return "C";
  return "A";
}

function shortBodyLabel(name: string): string {
  return name.replace(/^HIP 88323\s*/i, "").trim() || name;
}

export function PlanningTab({
  bodies,
  stations,
  signals,
  surfacePois,
  plans,
  depots,
  carriers,
  catalog,
  ledger,
  activeLayer,
  localOnlyMode,
  publicAssetsSyncedAt,
  cmdrName,
  onRefresh,
  onFocusBody,
  onOpenSourcing,
}: PlanningTabProps) {
  const physicalBodies = useMemo(
    () => bodies.filter((b) => b.bodyType !== "Barycentre"),
    [bodies]
  );

  const [selectedBodyId, setSelectedBodyId] = useState<number>(23); // HIP 88323 B 3 default
  const [slotKind, setSlotKind] = useState<"orbital" | "surface">("orbital");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [facilityKey, setFacilityKey] = useState<string>("starport_coriolis");
  const [customName, setCustomName] = useState<string>("");
  const [status, setStatus] = useState<"planned" | "active" | "built">("planned");
  const [showSystemQueue, setShowSystemQueue] = useState<boolean>(false);
  const [showEmbeddedMap, setShowEmbeddedMap] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [syncingPublic, setSyncingPublic] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [bindSelections, setBindSelections] = useState<Record<string, number>>({});
  const autoSyncedOnceRef = useRef(false);

  const starGroupsCollapse = useCollapsibleSet("planning.starGroups");
  const panelCollapse = useCollapsibleSet("planning.panels", [
    "econ_matrix",
    "blueprint_haul",
    "unlinked_assets",
  ]);
  const starGroupIds = useMemo(() => STAR_GROUPS.map((g) => g.id), []);
  const allGroupsCollapsed = starGroupsCollapse.allCollapsed(starGroupIds);

  const slotCapByBodyId = useMemo(() => {
    const resolved = resolveSlotSurvey(bodies);
    return new Map(resolved.map((e) => [e.bodyId, e]));
  }, [bodies]);

  const bodyById = useMemo(
    () => new Map(bodies.map((b) => [b.bodyId, b])),
    [bodies]
  );
  const facByKey = useMemo(
    () => new Map((catalog?.facilities ?? []).map((f) => [f.key, f])),
    [catalog]
  );

  const selectedBody =
    bodyById.get(selectedBodyId) ?? physicalBodies[0] ?? null;

  const groupedBodies = useMemo(() => {
    const groups: Record<"A" | "B" | "C" | "BC", SystemBody[]> = {
      A: [],
      B: [],
      C: [],
      BC: [],
    };
    for (const b of physicalBodies) {
      groups[classifyStarGroup(b)].push(b);
    }
    return groups;
  }, [physicalBodies]);

  const plansByBody = useMemo(() => {
    const m = new Map<number, ConstructionPlanItem[]>();
    for (const p of plans) {
      const list = m.get(p.bodyId) ?? [];
      list.push(p);
      m.set(p.bodyId, list);
    }
    return m;
  }, [plans]);

  const observed = useMemo(
    () =>
      buildObservedAssetsIndex(
        bodies,
        stations,
        depots,
        signals,
        surfacePois,
        catalog
      ),
    [bodies, stations, depots, signals, surfacePois, catalog]
  );

  const observedTotals = useMemo(() => {
    let built = 0;
    let active = 0;
    for (const list of observed.byBody.values()) {
      for (const a of list) {
        if (a.state === "built") built++;
        else active++;
      }
    }
    for (const a of observed.unlinked) {
      if (a.state === "built") built++;
      else active++;
    }
    return {
      built,
      active,
      bodiesWithBuilds: observed.byBody.size,
      unlinked: observed.unlinked.length,
    };
  }, [observed]);

  const handleSyncPublicAssets = async (silent = false) => {
    if (localOnlyMode || syncingPublic) return;
    setSyncingPublic(true);
    if (!silent) {
      setPlanError(null);
      setSyncNote(null);
    }
    try {
      const res = await syncHip88323PublicAssets();
      await onRefresh();
      if (!silent) {
        const warnSuffix =
          res.warnings.length > 0 ? ` (${res.warnings[0]})` : "";
        setSyncNote(
          `Synced ${res.stationsUpserted} public assets across ${res.bodiesMatched} bodies (Spansh: ${res.spanshStations}, Ardent: ${res.ardentStations})${warnSuffix}`
        );
      }
    } catch (err) {
      if (!silent) {
        setPlanError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSyncingPublic(false);
    }
  };

  // One-time gentle read-only cache fill on first open when never synced and Local-Only Mode is off
  useEffect(() => {
    if (autoSyncedOnceRef.current) return;
    if (!isTauriRuntime() || localOnlyMode || publicAssetsSyncedAt) return;
    autoSyncedOnceRef.current = true;
    void handleSyncPublicAssets(true);
  }, [localOnlyMode, publicAssetsSyncedAt]);

  const handleImportObservedToPlan = async (asset: ObservedBodyAsset) => {
    if (asset.bodyId == null) return;
    setSaving(true);
    setPlanError(null);
    try {
      const item: ConstructionPlanItem = {
        id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        layer: activeLayer,
        bodyId: asset.bodyId,
        slotKind: asset.slotKind,
        slotIndex: plans.filter(
          (p) => p.bodyId === asset.bodyId && p.slotKind === asset.slotKind
        ).length,
        facilityKey: asset.suggestedFacilityKey,
        customName: asset.cleanName,
        status: asset.state === "active" ? "active" : "built",
        priority: plans.length,
        notes: `Imported from ${asset.source} (${asset.stationType})`,
        updatedBy: cmdrName,
        updatedAt: new Date().toISOString(),
      };
      await upsertPlanItem(item);
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleBindUnlinkedAsset = async (asset: ObservedBodyAsset) => {
    const targetBodyId = bindSelections[asset.key] ?? selectedBody?.bodyId;
    if (targetBodyId == null) return;
    setSaving(true);
    setPlanError(null);
    try {
      if (asset.marketId != null) {
        await bindStationToBody(asset.marketId, targetBodyId);
      } else if (asset.signalKey) {
        await bindSignalToBody(asset.signalKey, targetBodyId);
      }
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const selectedObservedAssets = useMemo(
    () => (selectedBody ? observed.byBody.get(selectedBody.bodyId) ?? [] : []),
    [observed, selectedBody]
  );

  const selectedPlanCleanNames = useMemo(() => {
    const set = new Set<string>();
    if (!selectedBody) return set;
    for (const p of plansByBody.get(selectedBody.bodyId) ?? []) {
      if (p.customName) {
        set.add(stripConstructionPrefix(p.customName).toLowerCase());
      }
    }
    return set;
  }, [plansByBody, selectedBody]);

  const prediction = useMemo(() => {
    if (!selectedBody || !catalog) return null;
    return predictBodyEconomy(selectedBody, plans, catalog);
  }, [selectedBody, plans, catalog]);

  const economyMatrix = useMemo(() => {
    if (!catalog || plans.length === 0) return [];
    return computeSystemEconomyMatrix(bodies, plans, catalog);
  }, [bodies, plans, catalog]);

  const locationFacilities = useMemo(() => {
    return (catalog?.facilities ?? []).filter((f) => f.location === slotKind);
  }, [catalog, slotKind]);

  const categories = useMemo(() => {
    const set = new Set(locationFacilities.map((f) => f.category));
    return ["all", ...set];
  }, [locationFacilities]);

  const filteredFacilities = useMemo(() => {
    if (categoryFilter === "all") return locationFacilities;
    return locationFacilities.filter((f) => f.category === categoryFilter);
  }, [locationFacilities, categoryFilter]);

  const activeFacility =
    facByKey.get(facilityKey) ?? filteredFacilities[0] ?? null;

  const handleSelectBody = (body: SystemBody) => {
    setSelectedBodyId(body.bodyId);
    if (!body.landable && slotKind === "surface") {
      setSlotKind("orbital");
      setCategoryFilter("all");
      const firstOrb = catalog?.facilities.find((f) => f.location === "orbital");
      if (firstOrb) setFacilityKey(firstOrb.key);
    }
  };

  const handleSlotKindChange = (nextKind: "orbital" | "surface") => {
    setSlotKind(nextKind);
    setCategoryFilter("all");
    const first = catalog?.facilities.find((f) => f.location === nextKind);
    if (first) setFacilityKey(first.key);
  };

  const handleAddPlan = async () => {
    if (!selectedBody || !activeFacility) return;
    setSaving(true);
    setPlanError(null);
    try {
      const item: ConstructionPlanItem = {
        id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        layer: activeLayer,
        bodyId: selectedBody.bodyId,
        slotKind,
        slotIndex: plans.filter(
          (p) => p.bodyId === selectedBody.bodyId && p.slotKind === slotKind
        ).length,
        facilityKey: activeFacility.key,
        customName: customName.trim() || null,
        status,
        priority: plans.length,
        notes: null,
        updatedBy: cmdrName,
        updatedAt: new Date().toISOString(),
      };
      await upsertPlanItem(item);
      setCustomName("");
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCycleStatus = async (item: ConstructionPlanItem) => {
    const next =
      item.status === "planned"
        ? "active"
        : item.status === "active"
          ? "built"
          : "planned";
    try {
      await upsertPlanItem({ ...item, status: next });
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleShiftPriority = async (
    item: ConstructionPlanItem,
    delta: -1 | 1
  ) => {
    const ordered = [...plans].sort((a, b) => a.priority - b.priority);
    const idx = ordered.findIndex((p) => p.id === item.id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ordered.length) return;
    const neighbor = ordered[targetIdx];
    try {
      await Promise.all([
        upsertPlanItem({ ...item, priority: targetIdx }),
        upsertPlanItem({ ...neighbor, priority: idx }),
      ]);
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deletePlanItem(id);
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSlotCapChange = async (
    kind: "orbital" | "surface",
    rawVal: string
  ) => {
    if (!selectedBody) return;
    const parsed = rawVal.trim() === "" ? null : Math.max(0, parseInt(rawVal, 10));
    if (parsed !== null && Number.isNaN(parsed)) return;
    try {
      await updateBodySlots(
        selectedBody.bodyId,
        kind === "orbital" ? parsed : selectedBody.orbitalSlots,
        kind === "surface" ? parsed : selectedBody.surfaceSlots
      );
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    }
  };

  const displayedPlans = useMemo(() => {
    const list = showSystemQueue
      ? [...plans]
      : [...(selectedBody ? plansByBody.get(selectedBody.bodyId) ?? [] : [])];
    const rank = { built: 0, active: 1, planned: 2 };
    return list.sort((a, b) => rank[a.status] - rank[b.status] || a.priority - b.priority);
  }, [plans, plansByBody, selectedBody, showSystemQueue]);

  const statusCounts = useMemo(() => {
    let built = 0;
    let active = 0;
    let planned = 0;
    for (const p of plans) {
      if (p.status === "built") built++;
      else if (p.status === "active") active++;
      else planned++;
    }
    return { built, active, planned };
  }, [plans]);

  return (
    <div className="space-y-4">
      {/* 4-Card Architect Ledger Command Strip */}
      {ledger && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div
            className={`relic-kpi px-4 py-3.5 space-y-1.5 ${
              ledger.t2Balance < 0
                ? "border-t-2 border-t-[#D93848]"
                : "border-t-2 border-t-[#4FB39A]"
            }`}
          >
            <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
              Tier 2 Construction Points
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span
                className={`text-2xl font-semibold ${
                  ledger.t2Balance < 0 ? "text-[#F04E5E]" : "text-[#4FB39A]"
                }`}
              >
                {ledger.t2Balance >= 0
                  ? `+${ledger.t2Balance}`
                  : ledger.t2Balance}
              </span>
              <span className="text-[11px] text-[#9AA3B8]">
                +{ledger.t2Earned} / -{ledger.t2Spent}
              </span>
            </div>
            <div className="text-[11px] text-[#656E85]">
              Earned from T1 builds · Spent on T2 ports
            </div>
          </div>

          <div
            className={`relic-kpi px-4 py-3.5 space-y-1.5 ${
              ledger.t3Balance < 0
                ? "border-t-2 border-t-[#D93848]"
                : "border-t-2 border-t-[#3B9EFF]"
            }`}
          >
            <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
              Tier 3 Construction Points
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span
                className={`text-2xl font-semibold ${
                  ledger.t3Balance < 0 ? "text-[#F04E5E]" : "text-[#6CC6FF]"
                }`}
              >
                {ledger.t3Balance >= 0
                  ? `+${ledger.t3Balance}`
                  : ledger.t3Balance}
              </span>
              <span className="text-[11px] text-[#9AA3B8]">
                +{ledger.t3Earned} / -{ledger.t3Spent}
              </span>
            </div>
            <div className="text-[11px] text-[#656E85]">
              Earned from T2 builds · Spent on T3 ports
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-[#D99B38] px-4 py-3.5 space-y-1.5">
            <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
              Next Major Port Escalation
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span className="text-xl font-semibold text-[#EEF1F7] whitespace-nowrap">
                {ledger.nextTier2PortCost} T2{" "}
                <span className="text-xs text-[#656E85]">/</span>{" "}
                <span className="text-[#6CC6FF]">
                  {ledger.nextTier3PortCost} T3
                </span>
              </span>
              <span
                className={`text-[10px] whitespace-nowrap ${
                  ledger.additionalTieredPorts >= 2
                    ? "text-[#F5C97B]"
                    : "text-[#4FB39A]"
                }`}
              >
                {ledger.additionalTieredPorts >= 2
                  ? "Escalating"
                  : `${2 - ledger.additionalTieredPorts} grace left`}
              </span>
            </div>
            <div className="text-[11px] text-[#656E85]">
              {ledger.additionalTieredPorts} post-claim T2/T3 port
              {ledger.additionalTieredPorts === 1 ? "" : "s"} queued
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-[#3A445B] px-4 py-3.5 space-y-1.5">
            <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
              Blueprint Queue &amp; Haulage
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span className="text-2xl font-semibold text-[#EEF1F7]">
                {plans.length}{" "}
                <span className="text-xs font-normal text-[#9AA3B8]">slots</span>
              </span>
              <span className="text-[11px] text-[#6CC6FF]">
                {ledger.remainingPlannedTons.toLocaleString()} t left
              </span>
            </div>
            <div className="text-[11px] font-mono-tabular text-[#9AA3B8]">
              <span className="text-[#4FB39A]">{statusCounts.built} built</span>
              {" · "}
              <span className="text-[#F5C97B]">{statusCounts.active} active</span>
              {" · "}
              <span className="text-[#6CC6FF]">
                {statusCounts.planned} planned
              </span>
            </div>
          </div>
        </section>
      )}

      {planError && (
        <div className="p-3 border border-[#D93848]/60 bg-[#D93848]/10 text-xs font-mono-tabular text-[#FFD4D8]">
          {planError}
        </div>
      )}

      {/* System Validation Warnings */}
      {ledger && ledger.warnings.length > 0 && (
        <section className="bg-[#D99B38]/10 border border-[#D99B38]/45 p-3 space-y-1 font-mono-tabular text-[11px] text-[#D99B38]">
          {ledger.warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </section>
      )}

      {/* Body-Centric Architect Two-Pane Board */}
      <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-4 items-start">
        {/* Left Pane: HIP 88323 Body Roster */}
        <aside className="relic-panel max-h-[300px] lg:max-h-[700px] overflow-y-auto">
          <div className="px-3.5 py-2.5 border-b border-[#242936] flex items-center justify-between sticky top-0 bg-[#101218] z-10">
            <span className="text-[11px] font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
              HIP 88323 Bodies ({physicalBodies.length})
            </span>
            <button
              type="button"
              onClick={() =>
                allGroupsCollapsed
                  ? starGroupsCollapse.expandAll()
                  : starGroupsCollapse.collapseAll(starGroupIds)
              }
              className="text-[10px] font-mono-tabular text-[#6CC6FF] hover:text-[#EDF2FA] uppercase cursor-pointer"
            >
              {allGroupsCollapsed ? "Expand All" : "Minimize All"}
            </button>
          </div>

          <div className="divide-y divide-[#242936]/70">
            {STAR_GROUPS.map((grp) => {
              const list = groupedBodies[grp.id];
              if (list.length === 0) return null;
              const grpCollapsed = starGroupsCollapse.isCollapsed(grp.id);
              return (
                <div key={grp.id}>
                  <button
                    type="button"
                    onClick={() => starGroupsCollapse.toggle(grp.id)}
                    className="w-full px-3.5 py-1.5 bg-[#090A0D]/80 text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#6CC6FF] border-b border-[#242936]/60 flex items-center justify-between hover:bg-[#161922]/60 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {grpCollapsed ? (
                        <ChevronRight className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                      <span>
                        {grp.label} ({list.length})
                      </span>
                    </span>
                    <span className="text-[9px] text-[#8B93A7]">
                      {grpCollapsed ? "SHOW" : "O / S"}
                    </span>
                  </button>
                  {!grpCollapsed && (
                  <div className="divide-y divide-[#242936]/40">
                    {list.map((b) => {
                      const bPlans = plansByBody.get(b.bodyId) ?? [];
                      const orbUsed = bPlans.filter((p) => p.slotKind === "orbital").length;
                      const surfUsed = bPlans.filter((p) => p.slotKind === "surface").length;
                      const bObserved = observed.byBody.get(b.bodyId) ?? [];
                      const builtObsCount = bObserved.filter((a) => a.state === "built").length;
                      const activeObsCount = bObserved.filter((a) => a.state === "active").length;
                      const surfObsCount = bObserved.filter((a) => a.slotKind === "surface").length;
                      const humanSigCount = observed.humanSignalsByBody.get(b.bodyId) ?? 0;
                      const unexplainedHuman = Math.max(0, humanSigCount - surfObsCount);
                      const nat = getBodyNaturalProfile(b);
                      const isSel = selectedBody?.bodyId === b.bodyId;

                      return (
                        <button
                          key={b.bodyId}
                          type="button"
                          onClick={() => handleSelectBody(b)}
                          className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSel
                              ? "bg-[#3B9EFF]/12 border-l-2 border-l-[#3B9EFF]"
                              : "hover:bg-[#161922]/70 border-l-2 border-l-transparent"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-xs font-mono-tabular font-semibold ${
                                  isSel ? "text-[#EDF2FA]" : "text-[#E6E8EE]"
                                }`}
                              >
                                {shortBodyLabel(b.name)}
                              </span>
                              <span className="text-[9px] font-mono-tabular text-[#8B93A7] truncate">
                                {nat.primaryLabel}
                              </span>
                              {builtObsCount > 0 && (
                                <span
                                  title="Confirmed built station/settlement/installation observed on this body"
                                  className="px-1 text-[9px] font-mono-tabular bg-[#4FB39A]/15 border border-[#4FB39A]/45 text-[#4FB39A]"
                                >
                                  {builtObsCount} BUILT
                                </span>
                              )}
                              {activeObsCount > 0 && (
                                <span
                                  title="Active incomplete construction depot on this body"
                                  className="px-1 text-[9px] font-mono-tabular bg-[#D93848]/20 border border-[#D93848]/50 text-[#FF8A95]"
                                >
                                  {activeObsCount} LIVE
                                </span>
                              )}
                              {unexplainedHuman > 0 && (
                                <span
                                  title={`DSS detected ${humanSigCount} Human surface signal(s) (${unexplainedHuman} not matched to a known settlement yet — may include random POIs)`}
                                  className="px-1 text-[9px] font-mono-tabular bg-[#D99B38]/15 border border-[#D99B38]/40 text-[#F5C97B]"
                                >
                                  HUM {humanSigCount}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-[9.5px] font-mono-tabular text-[#656E85]">
                              {b.landable && (
                                <span className="text-[#4FB39A]/85">Landable</span>
                              )}
                              {b.rings.length > 0 && (
                                <span className="text-[#D99B38]/90">Rings</span>
                              )}
                              {b.volcanismType &&
                                !b.volcanismType.toLowerCase().includes("no volcanism") && (
                                  <span className="text-[#F04E5E]/85">Volcanic</span>
                                )}
                            </div>
                          </div>

                          <div className="text-[10px] font-mono-tabular text-right shrink-0">
                            {(() => {
                              const cap = slotCapByBodyId.get(b.bodyId);
                              const orbCap = b.orbitalSlots ?? cap?.orbital ?? null;
                              const surfCap =
                                b.surfaceSlots ??
                                (b.landable ? (cap?.planetary ?? null) : 0);
                              return (
                                <>
                                  <div className="text-[#E6E8EE]">
                                    O {orbUsed}
                                    {orbCap != null ? `/${orbCap}` : ""}
                                  </div>
                                  <div className="text-[#8B93A7]">
                                    S {surfUsed}
                                    {surfCap != null ? `/${surfCap}` : ""}
                                  </div>
                                </>
                              );
                            })()}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Pane: Selected Body Architect Inspector */}
        {selectedBody && (
          <div className="min-w-0 space-y-3">
            {showEmbeddedMap && (
              <section className="bg-[#07080B] border border-[#3B9EFF]/40 overflow-hidden flex flex-col">
                <div className="px-3 py-1.5 bg-[#101218] border-b border-[#242936] flex items-center justify-between text-[10px] font-mono-tabular">
                  <span className="text-[#6CC6FF] uppercase tracking-wider inline-flex items-center gap-1.5">
                    <Globe2 className="w-3 h-3" />
                    <span>Interactive 3D System Map — Click any orbiting body to select for slot planning</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowEmbeddedMap(false)}
                    className="text-[#8B93A7] hover:text-[#EDF2FA] uppercase cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="h-[360px] flex flex-col min-h-0">
                  <Cartographic3DView
                    embedded
                    onSelectBody={(id) => setSelectedBodyId(id)}
                  />
                </div>
              </section>
            )}
            {/* Selected Body Header + Slot Cap Controls */}
            <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-[#EDF2FA] font-mono-tabular">
                      {selectedBody.name}
                    </h2>
                    <button
                      type="button"
                      onClick={() => onFocusBody(selectedBody.bodyId)}
                      className="px-2 py-0.5 text-[10px] font-mono-tabular bg-[#161922] border border-[#242936] text-[#6CC6FF] hover:border-[#3B9EFF] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Focus 3D</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowEmbeddedMap((v) => !v)}
                      title="Toggle embedded interactive 3D System Map (click any orbiting body to plan slots)"
                      className={`px-2 py-0.5 text-[10px] font-mono-tabular border inline-flex items-center gap-1 cursor-pointer ${
                        showEmbeddedMap
                          ? "bg-[#3B9EFF]/20 border-[#3B9EFF]/70 text-[#EDF2FA]"
                          : "bg-[#161922] border-[#242936] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]"
                      }`}
                    >
                      <Globe2 className="w-3 h-3" />
                      <span>{showEmbeddedMap ? "Hide 3D Picker" : "3D Map Picker"}</span>
                    </button>
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[#8B93A7] mt-0.5">
                    {selectedBody.subType ?? selectedBody.bodyType} ·{" "}
                    {selectedBody.landable ? "Landable" : "Orbital Only"}
                    {selectedBody.gravityG != null
                      ? ` · ${selectedBody.gravityG.toFixed(2)}G`
                      : ""}
                    {selectedBody.distanceToArrivalLs != null
                      ? ` · ${Math.round(selectedBody.distanceToArrivalLs).toLocaleString()} LS`
                      : ""}
                  </div>
                </div>

                {/* Per-body max slot inputs persisted to SQLite */}
                <div className="flex items-center gap-3 font-mono-tabular text-[11px]">
                  <label className="flex items-center gap-1.5 text-[#8B93A7]">
                    <span>Orb Slots</span>
                    <input
                      type="number"
                      min={0}
                      max={12}
                      value={selectedBody.orbitalSlots ?? ""}
                      placeholder="--"
                      onChange={(e) =>
                        void handleSlotCapChange("orbital", e.target.value)
                      }
                      className="w-14 px-2 py-1 bg-[#090A0D] border border-[#242936] text-[#EDF2FA] text-center"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[#8B93A7]">
                    <span>Surf Slots</span>
                    <input
                      type="number"
                      min={0}
                      max={12}
                      disabled={!selectedBody.landable}
                      value={
                        selectedBody.surfaceSlots ??
                        (!selectedBody.landable ? 0 : "")
                      }
                      placeholder="--"
                      onChange={(e) =>
                        void handleSlotCapChange("surface", e.target.value)
                      }
                      className="w-14 px-2 py-1 bg-[#090A0D] border border-[#242936] text-[#EDF2FA] text-center disabled:opacity-50"
                    />
                  </label>
                </div>
              </div>

              {/* Predicted Market Links & Economy Mix */}
              {prediction && (
                <div className="border-t border-[#242936] pt-3 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => panelCollapse.toggle("economy")}
                    className="w-full flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular text-left cursor-pointer hover:text-[#6CC6FF]"
                  >
                    <span className="inline-flex items-center gap-1.5 uppercase tracking-[0.14em] text-[#EDF2FA]">
                      {panelCollapse.isCollapsed("economy") ? (
                        <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
                      )}
                      <span>
                        Predicted Port Economy (Strong: {prediction.strongLinkCount} · Weak: {prediction.weakLinkCount})
                      </span>
                    </span>
                    <span className="text-[#8B93A7]">
                      Natural: {prediction.natural.primaryLabel}
                    </span>
                  </button>

                  {!panelCollapse.isCollapsed("economy") && (
                  <>

                  {prediction.shares.length === 0 ? (
                    <div className="text-[11px] font-mono-tabular text-[#8B93A7]">
                      Stellar body: orbital ports rely on intrinsic economy and Strong/Weak links.
                    </div>
                  ) : (
                    <div className="space-y-1.5 font-mono-tabular text-[11px]">
                      {prediction.shares.map((s) => (
                        <div key={s.economy} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: economyColor(s.economy) }}
                              />
                              <span className="text-[#E6E8EE] font-medium">
                                {s.economy}
                              </span>
                              {s.protectedTopTwo && (
                                <span className="inline-flex items-center gap-0.5 px-1 text-[9px] bg-[#4FB39A]/15 border border-[#4FB39A]/40 text-[#4FB39A]">
                                  <ShieldCheck className="w-2.5 h-2.5" />
                                  TOP-2 PROTECTED
                                </span>
                              )}
                            </div>
                            <span className="text-[#8B93A7] text-[10px]">
                              {s.percent}% (w={s.weight.toFixed(2)} · S +{s.strongContribution.toFixed(2)} · W +{s.weakContribution.toFixed(2)})
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-[#090A0D] border border-[#242936]/70 overflow-hidden">
                            <div
                              className="h-full"
                              style={{
                                width: `${Math.max(2, s.percent)}%`,
                                backgroundColor: economyColor(s.economy),
                                opacity: s.protectedTopTwo ? 1 : 0.72,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Body Traits & Unlocked Services */}
                  <div className="flex flex-wrap gap-1.5 pt-1 font-mono-tabular text-[10px]">
                    {prediction.natural.traits.map((t, idx) => (
                      <span
                        key={`${t.label}-${idx}`}
                        className="px-1.5 py-0.5 bg-[#161922] border border-[#D99B38]/40 text-[#D99B38]"
                      >
                        {t.label}: {t.delta > 0 ? `+${t.delta}` : t.delta} {t.economy}
                      </span>
                    ))}
                    {prediction.unlockedServices.map((svc) => (
                      <span
                        key={svc}
                        className="px-1.5 py-0.5 bg-[#3B9EFF]/10 border border-[#3B9EFF]/35 text-[#6CC6FF]"
                      >
                        {svc}
                      </span>
                    ))}
                  </div>

                  {/* Cannibalization Warnings */}
                  {prediction.cannibalizationWarnings.length > 0 && (
                    <div className="p-2.5 bg-[#D93848]/12 border border-[#D93848]/50 text-[11px] font-mono-tabular text-[#FFD4D8] space-y-1">
                      {prediction.cannibalizationWarnings.map((w, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#F04E5E]" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  </>
                  )}
                </div>
              )}
            </section>

            {/* Observed Live & Public Assets on Selected Body */}
            <BodyObservedAssetsPanel
              body={selectedBody}
              assets={selectedObservedAssets}
              humanSignalCount={observed.humanSignalsByBody.get(selectedBody.bodyId) ?? 0}
              plannedCleanNames={selectedPlanCleanNames}
              facByKey={facByKey}
              activeLayer={activeLayer}
              saving={saving}
              collapsed={panelCollapse.isCollapsed("observed_body")}
              onToggleCollapse={() => panelCollapse.toggle("observed_body")}
              onImportAsset={(asset) => void handleImportObservedToPlan(asset)}
            />

            {/* Add Facility to Selected Body */}
            <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242936] pb-2">
                <button
                  type="button"
                  onClick={() => panelCollapse.toggle("assign")}
                  className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
                >
                  {panelCollapse.isCollapsed("assign") ? (
                    <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
                  )}
                  <span>
                    Assign Facility to {selectedBody.name} ({activeLayer.toUpperCase()})
                  </span>
                </button>
                {ledger && (
                  <div className="text-[10px] font-mono-tabular text-[#8B93A7]">
                    Next Major Port Cost:{" "}
                    <span className="text-[#4FB39A]">T2 = {ledger.nextTier2PortCost}</span>
                    {" · "}
                    <span className="text-[#6CC6FF]">T3 = {ledger.nextTier3PortCost}</span>
                    {ledger.additionalTieredPorts >= 2 && (
                      <span className="ml-1.5 text-[#D99B38]">
                        (Escalation Active)
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!panelCollapse.isCollapsed("assign") && (
              <>

              {/* Location + Category Filters */}
              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px]">
                <div className="inline-flex border border-[#242936]">
                  <button
                    type="button"
                    onClick={() => handleSlotKindChange("orbital")}
                    className={`px-3 py-1 cursor-pointer ${
                      slotKind === "orbital"
                        ? "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                        : "bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                    }`}
                  >
                    Orbital
                  </button>
                  <button
                    type="button"
                    disabled={!selectedBody.landable}
                    onClick={() => handleSlotKindChange("surface")}
                    className={`px-3 py-1 border-l border-[#242936] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      slotKind === "surface"
                        ? "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                        : "bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                    }`}
                  >
                    Surface {!selectedBody.landable ? "(N/A)" : ""}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setCategoryFilter(cat);
                        const first =
                          cat === "all"
                            ? locationFacilities[0]
                            : locationFacilities.find((f) => f.category === cat);
                        if (first) setFacilityKey(first.key);
                      }}
                      className={`px-2 py-1 text-[10px] border cursor-pointer ${
                        categoryFilter === cat
                          ? "border-[#3B9EFF] bg-[#3B9EFF]/15 text-[#6CC6FF]"
                          : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                      }`}
                    >
                      {cat === "all" ? "All Types" : cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 text-xs font-mono-tabular">
                <select
                  value={activeFacility?.key ?? ""}
                  onChange={(e) => setFacilityKey(e.target.value)}
                  className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-2 text-[#E6E8EE]"
                >
                  {filteredFacilities.map((f) => (
                    <option key={f.key} value={f.key}>
                      T{f.tier} · {f.name} ({f.economy}, ~{Math.round(f.estimatedTons / 1000)}k t)
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Custom station name (optional)"
                    className="sm:col-span-6 bg-[#090A0D] border border-[#242936] px-2.5 py-2 text-[#E6E8EE] placeholder:text-[#5A6275]"
                  />

                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as "planned" | "active" | "built")
                    }
                    className="sm:col-span-3 bg-[#090A0D] border border-[#242936] px-2.5 py-2 text-[#E6E8EE]"
                  >
                    <option value="planned">Planned</option>
                    <option value="active">Active</option>
                    <option value="built">Built</option>
                  </select>

                  <button
                    type="button"
                    disabled={saving || !activeFacility}
                    onClick={() => void handleAddPlan()}
                    className="sm:col-span-3 px-3 py-2 bg-[#3B9EFF]/15 border border-[#3B9EFF]/60 text-[#EDF2FA] hover:bg-[#3B9EFF]/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add Slot</span>
                  </button>
                </div>
              </div>

              {/* Selected Facility Quick Spec Strip */}
              {activeFacility && (
                <div className="px-3 py-2 bg-[#090A0D] border border-[#242936]/80 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular text-[#8B93A7]">
                  <div>
                    <span className="text-[#E6E8EE]">
                      {activeFacility.buildType ?? activeFacility.name}
                    </span>
                    {activeFacility.variants && activeFacility.variants.length > 0 && (
                      <span className="text-[#6CC6FF]">
                        {" "}
                        [{activeFacility.variants.join(" / ")}]
                      </span>
                    )}{" "}
                    · {activeFacility.isPort ? "Major/Minor Port" : "Supporting Link"} ·{" "}
                    Cost: {activeFacility.costT2 > 0 ? `${activeFacility.costT2} T2` : activeFacility.costT3 > 0 ? `${activeFacility.costT3} T3` : "0 pts"} ·{" "}
                    Awards: {activeFacility.rewardT2 > 0 ? `+${activeFacility.rewardT2} T2` : activeFacility.rewardT3 > 0 ? `+${activeFacility.rewardT3} T3` : "None"}
                  </div>
                  <div className="flex items-center gap-2">
                    <span>~{activeFacility.estimatedTons.toLocaleString()} t</span>
                    {(activeFacility.requires?.length ?? 0) > 0 && (
                      <span className="text-[#D99B38]">
                        REQ: {activeFacility.requires!.join(", ")}
                      </span>
                    )}
                  </div>
                </div>
              )}
              </>
              )}
            </section>

            {/* Assigned Slots (Selected Body or Full System Build Queue) */}
            <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between border-b border-[#242936] pb-2">
                <button
                  type="button"
                  onClick={() => panelCollapse.toggle("slots")}
                  className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
                >
                  {panelCollapse.isCollapsed("slots") ? (
                    <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
                  )}
                  <span>
                    {showSystemQueue
                      ? `Full System Build Queue (${plans.length})`
                      : `Assigned Slots on ${selectedBody.name} (${displayedPlans.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSystemQueue((v) => !v)}
                  className="px-2.5 py-1 text-[10px] font-mono-tabular border border-[#242936] bg-[#090A0D] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
                >
                  {showSystemQueue
                    ? `Show Only ${shortBodyLabel(selectedBody.name)}`
                    : `View All System (${plans.length})`}
                </button>
              </div>

              {!panelCollapse.isCollapsed("slots") &&
              (displayedPlans.length === 0 ? (
                <div className="text-xs font-mono-tabular text-[#5A6275] py-2">
                  No facilities assigned yet. Pick a structure above to simulate
                  point escalation, Strong/Weak economy links, and haulage.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {displayedPlans.map((p) => {
                    const b = bodyById.get(p.bodyId);
                    const f = facByKey.get(p.facilityKey);
                    const cost = ledger?.itemCosts[p.id];
                    return (
                      <div
                        key={p.id}
                        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#090A0D] border border-[#242936] border-l-2 text-xs font-mono-tabular ${
                          p.status === "built"
                            ? "border-l-[#4FB39A]"
                            : p.status === "active"
                              ? "border-l-[#D99B38]"
                              : "border-l-[#3B9EFF]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() => void handleCycleStatus(p)}
                            title="Click to cycle planned -> active -> built"
                            className={`px-1.5 py-0.5 text-[10px] uppercase border cursor-pointer ${
                              p.status === "built"
                                ? "border-[#4FB39A]/60 text-[#4FB39A] bg-[#4FB39A]/10"
                                : p.status === "active"
                                  ? "border-[#D99B38]/60 text-[#D99B38] bg-[#D99B38]/10"
                                  : "border-[#3B9EFF]/50 text-[#6CC6FF] bg-[#3B9EFF]/10"
                            }`}
                          >
                            {p.status}
                          </button>
                          <span className="text-[#EDF2FA] font-medium">
                            {p.customName || f?.name || p.facilityKey}
                          </span>
                          {p.customName && f && (
                            <span className="text-[10px] text-[#8B93A7]">
                              ({f.name})
                            </span>
                          )}
                          {showSystemQueue && b && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBodyId(b.bodyId);
                                setShowSystemQueue(false);
                              }}
                              className="text-[10px] text-[#6CC6FF] hover:underline cursor-pointer"
                            >
                              {b.name}
                            </button>
                          )}
                          <span className="text-[10px] uppercase text-[#5A6275]">
                            {p.slotKind} · T{f?.tier ?? "?"}
                          </span>
                          {cost?.isPrimary ? (
                            <span className="px-1 text-[9px] bg-[#4FB39A]/15 border border-[#4FB39A]/40 text-[#4FB39A]">
                              PRIMARY CLAIM (0 PTS)
                            </span>
                          ) : cost && (cost.t2 > 0 || cost.t3 > 0) ? (
                            <span
                              className={`px-1 text-[9px] border ${
                                cost.escalationStep > 0
                                  ? "bg-[#D93848]/15 border-[#D93848]/50 text-[#F04E5E]"
                                  : "bg-[#161922] border-[#242936] text-[#8B93A7]"
                              }`}
                            >
                              {cost.t2 > 0 ? `-${cost.t2} T2` : `-${cost.t3} T3`}
                              {cost.escalationStep > 0 ? " ESCALATED" : ""}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-[#8B93A7]">
                            {(f?.estimatedTons ?? 0).toLocaleString()} t
                          </span>
                          <button
                            type="button"
                            title="Move earlier in build order"
                            onClick={() => void handleShiftPriority(p, -1)}
                            className="p-1 text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Move later in build order"
                            onClick={() => void handleShiftPriority(p, 1)}
                            className="p-1 text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Remove from plan"
                            onClick={() => void handleDelete(p.id)}
                            className="p-1 text-[#8B93A7] hover:text-[#F04E5E] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </section>
          </div>
        )}
      </div>

      {/* System-Wide Reference Panels (below active planner workspace) */}
      <TrailblazerSlotsPanel
        bodies={bodies}
        selectedBodyId={selectedBody?.bodyId ?? null}
        onSelectBody={setSelectedBodyId}
      />

      <RenameArxCalculatorPanel
        observed={observed}
        plans={plans}
        bodyById={bodyById}
        facilityNameFor={(key) => facByKey.get(key)?.name ?? key}
      />

      {economyMatrix.length > 0 && (
        <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-2.5 font-mono-tabular">
          <button
            type="button"
            onClick={() => panelCollapse.toggle("econ_matrix")}
            className="w-full flex items-center justify-between gap-2 text-left text-[11px] uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {panelCollapse.isCollapsed("econ_matrix") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
              )}
              <span>
                HIP 88323 System-Wide Economy Link Matrix ({economyMatrix.length} Active Bodies)
              </span>
            </span>
            <span className="text-[10px] text-[#8B93A7]">
              CLICK ANY ROW TO INSPECT
            </span>
          </button>

          {!panelCollapse.isCollapsed("econ_matrix") && (
            <div className="border-t border-[#242936] pt-2 overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="text-[9px] uppercase text-[#8B93A7] border-b border-[#242936]">
                  <tr>
                    <th className="py-1 pr-3 w-28">Body</th>
                    <th className="py-1 px-2 w-24">Slots (O/S)</th>
                    <th className="py-1 px-2 w-24">Links (S/W)</th>
                    <th className="py-1 px-2">Predicted Economy Mix</th>
                    <th className="py-1 pl-2 text-right w-20">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242936]/50">
                  {economyMatrix.map((row) => (
                    <tr
                      key={row.bodyId}
                      onClick={() => setSelectedBodyId(row.bodyId)}
                      className={`cursor-pointer transition-colors ${
                        selectedBody?.bodyId === row.bodyId
                          ? "bg-[#3B9EFF]/12"
                          : "hover:bg-[#161922]/70"
                      }`}
                    >
                      <td className="py-1.5 pr-3 text-[#EDF2FA] font-semibold whitespace-nowrap">
                        {shortBodyLabel(row.bodyName)}
                      </td>
                      <td className="py-1.5 px-2 text-[#8B93A7] whitespace-nowrap">
                        {row.orbitalCount} / {row.surfaceCount}
                      </td>
                      <td className="py-1.5 px-2 text-[#6CC6FF] whitespace-nowrap">
                        {row.strongLinkCount}S · {row.weakLinkCount}W
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="flex flex-wrap gap-1.5">
                          {row.topEconomies.map((e) => (
                            <span
                              key={e.economy}
                              className={`px-1.5 py-0.5 text-[9px] border inline-flex items-center gap-1 ${
                                e.protectedTopTwo
                                  ? "border-[#4FB39A]/45 bg-[#4FB39A]/10 text-[#E6E8EE]"
                                  : "border-[#D99B38]/40 bg-[#D99B38]/10 text-[#F5C97B]"
                              }`}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: economyColor(e.economy) }}
                              />
                              <span>
                                {e.economy} {e.percent}%
                              </span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                        {row.warningCount > 0 ? (
                          <span className="px-1.5 py-0.5 text-[9px] border border-[#D93848]/45 bg-[#D93848]/12 text-[#F04E5E]">
                            {row.warningCount} WARN
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 text-[9px] border border-[#4FB39A]/35 bg-[#4FB39A]/10 text-[#4FB39A]">
                            CLEAN
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <ObservedAssetsBar
        builtCount={observedTotals.built}
        activeCount={observedTotals.active}
        bodiesWithBuilds={observedTotals.bodiesWithBuilds}
        unlinked={observed.unlinked}
        physicalBodies={physicalBodies}
        selectedBodyId={selectedBody?.bodyId ?? null}
        bindSelections={bindSelections}
        onChangeBindSelection={(key, bodyId) =>
          setBindSelections((prev) => ({ ...prev, [key]: bodyId }))
        }
        onBindUnlinked={(asset) => void handleBindUnlinkedAsset(asset)}
        publicAssetsSyncedAt={publicAssetsSyncedAt}
        localOnlyMode={localOnlyMode}
        syncingPublic={syncingPublic}
        syncNote={syncNote}
        saving={saving}
        unlinkedCollapsed={panelCollapse.isCollapsed("unlinked_assets")}
        onToggleUnlinkedCollapse={() => panelCollapse.toggle("unlinked_assets")}
        onSyncPublic={() => void handleSyncPublicAssets(false)}
      />

      {/* Planned Blueprint Commodity Rollup — Grouped by ED Category + Carrier Staging */}
      {ledger && ledger.shoppingList.length > 0 && (() => {
        const carrierBySym = new Map<string, number>();
        for (const c of carriers) {
          for (const item of c.cargo) {
            carrierBySym.set(
              item.symbol,
              (carrierBySym.get(item.symbol) ?? 0) + item.qty
            );
          }
        }
        const enriched = ledger.shoppingList.map((item) => {
          const onCarriers = carrierBySym.get(item.symbol) ?? 0;
          const afterCarriers = Math.max(0, item.plannedTons - onCarriers);
          return {
            ...item,
            name: formatCommodityDisplayName(item.symbol, item.name),
            onCarriers,
            afterCarriers,
          };
        });
        const grouped = groupByCommodityCategory(
          enriched,
          (x) => x.symbol,
          (x) => x.name
        );
        const totalAfterCarriers = enriched.reduce(
          (acc, x) => acc + x.afterCarriers,
          0
        );

        return (
          <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-2.5">
            <button
              type="button"
              onClick={() => panelCollapse.toggle("blueprint_haul")}
              className="w-full flex flex-wrap items-center justify-between gap-2 border-b border-[#242936] pb-2 cursor-pointer text-left"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
                {panelCollapse.isCollapsed("blueprint_haul") ? (
                  <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
                )}
                <span>
                  Planned Blueprint Estimated Haulage ({ledger.shoppingList.length} Commodities · {grouped.length} Categories)
                </span>
              </span>
              <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
                Net Left: {totalAfterCarriers.toLocaleString()} /{" "}
                {ledger.remainingPlannedTons.toLocaleString()} t
              </span>
            </button>

            {!panelCollapse.isCollapsed("blueprint_haul") && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                  <thead className="text-[10px] text-[#8B93A7] uppercase border-b border-[#242936]">
                    <tr>
                      <th className="py-1 pr-3">Commodity</th>
                      <th className="py-1 px-2 text-right w-24">Planned Est</th>
                      <th className="py-1 px-2 text-right w-24">On Carriers</th>
                      <th className="py-1 px-2 text-right w-24">Still Needed</th>
                      <th className="py-1 pl-2 text-right w-16">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242936]/50">
                    {grouped.map((grp) => {
                      const catKey = `plan_cat:${grp.category}`;
                      const catMin = panelCollapse.isCollapsed(catKey);
                      const catPlanned = grp.items.reduce(
                        (a, x) => a + x.item.plannedTons,
                        0
                      );
                      const catCarriers = grp.items.reduce(
                        (a, x) => a + x.item.onCarriers,
                        0
                      );
                      const catNet = grp.items.reduce(
                        (a, x) => a + x.item.afterCarriers,
                        0
                      );
                      return (
                        <Fragment key={grp.category}>
                          <tr
                            onClick={() => panelCollapse.toggle(catKey)}
                            className="bg-[#090A0D] hover:bg-[#161922] cursor-pointer"
                          >
                            <td className="py-1 px-2 text-[10px] uppercase tracking-wider">
                              <span className="inline-flex items-center gap-1.5">
                                {catMin ? (
                                  <ChevronRight className="w-3 h-3 text-[#8B93A7]" />
                                ) : (
                                  <ChevronDown className="w-3 h-3 text-[#8B93A7]" />
                                )}
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: grp.accent }}
                                />
                                <span className="text-[#EDF2FA]">
                                  {grp.category} ({grp.items.length})
                                </span>
                              </span>
                            </td>
                            <td className="py-1 px-2 text-right text-[10px] text-[#E6E8EE] whitespace-nowrap">
                              {catPlanned.toLocaleString()} t
                            </td>
                            <td className="py-1 px-2 text-right text-[10px] text-[#6CC6FF] whitespace-nowrap">
                              {catCarriers > 0
                                ? `${catCarriers.toLocaleString()} t`
                                : "--"}
                            </td>
                            <td
                              className={`py-1 px-2 text-right text-[10px] font-semibold whitespace-nowrap ${
                                catNet === 0 ? "text-[#4FB39A]" : "text-[#F04E5E]"
                              }`}
                            >
                              {catNet.toLocaleString()} t
                            </td>
                            <td className="py-1 pl-2 text-right text-[9px] text-[#5A6275]">
                              {catMin ? "EXPAND" : "HIDE"}
                            </td>
                          </tr>
                          {!catMin &&
                            grp.items.map(({ item }) => (
                              <tr
                                key={item.symbol}
                                className="hover:bg-[#161922]/45"
                              >
                                <td className="py-1 pl-5 pr-3 text-[#E6E8EE]">
                                  {item.name}
                                </td>
                                <td className="py-1 px-2 text-right text-[#8B93A7] whitespace-nowrap">
                                  {item.plannedTons.toLocaleString()} t
                                </td>
                                <td className="py-1 px-2 text-right text-[#6CC6FF] whitespace-nowrap">
                                  {item.onCarriers > 0
                                    ? `${item.onCarriers.toLocaleString()} t`
                                    : "--"}
                                </td>
                                <td
                                  className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
                                    item.afterCarriers === 0
                                      ? "text-[#4FB39A]"
                                      : "text-[#F04E5E]"
                                  }`}
                                >
                                  {item.afterCarriers.toLocaleString()} t
                                </td>
                                <td className="py-1 pl-2 text-right">
                                  {item.afterCarriers > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenSourcing({
                                          name: item.name,
                                          deficit: item.afterCarriers,
                                        })
                                      }
                                      className="px-1.5 py-0.5 border border-[#3B9EFF]/40 text-[#6CC6FF] hover:bg-[#3B9EFF]/15 text-[10px] cursor-pointer"
                                    >
                                      <Search className="w-2.5 h-2.5 inline" />
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })()}
    </div>
  );
}
