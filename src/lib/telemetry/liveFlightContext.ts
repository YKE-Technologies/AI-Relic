import { stripSystemPrefix } from "../orbital/orreryLayout";
import type {
  ActiveDepot,
  CargoItem,
  PilotKinematicAnchor,
  PilotState,
  StationInfo,
  TelemetryPrivacyMode,
  UserProfile,
} from "../types";
import {
  canUseLiveAnchor,
  deriveFlightStatus,
  mergeHoldBySymbol,
} from "./flightStatus";

/**
 * Plan 26 — compact [FLIGHT] block for Nadir's local context packet.
 *
 * Derives location / dock state / mode / destination / hold from Plan 31's
 * deriveFlightStatus (single source of truth) and adds the hold-versus-
 * destination-depot overlap. Pure functions only: no store, no network,
 * no cloud presence payloads.
 */

/** Whole [FLIGHT] addition stays under this many characters (~250 tokens). */
export const FLIGHT_CONTEXT_CHAR_BUDGET = 900;
/** Anchor older than this is reported as "last known", not live. */
export const FLIGHT_STALE_AFTER_MS = 120_000;
export const FLIGHT_TOP_HOLD_ITEMS = 6;
export const FLIGHT_TOP_DEPOT_NEEDS = 5;
/** Marker line the Rust sidecar reads to label the state block by active system. */
export const ACTIVE_SYSTEM_MARKER = "[ACTIVE_SYSTEM]";

export interface FlightContextInput {
  pilot: PilotState | null | undefined;
  selfAnchor: PilotKinematicAnchor | null | undefined;
  profile: Pick<UserProfile, "shipCargoCapacity"> | null | undefined;
  depots: readonly ActiveDepot[] | null | undefined;
  stations?: readonly StationInfo[] | null | undefined;
  privacyMode?: TelemetryPrivacyMode | string | null;
  /** Active (viewed) system name, used for prefix trimming and the state label. */
  systemName?: string | null;
  nowMs?: number;
}

export interface DestinationDepotNeed {
  symbol: string;
  name: string;
  remaining: number;
  inHold: number;
}

export interface DestinationDepotMatch {
  /** Resolved depot / station label. */
  label: string;
  marketId: number | null;
  /** Null when the destination resolved to a known station with no active depot. */
  depot: ActiveDepot | null;
  needs: DestinationDepotNeed[];
  /** Tons in the hold that this depot still needs. */
  overlapTons: number;
  /** Other active depots sharing the destination body (body-ID fallback). */
  otherSitesOnBody: number;
}

function norm(name: string | null | undefined, systemName?: string | null): string {
  if (!name) return "";
  const stripped = systemName ? stripSystemPrefix(name, systemName) : name;
  return stripped.replace(/\s+/g, " ").trim().toLowerCase();
}

function namesMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  // Tolerate "Shore Refinery" vs "Shore Refinery Construction Site" style suffixes.
  return a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a));
}

function depotNeeds(
  depot: ActiveDepot,
  hold: Map<string, number>
): { needs: DestinationDepotNeed[]; overlapTons: number } {
  const bySymbol = new Map<string, DestinationDepotNeed>();
  for (const r of depot.resources) {
    const remaining = Math.max(0, r.required - r.provided);
    if (remaining <= 0) continue;
    const prev = bySymbol.get(r.symbol);
    if (prev) prev.remaining += remaining;
    else
      bySymbol.set(r.symbol, {
        symbol: r.symbol,
        name: r.name || r.symbol,
        remaining,
        inHold: hold.get(r.symbol) ?? 0,
      });
  }
  let overlapTons = 0;
  for (const n of bySymbol.values()) overlapTons += Math.min(n.inHold, n.remaining);
  const needs = [...bySymbol.values()].sort(
    (a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name)
  );
  return { needs, overlapTons };
}

/**
 * Resolves the locked destination (or docked station) to a known depot/station.
 * Order: docked market ID → name match on depots → name match on stations →
 * destination body ID. Station destinations (e.g. "SHORE REFINERY") often have
 * no body ID, hence the name fallbacks.
 */
