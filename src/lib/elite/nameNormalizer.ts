/**
 * Plan 94 M94.1 — Centralized Frontier Name Normalization Engine.
 *
 * Transforms raw Elite Dangerous Journal / Loadout / Outfitting / Shipyard / EngineerCraft
 * tokens (`$int_hyperdrive_overcharge_size5_class5_name;`, `ShieldBooster_HeavyDuty`,
 * `Type9_Military`, `special_shieldbooster_chunky`, or duplicated strings such as
 * `"Shield Booster ShieldBooster HeavyDuty"`) into crisp cockpit labels.
 */

const SHIP_NAMES: Record<string, string> = {
  sidewinder: "Sidewinder",
  eagle: "Eagle",
  hauler: "Hauler",
  adder: "Adder",
  empire_eagle: "Imperial Eagle",
  viper: "Viper Mk III",
  viper_mkiv: "Viper Mk IV",
  cobramkiii: "Cobra Mk III",
  cobramkiv: "Cobra Mk IV",
  cobramkv: "Cobra Mk V",
  diamondback: "Diamondback Scout",
  diamondbackxl: "Diamondback Explorer",
  type6: "Type-6 Transporter",
  dolphin: "Dolphin",
  empire_courier: "Imperial Courier",
  independant_trader: "Keelback",
  independent_trader: "Keelback",
  asp_scout: "Asp Scout",
  vulture: "Vulture",
  asp: "Asp Explorer",
  federation_dropship: "Federal Dropship",
  type7: "Type-7 Transporter",
  typex: "Alliance Chieftain",
  typex_2: "Alliance Crusader",
  typex_3: "Alliance Challenger",
  federation_dropship_mkii: "Federal Assault Ship",
  empire_trader: "Imperial Clipper",
  federation_gunship: "Federal Gunship",
  krait_light: "Krait Phantom",
  krait_mkii: "Krait Mk II",
  orca: "Orca",
  ferdelance: "Fer-de-Lance",
  mamba: "Mamba",
  python: "Python",
  python_nx: "Python Mk II",
  type8: "Type-8 Transporter",
  mandalay: "Mandalay",
  corsair: "Corsair",
  panthermkii: "Panther Clipper Mk II",
  type9: "Type-9 Heavy",
  type9_military: "Type-10 Defender",
  belugaliner: "Beluga Liner",
  anaconda: "Anaconda",
  federation_corvette: "Federal Corvette",
  cutter: "Imperial Cutter",
  testbuggy: "Scarab SRV",
  combat_multicrew_srv_01: "Scorpion SRV",
  empire_fighter: "GU-97 Imperial Fighter",
  federation_fighter: "F63 Condor",
  independent_fighter: "Taipan Fighter",
  gdn_hybrid_fighter_v1: "Trident Guardian SLF",
  gdn_hybrid_fighter_v2: "Javelin Guardian SLF",
  gdn_hybrid_fighter_v3: "Lance Guardian SLF",
};

const RATING_BY_CLASS_NUM: Record<string, string> = {
  "1": "E",
  "2": "D",
  "3": "C",
  "4": "B",
  "5": "A",
};

