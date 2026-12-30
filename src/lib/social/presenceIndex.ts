/**
 * Plan 80 (M80.2): Pure Squadron Presence & Identity Index.
 *
 * Cross-references approved YTEC roster profiles (`snapshot.roster`), live
 * multi-system pilot anchors (`liveTelemetry.remoteAnchors` + `selfAnchor`),
 * `managedSystems`, and local in-game wing members (`liveTelemetry.activeWing`)
 * so every workspace (Galactic Map, Hauling, Carriers, Factions, TitleBar,
 * FlightStatusStrip) shares one consistent view of who is online and where.
 */

import type {
  ActiveWingState,
  ManagedSystem,
  PilotKinematicAnchor,
  UserProfile,
} from "../types";

export const PRESENCE_FRESHNESS_MS = 5 * 60 * 1000;

export interface SquadronPilotPresence {
  userId: string;
  cmdrName: string;
  handle: string | null;
  role: string;
  squadronTitle: string | null;
  timezone: string | null;
  homeCarrierMarketId: number | null;
  profile: UserProfile | null;
  anchor: PilotKinematicAnchor | null;
  online: boolean;
  isSelf: boolean;
  isInWing: boolean;
  systemAddress: number | null;
  systemName: string | null;
  shipType: string | null;
  mode: string;
  modeLabel: string;
  locationDetail: string | null;
  localClockLabel: string | null;
  updatedAt: string | null;
}

export interface WingMemberResolution {
  cmdrName: string;
  matched: SquadronPilotPresence | null;
}

export interface SquadronPresenceIndex {
  allPilots: SquadronPilotPresence[];
  onlinePilots: SquadronPilotPresence[];
  byUserId: Map<string, SquadronPilotPresence>;
  byCmdrKey: Map<string, SquadronPilotPresence>;
  bySystemAddress: Map<number, SquadronPilotPresence[]>;
  wingMembers: WingMemberResolution[];
  pendingWingInvites: string[];
  inWing: boolean;
  resolvePilot: (ref: {
    userId?: string | null;
    cmdrName?: string | null;
  }) => SquadronPilotPresence | null;
  pilotsInSystem: (systemAddress: number | null | undefined) => SquadronPilotPresence[];
}

export function normalizeCmdrKey(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .trim()
    .replace(/^cmdr\s+/i, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function formatPresenceModeLabel(mode: string | null | undefined): string {
  switch (mode) {
    case "docked":
      return "Docked";
    case "surface_or_orbital":
      return "Orbital / Surface";
    case "glide":
      return "Planetary Glide";
    case "supercruise_transit":
      return "Supercruise";
    case "deep_space_sc":
      return "Deep Space SC";
    case "normal_space":
      return "Normal Space";
    case "offline":
    case "":
    case null:
    case undefined:
      return "Offline";
    default:
      return mode.replace(/_/g, " ");
  }
}

export function formatMemberLocalClock(
  timezone: string | null | undefined,
  now: Date = new Date()
): string | null {
  const tz = timezone?.trim();
  if (!tz) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz,
    }).format(now);
  } catch {
    return null;
  }
}

function isAnchorFresh(
  anchor: PilotKinematicAnchor | null | undefined,
  nowMs: number
): boolean {
  if (!anchor) return false;
  if (anchor.mode === "offline") return false;
  if (!anchor.updatedAt) return true;
  const parsed = Date.parse(anchor.updatedAt);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed <= PRESENCE_FRESHNESS_MS;
}

function deriveLocationDetail(anchor: PilotKinematicAnchor | null): string | null {
  if (!anchor) return null;
  if (anchor.mode === "docked" && anchor.originStationName) {
    return `Docked at ${anchor.originStationName}`;
  }
  if (anchor.destName && anchor.mode === "supercruise_transit") {
    return `SC -> ${anchor.destName}`;
  }
  if (anchor.latLonAlt?.bodyName) {
    return `Near ${anchor.latLonAlt.bodyName}`;
  }
  if (anchor.originStationName) {
    return anchor.originStationName;
  }
  return null;
}

