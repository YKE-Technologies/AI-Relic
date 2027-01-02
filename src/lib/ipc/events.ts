import { invokeTracked, isTauriRuntime } from "./client";

export type EventDomainId =
  | "hauling"
  | "mining"
  | "engineering"
  | "trade"
  | "expedition"
  | "bgs_missions"
  | "roleplay";

export type EventLifecycleStatus =
  | "draft"
  | "scheduled"
  | "live"
  | "completed"
  | "cancelled";

export interface EventDomainModule {
  moduleId: EventDomainId;
  label: string;
  goalAmount: number;
  unit: string;
  targetSystem?: string | null;
  targetCommodity?: string | null;
  targetFaction?: string | null;
}

export interface EventModuleProgress {
  moduleId: EventDomainId;
  label: string;
  localProgress: number;
  remoteProgress: number;
  totalProgress: number;
  goalAmount: number;
  unit: string;
}

export interface EventRoleSlot {
  slotId: string;
  label: string;
  targetCount: number;
}

export interface EventWaypoint {
  seq: number;
  label: string;
  systemName: string;
  x?: number | null;
  y?: number | null;
  z?: number | null;
  bodyName?: string | null;
  carrierCallsign?: string | null;
}

export interface EventSignupRecord {
  eventId: string;
  userId: string;
  cmdrName: string;
  rsvpStatus: "going" | "tentative" | "declined" | "none";
  roleSlot: string | null;
  shipName: string | null;
  updatedAt: string;
}

export interface EventCheckinRecord {
  eventId: string;
  userId: string;
  waypointSeq: number;
  cmdrName: string;
  checkedInAt: string;
  source: string;
}

export interface SquadronEventFull {
  id: string;
  code: string;
  title: string;
  eventKind: string;
  division: string;
  hostCmdr: string;
  status: EventLifecycleStatus;
  stagingSystem: string | null;
  stagingStation: string | null;
  stagingCarrier: string | null;
  commsRoomId: string | null;
  brief: string;
  startsAt: string;
  endsAt: string | null;
  rsvpStatus: string;
  goingCount: number;
  tentativeCount: number;
  initiativeId: string | null;
  discordNotify: boolean;
  aarLogId: string | null;
  modules: EventDomainModule[];
  moduleProgress: EventModuleProgress[];
  roleSlots: EventRoleSlot[];
  waypoints: EventWaypoint[];
  signups: EventSignupRecord[];
  checkins: EventCheckinRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSquadronEventFullInput {
  id?: string | null;
  code?: string | null;
  title: string;
  eventKind: string;
  division?: string | null;
  hostCmdr?: string | null;
  status?: EventLifecycleStatus;
  stagingSystem?: string | null;
  stagingStation?: string | null;
  stagingCarrier?: string | null;
  commsRoomId?: string | null;
  brief?: string | null;
  startsAt: string;
  endsAt?: string | null;
  initiativeId?: string | null;
  discordNotify?: boolean;
  modules: EventDomainModule[];
  roleSlots: EventRoleSlot[];
  waypoints: EventWaypoint[];
}

export async function listSquadronEventsFull(
  statusFilter?: string | null
): Promise<SquadronEventFull[]> {
  if (!isTauriRuntime()) return [];
  return invokeTracked<SquadronEventFull[]>("list_squadron_events_full", {
    statusFilter: statusFilter ?? null,
  });
}

export async function upsertSquadronEventFull(
  input: UpsertSquadronEventFullInput
): Promise<SquadronEventFull> {
  return invokeTracked<SquadronEventFull>("upsert_squadron_event_full", { input });
}

export async function setSquadronEventStatus(
  eventId: string,
  status: EventLifecycleStatus,
  draftAar = true
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invokeTracked<string | null>("set_squadron_event_status", {
    eventId,
    status,
    draftAar,
  });
}

export async function setSquadronEventSignup(
  eventId: string,
  rsvpStatus: "going" | "tentative" | "declined" | "none",
  roleSlot?: string | null,
  shipName?: string | null
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeTracked<void>("set_squadron_event_signup", {
    eventId,
    rsvpStatus,
    roleSlot: roleSlot ?? null,
    shipName: shipName ?? null,
  });
}

export async function recordExpeditionCheckin(
  eventId: string,
  waypointSeq: number,
  source: "journal_jump" | "journal_location" | "manual" = "manual"
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeTracked<void>("record_expedition_checkin", {
    eventId,
    waypointSeq,
    source,
  });
}
