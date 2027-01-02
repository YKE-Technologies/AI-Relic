import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shortBodyLabel } from "../bodyLabel";

const REPO_ROOT = resolve(__dirname, "../../../..");

const PREFIX_STRIP_FILES = [
  "src/components/carriers/CarrierStagingPage.tsx",
  "src/components/construction/MasterBlueprintPanel.tsx",
  "src/components/construction/ObservedAssetsPanels.tsx",
  "src/components/construction/PlanningTab.tsx",
  "src/components/construction/PlanningVisualsStrip.tsx",
  "src/components/planetary/PlanetaryMapView.tsx",
  "src/components/planetary/TerrainUnwrapModal.tsx",
  "src/components/social/CommsPage.tsx",
  "src/components/economy/EconomyPage.tsx",
  "src/lib/orbital/kinematics.ts",
] as const;

describe("Plan 68: shortBodyLabel & dynamic active-system sweep", () => {
  it("strips the active system prefix cleanly across different star systems", () => {
    expect(shortBodyLabel("HIP 88323 B 3", "HIP 88323")).toBe("B 3");
    expect(shortBodyLabel("HIP 88536 A 2", "HIP 88536")).toBe("A 2");
    expect(
      shortBodyLabel("Col 285 Sector XX-X d1-2 3 a", "Col 285 Sector XX-X d1-2")
    ).toBe("3 a");
  });

  it("matches case-insensitively and escapes regex special characters", () => {
    expect(shortBodyLabel("hip 88323 bc 1", "HIP 88323")).toBe("bc 1");
    expect(shortBodyLabel("BD+12 345 (A) 2", "BD+12 345 (A)")).toBe("2");
  });

  it("returns the body name unchanged when stripping empties it or systemName is empty", () => {
    expect(shortBodyLabel("HIP 88323", "HIP 88323")).toBe("HIP 88323");
    expect(shortBodyLabel("HIP 88536 A 2", "")).toBe("HIP 88536 A 2");
    expect(shortBodyLabel("HIP 88536 A 2", "   ")).toBe("HIP 88536 A 2");
  });

  it("removes literal HIP 88323 prefix replace calls from all 16 audited sites", () => {
    const literalStripRe = /\.replace\(\s*(?:\/\^HIP 88323|"HIP 88323 "|'HIP 88323 ')/;
    for (const rel of PREFIX_STRIP_FILES) {
      const content = readFileSync(resolve(REPO_ROOT, rel), "utf8");
      expect(content, `${rel} still strips literal HIP 88323`).not.toMatch(
        literalStripRe
      );
    }
  });

  it("removes hardcoded HIP 88323 from index.html and tauri.conf.json window titles", () => {
    const indexHtml = readFileSync(resolve(REPO_ROOT, "index.html"), "utf8");
    expect(indexHtml).toContain("<title>YKE Network</title>");
    expect(indexHtml).not.toContain("HIP 88323");

    const tauriConf = JSON.parse(
      readFileSync(resolve(REPO_ROOT, "src-tauri/tauri.conf.json"), "utf8")
    ) as {
      productName: string;
      app: { windows: Array<{ title: string }> };
    };
    expect(tauriConf.productName).toBe("YKE Network");
    expect(tauriConf.app.windows[0]?.title).toBe("YKE Network");
  });
});
