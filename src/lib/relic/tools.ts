/**
 * Plan 25 — pure executor for Nadir's whitelisted reversible Relic tools.
 * Plan 28 — adds 5 read-only in-game tools: get_flight_status, query_depot_manifest,
 * match_hold_to_depots, lookup_body_or_station, and search_lore (the last one is
 * resolved from the local lore vault through the search_lore_vault Tauri command).
 *
 * Takes a read-only state snapshot and returns { ok, text } plus an optional UI
 * action descriptor (focus_body / set_map_epoch) that the chat page applies.
 * Honors the arguments Nadir emits (depotName, system, commodity, bodyName,
 * facilityType) instead of always returning system-wide summaries.
 * No IPC, no store access, no writes — unit-testable in isolation.
 */
import type {
  ActiveDepot,
  FleetCarrier,
  PilotKinematicAnchor,
  PilotState,
  StationInfo,
  SystemBody,
  TelemetryPrivacyMode,
} from "../types";
import {
  aggregateActiveDepots,
  evaluateConstructionPlan,
  type ConstructionPlanItem,
  type TrailblazersCatalog,
} from "../trailblazers/planner";
import { deriveFlightStatus, mergeHoldBySymbol } from "../telemetry/flightStatus";
import { matchDestinationDepot } from "../telemetry/liveFlightContext";

export const RELIC_TOOL_WHITELIST = [
  "focus_body",
  "set_map_epoch",
  "query_depot_bottleneck",
  "simulate_slot_plan",
  "query_carrier_staging",
  // Plan 28 — read-only in-game tools.
  "get_flight_status",
  "query_depot_manifest",
  "match_hold_to_depots",
  "lookup_body_or_station",
  "search_lore",
] as const;

export type RelicToolName = (typeof RELIC_TOOL_WHITELIST)[number];

export function isWhitelistedRelicTool(tool: string): tool is RelicToolName {
  return (RELIC_TOOL_WHITELIST as readonly string[]).includes(tool);
}

/** Simple UI actions whose confirmation text needs no second Nadir pass. */
export function isUiActionTool(tool: string): boolean {
  return tool === "focus_body" || tool === "set_map_epoch";
}

/** Data tools get exactly one tool-result feedback round-trip to Nadir. */
export function shouldRequestToolFeedback(tool: string): boolean {
  return isWhitelistedRelicTool(tool) && !isUiActionTool(tool);
}

export interface RelicToolSnapshot {
  systemName?: string | null;
  bodies?: readonly SystemBody[] | null;
  stations?: readonly StationInfo[] | null;
  depots?: readonly ActiveDepot[] | null;
  carriers?: readonly FleetCarrier[] | null;
  plans?: readonly ConstructionPlanItem[] | null;
  catalog?: TrailblazersCatalog | null;
  shipCargoCapacity?: number | null;
  shipCargoBySymbol?: ReadonlyMap<string, number> | null;
  /** Plan 28 — journal pilot state (location, dock, hold) for the flight read tools. */
  pilot?: PilotState | null;
  /** Plan 28 — live kinematic anchor (Plan 31 deriveFlightStatus input). */
  selfAnchor?: PilotKinematicAnchor | null;
  /** Plan 28 — liveTelemetry.privacyMode, honored by deriveFlightStatus. */
  privacyMode?: TelemetryPrivacyMode | string | null;
}

export type RelicToolAction =
  | { kind: "focus_body"; bodyId: number }
  | { kind: "epoch_now" }
  | { kind: "epoch_shift"; seconds: number };

export interface RelicToolOutcome {
  ok: boolean;
  text: string;
  action?: RelicToolAction;
}

const EMPTY_CARGO: ReadonlyMap<string, number> = new Map();

function argString(args: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const v = args[key];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return "";
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ");
}

function looseIncludes(haystack: string | null | undefined, needle: string): boolean {
  if (!haystack || !needle) return false;
  return norm(haystack).includes(norm(needle));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
}

function systemLabel(snapshot: RelicToolSnapshot): string {
  return snapshot.systemName?.trim() || "HIP 88323";
}

function bodyPrefixRe(systemName: string): RegExp {
  return new RegExp("^" + escapeRegExp(systemName) + "\\s*", "i");
}

function suggest(names: readonly string[], limit = 6): string {
  const unique = [...new Set(names.filter((n) => n && n.trim()))];
  if (unique.length === 0) return "";
  const shown = unique.slice(0, limit).join(", ");
  return unique.length > limit ? shown + ", …" : shown;
}

/** Returns a note when Nadir asked about a different system than the one loaded. */
function otherSystemNote(snapshot: RelicToolSnapshot, args: Record<string, unknown>): string | null {
  const requested = argString(args, "system", "systemName");
  if (!requested) return null;
  const active = systemLabel(snapshot);
  if (norm(requested) === norm(active)) return null;
  return 'Only the loaded system (' + active + ') is available to this tool; "' + requested + '" was not queried.';
}

