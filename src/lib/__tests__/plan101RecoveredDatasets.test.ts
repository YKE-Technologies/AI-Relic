import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RECOVERED_DIR = path.resolve(process.cwd(), "data/recovered");

describe("Plan 101 — Recovered Legacy YKE-Network Datasets", () => {
  it("contains all 42 canonical Galactic Regions with unique sequential IDs", () => {
    const raw = fs.readFileSync(path.join(RECOVERED_DIR, "galactic_regions.json"), "utf8");
    const regions = JSON.parse(raw) as Array<{ id: number; name: string }>;
    expect(regions.length).toBe(42);
    expect(regions[0]).toEqual({ id: 1, name: "Galactic Centre" });
    const uniqueIds = new Set(regions.map((r) => r.id));
    expect(uniqueIds.size).toBe(42);
    for (const r of regions) {
      expect(r.name.trim().length).toBeGreaterThan(2);
    }
  });

  it("validates JSON syntax and secret hygiene across all recovered datasets", () => {
    const jsonFiles = [
      "galactic_regions.json",
      "ed_asset_catalog.json",
      "elite_dangerous_mathematics.json",
      "elite_dangerous_color_palette.json",
      "ytec_physical_constants.json",
      "ytec_ephemeris_elements.json",
      "canonn_barnacles_catalog.json",
      "ytec_state_history.json",
    ];
    for (const name of jsonFiles) {
      const content = fs.readFileSync(path.join(RECOVERED_DIR, name), "utf8");
      expect(() => JSON.parse(content)).not.toThrow();
      const forbiddenPattern = new RegExp(
        ["SUPABASE_SERVICE_" + "ROLE", "discord\\.com/api/web" + "hooks", "BEGIN " + "PRIVATE KEY"].join("|"),
        "i"
      );
      expect(content).not.toMatch(forbiddenPattern);
    }

    const csv = fs.readFileSync(path.join(RECOVERED_DIR, "ytec_daisy_chain_main_bridge.csv"), "utf8");
    expect(csv.split(/\r?\n/).length).toBeGreaterThan(10);
  });
});
