import { useEffect, useState } from "react";
import { Mic, Volume2, VolumeX } from "lucide-react";
import { AiGate } from "../ai/AiGate";
import {
  SHIP_VOICE_CUES,
  loadShipVoicePrefs,
  saveShipVoicePrefs,
  subscribeShipVoicePrefs,
  type Layer2ChatterLevel,
  type ShipVoicePrefs,
} from "../../lib/audio/shipVoice";
import { speakLayer1Cue } from "../../lib/audio/shipVoiceRuntime";

/**
 * Plan 35 M35.3a — Settings > Audio & Packs: Layer 1 Ship Voice controls.
 * Deterministic shell audio, visible and working in Zero-AI Mode.
 * The Layer 2 chatter level is AI-only and rendered through <AiGate>.
 */
export function ShipVoiceSettingsPanel() {
  const [prefs, setPrefs] = useState<ShipVoicePrefs>(() => loadShipVoicePrefs());
  useEffect(() => subscribeShipVoicePrefs(() => setPrefs(loadShipVoicePrefs())), []);
  const update = (patch: Partial<ShipVoicePrefs>) => saveShipVoicePrefs({ ...prefs, ...patch });
  const silent = !prefs.enabled || prefs.muted;

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3" data-ship-voice-settings="layer1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mic className="w-4 h-4 text-accent-hi" />
          <span className="text-body-sm font-mono-tabular uppercase tracking-[0.14em] text-ink font-semibold">
            Ship Voice (Layer 1)
          </span>
        </div>
        <button
          type="button"
          onClick={() => update({ enabled: !prefs.enabled })}
          className={`px-2 py-1 border text-caption font-mono-tabular uppercase cursor-pointer ${
            prefs.enabled
              ? "border-accent/50 bg-accent/12 text-accent-hi"
              : "border-hairline bg-surface-canvas text-ink-muted"
          }`}
        >
          {prefs.enabled ? "Enabled" : "Disabled"}
        </button>
      </div>
      <p className="text-caption text-ink-secondary">
        Deterministic callouts from Status.json and journal events (landing gear, cargo scoop, FSD,
        docking, touchdown, deliveries). Plays pre-recorded clips from the active sound pack folder{" "}
        <span className="text-ink">voice/</span> (e.g. voice/gear_deployed.ogg). Missing clips stay silent.
      </p>
      <div className="flex flex-wrap items-center gap-3 text-caption font-mono-tabular">
        <button
          type="button"
          onClick={() => update({ muted: !prefs.muted })}
          title={prefs.muted ? "Unmute ship voice" : "Mute ship voice"}
          className="flex items-center gap-1 px-2 py-1 border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
        >
          {silent ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          {prefs.muted ? "Muted" : "Mute"}
        </button>
        <label className="flex items-center gap-2 text-ink-secondary">
          Volume
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={prefs.volume}
            onChange={(e) => update({ volume: Number(e.target.value) })}
            aria-label="Ship voice volume"
          />
          <span className="text-ink tabular-nums w-9 text-right">{Math.round(prefs.volume * 100)}%</span>
        </label>
        <button
          type="button"
          data-sound-preview="true"
          disabled={silent}
          onClick={() => speakLayer1Cue("gear_deployed")}
          title={`Preview: ${SHIP_VOICE_CUES.gear_deployed.label}`}
          className="px-2 py-1 border border-hairline text-accent-hi disabled:opacity-30 cursor-pointer"
        >
          Preview
        </button>
      </div>

      {/* Layer 2 chatter level — AI-only, erased in Zero-AI Mode */}
      <AiGate>
        <div className="pt-2 border-t border-hairline flex flex-wrap items-center gap-2 text-caption font-mono-tabular" data-ship-voice-settings="layer2">
          <span className="text-ink-secondary uppercase tracking-[0.1em]">Nadir Voice (Layer 2) Chatter</span>
          {(["off", "brief", "conversational"] as Layer2ChatterLevel[]).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => update({ layer2Chatter: lvl })}
              className={`px-2 py-0.5 border uppercase cursor-pointer ${
                prefs.layer2Chatter === lvl
                  ? "border-accent/60 bg-accent/15 text-accent-hi"
                  : "border-hairline text-ink-muted hover:text-ink"
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </AiGate>
    </section>
  );
}

export default ShipVoiceSettingsPanel;