function matchBody(
  bodies: readonly SystemBody[],
  systemName: string,
  query: string
): SystemBody | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const prefixRe = bodyPrefixRe(systemName);
  return (
    bodies.find((b) => b.name.toLowerCase() === q) ??
    bodies.find((b) => b.name.replace(prefixRe, "").toLowerCase() === q) ??
    bodies.find((b) => b.name.toLowerCase().includes(q))
  );
}

function progressPct(progress: number): number {
  return Math.round(progress <= 1 ? progress * 100 : progress);
}

function depotBottleneck(
  snapshot: RelicToolSnapshot,
  args: Record<string, unknown>
): RelicToolOutcome {
  const depots = snapshot.depots ?? [];
  const carriers = snapshot.carriers ?? [];
  const cargo = snapshot.shipCargoBySymbol ?? EMPTY_CARGO;
  const shipCap = snapshot.shipCargoCapacity ?? 720;
  const sys = systemLabel(snapshot);

  const mismatch = otherSystemNote(snapshot, args);
  if (mismatch) return { ok: false, text: mismatch };

  const depotName = argString(args, "depotName", "depot", "station", "stationName");
  if (depotName) {
    const active = depots.filter((d) => !d.complete && !d.failed);
    const matches = active.filter((d) => looseIncludes(d.stationName, depotName));
    if (matches.length === 0) {
      const known = depots.find((d) => looseIncludes(d.stationName, depotName));
      if (known) {
        return {
          ok: true,
          text: known.stationName + " is " + (known.failed ? "failed" : "complete") + "; it has no remaining construction requirements.",
        };
      }
      const names = suggest(active.map((d) => d.stationName));
      return {
        ok: false,
        text: 'No active ' + sys + ' construction depot matches "' + depotName + '".' + (names ? " Active depots: " + names + "." : " There are no active depots right now."),
      };
    }
    const bodyById = new Map((snapshot.bodies ?? []).map((b) => [b.bodyId, b.name]));
    const blocks = matches.map((d) => {
      const remaining = d.resources
        .map((r) => ({ ...r, left: Math.max(0, r.required - r.provided) }))
        .filter((r) => r.left > 0)
        .sort((a, b) => b.left - a.left);
      const where = d.bodyId != null ? bodyById.get(d.bodyId) : undefined;
      const head = d.stationName + (where ? " @ " + where : "") + " · " + progressPct(d.progress) + "% built";
      if (remaining.length === 0) {
        return head + "\nNo remaining commodities recorded.";
      }
      const total = remaining.reduce((s, r) => s + r.left, 0);
      const lines = remaining.map(
        (r, i) =>
          (i + 1) + ". " + r.name + ": " + r.left.toLocaleString() + " t remaining of " + r.required.toLocaleString() + " t (" + Math.ceil(r.left / shipCap) + " runs @ " + shipCap + "t)"
      );
      return head + " · " + total.toLocaleString() + " t remaining\n" + lines.join("\n");
    });
    return { ok: true, text: blocks.join("\n\n") };
  }

  const agg = aggregateActiveDepots(depots, carriers, cargo);
  if (agg.length === 0) {
    return { ok: true, text: "No active " + sys + " construction depots require materials right now." };
  }
  const totalNet = agg.reduce((s, r) => s + r.netDeficit, 0);
  const top5 = agg
    .slice(0, 5)
    .map(
      (r, i) =>
        (i + 1) + ". " + r.name + ": " + r.netDeficit.toLocaleString() + " t net (" + Math.ceil(r.netDeficit / shipCap) + " runs @ " + shipCap + "t)"
    )
    .join("\n");
  return {
    ok: true,
    text: "Active Depots: " + depots.filter((d) => !d.complete && !d.failed).length + " · Total Net Deficit: " + totalNet.toLocaleString() + " t\nTop Bottlenecks:\n" + top5,
  };
}

