import type {
  MinorFactionStatus,
  SystemBgsSnapshot,
} from "../types";
import type {
  ConstructionPlanItem,
  FacilityStats,
  TrailblazersCatalog,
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

export interface ColonyStatSplit {
  built: FacilityStats;
  plannedDelta: FacilityStats;
  projectedTotal: FacilityStats;
  builtCount: number;
  plannedCount: number;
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
  catalog: TrailblazersCatalog | null
): ColonyStatSplit {
  const built: FacilityStats = { ...ZERO_STATS };
  const plannedDelta: FacilityStats = { ...ZERO_STATS };
  let builtCount = 0;
  let plannedCount = 0;

  if (catalog) {
    const byKey = new Map(catalog.facilities.map((f) => [f.key, f]));
    for (const item of plans) {
      const fac = byKey.get(item.facilityKey);
      if (!fac) continue;
      if (item.status === "built") {
        addStats(built, fac.stats);
        builtCount++;
      } else {
        addStats(plannedDelta, fac.stats);
        plannedCount++;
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

  return { built, plannedDelta, projectedTotal, builtCount, plannedCount };
}
