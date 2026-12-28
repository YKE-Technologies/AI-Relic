import { stripSystemPrefix } from "../orbital/orreryLayout";
import type {
  ActiveDepot,
  CargoItem,
  PilotKinematicAnchor,
  PilotState,
  TelemetryPrivacyMode,
  UserProfile,
} from "../types";

/**
 * Plan 31 — canonical flight & hauling status derivation.
 *
 * Single source of truth for the shell status strip and, later, Plan 26's
 * [FLIGHT] prompt block, Plan 28's get_flight_status / match_hold_to_depots,
 * and Plan 35's ShellContext / brief pills. Pure functions only: no store,
 * no timers, no network, no AI Core imports.
 */

export type FlightStateKind =
  | "docked"
  | "supercruise"
  | "glide"
  | "orbital"
  | "normal_space"
  | "offline";

export interface FlightStatusView {
  cmdrName: string | null;
  shipLabel: string;
  system: string | null;
  body: string | null;
  docked: boolean;
  dockedStation: string | null;
  /** Coarse state used for chip coloring. */
  stateKind: FlightStateKind;
  /** Pill-compatible text, e.g. "DOCKED · Station", "SC → Dest", "GLIDE · Body". */
  modeLabel: string;
  destination: string | null;
  confidence: string | null;
  /** True when live telemetry confidence is "estimated" or "sector_only". */
  estimated: boolean;
  scoActive: boolean;
  /** True when the live kinematic anchor was used (vs. journal-only fallback). */
  liveTelemetryUsed: boolean;
  cargoTons: number;
  cargoCapacity: number;
  fillPct: number;
  depotMatchTons: number;
}

export interface DeriveFlightStatusOptions {
  /** Snapshot-level telemetry privacy (liveTelemetry.privacyMode). */
  privacyMode?: TelemetryPrivacyMode | string | null;
  /** System name used to trim "<System> " prefixes from body/destination names. */
  systemName?: string | null;
}

/** Same default the Active Ship Cargo bar uses when no profile capacity is set. */
export const DEFAULT_SHIP_CARGO_CAPACITY = 720;

function normSymbol(symbol: string): string {
  return symbol;
}

/**
 * Remaining tonnage per commodity across active (non-complete, non-failed) depots.
 * Mirrors ActiveShipCargoBar's depotNeedBySymbol.
 */
export function activeDepotNeedBySymbol(
  depots: readonly ActiveDepot[] | null | undefined
): Map<string, number> {
  const need = new Map<string, number>();
  for (const d of depots ?? []) {
    if (d.complete || d.failed) continue;
    for (const r of d.resources) {
      const rem = Math.max(0, r.required - r.provided);
      if (rem > 0) {
        const key = normSymbol(r.symbol);
        need.set(key, (need.get(key) ?? 0) + rem);
      }
    }
  }
  return need;
}

/** Hold contents merged by commodity symbol (duplicate stacks combined). */
export function mergeHoldBySymbol(
  cargo: readonly CargoItem[] | null | undefined
): Map<string, number> {
  const hold = new Map<string, number>();
  for (const item of cargo ?? []) {
    const key = normSymbol(item.symbol);
    hold.set(key, (hold.get(key) ?? 0) + item.count);
  }
  return hold;
}

/**
 * Hold tonnage that active construction depots still need:
 * sum(min(holdCount, depotRemaining)) over active depots.
 * Equals ActiveShipCargoBar's summary.matchesDepot for the same inputs.
 */
export function computeDepotMatchTons(
  cargo: readonly CargoItem[] | null | undefined,
  depots: readonly ActiveDepot[] | null | undefined
): number {
  const need = activeDepotNeedBySymbol(depots);
  let total = 0;
  for (const [symbol, count] of mergeHoldBySymbol(cargo)) {
    if (count <= 0) continue;
    total += Math.min(count, need.get(symbol) ?? 0);
  }
  return total;
}

/**
 * Whether the live kinematic anchor may be shown, honoring telemetry privacy:
 * - "off": never (journal pilot fields only)
 * - "docked_only": only while docked
 * - otherwise: whenever a non-offline anchor exists
 */
export function canUseLiveAnchor(
  anchor: PilotKinematicAnchor | null | undefined,
  pilot: PilotState | null | undefined,
  privacyMode?: TelemetryPrivacyMode | string | null
): anchor is PilotKinematicAnchor {
  if (!anchor) return false;
  if (anchor.mode === "offline") return false;
  const privacy = privacyMode ?? anchor.privacyMode;
  if (privacy === "off") return false;
  if (privacy === "docked_only") {
    return Boolean(pilot?.docked) || anchor.mode === "docked";
  }
  return true;
}

function clean(name: string | null | undefined, systemName: string | null | undefined): string | null {
  if (!name) return null;
  return systemName ? stripSystemPrefix(name, systemName) : name;
}

/**
 * Mode/destination text matching the 3D Map "Live Commander Flight Telemetry Pill":
 * "SC → dest", "GLIDE · body" / "ORBITAL · body", "DOCKED · station", or MODE.
 */
