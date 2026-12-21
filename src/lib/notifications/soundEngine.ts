import { readSoundPackCue } from "../ipc";
import type { AppEventType } from "./events";
import { subscribeAppEvents } from "../../store/toastStore";

const SOUND_PREFS_KEY = "airelic.audio.soundPackPrefs.v1";

export type SoundCueId =
  | AppEventType
  | "ui_click"
  | "ui_tab"
  | "ui_toggle";

export interface SoundEnginePrefs {
  enabled: boolean;
  uiSoundsEnabled: boolean;
  musicEnabled: boolean;
  musicCue: string;
  musicVolume: number; // 0..1
  activePackId: string | null;
  volume: number; // 0..1
}

export const SOUND_CUE_SLOTS: Array<{
  cue: SoundCueId;
  label: string;
  hint: string;
}> = [
  {
    cue: "construction_started",
    label: "Construction Started",
    hint: "New active depot detected",
  },
  {
    cue: "construction_completed",
    label: "Construction Completed",
    hint: "Depot reached 100%",
  },
  {
    cue: "construction_milestone",
    label: "Depot Milestone",
    hint: "Depot crossed 50% or 90%",
  },
  {
    cue: "conflict_detected",
    label: "War / Conflict Alert",
    hint: "New War, Civil War, or Election",
  },
  {
    cue: "bgs_state_changed",
    label: "BGS State Shift",
    hint: "Controlling faction state changed",
  },
  {
    cue: "carrier_moved",
    label: "Carrier Movement",
    hint: "Carrier jumped or relocated",
  },
  {
    cue: "trade_opportunity",
    label: "Depot Cargo Match",
    hint: "Docked with cargo needed by depots",
  },
  {
    cue: "system_info",
    label: "System Notice",
    hint: "General app feedback",
  },
  {
    cue: "ui_click",
    label: "UI Button Select",
    hint: "Tactile click on buttons",
  },
  {
    cue: "ui_tab",
    label: "Workspace / Tab Switch",
    hint: "Switching nav rail or sub-tabs",
  },
  {
    cue: "ui_toggle",
    label: "Toggle / Checkbox",
    hint: "Switching checkboxes or layer toggles",
  },
];

const cueDataUrlCache = new Map<string, string | null>();
const prefsListeners = new Set<() => void>();

export function subscribeSoundEnginePrefs(fn: () => void): () => void {
  prefsListeners.add(fn);
  return () => prefsListeners.delete(fn);
}

export function loadSoundEnginePrefs(): SoundEnginePrefs {
  try {
    const raw = window.localStorage.getItem(SOUND_PREFS_KEY);
    if (!raw)
      return {
        enabled: true,
        uiSoundsEnabled: true,
        musicEnabled: false,
        musicCue: "ambient_containment",
        musicVolume: 0.35,
        activePackId: null,
        volume: 0.75,
      };
    const parsed = JSON.parse(raw) as Partial<SoundEnginePrefs>;
    return {
      enabled: parsed.enabled !== false,
      uiSoundsEnabled: parsed.uiSoundsEnabled !== false,
      musicEnabled: parsed.musicEnabled === true,
      musicCue:
        typeof parsed.musicCue === "string" && parsed.musicCue.trim()
          ? parsed.musicCue.trim()
          : "ambient_containment",
      musicVolume:
        typeof parsed.musicVolume === "number" &&
        Number.isFinite(parsed.musicVolume)
          ? Math.max(0, Math.min(1, parsed.musicVolume))
          : 0.35,
      activePackId:
        typeof parsed.activePackId === "string" && parsed.activePackId.trim()
          ? parsed.activePackId.trim()
          : null,
      volume:
        typeof parsed.volume === "number" && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : 0.75,
    };
  } catch {
    return {
      enabled: true,
      uiSoundsEnabled: true,
      musicEnabled: false,
      musicCue: "ambient_containment",
      musicVolume: 0.35,
      activePackId: null,
      volume: 0.75,
    };
  }
}

