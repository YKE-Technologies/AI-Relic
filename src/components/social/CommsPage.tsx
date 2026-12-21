import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Hammer,
  Hash,
  Headphones,
  KeyRound,
  Lock,
  MessageSquareLock,
  Paperclip,
  RefreshCw,
  Send,
  ShieldCheck,
  Ship,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteCommsMessage,
  getE2eeIdentity,
  listCommsMessages,
  sendChannelMessage,
  sendEncryptedDm,
  setVoiceWingUrl,
  syncGlobalState,
} from "../../lib/ipc";
import { inferDepotBuildType } from "../../lib/trailblazers/planner";
import { extractJumpTag, labelForJumpView } from "../../lib/comms/shareCard";
import type {
  CommsAttachment,
  CommsMessageDto,
  E2eeIdentityInfo,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";

const SQUADRON_CHANNELS = [
  {
    id: "channel:colony-ops",
    name: "colony-ops",
    topic: "HIP 88323 architecture directives, slot priorities & colony milestones",
  },
  {
    id: "channel:hauling-dispatch",
    name: "hauling-dispatch",
    topic: "Active depot shortage calls, wing hauling loops & delivery coordination",
  },
  {
    id: "channel:carrier-traffic",
    name: "carrier-traffic",
    topic: "Fleet Carrier jump slots, parking orbits & tritium staging",
  },
] as const;

type PickerMode = "none" | "body" | "depot" | "carrier";

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function CommsPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const authStatus = useAppStore((s) => s.authStatus);
  const activeCommsRoomId = useAppStore((s) => s.activeCommsRoomId);
  const activeCommsPeerId = useAppStore((s) => s.activeCommsPeerId);
  const commsRealtimeNonce = useAppStore((s) => s.commsRealtimeNonce);
  const setActiveCommsRoom = useAppStore((s) => s.setActiveCommsRoom);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);

  const profile = snapshot?.activeProfile ?? null;
  const roster = snapshot?.roster ?? [];
  const bodies = snapshot?.bodies ?? [];
  const depots = useMemo(
    () => (snapshot?.depots ?? []).filter((d) => !d.complete && !d.failed),
    [snapshot?.depots]
  );
  const carriers = snapshot?.carriers ?? [];

  const [identity, setIdentity] = useState<E2eeIdentityInfo | null>(null);
  const [messages, setMessages] = useState<CommsMessageDto[]>([]);
  const [safetyNumber, setSafetyNumber] = useState<string | null>(null);
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const [voiceDraft, setVoiceDraft] = useState("");
  const [editingVoice, setEditingVoice] = useState(false);
  const [showKeyDetails, setShowKeyDetails] = useState(false);

  const [draft, setDraft] = useState("");
  const [pickerMode, setPickerMode] = useState<PickerMode>("none");
  const [stagedAttachment, setStagedAttachment] = useState<CommsAttachment | null>(
    null
  );
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);

  const myUserId = profile?.userId ?? "local:default";

  const activeChannel = useMemo(
    () => SQUADRON_CHANNELS.find((c) => c.id === activeCommsRoomId) ?? null,
    [activeCommsRoomId]
  );

  const activeDepotThread = useMemo(() => {
    if (!activeCommsRoomId.startsWith("depot:")) return null;
    const mid = Number(activeCommsRoomId.slice("depot:".length));
    return (snapshot?.depots ?? []).find((d) => d.marketId === mid) ?? null;
  }, [activeCommsRoomId, snapshot?.depots]);

  const isDmRoom = activeCommsRoomId.startsWith("dm:");

  const activeDmPeer = useMemo(() => {
    if (!isDmRoom) return null;
    const targetId = activeCommsPeerId ?? myUserId;
    if (targetId === myUserId && profile) {
      return {
        ...profile,
        encryptionPubkey: identity?.publicKeyB64 ?? profile.encryptionPubkey,
      };
    }
    return roster.find((m) => m.userId === targetId) ?? null;
  }, [isDmRoom, activeCommsPeerId, myUserId, profile, roster, identity]);

  const loadRoom = useCallback(async () => {
    setErr(null);
    try {
      const peerPub = isDmRoom ? activeDmPeer?.encryptionPubkey ?? null : null;
      const bundle = await listCommsMessages(activeCommsRoomId, peerPub);
      setMessages(bundle.messages);
      setSafetyNumber(bundle.safetyNumber);
      setVoiceUrl(bundle.voiceWingUrl);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [activeCommsRoomId, isDmRoom, activeDmPeer?.encryptionPubkey]);

  useEffect(() => {
    void getE2eeIdentity()
      .then((info) => setIdentity(info))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void loadRoom();
  }, [loadRoom, commsRealtimeNonce]);

  // Lightweight background refresh while Comms is open so new dispatches appear automatically
  useEffect(() => {
    if (!authStatus?.ytec.signedIn || !authStatus.ytec.approved) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadRoom();
      }
    }, 8_000);
    return () => window.clearInterval(id);
  }, [authStatus?.ytec.signedIn, authStatus?.ytec.approved, loadRoom]);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [messages.length, activeCommsRoomId]);

  const handleSync = async () => {
    setSyncing(true);
    setErr(null);
    try {
      if (authStatus?.ytec.signedIn && authStatus.ytec.approved) {
        await syncGlobalState();
        await refreshJournalStatus();
      }
      await loadRoom();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  const handleSend = async () => {
    const text = draft.trim();
    if ((!text && !stagedAttachment) || sending) return;
    setSending(true);
    setErr(null);
    try {
      if (isDmRoom) {
        if (!activeDmPeer) {
          throw new Error("Select a YTEC commander to start an encrypted DM.");
        }
        const peerPub =
          activeDmPeer.userId === myUserId
            ? identity?.publicKeyB64 ?? activeDmPeer.encryptionPubkey
            : activeDmPeer.encryptionPubkey;
        if (!peerPub) {
          throw new Error(
            `${activeDmPeer.cmdrName} has not published an X25519 key yet. Ask them to open Social -> Comms once to initialize E2EE.`
          );
        }
        const sent = await sendEncryptedDm(
          activeDmPeer.userId,
          peerPub,
          text || "(Telemetry card)",
          stagedAttachment
        );
        setMessages((prev) => [...prev, sent]);
      } else {
        const roomKind = activeCommsRoomId.startsWith("depot:")
          ? "depot"
          : "channel";
        const sent = await sendChannelMessage(
          activeCommsRoomId,
          roomKind,
          text,
          stagedAttachment
        );
        setMessages((prev) => [...prev, sent]);
      }
      setDraft("");
      setStagedAttachment(null);
      setPickerMode("none");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteCommsMessage(id);
      setMessages((prev) => prev.filter((m) => m.id !== id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSaveVoiceUrl = async () => {
    setErr(null);
    try {
      const saved = await setVoiceWingUrl(voiceDraft.trim() || null);
      setVoiceUrl(saved);
      setEditingVoice(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const openAttachmentTarget = (att: CommsAttachment) => {
    if (att.kind === "body") {
      setSelectedBodyId(att.bodyId);
      setActiveView("map3d");
      requestCameraFocus("selected_body", att.bodyId);
    } else if (att.kind === "depot") {
      setActiveView("construction");
    } else if (att.kind === "carrier") {
      setActiveView("carriers");
    }
  };

  const selfDmRoomId = `dm:${myUserId}__${myUserId}`;
  const colleagues = roster.filter((m) => m.userId !== myUserId);
  const physicalBodies = useMemo(
    () => bodies.filter((b) => b.bodyType !== "Barycentre"),
    [bodies]
  );

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* Left Comms Room Sidebar */}
      <aside className="w-60 bg-[#0E1016] border-r border-[#242936] flex flex-col shrink-0 overflow-y-auto select-none">
        {/* Squadron Channels */}
        <div className="p-3 border-b border-[#242936]/80 space-y-1">
          <div className="px-1.5 pb-1 text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#5A6275]">
            YTEC Channels
          </div>
          {SQUADRON_CHANNELS.map((ch) => {
            const active = activeCommsRoomId === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveCommsRoom(ch.id, null)}
                className={`w-full px-2 py-1.5 text-left text-xs font-mono-tabular flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? "bg-[#3B9EFF]/15 text-[#EDF2FA] border border-[#3B9EFF]/40"
                    : "text-[#8B93A7] hover:bg-[#161922] hover:text-[#E6E8EE] border border-transparent"
                }`}
              >
                <Hash className="w-3.5 h-3.5 text-[#6CC6FF] shrink-0" />
                <span className="truncate">{ch.name}</span>
              </button>
            );
          })}
        </div>

        {/* Active Depot Threads */}
        <div className="p-3 border-b border-[#242936]/80 space-y-1">
          <div className="px-1.5 pb-1 text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#5A6275] flex items-center justify-between">
            <span>Depot Threads</span>
            <span>{depots.length}</span>
          </div>
          {depots.length === 0 ? (
            <div className="px-2 py-1 text-[10px] font-mono-tabular text-[#5A6275]">
              No active HIP 88323 depots
            </div>
          ) : (
            depots.map((d) => {
              const roomId = `depot:${d.marketId}`;
              const active = activeCommsRoomId === roomId;
              const shortName = d.stationName
                .replace(/^Orbital Construction Site:\s*/i, "")
                .replace(/^Planetary Construction Site:\s*/i, "");
              return (
                <button
                  key={d.marketId}
                  type="button"
                  onClick={() => setActiveCommsRoom(roomId, null)}
                  title={`${d.stationName} (${(d.progress * 100).toFixed(1)}%)`}
                  className={`w-full px-2 py-1.5 text-left text-[11px] font-mono-tabular flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? "bg-[#D99B38]/15 text-[#EDF2FA] border border-[#D99B38]/45"
                      : "text-[#8B93A7] hover:bg-[#161922] hover:text-[#E6E8EE] border border-transparent"
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Hammer className="w-3 h-3 text-[#D99B38] shrink-0" />
                    <span className="truncate">{shortName}</span>
                  </span>
                  <span className="text-[9px] text-[#D99B38] shrink-0">
                    {Math.round(d.progress * 100)}%
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* End-to-End Encrypted Direct Messages */}
        <div className="p-3 space-y-1 flex-1">
          <div className="px-1.5 pb-1 text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#4FB39A] flex items-center gap-1.5">
            <Lock className="w-3 h-3" />
            <span>Encrypted DMs</span>
          </div>

          {/* Personal Encrypted Log */}
          <button
            type="button"
            onClick={() => setActiveCommsRoom(selfDmRoomId, myUserId)}
            className={`w-full px-2 py-1.5 text-left text-[11px] font-mono-tabular flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              activeCommsRoomId === selfDmRoomId
                ? "bg-[#4FB39A]/15 text-[#EDF2FA] border border-[#4FB39A]/45"
                : "text-[#8B93A7] hover:bg-[#161922] hover:text-[#E6E8EE] border border-transparent"
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <MessageSquareLock className="w-3 h-3 text-[#4FB39A] shrink-0" />
              <span className="truncate">Personal Log</span>
            </span>
          </button>

          {colleagues.map((member) => {
            const pair = [myUserId, member.userId].sort();
            const roomId = `dm:${pair[0]}__${pair[1]}`;
            const active = activeCommsRoomId === roomId;
            const hasKey = Boolean(member.encryptionPubkey);
            return (
              <button
                key={member.userId}
                type="button"
                onClick={() => setActiveCommsRoom(roomId, member.userId)}
                className={`w-full px-2 py-1.5 text-left text-[11px] font-mono-tabular flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? "bg-[#4FB39A]/15 text-[#EDF2FA] border border-[#4FB39A]/45"
                    : "text-[#8B93A7] hover:bg-[#161922] hover:text-[#E6E8EE] border border-transparent"
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Lock
                    className={`w-3 h-3 shrink-0 ${
                      hasKey ? "text-[#4FB39A]" : "text-[#5A6275]"
                    }`}
                  />
                  <span className="truncate">
                    {member.handle ? `@${member.handle}` : member.cmdrName}
                  </span>
                </span>
                <span
                  className={`text-[8px] px-1 border shrink-0 ${
                    hasKey
                      ? "border-[#4FB39A]/40 text-[#4FB39A]"
                      : "border-[#242936] text-[#5A6275]"
                  }`}
                >
                  {hasKey ? "E2EE" : "NO KEY"}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Comms Pane */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Room Header */}
        <div className="px-4 py-2.5 border-b border-[#242936] bg-[#101218]/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
              {isDmRoom ? (
                <MessageSquareLock className="w-4 h-4 text-[#4FB39A] shrink-0" />
              ) : activeDepotThread ? (
                <Hammer className="w-4 h-4 text-[#D99B38] shrink-0" />
              ) : (
                <Hash className="w-4 h-4 text-[#6CC6FF] shrink-0" />
              )}
              <span className="truncate">
                {activeChannel
                  ? `#${activeChannel.name}`
                  : activeDepotThread
                    ? activeDepotThread.stationName
                    : activeDmPeer
                      ? activeDmPeer.userId === myUserId
                        ? "Personal Log"
                        : `DM · CMDR ${activeDmPeer.cmdrName}`
                      : activeCommsRoomId}
              </span>
            </div>
            <div className="text-[10px] font-mono-tabular text-[#8B93A7] truncate mt-0.5">
              {activeChannel
                ? activeChannel.topic
                : activeDepotThread
                  ? `Dedicated HIP 88323 construction ops thread · ${inferDepotBuildType(activeDepotThread, catalog).buildType}`
                  : activeDmPeer?.userId === myUserId
                    ? "Private encrypted notes · visible only on your device"
                    : "End-to-end encrypted direct channel"}
            </div>
          </div>

          <div className="flex items-center gap-1.5 font-mono-tabular text-[10px] shrink-0">
            {isDmRoom && (
              <button
                type="button"
                onClick={() => setShowKeyDetails((v) => !v)}
                title="Inspect end-to-end encryption safety number"
                className={`px-2 py-1 border inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                  showKeyDetails
                    ? "border-[#4FB39A]/60 bg-[#4FB39A]/15 text-[#4FB39A]"
                    : "border-[#242936] bg-[#090A0D] text-[#4FB39A] hover:border-[#4FB39A]/50"
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                <span>Encrypted</span>
              </button>
            )}
            {voiceUrl ? (
              <a
                href={voiceUrl}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 border border-[#3B9EFF]/50 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Headphones className="w-3 h-3" />
                <span>Discord Voice Wing</span>
              </a>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setVoiceDraft(voiceUrl ?? "");
                setEditingVoice((v) => !v);
              }}
              title="Set YTEC Discord Voice Wing invite or channel link"
              className="px-2 py-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Headphones className="w-3 h-3" />
              <span>{voiceUrl ? "Edit Link" : "Link Voice Wing"}</span>
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="px-2.5 py-1 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF]/60 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Inline Voice Wing Link Config */}
        {editingVoice && (
          <div className="px-4 py-2 border-b border-[#242936] bg-[#0D0F14] flex flex-wrap items-center gap-2 font-mono-tabular text-[11px] shrink-0">
            <input
              type="text"
              value={voiceDraft}
              onChange={(e) => setVoiceDraft(e.target.value)}
              placeholder="discord:// or https://discord.gg/... or https://discord.com/channels/..."
              className="flex-1 min-w-[220px] bg-[#090A0D] border border-[#242936] px-2.5 py-1 text-[#E6E8EE] placeholder:text-[#5A6275]"
            />
            <button
              type="button"
              onClick={() => void handleSaveVoiceUrl()}
              className="px-2.5 py-1 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] text-[10px] uppercase cursor-pointer"
            >
              Save Voice Link
            </button>
            <button
              type="button"
              onClick={() => setEditingVoice(false)}
              className="px-2 py-1 border border-[#242936] text-[#8B93A7] text-[10px] uppercase cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Live Context Telemetry Banner: Depot Status OR E2EE Safety Number */}
        {activeDepotThread && (
          <div className="px-4 py-2 border-b border-[#D99B38]/35 bg-[#D99B38]/8 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[11px] shrink-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[#F5C97B] font-semibold">
                {(activeDepotThread.progress * 100).toFixed(1)}% COMPLETE
              </span>
              <span className="text-[#8B93A7]">
                {activeDepotThread.resources
                  .reduce((s, r) => s + Math.max(0, r.required - r.provided), 0)
                  .toLocaleString()}{" "}
                t remaining
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              {activeDepotThread.bodyId != null && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBodyId(activeDepotThread.bodyId!);
                    setActiveView("map3d");
                    requestCameraFocus("selected_body", activeDepotThread.bodyId!);
                  }}
                  className="px-2 py-0.5 border border-[#3B9EFF]/50 bg-[#3B9EFF]/10 text-[#6CC6FF] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Focus Map</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveView("construction")}
                className="px-2 py-0.5 border border-[#D99B38]/50 bg-[#D99B38]/15 text-[#F5C97B] cursor-pointer"
              >
                Open Hauling
              </button>
            </div>
          </div>
        )}

        {isDmRoom && showKeyDetails && (
          <div className="px-4 py-2 border-b border-[#4FB39A]/35 bg-[#4FB39A]/8 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] shrink-0">
            <div className="flex items-center gap-2 text-[#4FB39A]">
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>
                End-to-End Encrypted · Device key:{" "}
                <span className="text-[#E6E8EE]">
                  {identity?.fingerprint ?? "initializing"}
                </span>
              </span>
            </div>
            {safetyNumber && (
              <div className="text-[#E6E8EE]">
                SAFETY NUMBER:{" "}
                <span className="text-[#4FB39A] font-semibold tracking-wider">
                  {safetyNumber}
                </span>
              </div>
            )}
          </div>
        )}

        {err && (
          <div className="mx-4 mt-3 p-2.5 border border-[#D93848]/60 bg-[#D93848]/10 text-xs font-mono-tabular text-[#FFD4D8] shrink-0">
            {err}
          </div>
        )}

        {/* Message Stream */}
        <div
          ref={feedRef}
          className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5"
        >
          {messages.length === 0 ? (
            <div className="bg-[#101218] border border-[#242936] p-5 font-mono-tabular space-y-1.5">
              <div className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
                {isDmRoom
                  ? activeDmPeer?.userId === myUserId
                    ? "Personal Log Ready"
                    : "Encrypted Channel Ready"
                  : "No Dispatches Logged Yet"}
              </div>
              <p className="text-xs font-sans text-[#8B93A7] leading-relaxed max-w-xl">
                {isDmRoom
                  ? "Messages here are encrypted on your device before leaving the app."
                  : "Post colony updates or use the Pin Body, Pin Depot, and Pin Carrier buttons below to drop clickable HIP 88323 telemetry cards right into the feed."}
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isMine = m.senderId === myUserId;
              return (
                <div
                  key={m.id}
                  className={`group p-3 border font-mono-tabular ${
                    m.encrypted
                      ? "bg-[#0F1415] border-[#4FB39A]/30"
                      : "bg-[#101218] border-[#242936]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[#EDF2FA] font-semibold truncate">
                        CMDR {m.senderCmdr}
                      </span>
                      {m.senderHandle && (
                        <span className="text-[#6CC6FF]">
                          @{m.senderHandle}
                        </span>
                      )}
                      {m.encrypted && (
                        <span className="inline-flex items-center gap-0.5 px-1 border border-[#4FB39A]/40 text-[#4FB39A] text-[9px]">
                          <Lock className="w-2.5 h-2.5" />
                          <span>E2EE</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[#5A6275] shrink-0">
                      <span>{formatShortTime(m.createdAt)}</span>
                      {isMine && (
                        <button
                          type="button"
                          title="Delete message"
                          onClick={() => void handleDelete(m.id)}
                          className="opacity-0 group-hover:opacity-100 text-[#8B93A7] hover:text-[#F04E5E] transition-opacity cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {m.text && (() => {
                    const { cleanText, jumpView } = extractJumpTag(m.text);
                    return (
                      <div className="mt-1.5 space-y-2">
                        <div
                          className={`text-xs font-sans leading-relaxed whitespace-pre-wrap ${
                            m.decryptionFailed ? "text-[#F04E5E] italic" : "text-[#D4DAE6]"
                          }`}
                        >
                          {cleanText}
                        </div>
                        {jumpView && (
                          <button
                            type="button"
                            onClick={() => setActiveView(jumpView)}
                            className="px-2.5 py-1 border border-[#3B9EFF]/55 bg-[#3B9EFF]/12 text-[10px] font-mono-tabular uppercase text-[#6CC6FF] hover:bg-[#3B9EFF]/25 cursor-pointer"
                          >
                            Open {labelForJumpView(jumpView)} →
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {m.attachment && (
                    <button
                      type="button"
                      onClick={() => openAttachmentTarget(m.attachment!)}
                      className="mt-2 px-2.5 py-1.5 bg-[#090A0D] border border-[#32394B] hover:border-[#3B9EFF] text-left inline-flex items-center gap-2 text-[11px] font-mono-tabular cursor-pointer"
                    >
                      {m.attachment.kind === "body" && (
                        <>
                          <Crosshair className="w-3.5 h-3.5 text-[#6CC6FF] shrink-0" />
                          <span className="text-[#EDF2FA]">
                            {m.attachment.name}
                          </span>
                          {m.attachment.subType && (
                            <span className="text-[#8B93A7]">
                              · {m.attachment.subType}
                            </span>
                          )}
                        </>
                      )}
                      {m.attachment.kind === "depot" && (
                        <>
                          <Hammer className="w-3.5 h-3.5 text-[#D99B38] shrink-0" />
                          <span className="text-[#EDF2FA]">
                            {m.attachment.stationName}
                          </span>
                          <span className="text-[#D99B38]">
                            · {(m.attachment.progress * 100).toFixed(1)}%
                          </span>
                          {m.attachment.topShortage && (
                            <span className="text-[#8B93A7]">
                              · {m.attachment.topShortage}
                            </span>
                          )}
                        </>
                      )}
                      {m.attachment.kind === "carrier" && (
                        <>
                          <Ship className="w-3.5 h-3.5 text-[#3B9EFF] shrink-0" />
                          <span className="text-[#EDF2FA]">
                            {m.attachment.callsign}
                            {m.attachment.name ? ` // ${m.attachment.name}` : ""}
                          </span>
                          {m.attachment.parkedBody && (
                            <span className="text-[#6CC6FF]">
                              · @ {m.attachment.parkedBody}
                            </span>
                          )}
                        </>
                      )}
                      {m.attachment.kind === "screenshot" && (
                        <div className="flex flex-col gap-1.5 text-left">
                          <img
                            src={m.attachment.dataUrl}
                            alt={m.attachment.fileName}
                            className="max-w-[280px] max-h-[160px] object-cover border border-[#242936]"
                          />
                          <span className="text-[10px] text-[#4FB39A]">
                            {m.attachment.bodyName ?? m.attachment.systemName ?? "HIP 88323"}
                            {m.attachment.latitudeDeg != null && m.attachment.longitudeDeg != null
                              ? ` (${m.attachment.latitudeDeg.toFixed(1)}°, ${m.attachment.longitudeDeg.toFixed(1)}°)`
                              : ""}
                          </span>
                        </div>
                      )}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Composer + Telemetry Card Attachment Bar */}
        <div className="border-t border-[#242936] bg-[#101218] p-3 space-y-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[#5A6275] inline-flex items-center gap-1">
                <Paperclip className="w-3 h-3" />
                <span>Attach Telemetry:</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setPickerMode(pickerMode === "body" ? "none" : "body")
                }
                className={`px-2 py-0.5 border cursor-pointer ${
                  pickerMode === "body"
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/15 text-[#6CC6FF]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                + Body
              </button>
              <button
                type="button"
                disabled={depots.length === 0}
                onClick={() =>
                  setPickerMode(pickerMode === "depot" ? "none" : "depot")
                }
                className={`px-2 py-0.5 border cursor-pointer disabled:opacity-40 ${
                  pickerMode === "depot"
                    ? "border-[#D99B38] bg-[#D99B38]/15 text-[#F5C97B]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                + Depot ({depots.length})
              </button>
              <button
                type="button"
                disabled={carriers.length === 0}
                onClick={() =>
                  setPickerMode(pickerMode === "carrier" ? "none" : "carrier")
                }
                className={`px-2 py-0.5 border cursor-pointer disabled:opacity-40 ${
                  pickerMode === "carrier"
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/15 text-[#6CC6FF]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                + Carrier ({carriers.length})
              </button>
            </div>

            {stagedAttachment && (
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF]">
                <span>
                  Pinned:{" "}
                  {stagedAttachment.kind === "body"
                    ? stagedAttachment.name
                    : stagedAttachment.kind === "depot"
                      ? stagedAttachment.stationName
                      : stagedAttachment.kind === "carrier"
                        ? stagedAttachment.callsign
                        : stagedAttachment.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => setStagedAttachment(null)}
                  className="hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          {pickerMode !== "none" && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 bg-[#090A0D] border border-[#242936] font-mono-tabular text-[10px]">
              {pickerMode === "body" &&
                physicalBodies.map((b) => (
                  <button
                    key={b.bodyId}
                    type="button"
                    onClick={() => {
                      setStagedAttachment({
                        kind: "body",
                        bodyId: b.bodyId,
                        name: b.name,
                        subType: b.subType ?? b.bodyType,
                      });
                      setPickerMode("none");
                    }}
                    className="px-2 py-0.5 border border-[#242936] bg-[#101218] text-[#E6E8EE] hover:border-[#3B9EFF] cursor-pointer"
                  >
                    {b.name.replace(/^HIP 88323\s*/i, "")}
                  </button>
                ))}
              {pickerMode === "depot" &&
                depots.map((d) => {
                  const top = [...d.resources]
                    .map((r) => ({
                      name: r.name,
                      rem: Math.max(0, r.required - r.provided),
                    }))
                    .filter((r) => r.rem > 0)
                    .sort((a, b) => b.rem - a.rem)[0];
                  return (
                    <button
                      key={d.marketId}
                      type="button"
                      onClick={() => {
                        setStagedAttachment({
                          kind: "depot",
                          marketId: d.marketId,
                          stationName: d.stationName,
                          progress: d.progress,
                          topShortage: top
                            ? `${top.name} ${top.rem.toLocaleString()} t`
                            : undefined,
                        });
                        setPickerMode("none");
                      }}
                      className="px-2 py-0.5 border border-[#242936] bg-[#101218] text-[#F5C97B] hover:border-[#D99B38] cursor-pointer"
                    >
                      {d.stationName} ({Math.round(d.progress * 100)}%)
                    </button>
                  );
                })}
              {pickerMode === "carrier" &&
                carriers.map((c) => {
                  const parked = bodies.find((b) => b.bodyId === c.parkedBodyId);
                  return (
                    <button
                      key={c.marketId}
                      type="button"
                      onClick={() => {
                        setStagedAttachment({
                          kind: "carrier",
                          marketId: c.marketId,
                          callsign: c.callsign,
                          name: c.name,
                          parkedBody: parked
                            ? parked.name.replace(/^HIP 88323\s*/i, "")
                            : c.currentSystem ?? undefined,
                        });
                        setPickerMode("none");
                      }}
                      className="px-2 py-0.5 border border-[#242936] bg-[#101218] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      {c.callsign} {c.name ? `// ${c.name}` : ""}
                    </button>
                  );
                })}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={draft}
              disabled={sending}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                isDmRoom
                  ? activeDmPeer?.userId === myUserId
                    ? "Write a private note..."
                    : "Write an encrypted message..."
                  : activeDepotThread
                    ? `Coordinate hauling for ${activeDepotThread.stationName}...`
                    : `Dispatch to #${activeChannel?.name ?? "colony-ops"}...`
              }
              className="flex-1 bg-[#090A0D] border border-[#242936] px-3 py-2 text-xs font-mono-tabular text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
            />
            <button
              type="submit"
              disabled={sending || (!draft.trim() && !stagedAttachment)}
              className={`px-3.5 py-2 border text-xs font-mono-tabular uppercase inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                isDmRoom
                  ? "border-[#4FB39A]/60 bg-[#4FB39A]/15 text-[#4FB39A] hover:bg-[#4FB39A]/25"
                  : "border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25"
              }`}
            >
              {isDmRoom ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
