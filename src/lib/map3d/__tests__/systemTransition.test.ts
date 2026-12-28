import { describe, expect, it } from "vitest";
import {
  beginTransition,
  decideOverlayTiming,
  endTransition,
  fadeDurations,
  IDLE_SYSTEM_TRANSITION,
  markTransitionPhase,
  phaseReadout,
  TRANSITION_MIN_VISIBLE_MS,
  TRANSITION_SHOW_DELAY_MS,
  transitionForAddressChange,
  type SystemTransition,
} from "../systemTransition";

const HIP = 560182888811;
const MECH = 123456789;

describe("system transition state machine", () => {
  it("starts in switching with the target name", () => {
    const t = beginTransition(IDLE_SYSTEM_TRANSITION, 1, HIP, MECH, "Mech", 1000);
    expect(t.phase).toBe("switching");
    expect(t.seq).toBe(1);
    expect(t.fromAddress).toBe(HIP);
    expect(t.toAddress).toBe(MECH);
    expect(t.toName).toBe("Mech");
    expect(t.startedAtMs).toBe(1000);
  });

  it("advances switching -> building-scene -> settling -> idle", () => {
    let t = beginTransition(IDLE_SYSTEM_TRANSITION, 1, HIP, MECH, "Mech", 0);
    t = markTransitionPhase(t, 1, "building-scene");
    expect(t.phase).toBe("building-scene");
    t = markTransitionPhase(t, 1, "settling");
    expect(t.phase).toBe("settling");
    t = endTransition(t, 1);
    expect(t.phase).toBe("idle");
  });

  it("ignores stale seqs so a superseded switch never rewrites a newer transition", () => {
    let t = beginTransition(IDLE_SYSTEM_TRANSITION, 1, HIP, MECH, "Mech", 0);
    t = beginTransition(t, 2, MECH, HIP, "HIP 88323", 50);
    expect(t.seq).toBe(2);
    expect(t.toName).toBe("HIP 88323");
    expect(t.startedAtMs).toBe(50);

    const staleMark = markTransitionPhase(t, 1, "error", "boom");
    expect(staleMark).toBe(t);
    const staleEnd = endTransition(t, 1);
    expect(staleEnd).toBe(t);
    const staleBegin = beginTransition(t, 1, HIP, MECH, "Mech", 60);
    expect(staleBegin).toBe(t);
  });

  it("records failures as error with the message", () => {
    let t = beginTransition(IDLE_SYSTEM_TRANSITION, 3, HIP, MECH, null, 0);
    t = markTransitionPhase(t, 3, "error", "Spansh timeout");
    expect(t.phase).toBe("error");
    expect(t.error).toBe("Spansh timeout");
    t = endTransition(t, 3);
    expect(t.phase).toBe("idle");
    expect(t.error).toBeNull();
  });

  it("does not mark phases on an idle transition", () => {
    const t = markTransitionPhase(IDLE_SYSTEM_TRANSITION, 0, "settling");
    expect(t).toBe(IDLE_SYSTEM_TRANSITION);
  });
});

describe("address changes outside switchManagedSystem", () => {
  it("ignores first load and same-system refreshes", () => {
    expect(
      transitionForAddressChange(IDLE_SYSTEM_TRANSITION, 0, null, HIP, "HIP 88323", 0)
    ).toBeNull();
    expect(
      transitionForAddressChange(IDLE_SYSTEM_TRANSITION, 0, HIP, HIP, "HIP 88323", 0)
    ).toBeNull();
  });

  it("starts a building-scene transition for adoption while idle", () => {
    const t = transitionForAddressChange(
      IDLE_SYSTEM_TRANSITION,
      4,
      HIP,
      MECH,
      "Mech",
      10
    );
    expect(t?.phase).toBe("building-scene");
    expect(t?.seq).toBe(4);
    expect(t?.toName).toBe("Mech");
  });

  it("moves an owning switch from switching to building-scene and fills the name", () => {
    const switching = beginTransition(IDLE_SYSTEM_TRANSITION, 5, HIP, MECH, null, 0);
    const t = transitionForAddressChange(switching, 5, HIP, MECH, "Mech", 20);
    expect(t?.phase).toBe("building-scene");
    expect(t?.toName).toBe("Mech");
    expect(t?.seq).toBe(5);
  });

  it("leaves an already building transition alone when the target matches", () => {
    const switching = beginTransition(IDLE_SYSTEM_TRANSITION, 5, HIP, MECH, "Mech", 0);
    const building = markTransitionPhase(switching, 5, "building-scene");
    expect(transitionForAddressChange(building, 5, HIP, MECH, "Mech", 20)).toBeNull();
  });

  it("restarts when the adopted system differs from the pending target", () => {
    const switching: SystemTransition = beginTransition(
      IDLE_SYSTEM_TRANSITION,
      5,
      HIP,
      MECH,
      "Mech",
      0
    );
    const t = transitionForAddressChange(switching, 6, HIP, 999, "Other", 30);
    expect(t?.phase).toBe("building-scene");
    expect(t?.toAddress).toBe(999);
    expect(t?.seq).toBe(6);
  });
});