function carrierStaging(
  snapshot: RelicToolSnapshot,
  args: Record<string, unknown>
): RelicToolOutcome {
  const carriers = snapshot.carriers ?? [];
  const bodies = snapshot.bodies ?? [];
  const sys = systemLabel(snapshot);

  const mismatch = otherSystemNote(snapshot, args);
  if (mismatch) return { ok: false, text: mismatch };

  const activeSysUpper = sys.toUpperCase();
  const inSystem = carriers.filter((c) => c.currentSystem?.toUpperCase() === activeSysUpper);
  const bodyById = new Map(bodies.map((b) => [b.bodyId, b.name]));
  const parkedOf = (c: FleetCarrier) =>
    c.parkedBodyId != null
      ? (bodyById.get(c.parkedBodyId) ?? "Body #" + c.parkedBodyId)
      : "Unassigned orbit";

  const commodity = argString(args, "commodity", "commodityName");
  if (commodity) {
    if (inSystem.length === 0) {
      return {
        ok: true,
        text: "No Fleet Carriers currently recorded in " + sys + " (" + carriers.length + " tracked overall).",
      };
    }
    const hits: string[] = [];
    let totalQty = 0;
    for (const c of inSystem) {
      for (const item of c.cargo ?? []) {
        if (looseIncludes(item.name, commodity) || looseIncludes(item.symbol, commodity)) {
          totalQty += item.qty;
          hits.push(
            "• " + c.callsign + (c.name ? " (" + c.name + ")" : "") + " @ " + parkedOf(c) + " · " + item.name + ": " + item.qty.toLocaleString() + " t" + (item.forSale > 0 ? " (" + item.forSale.toLocaleString() + " for sale)" : "") + (item.buyOrder > 0 ? " · buy order " + item.buyOrder.toLocaleString() : "")
          );
        }
      }
    }
    if (hits.length === 0) {
      const known = suggest(
        inSystem.flatMap((c) => (c.cargo ?? []).map((i) => i.name)),
        8
      );
      return {
        ok: false,
        text: 'No staged ' + sys + ' carrier manifest lists "' + commodity + '".' + (known ? " Manifest commodities: " + known + "." : " No carrier manifests are recorded."),
      };
    }
    return {
      ok: true,
      text: commodity + " staged on " + sys + " carriers: " + totalQty.toLocaleString() + " t across " + hits.length + " manifest entr" + (hits.length === 1 ? "y" : "ies") + "\n" + hits.join("\n"),
    };
  }

  if (inSystem.length === 0) {
    return {
      ok: true,
      text: "No Fleet Carriers currently recorded in " + sys + " (" + carriers.length + " tracked overall).",
    };
  }
  const lines = inSystem.map((c) => {
    const cap =
      c.cargoUsed != null && c.totalCapacity != null
        ? c.cargoUsed.toLocaleString() + "/" + c.totalCapacity.toLocaleString() + " t"
        : "manifest pending";
    return "• " + c.callsign + (c.name ? " (" + c.name + ")" : "") + " @ " + parkedOf(c) + " · " + cap + (c.tritium != null ? " · Tritium " + c.tritium + "t" : "");
  });
  return { ok: true, text: "Staged " + sys + " Carriers (" + inSystem.length + "):\n" + lines.join("\n") };
}

function signed(n: number): string {
  return n >= 0 ? "+" + n : String(n);
}

function slotPlan(snapshot: RelicToolSnapshot, args: Record<string, unknown>): RelicToolOutcome {
  const catalog = snapshot.catalog;
  if (!catalog) return { ok: false, text: "Trailblazers facility catalog not loaded." };
  const plans = snapshot.plans ?? [];
  const bodies = snapshot.bodies ?? [];
  const sys = systemLabel(snapshot);

  const bodyName = argString(args, "bodyName", "body");
  const facilityType = argString(args, "facilityType", "facility", "facilityKey");

  let scoped: readonly ConstructionPlanItem[] = plans;
  const scopeLabels: string[] = [];

  if (bodyName) {
    const body = matchBody(bodies, sys, bodyName);
    if (!body) {
      const prefixRe = bodyPrefixRe(sys);
      const names = suggest(bodies.map((b) => b.name.replace(prefixRe, "")));
      return {
        ok: false,
        text: 'Could not match ' + sys + ' body "' + bodyName + '".' + (names ? " Bodies: " + names + "." : ""),
      };
    }
    scoped = scoped.filter((p) => p.bodyId === body.bodyId);
    scopeLabels.push(body.name);
  }

  const facByKey = new Map(catalog.facilities.map((f) => [f.key, f]));
  if (facilityType) {
    const wanted = norm(facilityType);
    const keyMatches = new Set(
      catalog.facilities
        .filter(
          (f) =>
            norm(f.key).includes(wanted) ||
            norm(f.name).includes(wanted) ||
            norm(f.category).includes(wanted) ||
            (f.buildType ? norm(f.buildType).includes(wanted) : false) ||
            (f.variants ?? []).some((v) => norm(v).includes(wanted))
        )
        .map((f) => f.key)
    );
    const filtered = scoped.filter(
      (p) => keyMatches.has(p.facilityKey) || norm(p.facilityKey).includes(wanted)
    );
    if (keyMatches.size === 0 && filtered.length === 0) {
      const names = suggest(catalog.facilities.map((f) => f.name), 8);
      return {
        ok: false,
        text: 'Unknown facility type "' + facilityType + '".' + (names ? " Known facilities: " + names + "." : ""),
      };
    }
    scoped = filtered;
    scopeLabels.push(facilityType);
  }

  const ledger = evaluateConstructionPlan(scoped, catalog, bodies);
  const warnText =
    ledger.warnings.length > 0
      ? "\nWarnings:\n" + ledger.warnings.map((w) => "• " + w).join("\n")
      : "\nAll Tier 2 / Tier 3 point balances and prerequisites are valid.";

  if (scopeLabels.length > 0) {
    const bodyById = new Map(bodies.map((b) => [b.bodyId, b.name]));
    const scope = scopeLabels.join(" · ");
    if (scoped.length === 0) {
      return {
        ok: true,
        text: "No planned or built slots match " + scope + "." + (ledger.warnings.length > 0 ? warnText : ""),
      };
    }
    const slotLines = scoped
      .slice(0, 12)
      .map((p) => {
        const fac = facByKey.get(p.facilityKey);
        const facName = fac?.name ?? p.facilityKey;
        const label = p.customName ? p.customName + " [" + facName + "]" : facName;
        return "• " + label + " · " + (bodyById.get(p.bodyId) ?? "Body #" + p.bodyId) + " · " + p.slotKind + " #" + p.slotIndex + " · " + p.status;
      })
      .join("\n");
    const more = scoped.length > 12 ? "\n…and " + (scoped.length - 12) + " more." : "";
    return {
      ok: true,
      text: "Scope: " + scope + " · Matching Slots: " + scoped.length + " · T2 Net: " + signed(ledger.t2Balance) + " · T3 Net: " + signed(ledger.t3Balance) + " · Est. Haul: ~" + ledger.totalEstimatedTons.toLocaleString() + " t\n" + slotLines + more + warnText,
    };
  }

  return {
    ok: true,
    text: "Planned/Built Slots: " + plans.length + " · T2 Net: " + signed(ledger.t2Balance) + " · T3 Net: " + signed(ledger.t3Balance) + "\nNext Major Port Cost: " + ledger.nextTier2PortCost + " T2 / " + ledger.nextTier3PortCost + " T3 · Est. Haul: ~" + ledger.totalEstimatedTons.toLocaleString() + " t" + warnText,
  };
}

