import { describe, expect, it } from "vitest";
import {
  deduplicateConsecutiveTokens,
  formatBlueprintName,
  formatEngineeringSpec,
  formatExperimentalEffect,
  formatModuleName,
  formatShipName,
  formatSuitModName,
  formatSuitOrItemName,
} from "../nameNormalizer";
import {
  formatMajorFactionBadge,
  normalizeMajorFaction,
} from "../factionHierarchy";

describe("Plan 94: Frontier Name Normalization Engine", () => {
  it("normalizes 40+ Frontier ship hull IDs including Odyssey & Trailblazers hulls", () => {
    expect(formatShipName("CobraMkIII")).toBe("Cobra Mk III");
    expect(formatShipName("cobramkv")).toBe("Cobra Mk V");
    expect(formatShipName("Type9_Military")).toBe("Type-10 Defender");
    expect(formatShipName("Krait_Light")).toBe("Krait Phantom");
    expect(formatShipName("empire_trader")).toBe("Imperial Clipper");
    expect(formatShipName("federation_corvette")).toBe("Federal Corvette");
    expect(formatShipName("independant_trader")).toBe("Keelback");
    expect(formatShipName("python_nx")).toBe("Python Mk II");
    expect(formatShipName("type8")).toBe("Type-8 Transporter");
    expect(formatShipName("mandalay")).toBe("Mandalay");
    expect(formatShipName("corsair")).toBe("Corsair");
    expect(formatShipName("panthermkii")).toBe("Panther Clipper Mk II");
    expect(formatShipName("typex")).toBe("Alliance Chieftain");
    expect(formatShipName("typex_3")).toBe("Alliance Challenger");
    expect(formatShipName("cutter")).toBe("Imperial Cutter");
  });

  it("formats raw Frontier module tokens with class, rating, SCO variant, and mount", () => {
    expect(formatModuleName("$int_hyperdrive_size5_class5_name;")).toBe(
      "5A Frame Shift Drive"
    );
    expect(formatModuleName("int_hyperdrive_overcharge_size5_class5")).toBe(
      "5A Frame Shift Drive (SCO)"
    );
    expect(formatModuleName("$hpt_multicannon_gimbal_large_name;")).toBe(
      "Class 3 Multi-Cannon [Gimballed]"
    );
    expect(formatModuleName("$hpt_shieldbooster_size0_class5_name;")).toBe(
      "0A Shield Booster"
    );
    expect(formatModuleName("int_cargorack_size6_class1")).toBe("6E Cargo Rack");
    expect(formatModuleName("int_dronecontrol_collection_size3_class2")).toBe(
      "3D Collector Limpet Controller"
    );
  });

  it("strips redundant module prefixes from blueprints and maps experimental effects", () => {
    expect(formatBlueprintName("ShieldBooster_HeavyDuty")).toBe("Heavy Duty");
    expect(formatBlueprintName("$FSD_LongRange;")).toBe("Increased Range");
    expect(formatBlueprintName("Engine_Dirty")).toBe("Dirty Drive Tuning");
    expect(formatBlueprintName("PowerDistributor_ChargeEnhanced")).toBe(
      "Charge Enhanced"
    );
    expect(formatExperimentalEffect("special_shieldbooster_chunky")).toBe(
      "Super Capacitors"
    );
    expect(formatExperimentalEffect("special_fsd_heavy")).toBe("Mass Manager");
    expect(formatExperimentalEffect("special_engine_overloaded")).toBe(
      "Drag Drives"
    );
  });

  it("collapses duplicated module + blueprint concatenations cleanly", () => {
    expect(
      deduplicateConsecutiveTokens("Shield Booster ShieldBooster HeavyDuty")
    ).toBe("Shield Booster Heavy Duty");

    const spec = formatEngineeringSpec({
      module: "$hpt_shieldbooster_size0_class5_name;",
      blueprint: "ShieldBooster_HeavyDuty",
      grade: 5,
      experimental: "special_shieldbooster_chunky",
    });
    expect(spec.module).toBe("0A Shield Booster");
    expect(spec.blueprint).toBe("Heavy Duty");
    expect(spec.experimental).toBe("Super Capacitors");
    expect(spec.display).toBe(
      "0A Shield Booster · G5 Heavy Duty · Super Capacitors"
    );
  });

  it("normalizes Odyssey suits and suit/weapon mods", () => {
    expect(formatSuitOrItemName("explorationsuit_class5")).toBe("Artemis Suit G5");
    expect(formatSuitOrItemName("utilitysuit_class3")).toBe("Maverick Suit G3");
    expect(formatSuitOrItemName("tacticalsuit_class4")).toBe("Dominator Suit G4");
    expect(formatSuitModName("suit_increasedairreserves")).toBe(
      "Increased Air Reserves"
    );
    expect(formatSuitModName("suit_improvedjumpassist")).toBe(
      "Improved Jump Assist"
    );
    expect(formatSuitModName("weapon_backpackreloading")).toBe(
      "Stowed Reloading"
    );
    expect(formatSuitModName("weapon_noise_suppressor")).toBe("Noise Suppressor");
  });

  it("enforces canonical Major Faction (Superpower) hierarchy", () => {
    expect(normalizeMajorFaction("Federation")).toBe("Federation");
    expect(normalizeMajorFaction("Imperial")).toBe("Empire");
    expect(normalizeMajorFaction("Alliance")).toBe("Alliance");
    expect(normalizeMajorFaction("")).toBe("Independent");
    expect(formatMajorFactionBadge("Empire")).toBe("Empire (Superpower)");
    expect(formatMajorFactionBadge("Independent")).toBe("Independent");
  });
});
