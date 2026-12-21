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
 */
export function connectCommsRealtime(
  ticket: RealtimeAuthTicket,
  onInsert: (ev: RealtimeCommsEvent) => void
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let hbTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let refCounter = 1;

  const baseWs = ticket.supabaseUrl
    .trim()
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://")
    .replace(/\/+$/, "");
  const wsUrl = `${baseWs}/realtime/v1/websocket?apikey=${encodeURIComponent(
    ticket.anonKey
  )}&vsn=1.0.0`;

  const openSocket = () => {
    if (closed) return;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (!ws || closed) return;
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
          access_token: ticket.accessToken,
        },
        ref: String(refCounter++),
      };
      ws.send(JSON.stringify(joinMsg));

      hbTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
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

    ws.onmessage = (ev) => {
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
        const encrypted = Boolean(rec.encrypted);
        onInsert({ roomId, senderId, senderCmdr, encrypted });
      } catch {
        // Ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (hbTimer !== null) {
        window.clearInterval(hbTimer);
        hbTimer = null;
      }
      scheduleReconnect();
    };
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      openSocket();
    }, 6_000);
  };

  openSocket();

  return () => {
    closed = true;
    if (hbTimer !== null) window.clearInterval(hbTimer);
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };
}
