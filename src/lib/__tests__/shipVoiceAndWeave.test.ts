import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CueCooldown,
  SHIP_VOICE_CUES,
  diffShipVoiceFlags,
  effectiveShipVoiceGain,
  filterCuesByCooldown,
  isCriticalFlightPhase,
  mapJournalEventToCue,
  newJournalCues,
  normalizeShipVoicePrefs,
  type ShipVoiceFlags,
} from "../audio/shipVoice";
import { createShipVoiceDetector } from "../audio/shipVoiceRuntime";
import {
  VoiceArbiter,
  layer2Allowed,
  shouldDuckLayer2,
  sortVoiceQueue,
  type VoicePlaybackHandle,
  type VoiceRequest,
} from "../audio/voiceArbiter";
import { cleanTextForSpeech, layer2VoiceAllowed, selectSpeakableReplies } from "../audio/layer2Voice";
import {
  deriveVerifiedBriefs,
  formatShellContextForNadir,
  getCopilotDrawerState,
  handoffPrompt,
  openCopilotWithHandoff,
  pickVisibleBrief,
  resetCopilotDrawer,
  setCopilotDrawerOpen,
  toggleCopilotDrawer,
  type ShellContext,
} from "../shell/shellContext";
import type { LiveTelemetrySnapshot } from "../types";

const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

const flags = (p: Partial<ShipVoiceFlags> = {}): ShipVoiceFlags => ({
  statusSeen: true,
  landingGearDown: false,
  cargoScoopDeployed: false,
  fsdCharging: false,
  supercruise: false,
  docked: false,
  landed: false,
  glide: false,
  ...p,
});