const MODULE_BASE_NAMES: Record<string, string> = {
  hyperdrive: "Frame Shift Drive",
  powerplant: "Power Plant",
  engine: "Thrusters",
  powerdistributor: "Power Distributor",
  lifesupport: "Life Support",
  sensors: "Sensors",
  fueltank: "Fuel Tank",
  cargorack: "Cargo Rack",
  corrosionproofcargorack: "Corrosion Resistant Cargo Rack",
  shieldgenerator: "Shield Generator",
  shieldgenerator_strong: "Prismatic Shield Generator",
  shieldgenerator_fast: "Bi-Weave Shield Generator",
  shieldcellbank: "Shield Cell Bank",
  shieldbooster: "Shield Booster",
  fuelscoop: "Fuel Scoop",
  fsdinterdictor: "FSD Interdictor",
  hullreinforcement: "Hull Reinforcement Package",
  modulereinforcement: "Module Reinforcement Package",
  metaalloyhullreinforcement: "Meta-Alloy Hull Reinforcement",
  guardianhullreinforcement: "Guardian Hull Reinforcement",
  guardianmodulereinforcement: "Guardian Module Reinforcement",
  guardianshieldreinforcement: "Guardian Shield Reinforcement",
  guardianfsdbooster: "Guardian FSD Booster",
  guardianpowerplant: "Guardian Hybrid Power Plant",
  guardianpowerdistributor: "Guardian Hybrid Power Distributor",
  repairer: "Auto Field-Maintenance Unit",
  dronecontrol_collection: "Collector Limpet Controller",
  dronecontrol_prospector: "Prospector Limpet Controller",
  dronecontrol_fueltransfer: "Fuel Transfer Limpet Controller",
  dronecontrol_repair: "Repair Limpet Controller",
  dronecontrol_hatchbreaker: "Hatch Breaker Limpet Controller",
  dronecontrol_decontamination: "Decontamination Limpet Controller",
  dronecontrol_recon: "Recon Limpet Controller",
  dronecontrol_research: "Research Limpet Controller",
  dronecontrol_unkvesselresearch: "Xeno Multi-Limpet Controller",
  multidronecontrol_mining: "Mining Multi-Limpet Controller",
  multidronecontrol_operations: "Operations Multi-Limpet Controller",
  multidronecontrol_rescue: "Rescue Multi-Limpet Controller",
  multidronecontrol_universal: "Universal Multi-Limpet Controller",
  refinery: "Refinery",
  detailedsurfacescanner: "Detailed Surface Scanner",
  planetapproachsuite: "Planetary Approach Suite",
  planetapproachsuite_advanced: "Planetary Approach Suite (Advanced)",
  dockingcomputer_standard: "Standard Docking Computer",
  dockingcomputer_advanced: "Advanced Docking Computer",
  supercruiseassist: "Supercruise Assist",
  buggybay: "Planetary Vehicle Hangar",
  fighterbay: "Fighter Hangar",
  passengercabin: "Passenger Cabin",
  // Hardpoints & Utility
  multicannon: "Multi-Cannon",
  pulselaser: "Pulse Laser",
  pulselaserburst: "Burst Laser",
  beamlaser: "Beam Laser",
  cannon: "Cannon",
  slugshot: "Fragment Cannon",
  railgun: "Railgun",
  plasmaaccelerator: "Plasma Accelerator",
  dumbfiremissilelauncher: "Dumbfire Missile Rack",
  basicmissilerack: "Seeker Missile Rack",
  torpedopylon: "Torpedo Pylon",
  minelauncher: "Mine Launcher",
  mininglaser: "Mining Laser",
  mining_abrblstr: "Abrasion Blaster",
  mining_subsurfdispmisle: "Sub-Surface Displacement Missile",
  mining_seismchrgwarhd: "Seismic Charge Launcher",
  chafflauncher: "Chaff Launcher",
  heatsinklauncher: "Heat Sink Launcher",
  electroniccountermeasure: "Electronic Countermeasure",
  plasmapointdefence: "Point Defence Turret",
  crimescanner: "Kill Warrant Scanner",
  cargoscanner: "Manifest Scanner",
  cloudscanner: "Frame Shift Wake Scanner",
  xenoscanner: "Xeno Scanner",
  shutdownfieldneutraliser: "Shutdown Field Neutraliser",
  causticsinklauncher: "Caustic Sink Launcher",
};

const BLUEPRINT_NAMES: Record<string, string> = {
  heavyduty: "Heavy Duty",
  longrange: "Increased Range",
  fastboot: "Faster Boot Sequence",
  shielded: "Shielded",
  overcharged: "Overcharged",
  armoured: "Armoured",
  lowemissions: "Low Emissions",
  dirty: "Dirty Drive Tuning",
  clean: "Clean Drive Tuning",
  driveStrengthened: "Drive Strengthening",
  drivestrengthened: "Drive Strengthening",
  chargeenhanced: "Charge Enhanced",
  highcapacity: "High Capacity",
  weaponfocused: "Weapon Focused",
  enginefocused: "Engine Focused",
  systemfocused: "System Focused",
  reinforced: "Reinforced",
  thermic: "Thermal Resistant",
  thermalresistant: "Thermal Resistant",
  kinetic: "Kinetic Resistant",
  kineticresistant: "Kinetic Resistant",
  explosive: "Blast Resistant",
  blastresistant: "Blast Resistant",
  resistaugmented: "Resistance Augmented",
  lightweight: "Lightweight",
  efficient: "Efficient",
  shortrange: "Short Range",
  rapidfire: "Rapid Fire",
  focused: "Focused",
  sturdy: "Sturdy",
  doubleShot: "Double Shot",
  doubleshot: "Double Shot",
  wideangle: "Wide Angle",
  fastscan: "Fast Scan",
  expanded: "Expanded Probe Scanning Radius",
  ammo: "Ammo Capacity",
  specialised: "Specialized",
  specialized: "Specialized",
};

