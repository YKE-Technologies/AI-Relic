import type { RealtimeAuthTicket } from "../ipc";

export interface RealtimeCommsEvent {
  roomId: string;
  senderId: string;
  senderCmdr: string;
  encrypted: boolean;
}

/**
 * Lightweight zero-dependency Supabase Realtime WebSocket client (Phoenix v1.0.0)
 * listening for `INSERT` rows on `public.hip88323_comms_messages` under the user's RLS JWT.
 * Refreshes the auth ticket on every (re)connect so 1-hour JWT expiration never stalls live push.
 */
/**
 * Plan 52 F-12: capped exponential backoff (2s -> 4s -> 8s -> 16s -> 30s) with optional jitter.
 */
export function computeBackoffDelayMs(attempt: number, jitterRatio = 0): number {
  const clampedAttempt = Math.max(0, Math.min(attempt, 10));
  const base = Math.min(30_000, 2_000 * Math.pow(2, clampedAttempt));
  const clampedJitter = Math.max(0, Math.min(1, jitterRatio));
  return Math.round(base * (1 + clampedJitter * 0.25));
}

export function connectCommsRealtime(
  fetchTicket: () => Promise<RealtimeAuthTicket | null>,
  onInsert: (ev: RealtimeCommsEvent, selfUserId: string) => void
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let hbTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let refCounter = 1;
  let reconnectAttempt = 0;

  const openSocket = async () => {
    if (closed) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return;
    }
    let ticket: RealtimeAuthTicket | null = null;
    try {
      ticket = await fetchTicket();
    } catch {
      ticket = null;
    }
    if (closed) return;
    if (!ticket) {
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
      scheduleReconnect();
      return;
    }

    const currentTicket = ticket;

    socket.onopen = () => {
      if (ws !== socket || closed) return;
      const joinMsg = {
        topic: "realtime:public:hip88323_comms_messages",
        event: "phx_join",
        payload: {
          config: {
            postgres_changes: [
              {
                event: "INSERT",
                schema: "public",
                table: "hip88323_comms_messages",
              },
            ],
          },
          access_token: currentTicket.accessToken,
        },
        ref: String(refCounter++),
      };
      socket.send(JSON.stringify(joinMsg));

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
    };

    socket.onmessage = (ev) => {
      if (ws !== socket || closed) return;
      try {
        const msg = JSON.parse(String(ev.data)) as {
          event?: string;
          payload?: {
            data?: {
              type?: string;
              record?: Record<string, unknown>;
            };
          };
        };
        if (msg.event !== "postgres_changes") return;
        const rec = msg.payload?.data?.record;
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
      if (hbTimer !== null) {
        window.clearInterval(hbTimer);
        hbTimer = null;
      }
      scheduleReconnect();
    };
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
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

  if (typeof window !== "undefined") {
    window.addEventListener("online", onOnline);
  }

  void openSocket();

  return () => {
    closed = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", onOnline);
    }
    if (hbTimer !== null) window.clearInterval(hbTimer);
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
      ws = null;
    }
  };
}
