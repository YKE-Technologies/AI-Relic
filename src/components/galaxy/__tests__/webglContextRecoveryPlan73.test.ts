import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const galaxyPath = resolve(__dirname, "../GalacticMapView.tsx");
const planetaryPath = resolve(__dirname, "../../planetary/PlanetaryMapView.tsx");
const map3dPath = resolve(__dirname, "../../map3d/Cartographic3DView.tsx");

const galaxySrc = readFileSync(galaxyPath, "utf8");
const planetarySrc = readFileSync(planetaryPath, "utf8");
const map3dSrc = readFileSync(map3dPath, "utf8");

describe("Plan 73: WebGL context-loss recovery for Galaxy and Planetary maps", () => {
  it("registers webglcontextlost (preventDefault) and webglcontextrestored (rendererEpoch bump) in GalacticMapView", () => {
    expect(galaxySrc).toContain('addEventListener("webglcontextlost"');
    expect(galaxySrc).toContain("ev.preventDefault()");
    expect(galaxySrc).toContain('addEventListener("webglcontextrestored"');
    expect(galaxySrc).toContain("setRendererEpoch((n) => n + 1)");
  });

  it("registers webglcontextlost (preventDefault) and webglcontextrestored (rendererEpoch bump) in PlanetaryMapView", () => {
    expect(planetarySrc).toContain('addEventListener("webglcontextlost"');
    expect(planetarySrc).toContain("ev.preventDefault()");
    expect(planetarySrc).toContain('addEventListener("webglcontextrestored"');
    expect(planetarySrc).toContain("setRendererEpoch((n) => n + 1)");
  });

  it("removes both context listeners before forceContextLoss() in GalacticMapView cleanup", () => {
    const rmLost = galaxySrc.indexOf('removeEventListener("webglcontextlost"');
    const rmRestored = galaxySrc.indexOf('removeEventListener("webglcontextrestored"');
    const forceLoss = galaxySrc.indexOf("renderer.forceContextLoss()");
    expect(rmLost).toBeGreaterThan(-1);
    expect(rmRestored).toBeGreaterThan(-1);
    expect(forceLoss).toBeGreaterThan(-1);
    expect(rmLost).toBeLessThan(forceLoss);
    expect(rmRestored).toBeLessThan(forceLoss);
  });

  it("removes both context listeners before forceContextLoss() in PlanetaryMapView cleanup", () => {
    const rmLost = planetarySrc.indexOf('removeEventListener("webglcontextlost"');
    const rmRestored = planetarySrc.indexOf('removeEventListener("webglcontextrestored"');
    const forceLoss = planetarySrc.indexOf("renderer.forceContextLoss()");
    expect(rmLost).toBeGreaterThan(-1);
    expect(rmRestored).toBeGreaterThan(-1);
    expect(forceLoss).toBeGreaterThan(-1);
    expect(rmLost).toBeLessThan(forceLoss);
    expect(rmRestored).toBeLessThan(forceLoss);
  });

  it("includes rendererEpoch in GalacticMapView scene effect deps and PlanetaryMapView mount + content effect deps", () => {
    expect(galaxySrc).toContain("}, [sceneSignature, routeSignature, setLastGalaxyCamera, rendererEpoch]);");
    expect(planetarySrc).toContain("}, [rendererEpoch]);");
    expect(planetarySrc).toContain(
      "}, [body, subSolar, showTerminator, terrainTexture, stations, pois, pins, galleryPins, selectedGalleryPinId, shipPos, draftCoord, rendererEpoch]);"
    );
  });

  it("leaves Cartographic3DView context-loss handlers unchanged", () => {
    expect(map3dSrc).toContain('created.domElement.addEventListener("webglcontextlost", (ev) => {');
    expect(map3dSrc).toContain("ev.preventDefault();");
    expect(map3dSrc).toContain('created.domElement.addEventListener("webglcontextrestored", () => {');
    expect(map3dSrc).toContain("setRendererEpoch((n) => n + 1);");
  });
});