const EXPERIMENTAL_EFFECTS: Record<string, string> = {
  special_shieldbooster_chunky: "Super Capacitors",
  special_shieldbooster_explosive: "Blast Block",
  special_shieldbooster_thermic: "Thermo Block",
  special_shieldbooster_kinetic: "Flow Control",
  special_fsd_heavy: "Mass Manager",
  special_fsd_fuelcapacity: "Deep Charge",
  special_fsd_cooled: "Thermal Spread",
  special_fsd_lightweight: "Stripped Down",
  special_engine_overloaded: "Drag Drives",
  special_engine_thermal: "Thermal Spread",
  special_engine_lightweight: "Stripped Down",
  special_engine_strong: "Drive Distributors",
  special_powerplant_highcapacity: "Monstered",
  special_powerplant_cooled: "Thermal Spread",
  special_powerplant_lightweight: "Stripped Down",
  special_powerplant_strong: "Double Braced",
  special_powerdistributor_fast: "Super Conduits",
  special_powerdistributor_capacity: "Cluster Capacitors",
  special_powerdistributor_lightweight: "Stripped Down",
  special_shield_regenerative: "Fast Charge",
  special_shield_health: "Hi-Cap",
  special_shield_thermic: "Thermal Block",
  special_shield_kinetic: "Force Block",
  special_shield_explosive: "Blast Block",
  special_shield_lowpower: "Lo-Draw",
  special_shieldcell_fast: "Recycling Cell",
  special_shieldcell_boss: "Boss Cells",
  special_armour_chunky: "Deep Plating",
  special_armour_kinetic: "Reflective Plating",
  special_armour_thermic: "Layered Plating",
  special_armour_explosive: "Angled Plating",
  special_hullreinforcement_chunky: "Deep Plating",
  special_auto_loader: "Auto Loader",
  special_corrosive_shell: "Corrosive Shell",
  special_incendiary_rounds: "Incendiary Rounds",
  special_emissive_munitions: "Emissive Munitions",
  special_thermal_vent: "Thermal Vent",
  special_thermal_conduit: "Thermal Conduit",
  special_thermal_shock: "Thermal Shock",
  special_oversized: "Oversized",
  special_stripped_down: "Stripped Down",
  special_double_braced: "Double Braced",
  special_flow_control: "Flow Control",
  special_drag_munitions: "Drag Munitions",
  special_feedback_cascade: "Feedback Cascade",
  special_super_penetrator: "Super Penetrator",
  special_plasma_slug: "Plasma Slug",
  special_target_lock_breaker: "Target Lock Breaker",
  special_dispersal_field: "Dispersal Field",
  special_dazzle_shell: "Dazzle Shell",
  special_scramble_spectrum: "Scramble Spectrum",
  special_concordant_sequence: "Concordant Sequence",
  special_regeneration_sequence: "Regeneration Sequence",
  special_smart_rounds: "Smart Rounds",
  special_screening_shell: "Screening Shell",
};

const SUIT_BASE_NAMES: Record<string, string> = {
  flightsuit: "Flight Suit",
  explorationsuit: "Artemis Suit",
  utilitysuit: "Maverick Suit",
  tacticalsuit: "Dominator Suit",
};

