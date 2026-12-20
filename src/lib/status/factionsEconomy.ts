import type {
  MinorFactionStatus,
  SystemBgsSnapshot,
} from "../types";
import {
  resolveFacility,
  stripConstructionPrefix,
  type ConstructionPlanItem,
  type FacilityStats,
  type ObservedAssetsIndex,
  type TrailblazersCatalog,
} from "../trailblazers/planner";

export interface PopulationInertiaBand {
  label: string;
  inertia: "none" | "volatile" | "moderate" | "high" | "extreme";
  summary: string;
}

export interface FactionAlert {
  severity: "info" | "warn" | "critical";
  code: string;
  message: string;
}

export interface AnalyzedFaction extends MinorFactionStatus {
  influencePct: number;
  deltaPct: number | null;
  tags: Array<{ label: string; tone: "blue" | "teal" | "amber" | "crimson" }>;
}

export interface FactionTrendSeries {
  factionName: string;
  isControlling: boolean;
  points: Array<{ dayKey: string; influencePct: number }>;
}

export interface SystemAssetLedgerEntry {
  key: string;
  name: string;
  bodyId: number | null;
  slotKind: "orbital" | "surface";
  state: "built" | "active" | "planned";
  origin: "plan" | "retroactive";
  facilityKey: string;
  facilityName: string;
  stats: FacilityStats;
}

export interface ColonyStatSplit {
  built: FacilityStats;
  plannedDelta: FacilityStats;
  projectedTotal: FacilityStats;
  builtCount: number;
  retroactiveBuiltCount: number;
  plannedCount: number;
  ledger: SystemAssetLedgerEntry[];
}

const ZERO_STATS: FacilityStats = {
  population: 0,
  security: 0,
  techLevel: 0,
  wealth: 0,
  standardOfLiving: 0,
  developmentLevel: 0,
};

export function classifyPopulationInertia(population: number): PopulationInertiaBand {
  if (population <= 0) {
    return {
      label: "Uninhabited",
      inertia: "none",
      summary: "No active BGS population bucket yet.",
    };
  }
  if (population < 100_000) {
    return {
      label: "Micro Colony (<100k)",
      inertia: "volatile",
      summary: "Very low BGS inertia: single trade runs or missions can swing Influence sharply.",
    };
  }
  if (population < 10_000_000) {
    return {
      label: "Growing Colony (100k-10M)",
      inertia: "moderate",
      summary: "Moderate BGS inertia: coordinated hauling and bounty drops move Influence steadily.",
    };
  }
  if (population < 1_000_000_000) {
    return {
      label: "Major Colony (10M-1B)",
      inertia: "high",
      summary: "High BGS inertia: resistant to stray traffic; sustained multi-bucket work shifts ticks.",
    };
  }
  return {
    label: "Metropolis (>1B)",
    inertia: "extreme",
    summary: "Extreme BGS inertia: requires heavy wing-scale operations across multiple activity buckets.",
  };
}

