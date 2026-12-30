import type { NavRouteSnapshot } from "../types";
import { distanceLy3d } from "./model";
import type { GalaxyCarrierJumpArc, LiveShipGalaxyPos } from "./types";

export type StarFuelClass =
  | "scoopable"
  | "neutron"
  | "white_dwarf"
  | "non_scoopable"
  | "unknown";

export type RouteHopStatus = "completed" | "current" | "next" | "remaining";

export interface FormalRouteHop {
  index: number;
  starSystem: string;
  systemAddress: number;
  posLy: [number, number, number];
  starClass: string;
  fuelClass: StarFuelClass;
  colorHex: string;
  legDistanceLy: number;
  cumulativeLy: number;
  status: RouteHopStatus;
}

export interface FormalRouteLeg {
  index: number;
  fromPosLy: [number, number, number];
  toPosLy: [number, number, number];
  fromSystem: string;
  toSystem: string;
  distanceLy: number;
  state: "completed" | "active" | "remaining";
}

export interface FormalCarrierJumpArc extends GalaxyCarrierJumpArc {
  distanceLy: number;
}

export interface FormalRouteModel {
  active: boolean;
  hops: FormalRouteHop[];
  completedLegs: FormalRouteLeg[];
  activeLeg: FormalRouteLeg | null;
  remainingLegs: FormalRouteLeg[];
  currentHopIndex: number;
  totalJumps: number;
  jumpsCompleted: number;
  jumpsRemaining: number;
  totalDistanceLy: number;
  remainingDistanceLy: number;
  nextHop: FormalRouteHop | null;
  destination: FormalRouteHop | null;
  unscoopableStreakAhead: number;
  fuelWarning: boolean;
  estimatedFuelTons: number | null;
  lastJumpDist: number | null;
  lastFuelUsed: number | null;
  pendingJumpName: string | null;
  carrierJumpArcs: FormalCarrierJumpArc[];
}

export const ROUTE_COLOR_COMPLETED = "#56647E";
export const ROUTE_COLOR_ACTIVE = "#6CC6FF";
export const ROUTE_COLOR_REMAINING = "#F0B44D";
export const ROUTE_COLOR_CARRIER = "#C084FC";

export const STAR_FUEL_COLORS: Record<StarFuelClass, string> = {
  scoopable: "#4FB39A",
  neutron: "#38BDF8",
  white_dwarf: "#A78BFA",
  non_scoopable: "#F04E5E",
  unknown: "#94A3B8",
};

const SCOOPABLE_CLASSES = new Set(["O", "B", "A", "F", "G", "K", "M"]);

/**
 * Classifies an Elite Dangerous journal `StarClass` into fuel-scoopable (KGBFOAM),
 * neutron boost (`N`), white dwarf (`D*`), or non-scoopable (`L`, `T`, `Y`, `TTS`, etc.).
 */
export function classifyStarFuelClass(starClass: string | null | undefined): StarFuelClass {
  const raw = (starClass ?? "").trim().toUpperCase();
  if (!raw) return "unknown";
  if (SCOOPABLE_CLASSES.has(raw)) return "scoopable";
  if (raw === "N") return "neutron";
  if (raw === "D" || (raw.startsWith("D") && raw.length <= 4)) return "white_dwarf";
  return "non_scoopable";
}

export function starFuelBadgeLabel(fuelClass: StarFuelClass): string {
  switch (fuelClass) {
    case "scoopable":
      return "Scoopable";
    case "neutron":
      return "Neutron Boost";
    case "white_dwarf":
      return "White Dwarf";
    case "non_scoopable":
      return "Unscoopable";
    default:
      return "Unknown";
  }
}

/**
 * Builds the formalized Galactic Map route model from live `NavRoute.json` state,
 * current ship location, and any active scheduled Fleet Carrier jumps.
 * All distances are computed in exact IEEE-754 `f64` light-years.
 */
