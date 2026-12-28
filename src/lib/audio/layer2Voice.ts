/**
 * Plan 35 M35.3b — Layer 2 opt-in Nadir interactive voice.
 *
 * Only ever mounted behind <AiGate>. Speaks Nadir replies (and, at the
 * "conversational" chatter level, verified brief remarks) through the local
 * WebView speech synthesis engine — no voice-model download, no cloud TTS.
 * Honors Plan 29's voice teardown hooks: when Nadir is disabled or memory
 * pressure is reported, Layer 2 stops immediately while Layer 1 keeps working.
 */
import { shouldTeardownVoice } from "../ai/resourceBudget";

export interface Layer2GateInput {
  aiEnabled: boolean;
  memoryPressure: boolean;
  teardownRequested: boolean;
}

export interface Layer2VoiceGateState {
  enabled: boolean;
  memoryPressure: boolean;
  teardownRequested: boolean;
  allowed: boolean;
}

/** Pure decision used by the Layer 2 controller and unit tests. */
export function layer2VoiceAllowed(input: Layer2GateInput): boolean {
  if (shouldTeardownVoice(input.aiEnabled, input.memoryPressure)) return false;
  // A sticky teardown request only blocks while its cause persists.
  if (input.teardownRequested && (!input.aiEnabled || input.memoryPressure)) return false;
  return input.aiEnabled;
}

/** Strips tool JSON, think blocks and markdown noise before speaking a Nadir reply. */
export function cleanTextForSpeech(text: string, maxChars = 420): string {
  let t = text ?? "";
  t = t.replace(/<think>[\s\S]*?<\/think>/gi, " ");
  t = t.replace(/```[\s\S]*?```/g, " ");
  t = t.replace(/\{\s*"tool"[\s\S]*?\}/g, " ");
  t = t.replace(/[*_#>`|]/g, " ");
  t = t.replace(/\s+/g, " ").trim();
  if (t.length > maxChars) {
    const cut = t.slice(0, maxChars);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    t = (end > 80 ? cut.slice(0, end + 1) : cut).trim();
  }
  return t;
}

/** Which new chat entries Layer 2 should speak, given the chatter level. */
export function selectSpeakableReplies<T extends { id: string; role: string; text: string; modeTag?: string }>(
  entries: T[],
  seenIds: Set<string>,
  chatter: "off" | "brief" | "conversational"
): T[] {
  if (chatter === "off") return [];
  return entries.filter(
    (e) =>
      !seenIds.has(e.id) &&
      e.role === "relic" &&
      !/ERROR|CANCELLED/i.test(e.modeTag ?? "") &&
      cleanTextForSpeech(e.text).length > 0
  );
}
