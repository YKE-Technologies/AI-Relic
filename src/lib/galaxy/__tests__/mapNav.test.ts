import { describe, expect, it } from "vitest";
import {
  computeEnterBody,
  computeStepUpTarget,
  mapScaleForView,
  type MapNavState,
} from "../mapNav";
import {
  applyImportProgress,
  beginTransition,
  IDLE_SYSTEM_TRANSITION,
  markTransitionPhase,
  phaseReadout,
} from "../../map3d/systemTransition";

function makeNav(overrides: Partial<MapNavState> = {}): MapNavState {
  return {
    preferredSystemMap: "map3d",
    enteredFromGalaxy: false,
    lastGalaxyCamera: null,
    drillBodyId: null,
    zoomOutStepUpEnabled: false,
    ...overrides,
  };
}

describe("Plan 39 multi-scale map navigation (M39.4-M39.6)", () => {
  it("classifies views into galaxy, system, body, or none scales", () => {
    expect(mapScaleForView("galaxy")).toBe("galaxy");
    expect(mapScaleForView("map3d")).toBe("system");
    expect(mapScaleForView("orrery2d")).toBe("system");
    expect(mapScaleForView("planetary")).toBe("body");
    expect(mapScaleForView("dashboard")).toBe("none");
    expect(mapScaleForView("territory")).toBe("none");
  });

  it("drills down from System -> Body and steps back up Body -> System -> Galaxy", () => {
    const savedCam = {
      position: [10, 40, 80] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      topDownLocked: false,
    };
    const atSystem = makeNav({
      preferredSystemMap: "orrery2d",
      enteredFromGalaxy: true,
      lastGalaxyCamera: savedCam,
    });

    const bodyStep = computeEnterBody(12, "orrery2d", atSystem);
    expect(bodyStep.nextView).toBe("planetary");
    expect(bodyStep.nextMapNav.drillBodyId).toBe(12);
    expect(bodyStep.nextMapNav.preferredSystemMap).toBe("orrery2d");
    expect(bodyStep.nextMapNav.lastGalaxyCamera).toEqual(savedCam);

    // Body -> System returns to preferredSystemMap (orrery2d) and preserves camera
    const backToSys = computeStepUpTarget("planetary", bodyStep.nextMapNav);
    expect(backToSys).not.toBeNull();
    expect(backToSys!.nextView).toBe("orrery2d");
    expect(backToSys!.nextMapNav.drillBodyId).toBeNull();
    expect(backToSys!.nextMapNav.lastGalaxyCamera).toEqual(savedCam);

    // System -> Galaxy returns to galaxy and keeps lastGalaxyCamera for restoration
    const backToGalaxy = computeStepUpTarget(
      backToSys!.nextView,
      backToSys!.nextMapNav
    );
    expect(backToGalaxy).not.toBeNull();
    expect(backToGalaxy!.nextView).toBe("galaxy");
    expect(backToGalaxy!.nextMapNav.enteredFromGalaxy).toBe(false);
    expect(backToGalaxy!.nextMapNav.lastGalaxyCamera).toEqual(savedCam);

    // Galaxy -> stepUp is a no-op
    expect(
      computeStepUpTarget("galaxy", backToGalaxy!.nextMapNav)
    ).toBeNull();
  });

  it("wires system://import-progress messages into SystemTransition while switching", () => {
    let t = beginTransition(
      IDLE_SYSTEM_TRANSITION,
      1,
      560182888811,
      628902365547,
      "HIP 88536",
      1000
    );
    expect(phaseReadout(t.phase, "HIP 88536", t.statusDetail)).toBe(
      "Loading orbital bodies…"
    );

    // Progress for an unrelated system is ignored
    const ignored = applyImportProgress(
      t,
      999999,
      "fetching_spansh",
      "Wrong system"
    );
    expect(ignored).toBe(t);

    t = applyImportProgress(
      t,
      628902365547,
      "fetching_spansh",
      "Fetching system data from Spansh…"
    );
    expect(t.importing).toBe(true);
    expect(phaseReadout(t.phase, "HIP 88536", t.statusDetail)).toBe(
      "Fetching system data from Spansh…"
    );

    // Moving to building-scene clears import flag & falls back to scene readout
    t = markTransitionPhase(t, 1, "building-scene");
    expect(t.importing).toBe(false);
    expect(t.statusDetail).toBeNull();
    expect(phaseReadout(t.phase, "HIP 88536", t.statusDetail)).toBe(
      "Building orbits…"
    );
  });
});