export function buildFormalRouteModel(
  navRoute: NavRouteSnapshot | null | undefined,
  liveShip: LiveShipGalaxyPos | null | undefined,
  carrierJumpArcs: readonly GalaxyCarrierJumpArc[] = []
): FormalRouteModel {
  const formalCarrierArcs: FormalCarrierJumpArc[] = carrierJumpArcs.map((arc) => ({
    ...arc,
    distanceLy: distanceLy3d(arc.fromPosLy, arc.toPosLy),
  }));

  if (!navRoute || !navRoute.active || !navRoute.hops || navRoute.hops.length === 0) {
    return {
      active: false,
      hops: [],
      completedLegs: [],
      activeLeg: null,
      remainingLegs: [],
      currentHopIndex: 0,
      totalJumps: 0,
      jumpsCompleted: 0,
      jumpsRemaining: navRoute?.remainingJumps ?? 0,
      totalDistanceLy: 0,
      remainingDistanceLy: 0,
      nextHop: null,
      destination: null,
      unscoopableStreakAhead: 0,
      fuelWarning: false,
      estimatedFuelTons: null,
      lastJumpDist: navRoute?.lastJumpDist ?? null,
      lastFuelUsed: navRoute?.lastFuelUsed ?? null,
      pendingJumpName: navRoute?.pendingJump?.name ?? null,
      carrierJumpArcs: formalCarrierArcs,
    };
  }

  const rawHops = navRoute.hops.filter(
    (h) => Array.isArray(h.starPos) && h.starPos.length >= 3
  );
  const totalJumps = Math.max(0, rawHops.length - 1);

  // Determine current hop index: match live ship first, then remainingJumps fallback
  let currentHopIndex = 0;
  if (liveShip) {
    const byAddr = rawHops.findIndex(
      (h) => liveShip.systemAddress > 0 && h.systemAddress === liveShip.systemAddress
    );
    if (byAddr >= 0) {
      currentHopIndex = byAddr;
    } else {
      const byName = rawHops.findIndex(
        (h) =>
          h.starSystem.trim().toLowerCase() ===
          liveShip.systemName.trim().toLowerCase()
      );
      if (byName >= 0) currentHopIndex = byName;
    }
  }
  if (
    currentHopIndex === 0 &&
    navRoute.remainingJumps != null &&
    totalJumps > 0
  ) {
    const derived = totalJumps - navRoute.remainingJumps;
    if (derived >= 0 && derived <= totalJumps) {
      currentHopIndex = derived;
    }
  }

  let cumulativeLy = 0;
  const hops: FormalRouteHop[] = rawHops.map((h, idx) => {
    const pos: [number, number, number] = [h.starPos[0], h.starPos[1], h.starPos[2]];
    const legDistanceLy =
      idx === 0
        ? 0
        : distanceLy3d(
            [rawHops[idx - 1].starPos[0], rawHops[idx - 1].starPos[1], rawHops[idx - 1].starPos[2]],
            pos
          );
    cumulativeLy += legDistanceLy;
    const fuelClass = classifyStarFuelClass(h.starClass);
    let status: RouteHopStatus = "remaining";
    if (idx < currentHopIndex) status = "completed";
    else if (idx === currentHopIndex) status = "current";
    else if (idx === currentHopIndex + 1) status = "next";

    return {
      index: idx,
      starSystem: h.starSystem,
      systemAddress: h.systemAddress,
      posLy: pos,
      starClass: h.starClass || "?",
      fuelClass,
      colorHex: STAR_FUEL_COLORS[fuelClass],
      legDistanceLy,
      cumulativeLy,
      status,
    };
  });

  const completedLegs: FormalRouteLeg[] = [];
  let activeLeg: FormalRouteLeg | null = null;
  const remainingLegs: FormalRouteLeg[] = [];

  for (let i = 0; i + 1 < hops.length; i++) {
    const a = hops[i];
    const b = hops[i + 1];
    const leg: FormalRouteLeg = {
      index: i,
      fromPosLy: a.posLy,
      toPosLy: b.posLy,
      fromSystem: a.starSystem,
      toSystem: b.starSystem,
      distanceLy: b.legDistanceLy,
      state:
        i < currentHopIndex
          ? "completed"
          : i === currentHopIndex
            ? "active"
            : "remaining",
    };
    if (leg.state === "completed") completedLegs.push(leg);
    else if (leg.state === "active") activeLeg = leg;
    else remainingLegs.push(leg);
  }

  const remainingHops = hops.slice(currentHopIndex + 1);
  const remainingDistanceLy = remainingHops.reduce(
    (sum, h) => sum + h.legDistanceLy,
    0
  );

  // Detect longest consecutive non-scoopable streak ahead
  let unscoopableStreakAhead = 0;
  let curStreak = 0;
  for (const h of remainingHops) {
    if (h.fuelClass === "scoopable") {
      curStreak = 0;
    } else {
      curStreak += 1;
      if (curStreak > unscoopableStreakAhead) {
        unscoopableStreakAhead = curStreak;
      }
    }
  }

  const jumpsRemaining = Math.max(0, hops.length - 1 - currentHopIndex);
  const lastFuelUsed = navRoute.lastFuelUsed ?? null;
  const estimatedFuelTons =
    lastFuelUsed != null && lastFuelUsed > 0 && jumpsRemaining > 0
      ? Number((lastFuelUsed * jumpsRemaining).toFixed(1))
      : null;

  return {
    active: true,
    hops,
    completedLegs,
    activeLeg,
    remainingLegs,
    currentHopIndex,
    totalJumps,
    jumpsCompleted: currentHopIndex,
    jumpsRemaining,
    totalDistanceLy: cumulativeLy,
    remainingDistanceLy,
    nextHop: hops[currentHopIndex + 1] ?? null,
    destination: hops[hops.length - 1] ?? null,
    unscoopableStreakAhead,
    fuelWarning: unscoopableStreakAhead >= 2,
    estimatedFuelTons,
    lastJumpDist: navRoute.lastJumpDist ?? null,
    lastFuelUsed,
    pendingJumpName: navRoute.pendingJump?.name ?? null,
    carrierJumpArcs: formalCarrierArcs,
  };
}