describe("Plan 35 M35.3a — Layer 1 deterministic ship voice", () => {
  it("maps journal events to callouts", () => {
    expect(mapJournalEventToCue({ event: "DockingRequested" })).toBe("docking_requested");
    expect(mapJournalEventToCue({ event: "DockingGranted" })).toBe("docking_granted");
    expect(mapJournalEventToCue({ event: "Docked" })).toBe("docked");
    expect(mapJournalEventToCue({ event: "Undocked" })).toBe("undocked");
    expect(mapJournalEventToCue({ event: "Touchdown" })).toBe("touchdown");
    expect(mapJournalEventToCue({ event: "ColonisationContribution" })).toBe("delivery_logged");
    expect(mapJournalEventToCue({ event: "CargoTransfer", detail: "tocarrier" })).toBe("cargo_transferred");
    expect(mapJournalEventToCue({ event: "CargoTransfer", detail: "other" })).toBeNull();
    expect(mapJournalEventToCue({ event: "FSDJump" })).toBeNull();
  });

  it("edge-detects flag transitions once and treats the first observation as baseline", () => {
    expect(diffShipVoiceFlags(null, flags({ landingGearDown: true }))).toEqual([]);
    expect(diffShipVoiceFlags(flags({ statusSeen: false }), flags({ landingGearDown: true }))).toEqual([]);
    const a = flags();
    expect(diffShipVoiceFlags(a, flags({ landingGearDown: true }))).toEqual(["gear_deployed"]);
    expect(diffShipVoiceFlags(flags({ landingGearDown: true }), a)).toEqual(["gear_retracted"]);
    expect(diffShipVoiceFlags(a, flags({ cargoScoopDeployed: true }))).toEqual(["scoop_deployed"]);
    expect(diffShipVoiceFlags(flags({ cargoScoopDeployed: true }), a)).toEqual(["scoop_retracted"]);
    expect(diffShipVoiceFlags(a, flags({ fsdCharging: true }))).toEqual(["fsd_charging"]);
    expect(diffShipVoiceFlags(flags({ fsdCharging: true }), a)).toEqual([]);
    expect(diffShipVoiceFlags(a, flags({ supercruise: true }))).toEqual(["supercruise_entered"]);
    expect(diffShipVoiceFlags(flags({ supercruise: true }), a)).toEqual(["supercruise_exited"]);
    expect(diffShipVoiceFlags(a, flags({ glide: true }))).toEqual(["glide"]);
    expect(diffShipVoiceFlags(a, flags())).toEqual([]);
  });

  it("cooldown guard prevents repeated spam of the same cue", () => {
    const guard = new CueCooldown();
    const cd = SHIP_VOICE_CUES.gear_deployed.cooldownMs;
    expect(filterCuesByCooldown(["gear_deployed", "gear_deployed"], guard, 1000)).toEqual(["gear_deployed"]);
    expect(filterCuesByCooldown(["gear_deployed"], guard, 1000 + cd - 1)).toEqual([]);
    expect(filterCuesByCooldown(["gear_deployed"], guard, 1000 + cd)).toEqual(["gear_deployed"]);
    expect(filterCuesByCooldown(["scoop_deployed"], guard, 1001)).toEqual(["scoop_deployed"]);
  });

  it("only speaks new, recent journal events", () => {
    const now = Date.parse("2026-12-27T12:00:10Z");
    const events = [
      { seq: 1, event: "Docked", timestamp: "2026-12-27T12:00:00Z" },
      { seq: 2, event: "DockingGranted", timestamp: "2026-12-27T12:00:05Z" },
      { seq: 3, event: "Undocked", timestamp: "2026-12-27T10:00:00Z" },
    ];
    const res = newJournalCues(events, 1, now);
    expect(res.cues).toEqual(["docking_granted"]);
    expect(res.lastSeq).toBe(3);
  });

  it("detector baselines existing events and speaks later transitions regardless of AI state", () => {
    const det = createShipVoiceDetector();
    const snap = (f: ShipVoiceFlags, events: LiveTelemetrySnapshot["shipVoiceEvents"] = []): LiveTelemetrySnapshot => ({
      selfAnchor: null,
      remoteAnchors: [],
      privacyMode: "live_telemetry",
      paceFactor: 1,
      shipVoice: f,
      shipVoiceEvents: events,
      shipVoiceSeq: events.reduce((m, e) => Math.max(m, e.seq), 0),
    });
    const t0 = Date.parse("2026-12-27T12:00:00Z");
    expect(det.ingest(snap(flags(), [{ seq: 5, event: "Docked", timestamp: "2026-12-27T11:59:59Z" }]), t0)).toEqual([]);
    const later = new Date(t0 + 2000).toISOString();
    const cues = det.ingest(
      snap(flags({ landingGearDown: true }), [
        { seq: 5, event: "Docked", timestamp: "2026-12-27T11:59:59Z" },
        { seq: 6, event: "DockingGranted", timestamp: later },
      ]),
      t0 + 2500
    );
    expect(cues).toEqual(["gear_deployed", "docking_granted"]);
  });

  it("Layer 1 modules never import AI / Nadir code and never use speech synthesis", () => {
    for (const f of ["src/lib/audio/shipVoice.ts", "src/lib/audio/shipVoiceRuntime.ts", "src/lib/audio/voiceArbiter.ts"]) {
      const text = src(f);
      expect(text).not.toMatch(/from ".*zeroAiMode"/);
      expect(text).not.toMatch(/speechSynthesis/);
      expect(text).not.toMatch(/components\/ai/);
    }
    const settings = src("src/components/ai/ShipVoiceSettingsPanel.tsx");
    // Layer 1 controls are outside <AiGate>; only the Layer 2 chatter block is gated.
    const gateIdx = settings.indexOf("<AiGate>\n");
    expect(gateIdx).toBeGreaterThan(settings.indexOf("Ship voice volume"));
    expect(src("src/components/settings/SettingsPage.tsx")).toContain("<ShipVoiceSettingsPanel />");
  });

  it("mute, disable and master volume silence Layer 1", () => {
    const base = normalizeShipVoicePrefs(null);
    expect(effectiveShipVoiceGain(base, 1, true)).toBeCloseTo(0.8);
    expect(effectiveShipVoiceGain({ ...base, muted: true }, 1, true)).toBe(0);
    expect(effectiveShipVoiceGain({ ...base, enabled: false }, 1, true)).toBe(0);
    expect(effectiveShipVoiceGain(base, 0.5, true)).toBeCloseTo(0.4);
    expect(normalizeShipVoicePrefs({ volume: 7, layer2Chatter: "loud" })).toMatchObject({ volume: 1, layer2Chatter: "brief" });
  });

  it("flags critical flight phases", () => {
    expect(isCriticalFlightPhase(flags({ fsdCharging: true }))).toBe(true);
    expect(isCriticalFlightPhase(flags({ glide: true }))).toBe(true);
    expect(isCriticalFlightPhase(flags())).toBe(false);
  });
});

