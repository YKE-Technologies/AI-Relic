/**
 * Plan 35 M35.3a — Layer 1 ship voice runtime (zero-AI).
 *
 * Subscribes to the app store's live telemetry, edge-detects Status.json flag
 * transitions, maps new journal events to cues, and plays pre-recorded clips
 * from the active sound pack through the shell-owned voice arbiter.
 * Never uses speech synthesis: a missing clip is silent.
 */
import { readSoundPackCue } from "../ipc";
import { loadSoundEnginePrefs } from "../notifications/soundEngine";
import { useAppStore } from "../../store/appStore";
import type { LiveTelemetrySnapshot } from "../types";
import {
  CueCooldown,
  SHIP_VOICE_CUES,
  diffShipVoiceFlags,
  effectiveShipVoiceGain,
  filterCuesByCooldown,
  isCriticalFlightPhase,
  loadShipVoicePrefs,
  newJournalCues,
  subscribeShipVoicePrefs,
  type ShipVoiceCueId,
  type ShipVoiceFlags,
} from "./shipVoice";
import { VoiceArbiter, type VoiceRequest } from "./voiceArbiter";

const clipCache = new Map<string, string | null>();

async function loadClip(packId: string, clip: string): Promise<string | null> {
  for (const cueName of [`voice/${clip}`, `voice_${clip}`]) {
    const key = `${packId}::${cueName}`;
    let data = clipCache.get(key);
    if (data === undefined) {
      try {
        data = await readSoundPackCue(packId, cueName);
      } catch {
        data = null;
      }
      clipCache.set(key, data ?? null);
    }
    if (data) return data;
  }
  return null;
}

export function clearShipVoiceClipCache(): void {
  clipCache.clear();
}

let arbiterSingleton: VoiceArbiter | null = null;

/** Shared arbiter used by Layer 1 and (when enabled) Layer 2. */
export function getVoiceArbiter(): VoiceArbiter {
  if (!arbiterSingleton) {
    arbiterSingleton = new VoiceArbiter({
      play: (item, onEnd) => {
        if (item.layer === 1) return playLayer1Clip(item, onEnd);
        const speaker = layer2Speaker;
        if (!speaker) return null;
        return speaker(item, onEnd);
      },
    });
  }
  return arbiterSingleton;
}

type Layer2Speaker = (
  item: VoiceRequest,
  onEnd: () => void
) => { stop(): void; pause?(): void; resume?(): void } | null;

let layer2Speaker: Layer2Speaker | null = null;

/** Layer 2 registers its speaker only while mounted behind <AiGate>. */
export function registerLayer2Speaker(fn: Layer2Speaker | null): void {
  layer2Speaker = fn;
}

function playLayer1Clip(item: VoiceRequest, onEnd: () => void) {
  const prefs = loadShipVoicePrefs();
  const master = loadSoundEnginePrefs();
  const gain = effectiveShipVoiceGain(prefs, master.volume, master.enabled);
  if (gain <= 0 || !master.activePackId) return null;
  const def = SHIP_VOICE_CUES[item.id as ShipVoiceCueId];
  if (!def) return null;
  let audio: HTMLAudioElement | null = null;
  let stopped = false;
  void loadClip(master.activePackId, def.clip).then((dataUrl) => {
    if (stopped) return;
    if (!dataUrl) {
      // Missing clip: stay silent (never fall back to TTS).
      onEnd();
      return;
    }
    try {
      audio = new Audio(dataUrl);
      audio.volume = gain;
      audio.onended = () => onEnd();
      audio.onerror = () => onEnd();
      void audio.play().catch(() => onEnd());
    } catch {
      onEnd();
    }
  });
  return {
    stop() {
      stopped = true;
      if (audio) {
        audio.pause();
        audio.src = "";
      }
    },
  };
}

/** Plays a Layer 1 cue through the arbiter (also used by the Settings preview buttons). */
export function speakLayer1Cue(cue: ShipVoiceCueId): void {
  const def = SHIP_VOICE_CUES[cue];
  getVoiceArbiter().enqueue({
    layer: 1,
    kind: def.priority === "urgent" ? "layer1_urgent" : "layer1_routine",
    id: cue,
  });
}

interface DetectorState {
  flags: ShipVoiceFlags | null;
  lastSeq: number | null;
  guard: CueCooldown;
}

export function createShipVoiceDetector() {
  const st: DetectorState = { flags: null, lastSeq: null, guard: new CueCooldown() };
  return {
    /** Returns cues to speak for a telemetry snapshot (pure-ish; keeps detector state). */
    ingest(snap: LiveTelemetrySnapshot | null | undefined, nowMs: number): ShipVoiceCueId[] {
      if (!snap) return [];
      const cues: ShipVoiceCueId[] = [];
      const flags = snap.shipVoice ?? null;
      cues.push(...diffShipVoiceFlags(st.flags, flags));
      if (flags) st.flags = flags;
      const events = snap.shipVoiceEvents ?? [];
      if (st.lastSeq === null) {
        // Baseline: never replay events that predate the listener.
        st.lastSeq = events.reduce((m, e) => Math.max(m, e.seq), snap.shipVoiceSeq ?? 0);
      } else {
        const res = newJournalCues(events, st.lastSeq, nowMs);
        st.lastSeq = res.lastSeq;
        cues.push(...res.cues);
      }
      return filterCuesByCooldown(cues, st.guard, nowMs);
    },
    flags(): ShipVoiceFlags | null {
      return st.flags;
    },
  };
}

let installed = false;

/** Installs the Layer 1 listener once (App startup). Independent of Nadir. */
export function installShipVoice(): () => void {
  if (installed || typeof window === "undefined") return () => {};
  installed = true;
  const detector = createShipVoiceDetector();
  const arbiter = getVoiceArbiter();

  const handle = (snap: LiveTelemetrySnapshot | null | undefined) => {
    const cues = detector.ingest(snap, Date.now());
    arbiter.setGates({ criticalFlight: isCriticalFlightPhase(detector.flags()) });
    for (const cue of cues) speakLayer1Cue(cue);
  };

  handle(useAppStore.getState().liveTelemetry);
  const unsub = useAppStore.subscribe((s, prev) => {
    if (s.liveTelemetry !== prev.liveTelemetry) handle(s.liveTelemetry);
  });
  const unsubPrefs = subscribeShipVoicePrefs(() => {
    const p = loadShipVoicePrefs();
    if (!p.enabled || p.muted) {
      // Nothing to cancel globally; queued items simply play silently via gain 0.
    }
  });
  return () => {
    installed = false;
    unsub();
    unsubPrefs();
  };
}