const SUIT_MOD_NAMES: Record<string, string> = {
  improvedjumpassist: "Improved Jump Assist",
  increasedairreserves: "Increased Air Reserves",
  improvedbatterycapacity: "Improved Battery Capacity",
  nightvision: "Night Vision",
  extraammo: "Extra Ammo Capacity",
  extrabackpackcapacity: "Extra Backpack Capacity",
  quietfootsteps: "Quieter Footsteps",
  combatmovementspeed: "Combat Movement Speed",
  damageresistance: "Damage Resistance",
  reducedtoolbatteryconsumption: "Reduced Tool Battery Consumption",
  increasedsprintduration: "Increased Sprint Duration",
  addedmeleedamage: "Added Melee Damage",
  fastershieldregen: "Faster Shield Regen",
  enhancedtracking: "Enhanced Tracking",
  backpackreloading: "Stowed Reloading",
  suppression_pressurised: "Noise Suppressor",
  suppression_unpressurised: "Audio Masking",
  greaterrange: "Greater Range",
  headshotdamage: "Headshot Damage",
  highermagazinesize: "Magazine Size",
  fasterhandling: "Faster Handling",
  stability: "Stability",
  scope: "Scope",
};

const KNOWN_BLUEPRINT_PREFIXES = [
  "shieldbooster",
  "shieldgenerator",
  "shieldcellbank",
  "powerplant",
  "powerdistributor",
  "hyperdrive",
  "fsd",
  "engine",
  "thrusters",
  "armour",
  "hullreinforcement",
  "weapon",
  "sensor",
  "sensors",
  "scanner",
  "misc",
  "chaff",
  "heatsink",
  "pointdefence",
  "lifesupport",
  "mc",
  "laser",
  "railgun",
  "pa",
  "missile",
  "mine",
  "cannon",
  "frag",
  "interdictor",
];

function stripFrontierWrappers(raw: string): string {
  return raw
    .trim()
    .replace(/^\$+/, "")
    .replace(/;+$/, "")
    .replace(/_name$/i, "")
    .trim();
}