export function formatPopulation(pop: number): string {
  if (pop >= 1_000_000_000) return `${(pop / 1_000_000_000).toFixed(2)}B`;
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(2)}M`;
  if (pop >= 1_000) return `${(pop / 1_000).toFixed(1)}k`;
  return pop.toLocaleString();
}

const NEGATIVE_STATES = new Set([
  "lockdown",
  "civilunrest",
  "civil unrest",
  "bust",
  "famine",
  "outbreak",
  "infrastructurefailure",
  "infrastructure failure",
  "drought",
  "blight",
  "pirateattack",
  "pirate attack",
]);

const POSITIVE_STATES = new Set([
  "boom",
  "investment",
  "civilliberty",
  "civil liberty",
  "expansion",
  "publicholiday",
  "public holiday",
]);

export interface BgsStateInfo {
  key: string;
  label: string;
  category: "Economy" | "Security" | "Conflict" | "Expansion" | "Hazard";
  tone: "blue" | "teal" | "amber" | "crimson";
  effect: string;
  action: string;
}

export const BGS_STATE_CATALOG: readonly BgsStateInfo[] = [
  {
    key: "boom",
    label: "Boom",
    category: "Economy",
    tone: "teal",
    effect: "Doubles trade supply/demand & raises trade profit; unlocks high-paying trade missions.",
    action: "Ideal window for hauling profit and pushing toward Investment.",
  },
  {
    key: "investment",
    label: "Investment",
    category: "Economy",
    tone: "teal",
    effect: "Peak economic prosperity; extends Expansion range when triggered.",
    action: "Maintain positive trade and mission flow to hold top market output.",
  },
  {
    key: "civilliberty",
    label: "Civil Liberty",
    category: "Security",
    tone: "teal",
    effect: "Peak system security; boosts bounty payouts and trade stability.",
    action: "Sustain with occasional bounty redemptions at controlling ports.",
  },
  {
    key: "publicholiday",
    label: "Public Holiday",
    category: "Economy",
    tone: "teal",
    effect: "Boosts passenger/commodity prices and doubles influence from positive trade.",
    action: "Capitalize on bonus market demand and happy-population boosts.",
  },
  {
    key: "expansion",
    label: "Expansion",
    category: "Expansion",
    tone: "blue",
    effect: "Faction seeks to expand into a nearby system within 20 LY (or 30 LY in Investment).",
    action: "Triggered above 75% INF; manage INF carefully if you want to stay focused in HIP 88323.",
  },
  {
    key: "war",
    label: "War",
    category: "Conflict",
    tone: "amber",
    effect: "Best-of-7-day combat conflict over stations/assets; non-combat INF actions freeze.",
    action: "Win Space & Ground Conflict Zones, hand in combat bonds, and log CZ victories daily.",
  },
  {
    key: "civilwar",
    label: "Civil War",
    category: "Conflict",
    tone: "amber",
    effect: "Intra-system best-of-7-day combat conflict between two native/present factions.",
    action: "Coordinate CZ victories (Low/Med/High/Ground) and combat bond turn-ins each tick.",
  },
  {
    key: "election",
    label: "Election",
    category: "Conflict",
    tone: "amber",
    effect: "Non-combat best-of-7-day political contest over assets; combat bonds do not count.",
    action: "Run INF+++++ non-combat courier, trade, and exploration missions for the target side.",
  },
  {
    key: "retreat",
    label: "Retreat",
    category: "Hazard",
    tone: "crimson",
    effect: "Triggered below 2.5% INF; faction exits the system if still below 2.5% after 5 days.",
    action: "Push faction back above 2.5% INF via missions/trade if you want them to remain.",
  },
  {
    key: "lockdown",
    label: "Lockdown",
    category: "Hazard",
    tone: "crimson",
    effect: "Closes markets, missions, and most station services at controlled ports.",
    action: "Redeem bounty vouchers at affected ports to clear Lockdown rapidly.",
  },
  {
    key: "civilunrest",
    label: "Civil Unrest",
    category: "Hazard",
    tone: "crimson",
    effect: "Degrades security, raises pirate interdictions, and precedes Lockdown.",
    action: "Turn in bounties and avoid criminal activity at controlling ports.",
  },
  {
    key: "bust",
    label: "Bust",
    category: "Hazard",
    tone: "crimson",
    effect: "Depresses commodity supply and mission payouts across controlled markets.",
    action: "Deliver profitable trade and supply missions to restore neutral/Boom economy.",
  },
  {
    key: "famine",
    label: "Famine",
    category: "Hazard",
    tone: "crimson",
    effect: "Severe food shortage; suppresses economy and spawns Distribution Centres.",
    action: "Sell Foods at controlled markets and run food-sourcing missions.",
  },
  {
    key: "outbreak",
    label: "Outbreak",
    category: "Hazard",
    tone: "crimson",
    effect: "Medical crisis depressing trade and security; raises medicine demand.",
    action: "Deliver Basic/Performance Medicines and run medical supply missions.",
  },
  {
    key: "infrastructurefailure",
    label: "Infrastructure Failure",
    category: "Hazard",
    tone: "crimson",
    effect: "Slashes market production and mission availability at controlled stations.",
    action: "Deliver Machinery, Food, and Industrial Materials to recover faster.",
  },
  {
    key: "pirateattack",
    label: "Pirate Attack",
    category: "Hazard",
    tone: "crimson",
    effect: "High-value pirate activity; lowers security while boosting bounty payouts.",
    action: "Farm bounties at RES/Nav Beacons and turn them in at YTEC ports.",
  },
  {
    key: "drought",
    label: "Drought",
    category: "Hazard",
    tone: "crimson",
    effect: "Agricultural output drops sharply; high Water demand.",
    action: "Deliver Water to affected stations to speed recovery.",
  },
  {
    key: "blight",
    label: "Blight",
    category: "Hazard",
    tone: "crimson",
    effect: "Crop failure depressing agricultural exports.",
    action: "Deliver Agronomic Treatment and Foods to affected ports.",
  },
];

const BGS_STATE_MAP = new Map<string, BgsStateInfo>(
  BGS_STATE_CATALOG.map((s) => [s.key, s])
);

export function describeBgsState(stateName: string): BgsStateInfo | null {
  const norm = stateName.trim().toLowerCase().replace(/[\s_-]+/g, "");
  return BGS_STATE_MAP.get(norm) ?? null;
}

export function summarizeSystemBgsStates(
  bgs: SystemBgsSnapshot | null | undefined
): {
  controllingState: string;
  controllingTone: "blue" | "teal" | "amber" | "crimson";
  activeStates: string[];
  pendingStates: string[];
  activeConflictCount: number;
} {
  if (!bgs) {
    return {
      controllingState: "None",
      controllingTone: "blue",
      activeStates: [],
      pendingStates: [],
      activeConflictCount: 0,
    };
  }
  const ctrl =
    bgs.factions.find((f) => f.isControlling) ??
    bgs.factions.find(
      (f) =>
        bgs.controllingFaction &&
        f.name.toLowerCase() === bgs.controllingFaction.toLowerCase()
    ) ??
    bgs.factions[0];

  const activeSet = new Set<string>();
  const pendingSet = new Set<string>();
  for (const f of bgs.factions) {
    if (f.factionState && f.factionState.toLowerCase() !== "none") {
      activeSet.add(f.factionState);
    }
    for (const s of f.activeStates ?? []) {
      if (s && s.toLowerCase() !== "none") activeSet.add(s);
    }
    for (const p of f.pendingStates ?? []) {
      if (p.state && p.state.toLowerCase() !== "none") pendingSet.add(p.state);
    }
  }

  const controllingState = ctrl?.factionState || "None";
  return {
    controllingState,
    controllingTone: classifyBgsStateTone(controllingState),
    activeStates: [...activeSet],
    pendingStates: [...pendingSet],
    activeConflictCount: (bgs.conflicts ?? []).length,
  };
}

export function classifyBgsStateTone(
  stateName: string
): "blue" | "teal" | "amber" | "crimson" {
  const norm = stateName.trim().toLowerCase();
  if (norm === "war" || norm === "civilwar" || norm === "civil war" || norm === "election") {
    return "amber";
  }
  if (NEGATIVE_STATES.has(norm) || norm === "retreat") {
    return "crimson";
  }
  if (norm === "expansion") {
    return "blue";
  }
  if (POSITIVE_STATES.has(norm)) {
    return "teal";
  }
  return "blue";
}

export function analyzeFactions(
  latest: SystemBgsSnapshot | null | undefined,
  history: SystemBgsSnapshot[]
): { factions: AnalyzedFaction[]; alerts: FactionAlert[] } {
  if (!latest) {
    return { factions: [], alerts: [] };
  }

  const prev =
    history.length >= 2 ? history[history.length - 2] : null;
  const prevByName = new Map<string, number>();
  if (prev) {
    for (const f of prev.factions) {
      prevByName.set(f.name.toLowerCase(), f.influence);
    }
  }

  const sorted = [...latest.factions].sort((a, b) => b.influence - a.influence);
  const alerts: FactionAlert[] = [];

  for (const conflict of latest.conflicts ?? []) {
    alerts.push({
      severity: "critical",
      code: conflict.warType.toUpperCase(),
      message: `${conflict.faction1.name} (${conflict.faction1.wonDays}) vs ${conflict.faction2.name} (${conflict.faction2.wonDays}) [${conflict.status || "active"}]`,
    });
  }

  const analyzed: AnalyzedFaction[] = sorted.map((f) => {
    const influencePct = Number((f.influence * 100).toFixed(1));
    const prevInf = prevByName.get(f.name.toLowerCase());
    const deltaPct =
      prevInf !== undefined
        ? Number(((f.influence - prevInf) * 100).toFixed(1))
        : null;

    const tags: AnalyzedFaction["tags"] = [];
    if (f.isControlling) {
      tags.push({ label: "Controlling", tone: "blue" });
    }
    if (f.squadronFaction) {
      tags.push({ label: "Squadron", tone: "teal" });
    }

    const allStates = [
      ...f.activeStates,
      ...f.pendingStates.map((p) => p.state),
    ];
    if (
      f.influence >= 0.75 ||
      allStates.some((s) => s.toLowerCase() === "expansion")
    ) {
      if (f.influence >= 0.75) {
        alerts.push({
          severity: "info",
          code: "EXPANSION",
          message: `${f.name} is at ${influencePct.toFixed(1)}% (above 75% Expansion trigger).`,
        });
      }
    }
    if (f.influence > 0 && f.influence <= 0.025) {
      tags.push({ label: "Retreat Watch", tone: "crimson" });
      alerts.push({
        severity: "warn",
        code: "RETREAT",
        message: `${f.name} dropped to ${influencePct.toFixed(1)}% (below 2.5% Retreat threshold).`,
      });
    }

    for (const st of allStates) {
      if (NEGATIVE_STATES.has(st.trim().toLowerCase())) {
        alerts.push({
          severity: "warn",
          code: st.toUpperCase(),
          message: `${f.name} has ${st} active/pending — impacts local markets and security.`,
        });
      }
    }

    return {
      ...f,
      influencePct,
      deltaPct,
      tags,
    };
  });

  // Check pairwise conflict proximity (< 4.5% gap) when not already in active conflict
  const conflictNames = new Set(
    (latest.conflicts ?? []).flatMap((c) => [
      c.faction1.name.toLowerCase(),
      c.faction2.name.toLowerCase(),
    ])
  );
  for (let i = 0; i < analyzed.length - 1; i++) {
    const a = analyzed[i];
    const b = analyzed[i + 1];
    const gap = Math.abs(a.influencePct - b.influencePct);
    if (
      gap <= 4.5 &&
      !conflictNames.has(a.name.toLowerCase()) &&
      !conflictNames.has(b.name.toLowerCase())
    ) {
      alerts.push({
        severity: "warn",
        code: "CONFLICT WATCH",
        message: `${a.name} (${a.influencePct}%) and ${b.name} (${b.influencePct}%) are within ${gap.toFixed(1)}% — crossing triggers War or Election.`,
      });
    }
  }

  return { factions: analyzed, alerts };
}

export function buildInfluenceSeries(
  history: SystemBgsSnapshot[]
): FactionTrendSeries[] {
  if (history.length === 0) return [];
  const latest = history[history.length - 1];
  const orderedNames = [...latest.factions]
    .sort((a, b) => b.influence - a.influence)
    .slice(0, 6)
    .map((f) => ({ name: f.name, isControlling: f.isControlling }));

  return orderedNames.map(({ name, isControlling }) => {
    const lower = name.toLowerCase();
    const points = history.map((snap) => {
      const match = snap.factions.find((f) => f.name.toLowerCase() === lower);
      return {
        dayKey: snap.dayKey,
        influencePct: match ? Number((match.influence * 100).toFixed(1)) : 0,
      };
    });
    return { factionName: name, isControlling, points };
  });
}

function addStats(target: FacilityStats, delta: FacilityStats): void {
  target.population += delta.population;
  target.security += delta.security;
  target.techLevel += delta.techLevel;
  target.wealth += delta.wealth;
  target.standardOfLiving += delta.standardOfLiving;
  target.developmentLevel += delta.developmentLevel;
}

export function computeBuiltVsPlannedStats(
  plans: ConstructionPlanItem[],
  catalog: TrailblazersCatalog | null,
  observed?: ObservedAssetsIndex | null,
  retroactiveFacilityOverrides?: ReadonlyMap<string, string> | null
): ColonyStatSplit {
  const built: FacilityStats = { ...ZERO_STATS };
  const plannedDelta: FacilityStats = { ...ZERO_STATS };
  let builtCount = 0;
  let retroactiveBuiltCount = 0;
  let plannedCount = 0;
  const ledger: SystemAssetLedgerEntry[] = [];

  if (catalog) {
    const byKey = new Map(catalog.facilities.map((f) => [f.key, f]));
    const seenNorm = new Set<string>();

    for (const item of plans) {
      const fac = resolveFacility(byKey, item.facilityKey);
      if (!fac) continue;
      if (item.customName) {
        const norm = `${item.bodyId}:${stripConstructionPrefix(item.customName).toLowerCase()}`;
        seenNorm.add(norm);
      }
      if (item.status === "built") {
        addStats(built, fac.stats);
        builtCount++;
      } else {
        addStats(plannedDelta, fac.stats);
        plannedCount++;
      }
      ledger.push({
        key: `plan:${item.id}`,
        name: item.customName || fac.name,
        bodyId: item.bodyId,
        slotKind: item.slotKind,
        state: item.status,
        origin: "plan",
        facilityKey: fac.key,
        facilityName: fac.name,
        stats: fac.stats,
      });
    }

    // Retroactively include observed built/active stations, settlements, installations & depots
    // that were built without a plan or prior to AI-Relic's existence (deduplicated against plans).
    if (observed) {
      const allObserved = [
        ...Array.from(observed.byBody.values()).flat(),
        ...observed.unlinked,
      ];
      for (const asset of allObserved) {
        const clean = stripConstructionPrefix(asset.cleanName).toLowerCase();
        const norm = `${asset.bodyId ?? "u"}:${clean}`;
        if (clean && seenNorm.has(norm)) continue;
        if (clean) seenNorm.add(norm);

        const overrideKey = retroactiveFacilityOverrides?.get(asset.key);
        const fac = resolveFacility(
          byKey,
          overrideKey ?? asset.suggestedFacilityKey
        );
        if (!fac) continue;

        if (asset.state === "built") {
          addStats(built, fac.stats);
          builtCount++;
          retroactiveBuiltCount++;
        } else {
          addStats(plannedDelta, fac.stats);
          plannedCount++;
        }
        ledger.push({
          key: asset.key,
          name: asset.cleanName,
          bodyId: asset.bodyId,
          slotKind: asset.slotKind,
          state: asset.state,
          origin: "retroactive",
          facilityKey: fac.key,
          facilityName: fac.name,
          stats: fac.stats,
        });
      }
    }
  }

  const projectedTotal: FacilityStats = {
    population: built.population + plannedDelta.population,
    security: built.security + plannedDelta.security,
    techLevel: built.techLevel + plannedDelta.techLevel,
    wealth: built.wealth + plannedDelta.wealth,
    standardOfLiving: built.standardOfLiving + plannedDelta.standardOfLiving,
    developmentLevel: built.developmentLevel + plannedDelta.developmentLevel,
  };

  return {
    built,
    plannedDelta,
    projectedTotal,
    builtCount,
    retroactiveBuiltCount,
    plannedCount,
    ledger,
  };
}