function focusBody(snapshot: RelicToolSnapshot, args: Record<string, unknown>): RelicToolOutcome {
  const bodies = snapshot.bodies ?? [];
  const sys = systemLabel(snapshot);
  const query = argString(args, "bodyName", "body", "name").toLowerCase();
  const target = matchBody(bodies, sys, query);
  if (!target) {
    return { ok: false, text: 'Could not match ' + sys + ' body "' + (query || "?") + '".' };
  }
  return {
    ok: true,
    text: "Camera locked onto " + target.name + " (ID #" + target.bodyId + ", " + (target.subType ?? target.bodyType) + ").",
    action: { kind: "focus_body", bodyId: target.bodyId },
  };
}

function mapEpoch(args: Record<string, unknown>): RelicToolOutcome {
  if (typeof args.offsetHours === "number" && Number.isFinite(args.offsetHours)) {
    if (args.offsetHours === 0) {
      return {
        ok: true,
        text: "4D orbital epoch snapped back to live Galactic UTC.",
        action: { kind: "epoch_now" },
      };
    }
    return {
      ok: true,
      text: "Shifted 4D System Map epoch by " + (args.offsetHours > 0 ? "+" : "") + args.offsetHours + "H.",
      action: { kind: "epoch_shift", seconds: args.offsetHours * 3600 },
    };
  }
  const raw = String(args.offset ?? args.epoch ?? "now").trim().toLowerCase();
  if (raw === "now" || raw === "live") {
    return {
      ok: true,
      text: "4D orbital epoch snapped back to live Galactic UTC.",
      action: { kind: "epoch_now" },
    };
  }
  const mm = /^([+-]?\d+(?:\.\d+)?)\s*(h|hr|d|day|days|y|yr|year|years)$/.exec(raw);
  if (mm) {
    const val = Number(mm[1]);
    const unit = mm[2];
    const mult = unit.startsWith("h") ? 3600 : unit.startsWith("d") ? 86_400 : 365.25 * 86_400;
    return {
      ok: true,
      text: "Shifted 4D System Map epoch by " + raw.toUpperCase() + ".",
      action: { kind: "epoch_shift", seconds: val * mult },
    };
  }
  return {
    ok: false,
    text: 'Unrecognized epoch offset "' + raw + '". Try "+30d", "+1y", "-7d", or "now".',
  };
}


// ---------------------------------------------------------------------------
// Plan 28 — read-only in-game tools
// ---------------------------------------------------------------------------

function fmtTons(n: number): string {
  return Math.round(n).toLocaleString() + " t";
}

function shipCapOf(snapshot: RelicToolSnapshot): number {
  const cap = snapshot.shipCargoCapacity ?? null;
  return typeof cap === "number" && cap > 0 ? cap : 720;
}

