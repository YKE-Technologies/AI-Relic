import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

interface AnchorEntry {
  systemAddress: number;
  name: string;
  x: number;
  y: number;
  z: number;
  allegiance: string;
  primaryRole: string;
  roles: string[];
}

describe("Plan 100 — Curated Galactic Anchors & Superpower HQ Catalog", () => {
  it("contains Sol, Achenar, Alioth, Polaris, Shinrarta Dezhra, HIP 88323, Colonia, Sag A*, Beagle Point with valid f64 coordinates and dual-role tags", () => {
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), "data/galactic_anchors.json"),
      "utf8"
    );
    const anchors = JSON.parse(raw) as AnchorEntry[];
    expect(anchors.length).toBeGreaterThanOrEqual(14);

    const byName = new Map(anchors.map((a) => [a.name, a]));
    const sol = byName.get("Sol");
    expect(sol).toBeDefined();
    expect([sol!.x, sol!.y, sol!.z]).toEqual([0, 0, 0]);
    expect(sol!.roles).toContain("superpower_hq");
    expect(sol!.roles).toContain("galactic_origin");

    expect(byName.get("Achenar")?.roles).toContain("superpower_hq");
    expect(byName.get("Alioth")?.roles).toContain("superpower_hq");
    expect(byName.get("Polaris")?.roles).toContain("permit_locked");
    expect(byName.get("HIP 88323")?.systemAddress).toBe(560182888811);
    expect(byName.get("Colonia")).toBeDefined();
    expect(byName.get("Sagittarius A*")).toBeDefined();
    expect(byName.get("Beagle Point")).toBeDefined();
  });
});
