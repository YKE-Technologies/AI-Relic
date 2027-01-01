import type { RealtimeAuthTicket } from "../ipc";

export interface RealtimeCommsEvent {
  roomId: string;
  senderId: string;
  senderCmdr: string;
  encrypted: boolean;
}

export type RealtimeConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline";

export interface OnlinePresenceMember {
  userId: string;
  cmdrName: string;
  handle: string | null;
  shipType: string | null;
  systemName: string | null;
  mode: string | null;
  onlineAt: string;
  /** Plan 95 M95.1: Active voice channel room ID (null when not seated in voice). */
  voiceRoomId?: string | null;
  voiceMuted?: boolean;
  voiceDeafened?: boolean;
  voiceScreenSharing?: boolean;
}

export interface PresenceTrackInput {
  cmdrName: string;
  handle?: string | null;
  shipType?: string | null;
  systemName?: string | null;
  mode?: string | null;
  voiceRoomId?: string | null;
  voiceMuted?: boolean;
  voiceDeafened?: boolean;
  voiceScreenSharing?: boolean;
}

export interface VoicePresenceState {
  voiceRoomId: string | null;
  voiceMuted?: boolean;
  voiceDeafened?: boolean;
  voiceScreenSharing?: boolean;
}

export interface TypingIndicatorEvent {
  roomId: string;
  userId: string;
  cmdrName: string;
  atMs: number;
}

export interface RealtimeConnectOptions {
  /** Also subscribe to `public.ytec_members` changes (Architect live approval queue updates). */
  subscribeMembers?: boolean;
  onMemberChange?: () => void;
  /** Also subscribe to `public.ytec_channel_keys` so newly wrapped E2EE keys arrive immediately. */
  onChannelKeyChange?: () => void;
  /** Fired when another approved member publishes or updates their X25519 public key. */
  onProfileKeyChange?: (userId: string) => void;
  /** Fired when shared operational tables (depots, plans, carriers, claims, regions, roleplay) change live. */
  onOperationalChange?: (table: string) => void;
  /** Called when a remote comms row is deleted so rooms refresh cleanly. */
  onMessageDelete?: () => void;
  /** Plan 95 M95.4: Called when a remote comms reaction is added or removed. */
  onReactionChange?: () => void;
  /** Initial presence payload to track as soon as the Presence channel joins. */
  initialPresence?: PresenceTrackInput | null;
  /** Live CRDT presence roster updates (zero Postgres write load, instant disconnect cleanup). */
  onPresenceChange?: (members: OnlinePresenceMember[]) => void;
  /** Live ephemeral typing indicator broadcasts across Comms rooms. */
  onTyping?: (ev: TypingIndicatorEvent) => void;
  /** Gateway connection health state transitions. */
  onStatusChange?: (status: RealtimeConnectionState) => void;
  /** Fired on every successful (re)connect so pending outbox items can flush immediately. */
  onConnected?: () => void;
}

export interface SocialGatewayHandle {
  disconnect: () => void;
  trackPresence: (payload: PresenceTrackInput, force?: boolean) => void;
  sendTyping: (roomId: string, cmdrName: string) => void;
}

const SOCIAL_FEED_TOPIC = "realtime:ytec-social-feed";
const PRESENCE_HUB_TOPIC = "realtime:ytec-presence-hub";

let activeGatewayHandle: SocialGatewayHandle | null = null;
let latestBasePresence: PresenceTrackInput | null = null;
let activeVoicePresence: {
  voiceRoomId: string | null;
  voiceMuted: boolean;
  voiceDeafened: boolean;
  voiceScreenSharing: boolean;
} = {
  voiceRoomId: null,
  voiceMuted: false,
  voiceDeafened: false,
  voiceScreenSharing: false,
};

/** Broadcasts a throttled typing indicator over the active Social Gateway, if connected. */
export function emitTypingIndicator(roomId: string, cmdrName: string): void {
  activeGatewayHandle?.sendTyping(roomId, cmdrName);
}

