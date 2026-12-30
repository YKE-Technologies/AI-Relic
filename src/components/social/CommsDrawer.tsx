/**
 * Plan 80 (M80.3): Global Contextual Squadron Comms Slide-Over Drawer.
 *
 * Mounts in `App.tsx` outside `<AiGate>` (100% Zero-AI independent) and brings
 * object-scoped E2EE squadron comms (`depot:*`, `channel:*`, `dm:*`) directly
 * to whichever operational workspace the pilot is currently using, without
 * unmounting the Galactic Map, 3D Map, Hauling, Missions, or Carriers view.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Hash,
  Lock,
  MessageSquareLock,
  Radio,
  RefreshCw,
  Send,
  Users,
  X,
} from "lucide-react";
import {
  listCommsMessages,
  sendChannelMessage,
  sendEncryptedDm,
} from "../../lib/ipc";
import { extractJumpTag, labelForJumpView } from "../../lib/comms/shareCard";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import type { CommsMessageDto } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { CommanderChip } from "./CommanderChip";

const QUICK_CHANNELS = [
  { id: "channel:colony-ops", label: "#colony-ops" },
  { id: "channel:hauling-dispatch", label: "#hauling-dispatch" },
  { id: "channel:carrier-traffic", label: "#carrier-traffic" },
] as const;

const TACTICAL_ACKS = ["COPY", "EN ROUTE", "DONE"] as const;

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function CommsDrawer() {
  const drawer = useAppStore((s) => s.commsDrawer);
  const closeCommsDrawer = useAppStore((s) => s.closeCommsDrawer);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);
  const setActiveCommsRoom = useAppStore((s) => s.setActiveCommsRoom);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const commsRealtimeNonce = useAppStore((s) => s.commsRealtimeNonce);
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const authStatus = useAppStore((s) => s.authStatus);

  const [messages, setMessages] = useState<CommsMessageDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  const localOnlyMode = snapshot?.localOnlyMode ?? false;
  const approved = authStatus?.ytec.approved ?? false;
  const activeSystemName = snapshot?.systemName ?? "HIP 88323";

  const presenceIndex = useMemo(
    () =>
      buildSquadronPresenceIndex({
        roster: snapshot?.roster,
        remoteAnchors: liveTelemetry?.remoteAnchors,
        selfAnchor: liveTelemetry?.selfAnchor,
        activeProfile: snapshot?.activeProfile,
        managedSystems: snapshot?.managedSystems,
        activeWing: liveTelemetry?.activeWing,
      }),
    [
      snapshot?.roster,
      snapshot?.activeProfile,
      snapshot?.managedSystems,
      liveTelemetry?.remoteAnchors,
      liveTelemetry?.selfAnchor,
      liveTelemetry?.activeWing,
    ]
  );

  useEffect(() => {
    if (drawer?.draft != null) {
      setDraft(drawer.draft);
    }
  }, [drawer?.roomId, drawer?.draft]);

  useEffect(() => {
    if (!drawer) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") closeCommsDrawer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawer, closeCommsDrawer]);

  const loadRoom = useCallback(async () => {
    if (!drawer) return;
    if (localOnlyMode || !approved) {
      setMessages([]);
      return;
    }
    setLoading(true);
    setErrMsg(null);
    try {
      const peerPubkey =
        drawer.roomKind === "dm" && drawer.peerId
          ? presenceIndex.resolvePilot({ userId: drawer.peerId })?.profile
              ?.encryptionPubkey ?? null
          : null;
      const bundle = await listCommsMessages(drawer.roomId, peerPubkey);
      setMessages(bundle.messages.slice(-60));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrMsg(msg);
      logSilentError("comms.drawer.load", e);
    } finally {
      setLoading(false);
    }
  }, [drawer, localOnlyMode, approved, presenceIndex]);

  useEffect(() => {
    void loadRoom();
  }, [loadRoom, commsRealtimeNonce]);

  useEffect(() => {
    if (endRef.current) {
      endRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, drawer?.roomId]);

  if (!drawer) return null;

  const isDm = drawer.roomKind === "dm";
  const roomTitle =
    drawer.title ||
    (drawer.roomId.startsWith("channel:")
      ? `#${drawer.roomId.slice("channel:".length)}`
      : drawer.roomId.startsWith("depot:")
        ? `Depot Thread · ${drawer.roomId.slice("depot:".length)}`
        : "Squadron Comms");

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? draft).trim();
    if (!text || sending || localOnlyMode || !approved) return;
    setSending(true);
    setErrMsg(null);
    try {
      if (isDm) {
        if (!drawer.peerId) {
          throw new Error("Missing recipient for encrypted DM.");
        }
        const peerPubkey =
          presenceIndex.resolvePilot({ userId: drawer.peerId })?.profile
            ?.encryptionPubkey ?? null;
        if (!peerPubkey) {
          throw new Error(
            "Recipient has not published an E2EE public key yet. Open Full Comms or wait for them to sign in."
          );
        }
        await sendEncryptedDm(drawer.peerId, peerPubkey, text);
      } else {
        const channelKind: "channel" | "depot" =
          drawer.roomKind === "depot" ? "depot" : "channel";
        await sendChannelMessage(drawer.roomId, channelKind, text);
      }
      if (!overrideText) setDraft("");
      await loadRoom();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const injectLiveContext = () => {
    const pilot = snapshot?.pilot;
    const ship = pilot?.shipType ?? "Ship";
    const sys = pilot?.currentSystem ?? activeSystemName;
    const hold = pilot?.cargoCount ?? 0;
    const snippet = `[${sys} · ${ship}${hold > 0 ? ` · ${hold}t hold` : ""}] `;
    setDraft((prev) => (prev.startsWith(snippet) ? prev : `${snippet}${prev}`));
  };

  return (
    <aside
      aria-label="Contextual Squadron Comms Drawer"
      className="fixed top-10 right-0 bottom-7 w-full max-w-md bg-surface-panel border-l border-line-strong shadow-2xl z-40 flex flex-col font-mono-tabular"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-hairline bg-surface-elevated flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink truncate">
            {isDm ? (
              <MessageSquareLock className="w-3.5 h-3.5 text-accent-hi shrink-0" />
            ) : (
              <Hash className="w-3.5 h-3.5 text-accent-hi shrink-0" />
            )}
            <span className="truncate">{roomTitle}</span>
            <Lock className="w-3 h-3 text-status-complete shrink-0" />
          </div>
          <div className="text-micro text-ink-secondary truncate mt-0.5">
            {drawer.subtitle || `${activeSystemName} · Encrypted squadron channel`}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void loadRoom()}
            title="Refresh messages"
            aria-label="Refresh messages"
            className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveCommsRoom(drawer.roomId, drawer.peerId ?? null);
              closeCommsDrawer();
              setActiveView("comms");
            }}
            title="Open full Comms workspace"
            className="inline-flex items-center gap-1 px-2 py-1 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent/55 cursor-pointer"
          >
            <span>Full</span>
            <ArrowUpRight className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={closeCommsDrawer}
            aria-label="Close Comms Drawer"
            className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick channel switcher + live online strip */}
      <div className="px-3 py-2 border-b border-hairline bg-surface-canvas space-y-2">
        <div className="flex items-center gap-1 flex-wrap">
          {QUICK_CHANNELS.map((ch) => {
            const active = drawer.roomId === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() =>
                  openCommsDrawer({
                    roomId: ch.id,
                    roomKind: "channel",
                    title: ch.label,
                    subtitle: `${activeSystemName} squadron dispatch`,
                  })
                }
                className={`px-2 py-0.5 text-micro border cursor-pointer transition-colors ${
                  active
                    ? "border-accent/65 bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-panel text-ink-secondary hover:text-ink"
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 text-micro uppercase text-ink-tertiary">
            <Users className="w-3 h-3 text-status-complete" />
            <span>Online ({presenceIndex.onlinePilots.length})</span>
          </span>
          {presenceIndex.onlinePilots.slice(0, 5).map((p) => (
            <CommanderChip key={p.userId} pilot={p} compact />
          ))}
          {presenceIndex.onlinePilots.length === 0 && (
            <span className="text-micro text-ink-tertiary">
              No remote squadron beacons active
            </span>
          )}
        </div>
      </div>

      {/* Messages body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-2.5 bg-surface-canvas/60">
        {localOnlyMode ? (
          <div className="p-3 border border-hairline bg-surface-panel text-caption text-ink-secondary space-y-1">
            <div className="font-semibold text-ink">Local-Only Mode Active</div>
            <p className="text-micro">
              Cloud squadron comms and presence are paused while Local-Only Mode is
              enabled in Settings.
            </p>
          </div>
        ) : !approved ? (
          <div className="p-3 border border-hairline bg-surface-panel text-caption text-ink-secondary space-y-1">
            <div className="font-semibold text-ink">Squadron Sign-In Required</div>
            <p className="text-micro">
              Sign in with an approved YTEC account to send and read encrypted
              squadron threads.
            </p>
          </div>
        ) : (
          <>
            {errMsg && (
              <div
                role="alert"
                className="p-2 border border-status-critical/60 bg-status-critical/10 text-micro text-status-warning"
              >
                {errMsg}
              </div>
            )}
            {!loading && messages.length === 0 && (
              <div className="p-4 border border-dashed border-hairline text-center text-micro text-ink-tertiary">
                No dispatches in {roomTitle} yet. Drop a status note or use a quick
                tactical ack below.
              </div>
            )}
            {messages.map((msg) => {
              const { cleanText, jumpView } = extractJumpTag(msg.text || "");
              return (
                <div
                  key={msg.id}
                  className="p-2.5 border border-hairline bg-surface-panel space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <CommanderChip
                      userId={msg.senderId}
                      cmdrName={msg.senderCmdr}
                      compact
                    />
                    <span className="text-micro text-ink-tertiary tabular-nums">
                      {formatTime(msg.createdAt)}
                    </span>
                  </div>
                  <div className="text-caption text-ink whitespace-pre-wrap break-words leading-relaxed">
                    {cleanText}
                  </div>
                  {jumpView && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView(jumpView);
                        closeCommsDrawer();
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 border border-accent/55 bg-accent/15 text-micro uppercase text-accent-hi hover:bg-accent/25 cursor-pointer"
                    >
                      <ArrowUpRight className="w-3 h-3" />
                      <span>Open {labelForJumpView(jumpView, activeSystemName)}</span>
                    </button>
                  )}
                </div>
              );
            })}
            <div ref={endRef} />
          </>
        )}
      </div>

      {/* Composer */}
      {!localOnlyMode && approved && (
        <div className="p-3 border-t border-hairline bg-surface-elevated space-y-2">
          <div className="flex items-center justify-between gap-1 flex-wrap">
            <div className="flex items-center gap-1">
              {TACTICAL_ACKS.map((ack) => (
                <button
                  key={ack}
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend(ack)}
                  className="px-2 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 cursor-pointer disabled:opacity-40"
                >
                  {ack}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={injectLiveContext}
              title="Prefix message with your live system, ship, and cargo hold"
              className="inline-flex items-center gap-1 px-2 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Radio className="w-3 h-3 text-accent-hi" />
              <span>Attach Flight</span>
            </button>
          </div>
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={`Message ${roomTitle} (Enter to send)...`}
              className="flex-1 px-2.5 py-1.5 bg-surface-canvas border border-hairline text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent/70 resize-none"
            />
            <button
              type="button"
              disabled={sending || !draft.trim()}
              onClick={() => void handleSend()}
              aria-label="Send message"
              className="px-3 py-2 border border-accent/65 bg-accent/20 text-accent-hi hover:bg-accent/30 disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
