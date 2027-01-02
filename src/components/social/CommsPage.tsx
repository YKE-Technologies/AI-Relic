import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommsMessageTranslator } from "./CommsMessageTranslator";
import {
  AlertTriangle,
  BarChart2,
  Check,
  Crosshair,
  Flame,
  Hammer,
  Hash,
  Headphones,
  HeadphoneOff,
  KeyRound,
  Lock,
  MessageSquareLock,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Navigation,
  Package,
  Paperclip,
  PhoneOff,
  Pin,
  Plus,
  Radio,
  RefreshCw,
  Reply,
  Rocket,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Ship,
  Star,
  ThumbsUp,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  backupE2eeIdentity,
  deleteCommsMessage,
  getE2eeIdentity,
  getE2eeKeyBackupStatus,
  getRealtimeAuthTicket,
  getVoiceIceServers,
  listCommsMessages,
  listCommsReactions,
  restoreE2eeIdentity,
  retryCommsOutbox,
  rotateSquadronChannelKey,
  sendChannelMessage,
  sendEncryptedDm,
  setVoiceWingUrl,
  syncCommsDelta,
  syncGlobalState,
  toggleCommsReaction,
} from "../../lib/ipc";
import {
  emitTypingIndicator,
  publishGatewayVoicePresence,
} from "../../lib/comms/realtime";
import { computeJitteredDelayMs } from "../../lib/comms/networkEtiquette";
import { inferDepotBuildType } from "../../lib/trailblazers/planner";
import { extractJumpTag, labelForJumpView } from "../../lib/comms/shareCard";
import {
  VoiceWingClient,
  type VoiceWingSnapshot,
} from "../../lib/comms/voiceWing";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import type {
  CommsAttachment,
  CommsMessageDto,
  CommsReactionDto,
  CommsReactionKey,
  E2eeIdentityInfo,
  E2eeKeyBackupStatus,
} from "../../lib/types";
import { hasYtecCapability } from "../../lib/auth/roles";
import { useAppStore } from "../../store/appStore";