/** Updates the active commander's live Presence metadata over the active Social Gateway. */
export function publishGatewayPresence(
  payload: PresenceTrackInput,
  force = false
): void {
  latestBasePresence = payload;
  const merged: PresenceTrackInput = {
    ...payload,
    voiceRoomId:
      payload.voiceRoomId !== undefined
        ? payload.voiceRoomId
        : activeVoicePresence.voiceRoomId,
    voiceMuted:
      payload.voiceMuted !== undefined
        ? payload.voiceMuted
        : activeVoicePresence.voiceMuted,
    voiceDeafened:
      payload.voiceDeafened !== undefined
        ? payload.voiceDeafened
        : activeVoicePresence.voiceDeafened,
    voiceScreenSharing:
      payload.voiceScreenSharing !== undefined
        ? payload.voiceScreenSharing
        : activeVoicePresence.voiceScreenSharing,
  };
  activeGatewayHandle?.trackPresence(merged, force);
}

/**
 * Plan 95 M95.1: Immediately broadcasts Voice Wing occupancy & mute/deafen/screen-share
 * state over the already-connected Presence CRDT channel (zero DB writes, bypasses 3.5s throttle).
 */
export function publishGatewayVoicePresence(voice: VoicePresenceState): void {
  activeVoicePresence = {
    voiceRoomId: voice.voiceRoomId ?? null,
    voiceMuted: Boolean(voice.voiceMuted),
    voiceDeafened: Boolean(voice.voiceDeafened),
    voiceScreenSharing: Boolean(voice.voiceScreenSharing),
  };
  if (latestBasePresence) {
    activeGatewayHandle?.trackPresence(
      {
        ...latestBasePresence,
        ...activeVoicePresence,
      },
      true
    );
  }
}

/**
 * Plan 52 F-12: capped exponential backoff (2s -> 4s -> 8s -> 16s -> 30s) with optional jitter.
 */
export function computeBackoffDelayMs(attempt: number, jitterRatio = 0): number {
  const clampedAttempt = Math.max(0, Math.min(attempt, 10));
  const base = Math.min(30_000, 2_000 * Math.pow(2, clampedAttempt));
  const clampedJitter = Math.max(0, Math.min(1, jitterRatio));
  return Math.round(base * (1 + clampedJitter * 0.25));
}

type RawPresenceBucket = {
  metas?: Array<Record<string, unknown>>;
};

/** Pure parser collapsing Phoenix `presence_state` / `presence_diff` buckets into typed members. */
export function extractPresenceMembers(
  rawState: Record<string, RawPresenceBucket>
): OnlinePresenceMember[] {
  const members: OnlinePresenceMember[] = [];
  for (const [key, bucket] of Object.entries(rawState)) {
    const metas = bucket?.metas;
    if (!Array.isArray(metas) || metas.length === 0) continue;
    const latest = metas[metas.length - 1] ?? {};
    // If a commander is signed in on multiple devices and one device is seated in voice,
    // surface the voice metadata from that active device so it isn't shadowed by an idle device.
    const voiceMeta =
      [...metas]
        .reverse()
        .find((m) => typeof m.voiceRoomId === "string" && m.voiceRoomId.trim().length > 0) ??
      latest;
    const userId = String(latest.userId ?? key).trim();
    if (!userId) continue;
    const rawVoiceRoom =
      typeof voiceMeta.voiceRoomId === "string" && voiceMeta.voiceRoomId.trim()
        ? voiceMeta.voiceRoomId.trim()
        : null;
    members.push({
      userId,
      cmdrName: String(latest.cmdrName ?? "YTEC Pilot"),
      handle:
        typeof latest.handle === "string" && latest.handle.trim()
          ? latest.handle.trim()
          : null,
      shipType:
        typeof latest.shipType === "string" && latest.shipType.trim()
          ? latest.shipType.trim()
          : null,
      systemName:
        typeof latest.systemName === "string" && latest.systemName.trim()
          ? latest.systemName.trim()
          : null,
      mode:
        typeof latest.mode === "string" && latest.mode.trim()
          ? latest.mode.trim()
          : null,
      onlineAt:
        typeof latest.onlineAt === "string" && latest.onlineAt
          ? latest.onlineAt
          : new Date().toISOString(),
      voiceRoomId: rawVoiceRoom,
      voiceMuted: rawVoiceRoom ? Boolean(voiceMeta.voiceMuted) : false,
      voiceDeafened: rawVoiceRoom ? Boolean(voiceMeta.voiceDeafened) : false,
      voiceScreenSharing: rawVoiceRoom ? Boolean(voiceMeta.voiceScreenSharing) : false,
    });
  }
  members.sort((a, b) => a.cmdrName.localeCompare(b.cmdrName));
  return members;
}