export function saveSoundEnginePrefs(prefs: SoundEnginePrefs): void {
  try {
    window.localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
  for (const fn of prefsListeners) fn();
  void syncAmbientMusic();
}

interface AmbientSingleton {
  audio: HTMLAudioElement | null;
  key: string | null;
  seq: number;
}

function getAmbientState(): AmbientSingleton {
  const w = window as unknown as { __aiRelicAmbient?: AmbientSingleton };
  if (!w.__aiRelicAmbient) {
    w.__aiRelicAmbient = { audio: null, key: null, seq: 0 };
  }
  return w.__aiRelicAmbient;
}

function stopAmbientElement(state: AmbientSingleton): void {
  if (state.audio) {
    state.audio.pause();
    state.audio.src = "";
    state.audio = null;
    state.key = null;
  }
}

export async function syncAmbientMusic(): Promise<void> {
  const state = getAmbientState();
  const prefs = loadSoundEnginePrefs();

  if (
    !prefs.musicEnabled ||
    !prefs.activePackId ||
    prefs.musicVolume <= 0
  ) {
    state.seq += 1;
    stopAmbientElement(state);
    return;
  }

  const desiredCue = prefs.musicCue || "ambient_containment";
  const desiredKey = `${prefs.activePackId}::${desiredCue}`;

  // Fast synchronous path: already loaded -> instant volume update, zero IPC
  if (state.audio && state.key === desiredKey) {
    state.audio.volume = prefs.musicVolume;
    if (state.audio.paused) {
      await state.audio.play().catch(() => {});
    }
    return;
  }

  const mySeq = ++state.seq;
  stopAmbientElement(state);

  try {
    let dataUrl = cueDataUrlCache.get(desiredKey);
    if (dataUrl === undefined) {
      dataUrl = await readSoundPackCue(prefs.activePackId, desiredCue);
      if (!dataUrl && desiredCue !== "ambient") {
        dataUrl = await readSoundPackCue(prefs.activePackId, "ambient");
      }
      cueDataUrlCache.set(desiredKey, dataUrl ?? null);
    }

    // Abort if user toggled off, switched tracks, or dragged during IPC load
    if (mySeq !== state.seq || !dataUrl) return;
    const latest = loadSoundEnginePrefs();
    if (!latest.musicEnabled || latest.musicVolume <= 0) {
      return;
    }

    const audio = new Audio(dataUrl);
    audio.loop = true;
    audio.volume = latest.musicVolume;
    state.audio = audio;
    state.key = desiredKey;
    await audio.play().catch(() => {});
  } catch {
    // non-fatal
  }
}

export function clearSoundCueCache(): void {
  cueDataUrlCache.clear();
}

export async function playSoundCue(
  cue: SoundCueId,
  overridePrefs?: Partial<SoundEnginePrefs>
): Promise<boolean> {
  const prefs = { ...loadSoundEnginePrefs(), ...overridePrefs };
  if (!prefs.enabled || !prefs.activePackId || prefs.volume <= 0) {
    return false;
  }
  const cacheKey = `${prefs.activePackId}::${cue}`;
  let dataUrl: string | null | undefined = cueDataUrlCache.get(cacheKey);
  if (dataUrl === undefined) {
    try {
      dataUrl = await readSoundPackCue(prefs.activePackId, cue);
    } catch {
      dataUrl = null;
    }
    cueDataUrlCache.set(cacheKey, dataUrl);
  }
  if (!dataUrl) return false;
  try {
    const audio = new Audio(dataUrl);
    const isUiCue = cue === "ui_click" || cue === "ui_tab" || cue === "ui_toggle";
    if (isUiCue) {
      // Subtle pitch & gain micro-variation prevents mechanical "machine-gun" repetition
      const jitterPitch = 0.93 + Math.random() * 0.15;
      const jitterGain = 0.88 + Math.random() * 0.17;
      audio.preservesPitch = false;
      audio.playbackRate = jitterPitch;
      audio.volume = Math.max(0, Math.min(1, prefs.volume * jitterGain));
    } else {
      audio.volume = Math.max(0, Math.min(1, prefs.volume));
    }
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

export function installSoundEngineListener(): () => void {
  const unsubEvents = subscribeAppEvents((evt) => {
    void playSoundCue(evt.soundCue);
  });

  let lastUiSoundAt = 0;
  const onUiPointerDown = (e: MouseEvent) => {
    const now = performance.now();
    if (now - lastUiSoundAt < 55) return;
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest("[data-sound-preview='true']")) return;

    const prefs = loadSoundEnginePrefs();
    if (!prefs.enabled || !prefs.uiSoundsEnabled || !prefs.activePackId) return;

    const checkbox = target.closest("input[type='checkbox'], input[type='radio']");
    if (checkbox) {
      lastUiSoundAt = now;
      void playSoundCue("ui_toggle", { volume: prefs.volume * 0.7 });
      return;
    }

    const btn = target.closest("button");
    if (!btn || btn.disabled) return;
    lastUiSoundAt = now;
    if (btn.closest("nav")) {
      void playSoundCue("ui_tab", { volume: prefs.volume * 0.72 });
    } else {
      void playSoundCue("ui_click", { volume: prefs.volume * 0.65 });
    }
  };

  window.addEventListener("pointerdown", onUiPointerDown, true);
  void syncAmbientMusic();
  return () => {
    unsubEvents();
    window.removeEventListener("pointerdown", onUiPointerDown, true);
    stopAmbientElement(getAmbientState());
  };
}