describe("Plan 35 M35.3b — arbiter and Layer 2 gating", () => {
  function harness() {
    let clock = 0;
    const ends = new Map<string, () => void>();
    const calls: string[] = [];
    const arb = new VoiceArbiter({
      now: () => clock,
      play: (item: VoiceRequest, onEnd) => {
        calls.push(`play:${item.id}`);
        ends.set(item.id, onEnd);
        const h: VoicePlaybackHandle = {
          stop: () => calls.push(`stop:${item.id}`),
          pause: () => calls.push(`pause:${item.id}`),
          resume: () => calls.push(`resume:${item.id}`),
        };
        return h;
      },
    });
    return { arb, ends, calls, setClock: (n: number) => (clock = n) };
  }

  it("orders the shared queue by priority", () => {
    const q = sortVoiceQueue([
      { kind: "layer2_remark" as const, enqueuedAt: 1 },
      { kind: "layer2_reply" as const, enqueuedAt: 2 },
      { kind: "layer1_routine" as const, enqueuedAt: 3 },
      { kind: "layer1_urgent" as const, enqueuedAt: 4 },
    ]);
    expect(q.map((x) => x.kind)).toEqual(["layer1_urgent", "layer1_routine", "layer2_reply", "layer2_remark"]);
    expect(shouldDuckLayer2(2, { kind: "layer1_urgent" })).toBe(true);
    expect(shouldDuckLayer2(2, { kind: "layer1_routine" })).toBe(false);
    expect(shouldDuckLayer2(1, { kind: "layer1_urgent" })).toBe(false);
  });

  it("urgent Layer 1 callout pauses Layer 2 speech and Layer 2 resumes afterwards (scripted overlap)", () => {
    const h = harness();
    h.arb.setGates({ aiEnabled: true, layer2Chatter: "brief" });
    h.arb.enqueue({ layer: 2, kind: "layer2_reply", id: "reply", text: "hello" });
    expect(h.arb.currentItem()?.id).toBe("reply");
    h.arb.enqueue({ layer: 1, kind: "layer1_urgent", id: "gear_deployed" });
    expect(h.calls).toContain("pause:reply");
    expect(h.arb.currentItem()?.id).toBe("gear_deployed");
    expect(h.arb.pausedItem()?.id).toBe("reply");
    h.ends.get("gear_deployed")!();
    expect(h.calls).toContain("resume:reply");
    expect(h.arb.currentItem()?.id).toBe("reply");
    expect(h.arb.pausedItem()).toBeNull();
  });

  it("rejects every Layer 2 request in Zero-AI Mode while Layer 1 still plays", () => {
    const h = harness();
    h.arb.setGates({ aiEnabled: false });
    expect(h.arb.enqueue({ layer: 2, kind: "layer2_reply", id: "r", text: "x" })).toEqual({ accepted: false, reason: "zero_ai" });
    expect(h.arb.enqueue({ layer: 1, kind: "layer1_urgent", id: "docked" }).accepted).toBe(true);
    expect(h.arb.currentItem()?.id).toBe("docked");
  });

  it("turning Nadir off stops active Layer 2 but leaves Layer 1 alone", () => {
    const h = harness();
    h.arb.setGates({ aiEnabled: true });
    h.arb.enqueue({ layer: 2, kind: "layer2_reply", id: "r", text: "x" });
    h.arb.setGates({ aiEnabled: false });
    expect(h.calls).toContain("stop:r");
    h.arb.enqueue({ layer: 1, kind: "layer1_routine", id: "delivery_logged" });
    expect(h.arb.currentItem()?.id).toBe("delivery_logged");
  });

  it("rate-limits unsolicited remarks and suppresses them in critical flight", () => {
    const gates = { aiEnabled: true, layer2Chatter: "conversational" as const, criticalFlight: false, layer2TornDown: false };
    expect(layer2Allowed({ kind: "layer2_remark" }, gates, null, 0)).toBeNull();
    expect(layer2Allowed({ kind: "layer2_remark" }, gates, 0, 10_000)).toBe("rate_limited");
    expect(layer2Allowed({ kind: "layer2_remark" }, { ...gates, criticalFlight: true }, null, 0)).toBe("critical_flight");
    expect(layer2Allowed({ kind: "layer2_remark" }, { ...gates, layer2Chatter: "brief" }, null, 0)).toBe("remark_not_conversational");
    expect(layer2Allowed({ kind: "layer2_reply" }, { ...gates, layer2Chatter: "off" }, null, 0)).toBe("chatter_off");
    expect(layer2Allowed({ kind: "layer2_reply" }, { ...gates, layer2TornDown: true }, null, 0)).toBe("torn_down");
  });

  it("expires stale queued lines", () => {
    const h = harness();
    h.arb.enqueue({ layer: 1, kind: "layer1_urgent", id: "docked" });
    h.arb.enqueue({ layer: 1, kind: "layer1_routine", id: "delivery_logged" });
    h.setClock(60_000);
    h.ends.get("docked")!();
    expect(h.arb.currentItem()).toBeNull();
    expect(h.arb.log.some((l) => l.id === "delivery_logged" && l.action === "expired")).toBe(true);
  });

  it("Layer 2 follows Plan 29 teardown rules", () => {
    expect(layer2VoiceAllowed({ aiEnabled: false, memoryPressure: false, teardownRequested: false })).toBe(false);
    expect(layer2VoiceAllowed({ aiEnabled: true, memoryPressure: true, teardownRequested: true })).toBe(false);
    expect(layer2VoiceAllowed({ aiEnabled: true, memoryPressure: false, teardownRequested: true })).toBe(true);
    expect(layer2VoiceAllowed({ aiEnabled: true, memoryPressure: false, teardownRequested: false })).toBe(true);
  });

  it("cleans reply text and selects only new Nadir replies", () => {
    expect(cleanTextForSpeech("<think>hmm</think>Hold **720 t** ready.")).toBe("Hold 720 t ready.");
    const entries = [
      { id: "1", role: "user", text: "hi" },
      { id: "2", role: "relic", text: "Commander, ready." },
      { id: "3", role: "relic", text: "Sidecar query failed", modeTag: "LLM ERROR" },
    ];
    expect(selectSpeakableReplies(entries, new Set(["1"]), "brief").map((e) => e.id)).toEqual(["2"]);
    expect(selectSpeakableReplies(entries, new Set(), "off")).toEqual([]);
  });

  it("Layer 2 controller is mounted only behind <AiGate>", () => {
    const app = src("src/App.tsx");
    const match = app.match(/<AiGate>\s*<Suspense fallback=\{null\}>\s*<NadirCopilotDrawer \/>/);
    expect(match).not.toBeNull();
    const gateStart = match?.index ?? -1;
    expect(gateStart).toBeGreaterThan(-1);
    const gateEnd = app.indexOf("</AiGate>", gateStart);
    const l2 = app.indexOf("<NadirLayer2Voice />");
    expect(l2).toBeGreaterThan(gateStart);
    expect(l2).toBeLessThan(gateEnd);
  });
});