/** Pure CRDT diff applier for Phoenix `presence_diff` (`joins` and `leaves`). */
export function applyPresenceDiff(
  current: Record<string, RawPresenceBucket>,
  diff: {
    joins?: Record<string, RawPresenceBucket>;
    leaves?: Record<string, RawPresenceBucket>;
  }
): Record<string, RawPresenceBucket> {
  const next: Record<string, RawPresenceBucket> = { ...current };

  if (diff.leaves) {
    for (const [key, leaveBucket] of Object.entries(diff.leaves)) {
      const existing = next[key];
      if (!existing?.metas) continue;
      const leftRefs = new Set(
        (leaveBucket.metas ?? [])
          .map((m) => String(m.phx_ref ?? ""))
          .filter(Boolean)
      );
      if (leftRefs.size === 0) {
        delete next[key];
        continue;
      }
      const remaining = existing.metas.filter(
        (m) => !leftRefs.has(String(m.phx_ref ?? ""))
      );
      if (remaining.length === 0) {
        delete next[key];
      } else {
        next[key] = { metas: remaining };
      }
    }
  }

  if (diff.joins) {
    for (const [key, joinBucket] of Object.entries(diff.joins)) {
      const incoming = joinBucket.metas ?? [];
      if (incoming.length === 0) continue;
      const existingMetas = next[key]?.metas ?? [];
      const incomingRefs = new Set(
        incoming.map((m) => String(m.phx_ref ?? "")).filter(Boolean)
      );
      const merged = existingMetas
        .filter((m) => !incomingRefs.has(String(m.phx_ref ?? "")))
        .concat(incoming);
      next[key] = { metas: merged };
    }
  }

  return next;
}

/**
 * Multiplexed Supabase Realtime Social Gateway (Phoenix v1.0.0) over one persistent WebSocket:
 * - `realtime:ytec-social-feed`: RLS-verified Postgres Changes for messages, deletions, channel keys, and member approvals.
 * - `realtime:ytec-presence-hub`: Zero-DB-write Presence CRDT (live online status + instant disconnect cleanup) and ephemeral typing broadcasts.
 *
 * Refreshes the JWT in-band every 45 minutes across both channels, detects `phx_reply`/`phx_error`/`system`
 * errors, exposes connection health, and reconnects with capped exponential backoff.
 */