function buildSquadronChannels(systemName: string) {
  return [
    {
      id: "channel:colony-ops",
      name: "colony-ops",
      topic: `${systemName} architecture directives, slot priorities & colony milestones`,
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
}

type PickerMode = "none" | "body" | "depot" | "carrier" | "poll";
type ForumFilter = "all" | "polls" | "beacons" | "telemetry" | "pinned";

const SQUADRON_VOICE_ROOM_ID = "squadron-voice-wing";
const MESSAGE_GROUP_WINDOW_MS = 5 * 60 * 1000;

const TACTICAL_REACTIONS: ReadonlyArray<{
  key: CommsReactionKey;
  label: string;
  Icon: typeof Check;
}> = [
  { key: "ack", label: "Acknowledged", Icon: Check },
  { key: "salute", label: "Salute (o7)", Icon: Shield },
  { key: "hauling", label: "Hauling / En Route", Icon: Package },
  { key: "boost", label: "Launch / Full Send", Icon: Rocket },
  { key: "alert", label: "Priority / Hot", Icon: Flame },
  { key: "star", label: "Highlight", Icon: Star },
  { key: "thumbs_up", label: "Agree", Icon: ThumbsUp },
  { key: "caution", label: "Heads Up", Icon: AlertTriangle },
];
const VOTE_CONTROL_RE = /^\[VOTE:([^:\]]+):(\d+)\]$/;

function parseVoteControl(text: string): { pollId: string; optionIdx: number } | null {
  const m = text.trim().match(VOTE_CONTROL_RE);
  if (!m) return null;
  return { pollId: m[1], optionIdx: Number(m[2]) };
}

function StreamVideo({
  stream,
  label,
}: {
  stream: MediaStream;
  label: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);
  return (
    <div className="relative bg-surface-canvas border border-accent/45 overflow-hidden">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className="w-full max-h-56 object-contain bg-black"
      />
      <div className="absolute bottom-1.5 left-1.5 px-2 py-0.5 bg-surface-canvas/85 border border-hairline text-micro font-mono-tabular text-accent-hi">
        {label}
      </div>
    </div>
  );
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function CommsPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const authStatus = useAppStore((s) => s.authStatus);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const activeCommsRoomId = useAppStore((s) => s.activeCommsRoomId);
  const activeCommsPeerId = useAppStore((s) => s.activeCommsPeerId);
  const commsUnreadByRoom = useAppStore((s) => s.commsUnreadByRoom);
  const commsRealtimeNonce = useAppStore((s) => s.commsRealtimeNonce);
  const realtimeStatus = useAppStore((s) => s.realtimeStatus);
  const onlinePresenceByUserId = useAppStore((s) => s.onlinePresenceByUserId);
  const typingByRoom = useAppStore((s) => s.typingByRoom);
  const setActiveCommsRoom = useAppStore((s) => s.setActiveCommsRoom);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);

  const profile = snapshot?.activeProfile ?? null;
  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const SQUADRON_CHANNELS = useMemo(
    () => buildSquadronChannels(activeSystemName),
    [activeSystemName]
  );
  const myUserId = profile?.userId ?? "local:default";
  const roster = snapshot?.roster ?? [];
  const bodies = snapshot?.bodies ?? [];
  const depots = useMemo(
    () => (snapshot?.depots ?? []).filter((d) => !d.complete && !d.failed),
    [snapshot?.depots]
  );
  const carriers = snapshot?.carriers ?? [];

  const [identity, setIdentity] = useState<E2eeIdentityInfo | null>(null);
  const [identityLoadErr, setIdentityLoadErr] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<E2eeKeyBackupStatus | null>(null);
  const [vaultMode, setVaultMode] = useState<"closed" | "backup" | "restore">("closed");
  const [vaultPassphrase, setVaultPassphrase] = useState("");
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);
  const [messages, setMessages] = useState<CommsMessageDto[]>([]);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [retryingOutbox, setRetryingOutbox] = useState(false);
  const [safetyNumber, setSafetyNumber] = useState<string | null>(null);
  const [channelKeyEpoch, setChannelKeyEpoch] = useState<number | null>(null);
  const [channelKeyFp, setChannelKeyFp] = useState<string | null>(null);
  const [rotatingChannelKey, setRotatingChannelKey] = useState(false);
  const [voiceUrl, setVoiceUrl] = useState<string | null>(null);
  const [voiceDraft, setVoiceDraft] = useState("");
  const [editingVoice, setEditingVoice] = useState(false);
  const [showKeyDetails, setShowKeyDetails] = useState(false);
  const [pttEnabled, setPttEnabled] = useState(false);
  const [pttHolding, setPttHolding] = useState(false);

  // Stage A Native Built-In P2P WebRTC Voice Wing (Plan 13)
  const [voiceSnap, setVoiceSnap] = useState<VoiceWingSnapshot>({
    status: "disconnected",
    error: null,
    micMuted: false,
    deafened: false,
    radioFilter: false,
    screenSharing: false,
    localScreenStream: null,
    remoteScreens: [],
    peers: [],
  });
  const [micConsentOpen, setMicConsentOpen] = useState(false);
  const voiceClientRef = useRef<VoiceWingClient | null>(null);

  // Chat ergonomics + Forum mode: filter, polls, wing beacons, reply quoting, pinned messages, tactical acks
  const [searchQuery, setSearchQuery] = useState("");
  const [forumFilter, setForumFilter] = useState<ForumFilter>("all");
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptionsRaw, setPollOptionsRaw] = useState("A 2 Mining T1, A 2 a Coriolis, C 2 Shipyard");
  const [pollVotes, setPollVotes] = useState<Record<string, Record<string, number>>>(() => {
    try {
      return JSON.parse(
        window.localStorage.getItem("airelic.comms.pollVotes.v1") ?? "{}"
      ) as Record<string, Record<string, number>>;
    } catch {
      return {};
    }
  });
  const [replyTo, setReplyTo] = useState<CommsMessageDto | null>(null);
  const [pinnedIds, setPinnedIds] = useState<Record<string, string[]>>(() => {
    try {
      return JSON.parse(
        window.localStorage.getItem("airelic.comms.pins.v1") ?? "{}"
      ) as Record<string, string[]>;
    } catch {
      return {};
    }
  });
  const [reactionsByMsg, setReactionsByMsg] = useState<
    Record<string, CommsReactionDto[]>
  >({});
  const [openReactionPickerMsgId, setOpenReactionPickerMsgId] = useState<string | null>(
    null
  );
  const [openVolumePeerId, setOpenVolumePeerId] = useState<string | null>(null);

  const togglePin = (msgId: string) => {
    setPinnedIds((prev) => {
      const cur = prev[activeCommsRoomId] ?? [];
      const next = cur.includes(msgId)
        ? cur.filter((id) => id !== msgId)
        : [msgId, ...cur];
      const updated = { ...prev, [activeCommsRoomId]: next };
      try {
        window.localStorage.setItem("airelic.comms.pins.v1", JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const castPollVote = async (msgId: string, optionIdx: number) => {
    setPollVotes((prev) => {
      const cur = prev[msgId] ?? {};
      const updated = {
        ...prev,
        [msgId]: { ...cur, [myUserId]: optionIdx },
      };
      try {
        window.localStorage.setItem("airelic.comms.pollVotes.v1", JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
    if (!isDmRoom) {
      try {
        const roomKind = activeDepotThread ? "depot" : "channel";
        const sent = await sendChannelMessage(
          activeCommsRoomId,
          roomKind,
          `[VOTE:${msgId}:${optionIdx}]`,
          null
        );
        setMessages((prev) => [...prev, sent]);
      } catch {
        // optimistic local vote already recorded
      }
    }
  };

  // Separate real forum posts from hidden [VOTE:id:idx] control messages and aggregate multi-user tallies
  const { forumMessages, syncedPollTallies, filterCounts } = useMemo(() => {
    const posts: CommsMessageDto[] = [];
    const tallies: Record<string, Record<string, { idx: number; cmdr: string }>> = {};

    // Seed from optimistic localStorage votes first
    for (const [pid, byUser] of Object.entries(pollVotes)) {
      tallies[pid] = {};
      for (const [uid, idx] of Object.entries(byUser)) {
        tallies[pid][uid] = { idx, cmdr: uid === myUserId ? (profile?.cmdrName ?? "You") : uid };
      }
    }

    // Layer authoritative synced channel messages in chronological order (latest vote per user wins)
    for (const m of messages) {
      const vote = !m.roomId.startsWith("dm:") && !m.decryptionFailed && m.text ? parseVoteControl(m.text) : null;
      if (vote) {
        if (!tallies[vote.pollId]) tallies[vote.pollId] = {};
        tallies[vote.pollId][m.senderId] = { idx: vote.optionIdx, cmdr: m.senderCmdr };
      } else {
        posts.push(m);
      }
    }

    const roomPins = pinnedIds[activeCommsRoomId] ?? [];
    let polls = 0;
    let beacons = 0;
    let telemetry = 0;
    let pinned = 0;
    for (const m of posts) {
      if (m.attachment?.kind === "poll") polls++;
      else if (m.attachment?.kind === "wing_beacon") beacons++;
      else if (m.attachment) telemetry++;
      if (roomPins.includes(m.id)) pinned++;
    }

    return {
      forumMessages: posts,
      syncedPollTallies: tallies,
      filterCounts: { all: posts.length, polls, beacons, telemetry, pinned },
    };
  }, [messages, pollVotes, myUserId, profile?.cmdrName, pinnedIds, activeCommsRoomId]);

  const handleStageWingBeacon = () => {
    const p = snapshot?.pilot;
    const anchor = liveTelemetry?.selfAnchor;
    const loc =
      p?.docked && p.dockedStation
        ? `Docked @ ${p.dockedStation}`
        : anchor?.latLonAlt?.bodyName
          ? `Orbit / Surface @ ${anchor.latLonAlt.bodyName}`
          : p?.currentBodyName
            ? `Near ${p.currentBodyName}`
            : "HIP 88323 Sector";
    setStagedAttachment({
      kind: "wing_beacon",
      cmdrName: p?.cmdrName ?? profile?.cmdrName ?? "YTEC Pilot",
      shipType: p?.shipType ?? "Starship",
      systemName: p?.currentSystem ?? snapshot?.systemName ?? "HIP 88323",
      bodyId: anchor?.latLonAlt?.bodyId ?? p?.currentBodyId ?? null,
      locationLabel: loc,
      cargoSummary: `${p?.cargoCount ?? 0} / ${profile?.shipCargoCapacity ?? 720} t`,
      objective: draft.trim() || "Wing Rally & Colony Hauling Loop",
    });
    setPickerMode("none");
  };

  const handleToggleReaction = async (
    msgId: string,
    reactionKey: CommsReactionKey
  ) => {
    const cmdrLabel = profile?.cmdrName ?? "YTEC Pilot";
    // Optimistic toggle for instant tactile feedback
    setReactionsByMsg((prev) => {
      const cur = prev[msgId] ?? [];
      const exists = cur.some(
        (r) => r.userId === myUserId && r.reactionKey === reactionKey
      );
      const next = exists
        ? cur.filter(
            (r) => !(r.userId === myUserId && r.reactionKey === reactionKey)
          )
        : [
            ...cur,
            {
              messageId: msgId,
              userId: myUserId,
              cmdrName: cmdrLabel,
              reactionKey,
              createdAt: new Date().toISOString(),
            },
          ];
      return { ...prev, [msgId]: next };
    });
    setOpenReactionPickerMsgId(null);
    try {
      const updated = await toggleCommsReaction(msgId, reactionKey);
      setReactionsByMsg((prev) => ({ ...prev, [msgId]: updated }));
    } catch (e) {
      logSilentError("comms:toggleCommsReaction", e);
    }
  };

  useEffect(() => {
    const client = new VoiceWingClient(setVoiceSnap);
    voiceClientRef.current = client;
    const onBeforeUnload = () => {
      publishGatewayVoicePresence({ voiceRoomId: null });
      client.leave();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      publishGatewayVoicePresence({ voiceRoomId: null });
      client.leave();
      voiceClientRef.current = null;
    };
  }, []);

  // Plan 95 M95.1: Broadcast live voice occupancy over the persistent Presence CRDT hub
  // so passive observers see seated pilots immediately before joining VC.
  useEffect(() => {
    const inVoice = voiceSnap.status === "connected";
    publishGatewayVoicePresence({
      voiceRoomId: inVoice ? SQUADRON_VOICE_ROOM_ID : null,
      voiceMuted: inVoice ? voiceSnap.micMuted : false,
      voiceDeafened: inVoice ? voiceSnap.deafened : false,
      voiceScreenSharing: inVoice ? voiceSnap.screenSharing : false,
    });
  }, [
    voiceSnap.status,
    voiceSnap.micMuted,
    voiceSnap.deafened,
    voiceSnap.screenSharing,
  ]);

  // Plan 95 M95.1 + M95.2: Unified seated voice list merging Presence CRDT occupancy
  // (visible to everyone immediately) with active WebRTC peer audio controls once joined.
  const seatedVoiceMembers = useMemo(() => {
    const byUser = new Map<
      string,
      {
        userId: string;
        cmdrName: string;
        displayLabel: string;
        avatarDataUrl: string | null;
        isSelf: boolean;
        muted: boolean;
        deafened: boolean;
        hasVideo: boolean;
        connectionState: "passive" | "connecting" | "connected" | "reconnecting" | "failed";
        volume: number | null;
      }
    >();

    // 1. Passive Presence CRDT observers (zero DB writes, instant disconnect cleanup)
    for (const member of Object.values(onlinePresenceByUserId)) {
      if (member.voiceRoomId !== SQUADRON_VOICE_ROOM_ID) continue;
      if (member.userId === myUserId && voiceSnap.status !== "connected") continue;
      const prof = roster.find((r) => r.userId === member.userId);
      const isSelf = member.userId === myUserId;
      byUser.set(member.userId, {
        userId: member.userId,
        cmdrName: prof?.cmdrName ?? member.cmdrName,
        displayLabel: prof?.handle
          ? `@${prof.handle}`
          : member.handle
            ? `@${member.handle}`
            : prof?.cmdrName ?? member.cmdrName,
        avatarDataUrl: prof?.avatarDataUrl ?? null,
        isSelf,
        muted: Boolean(member.voiceMuted),
        deafened: Boolean(member.voiceDeafened),
        hasVideo: Boolean(member.voiceScreenSharing),
        connectionState: isSelf ? "connected" : "passive",
        volume: null,
      });
    }

    // 2. Local Commander when connected
    if (voiceSnap.status === "connected") {
      byUser.set(myUserId, {
        userId: myUserId,
        cmdrName: profile?.cmdrName ?? "You",
        displayLabel: profile?.handle
          ? `@${profile.handle}`
          : profile?.cmdrName ?? "You",
        avatarDataUrl: profile?.avatarDataUrl ?? null,
        isSelf: true,
        muted: voiceSnap.micMuted,
        deafened: voiceSnap.deafened,
        hasVideo: voiceSnap.screenSharing,
        connectionState: "connected",
        volume: null,
      });

      // 3. Enrich with live WebRTC peer telemetry & volume controls once joined
      for (const p of voiceSnap.peers) {
        const existing = byUser.get(p.userId);
        const prof = roster.find((r) => r.userId === p.userId);
        byUser.set(p.userId, {
          userId: p.userId,
          cmdrName: prof?.cmdrName ?? p.cmdrName,
          displayLabel:
            existing?.displayLabel ??
            (prof?.handle ? `@${prof.handle}` : p.cmdrName),
          avatarDataUrl: prof?.avatarDataUrl ?? existing?.avatarDataUrl ?? null,
          isSelf: false,
          muted: p.muted || Boolean(existing?.muted),
          deafened: Boolean(existing?.deafened),
          hasVideo: p.hasVideo || Boolean(existing?.hasVideo),
          connectionState: p.connectionState,
          volume: p.volume,
        });
      }
    }

    return Array.from(byUser.values()).sort((a, b) => {
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      return a.cmdrName.localeCompare(b.cmdrName);
    });
  }, [
    onlinePresenceByUserId,
    roster,
    myUserId,
    profile?.cmdrName,
    profile?.handle,
    profile?.avatarDataUrl,
    voiceSnap.status,
    voiceSnap.micMuted,
    voiceSnap.deafened,
    voiceSnap.screenSharing,
    voiceSnap.peers,
  ]);

  const joinNativeVoiceDirect = async () => {
    const client = voiceClientRef.current;
    if (!client) return;
    try {
      const [ticket, customIce] = await Promise.all([
        getRealtimeAuthTicket(),
        getVoiceIceServers().catch(() => []),
      ]);
      if (!ticket) {
        setErr("Sign in as an approved YTEC member to join Native Voice Wing.");
        return;
      }
      const extraIceServers: RTCIceServer[] = customIce.map((s) => ({
        urls: s.urls,
        ...(s.username ? { username: s.username } : {}),
        ...(s.credential ? { credential: s.credential } : {}),
      }));
      await client.join(ticket, profile?.cmdrName ?? "YTEC Pilot", {
        extraIceServers,
        fetchFreshTicket: getRealtimeAuthTicket,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleToggleNativeVoice = async () => {
    const client = voiceClientRef.current;
    if (!client) return;
    if (voiceSnap.status === "connected" || voiceSnap.status === "connecting") {
      client.leave();
      return;
    }
    const alreadyAuthorized = (() => {
      try {
        return window.localStorage.getItem("airelic.voice.micConsent.v1") === "1";
      } catch {
        return false;
      }
    })();
    if (!alreadyAuthorized) {
      setMicConsentOpen(true);
      return;
    }
    await joinNativeVoiceDirect();
  };

  const liveByCmdr = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of liveTelemetry?.remoteAnchors ?? []) {
      const key = a.cmdrName.trim().toLowerCase();
      const loc = a.latLonAlt?.bodyName ?? a.originStationName ?? activeSystemName;
      map.set(key, `${a.shipType ?? "Ship"} · ${shortBodyLabel(loc, activeSystemName)}`);
    }
    return map;
  }, [liveTelemetry?.remoteAnchors, activeSystemName]);

  const [draft, setDraft] = useState("");
  const [pickerMode, setPickerMode] = useState<PickerMode>("none");
  const [stagedAttachment, setStagedAttachment] = useState<CommsAttachment | null>(
    null
  );
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);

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

  const loadRoomSeqRef = useRef(0);

  const loadRoom = useCallback(async () => {
    const seq = ++loadRoomSeqRef.current;
    setErr(null);
    try {
      const peerPub = isDmRoom ? activeDmPeer?.encryptionPubkey ?? null : null;
      const bundle = await listCommsMessages(activeCommsRoomId, peerPub);
      if (seq !== loadRoomSeqRef.current) return;
      setMessages(bundle.messages);
      setPendingOutboxCount(bundle.pendingOutboxCount ?? 0);
      setSafetyNumber(bundle.safetyNumber);
      setChannelKeyEpoch(bundle.channelKeyEpoch ?? null);
      setChannelKeyFp(bundle.channelKeyFingerprint ?? null);
      setVoiceUrl(bundle.voiceWingUrl);
      const ids = bundle.messages.map((m) => m.id);
      if (ids.length > 0) {
        void listCommsReactions(ids)
          .then((rows) => {
            if (seq !== loadRoomSeqRef.current) return;
            const grouped: Record<string, CommsReactionDto[]> = {};
            for (const r of rows) {
              if (!grouped[r.messageId]) grouped[r.messageId] = [];
              grouped[r.messageId].push(r);
            }
            setReactionsByMsg(grouped);
          })
          .catch((re) => logSilentError("comms:listCommsReactions", re));
      } else {
        setReactionsByMsg({});
      }
    } catch (e) {
      if (seq !== loadRoomSeqRef.current) return;
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [activeCommsRoomId, isDmRoom, activeDmPeer?.encryptionPubkey]);

  // Push-to-Talk hold-key listener (Backquote ` key outside text inputs)
  useEffect(() => {
    if (!pttEnabled || voiceSnap.status !== "connected") {
      setPttHolding(false);
      return;
    }
    voiceClientRef.current?.setMicMuted(true);
    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Backquote" && !e.repeat && !isTypingTarget(e.target)) {
        setPttHolding(true);
        voiceClientRef.current?.setMicMuted(false);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Backquote") {
        setPttHolding(false);
        voiceClientRef.current?.setMicMuted(true);
      }
    };
    const onBlur = () => {
      setPttHolding(false);
      voiceClientRef.current?.setMicMuted(true);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [pttEnabled, voiceSnap.status]);

  const handleRotateChannelKey = async () => {
    setRotatingChannelKey(true);
    setErr(null);
    try {
      const info = await rotateSquadronChannelKey();
      setChannelKeyEpoch(info.epoch);
      setChannelKeyFp(info.fingerprint);
      await loadRoom();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setRotatingChannelKey(false);
    }
  };

  useEffect(() => {
    void getE2eeIdentity()
      .then((info) => {
        setIdentity(info);
        setIdentityLoadErr(null);
      })
      .catch((err) => {
        logSilentError("comms:getE2eeIdentity", err);
        setIdentityLoadErr("Couldn't load encryption identity.");
      });
  }, []);

  const refreshKeyBackupStatus = useCallback(async () => {
    if (!authStatus?.ytec.approved || snapshot?.localOnlyMode) {
      setBackupStatus(null);
      return;
    }
    try {
      const st = await getE2eeKeyBackupStatus();
      setBackupStatus(st);
    } catch {
      // Non-fatal while offline
    }
  }, [authStatus?.ytec.approved, snapshot?.localOnlyMode]);

  useEffect(() => {
    void refreshKeyBackupStatus();
  }, [refreshKeyBackupStatus, identity?.publicKeyB64]);

  const handleVaultSubmit = async () => {
    if (vaultBusy) return;
    setVaultBusy(true);
    setErr(null);
    setVaultNotice(null);
    try {
      if (vaultMode === "backup") {
        const st = await backupE2eeIdentity(vaultPassphrase);
        setBackupStatus(st);
        setVaultNotice(
          `Encrypted key backup synced (${st.localFingerprint}). Enter the same recovery passphrase on your laptop to decrypt all history.`
        );
      } else if (vaultMode === "restore") {
        const restored = await restoreE2eeIdentity(vaultPassphrase);
        setIdentity(restored);
        await refreshKeyBackupStatus();
        await loadRoom();
        setVaultNotice(
          `Restored E2EE identity (${restored.fingerprint}). All matching DMs and Squadron dispatches are now unlocked on this device.`
        );
      }
      setVaultPassphrase("");
      setVaultMode("closed");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setVaultBusy(false);
    }
  };

  const handleRetryOutbox = async () => {
    setRetryingOutbox(true);
    setErr(null);
    try {
      await retryCommsOutbox();
      await loadRoom();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setRetryingOutbox(false);
    }
  };

  useEffect(() => {
    void loadRoom();
  }, [loadRoom, commsRealtimeNonce]);

  // Fallback delta sync only when Realtime WebSocket is disconnected/reconnecting
  useEffect(() => {
    if (!authStatus?.ytec.signedIn || !authStatus.ytec.approved || snapshot?.localOnlyMode) {
      return;
    }
    if (realtimeStatus === "connected") return;
    let timer: number | null = null;
    const schedule = () => {
      timer = window.setTimeout(() => {
        timer = null;
        if (
          document.visibilityState === "visible" &&
          (typeof navigator === "undefined" || navigator.onLine !== false)
        ) {
          void syncCommsDelta()
            .then(() => loadRoom())
            .catch(() => {});
        }
        schedule();
      }, computeJitteredDelayMs(25_000, 0.2));
    };
    schedule();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [
    authStatus?.ytec.signedIn,
    authStatus?.ytec.approved,
    snapshot?.localOnlyMode,
    realtimeStatus,
    loadRoom,
  ]);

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
    const rawText = draft.trim();
    if ((!rawText && !stagedAttachment) || sending) return;
    const text = replyTo
      ? `> @${replyTo.senderHandle || replyTo.senderCmdr}: ${replyTo.text.replace(/\s+/g, " ").slice(0, 90)}\n${rawText}`
      : rawText;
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
      setReplyTo(null);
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
    } else if (att.kind === "screenshot") {
      setActiveView("gallery");
    } else if (att.kind === "wing_beacon") {
      if (att.bodyId != null) {
        setSelectedBodyId(att.bodyId);
        requestCameraFocus("selected_body", att.bodyId);
        setActiveView("map3d");
      }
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
      <aside className="w-60 bg-surface-inset border-r border-hairline flex flex-col shrink-0 overflow-y-auto select-none">
        {/* Squadron Channels */}
        <div className="p-3 border-b border-hairline/80 space-y-1">
          <div className="px-1.5 pb-1 text-micro font-mono-tabular uppercase tracking-[0.16em] text-ink-tertiary">
            YTEC Channels
          </div>
          {SQUADRON_CHANNELS.map((ch) => {
            const active = activeCommsRoomId === ch.id;
            const unread = commsUnreadByRoom[ch.id] ?? 0;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveCommsRoom(ch.id, null)}
                className={`w-full px-2 py-1.5 text-left text-xs font-mono-tabular flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? "bg-accent/15 text-ink border border-accent/40"
                    : "text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Hash className="w-3.5 h-3.5 text-accent-hi shrink-0" />
                  <span className="truncate">{ch.name}</span>
                </span>
                {unread > 0 && (
                  <span className="px-1.5 py-0.25 text-micro bg-status-critical text-ink font-semibold shrink-0">
                    {unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Voice Channels (Discord-style passive + live seated participants, Plan 95 M95.1/M95.2) */}
        <div className="p-3 border-b border-hairline/80 space-y-1.5 font-mono-tabular">
          <div className="px-1.5 pb-0.5 text-micro uppercase tracking-[0.14em] text-ink-tertiary flex items-center justify-between gap-2">
            <span>Voice</span>
            {seatedVoiceMembers.length > 0 && (
              <span className="px-1.5 py-0.25 text-micro border border-status-complete/45 bg-status-complete/12 text-status-complete shrink-0 tracking-wider">
                {seatedVoiceMembers.length} LIVE
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (voiceSnap.status !== "connected" && voiceSnap.status !== "connecting") {
                void handleToggleNativeVoice();
              }
            }}
            className={`w-full px-2 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              voiceSnap.status === "connected"
                ? "bg-status-complete/15 text-ink border border-status-complete/45"
                : seatedVoiceMembers.length > 0
                  ? "bg-surface-panel text-ink border border-status-complete/30 hover:border-status-complete/60"
                  : "text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent"
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Headphones
                className={`w-3.5 h-3.5 shrink-0 ${
                  voiceSnap.status === "connected" || seatedVoiceMembers.length > 0
                    ? "text-status-complete"
                    : "text-accent-hi"
                }`}
              />
              <span className="truncate">Squadron Voice Wing</span>
            </span>
            {voiceSnap.status === "connecting" ? (
              <span className="text-micro text-status-active">...</span>
            ) : voiceSnap.status !== "connected" && seatedVoiceMembers.length > 0 ? (
              <span className="text-micro text-status-complete uppercase">Join</span>
            ) : null}
          </button>

          {/* Seated Voice Participants (visible passively before joining and enriched once joined) */}
          {seatedVoiceMembers.length > 0 && (
            <div className="pl-2.5 ml-2 border-l border-hairline space-y-1 pt-0.5">
              {seatedVoiceMembers.map((member) => {
                const volOpen = openVolumePeerId === member.userId && member.volume !== null;
                const connLabel =
                  member.connectionState === "connecting"
                    ? "Connecting"
                    : member.connectionState === "reconnecting"
                      ? "Reconnecting"
                      : member.connectionState === "failed"
                        ? "Failed"
                        : null;
                return (
                  <div
                    key={member.userId}
                    className={`px-2 py-1 border text-micro space-y-1 ${
                      member.isSelf
                        ? "bg-surface-panel border-hairline/70"
                        : "bg-surface-inset border-hairline"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-2 min-w-0 text-ink">
                        <span
                          className={`relative w-5 h-5 rounded-full overflow-hidden border shrink-0 flex items-center justify-center bg-surface-canvas text-micro font-semibold ${
                            member.muted
                              ? "border-status-critical"
                              : member.connectionState === "connecting" ||
                                  member.connectionState === "reconnecting"
                                ? "border-status-active"
                                : "border-status-complete shadow-[0_0_6px_rgba(79,179,154,0.55)]"
                          }`}
                        >
                          {member.avatarDataUrl ? (
                            <img
                              src={member.avatarDataUrl}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span>{member.cmdrName.slice(0, 2).toUpperCase()}</span>
                          )}
                        </span>
                        <span className="truncate">{member.displayLabel}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0 text-ink-secondary">
                        {connLabel && (
                          <span className="px-1 text-micro border border-status-active/50 text-status-active">
                            {connLabel}
                          </span>
                        )}
                        {member.hasVideo && (
                          <span className="px-1 text-micro bg-accent/20 border border-accent/50 text-accent-hi">
                            LIVE
                          </span>
                        )}
                        {member.muted && (
                          <MicOff className="w-3 h-3 text-status-warning" />
                        )}
                        {member.deafened && (
                          <HeadphoneOff className="w-3 h-3 text-status-warning" />
                        )}
                        {member.volume !== null && (
                          <button
                            type="button"
                            title={`Peer volume (${Math.round(member.volume * 100)}%)`}
                            onClick={() =>
                              setOpenVolumePeerId((cur) =>
                                cur === member.userId ? null : member.userId
                              )
                            }
                            className={`p-0.5 cursor-pointer transition-colors ${
                              volOpen
                                ? "text-accent-hi"
                                : "text-ink-tertiary hover:text-ink"
                            }`}
                          >
                            <Volume2 className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    </div>
                    {volOpen && member.volume !== null && (
                      <div className="flex items-center gap-2 pt-0.5 text-micro text-ink-tertiary">
                        <input
                          type="range"
                          min={0}
                          max={200}
                          step={5}
                          value={Math.round(member.volume * 100)}
                          onChange={(e) =>
                            voiceClientRef.current?.setPeerVolume(
                              member.userId,
                              Number(e.target.value) / 100
                            )
                          }
                          aria-label={`Volume for ${member.cmdrName}`}
                          className="flex-1 h-1 accent-accent cursor-pointer"
                        />
                        <span className="w-8 text-right tabular-nums">
                          {Math.round(member.volume * 100)}%
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Active Depot Threads */}
        <div className="p-3 border-b border-hairline/80 space-y-1">
          <div className="px-1.5 pb-1 text-micro font-mono-tabular uppercase tracking-[0.16em] text-ink-tertiary flex items-center justify-between">
            <span>Depot Threads</span>
            <span>{depots.length}</span>
          </div>
          {depots.length === 0 ? (
            <div className="px-2 py-1 text-micro font-mono-tabular text-ink-tertiary">
              No active {activeSystemName} depots
            </div>
          ) : (
            depots.map((d) => {
              const roomId = `depot:${d.marketId}`;
              const active = activeCommsRoomId === roomId;
              const unread = commsUnreadByRoom[roomId] ?? 0;
              const shortName = d.stationName
                .replace(/^Orbital Construction Site:\s*/i, "")
                .replace(/^Planetary Construction Site:\s*/i, "");
              return (
                <button
                  key={d.marketId}
                  type="button"
                  onClick={() => setActiveCommsRoom(roomId, null)}
                  title={`${d.stationName} (${(d.progress * 100).toFixed(1)}%)`}
                  className={`w-full px-2 py-1.5 text-left text-caption font-mono-tabular flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? "bg-status-active/15 text-ink border border-status-active/45"
                      : "text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent"
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Hammer className="w-3 h-3 text-status-active shrink-0" />
                    <span className="truncate">{shortName}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 shrink-0">
                    {unread > 0 && (
                      <span className="px-1 text-micro bg-status-critical text-ink font-semibold">
                        {unread}
                      </span>
                    )}
                    <span className="text-micro text-status-active">
                      {Math.round(d.progress * 100)}%
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* End-to-End Encrypted Direct Messages */}
        <div className="p-3 space-y-1 flex-1">
          <div className="px-1.5 pb-1 text-micro font-mono-tabular uppercase tracking-[0.16em] text-status-complete flex items-center gap-1.5">
            <Lock className="w-3 h-3" />
            <span>Encrypted DMs</span>
          </div>

          {/* Personal Encrypted Log */}
          <button
            type="button"
            onClick={() => setActiveCommsRoom(selfDmRoomId, myUserId)}
            className={`w-full px-2 py-1.5 text-left text-caption font-mono-tabular flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              activeCommsRoomId === selfDmRoomId
                ? "bg-status-complete/15 text-ink border border-status-complete/45"
                : "text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent"
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <MessageSquareLock className="w-3 h-3 text-status-complete shrink-0" />
              <span className="truncate">Personal Log</span>
            </span>
          </button>

          {colleagues.map((member) => {
            const pair = [myUserId, member.userId].sort();
            const roomId = `dm:${pair[0]}__${pair[1]}`;
            const active = activeCommsRoomId === roomId;
            const unread = commsUnreadByRoom[roomId] ?? 0;
            const hasKey = Boolean(member.encryptionPubkey);
            return (
              <button
                key={member.userId}
                type="button"
                onClick={() => setActiveCommsRoom(roomId, member.userId)}
                className={`w-full px-2 py-1.5 text-left text-caption font-mono-tabular flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? "bg-status-complete/15 text-ink border border-status-complete/45"
                    : "text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent"
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {onlinePresenceByUserId[member.userId] ||
                  liveByCmdr.has(member.cmdrName.trim().toLowerCase()) ? (
                    <span
                      title={
                        liveByCmdr.get(member.cmdrName.trim().toLowerCase()) ??
                        [
                          onlinePresenceByUserId[member.userId]?.shipType,
                          onlinePresenceByUserId[member.userId]?.systemName,
                        ]
                          .filter(Boolean)
                          .join(" · ") ??
                        "Online now"
                      }
                      className="w-2 h-2 rounded-full bg-status-complete shrink-0"
                    />
                  ) : (
                    <Lock
                      className={`w-3 h-3 shrink-0 ${
                        hasKey ? "text-status-complete" : "text-ink-tertiary"
                      }`}
                    />
                  )}
                  <span className="truncate">
                    {member.handle ? `@${member.handle}` : member.cmdrName}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 shrink-0">
                  {unread > 0 && (
                    <span className="px-1 text-micro bg-status-critical text-ink font-semibold">
                      {unread}
                    </span>
                  )}
                  <span
                    className={`text-micro px-1 border ${
                      hasKey
                        ? "border-status-complete/40 text-status-complete"
                        : "border-hairline text-ink-tertiary"
                    }`}
                  >
                    {hasKey ? "E2EE" : "NO KEY"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Native Built-In P2P WebRTC Voice Wing (Plan 13 Stage A) */}
        <div className="mt-auto border-t border-hairline bg-surface-inset p-2.5 space-y-2 font-mono-tabular">
          <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-wider">
            <span className="inline-flex items-center gap-1.5 text-ink">
              <Radio
                className={`w-3.5 h-3.5 ${
                  voiceSnap.status === "connected"
                    ? "text-status-complete"
                    : "text-accent-hi"
                }`}
              />
              <span>Voice Wing (P2P)</span>
            </span>
            <span
              className={`text-micro ${
                voiceSnap.status === "connected" || seatedVoiceMembers.length > 0
                  ? "text-status-complete"
                  : voiceSnap.status === "error"
                    ? "text-status-warning"
                    : "text-ink-tertiary"
              }`}
            >
              {voiceSnap.status === "connected"
                ? `LIVE · ${seatedVoiceMembers.length}`
                : seatedVoiceMembers.length > 0
                  ? `${seatedVoiceMembers.length} SEATED`
                  : voiceSnap.status.toUpperCase()}
            </span>
          </div>

          {voiceSnap.error && (
            <div className="text-micro text-status-critical bg-status-critical/15 border border-status-critical/50 px-2 py-1">
              {voiceSnap.error}
            </div>
          )}

          {voiceSnap.status !== "connected" ? (
            <button
              type="button"
              onClick={() => void handleToggleNativeVoice()}
              className={`w-full py-1.5 px-2 border text-micro uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                voiceSnap.status === "connecting"
                  ? "border-status-critical/60 bg-status-critical/15 text-status-warning hover:bg-status-critical/25"
                  : "border-status-complete/60 bg-status-complete/15 text-status-complete hover:bg-status-complete/25"
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>
                {voiceSnap.status === "connecting"
                  ? "Connecting..."
                  : "Join Voice Wing"}
              </span>
            </button>
          ) : (
            <div className="grid grid-cols-5 gap-1.5 text-micro">
              {(
                [
                  {
                    id: "mute",
                    label: voiceSnap.micMuted ? "Unmute Mic" : "Mute Mic",
                    active: voiceSnap.micMuted,
                    danger: voiceSnap.micMuted,
                    onClick: () =>
                      voiceClientRef.current?.setMicMuted(!voiceSnap.micMuted),
                    icon: voiceSnap.micMuted ? (
                      <MicOff className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    ),
                  },
                  {
                    id: "deafen",
                    label: voiceSnap.deafened ? "Undeafen" : "Deafen",
                    active: voiceSnap.deafened,
                    danger: voiceSnap.deafened,
                    onClick: () =>
                      voiceClientRef.current?.setDeafened(!voiceSnap.deafened),
                    icon: voiceSnap.deafened ? (
                      <HeadphoneOff className="w-3.5 h-3.5" />
                    ) : (
                      <Headphones className="w-3.5 h-3.5" />
                    ),
                  },
                  {
                    id: "radio",
                    label: voiceSnap.radioFilter
                      ? "Radio Filter: ON"
                      : "Radio Filter",
                    active: voiceSnap.radioFilter,
                    danger: false,
                    onClick: () =>
                      voiceClientRef.current?.setRadioFilter(
                        !voiceSnap.radioFilter
                      ),
                    icon: <Radio className="w-3.5 h-3.5" />,
                  },
                  {
                    id: "screen",
                    label: voiceSnap.screenSharing
                      ? "Stop Screen Share"
                      : "Share Screen",
                    active: voiceSnap.screenSharing,
                    danger: false,
                    onClick: () =>
                      void voiceClientRef.current?.startScreenShare(),
                    icon: voiceSnap.screenSharing ? (
                      <MonitorOff className="w-3.5 h-3.5" />
                    ) : (
                      <MonitorUp className="w-3.5 h-3.5" />
                    ),
                  },
                  {
                    id: "leave",
                    label: "Leave Voice",
                    active: false,
                    danger: true,
                    onClick: () => void handleToggleNativeVoice(),
                    icon: <PhoneOff className="w-3.5 h-3.5" />,
                  },
                ] as const
              ).map((btn) => (
                <div key={btn.id} className="relative group">
                  <button
                    type="button"
                    aria-label={btn.label}
                    onClick={btn.onClick}
                    className={`w-full h-8 border flex items-center justify-center cursor-pointer transition-colors ${
                      btn.danger
                        ? "border-status-critical/60 bg-status-critical/15 text-status-warning hover:bg-status-critical/25"
                        : btn.active
                          ? "border-status-complete bg-status-complete/20 text-status-complete"
                          : "border-hairline bg-surface-canvas text-ink hover:border-accent hover:text-accent-hi"
                    }`}
                  >
                    {btn.icon}
                  </button>
                  <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-0.5 bg-surface-panel border border-line-strong text-micro text-ink whitespace-nowrap shadow-lg z-30">
                    {btn.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          {voiceSnap.status === "connected" && (
            <div className="flex items-center justify-between gap-2 text-micro pt-0.5">
              <button
                type="button"
                onClick={() => {
                  const next = !pttEnabled;
                  setPttEnabled(next);
                  if (!next) {
                    setPttHolding(false);
                    voiceClientRef.current?.setMicMuted(false);
                  }
                }}
                className={`px-1.5 py-0.5 border uppercase cursor-pointer ${
                  pttEnabled
                    ? pttHolding
                      ? "border-status-complete bg-status-complete/25 text-ink"
                      : "border-accent/60 bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {pttEnabled
                  ? pttHolding
                    ? "PTT TX LIVE"
                    : "PTT: Hold `"
                  : "PTT: Off"}
              </button>
              <span className="text-ink-tertiary">DTLS-SRTP</span>
            </div>
          )}

          {voiceSnap.status === "connected" && voiceSnap.peers.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-hairline">
              {voiceSnap.peers.map((p) => (
                <div key={p.userId} className="space-y-0.5 text-micro">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-ink truncate">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          p.connected ? "bg-status-complete" : "bg-status-active"
                        }`}
                      />
                      <span className="truncate">{p.cmdrName}</span>
                    </span>
                    <span className="text-micro text-ink-secondary">
                      {p.muted ? "MUTED" : `${Math.round(p.volume * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={Math.round(p.volume * 100)}
                    onChange={(e) =>
                      voiceClientRef.current?.setPeerVolume(
                        p.userId,
                        Number(e.target.value) / 100
                      )
                    }
                    className="w-full h-1 accent-accent cursor-pointer"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Comms Pane */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Room Header */}
        <div className="px-4 py-2.5 border-b border-hairline bg-surface-panel/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
              {isDmRoom ? (
                <MessageSquareLock className="w-4 h-4 text-status-complete shrink-0" />
              ) : activeDepotThread ? (
                <Hammer className="w-4 h-4 text-status-active shrink-0" />
              ) : (
                <Hash className="w-4 h-4 text-accent-hi shrink-0" />
              )}
              <span className="truncate">
                {activeChannel
                  ? activeChannel.name
                  : activeDepotThread
                    ? activeDepotThread.stationName
                    : activeDmPeer
                      ? activeDmPeer.userId === myUserId
                        ? "Personal Log"
                        : `DM · CMDR ${activeDmPeer.cmdrName}`
                      : activeCommsRoomId}
              </span>
            </div>
            <div className="text-micro font-mono-tabular text-ink-secondary truncate mt-0.5">
              {activeChannel
                ? activeChannel.topic
                : activeDepotThread
                  ? `Dedicated ${activeSystemName} construction ops thread · ${inferDepotBuildType(activeDepotThread, catalog).buildType}`
                  : activeDmPeer?.userId === myUserId
                    ? "Private encrypted notes · visible only on your device"
                    : "End-to-end encrypted direct channel"}
            </div>
          </div>

          <div className="flex items-center gap-1.5 font-mono-tabular text-micro shrink-0">
            {authStatus?.ytec.approved && !snapshot?.localOnlyMode && (
              <span
                title={
                  realtimeStatus === "connected"
                    ? "Live Realtime Gateway connected (instant messages, presence & typing)"
                    : `Realtime Gateway: ${realtimeStatus}`
                }
                className={`px-2 py-1 border inline-flex items-center gap-1.5 whitespace-nowrap uppercase ${
                  realtimeStatus === "connected"
                    ? "border-status-complete/45 bg-status-complete/10 text-status-complete"
                    : realtimeStatus === "reconnecting" || realtimeStatus === "connecting"
                      ? "border-status-active/50 bg-status-active/10 text-status-active"
                      : "border-hairline bg-surface-canvas text-ink-tertiary"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    realtimeStatus === "connected"
                      ? "bg-status-complete"
                      : realtimeStatus === "reconnecting" || realtimeStatus === "connecting"
                        ? "bg-status-active animate-pulse"
                        : "bg-ink-tertiary"
                  }`}
                />
                <span>
                  {realtimeStatus === "connected"
                    ? `LIVE · ${Math.max(1, Object.keys(onlinePresenceByUserId).length)} ONLINE`
                    : realtimeStatus.toUpperCase()}
                </span>
              </span>
            )}
            {pendingOutboxCount > 0 && (
              <button
                type="button"
                disabled={retryingOutbox}
                onClick={() => void handleRetryOutbox()}
                title="Retry queued outbound messages that failed to upload"
                className="px-2 py-1 border border-status-active/60 bg-status-active/12 text-status-active hover:bg-status-active/20 uppercase whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                {retryingOutbox ? "Retrying..." : `Retry Queued (${pendingOutboxCount})`}
              </button>
            )}
            <div className="relative">
              <Search className="w-3 h-3 text-ink-tertiary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search room..."
                className="w-32 sm:w-40 pl-6 pr-2 py-1 bg-surface-canvas border border-hairline text-micro text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowKeyDetails((v) => !v)}
              title={
                isDmRoom
                  ? "Inspect end-to-end encryption safety number"
                  : "Inspect Squadron Channel E2EE key epoch & fingerprint"
              }
              className={`px-2 py-1 border inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                showKeyDetails
                  ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                  : "border-hairline bg-surface-canvas text-status-complete hover:border-status-complete/50"
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              <span>Encrypted</span>
            </button>
            {voiceUrl ? (
              <a
                href={voiceUrl}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 border border-accent/50 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1.5 whitespace-nowrap"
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
              className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Headphones className="w-3 h-3" />
              <span>{voiceUrl ? "Edit Link" : "Link Voice Wing"}</span>
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync()}
              className="px-2.5 py-1 border border-hairline bg-surface-canvas text-ink hover:border-accent/60 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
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
          <div className="px-4 py-2 border-b border-hairline bg-surface-inset flex flex-wrap items-center gap-2 font-mono-tabular text-caption shrink-0">
            <input
              type="text"
              value={voiceDraft}
              onChange={(e) => setVoiceDraft(e.target.value)}
              placeholder="discord:// or https://discord.gg/... or https://discord.com/channels/..."
              className="flex-1 min-w-[220px] bg-surface-canvas border border-hairline px-2.5 py-1 text-ink placeholder:text-ink-tertiary"
            />
            <button
              type="button"
              onClick={() => void handleSaveVoiceUrl()}
              className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi text-micro uppercase cursor-pointer"
            >
              Save Voice Link
            </button>
            <button
              type="button"
              onClick={() => setEditingVoice(false)}
              className="px-2 py-1 border border-hairline text-ink-secondary text-micro uppercase cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Live Context Telemetry Banner: Depot Status OR E2EE Safety Number */}
        {activeDepotThread && (
          <div className="px-4 py-2 border-b border-status-active/35 bg-status-active/8 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-caption shrink-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-status-active font-semibold">
                {(activeDepotThread.progress * 100).toFixed(1)}% COMPLETE
              </span>
              <span className="text-ink-secondary">
                {activeDepotThread.resources
                  .reduce((s, r) => s + Math.max(0, r.required - r.provided), 0)
                  .toLocaleString()}{" "}
                t remaining
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-micro">
              {activeDepotThread.bodyId != null && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBodyId(activeDepotThread.bodyId!);
                    setActiveView("map3d");
                    requestCameraFocus("selected_body", activeDepotThread.bodyId!);
                  }}
                  className="px-2 py-0.5 border border-accent/50 bg-accent/10 text-accent-hi inline-flex items-center gap-1 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Focus Map</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveView("hauling")}
                className="px-2 py-0.5 border border-status-active/50 bg-status-active/15 text-status-active cursor-pointer"
              >
                Open Hauling
              </button>
            </div>
          </div>
        )}

        {backupStatus?.hasRemoteBackup && !backupStatus.matchesLocal && (
          <div className="px-4 py-2 border-b border-status-active/45 bg-status-active/10 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro shrink-0">
            <div className="text-status-active">
              Multi-Device E2EE Backup detected ({backupStatus.remoteFingerprint}) that differs from this PC ({backupStatus.localFingerprint}). Restore it to decrypt messages sent to your other device.
            </div>
            <button
              type="button"
              onClick={() => {
                setShowKeyDetails(true);
                setVaultMode("restore");
              }}
              className="px-2.5 py-1 border border-status-active/60 bg-surface-canvas text-status-active hover:bg-status-active/20 uppercase cursor-pointer"
            >
              Restore Key Backup
            </button>
          </div>
        )}

        {showKeyDetails && (
          <div className="px-4 py-2 border-b border-status-complete/35 bg-status-complete/8 space-y-2 font-mono-tabular text-micro shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-status-complete flex-wrap">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                {isDmRoom ? (
                  <span>
                    End-to-End Encrypted · Device key:{" "}
                    <span
                      className={
                        identityLoadErr && !identity
                          ? "text-status-warning"
                          : "text-ink"
                      }
                    >
                      {identityLoadErr && !identity
                        ? identityLoadErr
                        : (identity?.fingerprint ?? "initializing")}
                    </span>
                  </span>
                ) : (
                  <span>
                    Squadron Channel E2EE ·{" "}
                    <span className="text-ink">
                      {channelKeyEpoch
                        ? `Epoch #${channelKeyEpoch} · ${channelKeyFp ?? "verified"}`
                        : "Initializes automatically on first dispatch"}
                    </span>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {isDmRoom && safetyNumber ? (
                  <div className="text-ink mr-1">
                    SAFETY NUMBER:{" "}
                    <span className="text-status-complete font-semibold tracking-wider">
                      {safetyNumber}
                    </span>
                  </div>
                ) : null}
                {authStatus?.ytec.approved && !snapshot?.localOnlyMode && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setVaultMode((m) => (m === "backup" ? "closed" : "backup"))
                      }
                      className="px-2 py-0.5 border border-accent/50 bg-surface-canvas text-accent-hi hover:bg-accent/15 uppercase cursor-pointer"
                    >
                      {backupStatus?.matchesLocal ? "Update Key Backup" : "Back Up Key"}
                    </button>
                    {backupStatus?.hasRemoteBackup && (
                      <button
                        type="button"
                        onClick={() =>
                          setVaultMode((m) => (m === "restore" ? "closed" : "restore"))
                        }
                        className="px-2 py-0.5 border border-status-active/55 bg-surface-canvas text-status-active hover:bg-status-active/15 uppercase cursor-pointer"
                      >
                        Restore Key
                      </button>
                    )}
                  </>
                )}
                {!isDmRoom &&
                (!authStatus?.ytec.signedIn ||
                  hasYtecCapability(
                    "rotate_channel_keys",
                    authStatus.ytec.role,
                    authStatus.ytec.approved
                  )) ? (
                  <button
                    type="button"
                    disabled={rotatingChannelKey}
                    onClick={() => void handleRotateChannelKey()}
                    className="px-2 py-0.5 border border-status-complete/50 bg-surface-canvas text-status-complete hover:bg-status-complete/15 uppercase cursor-pointer disabled:opacity-40"
                  >
                    {rotatingChannelKey ? "Rotating..." : "Rotate Channel Key"}
                  </button>
                ) : null}
              </div>
            </div>

            {vaultNotice && (
              <div className="px-2.5 py-1 border border-status-complete/45 bg-surface-canvas text-status-complete">
                {vaultNotice}
              </div>
            )}

            {vaultMode !== "closed" && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-status-complete/25">
                <span className="text-ink-secondary">
                  {vaultMode === "backup"
                    ? "Encrypt your X25519 key locally (PBKDF2-SHA256 + AES-256-GCM) for Desktop/Laptop sync:"
                    : "Enter your Recovery Passphrase to unlock your backed-up X25519 key on this device:"}
                </span>
                <input
                  type="password"
                  value={vaultPassphrase}
                  disabled={vaultBusy}
                  onChange={(e) => setVaultPassphrase(e.target.value)}
                  placeholder="Recovery passphrase (min 8 chars)"
                  className="flex-1 min-w-[200px] bg-surface-canvas border border-hairline px-2 py-1 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                />
                <button
                  type="button"
                  disabled={vaultBusy || vaultPassphrase.length < 8}
                  onClick={() => void handleVaultSubmit()}
                  className="px-2.5 py-1 border border-status-complete/60 bg-status-complete/15 text-status-complete hover:bg-status-complete/25 uppercase cursor-pointer disabled:opacity-40"
                >
                  {vaultBusy
                    ? "Working..."
                    : vaultMode === "backup"
                      ? "Encrypt & Upload"
                      : "Decrypt & Restore"}
                </button>
                <button
                  type="button"
                  disabled={vaultBusy}
                  onClick={() => {
                    setVaultMode("closed");
                    setVaultPassphrase("");
                  }}
                  className="px-2 py-1 border border-hairline text-ink-secondary uppercase cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {err && (
          <div className="mx-4 mt-3 p-2.5 border border-status-critical/60 bg-status-critical/10 text-xs font-mono-tabular text-status-critical shrink-0">
            {err}
          </div>
        )}

        {/* Forum Category Filter Strip */}
        <div className="px-4 py-1.5 border-b border-hairline bg-surface-inset flex flex-wrap items-center gap-1.5 text-micro font-mono-tabular uppercase shrink-0">
          {(
            [
              { id: "all", label: "All Posts", count: filterCounts.all },
              { id: "polls", label: "Polls & Directives", count: filterCounts.polls },
              { id: "beacons", label: "Wing Beacons", count: filterCounts.beacons },
              { id: "telemetry", label: "Telemetry Cards", count: filterCounts.telemetry },
              { id: "pinned", label: "Pinned", count: filterCounts.pinned },
            ] as const
          ).map((f) => {
            const active = forumFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setForumFilter(f.id)}
                className={`px-2 py-0.5 border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? "border-accent bg-accent/18 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                <span>{f.label}</span>
                {f.count > 0 && (
                  <span className="text-micro text-accent-hi">{f.count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Live P2P Voice Wing Screen Share Theater */}
        {(voiceSnap.localScreenStream || voiceSnap.remoteScreens.length > 0) && (
          <div className="px-4 pt-3 shrink-0 grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {voiceSnap.localScreenStream && (
              <StreamVideo
                stream={voiceSnap.localScreenStream}
                label="YOUR SCREEN (LIVE P2P)"
              />
            )}
            {voiceSnap.remoteScreens.map((rs) => (
              <StreamVideo
                key={rs.userId}
                stream={rs.stream}
                label={`CMDR ${rs.cmdrName} (LIVE P2P)`}
              />
            ))}
          </div>
        )}

        {/* Pinned Messages Strip */}
        {(() => {
          const roomPins = pinnedIds[activeCommsRoomId] ?? [];
          const pinnedMsgs = messages.filter((m) => roomPins.includes(m.id));
          if (pinnedMsgs.length === 0) return null;
          return (
            <div className="mx-4 mt-2.5 px-3 py-1.5 bg-surface-panel border border-accent/35 text-micro font-mono-tabular flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1 text-accent-hi uppercase shrink-0">
                <Pin className="w-3 h-3" />
                <span>Pinned ({pinnedMsgs.length}):</span>
              </span>
              {pinnedMsgs.slice(0, 2).map((pm) => (
                <span
                  key={pm.id}
                  className="text-ink truncate max-w-[260px]"
                  title={pm.text}
                >
                  <strong>{pm.senderCmdr}:</strong> {pm.text}
                </span>
              ))}
            </div>
          );
        })()}

        {/* Message Stream */}
        <div
          ref={feedRef}
          className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5"
        >
          {(() => {
            const q = searchQuery.trim().toLowerCase();
            const roomPins = pinnedIds[activeCommsRoomId] ?? [];
            const visibleMessages = forumMessages.filter((m) => {
              if (forumFilter === "polls" && m.attachment?.kind !== "poll") return false;
              if (forumFilter === "beacons" && m.attachment?.kind !== "wing_beacon") return false;
              if (
                forumFilter === "telemetry" &&
                (!m.attachment ||
                  m.attachment.kind === "poll" ||
                  m.attachment.kind === "wing_beacon")
              )
                return false;
              if (forumFilter === "pinned" && !roomPins.includes(m.id)) return false;
              if (!q) return true;
              return (
                m.text.toLowerCase().includes(q) ||
                m.senderCmdr.toLowerCase().includes(q)
              );
            });
            if (visibleMessages.length === 0) {
              return (
                <div className="bg-surface-panel border border-hairline p-5 font-mono-tabular space-y-1.5">
                  <div className="text-xs uppercase tracking-[0.14em] text-ink">
                    {q
                      ? `No Messages Matching "${searchQuery}"`
                      : isDmRoom
                        ? activeDmPeer?.userId === myUserId
                          ? "Personal Log Ready"
                          : "Encrypted Channel Ready"
                        : "No Dispatches Logged Yet"}
                  </div>
                  <p className="text-xs font-sans text-ink-secondary leading-relaxed max-w-xl">
                    {q
                      ? "Try a different keyword or clear the room search box."
                      : isDmRoom
                        ? "Messages here are encrypted on your device before leaving the app."
                        : `Post colony updates or use the Pin Body, Pin Depot, and Pin Carrier buttons below to drop clickable ${activeSystemName} telemetry cards right into the feed.`}
                  </p>
                </div>
              );
            }
            return visibleMessages.map((m, idx) => {
              const isMine = m.senderId === myUserId;
              const isPinned = roomPins.includes(m.id);
              const msgReactions = reactionsByMsg[m.id] ?? [];
              const prev = idx > 0 ? visibleMessages[idx - 1] : null;
              const prevPinned = prev ? roomPins.includes(prev.id) : false;
              const curMs = Date.parse(m.createdAt);
              const prevMs = prev ? Date.parse(prev.createdAt) : NaN;
              const withinGroupWindow =
                Number.isFinite(curMs) &&
                Number.isFinite(prevMs) &&
                curMs >= prevMs &&
                curMs - prevMs <= MESSAGE_GROUP_WINDOW_MS;
              const isGroupedContinuation =
                Boolean(prev) &&
                prev!.senderId === m.senderId &&
                withinGroupWindow &&
                !isPinned &&
                !prevPinned &&
                !m.attachment &&
                !prev!.attachment &&
                !m.text.startsWith("> ") &&
                m.encrypted === prev!.encrypted &&
                (!m.deliveryState || m.deliveryState === "sent") &&
                (!prev!.deliveryState || prev!.deliveryState === "sent");

              const lockTooltip = m.decryptionFailed
                ? "Encrypted message could not be decrypted with your current key"
                : isDmRoom
                  ? "End-to-end encrypted direct message"
                  : channelKeyEpoch
                    ? `End-to-end encrypted · Key epoch #${channelKeyEpoch}`
                    : "End-to-end encrypted";

              // Aggregate reactions per canonical key preserving reactor CMDR list for tooltip
              const reactionBuckets = TACTICAL_REACTIONS.map((def) => {
                const matching = msgReactions.filter(
                  (r) => r.reactionKey === def.key
                );
                return {
                  ...def,
                  count: matching.length,
                  mine: matching.some((r) => r.userId === myUserId),
                  cmdrs: matching.map((r) => r.cmdrName),
                };
              });
              const activeBuckets = reactionBuckets.filter((b) => b.count > 0);
              const pickerOpen = openReactionPickerMsgId === m.id;

              return (
                <div
                  key={m.id}
                  className={`group border font-mono-tabular ${
                    isGroupedContinuation
                      ? "!mt-0 -mt-px border-t-hairline/35 px-3 py-1.5"
                      : "p-3"
                  } ${
                    m.encrypted
                      ? "bg-surface-inset border-status-complete/25"
                      : isPinned
                        ? "bg-surface-panel border-accent/45"
                        : "bg-surface-panel border-hairline"
                  }`}
                >
                  {!isGroupedContinuation ? (
                    <div className="flex items-center justify-between gap-2 text-micro">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-ink font-semibold truncate">
                          CMDR {m.senderCmdr}
                        </span>
                        {m.senderHandle && (
                          <span className="text-accent-hi">
                            @{m.senderHandle}
                          </span>
                        )}
                        {m.encrypted && (
                          <span
                            title={lockTooltip}
                            className={`inline-flex items-center shrink-0 ${
                              m.decryptionFailed
                                ? "text-status-warning"
                                : "text-ink-tertiary hover:text-status-complete"
                            }`}
                          >
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                        {isPinned && (
                          <span className="inline-flex items-center gap-0.5 px-1 border border-accent/45 text-accent-hi text-micro">
                            <Pin className="w-2.5 h-2.5" />
                            <span>PIN</span>
                          </span>
                        )}
                        {m.deliveryState && m.deliveryState !== "sent" && (
                          <span
                            title={m.deliveryError ?? "Queued for automatic delivery retry"}
                            className={`inline-flex items-center gap-0.5 px-1 border text-micro uppercase ${
                              m.deliveryState === "failed"
                                ? "border-status-critical/55 text-status-warning"
                                : "border-status-active/55 text-status-active"
                            }`}
                          >
                            {m.deliveryState === "failed" ? "RETRY NEEDED" : "QUEUED"}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-ink-tertiary shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenReactionPickerMsgId((cur) =>
                              cur === m.id ? null : m.id
                            )
                          }
                          title="Add tactical reaction"
                          className={`${
                            pickerOpen
                              ? "text-accent-hi"
                              : "opacity-0 group-hover:opacity-100 hover:text-accent-hi"
                          } cursor-pointer transition-opacity`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyTo(m)}
                          title="Reply with quote"
                          className="opacity-0 group-hover:opacity-100 hover:text-accent-hi cursor-pointer transition-opacity"
                        >
                          <Reply className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePin(m.id)}
                          title={isPinned ? "Unpin message" : "Pin message"}
                          className={`${
                            isPinned
                              ? "text-accent-hi"
                              : "opacity-0 group-hover:opacity-100 hover:text-accent-hi"
                          } cursor-pointer transition-opacity`}
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <span>{formatShortTime(m.createdAt)}</span>
                        {isMine && (
                          <button
                            type="button"
                            title="Delete message"
                            onClick={() => void handleDelete(m.id)}
                            className="opacity-0 group-hover:opacity-100 text-ink-secondary hover:text-status-warning transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        {m.text && (() => {
                          const { cleanText, jumpView } = extractJumpTag(m.text);
                          return (
                            <div className="space-y-1.5">
                              {cleanText.trim() && (
                                <>
                                  <div
                                    className={`text-xs font-sans leading-relaxed whitespace-pre-wrap ${
                                      m.decryptionFailed
                                        ? "text-status-warning italic"
                                        : "text-ink"
                                    }`}
                                  >
                                    {cleanText.trim()}
                                  </div>
                                  {!m.decryptionFailed && (
                                    <CommsMessageTranslator
                                      messageId={m.id}
                                      body={cleanText.trim()}
                                    />
                                  )}
                                </>
                              )}
                              {jumpView && (
                                <button
                                  type="button"
                                  onClick={() => setActiveView(jumpView)}
                                  className="px-2.5 py-1 border border-accent/55 bg-accent/12 text-micro font-mono-tabular uppercase text-accent-hi hover:bg-accent/25 cursor-pointer"
                                >
                                  Open {labelForJumpView(jumpView, activeSystemName)} →
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                      <div className="flex items-center gap-1.5 text-micro text-ink-tertiary shrink-0 pt-0.5">
                        {m.encrypted && m.decryptionFailed && (
                          <span title={lockTooltip} className="text-status-warning">
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setOpenReactionPickerMsgId((cur) =>
                              cur === m.id ? null : m.id
                            )
                          }
                          title="Add tactical reaction"
                          className={`${
                            pickerOpen
                              ? "text-accent-hi"
                              : "opacity-0 group-hover:opacity-100 hover:text-accent-hi"
                          } cursor-pointer transition-opacity`}
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyTo(m)}
                          title="Reply with quote"
                          className="opacity-0 group-hover:opacity-100 hover:text-accent-hi cursor-pointer transition-opacity"
                        >
                          <Reply className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePin(m.id)}
                          title={isPinned ? "Unpin message" : "Pin message"}
                          className="opacity-0 group-hover:opacity-100 hover:text-accent-hi cursor-pointer transition-opacity"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity">
                          {formatShortTime(m.createdAt)}
                        </span>
                        {isMine && (
                          <button
                            type="button"
                            title="Delete message"
                            onClick={() => void handleDelete(m.id)}
                            className="opacity-0 group-hover:opacity-100 text-ink-secondary hover:text-status-warning transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {!isGroupedContinuation && m.text && (() => {
                    const { cleanText, jumpView } = extractJumpTag(m.text);
                    const lines = cleanText.split("\n");
                    const quoteLines: string[] = [];
                    let bodyStart = 0;
                    while (bodyStart < lines.length && lines[bodyStart].startsWith("> ")) {
                      quoteLines.push(lines[bodyStart].slice(2));
                      bodyStart++;
                    }
                    const bodyText = lines.slice(bodyStart).join("\n").trim();
                    return (
                      <div className="mt-1.5 space-y-2">
                        {quoteLines.length > 0 && (
                          <div className="border-l-2 border-accent/60 bg-surface-canvas px-2.5 py-1 text-micro font-mono-tabular text-ink-secondary truncate">
                            {quoteLines.join(" ")}
                          </div>
                        )}
                        {bodyText && (
                          <>
                            <div
                              className={`text-xs font-sans leading-relaxed whitespace-pre-wrap ${
                                m.decryptionFailed ? "text-status-warning italic" : "text-ink"
                              }`}
                            >
                              {bodyText}
                            </div>
                            {!m.decryptionFailed && (
                              <CommsMessageTranslator
                                messageId={m.id}
                                body={bodyText}
                              />
                            )}
                          </>
                        )}
                        {jumpView && (
                          <button
                            type="button"
                            onClick={() => setActiveView(jumpView)}
                            className="px-2.5 py-1 border border-accent/55 bg-accent/12 text-micro font-mono-tabular uppercase text-accent-hi hover:bg-accent/25 cursor-pointer"
                          >
                            Open {labelForJumpView(jumpView, activeSystemName)} →
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {m.attachment && m.attachment.kind === "poll" && (() => {
                    const poll = m.attachment;
                    const tallyMap = syncedPollTallies[m.id] ?? {};
                    const entries = Object.entries(tallyMap);
                    const myChoice = tallyMap[myUserId]?.idx;
                    const totalVotes = entries.length;
                    return (
                      <div className="mt-2.5 p-3 bg-surface-canvas border border-accent/45 space-y-2 max-w-lg">
                        <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-wider text-accent-hi">
                          <span className="inline-flex items-center gap-1.5">
                            <BarChart2 className="w-3.5 h-3.5" />
                            <span>Squadron Directive Poll (Synced)</span>
                          </span>
                          <span className="text-ink-secondary">
                            {totalVotes} vote{totalVotes === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-ink">
                          {poll.question}
                        </div>
                        <div className="space-y-1.5">
                          {poll.options.map((opt, idx) => {
                            const voters = entries
                              .filter(([, v]) => v.idx === idx)
                              .map(([, v]) => v.cmdr);
                            const count = voters.length;
                            const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                            const picked = myChoice === idx;
                            return (
                              <button
                                key={`${opt}-${idx}`}
                                type="button"
                                title={
                                  voters.length > 0
                                    ? `Voted by: ${voters.join(", ")}`
                                    : "Click to vote"
                                }
                                onClick={() => void castPollVote(m.id, idx)}
                                className={`relative w-full text-left px-2.5 py-1.5 border overflow-hidden cursor-pointer transition-colors ${
                                  picked
                                    ? "border-status-complete text-ink"
                                    : "border-hairline hover:border-accent/60 text-ink"
                                }`}
                              >
                                <div
                                  style={{ width: `${pct}%` }}
                                  className={`absolute inset-y-0 left-0 transition-all ${
                                    picked ? "bg-status-complete/25" : "bg-accent/15"
                                  }`}
                                />
                                <div className="relative flex items-center justify-between gap-2 text-caption">
                                  <span>{opt}</span>
                                  <span className="text-micro text-ink-secondary">
                                    {count} ({pct}%)
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {m.attachment && m.attachment.kind === "wing_beacon" && (() => {
                    const bcn = m.attachment;
                    return (
                      <div className="mt-2.5 p-3 bg-surface-canvas border border-accent-hi/55 space-y-2 max-w-lg">
                        <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-wider">
                          <span className="inline-flex items-center gap-1.5 text-accent-hi">
                            <Navigation className="w-3.5 h-3.5" />
                            <span>Live Wing Beacon · {bcn.systemName}</span>
                          </span>
                          <span className="text-status-complete">{bcn.shipType}</span>
                        </div>
                        <div className="text-xs text-ink font-semibold">
                          {bcn.objective}
                        </div>
                        <div className="text-micro text-ink-secondary flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>LOC: {bcn.locationLabel}</span>
                          <span>CARGO: {bcn.cargoSummary}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-micro">
                          {bcn.bodyId != null && (
                            <button
                              type="button"
                              onClick={() => openAttachmentTarget(bcn)}
                              className="px-2.5 py-1 border border-accent/60 bg-accent/15 hover:bg-accent/25 text-accent-hi uppercase inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3" />
                              <span>Focus in 3D Map</span>
                            </button>
                          )}
                          {voiceSnap.status !== "connected" && (
                            <button
                              type="button"
                              onClick={() => void handleToggleNativeVoice()}
                              className="px-2.5 py-1 border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/25 text-status-complete uppercase inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Headphones className="w-3 h-3" />
                              <span>Rally in Voice Wing</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {m.attachment &&
                    m.attachment.kind !== "poll" &&
                    m.attachment.kind !== "wing_beacon" && (
                    <button
                      type="button"
                      onClick={() => openAttachmentTarget(m.attachment!)}
                      className="mt-2 px-2.5 py-1.5 bg-surface-canvas border border-line-strong hover:border-accent text-left inline-flex items-center gap-2 text-caption font-mono-tabular cursor-pointer"
                    >
                      {m.attachment.kind === "body" && (
                        <>
                          <Crosshair className="w-3.5 h-3.5 text-accent-hi shrink-0" />
                          <span className="text-ink">
                            {m.attachment.name}
                          </span>
                          {m.attachment.subType && (
                            <span className="text-ink-secondary">
                              · {m.attachment.subType}
                            </span>
                          )}
                        </>
                      )}
                      {m.attachment.kind === "depot" && (
                        <>
                          <Hammer className="w-3.5 h-3.5 text-status-active shrink-0" />
                          <span className="text-ink">
                            {m.attachment.stationName}
                          </span>
                          <span className="text-status-active">
                            · {(m.attachment.progress * 100).toFixed(1)}%
                          </span>
                          {m.attachment.topShortage && (
                            <span className="text-ink-secondary">
                              · {m.attachment.topShortage}
                            </span>
                          )}
                        </>
                      )}
                      {m.attachment.kind === "carrier" && (
                        <>
                          <Ship className="w-3.5 h-3.5 text-accent shrink-0" />
                          <span className="text-ink">
                            {m.attachment.callsign}
                            {m.attachment.name ? ` // ${m.attachment.name}` : ""}
                          </span>
                          {m.attachment.parkedBody && (
                            <span className="text-accent-hi">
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
                            className="max-w-[280px] max-h-[160px] object-cover border border-hairline"
                          />
                          <span className="text-micro text-status-complete">
                            {m.attachment.bodyName ?? m.attachment.systemName ?? "HIP 88323"}
                            {m.attachment.latitudeDeg != null && m.attachment.longitudeDeg != null
                              ? ` (${m.attachment.latitudeDeg.toFixed(1)}°, ${m.attachment.longitudeDeg.toFixed(1)}°)`
                              : ""}
                          </span>
                        </div>
                      )}
                    </button>
                  )}

                  {/* Plan 95 M95.4: Synced Monochrome Tactical Icon Reactions */}
                  {(activeBuckets.length > 0 || pickerOpen) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-micro">
                      {activeBuckets.map(({ key, label, Icon, count, mine, cmdrs }) => (
                        <button
                          key={key}
                          type="button"
                          title={`${label} — ${cmdrs.join(", ")}`}
                          onClick={() => void handleToggleReaction(m.id, key)}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 border cursor-pointer transition-colors ${
                            mine
                              ? "border-accent/65 bg-accent/15 text-accent-hi"
                              : "border-hairline bg-surface-canvas text-ink-secondary hover:border-line-strong hover:text-ink"
                          }`}
                        >
                          <Icon className="w-3 h-3 shrink-0" />
                          <span className="tabular-nums">{count}</span>
                        </button>
                      ))}
                      {pickerOpen && (
                        <div className="inline-flex items-center gap-0.5 px-1 py-0.5 border border-line-strong bg-surface-canvas">
                          {reactionBuckets.map(({ key, label, Icon, mine }) => (
                            <button
                              key={key}
                              type="button"
                              title={label}
                              aria-label={label}
                              onClick={() => void handleToggleReaction(m.id, key)}
                              className={`p-1 cursor-pointer transition-colors ${
                                mine
                                  ? "bg-accent/20 text-accent-hi"
                                  : "text-ink-secondary hover:bg-surface-hover hover:text-ink"
                              }`}
                            >
                              <Icon className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            });
          })()}
        </div>

        {/* Composer + Telemetry Card Attachment Bar */}
        <div className="border-t border-hairline bg-surface-panel p-3 space-y-2 shrink-0">
          {replyTo && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-surface-canvas border border-accent/40 text-micro font-mono-tabular text-ink-secondary">
              <span className="truncate">
                <Reply className="w-3 h-3 inline mr-1 text-accent-hi" />
                Replying to <strong className="text-ink">{replyTo.senderCmdr}</strong>:{" "}
                {replyTo.text.slice(0, 80)}
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="text-ink-secondary hover:text-ink cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-ink-tertiary inline-flex items-center gap-1">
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
                    ? "border-accent bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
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
                    ? "border-status-active bg-status-active/15 text-status-active"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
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
                    ? "border-accent bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                + Carrier ({carriers.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  setPickerMode(pickerMode === "poll" ? "none" : "poll")
                }
                className={`px-2 py-0.5 border cursor-pointer ${
                  pickerMode === "poll"
                    ? "border-status-complete bg-status-complete/15 text-status-complete"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                + Poll
              </button>
              <button
                type="button"
                onClick={handleStageWingBeacon}
                className="px-2 py-0.5 border border-accent-hi/50 bg-accent-hi/10 text-accent-hi hover:bg-accent-hi/20 cursor-pointer"
              >
                + Drop Wing Beacon
              </button>
            </div>

            {stagedAttachment && (
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-accent/50 bg-accent/12 text-accent-hi">
                <span>
                  Pinned:{" "}
                  {stagedAttachment.kind === "body"
                    ? stagedAttachment.name
                    : stagedAttachment.kind === "depot"
                      ? stagedAttachment.stationName
                      : stagedAttachment.kind === "carrier"
                        ? stagedAttachment.callsign
                        : stagedAttachment.kind === "poll"
                          ? `Poll: ${stagedAttachment.question}`
                          : stagedAttachment.kind === "wing_beacon"
                            ? `Beacon: ${stagedAttachment.locationLabel}`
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

          {pickerMode === "poll" && (
            <div className="p-2.5 bg-surface-canvas border border-status-complete/45 space-y-2 font-mono-tabular text-caption">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder={`Directive / Poll question (e.g. Next ${activeSystemName} build?)`}
                  className="bg-surface-panel border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-status-complete"
                />
                <input
                  type="text"
                  value={pollOptionsRaw}
                  onChange={(e) => setPollOptionsRaw(e.target.value)}
                  placeholder="Options separated by commas (2–5)"
                  className="bg-surface-panel border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-status-complete"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const q = pollQuestion.trim();
                    const opts = pollOptionsRaw
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .slice(0, 5);
                    if (!q || opts.length < 2) return;
                    setStagedAttachment({
                      kind: "poll",
                      question: q,
                      options: opts,
                    });
                    setPollQuestion("");
                    setPickerMode("none");
                  }}
                  className="px-3 py-1 border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/25 text-status-complete text-micro uppercase cursor-pointer"
                >
                  Attach Poll to Post
                </button>
              </div>
            </div>
          )}

          {pickerMode !== "none" && pickerMode !== "poll" && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 bg-surface-canvas border border-hairline font-mono-tabular text-micro">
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
                    className="px-2 py-0.5 border border-hairline bg-surface-panel text-ink hover:border-accent cursor-pointer"
                  >
                    {shortBodyLabel(b.name, activeSystemName)}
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
                      className="px-2 py-0.5 border border-hairline bg-surface-panel text-status-active hover:border-status-active cursor-pointer"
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
                            ? shortBodyLabel(parked.name, activeSystemName)
                            : c.currentSystem ?? undefined,
                        });
                        setPickerMode("none");
                      }}
                      className="px-2 py-0.5 border border-hairline bg-surface-panel text-accent-hi hover:border-accent cursor-pointer"
                    >
                      {c.callsign} {c.name ? `// ${c.name}` : ""}
                    </button>
                  );
                })}
            </div>
          )}

          {(typingByRoom[activeCommsRoomId] ?? []).length > 0 && (
            <div className="text-micro font-mono-tabular text-accent-hi pb-1">
              {(typingByRoom[activeCommsRoomId] ?? [])
                .map((t) => `CMDR ${t.cmdrName}`)
                .join(", ")}{" "}
              {(typingByRoom[activeCommsRoomId] ?? []).length === 1 ? "is" : "are"} typing...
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
              onChange={(e) => {
                const next = e.target.value;
                setDraft(next);
                if (next.trim().length > 0 && profile?.cmdrName) {
                  emitTypingIndicator(activeCommsRoomId, profile.cmdrName);
                }
              }}
              placeholder={
                isDmRoom
                  ? activeDmPeer?.userId === myUserId
                    ? "Write a private note..."
                    : "Write an encrypted message..."
                  : activeDepotThread
                    ? `Coordinate hauling for ${activeDepotThread.stationName}...`
                    : `Dispatch to #${activeChannel?.name ?? "colony-ops"}...`
              }
              className="flex-1 bg-surface-canvas border border-hairline px-3 py-2 text-xs font-mono-tabular text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={sending || (!draft.trim() && !stagedAttachment)}
              className={`px-3.5 py-2 border text-xs font-mono-tabular uppercase inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                isDmRoom
                  ? "border-status-complete/60 bg-status-complete/15 text-status-complete hover:bg-status-complete/25"
                  : "border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25"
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

      {/* Custom Diegetic Voice Wing Microphone Authorization Modal (Replaces Native WebView2 Popup) */}
      {micConsentOpen && (
        <div
          className="fixed inset-0 z-[95] bg-surface-canvas/80 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMicConsentOpen(false);
          }}
        >
          <div className="w-full max-w-md bg-surface-panel border border-line-strong shadow-[0_24px_64px_rgba(0,0,0,0.85)] font-mono-tabular">
            <div className="px-4 py-3 border-b border-hairline bg-surface-elevated flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
                <Mic className="w-4 h-4 text-status-complete" />
                <span>YTEC Comms // Audio Uplink Authorization</span>
              </div>
              <button
                type="button"
                onClick={() => setMicConsentOpen(false)}
                className="text-ink-secondary hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs font-sans text-ink leading-relaxed">
                Allow <strong className="text-ink">YKE Network</strong> to access your microphone for the Squadron Voice Wing. Audio streams peer-to-peer over DTLS-SRTP encrypted WebRTC and is never recorded or stored on any server.
              </p>
              <div className="flex items-center justify-end gap-2 pt-1 text-caption">
                <button
                  type="button"
                  onClick={() => setMicConsentOpen(false)}
                  className="px-3 py-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      window.localStorage.setItem("airelic.voice.micConsent.v1", "1");
                    } catch {
                      // ignore
                    }
                    setMicConsentOpen(false);
                    void joinNativeVoiceDirect();
                  }}
                  className="px-3.5 py-1.5 border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/25 text-status-complete uppercase inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Authorize &amp; Join Voice</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