export function matchDestinationDepot(
  input: {
    destination: string | null;
    destBodyId: number | null;
    docked: boolean;
    dockedStation: string | null;
    dockedMarketId: number | null;
    cargo: readonly CargoItem[] | null | undefined;
    systemName?: string | null;
  },
  depots: readonly ActiveDepot[] | null | undefined,
  stations: readonly StationInfo[] | null | undefined
): DestinationDepotMatch | null {
  const active = (depots ?? []).filter((d) => !d.complete && !d.failed);
  const hold = mergeHoldBySymbol(input.cargo);
  const sys = input.systemName;

  const fromDepot = (depot: ActiveDepot, others = 0): DestinationDepotMatch => {
    const { needs, overlapTons } = depotNeeds(depot, hold);
    return {
      label: depot.stationName,
      marketId: depot.marketId,
      depot,
      needs,
      overlapTons,
      otherSitesOnBody: others,
    };
  };
  const fromStation = (s: StationInfo): DestinationDepotMatch => ({
    label: s.name,
    marketId: s.marketId,
    depot: null,
    needs: [],
    overlapTons: 0,
    otherSitesOnBody: 0,
  });

  if (input.docked) {
    if (input.dockedMarketId != null) {
      const d = active.find((x) => x.marketId === input.dockedMarketId);
      if (d) return fromDepot(d);
    }
    const dn = norm(input.dockedStation, sys);
    if (!dn) return null;
    const d = active.find((x) => namesMatch(norm(x.stationName, sys), dn));
    if (d) return fromDepot(d);
    const s = (stations ?? []).find((x) => namesMatch(norm(x.name, sys), dn));
    return s ? fromStation(s) : null;
  }

  const dest = norm(input.destination, sys);
  if (dest) {
    const d = active.find((x) => namesMatch(norm(x.stationName, sys), dest));
    if (d) return fromDepot(d);
    const s = (stations ?? []).find((x) => namesMatch(norm(x.name, sys), dest));
    if (s) {
      const byMarket = active.find((x) => x.marketId === s.marketId);
      if (byMarket) return fromDepot(byMarket);
      return fromStation(s);
    }
  }

  if (input.destBodyId != null) {
    const onBody = active.filter((x) => x.bodyId != null && x.bodyId === input.destBodyId);
    if (onBody.length > 0) {
      const ranked = [...onBody].sort(
        (a, b) => depotNeeds(b, hold).needs.reduce((t, n) => t + n.remaining, 0) -
          depotNeeds(a, hold).needs.reduce((t, n) => t + n.remaining, 0)
      );
      return fromDepot(ranked[0], onBody.length - 1);
    }
  }
  return null;
}

function formatAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 120) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 120) return `${m}m`;
  return `${Math.round(m / 60)}h`;
}

function clip(text: string, budget: number): string {
  if (text.length <= budget) return text;
  if (budget <= 1) return text.slice(0, Math.max(0, budget));
  return text.slice(0, budget - 1).trimEnd() + "…";
}