export function connectSocialGateway(
  fetchTicket: () => Promise<RealtimeAuthTicket | null>,
  onInsert: (ev: RealtimeCommsEvent, selfUserId: string) => void,
  options?: RealtimeConnectOptions
): SocialGatewayHandle {
  let closed = false;
  let ws: WebSocket | null = null;
  let hbTimer: number | null = null;
  let tokenTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let refCounter = 1;
  let reconnectAttempt = 0;
  let feedJoinRef = "1";
  let presenceJoinRef = "2";
  let presenceJoined = false;
  let currentUserId = "";
  let presenceState: Record<string, RawPresenceBucket> = {};
  let latestPresence: PresenceTrackInput | null = options?.initialPresence
    ? {
        ...options.initialPresence,
        voiceRoomId:
          options.initialPresence.voiceRoomId !== undefined
            ? options.initialPresence.voiceRoomId
            : activeVoicePresence.voiceRoomId,
        voiceMuted:
          options.initialPresence.voiceMuted !== undefined
            ? options.initialPresence.voiceMuted
            : activeVoicePresence.voiceMuted,
        voiceDeafened:
          options.initialPresence.voiceDeafened !== undefined
            ? options.initialPresence.voiceDeafened
            : activeVoicePresence.voiceDeafened,
        voiceScreenSharing:
          options.initialPresence.voiceScreenSharing !== undefined
            ? options.initialPresence.voiceScreenSharing
            : activeVoicePresence.voiceScreenSharing,
      }
    : null;
  if (options?.initialPresence) {
    latestBasePresence = options.initialPresence;
  }
  let lastPresenceSentMs = 0;
  let lastPresenceFingerprint = "";
  const lastTypingSentByRoom = new Map<string, number>();

  const setStatus = (st: RealtimeConnectionState) => {
    options?.onStatusChange?.(st);
  };

  const clearTimers = () => {
    if (hbTimer !== null) {
      window.clearInterval(hbTimer);
      hbTimer = null;
    }
    if (tokenTimer !== null) {
      window.clearInterval(tokenTimer);
      tokenTimer = null;
    }
  };

  const sendPresenceTrackNow = (force = false) => {
    if (
      !ws ||
      ws.readyState !== WebSocket.OPEN ||
      !presenceJoined ||
      !latestPresence ||
      !currentUserId
    ) {
      return;
    }
    const now = Date.now();
    const fp = JSON.stringify([
      latestPresence.cmdrName,
      latestPresence.handle ?? null,
      latestPresence.shipType ?? null,
      latestPresence.systemName ?? null,
      latestPresence.mode ?? null,
      latestPresence.voiceRoomId ?? null,
      Boolean(latestPresence.voiceMuted),
      Boolean(latestPresence.voiceDeafened),
      Boolean(latestPresence.voiceScreenSharing),
    ]);
    if (!force && fp === lastPresenceFingerprint && now - lastPresenceSentMs < 30_000) {
      return;
    }
    if (!force && now - lastPresenceSentMs < 3_500) {
      return;
    }
    lastPresenceSentMs = now;
    lastPresenceFingerprint = fp;
    ws.send(
      JSON.stringify({
        topic: PRESENCE_HUB_TOPIC,
        event: "presence",
        payload: {
          type: "presence",
          event: "track",
          payload: {
            userId: currentUserId,
            cmdrName: latestPresence.cmdrName,
            handle: latestPresence.handle ?? null,
            shipType: latestPresence.shipType ?? null,
            systemName: latestPresence.systemName ?? null,
            mode: latestPresence.mode ?? null,
            voiceRoomId: latestPresence.voiceRoomId ?? null,
            voiceMuted: Boolean(latestPresence.voiceMuted),
            voiceDeafened: Boolean(latestPresence.voiceDeafened),
            voiceScreenSharing: Boolean(latestPresence.voiceScreenSharing),
            onlineAt: new Date().toISOString(),
          },
        },
        ref: String(refCounter++),
        join_ref: presenceJoinRef,
      })
    );
  };

  const openSocket = async () => {
    if (closed) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setStatus("offline");
      return;
    }
    setStatus(reconnectAttempt > 0 ? "reconnecting" : "connecting");

    let ticket: RealtimeAuthTicket | null = null;
    try {
      ticket = await fetchTicket();
    } catch {
      ticket = null;
    }
    if (closed) return;
    if (!ticket) {
      setStatus("reconnecting");
      scheduleReconnect();
      return;
    }

    const baseWs = ticket.supabaseUrl
      .trim()
      .replace(/^https:\/\//i, "wss://")
      .replace(/^http:\/\//i, "ws://")
      .replace(/\/+$/, "");
    const wsUrl = `${baseWs}/realtime/v1/websocket?apikey=${encodeURIComponent(
      ticket.anonKey
    )}&vsn=1.0.0`;

    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
      ws = socket;
    } catch {
      setStatus("reconnecting");
      scheduleReconnect();
      return;
    }

    let currentTicket = ticket;
    currentUserId = ticket.userId;
    presenceJoined = false;
    presenceState = {};

    const sendAccessTokenRefresh = async () => {
      if (ws !== socket || closed || socket.readyState !== WebSocket.OPEN) return;
      try {
        const fresh = await fetchTicket();
        if (!fresh || ws !== socket || closed || socket.readyState !== WebSocket.OPEN) return;
        currentTicket = fresh;
        currentUserId = fresh.userId;
        socket.send(
          JSON.stringify({
            topic: SOCIAL_FEED_TOPIC,
            event: "access_token",
            payload: { access_token: fresh.accessToken },
            ref: String(refCounter++),
            join_ref: feedJoinRef,
          })
        );
        socket.send(
          JSON.stringify({
            topic: PRESENCE_HUB_TOPIC,
            event: "access_token",
            payload: { access_token: fresh.accessToken },
            ref: String(refCounter++),
            join_ref: presenceJoinRef,
          })
        );
      } catch {
        // Reconnect path will recover if socket drops
      }
    };

    socket.onopen = () => {
      if (ws !== socket || closed) return;
      const subscriptions: Array<{ event: string; schema: string; table: string }> = [
        { event: "INSERT", schema: "public", table: "hip88323_comms_messages" },
        { event: "DELETE", schema: "public", table: "hip88323_comms_messages" },
        { event: "*", schema: "public", table: "ytec_comms_reactions" },
        { event: "INSERT", schema: "public", table: "ytec_channel_keys" },
        { event: "UPDATE", schema: "public", table: "ytec_channel_keys" },
        { event: "INSERT", schema: "public", table: "ytec_user_profiles" },
        { event: "UPDATE", schema: "public", table: "ytec_user_profiles" },
        { event: "*", schema: "public", table: "hip88323_depots" },
        { event: "*", schema: "public", table: "hip88323_plans" },
        { event: "*", schema: "public", table: "hip88323_carriers" },
        { event: "*", schema: "public", table: "hip88323_hauler_claims" },
        { event: "*", schema: "public", table: "ytec_squadron_initiatives" },
        { event: "*", schema: "public", table: "ytec_flight_logs" },
        { event: "*", schema: "public", table: "ytec_squadron_events" },
      ];
      if (options?.subscribeMembers) {
        subscriptions.push(
          { event: "INSERT", schema: "public", table: "ytec_members" },
          { event: "UPDATE", schema: "public", table: "ytec_members" }
        );
      }

      feedJoinRef = String(refCounter++);
      socket.send(
        JSON.stringify({
          topic: SOCIAL_FEED_TOPIC,
          event: "phx_join",
          payload: {
            config: {
              postgres_changes: subscriptions,
            },
            access_token: currentTicket.accessToken,
          },
          ref: feedJoinRef,
          join_ref: feedJoinRef,
        })
      );

      presenceJoinRef = String(refCounter++);
      socket.send(
        JSON.stringify({
          topic: PRESENCE_HUB_TOPIC,
          event: "phx_join",
          payload: {
            config: {
              broadcast: { self: false, ack: false },
              presence: { enabled: true, key: currentTicket.userId },
            },
            access_token: currentTicket.accessToken,
          },
          ref: presenceJoinRef,
          join_ref: presenceJoinRef,
        })
      );

      reconnectAttempt = 0;
      hbTimer = window.setInterval(() => {
        if (ws === socket && socket.readyState === WebSocket.OPEN) {
          socket.send(
            JSON.stringify({
              topic: "phoenix",
              event: "heartbeat",
              payload: {},
              ref: String(refCounter++),
            })
          );
        }
      }, 25_000);

      // Push fresh JWT before Supabase's 1-hour access token TTL expires.
      tokenTimer = window.setInterval(() => {
        void sendAccessTokenRefresh();
      }, 45 * 60 * 1000);
    };

    socket.onmessage = (ev) => {
      if (ws !== socket || closed) return;
      try {
        const msg = JSON.parse(String(ev.data)) as {
          event?: string;
          topic?: string;
          ref?: string;
          payload?: {
            status?: string;
            event?: string;
            extension?: string;
            payload?: Record<string, unknown>;
            joins?: Record<string, RawPresenceBucket>;
            leaves?: Record<string, RawPresenceBucket>;
            data?: {
              type?: string;
              table?: string;
              record?: Record<string, unknown>;
            };
          };
        };

        if (msg.event === "phx_reply") {
          if (msg.payload?.status === "error") {
            if (msg.topic === SOCIAL_FEED_TOPIC) {
              try {
                socket.close();
              } catch {
                // ignore
              }
            }
            return;
          }
          if (msg.payload?.status === "ok") {
            if (msg.topic === SOCIAL_FEED_TOPIC && msg.ref === feedJoinRef) {
              setStatus("connected");
              options?.onConnected?.();
            } else if (msg.topic === PRESENCE_HUB_TOPIC && msg.ref === presenceJoinRef) {
              presenceJoined = true;
              sendPresenceTrackNow(true);
            }
          }
          return;
        }

        if (msg.event === "phx_error" || (msg.event === "system" && msg.payload?.status === "error" && msg.payload?.extension === "system")) {
          if (msg.topic === SOCIAL_FEED_TOPIC) {
            try {
              socket.close();
            } catch {
              // ignore
            }
          }
          return;
        }

        if (msg.topic === PRESENCE_HUB_TOPIC) {
          if (msg.event === "presence_state" && msg.payload) {
            presenceState = msg.payload as unknown as Record<string, RawPresenceBucket>;
            options?.onPresenceChange?.(extractPresenceMembers(presenceState));
            return;
          }
          if (msg.event === "presence_diff" && msg.payload) {
            presenceState = applyPresenceDiff(presenceState, {
              joins: msg.payload.joins,
              leaves: msg.payload.leaves,
            });
            options?.onPresenceChange?.(extractPresenceMembers(presenceState));
            return;
          }
          if (
            msg.event === "broadcast" &&
            msg.payload?.event === "typing" &&
            msg.payload.payload
          ) {
            const p = msg.payload.payload;
            const uid = String(p.userId ?? "");
            const roomId = String(p.roomId ?? "");
            const cmdrName = String(p.cmdrName ?? "CMDR");
            if (uid && uid !== currentTicket.userId && roomId) {
              options?.onTyping?.({
                roomId,
                userId: uid,
                cmdrName,
                atMs: Date.now(),
              });
            }
            return;
          }
          return;
        }

        if (msg.event !== "postgres_changes") return;
        const table = msg.payload?.data?.table ?? "";
        const changeType = msg.payload?.data?.type ?? "";
        const rec = msg.payload?.data?.record;

        if (table === "ytec_members") {
          options?.onMemberChange?.();
          return;
        }
        if (table === "ytec_channel_keys") {
          options?.onChannelKeyChange?.();
          return;
        }
        if (table === "ytec_user_profiles") {
          const uid = String(rec?.user_id ?? "");
          const hasPubkey = Boolean(
            typeof rec?.encryption_pubkey === "string" &&
              rec.encryption_pubkey.trim().length > 0
          );
          if (uid && uid !== currentTicket.userId && hasPubkey) {
            options?.onProfileKeyChange?.(uid);
          }
          return;
        }
        if (
          table === "hip88323_depots" ||
          table === "hip88323_plans" ||
          table === "hip88323_carriers" ||
          table === "hip88323_hauler_claims" ||
          table === "ytec_squadron_initiatives" ||
          table === "ytec_flight_logs" ||
          table === "ytec_squadron_events"
        ) {
          // Ignore self-echo rows written by this pilot so our own sync pushes
          // never trigger an infinite Realtime -> syncGlobalState feedback loop.
          const writerUid = String(
            rec?.observer_user_id ?? rec?.user_id ?? rec?.author_user_id ?? ""
          );
          if (writerUid && writerUid === currentTicket.userId) {
            return;
          }
          options?.onOperationalChange?.(table);
          return;
        }
        if (table === "hip88323_comms_messages" && changeType === "DELETE") {
          options?.onMessageDelete?.();
          return;
        }
        if (table === "ytec_comms_reactions") {
          const reactorUid = String(rec?.user_id ?? "");
          if (changeType !== "DELETE" && reactorUid && reactorUid === currentTicket.userId) {
            return;
          }
          options?.onReactionChange?.();
          return;
        }
        if (!rec) return;
        const senderId = String(rec.sender_id ?? "");
        const roomId = String(rec.room_id ?? "channel:colony-ops");
        const senderCmdr = String(rec.sender_cmdr ?? "CMDR");
        const encrypted = Boolean(rec.encrypted || rec.ciphertext_b64);
        onInsert({ roomId, senderId, senderCmdr, encrypted }, currentTicket.userId);
      } catch {
        // Ignore malformed frames
      }
    };

    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      presenceJoined = false;
      clearTimers();
      if (!closed) {
        setStatus(
          typeof navigator !== "undefined" && navigator.onLine === false
            ? "offline"
            : "reconnecting"
        );
        scheduleReconnect();
      }
    };
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setStatus("offline");
      return;
    }
    const delay = computeBackoffDelayMs(reconnectAttempt, Math.random());
    reconnectAttempt = Math.min(reconnectAttempt + 1, 10);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      void openSocket();
    }, delay);
  };

  const onOnline = () => {
    if (closed || ws) return;
    reconnectAttempt = 0;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    void openSocket();
  };

  const onOffline = () => {
    if (closed) return;
    setStatus("offline");
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
  }

  void openSocket();

  const handle: SocialGatewayHandle = {
    trackPresence: (payload, force = false) => {
      latestPresence = payload;
      sendPresenceTrackNow(force);
    },
    sendTyping: (roomId, cmdrName) => {
      if (!ws || ws.readyState !== WebSocket.OPEN || !presenceJoined || !currentUserId) {
        return;
      }
      const now = Date.now();
      const prev = lastTypingSentByRoom.get(roomId) ?? 0;
      if (now - prev < 2_500) return;
      lastTypingSentByRoom.set(roomId, now);
      ws.send(
        JSON.stringify({
          topic: PRESENCE_HUB_TOPIC,
          event: "broadcast",
          payload: {
            type: "broadcast",
            event: "typing",
            payload: {
              roomId,
              userId: currentUserId,
              cmdrName: cmdrName || "CMDR",
            },
          },
          ref: String(refCounter++),
          join_ref: presenceJoinRef,
        })
      );
    },
    disconnect: () => {
      closed = true;
      if (activeGatewayHandle === handle) {
        activeGatewayHandle = null;
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
      }
      clearTimers();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
      presenceJoined = false;
      presenceState = {};
      setStatus("disconnected");
    },
  };

  activeGatewayHandle = handle;
  return handle;
}

/** Backwards-compatible wrapper returning only the disconnect callback. */
export function connectCommsRealtime(
  fetchTicket: () => Promise<RealtimeAuthTicket | null>,
  onInsert: (ev: RealtimeCommsEvent, selfUserId: string) => void,
  options?: RealtimeConnectOptions
): () => void {
  const handle = connectSocialGateway(fetchTicket, onInsert, options);
  return () => handle.disconnect();
}
