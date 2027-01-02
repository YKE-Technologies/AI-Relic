import { invokeTracked, isTauriRuntime } from "./client";

export type DiscordAudience = "public_partner" | "ytec_internal";
export type DiscordDeliveryMode = "event" | "live_board" | "digest";
export type DiscordFeedKind =
  | "galnet"
  | "public_press"
  | "hauling_board"
  | "hauling_milestones"
  | "trade_digest"
  | "engineering_mining"
  | "carrier_board"
  | "initiatives_board"
  | "bgs_digest"
  | "manual_ops";

export interface DiscordRouteDto {
  id: string;
  slug: string;
  label: string;
  audience: DiscordAudience;
  feedKind: DiscordFeedKind;
  deliveryMode: DiscordDeliveryMode;
  language: string;
  webhookSecretName: string;
  anchorMessageId: string | null;
  mentionRoleId: string | null;
  minIntervalSeconds: number;
  maxPostsPer24h: number;
  quietHoursUtc: string | null;
  lastDispatchedAt: string | null;
  enabled: boolean;
}

export interface DiscordDispatchDto {
  id: string;
  routeId: string;
  dedupeKey: string;
  feedKind: string;
  deliveryAction: "post" | "edit" | "skipped_unchanged" | "skipped_cooldown" | "failed";
  discordMessageId: string | null;
  httpStatus: number | null;
  errorSummary: string | null;
  createdAt: string;
}

export interface DiscordRelaySnapshot {
  routes: DiscordRouteDto[];
  recentDispatches: DiscordDispatchDto[];
}

export interface UpsertDiscordRouteInput {
  id?: string | null;
  slug: string;
  label: string;
  audience: DiscordAudience;
  feedKind: DiscordFeedKind;
  deliveryMode: DiscordDeliveryMode;
  language: string;
  webhookSecretName: string;
  mentionRoleId?: string | null;
  minIntervalSeconds: number;
  maxPostsPer24h: number;
  quietHoursUtc?: string | null;
  enabled: boolean;
}

export interface DiscordDispatchPayload {
  title: string;
  description: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: string;
  color?: number;
  feed_kind?: DiscordFeedKind;
  dedupe_key?: string;
}

/**
 * Pure audience-isolation guard mirroring the Postgres CHECK constraint in 0016_discord_relay.sql.
 */
export function isAudienceFeedAllowed(
  audience: DiscordAudience,
  feedKind: DiscordFeedKind
): boolean {
  if (audience === "ytec_internal") return true;
  return feedKind === "galnet" || feedKind === "public_press";
}

/**
 * Strips @everyone/@here mass-ping tokens from client preview text.
 */
export function sanitizeDiscordPreview(text: string): string {
  return text.replace(/@(everyone|here)/gi, "@\u200b$1").trim();
}

export async function listDiscordRoutes(): Promise<DiscordRelaySnapshot> {
  if (!isTauriRuntime()) {
    return { routes: [], recentDispatches: [] };
  }
  return invokeTracked<DiscordRelaySnapshot>("list_discord_routes");
}

export async function upsertDiscordRoute(input: UpsertDiscordRouteInput): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeTracked<void>("upsert_discord_route", { input });
}

export async function triggerDiscordRelay(
  action:
    | "poll_galnet"
    | "post_latest_galnet"
    | "refresh_live_boards"
    | "run_daily_digest"
    | "test_route"
    | "manual_dispatch",
  routeId?: string | null,
  payload?: DiscordDispatchPayload | null
): Promise<Record<string, unknown>> {
  if (!isTauriRuntime()) {
    return { ok: false, error: "Desktop runtime required" };
  }
  return invokeTracked<Record<string, unknown>>("trigger_discord_relay", {
    action,
    routeId: routeId ?? null,
    payload: payload ?? null,
  });
}