export function formatAnchorModeLabel(
  anchor: PilotKinematicAnchor,
  systemName?: string | null
): string {
  if (anchor.mode === "supercruise_transit" && anchor.destName) {
    return `SC → ${clean(anchor.destName, systemName)}`;
  }
  if (anchor.latLonAlt) {
    const prefix = anchor.mode === "glide" ? "GLIDE" : "ORBITAL";
    const body = clean(anchor.latLonAlt.bodyName, systemName);
    return body ? `${prefix} · ${body}` : prefix;
  }
  if (anchor.mode === "docked") {
    return `DOCKED · ${anchor.originStationName ?? "Station"}`;
  }
  if (anchor.mode === "normal_space") return "NORMAL SPACE";
  if (anchor.mode === "deep_space_sc") {
    return anchor.destName ? `SC → ${clean(anchor.destName, systemName)}` : "SUPERCRUISE";
  }
  if (anchor.mode === "supercruise_transit") return "SUPERCRUISE";
  if (anchor.mode === "glide") return "GLIDE";
  if (anchor.mode === "surface_or_orbital") return "ORBITAL";
  return String(anchor.mode).toUpperCase().replace(/_/g, " ");
}

function kindForAnchor(anchor: PilotKinematicAnchor): FlightStateKind {
  switch (anchor.mode) {
    case "docked":
      return "docked";
    case "supercruise_transit":
    case "deep_space_sc":
      return "supercruise";
    case "glide":
      return "glide";
    case "surface_or_orbital":
      return anchor.latLonAlt ? "orbital" : "normal_space";
    case "normal_space":
      return "normal_space";
    default:
      return anchor.latLonAlt ? "orbital" : "normal_space";
  }
}

export function deriveFlightStatus(
  pilot: PilotState | null | undefined,
  selfAnchor: PilotKinematicAnchor | null | undefined,
  profile: Pick<UserProfile, "shipCargoCapacity"> | null | undefined,
  depots: readonly ActiveDepot[] | null | undefined,
  options: DeriveFlightStatusOptions = {}
): FlightStatusView {
  const systemName = options.systemName ?? pilot?.currentSystem ?? null;
  const live = canUseLiveAnchor(selfAnchor, pilot, options.privacyMode)
    ? selfAnchor
    : null;

  const docked = Boolean(pilot?.docked) || live?.mode === "docked";
  const dockedStation = docked
    ? pilot?.dockedStation ?? live?.originStationName ?? null
    : null;

  let stateKind: FlightStateKind;
  let modeLabel: string;
  if (docked) {
    stateKind = "docked";
    modeLabel = `DOCKED · ${dockedStation ?? "Station"}`;
  } else if (live) {
    stateKind = kindForAnchor(live);
    modeLabel = formatAnchorModeLabel(live, systemName);
  } else if (pilot && (pilot.currentSystem || pilot.currentBodyName || pilot.shipType)) {
    // Journal-only fallback: we know where the pilot is, not the flight phase.
    stateKind = "normal_space";
    modeLabel = pilot.currentBodyName
      ? `IN SYSTEM · ${clean(pilot.currentBodyName, systemName)}`
      : "IN SYSTEM";
  } else {
    stateKind = "offline";
    modeLabel = "OFFLINE";
  }

  const destination =
    live && !docked && live.destName ? clean(live.destName, systemName) : null;

  const cargoTons = Math.max(0, pilot?.cargoCount ?? 0);
  const cargoCapacity = Math.max(
    1,
    profile?.shipCargoCapacity ?? DEFAULT_SHIP_CARGO_CAPACITY
  );
  const fillPct = Math.min(100, Math.round((cargoTons / cargoCapacity) * 100));

  const confidence = live ? String(live.confidence) : null;

  return {
    cmdrName: pilot?.cmdrName ?? null,
    shipLabel: pilot?.shipType ?? live?.shipType ?? "SHIP",
    system: pilot?.currentSystem ?? null,
    body: clean(pilot?.currentBodyName ?? live?.latLonAlt?.bodyName ?? null, systemName),
    docked,
    dockedStation,
    stateKind,
    modeLabel,
    destination,
    confidence,
    estimated: confidence === "estimated" || confidence === "sector_only",
    scoActive: Boolean(live?.scoActive) && !docked,
    liveTelemetryUsed: Boolean(live),
    cargoTons,
    cargoCapacity,
    fillPct,
    depotMatchTons: computeDepotMatchTons(pilot?.cargo, depots),
  };
}

export const STATUS_STRIP_STORAGE_KEY = "relic.ui.statusStrip";

export function loadStatusStripCollapsed(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(STATUS_STRIP_STORAGE_KEY) === "collapsed"
    );
  } catch {
    return false;
  }
}

export function saveStatusStripCollapsed(collapsed: boolean): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      STATUS_STRIP_STORAGE_KEY,
      collapsed ? "collapsed" : "expanded"
    );
  } catch {
    // Storage unavailable: collapse simply won't persist.
  }
}
