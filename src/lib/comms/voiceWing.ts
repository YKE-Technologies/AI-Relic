import type { RealtimeAuthTicket } from "../ipc";

export interface VoicePeerState {
  userId: string;
  cmdrName: string;
  connected: boolean;
  connectionState: "connecting" | "connected" | "reconnecting" | "failed";
  muted: boolean;
  volume: number; // 0.0 .. 2.0
  hasVideo: boolean;
}

export interface VoiceJoinOptions {
  /** Optional custom STUN/TURN servers (e.g. self-hosted coturn) merged with default STUN. */
  extraIceServers?: RTCIceServer[];
  /** Optional ticket refresher used to rotate the WebSocket JWT every 45 minutes. */
  fetchFreshTicket?: () => Promise<RealtimeAuthTicket | null>;
}

export interface RemoteScreenStream {
  userId: string;
  cmdrName: string;
  stream: MediaStream;
}

export interface VoiceWingSnapshot {
  status: "disconnected" | "connecting" | "connected" | "error";
  error: string | null;
  micMuted: boolean;
  deafened: boolean;
  radioFilter: boolean;
  screenSharing: boolean;
  localScreenStream: MediaStream | null;
  remoteScreens: RemoteScreenStream[];
  peers: VoicePeerState[];
}

interface SignalPayload {
  kind: "join" | "leave" | "offer" | "answer" | "ice" | "mute" | "screen_stop";
  fromId: string;
  fromCmdr: string;
  toId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  muted?: boolean;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

const MAX_ICE_RESTARTS = 2;

interface PeerConnEntry {
  userId: string;
  cmdrName: string;
  pc: RTCPeerConnection;
  connected: boolean;
  connectionState: VoicePeerState["connectionState"];
  iceRestartCount: number;
  iceRestartTimer: ReturnType<typeof setTimeout> | null;
  muted: boolean;
  volume: number;
  audioEl: HTMLAudioElement;
  gainNode?: GainNode;
  bandpassNode?: BiquadFilterNode;
  videoSender?: RTCRtpSender | null;
  remoteVideoStream?: MediaStream | null;
  pendingIce: RTCIceCandidateInit[];
}

/**
 * Stage A Native Built-In VOIP (Plan 13 + hardened NAT/ICE recovery):
 * P2P WebRTC audio + screen-share mesh using Supabase Realtime Broadcast for SDP/ICE signaling.
 * Supports configurable TURN/STUN relays, automatic ICE restart on transient drops, and
 * 45-minute JWT refresh on the signaling WebSocket.
 */
export class VoiceWingClient {
  private ws: WebSocket | null = null;
  private hbTimer: ReturnType<typeof setInterval> | null = null;
  private tokenTimer: ReturnType<typeof setInterval> | null = null;
  private localStream: MediaStream | null = null;
  private localScreenStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private peers = new Map<string, PeerConnEntry>();
  /** Plan 55 M55.1 (D1): Queue ICE candidates arriving before a peer entry exists. */
  private earlyIce = new Map<string, RTCIceCandidateInit[]>();
  private iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS;
  private fetchFreshTicket: (() => Promise<RealtimeAuthTicket | null>) | null = null;
  private refCounter = 1;
  private joinRef = "1";
  private joinNonce = 0;
  private ticket: RealtimeAuthTicket | null = null;
  private selfCmdr = "YTEC Pilot";
  private status: VoiceWingSnapshot["status"] = "disconnected";
  private error: string | null = null;
  private micMuted = false;
  private deafened = false;
  private radioFilter = false;
  private onChange: (snap: VoiceWingSnapshot) => void;

  constructor(onChange: (snap: VoiceWingSnapshot) => void) {
    this.onChange = onChange;
  }

  private emit() {
    const remoteScreens: RemoteScreenStream[] = [];
    for (const p of this.peers.values()) {
      if (p.remoteVideoStream) {
        remoteScreens.push({
          userId: p.userId,
          cmdrName: p.cmdrName,
          stream: p.remoteVideoStream,
        });
      }
    }
    this.onChange({
      status: this.status,
      error: this.error,
      micMuted: this.micMuted,
      deafened: this.deafened,
      radioFilter: this.radioFilter,
      screenSharing: Boolean(this.localScreenStream),
      localScreenStream: this.localScreenStream,
      remoteScreens,
      peers: Array.from(this.peers.values()).map((p) => ({
        userId: p.userId,
        cmdrName: p.cmdrName,
        connected: p.connected,
        connectionState: p.connectionState,
        muted: p.muted,
        volume: p.volume,
        hasVideo: Boolean(p.remoteVideoStream),
      })),
    });
  }

