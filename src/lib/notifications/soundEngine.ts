import { readSoundPackCue } from "../ipc";
import type { AppEventType } from "./events";
import { subscribeAppEvents } from "../../store/toastStore";

const SOUND_PREFS_KEY = "airelic.audio.soundPackPrefs.v1";

export interface SoundEnginePrefs {
  enabled: boolean;
  activePackId: string | null;
  volume: number; // 0..1
}

export const SOUND_CUE_SLOTS: Array<{
  cue: AppEventType;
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
];

const cueDataUrlCache = new Map<string, string | null>();

export function loadSoundEnginePrefs(): SoundEnginePrefs {
  try {
    const raw = window.localStorage.getItem(SOUND_PREFS_KEY);
    if (!raw) return { enabled: true, activePackId: null, volume: 0.75 };
    const parsed = JSON.parse(raw) as Partial<SoundEnginePrefs>;
    return {
      enabled: parsed.enabled !== false,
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
    return { enabled: true, activePackId: null, volume: 0.75 };
  }
}

export function saveSoundEnginePrefs(prefs: SoundEnginePrefs): void {
  try {
    window.localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export function clearSoundCueCache(): void {
  cueDataUrlCache.clear();
}

export async function playSoundCue(
  cue: AppEventType,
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
    audio.volume = Math.max(0, Math.min(1, prefs.volume));
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

export function installSoundEngineListener(): () => void {
  return subscribeAppEvents((evt) => {
    void playSoundCue(evt.soundCue);
  });
}