describe("Plan 35 M35.2 — ambient weave", () => {
  const ctx = (match: number): ShellContext => ({
    capturedAtUtc: "2026-12-27T00:00:00Z",
    activeView: "construction",
    activeSubTab: "hauling",
    activeLayer: "local",
    selectedSystem: { address: 560182888811, name: "HIP 88323" },
    selectedBody: { bodyId: 3, name: "HIP 88323 B" },
    selectedDepot: { kind: "depot", id: "42", displayName: "Orbital Construction Site: YTEC Relay" },
    selectedHaulingRow: null,
    flight: {
      stateKind: "docked",
      modeLabel: "DOCKED",
      system: "HIP 88323",
      body: null,
      docked: true,
      destination: null,
      cargoTons: 100,
      cargoCapacity: 720,
      depotMatchTons: match,
    },
  });

  it("formats shell context and seeds handoffs into the prompt block", () => {
    const text = formatShellContextForNadir(ctx(0), { kind: "depot", id: "42", displayName: "YTEC Relay" });
    expect(text).toContain("[SHELL CONTEXT]");
    expect(text).toContain("View=construction/hauling");
    expect(text).toContain("SelectedDepot=Orbital Construction Site: YTEC Relay");
    expect(text).toContain("Handoff=depot:YTEC Relay (id 42)");
    expect(handoffPrompt({ kind: "body", id: "3", displayName: "HIP 88323 B" })).toContain("HIP 88323 B");
  });

  it("drawer and handoffs refuse to open in Zero-AI Mode", () => {
    resetCopilotDrawer();
    expect(toggleCopilotDrawer(false)).toBe(false);
    expect(getCopilotDrawerState().open).toBe(false);
    expect(openCopilotWithHandoff({ kind: "depot", id: "42", displayName: "Relay" }, false)).toBe(false);
    expect(getCopilotDrawerState().open).toBe(false);
    expect(openCopilotWithHandoff({ kind: "depot", id: "42", displayName: "Relay" }, true)).toBe(true);
    expect(getCopilotDrawerState().open).toBe(true);
    expect(getCopilotDrawerState().handoff?.displayName).toBe("Relay");
    expect(setCopilotDrawerOpen(false, true)).toBe(false);
    expect(toggleCopilotDrawer(true)).toBe(true);
    resetCopilotDrawer();
  });

  it("shows only verified, non-dismissed briefs", () => {
    expect(deriveVerifiedBriefs(ctx(0))).toEqual([]);
    const briefs = deriveVerifiedBriefs(ctx(120));
    expect(briefs).toHaveLength(1);
    expect(briefs[0].verified).toBe(true);
    expect(pickVisibleBrief([...briefs, { id: "guess", text: "?", verified: false }], () => false)?.id).toBe(briefs[0].id);
    expect(pickVisibleBrief(briefs, () => true)).toBeNull();
  });

  it("every ambient weave surface sits inside <AiGate>", () => {
    const app = src("src/App.tsx");
    expect(app).toMatch(/<AiGate>[\s\S]*<NadirCopilotDrawer \/>[\s\S]*<\/AiGate>/);
    expect(app).toContain("toggleCopilotDrawer(enabled)");
    expect(src("src/components/shell/TitleBar.tsx")).toMatch(/<AiGate>\s*<NadirDrawerToggle \/>\s*<\/AiGate>/);
    expect(src("src/components/shell/FlightStatusStrip.tsx")).toMatch(/<AiGate>\s*(<Suspense[^>]*>\s*)?<NadirBriefPill/);
    expect(src("src/components/ai/DiscussWithNadirAction.tsx")).toMatch(/<AiGate>\s*<DiscussButton/);
    for (const f of ["src/components/construction/HaulingTab.tsx", "src/components/map3d/BodyInspector.tsx"]) {
      expect(src(f)).toContain("DiscussWithNadirAction");
    }
  });
});