  async join(
    ticket: RealtimeAuthTicket,
    cmdrName: string,
    options?: VoiceJoinOptions
  ): Promise<void> {
    this.leave();
    const myNonce = ++this.joinNonce;
    this.ticket = ticket;
    this.selfCmdr = cmdrName || "YTEC Pilot";
    this.iceServers = [
      ...DEFAULT_ICE_SERVERS,
      ...(options?.extraIceServers ?? []),
    ];
    this.fetchFreshTicket = options?.fetchFreshTicket ?? null;
    this.status = "connecting";
    this.error = null;
    this.emit();

    if (!navigator.mediaDevices?.getUserMedia) {
      this.status = "error";
      this.error = "Microphone access unavailable in this runtime.";
      this.emit();
      return;
    }

    let acquiredStream: MediaStream;
    try {
      acquiredStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (e) {
      if (myNonce !== this.joinNonce) return;
      this.status = "error";
      this.error =
        e instanceof Error
          ? `Mic permission failed: ${e.message}`
          : "Microphone permission denied.";
      this.emit();
      return;
    }

    if (myNonce !== this.joinNonce) {
      for (const t of acquiredStream.getTracks()) {
        t.stop();
      }
      return;
    }
    this.localStream = acquiredStream;

    try {
      this.audioCtx = new AudioContext();
    } catch {
      this.audioCtx = null;
    }

    const baseWs = ticket.supabaseUrl
      .trim()
      .replace(/^https:\/\//i, "wss://")
      .replace(/^http:\/\//i, "ws://")
      .replace(/\/+$/, "");
    const wsUrl = `${baseWs}/realtime/v1/websocket?apikey=${encodeURIComponent(
      ticket.anonKey
    )}&vsn=1.0.0`;

    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.joinRef = String(this.refCounter++);
      ws.send(
        JSON.stringify({
          topic: "realtime:ytec-voice-wing",
          event: "phx_join",
          payload: {
            config: {
              broadcast: { self: false, ack: false },
            },
            access_token: ticket.accessToken,
          },
          ref: this.joinRef,
          join_ref: this.joinRef,
        })
      );

      this.hbTimer = globalThis.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              topic: "phoenix",
              event: "heartbeat",
              payload: {},
              ref: String(this.refCounter++),
            })
          );
        }
      }, 25_000);

      if (this.fetchFreshTicket) {
        this.tokenTimer = globalThis.setInterval(() => {
          if (this.ws !== ws || ws.readyState !== WebSocket.OPEN || !this.fetchFreshTicket) {
            return;
          }
          void this.fetchFreshTicket()
            .then((fresh) => {
              if (!fresh || this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
              this.ticket = fresh;
              ws.send(
                JSON.stringify({
                  topic: "realtime:ytec-voice-wing",
                  event: "access_token",
                  payload: { access_token: fresh.accessToken },
                  ref: String(this.refCounter++),
                  join_ref: this.joinRef,
                })
              );
            })
            .catch(() => {});
        }, 45 * 60 * 1000);
      }

      this.status = "connected";
      this.emit();
      this.sendSignal({
        kind: "join",
        fromId: ticket.userId,
        fromCmdr: this.selfCmdr,
        muted: this.micMuted,
      });
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          event?: string;
          payload?: { event?: string; payload?: SignalPayload };
        };
        if (msg.event === "broadcast" && msg.payload?.payload) {
          void this.handleSignal(msg.payload.payload);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      this.status = "error";
      this.error = "Voice signaling WebSocket error.";
      this.emit();
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.leave();
    };
  }

  private sendSignal(payload: SignalPayload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        topic: "realtime:ytec-voice-wing",
        event: "broadcast",
        payload: {
          type: "broadcast",
          event: "voice_signal",
          payload,
        },
        ref: String(this.refCounter++),
      })
    );
  }

  private ensurePeer(remoteId: string, remoteCmdr: string): PeerConnEntry {
    const existing = this.peers.get(remoteId);
    if (existing) {
      if (remoteCmdr) existing.cmdrName = remoteCmdr;
      return existing;
    }

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const audioEl = document.createElement("audio");
    audioEl.autoplay = true;
    audioEl.muted = this.deafened;

    const queuedEarlyIce = this.earlyIce.get(remoteId) ?? [];
    this.earlyIce.delete(remoteId);

    const entry: PeerConnEntry = {
      userId: remoteId,
      cmdrName: remoteCmdr || "YTEC Pilot",
      pc,
      connected: false,
      connectionState: "connecting",
      iceRestartCount: 0,
      iceRestartTimer: null,
      muted: false,
      volume: 1.0,
      audioEl,
      pendingIce: queuedEarlyIce,
    };

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }
    if (this.localScreenStream) {
      const vt = this.localScreenStream.getVideoTracks()[0];
      if (vt) {
        entry.videoSender = pc.addTrack(vt, this.localScreenStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.ticket) {
        this.sendSignal({
          kind: "ice",
          fromId: this.ticket.userId,
          fromCmdr: this.selfCmdr,
          toId: remoteId,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    const clearRestartTimer = () => {
      if (entry.iceRestartTimer !== null) {
        globalThis.clearTimeout(entry.iceRestartTimer);
        entry.iceRestartTimer = null;
      }
    };

    const attemptIceRestart = async () => {
      if (this.peers.get(remoteId) !== entry || !this.ticket) return;
      if (entry.iceRestartCount >= MAX_ICE_RESTARTS) {
        entry.connectionState = "failed";
        this.removePeer(remoteId);
        return;
      }
      entry.iceRestartCount += 1;
      entry.connectionState = "reconnecting";
      this.emit();
      try {
        if (typeof entry.pc.restartIce === "function") {
          entry.pc.restartIce();
        }
        const offer = await entry.pc.createOffer({ iceRestart: true });
        await entry.pc.setLocalDescription(offer);
        this.sendSignal({
          kind: "offer",
          fromId: this.ticket.userId,
          fromCmdr: this.selfCmdr,
          toId: remoteId,
          sdp: offer,
        });
      } catch {
        // Wait for connectionState transition or peer renegotiation
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "connected") {
        clearRestartTimer();
        entry.connected = true;
        entry.connectionState = "connected";
        entry.iceRestartCount = 0;
        this.emit();
      } else if (state === "disconnected") {
        entry.connected = false;
        entry.connectionState = "reconnecting";
        this.emit();
        if (entry.iceRestartTimer === null) {
          entry.iceRestartTimer = globalThis.setTimeout(() => {
            entry.iceRestartTimer = null;
            if (entry.pc.connectionState === "disconnected") {
              void attemptIceRestart();
            }
          }, 4_000);
        }
      } else if (state === "failed") {
        clearRestartTimer();
        entry.connected = false;
        if (entry.iceRestartCount < MAX_ICE_RESTARTS) {
          void attemptIceRestart();
        } else {
          this.removePeer(remoteId);
        }
      } else if (state === "closed") {
        clearRestartTimer();
        this.removePeer(remoteId);
      } else {
        entry.connected = false;
        entry.connectionState = "connecting";
        this.emit();
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      if (ev.track.kind === "video") {
        entry.remoteVideoStream = stream;
        ev.track.onended = () => {
          entry.remoteVideoStream = null;
          this.emit();
        };
        this.emit();
        return;
      }
      if (this.audioCtx) {
        try {
          const src = this.audioCtx.createMediaStreamSource(stream);
          const bandpass = this.audioCtx.createBiquadFilter();
          bandpass.type = this.radioFilter ? "bandpass" : "allpass";
          bandpass.frequency.value = 1400;
          bandpass.Q.value = 1.2;
          const gain = this.audioCtx.createGain();
          gain.gain.value = this.deafened ? 0 : entry.volume;
          src.connect(bandpass);
          bandpass.connect(gain);
          gain.connect(this.audioCtx.destination);
          entry.bandpassNode = bandpass;
          entry.gainNode = gain;
          // Mute raw element so audio only plays through Web Audio graph
          audioEl.srcObject = stream;
          audioEl.muted = true;
          void audioEl.play().catch(() => {});
          return;
        } catch {
          // fall back to plain HTMLAudioElement
        }
      }
      audioEl.srcObject = stream;
      audioEl.volume = Math.min(1, entry.volume);
      audioEl.muted = this.deafened;
      void audioEl.play().catch(() => {});
    };

    this.peers.set(remoteId, entry);
    this.emit();
    return entry;
  }

  private removePeer(remoteId: string) {
    this.earlyIce.delete(remoteId);
    const entry = this.peers.get(remoteId);
    if (!entry) return;
    if (entry.iceRestartTimer !== null) {
      globalThis.clearTimeout(entry.iceRestartTimer);
      entry.iceRestartTimer = null;
    }
    try {
      entry.pc.close();
    } catch {
      // ignore
    }
    entry.audioEl.srcObject = null;
    this.peers.delete(remoteId);
    this.emit();
  }

  private async handleSignal(sig: SignalPayload) {
    if (!this.ticket) return;
    if (sig.fromId === this.ticket.userId) return;
    if (sig.toId && sig.toId !== this.ticket.userId) return;

    if (sig.kind === "leave") {
      this.removePeer(sig.fromId);
      return;
    }

    if (sig.kind === "mute") {
      const p = this.peers.get(sig.fromId);
      if (p) {
        p.muted = Boolean(sig.muted);
        this.emit();
      }
      return;
    }

    if (sig.kind === "screen_stop") {
      const p = this.peers.get(sig.fromId);
      if (p) {
        p.remoteVideoStream = null;
        this.emit();
      }
      return;
    }

    if (sig.kind === "join") {
      // Existing participant initiates WebRTC offer to newcomer
      const entry = this.ensurePeer(sig.fromId, sig.fromCmdr);
      entry.muted = Boolean(sig.muted);
      try {
        const offer = await entry.pc.createOffer();
        await entry.pc.setLocalDescription(offer);
        this.sendSignal({
          kind: "offer",
          fromId: this.ticket.userId,
          fromCmdr: this.selfCmdr,
          toId: sig.fromId,
          sdp: offer,
        });
      } catch {
        // ignore negotiation race
      }
      return;
    }

    if (sig.kind === "offer" && sig.sdp) {
      const entry = this.ensurePeer(sig.fromId, sig.fromCmdr);
      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        await this.flushPendingIce(entry);
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        this.sendSignal({
          kind: "answer",
          fromId: this.ticket.userId,
          fromCmdr: this.selfCmdr,
          toId: sig.fromId,
          sdp: answer,
        });
      } catch {
        // ignore negotiation race
      }
      return;
    }

    if (sig.kind === "answer" && sig.sdp) {
      const entry = this.peers.get(sig.fromId);
      if (!entry) return;
      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        await this.flushPendingIce(entry);
      } catch {
        // ignore
      }
      return;
    }

    if (sig.kind === "ice" && sig.candidate) {
      const entry = this.peers.get(sig.fromId);
      if (!entry) {
        const queue = this.earlyIce.get(sig.fromId) ?? [];
        if (queue.length < 64) {
          queue.push(sig.candidate);
          this.earlyIce.set(sig.fromId, queue);
        }
        return;
      }
      if (!entry.pc.remoteDescription) {
        entry.pendingIce.push(sig.candidate);
        return;
      }
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
      } catch {
        // ignore
      }
    }
  }

  private async flushPendingIce(entry: PeerConnEntry) {
    if (entry.pendingIce.length === 0) return;
    const queued = entry.pendingIce.splice(0, entry.pendingIce.length);
    for (const candidate of queued) {
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale candidate
      }
    }
  }

  setMicMuted(muted: boolean) {
    this.micMuted = muted;
    if (this.localStream) {
      for (const t of this.localStream.getAudioTracks()) {
        t.enabled = !muted;
      }
    }
    if (this.ticket) {
      this.sendSignal({
        kind: "mute",
        fromId: this.ticket.userId,
        fromCmdr: this.selfCmdr,
        muted,
      });
    }
    this.emit();
  }

  setDeafened(deafened: boolean) {
    this.deafened = deafened;
    for (const p of this.peers.values()) {
      if (p.gainNode) {
        p.gainNode.gain.value = deafened ? 0 : p.volume;
      } else {
        p.audioEl.muted = deafened;
      }
    }
    this.emit();
  }

  setRadioFilter(enabled: boolean) {
    this.radioFilter = enabled;
    for (const p of this.peers.values()) {
      if (p.bandpassNode) {
        p.bandpassNode.type = enabled ? "bandpass" : "allpass";
      }
    }
    this.emit();
  }

  setPeerVolume(userId: string, volume: number) {
    const p = this.peers.get(userId);
    if (!p) return;
    p.volume = Math.max(0, Math.min(2.0, volume));
    if (p.gainNode) {
      p.gainNode.gain.value = this.deafened ? 0 : p.volume;
    } else {
      p.audioEl.volume = Math.min(1, p.volume);
    }
    this.emit();
  }

  async startScreenShare(): Promise<void> {
    if (this.status !== "connected" || !this.ticket) return;
    if (this.localScreenStream) {
      this.stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      this.error = "Screen sharing is unavailable in this runtime.";
      this.emit();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 24, max: 30 }, width: { max: 1920 } },
        audio: false,
      });
      this.localScreenStream = stream;
      const vt = stream.getVideoTracks()[0];
      if (vt) {
        vt.onended = () => this.stopScreenShare();
        for (const p of this.peers.values()) {
          p.videoSender = p.pc.addTrack(vt, stream);
          try {
            const offer = await p.pc.createOffer();
            await p.pc.setLocalDescription(offer);
            this.sendSignal({
              kind: "offer",
              fromId: this.ticket.userId,
              fromCmdr: this.selfCmdr,
              toId: p.userId,
              sdp: offer,
            });
          } catch {
            // ignore renegotiation race
          }
        }
      }
      this.error = null;
      this.emit();
    } catch (e) {
      // User cancelled picker or permission denied
      if (e instanceof Error && e.name !== "NotAllowedError" && e.name !== "AbortError") {
        this.error = `Screen share failed: ${e.message}`;
        this.emit();
      }
    }
  }

  stopScreenShare() {
    if (!this.localScreenStream) return;
    for (const t of this.localScreenStream.getTracks()) {
      t.stop();
    }
    this.localScreenStream = null;
    for (const p of this.peers.values()) {
      if (p.videoSender) {
        try {
          p.pc.removeTrack(p.videoSender);
        } catch {
          // ignore
        }
        p.videoSender = null;
        if (this.ticket && this.status === "connected") {
          void p.pc
            .createOffer()
            .then(async (offer) => {
              await p.pc.setLocalDescription(offer);
              if (this.ticket) {
                this.sendSignal({
                  kind: "offer",
                  fromId: this.ticket.userId,
                  fromCmdr: this.selfCmdr,
                  toId: p.userId,
                  sdp: offer,
                });
              }
            })
            .catch(() => {});
        }
      }
    }
    if (this.ticket) {
      this.sendSignal({
        kind: "screen_stop",
        fromId: this.ticket.userId,
        fromCmdr: this.selfCmdr,
      });
    }
    this.emit();
  }

  leave() {
    this.joinNonce += 1;
    this.stopScreenShare();
    if (this.ticket && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendSignal({
        kind: "leave",
        fromId: this.ticket.userId,
        fromCmdr: this.selfCmdr,
      });
    }
    if (this.hbTimer !== null) {
      globalThis.clearInterval(this.hbTimer);
      this.hbTimer = null;
    }
    if (this.tokenTimer !== null) {
      globalThis.clearInterval(this.tokenTimer);
      this.tokenTimer = null;
    }
    this.fetchFreshTicket = null;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    for (const id of Array.from(this.peers.keys())) {
      this.removePeer(id);
    }
    this.earlyIce.clear();
    if (this.localStream) {
      for (const t of this.localStream.getTracks()) {
        t.stop();
      }
      this.localStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.status = "disconnected";
    this.error = null;
    this.emit();
  }
}
