import type {
  ActiveDepot,
  FleetCarrier,
  StationInfo,
  SurfacePoi,
  SystemBody,
  SystemSignal,
} from "../types";

export interface FacilityStats {
  population: number;
  security: number;
  techLevel: number;
  wealth: number;
  standardOfLiving: number;
  developmentLevel: number;
}

export interface FacilityCommodityCost {
  symbol: string;
  name: string;
  amount: number;
}

export interface CatalogSourceCredit {
  name: string;
  scope: string;
}

export interface TrailblazersFacility {
  key: string;
  name: string;
  buildType?: string;
  variants?: string[];
  category: string;
  location: "orbital" | "surface";
  tier: 1 | 2 | 3;
  isPort: boolean;
  costT2: number;
  costT3: number;
  rewardT2: number;
  rewardT3: number;
  economy: string;
  strongLinkWeight?: number;
  requires?: string[];
  unlocksServices?: string[];
  stats: FacilityStats;
  estimatedTons: number;
  commodities: FacilityCommodityCost[];
}

export interface TrailblazersCatalog {
  schemaVersion: number;
  notes: string;
  sources?: CatalogSourceCredit[];
  facilities: TrailblazersFacility[];
}

export interface ConstructionPlanItem {
  id: string;
  layer: "local" | "global";
  bodyId: number;
  slotKind: "orbital" | "surface";
  slotIndex: number;
  facilityKey: string;
  customName: string | null;
  status: "planned" | "active" | "built";
  priority: number;
  notes: string | null;
  ownerUserId?: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PlanItemCostBreakdown {
  t2: number;
  t3: number;
  isPrimary: boolean;
  escalationStep: number;
}

export interface PlanLedgerSummary {
  t2Earned: number;
  t2Spent: number;
  t2Balance: number;
  t3Earned: number;
  t3Spent: number;
  t3Balance: number;
  additionalTieredPorts: number;
  nextTier2PortCost: number;
  nextTier3PortCost: number;
  itemCosts: Record<string, PlanItemCostBreakdown>;
  totalEstimatedTons: number;
  remainingPlannedTons: number;
  stats: FacilityStats;
  shoppingList: Array<{
    symbol: string;
    name: string;
    plannedTons: number;
  }>;
  warnings: string[];
}

export interface BodyTraitModifier {
  label: string;
  economy: string;
  delta: number;
}

export interface BodyNaturalProfile {
  primaryLabel: string;
  baseEconomies: Record<string, number>;
  traits: BodyTraitModifier[];
}

export interface EconomyShare {
  economy: string;
  weight: number;
  percent: number;
  strongContribution: number;
  weakContribution: number;
  protectedTopTwo: boolean;
}

export interface BodyEconomyPrediction {
  bodyId: number;
  natural: BodyNaturalProfile;
  mainOrbitalPort: string | null;
  mainSurfacePort: string | null;
  shares: EconomyShare[];
  unlockedServices: string[];
  cannibalizationWarnings: string[];
  strongLinkCount: number;
  weakLinkCount: number;
}

export interface NetDepotCommodity {
  symbol: string;
  name: string;
  required: number;
  provided: number;
  rawRemaining: number;
  stagedOnCarriers: number;
  inShipCargo: number;
  netDeficit: number;
  payment: number;
  depotCount?: number;
}

const LEGACY_FACILITY_ALIASES: Record<string, string> = {
  surface_settlement_extraction_s: "settlement_mining_small",
  surface_settlement_agriculture_s: "settlement_agri_small",
  surface_settlement_industrial_s: "settlement_industrial_small",
  surface_settlement_military_s: "settlement_military",
  surface_hub_refinery: "hub_refinery",
  surface_hub_hightech: "hub_hightech",
  surface_hub_industrial: "hub_industrial",
  surface_hub_military: "hub_military",
  planetary_port_t1: "planetary_port_outpost",
  planetary_port_t3: "planetary_port_large",
};

export function resolveFacility(
  facByKey: ReadonlyMap<string, TrailblazersFacility>,
  key: string
): TrailblazersFacility | undefined {
  return facByKey.get(key) ?? facByKey.get(LEGACY_FACILITY_ALIASES[key] ?? "");
}

/**
 * Computes the next T2 and T3 major port cost given `additionalTieredPorts` already initiated
 * (excluding the exempt Primary Claim Port).
 * Exact Trailblazers sequence (Mechan / Nowski / Ian Doncaster Mega Guide):
 * - 1st & 2nd additional port (n = 0, 1): T2 = 3, T3 = 6
 * - 3rd additional port onward (n >= 2): T2 = 3 + (n - 1) * 2 (5, 7, 9...), T3 = 6 + (n - 1) * 6 (12, 18, 24...)
 */
export function computeNextPortCosts(additionalTieredPorts: number): {
  t2: number;
  t3: number;
  escalationStep: number;
} {
  const step = Math.max(0, additionalTieredPorts - 1);
  return {
    t2: 3 + step * 2,
    t3: 6 + step * 6,
    escalationStep: step,
  };
}

/**
 * Derives a HIP 88323 body's baseline Colony planetary override (1.0 total)
 * and ±0.4 Strong Link trait modifiers directly from its scan telemetry.
 */
export function getBodyNaturalProfile(body: SystemBody): BodyNaturalProfile {
  const sub = (body.subType ?? "").toLowerCase();
  const baseEconomies: Record<string, number> = {};
  let primaryLabel = "Colony";

  if (body.bodyType === "Star" || body.bodyType === "Barycentre") {
    primaryLabel = "Stellar";
  } else if (sub.includes("rocky ice")) {
    baseEconomies["Refinery"] = 0.5;
    baseEconomies["Industrial"] = 0.5;
    primaryLabel = "Refinery / Industrial";
  } else if (sub.includes("rocky")) {
    baseEconomies["Refinery"] = 1.0;
    primaryLabel = "Refinery";
  } else if (sub.includes("metal")) {
    baseEconomies["Extraction"] = 1.0;
    primaryLabel = "Extraction";
  } else if (sub.includes("icy")) {
    baseEconomies["Industrial"] = 1.0;
    primaryLabel = "Industrial";
  } else if (sub.includes("earth") || sub.includes("water")) {
    baseEconomies["Agriculture"] = 0.6;
    baseEconomies["Tourism"] = 0.4;
    primaryLabel = "Agriculture / Tourism";
  } else if (sub.includes("ammonia")) {
    baseEconomies["High Tech"] = 1.0;
    primaryLabel = "High Tech";
  } else if (sub.includes("gas giant")) {
    baseEconomies["Industrial"] = 0.6;
    baseEconomies["High Tech"] = 0.4;
    primaryLabel = "Industrial / High Tech";
  } else {
    baseEconomies["Colony"] = 1.0;
  }

  const traits: BodyTraitModifier[] = [];
  if (body.rings.length > 0) {
    traits.push({ label: "Rings", economy: "Extraction", delta: 0.4 });
  }
  if (
    body.volcanismType &&
    body.volcanismType.trim().length > 0 &&
    !body.volcanismType.toLowerCase().includes("no volcanism")
  ) {
    traits.push({ label: "Volcanism", economy: "Extraction", delta: 0.4 });
  }

  const signals = body.surfaceSignals ?? [];
  const hasGeo = signals.some((s) =>
    s.name.toLowerCase().includes("geological")
  );
  const hasBio = signals.some((s) =>
    s.name.toLowerCase().includes("biological")
  );
  if (hasGeo) {
    traits.push({ label: "Geologicals", economy: "Extraction", delta: 0.4 });
    traits.push({ label: "Geologicals", economy: "Industrial", delta: 0.4 });
  }
  if (hasBio) {
    traits.push({ label: "Biologicals", economy: "Agriculture", delta: 0.4 });
  }

  return { primaryLabel, baseEconomies, traits };
}

/**
 * Predicts a body's effective station economy mix using Update 3+ Market Links math:
 * - Planetary Base Override (1.0) for Colony-base ports, or intrinsic port economy (1.0)
 * - Strong Links on the same body (strongLinkWeight, default 0.4) + additive body trait modifiers (±0.4)
 * - Weak Links from supporting facilities on all other HIP 88323 bodies (0.05 fixed)
 * - Top-Two protection & Refinery/Industrial/High Tech cannibalization alerts
 */
export function predictBodyEconomy(
  body: SystemBody,
  allPlans: readonly ConstructionPlanItem[],
  catalog: TrailblazersCatalog
): BodyEconomyPrediction {
  const facByKey = new Map(catalog.facilities.map((f) => [f.key, f]));
  const natural = getBodyNaturalProfile(body);

  const localItems = allPlans
    .filter((p) => p.bodyId === body.bodyId)
    .sort((a, b) => a.priority - b.priority);
  const remoteItems = allPlans.filter((p) => p.bodyId !== body.bodyId);

  let mainOrbitalPort: { name: string; fac: TrailblazersFacility } | null = null;
  let mainSurfacePort: { name: string; fac: TrailblazersFacility } | null = null;

  for (const item of localItems) {
    const fac = resolveFacility(facByKey, item.facilityKey);
    if (!fac || !fac.isPort) continue;
    const label = item.customName || fac.name;
    if (item.slotKind === "orbital") {
      if (!mainOrbitalPort || fac.tier > mainOrbitalPort.fac.tier) {
        mainOrbitalPort = { name: label, fac };
      }
    } else if (item.slotKind === "surface") {
      if (!mainSurfacePort || fac.tier > mainSurfacePort.fac.tier) {
        mainSurfacePort = { name: label, fac };
      }
    }
  }

  const totals = new Map<
    string,
    { base: number; strong: number; strongFac: number; weak: number }
  >();
  const addWeight = (
    econ: string,
    kind: "base" | "strongFac" | "strongTrait" | "weak",
    amount: number
  ) => {
    if (!econ || econ === "Colony" || amount === 0) return;
    const cur = totals.get(econ) ?? { base: 0, strong: 0, strongFac: 0, weak: 0 };
    if (kind === "strongFac") {
      cur.strong = Math.max(0, cur.strong + amount);
      cur.strongFac = Math.max(0, cur.strongFac + amount);
    } else if (kind === "strongTrait") {
      cur.strong = Math.max(0, cur.strong + amount);
    } else {
      cur[kind] = Math.max(0, cur[kind] + amount);
    }
    totals.set(econ, cur);
  };

  // Determine anchor port for base economy
  const anchorPort = mainOrbitalPort ?? mainSurfacePort;
  if (!anchorPort || anchorPort.fac.economy === "Colony") {
    for (const [econ, w] of Object.entries(natural.baseEconomies)) {
      addWeight(econ, "base", w);
    }
  } else {
    addWeight(anchorPort.fac.economy, "base", 1.0);
  }

  const services = new Set<string>();
  let strongLinkCount = 0;

  for (const item of localItems) {
    const fac = resolveFacility(facByKey, item.facilityKey);
    if (!fac) continue;
    for (const svc of fac.unlocksServices ?? []) {
      services.add(svc);
    }
    // Every local supporting facility (and secondary ports on same body) contributes a Strong Link
    const isAnchor =
      (mainOrbitalPort && item === localItems.find((x) => (x.customName || resolveFacility(facByKey, x.facilityKey)?.name) === mainOrbitalPort?.name)) &&
      fac.isPort;
    if (!fac.isPort || (!isAnchor && mainOrbitalPort && mainSurfacePort)) {
      const w = fac.strongLinkWeight ?? 0.4;
      const econ = fac.economy === "Colony" ? Object.keys(natural.baseEconomies)[0] ?? "Colony" : fac.economy;
      addWeight(econ, "strongFac", w);
      strongLinkCount += 1;
    }
  }

  // Apply planetary trait strong-link modifiers (±0.4) to active economies or planetary traits
  for (const trait of natural.traits) {
    if (totals.has(trait.economy) || strongLinkCount > 0 || anchorPort) {
      addWeight(trait.economy, "strongTrait", trait.delta);
    }
  }

  // Cross-body Weak Links (0.05 fixed per supporting facility on other bodies)
  let weakLinkCount = 0;
  for (const item of remoteItems) {
    const fac = resolveFacility(facByKey, item.facilityKey);
    if (!fac || fac.isPort) continue;
    if (fac.economy && fac.economy !== "Colony") {
      addWeight(fac.economy, "weak", 0.05);
      weakLinkCount += 1;
    }
  }

  const rawEntries = [...totals.entries()]
    .map(([economy, v]) => ({
      economy,
      weight: v.base + v.strong + v.weak,
      strongContribution: v.strong,
      weakContribution: v.weak,
    }))
    .filter((e) => e.weight > 0.001)
    .sort((a, b) => b.weight - a.weight);

  const totalWeight = rawEntries.reduce((acc, e) => acc + e.weight, 0);
  const shares: EconomyShare[] = rawEntries.map((e, idx) => ({
    economy: e.economy,
    weight: Number(e.weight.toFixed(2)),
    percent: totalWeight > 0 ? Math.round((e.weight / totalWeight) * 100) : 0,
    strongContribution: Number(e.strongContribution.toFixed(2)),
    weakContribution: Number(e.weakContribution.toFixed(2)),
    protectedTopTwo: idx < 2,
  }));

  // Detect economy cannibalization hazards (Mega Guide rules).
  // Evaluate only against economies that actually belong to this body (planetary base or local facility),
  // so 0.05 passive cross-body weak links from unrelated worlds do not trigger false alarms.
  const cannibalizationWarnings: string[] = [];
  const rankOf = (name: string) => shares.findIndex((s) => s.economy === name);
  const localIntent = (name: string) => {
    const v = totals.get(name);
    return !!v && v.base + v.strongFac > 0;
  };
  const significantThreat = (name: string) => {
    const v = totals.get(name);
    return !!v && (v.base + v.strongFac > 0 || v.weak >= 0.25);
  };

  const refIdx = rankOf("Refinery");
  const indIdx = rankOf("Industrial");
  const milIdx = rankOf("Military");
  const htIdx = rankOf("High Tech");

  const refIsLocal = refIdx >= 0 && localIntent("Refinery");
  const indThreat = indIdx >= 0 && significantThreat("Industrial");
  const milThreat = milIdx >= 0 && significantThreat("Military");

  if (refIsLocal && (indThreat || milThreat)) {
    if (refIdx >= 2) {
      cannibalizationWarnings.push(
        "Refinery dropped outside Top-2 protection: Industrial/Military links will cannibalize CMM Composites and metals."
      );
    } else if ((indThreat && indIdx >= 2) || (milThreat && milIdx >= 2)) {
      cannibalizationWarnings.push(
        "Tertiary Industrial/Military bleed detected alongside Refinery: monitor CMM Composite and Steel market stock."
      );
    }
  }
  if (indIdx >= 0 && localIntent("Industrial") && htIdx >= 0 && indIdx >= 2) {
    cannibalizationWarnings.push(
      "Industrial dropped outside Top-2 protection: High Tech consumption may drain machinery exports."
    );
  }

  return {
    bodyId: body.bodyId,
    natural,
    mainOrbitalPort: mainOrbitalPort?.name ?? null,
    mainSurfacePort: mainSurfacePort?.name ?? null,
    shares,
    unlockedServices: [...services],
    cannibalizationWarnings,
    strongLinkCount,
    weakLinkCount,
  };
}

/**
 * Deterministic Trailblazers Construction Point, Escalation & System Stat calculator.
 * Implements Frontier's exact post-primary-port escalation rule:
 * - First built/planned port (Primary Claim Port) costs 0 points and is exempt from escalation.
 * - 1st & 2nd additional T2/T3 ports pay base cost (3 T2 / 6 T3).
 * - 3rd additional port onward escalates on a shared pool: T2 (+2/port: 5, 7, 9...) & T3 (+6/port: 12, 18, 24...).
 */
export function evaluateConstructionPlan(
  plans: readonly ConstructionPlanItem[],
  catalog: TrailblazersCatalog,
  bodies: readonly SystemBody[]
): PlanLedgerSummary {
  const facByKey = new Map(catalog.facilities.map((f) => [f.key, f]));
  const bodyById = new Map(bodies.map((b) => [b.bodyId, b]));

  let t2Earned = 0;
  let t2Spent = 0;
  let t3Earned = 0;
  let t3Spent = 0;
  let totalEstimatedTons = 0;
  let remainingPlannedTons = 0;
  let additionalTieredPorts = 0;
  let primaryPortSeen = false;

  const stats: FacilityStats = {
    population: 0,
    security: 0,
    techLevel: 0,
    wealth: 0,
    standardOfLiving: 0,
    developmentLevel: 0,
  };
  const shoppingMap = new Map<string, { name: string; plannedTons: number }>();
  const warnings: string[] = [];
  const itemCosts: Record<string, PlanItemCostBreakdown> = {};

  // Process built items first, then active, then planned by priority
  const statusRank = { built: 0, active: 1, planned: 2 };
  const ordered = [...plans].sort(
    (a, b) => statusRank[a.status] - statusRank[b.status] || a.priority - b.priority
  );

  const presentKeys = new Set(
    plans.map((p) => resolveFacility(facByKey, p.facilityKey)?.key ?? p.facilityKey)
  );
  const slotUsage = new Map<string, number>();

  for (const item of ordered) {
    const fac = resolveFacility(facByKey, item.facilityKey);
    if (!fac) {
      warnings.push(`Unknown facility key "${item.facilityKey}" on plan ${item.id}`);
      continue;
    }

    const body = bodyById.get(item.bodyId);
    if (body && item.slotKind === "surface" && !body.landable) {
      warnings.push(`${body.name} is not landable (invalid surface slot for ${fac.name})`);
    }
    if (fac.location !== item.slotKind) {
      warnings.push(`${fac.name} is an ${fac.location} asset assigned to a ${item.slotKind} slot`);
    }

    // Track per-body slot limits when known
    const slotKey = `${item.bodyId}:${item.slotKind}`;
    slotUsage.set(slotKey, (slotUsage.get(slotKey) ?? 0) + 1);

    // Check facility prerequisites (ringed body or prerequisite facility)
    for (const req of fac.requires ?? []) {
      if (req === "body:ringed") {
        if (body && body.rings.length === 0) {
          warnings.push(`${fac.name} on ${body.name} requires a ringed body`);
        }
      } else if (req.startsWith("any:")) {
        const candidates = req.slice(4).split(",").map((s) => s.trim());
        const satisfied = candidates.some((k) => presentKeys.has(k));
        if (!satisfied) {
          const pretty = candidates
            .map((k) => facByKey.get(k)?.name ?? k)
            .slice(0, 2)
            .join(" or ");
          warnings.push(
            `${fac.name} (${body?.name ?? `Body #${item.bodyId}`}) requires a prerequisite such as ${pretty}`
          );
        }
      }
    }

    // Apply primary port exemption + exact 3rd-port escalation penalty
    let effCostT2 = fac.costT2;
    let effCostT3 = fac.costT3;
    let isPrimary = false;
    let escalationStep = 0;

    if (fac.isPort && !primaryPortSeen) {
      primaryPortSeen = true;
      isPrimary = true;
      effCostT2 = 0;
      effCostT3 = 0;
    } else if (fac.isPort && (fac.tier === 2 || fac.tier === 3)) {
      const next = computeNextPortCosts(additionalTieredPorts);
      escalationStep = next.escalationStep;
      if (fac.tier === 2 && effCostT2 > 0) {
        effCostT2 = next.t2;
      }
      if (fac.tier === 3 && effCostT3 > 0) {
        effCostT3 = next.t3;
      }
      additionalTieredPorts += 1;
    }

    itemCosts[item.id] = {
      t2: effCostT2,
      t3: effCostT3,
      isPrimary,
      escalationStep,
    };

    t2Earned += fac.rewardT2;
    t3Earned += fac.rewardT3;
    t2Spent += effCostT2;
    t3Spent += effCostT3;

    stats.population += fac.stats.population;
    stats.security += fac.stats.security;
    stats.techLevel += fac.stats.techLevel;
    stats.wealth += fac.stats.wealth;
    stats.standardOfLiving += fac.stats.standardOfLiving;
    stats.developmentLevel += fac.stats.developmentLevel;

    totalEstimatedTons += fac.estimatedTons;
    if (item.status !== "built") {
      remainingPlannedTons += fac.estimatedTons;
      for (const c of fac.commodities) {
        const prev = shoppingMap.get(c.symbol);
        shoppingMap.set(c.symbol, {
          name: c.name,
          plannedTons: (prev?.plannedTons ?? 0) + c.amount,
        });
      }
    }
  }

  // Validate per-body orbital/surface slot ceilings when recorded
  for (const body of bodies) {
    const usedOrb = slotUsage.get(`${body.bodyId}:orbital`) ?? 0;
    const usedSurf = slotUsage.get(`${body.bodyId}:surface`) ?? 0;
    if (body.orbitalSlots != null && usedOrb > body.orbitalSlots) {
      warnings.push(
        `${body.name} exceeds orbital slot capacity (${usedOrb} / ${body.orbitalSlots})`
      );
    }
    if (body.surfaceSlots != null && usedSurf > body.surfaceSlots) {
      warnings.push(
        `${body.name} exceeds surface slot capacity (${usedSurf} / ${body.surfaceSlots})`
      );
    }
  }

  const t2Balance = t2Earned - t2Spent;
  const t3Balance = t3Earned - t3Spent;
  if (t2Balance < 0) {
    warnings.push(`Tier 2 construction point deficit (${t2Balance})`);
  }
  if (t3Balance < 0) {
    warnings.push(`Tier 3 construction point deficit (${t3Balance})`);
  }

  const nextCosts = computeNextPortCosts(additionalTieredPorts);
  const shoppingList = [...shoppingMap.entries()]
    .map(([symbol, v]) => ({ symbol, name: v.name, plannedTons: v.plannedTons }))
    .sort((a, b) => b.plannedTons - a.plannedTons);

  return {
    t2Earned,
    t2Spent,
    t2Balance,
    t3Earned,
    t3Spent,
    t3Balance,
    additionalTieredPorts,
    nextTier2PortCost: nextCosts.t2,
    nextTier3PortCost: nextCosts.t3,
    itemCosts,
    totalEstimatedTons,
    remainingPlannedTons,
    stats,
    shoppingList,
    warnings,
  };
}

/**
 * Computes net remaining commodity deficits for a single live Construction Depot after
 * subtracting cargo currently staged across YTEC Fleet / Squadron Carriers.
 */
export function computeNetDepotDeficits(
  depot: ActiveDepot,
  carriers: readonly FleetCarrier[],
  shipCargoBySymbol: ReadonlyMap<string, number>
): NetDepotCommodity[] {
  const carrierTotals = new Map<string, number>();
  for (const carrier of carriers) {
    for (const item of carrier.cargo) {
      const avail = Math.max(item.qty, item.forSale);
      if (avail > 0) {
        carrierTotals.set(
          item.symbol,
          (carrierTotals.get(item.symbol) ?? 0) + avail
        );
      }
    }
  }

  return depot.resources
    .map((r) => {
      const rawRemaining = Math.max(0, r.required - r.provided);
      const stagedOnCarriers = carrierTotals.get(r.symbol) ?? 0;
      const inShipCargo = shipCargoBySymbol.get(r.symbol) ?? 0;
      const netDeficit = Math.max(0, rawRemaining - stagedOnCarriers);
      return {
        symbol: r.symbol,
        name: r.name,
        required: r.required,
        provided: r.provided,
        rawRemaining,
        stagedOnCarriers,
        inShipCargo,
        netDeficit,
        payment: r.payment,
      };
    })
    .sort((a, b) => b.netDeficit - a.netDeficit || b.rawRemaining - a.rawRemaining);
}

export interface InferredBuildType {
  facilityKey: string | null;
  buildType: string;
  category: string;
  tier: 1 | 2 | 3 | null;
  variants: string[];
  confirmed: boolean;
  reason: string;
}

/**
 * Resolves a live Construction Depot's Trailblazers Build Type & Installation subtype.
 * Uses Architect confirmation (`depot.buildType`) when set; otherwise fingerprints the
 * depot's total required tonnage, orbital/surface placement, and signature commodities
 * (e.g. Battle Weapons/Reactive Armour -> Military Installation vs Non-Lethal Weapons ->
 * Security/Government Installation vs Micro Controllers/Semiconductors -> Comms/Relay/Satellite).
 */
export function inferDepotBuildType(
  depot: ActiveDepot,
  catalog: TrailblazersCatalog | null
): InferredBuildType {
  const facByKey = new Map((catalog?.facilities ?? []).map((f) => [f.key, f]));

  if (depot.buildType && depot.buildType.trim().length > 0) {
    const raw = depot.buildType.trim();
    const matched =
      resolveFacility(facByKey, raw) ??
      (catalog?.facilities ?? []).find(
        (f) =>
          (f.buildType ?? f.name).toLowerCase() === raw.toLowerCase() ||
          f.name.toLowerCase() === raw.toLowerCase()
      );
    if (matched) {
      return {
        facilityKey: matched.key,
        buildType: matched.buildType ?? matched.name,
        category: matched.category,
        tier: matched.tier,
        variants: matched.variants ?? [],
        confirmed: true,
        reason: "Confirmed by Architect",
      };
    }
    return {
      facilityKey: null,
      buildType: raw,
      category: "Custom Tag",
      tier: null,
      variants: [],
      confirmed: true,
      reason: "Confirmed by Architect",
    };
  }

  const isSurface = depot.stationName.toLowerCase().includes("planetary");
  const totalTons = depot.resources.reduce((acc, r) => acc + r.required, 0);
  const syms = new Set(depot.resources.map((r) => r.symbol));
  const has = (...keys: string[]) => keys.some((k) => syms.has(k));

  const pick = (key: string, reason: string): InferredBuildType => {
    const f = facByKey.get(key);
    return {
      facilityKey: f?.key ?? key,
      buildType: f?.buildType ?? f?.name ?? key,
      category: f?.category ?? (isSurface ? "Surface Asset" : "Orbital Installation"),
      tier: f?.tier ?? null,
      variants: f?.variants ?? [],
      confirmed: false,
      reason,
    };
  };

  if (depot.resources.length === 0 || totalTons === 0) {
    return {
      facilityKey: null,
      buildType: isSurface ? "Planetary Construction Site" : "Orbital Construction Site",
      category: isSurface ? "Surface" : "Orbital",
      tier: null,
      variants: [],
      confirmed: false,
      reason: "Awaiting commodity manifest",
    };
  }

  if (isSurface) {
    if (totalTons >= 120_000) return pick("planetary_port_large", `${totalTons.toLocaleString()} t surface port`);
    if (totalTons >= 28_000) {
      if (has("medicaldiagnosticequipment")) return pick("planetary_port_scientific", "Scientific planetary port manifest");
      if (has("powergenerators") && has("semiconductors")) return pick("planetary_port_industrial", "Industrial planetary port manifest");
      return pick("planetary_port_outpost", `${totalTons.toLocaleString()} t planetary outpost`);
    }
    if (totalTons >= 7_500) {
      if (has("battleweapons", "reactivearmour", "combatstabilisers")) return pick("hub_military", "Military weapons/armour manifest");
      if (has("medicaldiagnosticequipment")) return pick("hub_scientific", "Medical/scientific manifest");
      if (has("bioreducinglichen")) return pick("settlement_agri_large", "Agriculture bio-lichen manifest");
      if (has("wine", "liquor")) return pick("settlement_tourism_large", "Tourism luxury manifest");
      return pick("hub_refinery", `${totalTons.toLocaleString()} t T2 surface hub/settlement`);
    }
    if (has("battleweapons", "reactivearmour")) return pick("settlement_military", "Military settlement manifest");
    if (has("bioreducinglichen")) return pick("settlement_agri_small", "Agriculture settlement manifest");
    return pick("settlement_mining_small", `${totalTons.toLocaleString()} t T1 surface settlement`);
  }

  // Orbital builds
  if (totalTons >= 140_000) {
    return pick("starport_orbis", `${totalTons.toLocaleString()} t Tier 3 Starport`);
  }
  if (totalTons >= 42_000) {
    return pick("starport_coriolis", `${totalTons.toLocaleString()} t Tier 2 Starport`);
  }
  if (totalTons >= 15_000) {
    if (has("battleweapons", "reactivearmour")) return pick("outpost_military", "Military Outpost manifest");
    if (has("medicaldiagnosticequipment")) return pick("outpost_scientific", "Scientific Outpost manifest");
    if (has("liquor", "wine")) return pick("outpost_criminal", "Criminal Outpost manifest");
    if (has("superconductors") && has("powergenerators")) return pick("outpost_industrial", "Industrial Outpost manifest");
    return pick("outpost_commercial", `${totalTons.toLocaleString()} t Orbital Outpost`);
  }

  // Orbital Installations (~6k - 14k t): distinguish Military vs Security vs Comms vs Relay vs Satellite vs Medical vs Farm vs Bar
  if (has("battleweapons", "reactivearmour", "combatstabilisers", "militarygradefabrics")) {
    return pick("installation_military", "Battle Weapons / Reactive Armour / Combat Stabilisers");
  }
  if (has("nonlethalweapons")) {
    return pick("installation_security", "Non-Lethal Weapons security/government profile (~10k t)");
  }
  if (has("medicaldiagnosticequipment", "basicmedicines")) {
    return pick("installation_medical", "Medical supplies manifest");
  }
  if (has("bioreducinglichen")) {
    return pick("installation_space_farm", "Bioreducing Lichen space farm manifest");
  }
  if (has("wine", "liquor", "beer")) {
    return pick("installation_tourist_bar", "Tourism / Space Bar manifest");
  }
  if (has("microcontrollers") && has("semiconductors") && has("superconductors")) {
    if (totalTons <= 7_200) {
      return pick("installation_comms", `${totalTons.toLocaleString()} t Comms / Satellite / Relay profile`);
    }
    return pick("installation_relay", `${totalTons.toLocaleString()} t Relay / Comms profile`);
  }
  return pick("installation_satellite", `${totalTons.toLocaleString()} t Orbital Installation`);
}

/**
 * Merges all incomplete active HIP 88323 construction depots into one colony-wide
 * net haulage ledger so haulers can load carriers for multiple depots in one pass.
 */
export function aggregateActiveDepots(
  depots: readonly ActiveDepot[],
  carriers: readonly FleetCarrier[],
  shipCargoBySymbol: ReadonlyMap<string, number>
): NetDepotCommodity[] {
  const carrierTotals = new Map<string, number>();
  for (const carrier of carriers) {
    for (const item of carrier.cargo) {
      const avail = Math.max(item.qty, item.forSale);
      if (avail > 0) {
        carrierTotals.set(
          item.symbol,
          (carrierTotals.get(item.symbol) ?? 0) + avail
        );
      }
    }
  }

  const merged = new Map<
    string,
    {
      name: string;
      required: number;
      provided: number;
      payment: number;
      depots: Set<number>;
    }
  >();

  for (const depot of depots) {
    if (depot.complete || depot.failed) continue;
    for (const r of depot.resources) {
      const cur = merged.get(r.symbol) ?? {
        name: r.name,
        required: 0,
        provided: 0,
        payment: r.payment,
        depots: new Set<number>(),
      };
      cur.required += r.required;
      cur.provided += r.provided;
      cur.payment = Math.max(cur.payment, r.payment);
      cur.depots.add(depot.marketId);
      merged.set(r.symbol, cur);
    }
  }

  return [...merged.entries()]
    .map(([symbol, agg]) => {
      const rawRemaining = Math.max(0, agg.required - agg.provided);
      const stagedOnCarriers = carrierTotals.get(symbol) ?? 0;
      const inShipCargo = shipCargoBySymbol.get(symbol) ?? 0;
      const netDeficit = Math.max(0, rawRemaining - stagedOnCarriers);
      return {
        symbol,
        name: agg.name,
        required: agg.required,
        provided: agg.provided,
        rawRemaining,
        stagedOnCarriers,
        inShipCargo,
        netDeficit,
        payment: agg.payment,
        depotCount: agg.depots.size,
      };
    })
    .filter((r) => r.rawRemaining > 0)
    .sort((a, b) => b.netDeficit - a.netDeficit || b.rawRemaining - a.rawRemaining);
}

export interface SystemEconomyMatrixRow {
  bodyId: number;
  bodyName: string;
  slotCount: number;
  orbitalCount: number;
  surfaceCount: number;
  strongLinkCount: number;
  weakLinkCount: number;
  topEconomies: Array<{ economy: string; percent: number; protectedTopTwo: boolean }>;
  warningCount: number;
  warnings: string[];
}

/**
 * Computes a system-wide overview of predicted economies, Strong/Weak links, and
 * cannibalization risks across every HIP 88323 body that currently has planned/built slots.
 */
export function computeSystemEconomyMatrix(
  bodies: readonly SystemBody[],
  plans: readonly ConstructionPlanItem[],
  catalog: TrailblazersCatalog
): SystemEconomyMatrixRow[] {
  const byBody = new Map<number, ConstructionPlanItem[]>();
  for (const p of plans) {
    const list = byBody.get(p.bodyId) ?? [];
    list.push(p);
    byBody.set(p.bodyId, list);
  }

  const rows: SystemEconomyMatrixRow[] = [];
  for (const body of bodies) {
    const bPlans = byBody.get(body.bodyId);
    if (!bPlans || bPlans.length === 0) continue;
    const pred = predictBodyEconomy(body, plans, catalog);
    rows.push({
      bodyId: body.bodyId,
      bodyName: body.name,
      slotCount: bPlans.length,
      orbitalCount: bPlans.filter((p) => p.slotKind === "orbital").length,
      surfaceCount: bPlans.filter((p) => p.slotKind === "surface").length,
      strongLinkCount: pred.strongLinkCount,
      weakLinkCount: pred.weakLinkCount,
      topEconomies: pred.shares.slice(0, 3).map((s) => ({
        economy: s.economy,
        percent: s.percent,
        protectedTopTwo: s.protectedTopTwo,
      })),
      warningCount: pred.cannibalizationWarnings.length,
      warnings: pred.cannibalizationWarnings,
    });
  }

  return rows.sort((a, b) => b.slotCount - a.slotCount || a.bodyId - b.bodyId);
}

export interface ObservedBodyAsset {
  key: string;
  bodyId: number | null;
  name: string;
  cleanName: string;
  kind: "station" | "depot" | "installation" | "settlement";
  slotKind: "orbital" | "surface";
  state: "built" | "active";
  stationType: string;
  primaryEconomy: string | null;
  source: "local_journal" | "spansh" | "ardent" | "baseline" | "journal_fss";
  marketId?: number;
  signalKey?: string;
  progress?: number;
  landingPadsSummary?: string | null;
  maybeStaleDepot?: boolean;
  updatedAt?: string | null;
  suggestedFacilityKey: string;
}

export interface ObservedAssetsIndex {
  byBody: Map<number, ObservedBodyAsset[]>;
  unlinked: ObservedBodyAsset[];
  humanSignalsByBody: Map<number, number>;
}

export function stripConstructionPrefix(name: string): string {
  return name
    .replace(/^(?:Orbital|Planetary)\s+Construction\s+Site:\s*/i, "")
    .trim();
}

export function getBodyHumanSignalCount(body: SystemBody): number {
  let total = 0;
  for (const sig of body.surfaceSignals ?? []) {
    const n = sig.name.trim().toLowerCase();
    if (n === "human" || n.includes("signaltype_human")) {
      total += sig.count;
    }
  }
  return total;
}

export function isSurfaceStationType(
  stationType: string | null | undefined,
  latitudeDeg?: number | null
): boolean {
  if (latitudeDeg != null) return true;
  const st = (stationType ?? "").toLowerCase();
  return (
    st.includes("planetary") ||
    st.includes("crater") ||
    st.includes("surface") ||
    st.includes("settlement") ||
    st.includes("onfoot")
  );
}

export function inferFacilityKeyForObservedAsset(
  stationType: string | null | undefined,
  primaryEconomy: string | null | undefined,
  slotKind: "orbital" | "surface",
  catalog: TrailblazersCatalog | null
): string {
  const st = (stationType ?? "").toLowerCase();
  const econ = (primaryEconomy ?? "").toLowerCase();
  const pick = (key: string, fallback: string) => {
    if (!catalog) return key;
    if (catalog.facilities.some((f) => f.key === key)) return key;
    return fallback;
  };

  if (slotKind === "surface") {
    if (st.includes("craterport") || st.includes("large")) {
      return pick("planetary_port_large", "planetary_port_outpost");
    }
    if (st.includes("outpost") || st.includes("crateroutpost") || st.includes("port")) {
      if (econ.includes("high tech") || econ.includes("scientific")) {
        return pick("planetary_port_scientific", "planetary_port_outpost");
      }
      if (econ.includes("industrial")) {
        return pick("planetary_port_industrial", "planetary_port_outpost");
      }
      return pick("planetary_port_outpost", "planetary_port_outpost");
    }
    if (st.includes("hub")) {
      if (econ.includes("refinery")) return pick("hub_refinery", "planetary_port_outpost");
      if (econ.includes("military")) return pick("hub_military", "planetary_port_outpost");
      if (econ.includes("high tech")) return pick("hub_hightech", "planetary_port_outpost");
      if (econ.includes("industrial")) return pick("hub_industrial", "planetary_port_outpost");
      return pick("hub_refinery", "planetary_port_outpost");
    }
    if (st.includes("settlement") || st.includes("onfoot")) {
      if (econ.includes("military")) return pick("settlement_military", "settlement_mining_small");
      if (econ.includes("agriculture")) return pick("settlement_agri_small", "settlement_mining_small");
      if (econ.includes("industrial")) return pick("settlement_industrial_small", "settlement_mining_small");
      if (econ.includes("tourism")) return pick("settlement_tourism_large", "settlement_mining_small");
      if (econ.includes("refinery")) return pick("hub_refinery", "settlement_mining_small");
      return pick("settlement_mining_small", "settlement_mining_small");
    }
    if (econ.includes("refinery")) return pick("hub_refinery", "planetary_port_outpost");
    return pick("planetary_port_outpost", "planetary_port_outpost");
  }

  // Orbital
  if (st.includes("orbis") || st.includes("ocellus")) {
    return pick("starport_orbis", "starport_coriolis");
  }
  if (st.includes("coriolis") || st.includes("asteroid")) {
    return pick("starport_coriolis", "starport_coriolis");
  }
  if (st.includes("outpost")) {
    if (econ.includes("military")) return pick("outpost_military", "outpost_commercial");
    if (econ.includes("high tech") || econ.includes("scientific")) {
      return pick("outpost_scientific", "outpost_commercial");
    }
    if (econ.includes("industrial") || econ.includes("extraction")) {
      return pick("outpost_industrial", "outpost_commercial");
    }
    return pick("outpost_commercial", "outpost_commercial");
  }
  if (st.includes("installation")) {
    if (econ.includes("military")) return pick("installation_military", "installation_satellite");
    if (econ.includes("security")) return pick("installation_security", "installation_satellite");
    if (econ.includes("agriculture")) return pick("installation_space_farm", "installation_satellite");
    return pick("installation_satellite", "installation_satellite");
  }
  return pick("outpost_commercial", "starport_coriolis");
}

function normalizeSourceTag(
  raw: string | undefined
): ObservedBodyAsset["source"] {
  if (raw === "local_journal" || raw === "spansh" || raw === "ardent" || raw === "baseline") {
    return raw;
  }
  return "baseline";
}

function formatLandingPads(
  pads: StationInfo["landingPads"]
): string | null {
  if (!pads) return null;
  const parts: string[] = [];
  if (pads.large > 0) parts.push(`${pads.large}L`);
  if (pads.medium > 0) parts.push(`${pads.medium}M`);
  if (pads.small > 0) parts.push(`${pads.small}S`);
  return parts.length > 0 ? parts.join("/") : null;
}

/**
 * Unifies all journal-observed and read-only third-party (Spansh/Ardent) built and active
 * assets per body, deduplicating by MarketID and normalized asset name.
 */
export function buildObservedAssetsIndex(
  bodies: readonly SystemBody[],
  stations: readonly StationInfo[],
  depots: readonly ActiveDepot[],
  signals: readonly SystemSignal[],
  surfacePois: readonly SurfacePoi[],
  catalog: TrailblazersCatalog | null
): ObservedAssetsIndex {
  const byBody = new Map<number, ObservedBodyAsset[]>();
  const unlinked: ObservedBodyAsset[] = [];
  const humanSignalsByBody = new Map<number, number>();

  for (const b of bodies) {
    const h = getBodyHumanSignalCount(b);
    if (h > 0) humanSignalsByBody.set(b.bodyId, h);
  }

  const pushAsset = (asset: ObservedBodyAsset) => {
    if (asset.bodyId != null) {
      const list = byBody.get(asset.bodyId) ?? [];
      list.push(asset);
      byBody.set(asset.bodyId, list);
    } else {
      unlinked.push(asset);
    }
  };

  const seenMarketIds = new Set<number>();
  const seenNamesGlobal = new Set<string>();
  const seenNamesByBody = new Map<number, Set<string>>();
  const markName = (bodyId: number | null, cleanName: string) => {
    const k = cleanName.toLowerCase();
    seenNamesGlobal.add(k);
    if (bodyId != null) {
      const s = seenNamesByBody.get(bodyId) ?? new Set<string>();
      s.add(k);
      seenNamesByBody.set(bodyId, s);
    }
  };

  // 1. Live & completed depots from local journal / YTEC sync (highest priority for active builds)
  for (const d of depots) {
    if (d.failed) continue;
    const inferred = inferDepotBuildType(d, catalog);
    const isSurface = d.stationName.toLowerCase().includes("planetary");
    const slotKind: "orbital" | "surface" = isSurface ? "surface" : "orbital";
    const cleanName = stripConstructionPrefix(d.stationName);
    const facKey =
      inferred.facilityKey ??
      inferFacilityKeyForObservedAsset(inferred.buildType, null, slotKind, catalog);
    seenMarketIds.add(d.marketId);
    markName(d.bodyId ?? null, cleanName);

    pushAsset({
      key: `depot:${d.marketId}`,
      bodyId: d.bodyId ?? null,
      name: d.stationName,
      cleanName,
      kind: "depot",
      slotKind,
      state: d.complete ? "built" : "active",
      stationType: inferred.buildType,
      primaryEconomy: null,
      source: "local_journal",
      marketId: d.marketId,
      progress: d.progress,
      updatedAt: d.updatedAt,
      suggestedFacilityKey: facKey,
    });
  }

  // 2. Permanent & public-cached stations (local_journal > spansh > ardent > baseline)
  for (const st of stations) {
    if (st.stationType.toLowerCase().includes("carrier")) continue;
    if (seenMarketIds.has(st.marketId)) continue;
    const cleanName = stripConstructionPrefix(st.name);
    const slotKind: "orbital" | "surface" = isSurfaceStationType(
      st.stationType,
      st.latitudeDeg
    )
      ? "surface"
      : "orbital";
    const src = normalizeSourceTag(st.source);
    const hasConstSvc = (st.services ?? []).some(
      (s) => s.toLowerCase() === "construction services"
    );
    const isDepotType = st.stationType.toLowerCase().includes("constructiondepot");
    const maybeStaleDepot = src !== "local_journal" && (isDepotType || hasConstSvc);

    seenMarketIds.add(st.marketId);
    markName(st.bodyId ?? null, cleanName);

    pushAsset({
      key: `station:${st.marketId}`,
      bodyId: st.bodyId ?? null,
      name: st.name,
      cleanName,
      kind: "station",
      slotKind,
      state: "built",
      stationType: st.stationType,
      primaryEconomy: st.primaryEconomy,
      source: src,
      marketId: st.marketId,
      landingPadsSummary: formatLandingPads(st.landingPads),
      maybeStaleDepot,
      updatedAt: st.updatedAt ?? null,
      suggestedFacilityKey: inferFacilityKeyForObservedAsset(
        st.stationType,
        st.primaryEconomy,
        slotKind,
        catalog
      ),
    });
  }

  // 3. Visited surface settlements from ApproachSettlement (surface_pois)
  for (const poi of surfacePois) {
    if (poi.category.toLowerCase() !== "settlement") continue;
    const cleanName = stripConstructionPrefix(poi.poiName);
    const bodySeen = seenNamesByBody.get(poi.bodyId);
    if (bodySeen?.has(cleanName.toLowerCase())) continue;
    markName(poi.bodyId, cleanName);

    pushAsset({
      key: `poi:${poi.poiKey}`,
      bodyId: poi.bodyId,
      name: poi.poiName,
      cleanName,
      kind: "settlement",
      slotKind: "surface",
      state: "built",
      stationType: "Surface Settlement",
      primaryEconomy: null,
      source: "local_journal",
      updatedAt: poi.lastSeenAt,
      suggestedFacilityKey: inferFacilityKeyForObservedAsset(
        "Settlement",
        null,
        "surface",
        catalog
      ),
    });
  }

  // 4. Orbital installations / outposts discovered via FSSSignalDiscovered
  const ALLOWED_SIGNAL_TYPES = new Set([
    "outpost",
    "installation",
    "station",
    "megaship",
  ]);
  for (const sig of signals) {
    const stType = (sig.signalType ?? "").trim();
    if (!ALLOWED_SIGNAL_TYPES.has(stType.toLowerCase())) continue;
    const cleanName = stripConstructionPrefix(sig.signalName);
    if (seenNamesGlobal.has(cleanName.toLowerCase())) continue;
    markName(sig.bodyId ?? null, cleanName);

    pushAsset({
      key: `signal:${sig.signalKey}`,
      bodyId: sig.bodyId ?? null,
      name: sig.signalName,
      cleanName,
      kind: "installation",
      slotKind: "orbital",
      state: "built",
      stationType: stType || "Installation",
      primaryEconomy: null,
      source: "journal_fss",
      signalKey: sig.signalKey,
      updatedAt: sig.updatedAt,
      suggestedFacilityKey: inferFacilityKeyForObservedAsset(
        stType || "Installation",
        null,
        "orbital",
        catalog
      ),
    });
  }

  return { byBody, unlinked, humanSignalsByBody };
}
