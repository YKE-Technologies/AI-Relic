import type {
  EventDomainId,
  EventDomainModule,
  EventRoleSlot,
  SquadronEventFull,
} from "../ipc/events";

export interface EventPresetTemplate {
  key: string;
  label: string;
  eventKind: string;
  division: string;
  defaultTitle: string;
  defaultBrief: string;
  modules: EventDomainModule[];
  roleSlots: EventRoleSlot[];
}

export const SQUADRON_EVENT_PRESETS: readonly EventPresetTemplate[] = [
  {
    key: "hauling_convoy",
    label: "Hauling Convoy",
    eventKind: "hauling_convoy",
    division: "trailblazers",
    defaultTitle: "HIP 88323 Trailblazers Steel Push",
    defaultBrief: "Coordinated bulk hauling wing into active orbital/surface construction depots.",
    modules: [
      { moduleId: "hauling", label: "Depot Tonnage Delivered", goalAmount: 10000, unit: "t", targetSystem: "HIP 88323" },
    ],
    roleSlots: [
      { slotId: "hauler", label: "Heavy Haulers", targetCount: 4 },
      { slotId: "carrier", label: "Carrier Support", targetCount: 1 },
    ],
  },
  {
    key: "mining_wing",
    label: "Mining Wing",
    eventKind: "mining_wing",
    division: "mining",
    defaultTitle: "Ring Extraction Wing",
    defaultBrief: "Synchronized metallic ring laser/core extraction matched to active colony shortages.",
    modules: [
      { moduleId: "mining", label: "Refined Ore Yield", goalAmount: 1500, unit: "t" },
    ],
    roleSlots: [
      { slotId: "prospector", label: "Prospectors & Miners", targetCount: 4 },
      { slotId: "escort", label: "Wing Escort", targetCount: 1 },
    ],
  },
  {
    key: "engineering_drive",
    label: "Engineering Drive",
    eventKind: "engineering_drive",
    division: "engineering",
    defaultTitle: "Squadron Engineering & Synthesis Sprint",
    defaultBrief: "Coordinated engineer upgrades, experimental rolls, and material gathering.",
    modules: [
      { moduleId: "engineering", label: "Engineer Crafts", goalAmount: 25, unit: "rolls" },
    ],
    roleSlots: [
      { slotId: "engineer", label: "Participating Pilots", targetCount: 4 },
    ],
  },
  {
    key: "trade_convoy",
    label: "Trade Loop",
    eventKind: "trade_convoy",
    division: "commerce",
    defaultTitle: "YTEC Regional Arbitrage Convoy",
    defaultBrief: "Wing-shared commodity trade loop feeding squadron treasury and carrier buy orders.",
    modules: [
      { moduleId: "trade", label: "Realized Trade Credits", goalAmount: 250000000, unit: "Cr" },
    ],
    roleSlots: [
      { slotId: "trader", label: "Freighters", targetCount: 4 },
    ],
  },
  {
    key: "expedition",
    label: "Waypoint Expedition",
    eventKind: "expedition",
    division: "astrometry",
    defaultTitle: "Astrometric Survey Expedition",
    defaultBrief: "Multi-waypoint deep-space survey with automatic FSDJump arrival check-ins.",
    modules: [
      { moduleId: "expedition", label: "Waypoints Reached", goalAmount: 4, unit: "waypoints" },
    ],
    roleSlots: [
      { slotId: "scout", label: "Survey Scouts", targetCount: 4 },
      { slotId: "carrier", label: "Fleet Carrier Base", targetCount: 1 },
    ],
  },
  {
    key: "bgs_push",
    label: "BGS Push",
    eventKind: "bgs_push",
    division: "jurisdiction",
    defaultTitle: "YKE Technologies Influence Operation",
    defaultBrief: "Targeted mission completions and influence stabilization across overseen systems.",
    modules: [
      { moduleId: "bgs_missions", label: "Contracts Completed", goalAmount: 40, unit: "contracts", targetFaction: "YKE Technologies" },
    ],
    roleSlots: [
      { slotId: "operative", label: "BGS Operatives", targetCount: 4 },
    ],
  },
  {
    key: "corporate_assembly",
    label: "Corporate Assembly",
    eventKind: "corporate_assembly",
    division: "directorate",
    defaultTitle: "YTEC Directorate Assembly & F10 Photo Op",
    defaultBrief: "In-character squadron briefing, colony roadmap review, and fleet portrait capture.",
    modules: [
      { moduleId: "roleplay", label: "F10 Captures Logged", goalAmount: 5, unit: "captures" },
    ],
    roleSlots: [
      { slotId: "attendee", label: "Commanders", targetCount: 8 },
    ],
  },
];

/**
 * Returns events that are currently `live` or starting within `imminentWindowMinutes` (default 60 min)
 * and include the requested domain module.
 */
export function findMatchingActiveEvents(
  events: readonly SquadronEventFull[],
  domain: EventDomainId,
  nowMs = Date.now(),
  imminentWindowMinutes = 60
): SquadronEventFull[] {
  const windowMs = imminentWindowMinutes * 60 * 1000;
  return events.filter((ev) => {
    if (ev.status === "completed" || ev.status === "cancelled" || ev.status === "draft") {
      return false;
    }
    const hasDomain = ev.modules.some((m) => m.moduleId === domain);
    if (!hasDomain) return false;
    if (ev.status === "live") return true;
    const startMs = Date.parse(ev.startsAt);
    if (!Number.isFinite(startMs)) return false;
    return startMs - nowMs <= windowMs && startMs - nowMs >= -4 * 3600 * 1000;
  });
}

/**
 * Computes per-role-slot fill counts from event signups (`going` only).
 */
export function computeRoleSlotFill(
  event: SquadronEventFull
): Array<{ slotId: string; label: string; filled: number; target: number }> {
  const going = event.signups.filter((s) => s.rsvpStatus === "going");
  return event.roleSlots.map((slot) => ({
    slotId: slot.slotId,
    label: slot.label,
    filled: going.filter((s) => s.roleSlot === slot.slotId).length,
    target: Math.max(1, slot.targetCount),
  }));
}

/**
 * Extracts ordered Galactic Map `expedition-track` segments for waypoints that carry 3D coordinates.
 */
export function extractExpeditionTrackPoints(
  event: SquadronEventFull
): Array<{ seq: number; label: string; systemName: string; x: number; y: number; z: number; checkins: number }> {
  return [...event.waypoints]
    .sort((a, b) => a.seq - b.seq)
    .filter(
      (wp) =>
        typeof wp.x === "number" &&
        typeof wp.y === "number" &&
        typeof wp.z === "number" &&
        Number.isFinite(wp.x) &&
        Number.isFinite(wp.y) &&
        Number.isFinite(wp.z)
    )
    .map((wp) => ({
      seq: wp.seq,
      label: wp.label,
      systemName: wp.systemName,
      x: wp.x as number,
      y: wp.y as number,
      z: wp.z as number,
      checkins: event.checkins.filter((c) => c.waypointSeq === wp.seq).length,
    }));
}