/** Builds the compact multi-line [FLIGHT] block (never longer than the budget). */
export function formatFlightContextForNadir(
  input: FlightContextInput,
  budget: number = FLIGHT_CONTEXT_CHAR_BUDGET
): string {
  const pilot = input.pilot ?? null;
  const systemName = input.systemName ?? pilot?.currentSystem ?? null;
  const view = deriveFlightStatus(pilot, input.selfAnchor, input.profile, input.depots, {
    privacyMode: input.privacyMode,
    systemName,
  });
  const live = canUseLiveAnchor(input.selfAnchor, pilot, input.privacyMode)
    ? input.selfAnchor
    : null;

  const hasJournal =
    Boolean(pilot) &&
    Boolean(pilot?.currentSystem || pilot?.currentBodyName || pilot?.shipType || pilot?.shipName);
  if (!hasJournal && !live) {
    return clip("[FLIGHT] Telemetry=unavailable (no live ship state)", budget);
  }

  const now = input.nowMs ?? Date.now();
  let staleAge: string | null = null;
  if (live && live.updatedAt) {
    const t = Date.parse(live.updatedAt);
    if (Number.isFinite(t) && now - t > FLIGHT_STALE_AFTER_MS) staleAge = formatAge(now - t);
  }

  const shipName = pilot?.shipName?.trim() || null;
  const shipType = pilot?.shipType ?? live?.shipType ?? null;
  const ship = shipName
    ? shipType && shipType !== shipName
      ? `${shipName} (${shipType})`
      : shipName
    : shipType ?? "unknown";

  let mode = view.modeLabel;
  if (staleAge) mode = `last known ${mode} (${staleAge} old)`;
  if (view.estimated && !view.docked) mode += " (estimated)";
  if (view.scoActive) mode += " (SCO)";

  const parts = [
    `Ship=${ship}`,
    `System=${view.system ?? "unknown"}`,
    `Body=${view.body ?? "unknown"}`,
    `Docked=${view.docked ? view.dockedStation ?? "yes" : "no"}`,
    `Mode=${mode}`,
    `Destination=${view.destination ?? (view.docked ? "none (docked)" : "none")}`,
    `Hold=${view.cargoTons}/${view.cargoCapacity} t`,
  ];
  if (live && live.fuelBurnRateTps > 0 && !view.docked) {
    parts.push(`FuelBurn=${live.fuelBurnRateTps.toFixed(3)} t/s`);
  }
  const lines = [`[FLIGHT] ${parts.join(" | ")}`];

  const hold = [...mergeHoldBySymbol(pilot?.cargo).entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (hold.length > 0) {
    const names = new Map<string, string>();
    for (const c of pilot?.cargo ?? []) if (!names.has(c.symbol)) names.set(c.symbol, c.name || c.symbol);
    const top = hold
      .slice(0, FLIGHT_TOP_HOLD_ITEMS)
      .map(([sym, n]) => `${names.get(sym) ?? sym} ${n} t`);
    const more = hold.length - top.length;
    lines.push(`Hold contents: ${top.join(", ")}${more > 0 ? `, +${more} more` : ""}`);
  } else if (view.cargoTons === 0) {
    lines.push("Hold contents: empty");
  }

  const matchTarget = view.docked ? view.dockedStation : view.destination;
  if (matchTarget || (!view.docked && live?.destBodyId != null)) {
    const match = matchDestinationDepot(
      {
        destination: view.destination,
        destBodyId: live && !view.docked ? live.destBodyId : null,
        docked: view.docked,
        dockedStation: view.dockedStation,
        dockedMarketId: pilot?.dockedMarketId ?? null,
        cargo: pilot?.cargo,
        systemName,
      },
      input.depots,
      input.stations
    );
    const where = view.docked ? "Docked at" : "Destination";
    if (match?.depot) {
      const extra =
        match.otherSitesOnBody > 0 ? ` (+${match.otherSitesOnBody} other site(s) on body)` : "";
      if (match.needs.length === 0) {
        lines.push(`${where} depot ${match.label}${extra}: no remaining commodities`);
      } else {
        const top = match.needs
          .slice(0, FLIGHT_TOP_DEPOT_NEEDS)
          .map((n) => `${n.name} ${n.remaining} t (hold ${n.inHold})`);
        const more = match.needs.length - top.length;
        lines.push(
          `${where} depot ${match.label}${extra} still needs: ${top.join(", ")}${
            more > 0 ? `, +${more} more` : ""
          }; hold covers ${match.overlapTons} t of this depot`
        );
      }
    } else if (match) {
      lines.push(`${where} ${match.label}: known station, no active construction depot`);
    }
  }

  return clip(lines.join("\n"), Math.max(0, budget));
}

/** Prefixes the context with the active-system marker consumed by the Rust sidecar. */
export function withActiveSystemMarker(
  systemName: string | null | undefined,
  context: string
): string {
  const name = (systemName ?? "").replace(/[\r\n]+/g, " ").trim() || "HIP 88323";
  return `${ACTIVE_SYSTEM_MARKER} ${name}\n${context}`;
}