describe("overlay anti-flicker timing", () => {
  const base = {
    startedAtMs: 0,
    shownAtMs: null,
    reducedMotion: false,
  };

  it("stays hidden during the show delay", () => {
    const d = decideOverlayTiming({
      ...base,
      phase: "switching",
      nowMs: 50,
      stage: "hidden",
    });
    expect(d.stage).toBe("hidden");
    expect(d.finish).toBe(false);
    expect(d.nextCheckInMs).toBe(TRANSITION_SHOW_DELAY_MS - 50);
  });

  it("never shows for a switch that settles before the show delay", () => {
    const d = decideOverlayTiming({
      ...base,
      phase: "settling",
      nowMs: 80,
      stage: "hidden",
    });
    expect(d.stage).toBe("hidden");
    expect(d.finish).toBe(true);
  });

  it("shows once the delay has elapsed", () => {
    const d = decideOverlayTiming({
      ...base,
      phase: "building-scene",
      nowMs: TRANSITION_SHOW_DELAY_MS,
      stage: "hidden",
    });
    expect(d.stage).toBe("visible");
  });

  it("holds a visible overlay for the minimum visible time after settling", () => {
    const early = decideOverlayTiming({
      ...base,
      phase: "settling",
      nowMs: 300,
      shownAtMs: 120,
      stage: "visible",
    });
    expect(early.stage).toBe("visible");
    expect(early.nextCheckInMs).toBe(TRANSITION_MIN_VISIBLE_MS - 180);

    const ready = decideOverlayTiming({
      ...base,
      phase: "settling",
      nowMs: 120 + TRANSITION_MIN_VISIBLE_MS,
      shownAtMs: 120,
      stage: "visible",
    });
    expect(ready.stage).toBe("leaving");
  });

  it("keeps the overlay up while the scene is still building", () => {
    const d = decideOverlayTiming({
      ...base,
      phase: "building-scene",
      nowMs: 5000,
      shownAtMs: 120,
      stage: "visible",
    });
    expect(d.stage).toBe("visible");
    expect(d.nextCheckInMs).toBeNull();
  });

  it("brings a fading overlay back when a newer switch restarts", () => {
    const d = decideOverlayTiming({
      ...base,
      phase: "switching",
      nowMs: 900,
      shownAtMs: 120,
      stage: "leaving",
    });
    expect(d.stage).toBe("visible");
  });

  it("shows errors immediately", () => {
    const d = decideOverlayTiming({
      ...base,
      phase: "error",
      nowMs: 10,
      stage: "hidden",
    });
    expect(d.stage).toBe("visible");
  });

  it("uses a short crossfade under reduced motion", () => {
    expect(fadeDurations(true)).toEqual({ fadeInMs: 120, fadeOutMs: 120 });
    expect(fadeDurations(false).fadeInMs).toBe(160);
    expect(fadeDurations(false).fadeOutMs).toBe(240);
  });

  it("maps phases to cockpit readouts", () => {
    expect(phaseReadout("switching", "Mech")).toBe("Loading orbital bodies…");
    expect(phaseReadout("building-scene", "Mech")).toBe("Building orbits…");
    expect(phaseReadout("settling", "Mech")).toBe("Framing system…");
    expect(phaseReadout("error", "Mech")).toBe("Couldn't load Mech");
  });
});