/** Hold merged by symbol; falls back to the Plan 25 shipCargoBySymbol map. */
function holdOf(snapshot: RelicToolSnapshot): Map<string, number> {
  if (snapshot.pilot?.cargo && snapshot.pilot.cargo.length > 0) {
    return mergeHoldBySymbol(snapshot.pilot.cargo);
  }
  const m = new Map<string, number>();
  for (const [k, v] of snapshot.shipCargoBySymbol ?? EMPTY_CARGO) {
    m.set(k, (m.get(k) ?? 0) + v);
  }
  return m;
}

function holdNames(snapshot: RelicToolSnapshot): Map<string, string> {
  const names = new Map<string, string>();
  for (const item of snapshot.pilot?.cargo ?? []) {
    if (item.name && !names.has(item.symbol)) names.set(item.symbol, item.name);
  }
  return names;
}

function sameSymbol(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function destinationMatch(snapshot: RelicToolSnapshot, view: ReturnType<typeof deriveFlightStatus>) {
  const pilot = snapshot.pilot ?? null;
  const live = view.liveTelemetryUsed ? snapshot.selfAnchor ?? null : null;
  return matchDestinationDepot(
    {
      destination: view.destination,
      destBodyId: live && !view.docked ? live.destBodyId ?? null : null,
      docked: view.docked,
      dockedStation: view.dockedStation,
      dockedMarketId: pilot?.dockedMarketId ?? null,
      cargo: pilot?.cargo,
      systemName: snapshot.systemName ?? pilot?.currentSystem ?? null,
    },
    snapshot.depots,
    snapshot.stations
  );
}

function flightView(snapshot: RelicToolSnapshot) {
  return deriveFlightStatus(
    snapshot.pilot ?? null,
    snapshot.selfAnchor ?? null,
    { shipCargoCapacity: shipCapOf(snapshot) },
    snapshot.depots,
    {
      privacyMode: snapshot.privacyMode,
      systemName: snapshot.systemName ?? snapshot.pilot?.currentSystem ?? null,
    }
  );
}

/** Plan 28 — get_flight_status{}: ship, system, body, dock state, mode, destination, hold. */
function flightStatus(snapshot: RelicToolSnapshot): RelicToolOutcome {
  const pilot = snapshot.pilot ?? null;
  const view = flightView(snapshot);
  if (!pilot && !snapshot.selfAnchor) {
    return { ok: false, text: "No flight telemetry is available yet (no journal pilot state or live anchor)." };
  }
  const lines: string[] = [];
  const shipName = pilot?.shipName ? ' "' + pilot.shipName + '"' : "";
  const ident = pilot?.shipIdent ? " [" + pilot.shipIdent + "]" : "";
  lines.push("Ship: " + view.shipLabel + shipName + ident + (view.cmdrName ? " · CMDR " + view.cmdrName : ""));
  lines.push("System: " + (view.system ?? "unknown"));
  lines.push("Body: " + (view.body ?? "unknown"));
  lines.push("Mode: " + view.modeLabel + (view.estimated ? " (estimated)" : "") + (view.scoActive ? " · SCO active" : ""));
  lines.push("Docked: " + (view.docked ? "yes" + (view.dockedStation ? " at " + view.dockedStation : "") : "no"));
  lines.push("Destination: " + (view.destination ?? (view.docked ? "none (docked)" : "none locked")));
  if (!view.liveTelemetryUsed && view.stateKind !== "offline") {
    lines.push("Live telemetry: not in use (journal state only or hidden by telemetry privacy).");
  }
  lines.push(
    "Hold: " + fmtTons(view.cargoTons) + " / " + fmtTons(view.cargoCapacity) + " (" + view.fillPct + "% full)"
  );
  const names = holdNames(snapshot);
  const hold = [...holdOf(snapshot).entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (hold.length > 0) {
    const top = hold.slice(0, 8).map(([sym, n]) => (names.get(sym) ?? sym) + " " + fmtTons(n));
    const more = hold.length - top.length;
    lines.push("Hold contents: " + top.join(", ") + (more > 0 ? ", +" + more + " more" : ""));
  } else if (view.cargoTons === 0) {
    lines.push("Hold contents: empty");
  }
  lines.push("Hold tonnage active depots still need: " + fmtTons(view.depotMatchTons));

  const matchTarget = view.docked ? view.dockedStation : view.destination;
  if (matchTarget) {
    const match = destinationMatch(snapshot, view);
    const where = view.docked ? "Docked at" : "Destination";
    if (match?.depot) {
      if (match.needs.length === 0) {
        lines.push(where + " depot " + match.label + ": no remaining commodities");
      } else {
        const top = match.needs
          .slice(0, 5)
          .map((n) => n.name + " " + fmtTons(n.remaining) + " (hold " + fmtTons(n.inHold) + ")");
        const more = match.needs.length - top.length;
        lines.push(
          where + " depot " + match.label + " still needs: " + top.join(", ") +
            (more > 0 ? ", +" + more + " more" : "") +
            "; hold covers " + fmtTons(match.overlapTons) + " of this depot"
        );
      }
    } else if (match) {
      lines.push(where + " " + match.label + ": known station, no active construction depot");
    }
  }
  return { ok: true, text: lines.join("\n") };
}

/** Plan 28 — query_depot_manifest{depotName}: one depot's full remaining manifest with runs. */
function depotManifest(snapshot: RelicToolSnapshot, args: Record<string, unknown>): RelicToolOutcome {
  const mismatch = otherSystemNote(snapshot, args);
  if (mismatch) return { ok: false, text: mismatch };
  const depots = snapshot.depots ?? [];
  const sys = systemLabel(snapshot);
  const shipCap = shipCapOf(snapshot);
  const active = depots.filter((d) => !d.complete && !d.failed);

  let depotName = argString(args, "depotName", "depot", "station", "stationName", "name");
  let inferred = "";
  if (!depotName) {
    // No depot named: use the docked station or locked destination (Plan 26 matcher).
    const view = flightView(snapshot);
    const match = destinationMatch(snapshot, view);
    if (match?.depot) {
      depotName = match.depot.stationName;
      inferred = view.docked ? " (docked station)" : " (current destination)";
    } else {
      const names = suggest(active.map((d) => d.stationName));
      return {
        ok: false,
        text: "query_depot_manifest needs a depotName." + (names ? " Active " + sys + " depots: " + names + "." : " There are no active depots right now."),
      };
    }
  }

  const q = norm(depotName);
  const exact = active.filter((d) => norm(d.stationName) === q);
  const matches = exact.length > 0 ? exact : active.filter((d) => looseIncludes(d.stationName, depotName));
  if (matches.length === 0) {
    const known = depots.find((d) => looseIncludes(d.stationName, depotName));
    if (known) {
      return {
        ok: true,
        text: known.stationName + " is " + (known.failed ? "failed" : "complete") + "; it has no remaining construction requirements.",
      };
    }
    const station = (snapshot.stations ?? []).find((st) => looseIncludes(st.name, depotName));
    const names = suggest(active.map((d) => d.stationName));
    return {
      ok: false,
      text:
        (station
          ? station.name + " is a known " + sys + " station but has no active construction depot."
          : 'No active ' + sys + ' construction depot matches "' + depotName + '".') +
        (names ? " Active depots: " + names + "." : " There are no active depots right now."),
    };
  }

  const bodyById = new Map((snapshot.bodies ?? []).map((b) => [b.bodyId, b.name]));
  const hold = holdOf(snapshot);
  const blocks = matches.map((d) => {
    const remaining = d.resources
      .map((r) => ({ ...r, left: Math.max(0, r.required - r.provided) }))
      .filter((r) => r.left > 0)
      .sort((a, b) => b.left - a.left);
    const where = d.bodyId != null ? bodyById.get(d.bodyId) : undefined;
    const head =
      "Manifest: " + d.stationName + inferred + (where ? " @ " + where : "") + " · " + progressPct(d.progress) + "% built";
    if (remaining.length === 0) return head + "\nNo remaining commodities recorded.";
    const total = remaining.reduce((sum, r) => sum + r.left, 0);
    let covered = 0;
    const lines = remaining.map((r, i) => {
      let inHold = 0;
      for (const [sym, n] of hold) if (sameSymbol(sym, r.symbol)) inHold += n;
      covered += Math.min(inHold, r.left);
      return (
        i + 1 + ". " + r.name + ": " + r.left.toLocaleString() + " t remaining of " + r.required.toLocaleString() +
        " t (" + Math.ceil(r.left / shipCap) + " runs @ " + shipCap + "t)" +
        (inHold > 0 ? " · hold has " + inHold.toLocaleString() + " t" : "")
      );
    });
    return (
      head + " · " + total.toLocaleString() + " t remaining · " + Math.ceil(total / shipCap) + " runs @ " + shipCap + "t total\n" +
      lines.join("\n") +
      "\nCurrent hold covers " + covered.toLocaleString() + " t of this manifest."
    );
  });
  return { ok: true, text: blocks.join("\n\n") };
}

/** Plan 28 — match_hold_to_depots{}: for each hold commodity, which active depots still need it. */
function matchHoldToDepots(snapshot: RelicToolSnapshot, args: Record<string, unknown>): RelicToolOutcome {
  const mismatch = otherSystemNote(snapshot, args);
  if (mismatch) return { ok: false, text: mismatch };
  const sys = systemLabel(snapshot);
  const hold = [...holdOf(snapshot).entries()].filter(([, n]) => n > 0);
  if (hold.length === 0) {
    return { ok: true, text: "The cargo hold is empty; there is nothing to match against " + sys + " depots." };
  }
  const active = (snapshot.depots ?? []).filter((d) => !d.complete && !d.failed);
  const names = holdNames(snapshot);
  const lines: string[] = [];
  let deliverable = 0;
  let matchedTons = 0;
  for (const [sym, count] of hold.sort((a, b) => b[1] - a[1])) {
    const hits: { depot: string; left: number; name: string }[] = [];
    for (const d of active) {
      let left = 0;
      let name = "";
      for (const r of d.resources) {
        if (!sameSymbol(r.symbol, sym)) continue;
        left += Math.max(0, r.required - r.provided);
        if (!name) name = r.name;
      }
      if (left > 0) hits.push({ depot: d.stationName, left, name });
    }
    hits.sort((a, b) => b.left - a.left);
    const label = names.get(sym) ?? hits[0]?.name ?? sym;
    if (hits.length === 0) {
      lines.push("• " + label + " (" + fmtTons(count) + " in hold): no active " + sys + " depot still needs it.");
      continue;
    }
    deliverable += 1;
    const totalNeed = hits.reduce((sum, h) => sum + h.left, 0);
    matchedTons += Math.min(count, totalNeed);
    lines.push(
      "• " + label + " (" + fmtTons(count) + " in hold): " +
        hits.map((h) => h.depot + " needs " + fmtTons(h.left)).join("; ")
    );
  }
  const headline =
    "Hold vs active " + sys + " depots: " + deliverable + " of " + hold.length + " hold commodit" +
    (hold.length === 1 ? "y" : "ies") + " still needed · up to " + fmtTons(matchedTons) + " deliverable";
  return { ok: true, text: headline + "\n" + lines.join("\n") };
}

function fmtNum(n: number | null | undefined, digits = 0): string | null {
  if (n == null || !Number.isFinite(n)) return null;
  return n.toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** Plan 28 — lookup_body_or_station{name}: body/station facts from the active system snapshot. */
function lookupBodyOrStation(snapshot: RelicToolSnapshot, args: Record<string, unknown>): RelicToolOutcome {
  const mismatch = otherSystemNote(snapshot, args);
  if (mismatch) return { ok: false, text: mismatch };
  const sys = systemLabel(snapshot);
  const bodies = snapshot.bodies ?? [];
  const stations = snapshot.stations ?? [];
  const name = argString(args, "name", "bodyName", "stationName", "body", "station", "query");
  if (!name) {
    return { ok: false, text: "lookup_body_or_station needs a name (a body or station in " + sys + ")." };
  }
  const q = norm(name);
  const prefixRe = bodyPrefixRe(sys);
  const shortBody = (b: SystemBody) => b.name.replace(prefixRe, "");

  // Exact matches win (station first, then body); substring matches only when nothing is exact,
  // so short body names like "B" never lose to a station that merely contains the letter.
  const stationExact = stations.filter((st) => norm(st.name) === q);
  const bodyExact = bodies.find((b) => norm(b.name) === q || norm(shortBody(b)) === q);
  let stationsHit: StationInfo[] = stationExact;
  let body: SystemBody | undefined;
  if (stationExact.length === 0 && bodyExact) {
    body = bodyExact;
  } else if (stationExact.length === 0) {
    stationsHit = stations.filter((st) => norm(st.name).includes(q));
    if (stationsHit.length === 0) {
      body = bodies.find((b) => norm(b.name).includes(q) || norm(shortBody(b)).includes(q));
    }
  }

  const blocks: string[] = [];
  if (body) {
    const parts = ["Body: " + body.name + " · " + (body.subType ?? body.bodyType)];
    const dist = fmtNum(body.distanceToArrivalLs, 1);
    if (dist) parts.push(dist + " ls from arrival");
    parts.push(body.landable ? "landable" : "not landable");
    const g = fmtNum(body.gravityG, 2);
    if (g) parts.push(g + " g");
    if (body.atmosphereType) parts.push("atmosphere: " + body.atmosphereType);
    if (body.volcanismType) parts.push("volcanism: " + body.volcanismType);
    if (body.rings && body.rings.length > 0) parts.push(body.rings.length + " ring(s)");
    if (body.orbitalSlots != null || body.surfaceSlots != null) {
      parts.push("slots: " + (body.orbitalSlots ?? 0) + " orbital / " + (body.surfaceSlots ?? 0) + " surface");
    }
    blocks.push(parts.join(" · "));
    const here = stations.filter((st) => st.bodyId != null && st.bodyId === body.bodyId);
    if (here.length > 0) blocks.push("Stations at this body: " + suggest(here.map((st) => st.name), 8));
    const dep = (snapshot.depots ?? []).filter((d) => d.bodyId === body.bodyId && !d.complete && !d.failed);
    if (dep.length > 0) blocks.push("Active construction depots here: " + suggest(dep.map((d) => d.stationName), 8));
  }
  const bodyById = new Map(bodies.map((b) => [b.bodyId, b.name]));
  for (const st of stationsHit.slice(0, 4)) {
    const parts = ["Station: " + st.name + " · " + st.stationType];
    if (st.bodyId != null && bodyById.has(st.bodyId)) parts.push("at " + bodyById.get(st.bodyId));
    const dist = fmtNum(st.distanceToArrivalLs, 1);
    if (dist) parts.push(dist + " ls from arrival");
    if (st.landingPads) {
      parts.push("pads L/M/S: " + st.landingPads.large + "/" + st.landingPads.medium + "/" + st.landingPads.small);
    }
    if (st.primaryEconomy) parts.push("economy: " + st.primaryEconomy);
    if (st.controllingFaction) parts.push("controlled by " + st.controllingFaction);
    if (st.state) parts.push("state: " + st.state);
    if (st.services && st.services.length > 0) parts.push("services: " + st.services.slice(0, 10).join(", "));
    blocks.push(parts.join(" · "));
    const dep = (snapshot.depots ?? []).find((d) => d.marketId === st.marketId);
    if (dep) {
      blocks.push(
        "Construction depot: " + progressPct(dep.progress) + "% built" +
          (dep.complete ? " · complete" : dep.failed ? " · failed" : " · active")
      );
    }
  }
  if (blocks.length > 0) return { ok: true, text: blocks.join("\n") };

  const names = suggest([...stations.map((st) => st.name), ...bodies.map(shortBody)], 10);
  return {
    ok: false,
    text: 'No ' + sys + ' body or station matches "' + name + '".' + (names ? " Known: " + names + "." : ""),
  };
}

/** Plan 28 — extracts the lore query; the vault read itself happens via search_lore_vault. */
export function loreSearchQuery(args: Record<string, unknown> | null | undefined): string {
  const safe = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  return argString(safe, "query", "q", "topic", "text", "name");
}

/** Plan 28 — formats the lore vault block returned by the read-only search_lore_vault command. */
export function formatLoreSearchOutcome(
  query: string,
  block: string | null | undefined,
  error?: string | null
): RelicToolOutcome {
  const q = query.trim();
  if (!q) return { ok: false, text: "search_lore needs a query." };
  if (error) return { ok: false, text: "Lore search unavailable: " + error };
  const b = (block ?? "").trim();
  if (!b) return { ok: true, text: 'No lore vault records matched "' + q + '".' };
  return { ok: true, text: b };
}

/**
 * Executes strictly one of the whitelisted reversible Relic tools against a state snapshot.
 * Callers must still confirm the whitelist through execute_relic_tool_check for
 * model-proposed calls; this function independently refuses anything outside the whitelist.
 */
export function executeRelicTool(
  snapshot: RelicToolSnapshot,
  tool: string,
  args: Record<string, unknown> | null | undefined = {}
): RelicToolOutcome {
  const safeArgs: Record<string, unknown> =
    args && typeof args === "object" && !Array.isArray(args) ? args : {};
  switch (tool) {
    case "query_depot_bottleneck":
      return depotBottleneck(snapshot, safeArgs);
    case "query_carrier_staging":
      return carrierStaging(snapshot, safeArgs);
    case "simulate_slot_plan":
      return slotPlan(snapshot, safeArgs);
    case "focus_body":
      return focusBody(snapshot, safeArgs);
    case "set_map_epoch":
      return mapEpoch(safeArgs);
    case "get_flight_status":
      return flightStatus(snapshot);
    case "query_depot_manifest":
      return depotManifest(snapshot, safeArgs);
    case "match_hold_to_depots":
      return matchHoldToDepots(snapshot, safeArgs);
    case "lookup_body_or_station":
      return lookupBodyOrStation(snapshot, safeArgs);
    case "search_lore": {
      const q = loreSearchQuery(safeArgs);
      if (!q) return { ok: false, text: "search_lore needs a query." };
      return {
        ok: false,
        text: 'Lore lookup for "' + q + '" must be resolved through the local lore vault.',
      };
    }
    default:
      return { ok: false, text: 'Blocked unsupported tool "' + tool + '".' };
  }
}

/**
 * Plan 25 — composes the chat text shown when the feedback pass is skipped
 * (UI actions) or unavailable (feedback pass failed).
 */
export function composeToolFallbackReply(prose: string, toolText: string): string {
  const p = prose.trim();
  const t = toolText.trim();
  if (!p) return t;
  if (!t) return p;
  return p + "\n\n" + t;
}

/**
 * Plan 25 — picks the final grounded reply: Nadir's second-pass prose when present,
 * otherwise the cleaned first-pass prose plus the tool output.
 */
export function resolveGroundedReply(
  firstProse: string,
  toolText: string,
  groundedProse: string | null | undefined
): string {
  const g = (groundedProse ?? "").trim();
  if (g) return g;
  return composeToolFallbackReply(firstProse, toolText);
}
