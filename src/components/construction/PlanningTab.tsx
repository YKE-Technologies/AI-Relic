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
  Truck,
} from "lucide-react";
import { Cartographic3DView } from "../map3d/Cartographic3DView";
import {
  BodyObservedAssetsPanel,
  ObservedAssetsBar,
} from "./ObservedAssetsPanels";
import { TrailblazerSlotsPanel } from "./TrailblazerSlotsPanel";
import { RenameArxCalculatorPanel } from "./RenameArxCalculatorPanel";
import { MasterBlueprintPanel } from "./MasterBlueprintPanel";
import {
  PlanningVisualsStrip,
  type ClusterSlotStat,
  type TrajectoryPoint,
} from "./PlanningVisualsStrip";
import {
  extractEraFromPlanItem,
  planCompletionLabel,
  type MasterPlanEraId,
} from "../../lib/trailblazers/masterPlan";
import {
  formatCommodityDisplayName,
  groupByCommodityCategory,
} from "../../lib/commodities/catalog";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import { resolveSlotSurvey } from "../../lib/trailblazers/buildingSlots";
import {
  bindSignalToBody,
  bindStationToBody,
  deletePlanItem,
  isTauriRuntime,
  setDepotPlanLink,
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
import { useAppStore } from "../../store/appStore";
import { economyColor } from "../economy/StationEconomiesPanel";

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

const HIP_88323_ADDRESS = 560182888811;

const HIP_88323_STAR_GROUPS = [
  { id: "A", label: "Star A" },
  { id: "B", label: "Star B" },
  { id: "C", label: "Star C" },
  { id: "BC", label: "Cluster BC" },
] as const;

function classifyDynamicStarGroup(body: SystemBody, systemName: string): string {
  const short = shortBodyLabel(body.name, systemName);
  if (systemName.toUpperCase() === "HIP 88323") {
    if (short.startsWith("BC")) return "BC";
    if (short.startsWith("B")) return "B";
    if (short.startsWith("C")) return "C";
    return "A";
  }
  const match = /^([A-Z]{1,3})(?:\s|$)/.exec(short);
  return match ? match[1] : "SYS";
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
  const activeSystemAddress = useAppStore(
    (s) => s.snapshot?.systemAddress ?? HIP_88323_ADDRESS
  );
  const activeSystemName = useAppStore(
    (s) => s.snapshot?.systemName ?? "HIP 88323"
  );
  const isHip88323 = activeSystemAddress === HIP_88323_ADDRESS;

  const physicalBodies = useMemo(
    () => bodies.filter((b) => b.bodyType !== "Barycentre"),
    [bodies]
  );

  const [selectedBodyId, setSelectedBodyId] = useState<number>(23); // HIP 88323 B 3 default
  const pendingPlanningFocus = useAppStore((s) => s.pendingPlanningFocus);
  const consumePlanningFocus = useAppStore((s) => s.consumePlanningFocus);
  const openHaulingWithFocus = useAppStore((s) => s.openHaulingWithFocus);
  const [pipelineBanner, setPipelineBanner] = useState<string | null>(null);
  const [stagingPlanId, setStagingPlanId] = useState<string | null>(null);

  useEffect(() => {
    if (physicalBodies.length === 0) return;
    if (!physicalBodies.some((b) => b.bodyId === selectedBodyId)) {
      const preferred = isHip88323
        ? physicalBodies.find((b) => b.bodyId === 23) ?? physicalBodies[0]
        : physicalBodies.find((b) => b.bodyType !== "Star") ?? physicalBodies[0];
      if (preferred) setSelectedBodyId(preferred.bodyId);
    }
  }, [activeSystemAddress, physicalBodies, selectedBodyId, isHip88323]);
  const [slotKind, setSlotKind] = useState<"orbital" | "surface">("orbital");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [facilityKey, setFacilityKey] = useState<string>("starport_coriolis");
  const [customName, setCustomName] = useState<string>("");
  const [status, setStatus] = useState<"planned" | "active" | "built">("planned");

  // Plan 83: Consume reverse handoff focus from Hauling ("Link / Adopt in Planning")
  useEffect(() => {
    if (!pendingPlanningFocus) return;
    const focus = consumePlanningFocus();
    if (!focus) return;
    if (focus.bodyId != null && physicalBodies.some((b) => b.bodyId === focus.bodyId)) {
      setSelectedBodyId(focus.bodyId);
    }
    if (focus.slotKind) {
      setSlotKind(focus.slotKind);
    }
    if (
      focus.inferredFacilityKey &&
      catalog?.facilities.some((f) => f.key === focus.inferredFacilityKey)
    ) {
      setFacilityKey(focus.inferredFacilityKey);
    }
    if (focus.stationName) {
      const cleaned = focus.stationName
        .replace(/^(?:Orbital|Planetary)\s+Construction\s+Site:\s*/i, "")
        .trim();
      if (cleaned) setCustomName(cleaned);
      setPipelineBanner(
        `Focused from Hauling: ${focus.stationName}. Adopt or bind this depot below.`
      );
    }
  }, [pendingPlanningFocus, consumePlanningFocus, physicalBodies, catalog]);

  const handleStageForHauling = async (item: ConstructionPlanItem) => {
    if (item.status === "active") {
      openHaulingWithFocus({ planId: item.id });
      return;
    }
    setStagingPlanId(item.id);
    try {
      await upsertPlanItem({
        ...item,
        status: "active",
        updatedAt: new Date().toISOString(),
      });
      await onRefresh();
      openHaulingWithFocus({ planId: item.id });
    } finally {
      setStagingPlanId(null);
    }
  };
  const [showSystemQueue, setShowSystemQueue] = useState<boolean>(true);
  const [queueFilter, setQueueFilter] = useState<
    "all" | "planned" | "built" | `era:${MasterPlanEraId}`
  >("all");
  const [blueprintBusyLabel, setBlueprintBusyLabel] = useState<string | null>(
    null
  );
  const [showEmbeddedMap, setShowEmbeddedMap] = useState<boolean>(false);
  const loadBankOffsets = (sysAddr: number, hip: boolean): [number, number] => {
    try {
      const t2Key = `airelic.planning.bankOffsetT2:${sysAddr}`;
      const t3Key = `airelic.planning.bankOffsetT3:${sysAddr}`;
      const savedT2 =
        window.localStorage.getItem(t2Key) ??
        (hip ? window.localStorage.getItem("airelic.planning.bankOffsetT2") : null);
      const savedT3 =
        window.localStorage.getItem(t3Key) ??
        (hip ? window.localStorage.getItem("airelic.planning.bankOffsetT3") : null);
      return [
        savedT2 !== null ? Number(savedT2) || 0 : hip ? 2 : 0,
        savedT3 !== null ? Number(savedT3) || 0 : 0,
      ];
    } catch {
      return [hip ? 2 : 0, 0];
    }
  };
  const [bankOffsetT2, setBankOffsetT2] = useState<number>(
    () => loadBankOffsets(activeSystemAddress, isHip88323)[0]
  );
  const [bankOffsetT3, setBankOffsetT3] = useState<number>(
    () => loadBankOffsets(activeSystemAddress, isHip88323)[1]
  );
  const shipCargoCapacity = useAppStore(
    (s) => s.snapshot?.activeProfile?.shipCargoCapacity ?? 720
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const [nextT2, nextT3] = loadBankOffsets(activeSystemAddress, isHip88323);
    setBankOffsetT2(nextT2);
    setBankOffsetT3(nextT3);
  }, [activeSystemAddress, isHip88323]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        `airelic.planning.bankOffsetT2:${activeSystemAddress}`,
        String(bankOffsetT2)
      );
      window.localStorage.setItem(
        `airelic.planning.bankOffsetT3:${activeSystemAddress}`,
        String(bankOffsetT3)
      );
    } catch {
      // ignore
    }
  }, [activeSystemAddress, bankOffsetT2, bankOffsetT3]);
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

  const slotCapByBodyId = useMemo(() => {
    if (!isHip88323) {
      return new Map<number, ReturnType<typeof resolveSlotSurvey>[number]>();
    }
    const resolved = resolveSlotSurvey(bodies);
    return new Map(resolved.map((e) => [e.bodyId, e]));
  }, [bodies, isHip88323]);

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

  const { starGroups, groupedBodies } = useMemo(() => {
    if (isHip88323) {
      const groups: Record<string, SystemBody[]> = {
        A: [],
        B: [],
        C: [],
        BC: [],
      };
      for (const b of physicalBodies) {
        groups[classifyDynamicStarGroup(b, activeSystemName)].push(b);
      }
      return {
        starGroups: HIP_88323_STAR_GROUPS.map((g) => ({ id: g.id, label: g.label })),
        groupedBodies: groups,
      };
    }
    const groups: Record<string, SystemBody[]> = {};
    const order: string[] = [];
    for (const b of physicalBodies) {
      const key = classifyDynamicStarGroup(b, activeSystemName);
      if (!groups[key]) {
        groups[key] = [];
        order.push(key);
      }
      groups[key].push(b);
    }
    const meta = order.map((id) => ({
      id,
      label:
        id === "SYS"
          ? "System Bodies"
          : id.length > 1
            ? `Cluster ${id}`
            : `Star ${id}`,
    }));
    return { starGroups: meta, groupedBodies: groups };
  }, [physicalBodies, isHip88323, activeSystemName]);

  const starGroupIds = useMemo(() => starGroups.map((g) => g.id), [starGroups]);
  const allGroupsCollapsed = starGroupsCollapse.allCollapsed(starGroupIds);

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
    if (localOnlyMode || syncingPublic || !isHip88323) return;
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
    if (!isHip88323 || !isTauriRuntime() || localOnlyMode || publicAssetsSyncedAt) return;
    autoSyncedOnceRef.current = true;
    void handleSyncPublicAssets(true);
  }, [isHip88323, localOnlyMode, publicAssetsSyncedAt]);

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
      await upsertPlanItem(
        item,
        asset.kind === "depot" && asset.marketId != null ? asset.marketId : null
      );
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSetDepotPlanLink = async (
    marketId: number,
    planId: string | null
  ) => {
    setSaving(true);
    setPlanError(null);
    try {
      await setDepotPlanLink(marketId, planId);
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

  const planById = useMemo(
    () => new Map(plans.map((p) => [p.id, p])),
    [plans]
  );

  const selectedBodyPlans = useMemo(
    () => (selectedBody ? plansByBody.get(selectedBody.bodyId) ?? [] : []),
    [plansByBody, selectedBody]
  );

  const selectedPlanCleanNames = useMemo(() => {
    const set = new Set<string>();
    for (const p of selectedBodyPlans) {
      if (p.customName) {
        set.add(stripConstructionPrefix(p.customName).toLowerCase());
      }
    }
    return set;
  }, [selectedBodyPlans]);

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

  const handleSetPlanStatus = async (
    item: ConstructionPlanItem,
    nextStatus: ConstructionPlanItem["status"]
  ) => {
    if (item.status === nextStatus) return;
    setPlanError(null);
    try {
      await upsertPlanItem({ ...item, status: nextStatus });
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCycleStatus = async (item: ConstructionPlanItem) => {
    const next: ConstructionPlanItem["status"] =
      item.status === "active"
        ? "built"
        : item.status === "built"
          ? "planned"
          : "active";
    await handleSetPlanStatus(item, next);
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

  const handleStageBlueprintBatch = async (
    items: ConstructionPlanItem[],
    label: string
  ) => {
    if (items.length === 0) return;
    setSaving(true);
    setPlanError(null);
    try {
      for (let i = 0; i < items.length; i++) {
        setBlueprintBusyLabel(`${label} (${i + 1}/${items.length})...`);
        await upsertPlanItem(items[i]);
      }
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setBlueprintBusyLabel(null);
      setSaving(false);
    }
  };

  const handleRemoveBlueprintIds = async (ids: string[], label: string) => {
    if (ids.length === 0) return;
    setSaving(true);
    setPlanError(null);
    try {
      for (let i = 0; i < ids.length; i++) {
        setBlueprintBusyLabel(`${label} (${i + 1}/${ids.length})...`);
        await deletePlanItem(ids[i]);
      }
      await onRefresh();
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setBlueprintBusyLabel(null);
      setSaving(false);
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
    const base = showSystemQueue
      ? [...plans]
      : [...(selectedBody ? plansByBody.get(selectedBody.bodyId) ?? [] : [])];
    const filtered = base.filter((p) => {
      if (queueFilter === "all") return true;
      if (queueFilter === "planned") return p.status !== "built";
      if (queueFilter === "built") return p.status === "built";
      if (queueFilter.startsWith("era:")) {
        const eraNum = Number(queueFilter.slice(4));
        return extractEraFromPlanItem(p) === eraNum;
      }
      return true;
    });
    const rank = { built: 0, active: 1, planned: 2 };
    return filtered.sort(
      (a, b) => rank[a.status] - rank[b.status] || a.priority - b.priority
    );
  }, [plans, plansByBody, selectedBody, showSystemQueue, queueFilter]);

  // Step-by-step sequential T2/T3 point flow & affordability across the entire colony queue
  const sequenceLedger = useMemo(() => {
    const rank = { built: 0, active: 1, planned: 2 };
    const ordered = [...plans].sort(
      (a, b) => rank[a.status] - rank[b.status] || a.priority - b.priority
    );
    let runningT2 = bankOffsetT2;
    let runningT3 = bankOffsetT3;
    const byId = new Map<
      string,
      {
        stepNum: number;
        t2Before: number;
        t2After: number;
        t3Before: number;
        t3After: number;
        costT2: number;
        costT3: number;
        rewardT2: number;
        rewardT3: number;
        canAfford: boolean;
        missingT2: number;
        missingT3: number;
        trips: number;
      }
    >();

    let stepNum = 0;
    const trajectory: TrajectoryPoint[] = [
      {
        id: "now",
        label: "Now",
        title: "Current In-Game Bank",
        t2: runningT2,
        t3: runningT3,
        canAfford: true,
        tons: 0,
        trips: 0,
        status: "now",
      },
    ];
    for (const p of ordered) {
      const f = facByKey.get(p.facilityKey);
      const itemCost = ledger?.itemCosts[p.id];
      const costT2 = itemCost ? itemCost.t2 : (f?.costT2 ?? 0);
      const costT3 = itemCost ? itemCost.t3 : (f?.costT3 ?? 0);
      const rewardT2 = f?.rewardT2 ?? 0;
      const rewardT3 = f?.rewardT3 ?? 0;
      const t2Before = runningT2;
      const t3Before = runningT3;
      const canAfford =
        p.status === "built" || (t2Before >= costT2 && t3Before >= costT3);
      const missingT2 = p.status === "built" ? 0 : Math.max(0, costT2 - t2Before);
      const missingT3 = p.status === "built" ? 0 : Math.max(0, costT3 - t3Before);
      if (p.status !== "built") {
        runningT2 = runningT2 - costT2 + rewardT2;
        runningT3 = runningT3 - costT3 + rewardT3;
        stepNum++;
      }
      const tons = f?.estimatedTons ?? 0;
      const trips =
        tons > 0 ? Math.max(1, Math.ceil(tons / Math.max(16, shipCargoCapacity))) : 0;
      byId.set(p.id, {
        stepNum: p.status === "built" ? 0 : stepNum,
        t2Before,
        t2After: runningT2,
        t3Before,
        t3After: runningT3,
        costT2,
        costT3,
        rewardT2,
        rewardT3,
        canAfford,
        missingT2,
        missingT3,
        trips,
      });
      if (p.status !== "built") {
        const b = bodyById.get(p.bodyId);
        trajectory.push({
          id: p.id,
          label: `#${stepNum}`,
          title: `${p.customName || f?.name || p.facilityKey}${b ? ` (${shortBodyLabel(b.name, activeSystemName)})` : ""}`,
          t2: runningT2,
          t3: runningT3,
          canAfford,
          tons,
          trips,
          status: p.status === "active" ? "active" : "planned",
        });
      }
    }
    return { byId, endT2: runningT2, endT3: runningT3, trajectory };
  }, [plans, facByKey, ledger, bankOffsetT2, bankOffsetT3, shipCargoCapacity, bodyById]);

  const clusterSlotStats = useMemo<ClusterSlotStat[]>(() => {
    return starGroups.map((g) => {
      let built = 0;
      let planned = 0;
      let total = 0;
      for (const b of groupedBodies[g.id] ?? []) {
        const cap = slotCapByBodyId.get(b.bodyId);
        const orbCap = b.orbitalSlots ?? cap?.orbital ?? 0;
        const surfCap = b.surfaceSlots ?? (b.landable ? (cap?.planetary ?? 0) : 0);
        total += orbCap + surfCap;
        const bodyPlans = plansByBody.get(b.bodyId) ?? [];
        const obs = observed.byBody.get(b.bodyId) ?? [];
        const builtPlans = bodyPlans.filter((p) => p.status === "built");
        const builtCleanNames = new Set(
          builtPlans
            .map((p) =>
              p.customName ? stripConstructionPrefix(p.customName).toLowerCase() : ""
            )
            .filter(Boolean)
        );
        const extraObserved = obs.filter(
          (a) =>
            !builtCleanNames.has(
              stripConstructionPrefix(a.cleanName).toLowerCase()
            )
        ).length;
        built += Math.min(orbCap + surfCap, builtPlans.length + extraObserved);
        planned += bodyPlans.filter((p) => p.status !== "built").length;
      }
      return { id: g.id, label: g.label, built, planned, total };
    });
  }, [starGroups, groupedBodies, slotCapByBodyId, plansByBody, observed.byBody]);

  const selectedEconomyMix = useMemo(() => {
    if (!prediction) return [];
    return prediction.shares.map((s) => ({
      economy: s.economy,
      sharePct: s.percent,
    }));
  }, [prediction]);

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
      {pipelineBanner && (
        <div className="bg-surface-panel border border-accent/60 px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-mono-tabular text-accent-hi">
          <span>{pipelineBanner}</span>
          <button
            type="button"
            onClick={() => setPipelineBanner(null)}
            className="px-2 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {/* 4-Card Architect Ledger Command Strip */}
      {ledger && (
        <>
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div
            className={`relic-kpi px-4 py-3.5 space-y-1.5 ${
              sequenceLedger.endT2 < 0
                ? "border-t-2 border-t-status-critical"
                : "border-t-2 border-t-status-complete"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-caption font-display font-medium text-ink-secondary">
              <span>Tier 2 Construction Points</span>
              <div className="inline-flex items-center gap-1 font-mono-tabular text-micro">
                <span className="text-ink-tertiary">Bank:</span>
                <button
                  type="button"
                  onClick={() => setBankOffsetT2((v) => Math.max(0, v - 1))}
                  className="px-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
                >
                  -
                </button>
                <span className="text-ink min-w-[14px] text-center">{bankOffsetT2}</span>
                <button
                  type="button"
                  onClick={() => setBankOffsetT2((v) => v + 1)}
                  className="px-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span
                className={`text-2xl font-semibold ${
                  sequenceLedger.endT2 < 0 ? "text-status-warning" : "text-status-complete"
                }`}
              >
                {sequenceLedger.endT2 >= 0
                  ? `+${sequenceLedger.endT2}`
                  : sequenceLedger.endT2}
              </span>
              <span className="text-caption text-ink-secondary">
                +{ledger.t2Earned} / -{ledger.t2Spent}
              </span>
            </div>
            <div className="text-caption text-ink-tertiary">
              Projected after queue · Set Bank to match in-game T2 pts
            </div>
          </div>

          <div
            className={`relic-kpi px-4 py-3.5 space-y-1.5 ${
              sequenceLedger.endT3 < 0
                ? "border-t-2 border-t-status-critical"
                : "border-t-2 border-t-accent"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-caption font-display font-medium text-ink-secondary">
              <span>Tier 3 Construction Points</span>
              <div className="inline-flex items-center gap-1 font-mono-tabular text-micro">
                <span className="text-ink-tertiary">Bank:</span>
                <button
                  type="button"
                  onClick={() => setBankOffsetT3((v) => Math.max(0, v - 1))}
                  className="px-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
                >
                  -
                </button>
                <span className="text-ink min-w-[14px] text-center">{bankOffsetT3}</span>
                <button
                  type="button"
                  onClick={() => setBankOffsetT3((v) => v + 1)}
                  className="px-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span
                className={`text-2xl font-semibold ${
                  sequenceLedger.endT3 < 0 ? "text-status-warning" : "text-accent-hi"
                }`}
              >
                {sequenceLedger.endT3 >= 0
                  ? `+${sequenceLedger.endT3}`
                  : sequenceLedger.endT3}
              </span>
              <span className="text-caption text-ink-secondary">
                +{ledger.t3Earned} / -{ledger.t3Spent}
              </span>
            </div>
            <div className="text-caption text-ink-tertiary">
              Projected after queue · Set Bank to match in-game T3 pts
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-status-active px-4 py-3.5 space-y-1.5">
            <div className="text-caption font-display font-medium text-ink-secondary">
              Next Major Port Escalation
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span className="text-xl font-semibold text-ink whitespace-nowrap">
                {ledger.nextTier2PortCost} T2{" "}
                <span className="text-xs text-ink-tertiary">/</span>{" "}
                <span className="text-accent-hi">
                  {ledger.nextTier3PortCost} T3
                </span>
              </span>
              <span
                className={`text-micro whitespace-nowrap ${
                  ledger.additionalTieredPorts >= 2
                    ? "text-status-active"
                    : "text-status-complete"
                }`}
              >
                {ledger.additionalTieredPorts >= 2
                  ? "Escalating"
                  : `${2 - ledger.additionalTieredPorts} grace left`}
              </span>
            </div>
            <div className="text-caption text-ink-tertiary">
              {ledger.additionalTieredPorts} post-claim T2/T3 port
              {ledger.additionalTieredPorts === 1 ? "" : "s"} queued
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-line-strong px-4 py-3.5 space-y-1.5">
            <div className="text-caption font-display font-medium text-ink-secondary">
              Blueprint Queue &amp; Haulage
            </div>
            <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
              <span className="text-2xl font-semibold text-ink">
                {plans.length}{" "}
                <span className="text-xs font-normal text-ink-secondary">slots</span>
              </span>
              <span className="text-caption text-accent-hi">
                {ledger.remainingPlannedTons.toLocaleString()} t left
              </span>
            </div>
            <div className="text-caption font-mono-tabular text-ink-secondary">
              <span className="text-status-complete">{statusCounts.built} built</span>
              {" · "}
              <span className="text-status-active">{statusCounts.active} active</span>
              {" · "}
              <span className="text-accent-hi">
                {statusCounts.planned} planned
              </span>
            </div>
          </div>
        </section>

        <PlanningVisualsStrip
          trajectory={sequenceLedger.trajectory}
          clusterStats={clusterSlotStats}
          selectedBodyName={selectedBody?.name ?? activeSystemName}
          systemName={activeSystemName}
          economyMix={selectedEconomyMix}
          onSelectCluster={(clusterId) => {
            if (starGroupsCollapse.isCollapsed(clusterId)) {
              starGroupsCollapse.toggle(clusterId);
            }
          }}
        />

        {isHip88323 && (
          <MasterBlueprintPanel
            plans={plans}
            bodyById={bodyById}
            facByKey={facByKey}
            systemAddress={activeSystemAddress}
            systemName={activeSystemName}
            activeLayer={activeLayer}
            cmdrName={cmdrName}
            collapsed={panelCollapse.isCollapsed("master_blueprint")}
            onToggleCollapse={() => panelCollapse.toggle("master_blueprint")}
            onSelectBody={(bodyId) => {
              const target = bodyById.get(bodyId);
              if (target) handleSelectBody(target);
            }}
            onStageBatch={handleStageBlueprintBatch}
            onRemoveIds={handleRemoveBlueprintIds}
            onSetPlanStatus={handleSetPlanStatus}
            busyLabel={blueprintBusyLabel}
          />
        )}
        </>
      )}

      {planError && (
        <div className="p-3 border border-status-critical/60 bg-status-critical/10 text-xs font-mono-tabular text-status-critical">
          {planError}
        </div>
      )}

      {/* System Validation Warnings */}
      {ledger && ledger.warnings.length > 0 && (
        <section className="bg-status-active/10 border border-status-active/45 p-3 space-y-1 font-mono-tabular text-caption text-status-active">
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
        {/* Left Pane: Active System Body Roster */}
        <aside className="relic-panel relic-hud-frame max-h-[300px] lg:max-h-[700px] overflow-y-auto">
          <div className="px-3.5 py-2.5 border-b border-hairline flex items-center justify-between sticky top-0 bg-surface-panel z-10">
            <span className="text-caption font-mono-tabular uppercase tracking-[0.14em] text-ink">
              {activeSystemName} Bodies ({physicalBodies.length})
            </span>
            <button
              type="button"
              onClick={() =>
                allGroupsCollapsed
                  ? starGroupsCollapse.expandAll()
                  : starGroupsCollapse.collapseAll(starGroupIds)
              }
              className="text-micro font-mono-tabular text-accent-hi hover:text-ink uppercase cursor-pointer"
            >
              {allGroupsCollapsed ? "Expand All" : "Minimize All"}
            </button>
          </div>

          <div className="divide-y divide-hairline/70">
            {starGroups.map((grp) => {
              const list = groupedBodies[grp.id] ?? [];
              if (list.length === 0) return null;
              const grpCollapsed = starGroupsCollapse.isCollapsed(grp.id);
              return (
                <div key={grp.id}>
                  <button
                    type="button"
                    onClick={() => starGroupsCollapse.toggle(grp.id)}
                    className="w-full px-3.5 py-1.5 bg-surface-canvas/80 text-micro font-mono-tabular uppercase tracking-[0.16em] text-accent-hi border-b border-hairline/60 flex items-center justify-between hover:bg-surface-elevated/60 cursor-pointer"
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
                    <span className="text-micro text-ink-secondary">
                      {grpCollapsed ? "SHOW" : "O / S"}
                    </span>
                  </button>
                  {!grpCollapsed && (
                  <div className="divide-y divide-hairline/40">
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
                              ? "bg-accent/12 border-l-2 border-l-accent"
                              : "hover:bg-surface-elevated/70 border-l-2 border-l-transparent"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-xs font-mono-tabular font-semibold ${
                                  isSel ? "text-ink" : "text-ink"
                                }`}
                              >
                                {shortBodyLabel(b.name, activeSystemName)}
                              </span>
                              <span className="text-micro font-mono-tabular text-ink-secondary truncate">
                                {nat.primaryLabel}
                              </span>
                              {builtObsCount > 0 && (
                                <span
                                  title="Confirmed built station/settlement/installation observed on this body"
                                  className="px-1 text-micro font-mono-tabular bg-status-complete/15 border border-status-complete/45 text-status-complete"
                                >
                                  {builtObsCount} BUILT
                                </span>
                              )}
                              {activeObsCount > 0 && (
                                <span
                                  title="Active incomplete construction depot on this body"
                                  className="px-1 text-micro font-mono-tabular bg-status-critical/20 border border-status-critical/50 text-status-critical"
                                >
                                  {activeObsCount} LIVE
                                </span>
                              )}
                              {unexplainedHuman > 0 && (
                                <span
                                  title={`DSS detected ${humanSigCount} Human surface signal(s) (${unexplainedHuman} not matched to a known settlement yet — may include random POIs)`}
                                  className="px-1 text-micro font-mono-tabular bg-status-active/15 border border-status-active/40 text-status-active"
                                >
                                  HUM {humanSigCount}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-micro font-mono-tabular text-ink-tertiary">
                              {b.landable && (
                                <span className="text-status-complete/85">Landable</span>
                              )}
                              {b.rings.length > 0 && (
                                <span className="text-status-active/90">Rings</span>
                              )}
                              {b.volcanismType &&
                                !b.volcanismType.toLowerCase().includes("no volcanism") && (
                                  <span className="text-status-warning/85">Volcanic</span>
                                )}
                            </div>
                          </div>

                          <div className="text-micro font-mono-tabular text-right shrink-0">
                            {(() => {
                              const cap = slotCapByBodyId.get(b.bodyId);
                              const orbCap = b.orbitalSlots ?? cap?.orbital ?? null;
                              const surfCap =
                                b.surfaceSlots ??
                                (b.landable ? (cap?.planetary ?? null) : 0);
                              return (
                                <>
                                  <div className="text-ink">
                                    O {orbUsed}
                                    {orbCap != null ? `/${orbCap}` : ""}
                                  </div>
                                  <div className="text-ink-secondary">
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
              <section className="bg-surface-canvas border border-accent/40 overflow-hidden flex flex-col">
                <div className="px-3 py-1.5 bg-surface-panel border-b border-hairline flex items-center justify-between text-micro font-mono-tabular">
                  <span className="text-accent-hi uppercase tracking-wider inline-flex items-center gap-1.5">
                    <Globe2 className="w-3 h-3" />
                    <span>Interactive 3D System Map — Click any orbiting body to select for slot planning</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowEmbeddedMap(false)}
                    className="text-ink-secondary hover:text-ink uppercase cursor-pointer"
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
            <section className="bg-surface-panel border border-hairline p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-ink font-mono-tabular">
                      {selectedBody.name}
                    </h2>
                    <button
                      type="button"
                      onClick={() => onFocusBody(selectedBody.bodyId)}
                      className="px-2 py-0.5 text-micro font-mono-tabular bg-surface-elevated border border-hairline text-accent-hi hover:border-accent inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Crosshair className="w-3 h-3" />
                      <span>Focus 3D</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowEmbeddedMap((v) => !v)}
                      title="Toggle embedded interactive 3D System Map (click any orbiting body to plan slots)"
                      className={`px-2 py-0.5 text-micro font-mono-tabular border inline-flex items-center gap-1 cursor-pointer ${
                        showEmbeddedMap
                          ? "bg-accent/20 border-accent/70 text-ink"
                          : "bg-surface-elevated border-hairline text-ink-secondary hover:text-accent-hi hover:border-accent"
                      }`}
                    >
                      <Globe2 className="w-3 h-3" />
                      <span>{showEmbeddedMap ? "Hide 3D Picker" : "3D Map Picker"}</span>
                    </button>
                  </div>
                  <div className="text-caption font-mono-tabular text-ink-secondary mt-0.5">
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
                <div className="flex items-center gap-3 font-mono-tabular text-caption">
                  <label className="flex items-center gap-1.5 text-ink-secondary">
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
                      className="w-14 px-2 py-1 bg-surface-canvas border border-hairline text-ink text-center"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-ink-secondary">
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
                      className="w-14 px-2 py-1 bg-surface-canvas border border-hairline text-ink text-center disabled:opacity-50"
                    />
                  </label>
                </div>
              </div>

              {/* Predicted Market Links & Economy Mix */}
              {prediction && (
                <div className="border-t border-hairline pt-3 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => panelCollapse.toggle("economy")}
                    className="w-full flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular text-left cursor-pointer hover:text-accent-hi"
                  >
                    <span className="inline-flex items-center gap-1.5 uppercase tracking-[0.14em] text-ink">
                      {panelCollapse.isCollapsed("economy") ? (
                        <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
                      )}
                      <span>
                        Predicted Port Economy (Strong: {prediction.strongLinkCount} · Weak: {prediction.weakLinkCount})
                      </span>
                    </span>
                    <span className="text-ink-secondary">
                      Natural: {prediction.natural.primaryLabel}
                    </span>
                  </button>

                  {!panelCollapse.isCollapsed("economy") && (
                  <>

                  {prediction.shares.length === 0 ? (
                    <div className="text-caption font-mono-tabular text-ink-secondary">
                      Stellar body: orbital ports rely on intrinsic economy and Strong/Weak links.
                    </div>
                  ) : (
                    <div className="space-y-1.5 font-mono-tabular text-caption">
                      {prediction.shares.map((s) => (
                        <div key={s.economy} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: economyColor(s.economy) }}
                              />
                              <span className="text-ink font-medium">
                                {s.economy}
                              </span>
                              {s.protectedTopTwo && (
                                <span className="inline-flex items-center gap-0.5 px-1 text-micro bg-status-complete/15 border border-status-complete/40 text-status-complete">
                                  <ShieldCheck className="w-2.5 h-2.5" />
                                  TOP-2 PROTECTED
                                </span>
                              )}
                            </div>
                            <span className="text-ink-secondary text-micro">
                              {s.percent}% (w={s.weight.toFixed(2)} · S +{s.strongContribution.toFixed(2)} · W +{s.weakContribution.toFixed(2)})
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-surface-canvas border border-hairline/70 overflow-hidden">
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
                  <div className="flex flex-wrap gap-1.5 pt-1 font-mono-tabular text-micro">
                    {prediction.natural.traits.map((t, idx) => (
                      <span
                        key={`${t.label}-${idx}`}
                        className="px-1.5 py-0.5 bg-surface-elevated border border-status-active/40 text-status-active"
                      >
                        {t.label}: {t.delta > 0 ? `+${t.delta}` : t.delta} {t.economy}
                      </span>
                    ))}
                    {prediction.unlockedServices.map((svc) => (
                      <span
                        key={svc}
                        className="px-1.5 py-0.5 bg-accent/10 border border-accent/35 text-accent-hi"
                      >
                        {svc}
                      </span>
                    ))}
                  </div>

                  {/* Cannibalization Warnings */}
                  {prediction.cannibalizationWarnings.length > 0 && (
                    <div className="p-2.5 bg-status-critical/12 border border-status-critical/50 text-caption font-mono-tabular text-status-critical space-y-1">
                      {prediction.cannibalizationWarnings.map((w, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-status-warning" />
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
              bodyPlans={selectedBodyPlans}
              depots={depots}
              planById={planById}
              facByKey={facByKey}
              activeLayer={activeLayer}
              saving={saving}
              collapsed={panelCollapse.isCollapsed("observed_body")}
              onToggleCollapse={() => panelCollapse.toggle("observed_body")}
              onImportAsset={(asset) => void handleImportObservedToPlan(asset)}
              onSetDepotPlanLink={(marketId, planId) =>
                void handleSetDepotPlanLink(marketId, planId)
              }
              systemName={activeSystemName}
            />

            {/* Add Facility to Selected Body */}
            <section className="bg-surface-panel border border-hairline p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
                <button
                  type="button"
                  onClick={() => panelCollapse.toggle("assign")}
                  className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink cursor-pointer"
                >
                  {panelCollapse.isCollapsed("assign") ? (
                    <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
                  )}
                  <span>
                    Assign Facility to {selectedBody.name} ({activeLayer.toUpperCase()})
                  </span>
                </button>
                {ledger && (
                  <div className="text-micro font-mono-tabular text-ink-secondary">
                    Next Major Port Cost:{" "}
                    <span className="text-status-complete">T2 = {ledger.nextTier2PortCost}</span>
                    {" · "}
                    <span className="text-accent-hi">T3 = {ledger.nextTier3PortCost}</span>
                    {ledger.additionalTieredPorts >= 2 && (
                      <span className="ml-1.5 text-status-active">
                        (Escalation Active)
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!panelCollapse.isCollapsed("assign") && (
              <>

              {/* Location + Category Filters */}
              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-caption">
                <div className="inline-flex border border-hairline">
                  <button
                    type="button"
                    onClick={() => handleSlotKindChange("orbital")}
                    className={`px-3 py-1 cursor-pointer ${
                      slotKind === "orbital"
                        ? "bg-accent/20 text-ink"
                        : "bg-surface-canvas text-ink-secondary hover:text-ink"
                    }`}
                  >
                    Orbital
                  </button>
                  <button
                    type="button"
                    disabled={!selectedBody.landable}
                    onClick={() => handleSlotKindChange("surface")}
                    className={`px-3 py-1 border-l border-hairline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      slotKind === "surface"
                        ? "bg-accent/20 text-ink"
                        : "bg-surface-canvas text-ink-secondary hover:text-ink"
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
                      className={`px-2 py-1 text-micro border cursor-pointer ${
                        categoryFilter === cat
                          ? "border-accent bg-accent/15 text-accent-hi"
                          : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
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
                  className="w-full bg-surface-canvas border border-hairline px-2.5 py-2 text-ink"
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
                    className="sm:col-span-6 bg-surface-canvas border border-hairline px-2.5 py-2 text-ink placeholder:text-ink-tertiary"
                  />

                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as "planned" | "active" | "built")
                    }
                    className="sm:col-span-3 bg-surface-canvas border border-hairline px-2.5 py-2 text-ink"
                  >
                    <option value="planned">Planned</option>
                    <option value="active">In Progress</option>
                    <option value="built">Done (Built)</option>
                  </select>

                  <button
                    type="button"
                    disabled={saving || !activeFacility}
                    onClick={() => void handleAddPlan()}
                    className="sm:col-span-3 px-3 py-2 bg-accent/15 border border-accent/60 text-ink hover:bg-accent/25 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add Slot</span>
                  </button>
                </div>
              </div>

              {/* Selected Facility Quick Spec Strip */}
              {activeFacility && (
                <div className="px-3 py-2 bg-surface-canvas border border-hairline/80 flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular text-ink-secondary">
                  <div>
                    <span className="text-ink">
                      {activeFacility.buildType ?? activeFacility.name}
                    </span>
                    {activeFacility.variants && activeFacility.variants.length > 0 && (
                      <span className="text-accent-hi">
                        {" "}
                        [{activeFacility.variants.join(" / ")}]
                      </span>
                    )}{" "}
                    · {activeFacility.isPort ? "Major/Minor Port" : "Supporting Link"} ·{" "}
                    Cost: {activeFacility.costT2 > 0 ? `${activeFacility.costT2} T2` : activeFacility.costT3 > 0 ? `${activeFacility.costT3} T3` : "0 pts"} ·{" "}
                    Awards: {activeFacility.rewardT2 > 0 ? `+${activeFacility.rewardT2} T2` : activeFacility.rewardT3 > 0 ? `+${activeFacility.rewardT3} T3` : "None"}
                  </div>
                  <div className="flex items-center gap-2">
                    <span>
                      ~{activeFacility.estimatedTons.toLocaleString()} t (
                      {Math.max(
                        1,
                        Math.ceil(
                          activeFacility.estimatedTons /
                            Math.max(16, shipCargoCapacity)
                        )
                      )}{" "}
                      runs @ {shipCargoCapacity}t)
                    </span>
                    {(activeFacility.requires?.length ?? 0) > 0 && (
                      <span className="text-status-active">
                        REQ: {activeFacility.requires!.join(", ")}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Affordability Guard */}
              {activeFacility &&
                status !== "built" &&
                (activeFacility.costT2 > sequenceLedger.endT2 ||
                  activeFacility.costT3 > sequenceLedger.endT3) && (
                  <div className="px-3 py-2 bg-status-active/10 border border-status-active/50 text-micro font-mono-tabular text-status-active flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-status-active shrink-0" />
                    <span>
                      {activeFacility.costT2 > sequenceLedger.endT2
                        ? `Needs ${activeFacility.costT2} T2 pts (${sequenceLedger.endT2} projected after current queue). Queue ${activeFacility.costT2 - Math.max(0, sequenceLedger.endT2)}× 0-cost T1 builds first to unlock.`
                        : `Needs ${activeFacility.costT3} T3 pts (${sequenceLedger.endT3} projected after current queue). Queue T2 builds first to unlock.`}
                    </span>
                  </div>
                )}
              </>
              )}
            </section>

            {/* Assigned Slots (Selected Body or Full System Build Queue) */}
            <section className="bg-surface-panel border border-hairline p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
                <button
                  type="button"
                  onClick={() => panelCollapse.toggle("slots")}
                  className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink cursor-pointer"
                >
                  {panelCollapse.isCollapsed("slots") ? (
                    <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
                  )}
                  <span>
                    {showSystemQueue
                      ? `Full System Build Queue (${displayedPlans.length}${displayedPlans.length !== plans.length ? ` / ${plans.length}` : ""})`
                      : `Assigned Slots on ${selectedBody.name} (${displayedPlans.length})`}
                  </span>
                </button>
                <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "planned", label: "Queued" },
                      { id: "built", label: "Built" },
                      { id: "era:1", label: "Era I" },
                      { id: "era:2", label: "Era II" },
                      { id: "era:3", label: "Era III" },
                      { id: "era:4", label: "Era IV" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setQueueFilter(f.id)}
                      className={`px-1.5 py-0.5 border cursor-pointer ${
                        queueFilter === f.id
                          ? "border-accent/70 bg-accent/18 text-ink"
                          : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setShowSystemQueue((v) => !v)}
                    className="px-2 py-0.5 border border-hairline bg-surface-canvas text-accent-hi hover:border-accent cursor-pointer"
                  >
                    {showSystemQueue
                      ? `Only ${shortBodyLabel(selectedBody.name, activeSystemName)}`
                      : `All System (${plans.length})`}
                  </button>
                </div>
              </div>

              {!panelCollapse.isCollapsed("slots") &&
              (displayedPlans.length === 0 ? (
                <div className="text-xs font-mono-tabular text-ink-tertiary py-2">
                  No facilities assigned yet. Pick a structure above to simulate
                  point escalation, Strong/Weak economy links, and haulage.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {displayedPlans.map((p) => {
                    const b = bodyById.get(p.bodyId);
                    const f = facByKey.get(p.facilityKey);
                    const cost = ledger?.itemCosts[p.id];
                    const seq = sequenceLedger.byId.get(p.id);
                    return (
                      <div
                        key={p.id}
                        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-surface-canvas border border-hairline border-l-2 text-xs font-mono-tabular ${
                          p.status === "built"
                            ? "border-l-status-complete"
                            : seq && !seq.canAfford
                              ? "border-l-status-critical"
                              : p.status === "active"
                                ? "border-l-status-active"
                                : "border-l-accent"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          {seq && seq.stepNum > 0 && (
                            <span className="px-1.5 py-0.5 text-micro bg-surface-elevated border border-line-strong text-ink font-semibold">
                              #{seq.stepNum}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCycleStatus(p)}
                            title="Click to cycle: Planned -> In Progress -> Done (Built)"
                            className={`px-1.5 py-0.5 text-micro uppercase border cursor-pointer ${
                              p.status === "built"
                                ? "border-status-complete/60 text-status-complete bg-status-complete/10"
                                : p.status === "active"
                                  ? "border-status-active/60 text-status-active bg-status-active/10"
                                  : "border-accent/50 text-accent-hi bg-accent/10"
                            }`}
                          >
                            {planCompletionLabel(p.status)}
                          </button>
                          {seq && p.status !== "built" && (
                            <span
                              className={`px-1.5 py-0.5 text-micro uppercase border ${
                                seq.canAfford
                                  ? "border-status-complete/50 bg-status-complete/12 text-status-complete"
                                  : "border-status-critical/60 bg-status-critical/15 text-status-critical"
                              }`}
                            >
                              {seq.canAfford
                                ? "READY"
                                : seq.missingT2 > 0
                                  ? `LOCKED · NEEDS +${seq.missingT2} T2`
                                  : `LOCKED · NEEDS +${seq.missingT3} T3`}
                            </span>
                          )}
                          <span className="text-ink font-medium">
                            {p.customName || f?.name || p.facilityKey}
                          </span>
                          {p.customName && f && (
                            <span className="text-micro text-ink-secondary">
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
                              className="text-micro text-accent-hi hover:underline cursor-pointer"
                            >
                              {b.name}
                            </button>
                          )}
                          <span className="text-micro uppercase text-ink-tertiary">
                            {p.slotKind} · T{f?.tier ?? "?"}
                          </span>
                          {seq && (
                            <span className="px-1.5 py-0.5 text-micro bg-surface-panel border border-hairline text-ink-secondary">
                              T2: {seq.t2Before}→{seq.t2After}
                              {seq.costT3 > 0 || seq.rewardT3 > 0
                                ? ` · T3: ${seq.t3Before}→${seq.t3After}`
                                : ""}
                              {seq.trips > 0 ? ` · ~${seq.trips}r` : ""}
                            </span>
                          )}
                          {cost?.isPrimary ? (
                            <span className="px-1 text-micro bg-status-complete/15 border border-status-complete/40 text-status-complete">
                              PRIMARY CLAIM (0 PTS)
                            </span>
                          ) : cost && (cost.t2 > 0 || cost.t3 > 0) ? (
                            <span
                              className={`px-1 text-micro border ${
                                cost.escalationStep > 0
                                  ? "bg-status-critical/15 border-status-critical/50 text-status-warning"
                                  : "bg-surface-elevated border-hairline text-ink-secondary"
                              }`}
                            >
                              {cost.t2 > 0 ? `-${cost.t2} T2` : `-${cost.t3} T3`}
                              {cost.escalationStep > 0 ? " ESCALATED" : ""}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-caption text-ink-secondary">
                            {(f?.estimatedTons ?? 0).toLocaleString()} t
                          </span>
                          {p.status !== "built" && (
                            <button
                              type="button"
                              disabled={stagingPlanId === p.id}
                              onClick={() => void handleStageForHauling(p)}
                              title={
                                p.status === "active"
                                  ? "Open this active build in Hauling"
                                  : "Mark active and send to Hauling queue"
                              }
                              className={`px-1.5 py-0.5 text-micro uppercase border inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                                p.status === "active"
                                  ? "border-status-active/55 bg-status-active/12 text-status-active hover:bg-status-active/20"
                                  : "border-accent/55 bg-accent/12 text-accent-hi hover:bg-accent/25"
                              }`}
                            >
                              <Truck className="w-3 h-3" />
                              <span>
                                {p.status === "active" ? "In Hauling" : "Stage"}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            title="Move earlier in build order"
                            onClick={() => void handleShiftPriority(p, -1)}
                            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Move later in build order"
                            onClick={() => void handleShiftPriority(p, 1)}
                            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Remove from plan"
                            onClick={() => void handleDelete(p.id)}
                            className="p-1 text-ink-secondary hover:text-status-warning cursor-pointer"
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
      {isHip88323 && (
        <TrailblazerSlotsPanel
          bodies={bodies}
          selectedBodyId={selectedBody?.bodyId ?? null}
          onSelectBody={setSelectedBodyId}
        />
      )}

      <RenameArxCalculatorPanel
        observed={observed}
        plans={plans}
        bodyById={bodyById}
        facilityNameFor={(key) => facByKey.get(key)?.name ?? key}
        activeSystemName={activeSystemName}
        activeSystemAddress={activeSystemAddress}
      />

      {economyMatrix.length > 0 && (
        <section className="bg-surface-panel border border-hairline p-3.5 space-y-2.5 font-mono-tabular">
          <button
            type="button"
            onClick={() => panelCollapse.toggle("econ_matrix")}
            className="w-full flex items-center justify-between gap-2 text-left text-caption uppercase tracking-[0.14em] text-ink cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {panelCollapse.isCollapsed("econ_matrix") ? (
                <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
              )}
              <span>
                {activeSystemName} System-Wide Economy Link Matrix ({economyMatrix.length} Active Bodies)
              </span>
            </span>
            <span className="text-micro text-ink-secondary">
              CLICK ANY ROW TO INSPECT
            </span>
          </button>

          {!panelCollapse.isCollapsed("econ_matrix") && (
            <div className="border-t border-hairline pt-2 overflow-x-auto">
              <table className="w-full text-left border-collapse text-caption">
                <thead className="text-micro uppercase text-ink-secondary border-b border-hairline">
                  <tr>
                    <th className="py-1 pr-3 w-28">Body</th>
                    <th className="py-1 px-2 w-24">Slots (O/S)</th>
                    <th className="py-1 px-2 w-24">Links (S/W)</th>
                    <th className="py-1 px-2">Predicted Economy Mix</th>
                    <th className="py-1 pl-2 text-right w-20">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline/50">
                  {economyMatrix.map((row) => (
                    <tr
                      key={row.bodyId}
                      onClick={() => setSelectedBodyId(row.bodyId)}
                      className={`cursor-pointer transition-colors ${
                        selectedBody?.bodyId === row.bodyId
                          ? "bg-accent/12"
                          : "hover:bg-surface-elevated/70"
                      }`}
                    >
                      <td className="py-1.5 pr-3 text-ink font-semibold whitespace-nowrap">
                        {shortBodyLabel(row.bodyName, activeSystemName)}
                      </td>
                      <td className="py-1.5 px-2 text-ink-secondary whitespace-nowrap">
                        {row.orbitalCount} / {row.surfaceCount}
                      </td>
                      <td className="py-1.5 px-2 text-accent-hi whitespace-nowrap">
                        {row.strongLinkCount}S · {row.weakLinkCount}W
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="flex flex-wrap gap-1.5">
                          {row.topEconomies.map((e) => (
                            <span
                              key={e.economy}
                              className={`px-1.5 py-0.5 text-micro border inline-flex items-center gap-1 ${
                                e.protectedTopTwo
                                  ? "border-status-complete/45 bg-status-complete/10 text-ink"
                                  : "border-status-active/40 bg-status-active/10 text-status-active"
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
                          <span className="px-1.5 py-0.5 text-micro border border-status-critical/45 bg-status-critical/12 text-status-warning">
                            {row.warningCount} WARN
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 text-micro border border-status-complete/35 bg-status-complete/10 text-status-complete">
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
        publicSyncAvailable={isHip88323}
        systemName={activeSystemName}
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
          <section className="bg-surface-panel border border-hairline p-3.5 space-y-2.5">
            <button
              type="button"
              onClick={() => panelCollapse.toggle("blueprint_haul")}
              className="w-full flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2 cursor-pointer text-left"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                {panelCollapse.isCollapsed("blueprint_haul") ? (
                  <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
                )}
                <span>
                  Planned Blueprint Estimated Haulage ({ledger.shoppingList.length} Commodities · {grouped.length} Categories)
                </span>
              </span>
              <span className="text-micro font-mono-tabular text-ink-secondary">
                Net Left: {totalAfterCarriers.toLocaleString()} /{" "}
                {ledger.remainingPlannedTons.toLocaleString()} t
              </span>
            </button>

            {!panelCollapse.isCollapsed("blueprint_haul") && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono-tabular text-caption">
                  <thead className="text-micro text-ink-secondary uppercase border-b border-hairline">
                    <tr>
                      <th className="py-1 pr-3">Commodity</th>
                      <th className="py-1 px-2 text-right w-24">Planned Est</th>
                      <th className="py-1 px-2 text-right w-24">On Carriers</th>
                      <th className="py-1 px-2 text-right w-24">Still Needed</th>
                      <th className="py-1 pl-2 text-right w-16">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline/50">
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
                            className="bg-surface-canvas hover:bg-surface-hover cursor-pointer"
                          >
                            <td className="py-1 px-2 text-micro uppercase tracking-wider">
                              <span className="inline-flex items-center gap-1.5">
                                {catMin ? (
                                  <ChevronRight className="w-3 h-3 text-ink-secondary" />
                                ) : (
                                  <ChevronDown className="w-3 h-3 text-ink-secondary" />
                                )}
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: grp.accent }}
                                />
                                <span className="text-ink">
                                  {grp.category} ({grp.items.length})
                                </span>
                              </span>
                            </td>
                            <td className="py-1 px-2 text-right text-micro text-ink whitespace-nowrap">
                              {catPlanned.toLocaleString()} t
                            </td>
                            <td className="py-1 px-2 text-right text-micro text-accent-hi whitespace-nowrap">
                              {catCarriers > 0
                                ? `${catCarriers.toLocaleString()} t`
                                : "--"}
                            </td>
                            <td
                              className={`py-1 px-2 text-right text-micro font-semibold whitespace-nowrap ${
                                catNet === 0 ? "text-status-complete" : "text-status-warning"
                              }`}
                            >
                              {catNet.toLocaleString()} t
                            </td>
                            <td className="py-1 pl-2 text-right text-micro text-ink-tertiary">
                              {catMin ? "EXPAND" : "HIDE"}
                            </td>
                          </tr>
                          {!catMin &&
                            grp.items.map(({ item }) => (
                              <tr
                                key={item.symbol}
                                className="hover:bg-surface-elevated/45"
                              >
                                <td className="py-1 pl-5 pr-3 text-ink">
                                  {item.name}
                                </td>
                                <td className="py-1 px-2 text-right text-ink-secondary whitespace-nowrap">
                                  {item.plannedTons.toLocaleString()} t
                                </td>
                                <td className="py-1 px-2 text-right text-accent-hi whitespace-nowrap">
                                  {item.onCarriers > 0
                                    ? `${item.onCarriers.toLocaleString()} t`
                                    : "--"}
                                </td>
                                <td
                                  className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
                                    item.afterCarriers === 0
                                      ? "text-status-complete"
                                      : "text-status-warning"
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
                                      className="px-1.5 py-0.5 border border-accent/40 text-accent-hi hover:bg-accent/15 text-micro cursor-pointer"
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
