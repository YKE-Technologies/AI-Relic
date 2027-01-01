import { describe, expect, it, vi, afterEach } from "vitest";
import { VoiceWingClient, type VoiceWingSnapshot } from "../voiceWing";
import type { RealtimeAuthTicket } from "../../ipc";

const TICKET: RealtimeAuthTicket = {
  supabaseUrl: "https://example.supabase.co",
  anonKey: "anon-key",
  accessToken: "jwt-token",
  userId: "user-1",
};

describe("VoiceWingClient teardown & race safety", () => {
  const origMediaDevices = navigator.mediaDevices;
  const origWebSocket = globalThis.WebSocket;
  const origAudioContext = globalThis.AudioContext;
  const origRTCPeerConnection = globalThis.RTCPeerConnection;
  const origRTCSessionDescription = globalThis.RTCSessionDescription;
  const origRTCIceCandidate = globalThis.RTCIceCandidate;
  const origDocument = globalThis.document;

  afterEach(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: origMediaDevices,
      configurable: true,
    });
    globalThis.WebSocket = origWebSocket;
    globalThis.AudioContext = origAudioContext;
    globalThis.RTCPeerConnection = origRTCPeerConnection;
    globalThis.RTCSessionDescription = origRTCSessionDescription;
    globalThis.RTCIceCandidate = origRTCIceCandidate;
    globalThis.document = origDocument;
  });

  it("stops the microphone stream immediately if leave() runs while getUserMedia is pending", async () => {
    let resolveMic!: (s: MediaStream) => void;
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
      getAudioTracks: () => [{ stop: stopTrack, enabled: true }],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: () =>
          new Promise<MediaStream>((res) => {
            resolveMic = res;
          }),
      },
      configurable: true,
    });

    const snapshots: VoiceWingSnapshot[] = [];
    const client = new VoiceWingClient((s) => snapshots.push(s));

    const joinPromise = client.join(TICKET, "CMDR Test");
    client.leave();
    resolveMic(fakeStream);
    await joinPromise;

    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(snapshots[snapshots.length - 1]?.status).toBe("disconnected");
  });

  it("tears down local mic tracks and AudioContext when WebSocket closes unexpectedly", async () => {
    const stopTrack = vi.fn();
    const closeAudioCtx = vi.fn().mockResolvedValue(undefined);
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
      getAudioTracks: () => [{ stop: stopTrack, enabled: true }],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream),
      },
      configurable: true,
    });

    class FakeAudioContext {
      close = closeAudioCtx;
    }
    globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext;

    let createdWs: FakeWebSocket | null = null;
    class FakeWebSocket {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      send = vi.fn();
      close = vi.fn();
      constructor() {
        createdWs = this;
      }
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    const snapshots: VoiceWingSnapshot[] = [];
    const client = new VoiceWingClient((s) => snapshots.push(s));

    await client.join(TICKET, "CMDR Test");
    expect(createdWs).not.toBeNull();
    createdWs!.onopen?.();
    expect(snapshots[snapshots.length - 1]?.status).toBe("connected");

    // Simulate unexpected network drop
    createdWs!.onclose?.();

    expect(stopTrack).toHaveBeenCalled();
    expect(closeAudioCtx).toHaveBeenCalled();
    expect(snapshots[snapshots.length - 1]?.status).toBe("disconnected");
  });

  it("queues early ICE candidates arriving before peer creation and flushes them after offer setRemoteDescription (Plan 55 M55.1)", async () => {
    const stopTrack = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopTrack }],
      getAudioTracks: () => [{ stop: stopTrack, enabled: true }],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream),
      },
      configurable: true,
    });

    class FakeAudioContext {
      close = vi.fn().mockResolvedValue(undefined);
    }
    globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext;

    let createdWs: FakeWebSocket | null = null;
    class FakeWebSocket {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      send = vi.fn();
      close = vi.fn();
      constructor() {
        createdWs = this;
      }
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    const addIceCandidate = vi.fn().mockResolvedValue(undefined);
    const setRemoteDescription = vi.fn().mockImplementation(function (
      this: { remoteDescription: RTCSessionDescriptionInit | null },
      desc: RTCSessionDescriptionInit
    ) {
      this.remoteDescription = desc;
      return Promise.resolve();
    });
    const setLocalDescription = vi.fn().mockResolvedValue(undefined);
    const createAnswer = vi.fn().mockResolvedValue({ type: "answer", sdp: "v=0-ans" });
    let pcConstructCount = 0;

    class FakeRTCPeerConnection {
      remoteDescription: RTCSessionDescriptionInit | null = null;
      connectionState = "new";
      onicecandidate: ((ev: unknown) => void) | null = null;
      onconnectionstatechange: (() => void) | null = null;
      ontrack: ((ev: unknown) => void) | null = null;
      addTrack = vi.fn();
      setRemoteDescription = setRemoteDescription;
      setLocalDescription = setLocalDescription;
      createAnswer = createAnswer;
      addIceCandidate = addIceCandidate;
      close = vi.fn();
      constructor() {
        pcConstructCount += 1;
      }
    }
    globalThis.RTCPeerConnection = FakeRTCPeerConnection as unknown as typeof RTCPeerConnection;
    globalThis.RTCSessionDescription = class {
      type: RTCSdpType;
      sdp?: string;
      constructor(init: RTCSessionDescriptionInit) {
        this.type = init.type;
        this.sdp = init.sdp;
      }
    } as unknown as typeof RTCSessionDescription;
    globalThis.RTCIceCandidate = class {
      candidate?: string;
      constructor(init: RTCIceCandidateInit) {
        this.candidate = init.candidate;
      }
    } as unknown as typeof RTCIceCandidate;
    globalThis.document = {
      createElement: () => ({
        autoplay: false,
        muted: false,
        srcObject: null,
        volume: 1,
        play: vi.fn().mockResolvedValue(undefined),
      }),
    } as unknown as Document;

    const snapshots: VoiceWingSnapshot[] = [];
    const client = new VoiceWingClient((s) => snapshots.push(s));
    await client.join(TICKET, "CMDR Test");
    createdWs!.onopen?.();

    // 1. ICE arrives before peer-2 has joined or sent an offer -> must NOT create peer yet
    const sendBroadcast = (payload: Record<string, unknown>) =>
      createdWs!.onmessage?.({
        data: JSON.stringify({
          event: "broadcast",
          payload: { event: "voice_signal", payload },
        }),
      });

    sendBroadcast({
      kind: "ice",
      fromId: "peer-2",
      fromCmdr: "CMDR Wingmate",
      toId: "user-1",
      candidate: { candidate: "candidate:1 1 UDP 2122252543 10.0.0.2 50000 typ host" },
    });
    await Promise.resolve();
    expect(pcConstructCount).toBe(0);
    expect(snapshots[snapshots.length - 1]?.peers).toHaveLength(0);
    expect(addIceCandidate).not.toHaveBeenCalled();

    // 2. Offer from peer-2 arrives -> peer is created, remoteDescription set, early ICE flushed
    sendBroadcast({
      kind: "offer",
      fromId: "peer-2",
      fromCmdr: "CMDR Wingmate",
      toId: "user-1",
      sdp: { type: "offer", sdp: "v=0-offer" },
    });
    // Drain microtask queue for async handleSignal
    for (let i = 0; i < 6; i++) await Promise.resolve();

    expect(pcConstructCount).toBe(1);
    expect(setRemoteDescription).toHaveBeenCalledTimes(1);
    expect(addIceCandidate).toHaveBeenCalledTimes(1);
    expect(addIceCandidate.mock.calls[0]?.[0]?.candidate).toContain("10.0.0.2");

    // Plan 95 M95.2: per-peer volume clamps safely within 0.0 .. 2.0
    client.setPeerVolume("peer-2", 1.75);
    expect(snapshots[snapshots.length - 1]?.peers[0]?.volume).toBe(1.75);
    client.setPeerVolume("peer-2", 5.0);
    expect(snapshots[snapshots.length - 1]?.peers[0]?.volume).toBe(2.0);
    client.setPeerVolume("peer-2", -0.5);
    expect(snapshots[snapshots.length - 1]?.peers[0]?.volume).toBe(0);

    client.leave();
  });
});
