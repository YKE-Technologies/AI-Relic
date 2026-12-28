import { useEffect, useRef } from "react";
import { useAppStore } from "../../store/appStore";
import { getLayer2VoiceGate } from "../../lib/ipc";
import {
  loadShipVoicePrefs,
  subscribeShipVoicePrefs,
} from "../../lib/audio/shipVoice";
import { getVoiceArbiter, registerLayer2Speaker } from "../../lib/audio/shipVoiceRuntime";
import {
  cleanTextForSpeech,
  layer2VoiceAllowed,
  selectSpeakableReplies,
} from "../../lib/audio/layer2Voice";

/**
 * Plan 35 M35.3b — Layer 2 Nadir interactive voice controller.
 * Mounted only inside <AiGate>; renders no DOM. Speaks new Nadir replies via the
 * local WebView speech synthesis (no downloads). Polls Plan 29's voice gate so
 * memory pressure or disabling Nadir stops Layer 2 without touching Layer 1.
 */
export function NadirLayer2Voice() {
  const aiEnabled = useAppStore((s) => Boolean(s.aiCoreStatus?.enabled ?? s.snapshot?.aiCoreEnabled ?? false));
  const entries = useAppStore((s) => s.relicChatEntries);
  const seenRef = useRef<Set<string> | null>(null);
  const tornDownRef = useRef(false);

  // Register the speech-synthesis speaker with the shared arbiter.
  useEffect(() => {
    registerLayer2Speaker((item, onEnd) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window) || !item.text) return null;
      const synth = window.speechSynthesis;
      const utter = new SpeechSynthesisUtterance(item.text);
      const prefs = loadShipVoicePrefs();
      utter.volume = Math.max(0, Math.min(1, prefs.volume));
      utter.onend = () => onEnd();
      utter.onerror = () => onEnd();
      synth.speak(utter);
      return {
        stop() {
          utter.onend = null;
          synth.cancel();
        },
        pause() {
          synth.pause();
        },
        resume() {
          synth.resume();
        },
      };
    });
    const arbiter = getVoiceArbiter();
    const applyChatter = () => arbiter.setGates({ layer2Chatter: loadShipVoicePrefs().layer2Chatter });
    applyChatter();
    const unsub = subscribeShipVoicePrefs(applyChatter);
    return () => {
      unsub();
      registerLayer2Speaker(null);
      arbiter.setGates({ aiEnabled: false });
    };
  }, []);

  // Plan 29 teardown polling (only while this gated controller is mounted).
  useEffect(() => {
    let cancelled = false;
    const arbiter = getVoiceArbiter();
    const check = async () => {
      let memoryPressure = false;
      let teardownRequested = false;
      try {
        const gate = await getLayer2VoiceGate();
        if (gate) {
          memoryPressure = gate.memoryPressure;
          teardownRequested = gate.teardownRequested;
          if (!gate.enabled) {
            arbiter.setGates({ aiEnabled: false, layer2TornDown: true });
            return;
          }
        }
      } catch {
        // Command unavailable (e.g. before rebuild): fall back to the store flag.
      }
      if (cancelled) return;
      const allowed = layer2VoiceAllowed({ aiEnabled, memoryPressure, teardownRequested });
      tornDownRef.current = !allowed;
      arbiter.setGates({ aiEnabled: aiEnabled && allowed, layer2TornDown: !allowed });
    };
    void check();
    const id = window.setInterval(() => void check(), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [aiEnabled]);

  // Speak new Nadir replies.
  useEffect(() => {
    if (seenRef.current === null) {
      seenRef.current = new Set(entries.map((e) => e.id));
      return;
    }
    const seen = seenRef.current;
    const chatter = loadShipVoicePrefs().layer2Chatter;
    const fresh = selectSpeakableReplies(entries, seen, chatter);
    for (const e of entries) seen.add(e.id);
    if (tornDownRef.current) return;
    for (const e of fresh) {
      const text = cleanTextForSpeech(e.text);
      if (!text) continue;
      getVoiceArbiter().enqueue({ layer: 2, kind: "layer2_reply", id: `reply:${e.id}`, text });
    }
  }, [entries]);

  return null;
}

export default NadirLayer2Voice;