export function buildSquadronPresenceIndex(input: {
  roster?: readonly UserProfile[] | null;
  remoteAnchors?: readonly PilotKinematicAnchor[] | null;
  selfAnchor?: PilotKinematicAnchor | null;
  activeProfile?: UserProfile | null;
  managedSystems?: readonly ManagedSystem[] | null;
  activeWing?: ActiveWingState | null;
  nowMs?: number;
}): SquadronPresenceIndex {
  const nowMs = input.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const systemNameByAddr = new Map<number, string>();
  for (const sys of input.managedSystems ?? []) {
    systemNameByAddr.set(sys.systemAddress, sys.name);
  }

  const wingMemberKeys = new Set<string>(
    (input.activeWing?.members ?? []).map((n) => normalizeCmdrKey(n)).filter(Boolean)
  );

  const anchorByUserId = new Map<string, PilotKinematicAnchor>();
  const anchorByCmdrKey = new Map<string, PilotKinematicAnchor>();
  for (const anchor of input.remoteAnchors ?? []) {
    if (anchor.userId) anchorByUserId.set(anchor.userId, anchor);
    const key = normalizeCmdrKey(anchor.cmdrName);
    if (key) anchorByCmdrKey.set(key, anchor);
  }
  if (input.selfAnchor) {
    if (input.selfAnchor.userId) {
      anchorByUserId.set(input.selfAnchor.userId, input.selfAnchor);
    }
    const selfKey = normalizeCmdrKey(input.selfAnchor.cmdrName);
    if (selfKey) anchorByCmdrKey.set(selfKey, input.selfAnchor);
  }

  const byUserId = new Map<string, SquadronPilotPresence>();
  const byCmdrKey = new Map<string, SquadronPilotPresence>();
  const seenUserIds = new Set<string>();

  const selfUserId = input.activeProfile?.userId ?? input.selfAnchor?.userId ?? null;
  const selfCmdrKey = normalizeCmdrKey(
    input.activeProfile?.cmdrName ?? input.selfAnchor?.cmdrName
  );

  const rosterList: UserProfile[] = [...(input.roster ?? [])];
  if (
    input.activeProfile &&
    !rosterList.some((m) => m.userId === input.activeProfile!.userId)
  ) {
    rosterList.push(input.activeProfile);
  }

  const addEntry = (entry: SquadronPilotPresence) => {
    if (entry.userId) {
      byUserId.set(entry.userId, entry);
      seenUserIds.add(entry.userId);
    }
    const key = normalizeCmdrKey(entry.cmdrName);
    if (key && !byCmdrKey.has(key)) {
      byCmdrKey.set(key, entry);
    }
  };

  for (const member of rosterList) {
    const key = normalizeCmdrKey(member.cmdrName);
    const anchor =
      anchorByUserId.get(member.userId) ??
      (key ? anchorByCmdrKey.get(key) : undefined) ??
      null;
    const isSelf =
      Boolean(selfUserId && member.userId === selfUserId) ||
      Boolean(selfCmdrKey && key && key === selfCmdrKey) ||
      Boolean(anchor?.isSelf);
    const online = isAnchorFresh(anchor, nowMs);
    const sysAddr =
      anchor?.systemAddress ??
      (anchor?.inHip88323 ? 560182888811 : null);
    const sysName =
      sysAddr != null ? systemNameByAddr.get(sysAddr) ?? null : null;

    addEntry({
      userId: member.userId,
      cmdrName: member.cmdrName || member.handle || "YTEC Pilot",
      handle: member.handle ?? anchor?.handle ?? null,
      role: member.role || "hauler",
      squadronTitle: member.squadronTitle ?? null,
      timezone: member.timezone ?? null,
      homeCarrierMarketId: member.homeCarrierMarketId ?? null,
      profile: member,
      anchor: online ? anchor : null,
      online,
      isSelf,
      isInWing: Boolean(key && wingMemberKeys.has(key)),
      systemAddress: online ? sysAddr : null,
      systemName: online ? sysName : null,
      shipType: online ? anchor?.shipType ?? null : null,
      mode: online ? anchor?.mode ?? "offline" : "offline",
      modeLabel: formatPresenceModeLabel(online ? anchor?.mode : "offline"),
      locationDetail: online ? deriveLocationDetail(anchor) : null,
      localClockLabel: formatMemberLocalClock(member.timezone, nowDate),
      updatedAt: online ? anchor?.updatedAt ?? null : member.updatedAt ?? null,
    });
  }

  // Include live remote anchors that are not yet cached in snapshot.roster.
  for (const anchor of input.remoteAnchors ?? []) {
    if (!isAnchorFresh(anchor, nowMs)) continue;
    if (anchor.userId && seenUserIds.has(anchor.userId)) continue;
    const key = normalizeCmdrKey(anchor.cmdrName);
    if (key && byCmdrKey.has(key)) continue;
    const sysAddr =
      anchor.systemAddress ?? (anchor.inHip88323 ? 560182888811 : null);
    addEntry({
      userId: anchor.userId,
      cmdrName: anchor.cmdrName || anchor.handle || "YTEC Pilot",
      handle: anchor.handle ?? null,
      role: "hauler",
      squadronTitle: null,
      timezone: null,
      homeCarrierMarketId: null,
      profile: null,
      anchor,
      online: true,
      isSelf: anchor.isSelf,
      isInWing: Boolean(key && wingMemberKeys.has(key)),
      systemAddress: sysAddr,
      systemName: sysAddr != null ? systemNameByAddr.get(sysAddr) ?? null : null,
      shipType: anchor.shipType ?? null,
      mode: anchor.mode,
      modeLabel: formatPresenceModeLabel(anchor.mode),
      locationDetail: deriveLocationDetail(anchor),
      localClockLabel: null,
      updatedAt: anchor.updatedAt ?? null,
    });
  }

  const allPilots = Array.from(byUserId.values()).sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    if (a.isInWing !== b.isInWing) return a.isInWing ? -1 : 1;
    return a.cmdrName.localeCompare(b.cmdrName);
  });

  const onlinePilots = allPilots.filter((p) => p.online);

  const bySystemAddress = new Map<number, SquadronPilotPresence[]>();
  for (const pilot of onlinePilots) {
    if (pilot.systemAddress == null) continue;
    const list = bySystemAddress.get(pilot.systemAddress) ?? [];
    list.push(pilot);
    bySystemAddress.set(pilot.systemAddress, list);
  }

  const resolvePilot = (ref: {
    userId?: string | null;
    cmdrName?: string | null;
  }): SquadronPilotPresence | null => {
    if (ref.userId && byUserId.has(ref.userId)) {
      return byUserId.get(ref.userId) ?? null;
    }
    const key = normalizeCmdrKey(ref.cmdrName);
    if (key && byCmdrKey.has(key)) {
      return byCmdrKey.get(key) ?? null;
    }
    return null;
  };

  const wingMembers: WingMemberResolution[] = (
    input.activeWing?.members ?? []
  ).map((cmdrName) => ({
    cmdrName,
    matched: resolvePilot({ cmdrName }),
  }));

  return {
    allPilots,
    onlinePilots,
    byUserId,
    byCmdrKey,
    bySystemAddress,
    wingMembers,
    pendingWingInvites: [...(input.activeWing?.pendingInvites ?? [])],
    inWing: Boolean(input.activeWing?.inWing && wingMembers.length > 0),
    resolvePilot,
    pilotsInSystem: (systemAddress) =>
      systemAddress != null ? bySystemAddress.get(systemAddress) ?? [] : [],
  };
}