function splitCamelAndUnderscore(raw: string): string[] {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function toTitleCase(raw: string): string {
  const UPPER_TOKENS = new Set(["FSD", "SCO", "AX", "SRV", "SLF", "ECM", "AFMU", "DSS", "NPC", "II", "III", "IV", "V", "VI"]);
  return splitCamelAndUnderscore(raw)
    .map((word) => {
      const upper = word.toUpperCase();
      if (UPPER_TOKENS.has(upper)) return upper;
      if (/^[0-9]+[A-E]$/i.test(word)) return upper;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

/** Normalizes any Frontier ship hull symbol or localised name into canonical form. */
export function formatShipName(raw?: string | null, localised?: string | null): string {
  const loc = localised?.trim();
  if (loc && !loc.startsWith("$") && !loc.includes("_")) {
    const locKey = loc.toLowerCase().replace(/[\s\-]+/g, "");
    if (SHIP_NAMES[locKey]) return SHIP_NAMES[locKey];
    return loc;
  }
  if (!raw?.trim()) return "Unknown Ship";
  const cleaned = stripFrontierWrappers(raw);
  const key = cleaned.toLowerCase();
  if (SHIP_NAMES[key]) return SHIP_NAMES[key];
  const compact = key.replace(/[\s\-_]+/g, "");
  for (const [k, v] of Object.entries(SHIP_NAMES)) {
    if (k.replace(/_/g, "") === compact) return v;
  }
  return toTitleCase(cleaned);
}

/** Normalizes raw Frontier module symbols (`$int_hyperdrive_overcharge_size5_class5_name;`) into clean cockpit labels. */
export function formatModuleName(raw?: string | null, localised?: string | null): string {
  const loc = localised?.trim();
  if (loc && !loc.startsWith("$") && !/^(int|hpt|ext)_/i.test(loc)) {
    return loc;
  }
  if (!raw?.trim()) return "Unknown Module";
  const cleaned = stripFrontierWrappers(raw);
  const lower = cleaned.toLowerCase();

  // If it already looks human-readable (spaces, no internal prefix), clean duplicates and return.
  if (cleaned.includes(" ") && !/^(int|hpt|ext)_/i.test(lower)) {
    return deduplicateConsecutiveTokens(cleaned);
  }

  let body = lower.replace(/^(int|hpt|ext)_/, "");
  const variants: string[] = [];

  if (body.includes("_overcharge")) {
    variants.push("SCO");
    body = body.replace("_overcharge", "");
  }
  if (body.includes("_fast") && body.startsWith("shieldgenerator")) {
    body = "shieldgenerator_fast" + body.slice("shieldgenerator".length).replace("_fast", "");
  }
  if (body.includes("_strong") && body.startsWith("shieldgenerator")) {
    body = "shieldgenerator_strong" + body.slice("shieldgenerator".length).replace("_strong", "");
  }
  if (body.includes("_ax_") || body.startsWith("at")) {
    if (body.includes("_enhanced")) {
      variants.push("Enhanced AX");
      body = body.replace("_enhanced", "");
    } else if (body.includes("_ax")) {
      variants.push("AX");
    }
    body = body.replace(/_ax/g, "");
  }
  if (body.includes("_preengineered") || body.includes("_v1")) {
    variants.push("Pre-Engineered");
    body = body.replace(/_(preengineered|v1)/g, "");
  }

  let sizeStr = "";
  let ratingStr = "";
  const sizeMatch = body.match(/_size(\d+)/);
  if (sizeMatch) {
    sizeStr = sizeMatch[1];
    body = body.replace(sizeMatch[0], "");
  }
  const classMatch = body.match(/_class(\d+)/);
  if (classMatch) {
    ratingStr = RATING_BY_CLASS_NUM[classMatch[1]] ?? classMatch[1];
    body = body.replace(classMatch[0], "");
  }

  let mountStr = "";
  for (const [token, label] of [
    ["_fixed", "Fixed"],
    ["_gimbal", "Gimballed"],
    ["_turret", "Turreted"],
  ] as const) {
    if (body.includes(token)) {
      mountStr = label;
      body = body.replace(token, "");
    }
  }

  // Hardpoint size tokens when no `_sizeN` is present
  for (const [token, sizeNum] of [
    ["_tiny", "0"],
    ["_small", "1"],
    ["_medium", "2"],
    ["_large", "3"],
    ["_huge", "4"],
  ] as const) {
    if (body.includes(token)) {
      if (!sizeStr) sizeStr = sizeNum;
      body = body.replace(token, "");
    }
  }

  body = body.replace(/^_+|_+$/g, "").replace(/_+/g, "_");
  const baseName = MODULE_BASE_NAMES[body] ?? toTitleCase(body);
  const classRating = sizeStr && ratingStr ? `${sizeStr}${ratingStr}` : sizeStr ? `Class ${sizeStr}` : "";

  const parts: string[] = [];
  if (classRating) parts.push(classRating);
  parts.push(baseName);
  if (variants.length > 0) parts.push(`(${variants.join(", ")})`);
  if (mountStr) parts.push(`[${mountStr}]`);
  return parts.join(" ");
}

/** Strips redundant module prefixes from Frontier blueprint IDs (`ShieldBooster_HeavyDuty` -> `Heavy Duty`). */
export function formatBlueprintName(raw?: string | null): string {
  if (!raw?.trim()) return "";
  let cleaned = stripFrontierWrappers(raw);

  // Strip known `ModulePrefix_Blueprint` structure
  if (cleaned.includes("_")) {
    const parts = cleaned.split("_").filter(Boolean);
    if (parts.length >= 2 && KNOWN_BLUEPRINT_PREFIXES.includes(parts[0].toLowerCase())) {
      cleaned = parts.slice(1).join("_");
    }
  }

  const compact = cleaned.toLowerCase().replace(/[\s_\-]+/g, "");
  if (BLUEPRINT_NAMES[compact]) return BLUEPRINT_NAMES[compact];
  if (BLUEPRINT_NAMES[cleaned]) return BLUEPRINT_NAMES[cleaned];

  return toTitleCase(cleaned);
}

/** Maps internal experimental effect tokens (`special_shieldbooster_chunky`) to canonical labels (`Super Capacitors`). */
export function formatExperimentalEffect(raw?: string | null, localised?: string | null): string {
  const loc = localised?.trim();
  if (loc && !loc.startsWith("$") && !loc.toLowerCase().startsWith("special_")) {
    return loc;
  }
  if (!raw?.trim()) return "";
  const cleaned = stripFrontierWrappers(raw);
  const lower = cleaned.toLowerCase();
  if (EXPERIMENTAL_EFFECTS[lower]) return EXPERIMENTAL_EFFECTS[lower];
  return toTitleCase(cleaned.replace(/^special_/i, ""));
}

/**
 * Collapses ugly concatenated strings like `"Shield Booster ShieldBooster HeavyDuty"`
 * into `"Shield Booster · Heavy Duty"`.
 */
export function deduplicateConsecutiveTokens(raw: string): string {
  const words = splitCamelAndUnderscore(raw);
  if (words.length <= 1) return raw.trim();

  // Remove repeated adjacent n-grams (1-word or 2-word repeats, case-insensitive)
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    if (
      out.length >= 2 &&
      i + 1 < words.length &&
      out[out.length - 2].toLowerCase() === words[i].toLowerCase() &&
      out[out.length - 1].toLowerCase() === words[i + 1].toLowerCase()
    ) {
      i += 2;
      continue;
    }
    if (out.length >= 1 && out[out.length - 1].toLowerCase() === words[i].toLowerCase()) {
      i += 1;
      continue;
    }
    out.push(words[i]);
    i += 1;
  }
  return out.join(" ");
}

export interface FormattedEngineeringSpec {
  module: string;
  blueprint: string;
  experimental: string;
  gradeLabel: string;
  display: string;
}

/**
 * Formats a complete module + engineering blueprint + grade + experimental effect cleanly
 * with zero duplicated prefix tokens.
 */
export function formatEngineeringSpec(input: {
  module?: string | null;
  moduleLocalised?: string | null;
  blueprint?: string | null;
  grade?: number | null;
  experimental?: string | null;
  experimentalLocalised?: string | null;
}): FormattedEngineeringSpec {
  const module = formatModuleName(input.module, input.moduleLocalised);
  let blueprint = formatBlueprintName(input.blueprint);

  // Guard against already-concatenated blueprint strings repeating the module name
  if (blueprint && module) {
    const modCompact = module.toLowerCase().replace(/[^a-z0-9]/g, "");
    const bpWords = splitCamelAndUnderscore(blueprint);
    if (bpWords.length >= 2) {
      const firstTwo = `${bpWords[0]}${bpWords[1]}`.toLowerCase();
      if (modCompact.endsWith(firstTwo)) {
        blueprint = toTitleCase(bpWords.slice(2).join(" "));
      }
    }
  }

  const experimental = formatExperimentalEffect(
    input.experimental,
    input.experimentalLocalised
  );
  const gradeLabel = input.grade != null && input.grade > 0 ? `G${input.grade}` : "";

  const segments: string[] = [];
  if (module) segments.push(module);
  const modSpec = [gradeLabel, blueprint].filter(Boolean).join(" ");
  if (modSpec) segments.push(modSpec);
  if (experimental) segments.push(experimental);

  return {
    module,
    blueprint,
    experimental,
    gradeLabel,
    display: segments.join(" · "),
  };
}

/** Normalizes Odyssey suit / backpack item names (`explorationsuit_class5` -> `Artemis Suit G5`). */
export function formatSuitOrItemName(raw?: string | null, localised?: string | null): string {
  const loc = localised?.trim();
  if (loc && !loc.startsWith("$")) return loc;
  if (!raw?.trim()) return "Unknown Item";
  const cleaned = stripFrontierWrappers(raw);
  const lower = cleaned.toLowerCase();

  const suitMatch = lower.match(/^(flightsuit|explorationsuit|utilitysuit|tacticalsuit)(?:_class(\d+))?/);
  if (suitMatch) {
    const base = SUIT_BASE_NAMES[suitMatch[1]] ?? toTitleCase(suitMatch[1]);
    return suitMatch[2] ? `${base} G${suitMatch[2]}` : base;
  }

  return toTitleCase(cleaned);
}

/** Normalizes Odyssey suit & weapon modification tokens (`suit_improvedbatterycapacity` -> `Improved Battery Capacity`). */
export function formatSuitModName(raw?: string | null): string {
  if (!raw?.trim()) return "";
  const cleaned = stripFrontierWrappers(raw).replace(/^(suit|weapon)_/i, "");
  const key = cleaned.toLowerCase();
  if (SUIT_MOD_NAMES[key]) return SUIT_MOD_NAMES[key];
  return toTitleCase(cleaned);
}
