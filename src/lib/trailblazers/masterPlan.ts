import type { DataLayer } from "../types";
import { stripConstructionPrefix, type ConstructionPlanItem } from "./planner";

export type MasterPlanEraId = 0 | 1 | 2 | 3 | 4;

export interface MasterPlanEraMeta {
  id: MasterPlanEraId;
  code: string;
  title: string;
  subtitle: string;
  goal: string;
  accent: string;
  targetStatsNote: string;
}

export interface MasterPlanEntry {
  id: string;
  era: MasterPlanEraId;
  realm: "Bright Gate" | "Crimson Furnace" | "Verdant Archipelago" | "Tilted Anvil";
  bodyId: number;
  slotKind: "orbital" | "surface";
  facilityKey: string;
  customName: string;
  status: "built" | "planned";
  priority: number;
  notes: string;
}

export interface TradeArterySpec {
  id: string;
  name: string;
  route: string;
  distanceLabel: string;
  shipProfile: string;
  mechanicalRole: string;
  narrativeRole: string;
  accent: string;
  focusBodyId: number;
}

export const MASTER_PLAN_META = {
  title: "The Two-Light Accord",
  subtitle: "HIP 88323 Long-Term System Master Blueprint",
  reserveSlotsNote:
    "Uses 77 of 114 slots (33/56 orbital, 44/58 surface), intentionally keeping 37 slots open as wilderness, Rhino mining, and future expansion headroom.",
} as const;

export const MASTER_PLAN_ERAS: readonly MasterPlanEraMeta[] = [
  {
    id: 0,
    code: "ERA 0",
    title: "Observed Baseline (Dec 3312)",
    subtitle: "14 Built Assets · Kuleshov Mines (Primary) + Evangelisti Reach (Port #1)",
    goal: "Anchor live built facilities so port escalation (Port #2 at base 6 T3) and colony sliders calculate accurately.",
    accent: "#4FB39A",
    targetStatsNote: "Pop +15 · Sec +16 · Tech +16 · Dev +23",
  },
  {
    id: 1,
    code: "ERA I",
    title: "The Bright Gate & High-Tech Flagship",
    subtitle: "6 Builds · ~265k t · Un-Escalated A 2 Ocellus (Port #2, 6 T3)",
    goal: "Pair A 2 (High Tech + Extraction) with A 2 a (Evangelisti Reach Refinery 3.45) across 0.23 LS and clear Tech 35+ for full Shipyard & Outfitting.",
    accent: "#3B9EFF",
    targetStatsNote: "Tech +38 (Shipyard Unlocked) · Sec +20 · Dev +40",
  },
  {
    id: 2,
    code: "ERA II",
    title: "Verdant Archipelago & Red Reach",
    subtitle: "20 Builds · ~270k t · 4 Zero-Escalation Large Surface Ports",
    goal: "Make Cluster BC 100% self-sufficient (BC 1 e Agri, BC 2 b Industrial, C 6 Extraction, C 4 a 0.08g Refinery) while banking +19 T3 points.",
    accent: "#4FB39A",
    targetStatsNote: "Pop +66 · Wealth +89 · SoL +68 · Bank +19 T3",
  },
  {
    id: 3,
    code: "ERA III",
    title: "The Accord Ring (A 7 Orbis)",
    subtitle: "6 Builds · ~276k t · Ammonia-Water Orbis (Port #3, 12 T3)",
    goal: "Crown Star A's ammonia-shrouded Water World at 2,074 LS with YTEC's diplomatic & botanical Orbis before T3 escalation jumps to 18.",
    accent: "#D99B38",
    targetStatsNote: "Pop +83 · Sec +26 · SoL +85 · Bank +10 T3",
  },
  {
    id: 4,
    code: "ERA IV",
    title: "Tilted Anvil & Crimson Skunkworks",
    subtitle: "31 Builds · ~340k t · BC 2 Asteroid Base (7 T2) + C 2 Coriolis (9 T2)",
    goal: "Finish the BC 1 bio archipelago and Selenium Rhino camps, carve an Asteroid Base into BC 2's sideways ring, and build C 2's deep-sector Skunkworks.",
    accent: "#D93848",
    targetStatsNote: "Pop +125 · Sec +29 · Tech +79 · Bank +19 T3",
  },
];

export const MASTER_PLAN_ARTERIES: readonly TradeArterySpec[] = [
  {
    id: "spine",
    name: "1. The 10-Second Spine",
    route: "A 2 (Ocellus High Tech/Ext) <-> A 2 a (Evangelisti Reach Refinery 3.45)",
    distanceLabel: "0.23 LS",
    shipProfile: "Type-9 / Panther Clipper Mk II (1-min loop)",
    mechanicalRole:
      "Self-supplying construction engine: Refinery metals & CMM Composites sit 0.23 LS from High Tech semiconductors, robotics, and ores.",
    narrativeRole:
      "The nonstop bright-light logistics heart of YKE Technologies right at 283 LS from jump-in.",
    accent: "#3B9EFF",
    focusBodyId: 6,
  },
  {
    id: "corridor",
    name: "2. The White-Light Corridor",
    route: "Bubble <-> A 1 (157 LS), A 2/2a (283 LS), A 6 a (1,101 LS), A 7 (2,074 LS)",
    distanceLabel: "157 - 2,074 LS",
    shipProfile: "Bubble loop haulers, diplomats, passenger liners",
    mechanicalRole:
      "External trade, Boom/Investment volume, and high-margin passenger traffic without forcing outsiders into a 26k LS slog.",
    narrativeRole:
      "YTEC's open, Alliance-leaning High Security corporate porch and diplomatic embassy at the A 7 Accord Ring.",
    accent: "#D99B38",
    focusBodyId: 14,
  },
  {
    id: "crossing",
    name: "3. The Red Crossing",
    route: "Star A (0 - 3,496 LS) <-> Cluster BC (26,148 - 28,679 LS)",
    distanceLabel: "~22,600 LS Gulf",
    shipProfile: "SCO fast-freighters & ALTAEAYUSH Squadron Carrier (15m jump)",
    mechanicalRole:
      "Carrier bulk staging & high-margin specialty runs moving BC 2 b Industrial machinery and BC 1 e Agriculture to Star A.",
    narrativeRole:
      "A natural security moat and customs filter shielding heavy foundries, xeno-biology labs, and quiet containment work.",
    accent: "#D93848",
    focusBodyId: 23,
  },
  {
    id: "deep-loop",
    name: "4. The Deep Loop",
    route: "C 6 (Ext) <-> C 4 a (0.08g Ref) <-> BC 2 b (Ind) <-> BC 1 e (Agri) <-> C 2 (HT)",
    distanceLabel: "10 - 3,000 LS",
    shipProfile: "Intra-cluster freighters, Rhino surface miners, ring miners",
    mechanicalRole:
      "100% closed-loop self-sufficiency inside Cluster BC: all five core economies sit within 3,000 LS behind the Gulf.",
    narrativeRole:
      "A self-reliant crimson frontier civilization able to mine, refine, feed, and defend itself independently.",
    accent: "#4FB39A",
    focusBodyId: 52,
  },
];

export const TWO_LIGHT_ACCORD_PLAN: readonly MasterPlanEntry[] = [
  // === ERA 0: OBSERVED BUILT BASELINE (14 Assets) ===
  {
    id: "accord-e0-01-kuleshov",
    era: 0,
    realm: "Crimson Furnace",
    bodyId: 23,
    slotKind: "orbital",
    facilityKey: "outpost_commercial",
    customName: "Kuleshov Mines",
    status: "built",
    priority: 0,
    notes: "[Era 0 · Primary Claim] Exempt Extraction Outpost at B 3 (26,164 LS). Historical YTEC claim anchor.",
  },
  {
    id: "accord-e0-02-shore",
    era: 0,
    realm: "Bright Gate",
    bodyId: 7,
    slotKind: "surface",
    facilityKey: "planetary_port_outpost",
    customName: "Shore Refinery",
    status: "built",
    priority: 1,
    notes: "[Era 0 · Built] Pure Rocky planetary port (Refinery 2.65, 4 Large pads) at A 2 a (283 LS).",
  },
  {
    id: "accord-e0-03-a2a-hub",
    era: 0,
    realm: "Bright Gate",
    bodyId: 7,
    slotKind: "surface",
    facilityKey: "hub_refinery",
    customName: "A 2 a Refinery Hub",
    status: "built",
    priority: 2,
    notes: "[Era 0 · Built] Second surface slot on A 2 a feeding Refinery Strong Links to Shore Refinery & Evangelisti Reach.",
  },
  {
    id: "accord-e0-04-pascali",
    era: 0,
    realm: "Bright Gate",
    bodyId: 13,
    slotKind: "surface",
    facilityKey: "planetary_port_outpost",
    customName: "Pascali Refinery",
    status: "built",
    priority: 3,
    notes: "[Era 0 · Built] Pure Rocky surface port (Refinery 2.65, Black Market) on steeply inclined 294 K moon A 6 a.",
  },
  {
    id: "accord-e0-05-a6a-hub",
    era: 0,
    realm: "Bright Gate",
    bodyId: 13,
    slotKind: "surface",
    facilityKey: "hub_refinery",
    customName: "A 6 a Refinery Hub",
    status: "built",
    priority: 4,
    notes: "[Era 0 · Built] Second surface slot on A 6 a supporting Pascali Refinery.",
  },
  {
    id: "accord-e0-06-chaviano",
    era: 0,
    realm: "Bright Gate",
    bodyId: 1,
    slotKind: "orbital",
    facilityKey: "installation_comms",
    customName: "Chaviano Relay",
    status: "built",
    priority: 5,
    notes: "[Era 0 · Built] Star A arrival communications relay.",
  },
  {
    id: "accord-e0-07-lees",
    era: 0,
    realm: "Crimson Furnace",
    bodyId: 42,
    slotKind: "orbital",
    facilityKey: "installation_comms",
    customName: "Lee's Inheritance",
    status: "built",
    priority: 6,
    notes: "[Era 0 · Built] Comms relay orbiting C 5 in the Crimson Furnace binary.",
  },
  {
    id: "accord-e0-08-hertz",
    era: 0,
    realm: "Crimson Furnace",
    bodyId: 4,
    slotKind: "orbital",
    facilityKey: "installation_satellite",
    customName: "Hertz Hub",
    status: "built",
    priority: 7,
    notes: "[Era 0 · Built] Star C orbital telemetry hub.",
  },
  {
    id: "accord-e0-09-tsiolkovsky",
    era: 0,
    realm: "Crimson Furnace",
    bodyId: 40,
    slotKind: "orbital",
    facilityKey: "installation_satellite",
    customName: "Tsiolkovsky Hub",
    status: "built",
    priority: 8,
    notes: "[Era 0 · Built] Orbital installation circling 0.08g polar moon C 4 a.",
  },
  {
    id: "accord-e0-10-vasyluk",
    era: 0,
    realm: "Crimson Furnace",
    bodyId: 38,
    slotKind: "surface",
    facilityKey: "settlement_military",
    customName: "Vasyluk Command Complex",
    status: "built",
    priority: 9,
    notes: "[Era 0 · Built] YTEC Military surface garrison on C 3 (+3 Sec).",
  },
  {
    id: "accord-e0-11-north",
    era: 0,
    realm: "Crimson Furnace",
    bodyId: 38,
    slotKind: "orbital",
    facilityKey: "installation_military",
    customName: "North Terminal",
    status: "built",
    priority: 10,
    notes: "[Era 0 · Built] Orbital Military installation above C 3 (+5 Sec, +1 T3).",
  },
  {
    id: "accord-e0-12-friend",
    era: 0,
    realm: "Crimson Furnace",
    bodyId: 23,
    slotKind: "orbital",
    facilityKey: "installation_security",
    customName: "Friend Enterprise",
    status: "built",
    priority: 11,
    notes: "[Era 0 · Built] High Security patrol installation at B 3 (+4 Sec, +1 T3).",
  },
  {
    id: "accord-e0-13-dhillon",
    era: 0,
    realm: "Bright Gate",
    bodyId: 6,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "Dhillon Mineralogic Territory",
    status: "built",
    priority: 12,
    notes: "[Era 0 · Built] Extraction settlement on A 2 (283 LS), anchoring A 2's Extraction Strong Link.",
  },
  {
    id: "accord-e0-14-evangelisti",
    era: 0,
    realm: "Bright Gate",
    bodyId: 7,
    slotKind: "orbital",
    facilityKey: "starport_coriolis",
    customName: "Evangelisti Reach",
    status: "built",
    priority: 13,
    notes: "[Era 0 · Built · Major Port #1] Pure Refinery Coriolis (Refinery 3.45, Large pads) at 283 LS. Protect from Ind/Mil links.",
  },

  // === ERA I: THE BRIGHT GATE & HIGH-TECH FLAGSHIP (6 Builds) ===
  {
    id: "accord-e1-01-a8-ring",
    era: 1,
    realm: "Bright Gate",
    bodyId: 15,
    slotKind: "orbital",
    facilityKey: "installation_mining_outpost",
    customName: "A 8 Outer Gate Ring Depot",
    status: "planned",
    priority: 14,
    notes: "[Era I] Star A exit customs buoy on the system's only inner ringed planet (3,496 LS). Awards +1 T2.",
  },
  {
    id: "accord-e1-02-a1-gate",
    era: 1,
    realm: "Bright Gate",
    bodyId: 5,
    slotKind: "orbital",
    facilityKey: "outpost_commercial",
    customName: "A 1 Sun-Gate Trade Outpost",
    status: "built",
    priority: 15,
    notes: "[Era I] Arrival trade outpost at 157 LS. Zero cross-body Weak Link bleed; awards +1 T2.",
  },
  {
    id: "accord-e1-03-a2-nadir-lab",
    era: 1,
    realm: "Bright Gate",
    bodyId: 6,
    slotKind: "surface",
    facilityKey: "settlement_research_large",
    customName: "Nadir Containment Lab",
    status: "planned",
    priority: 16,
    notes: "[Era I] +5 Tech, +2 T3, Vista Genomics link on A 2. Powers A 2's High Tech Strong Links.",
  },
  {
    id: "accord-e1-04-a2-hightech",
    era: 1,
    realm: "Bright Gate",
    bodyId: 6,
    slotKind: "surface",
    facilityKey: "hub_hightech",
    customName: "YTEC High Tech Hub",
    status: "planned",
    priority: 17,
    notes: "[Era I] +5 Tech, +1 T3, Shipyard Tech Progress on A 2.",
  },
  {
    id: "accord-e1-05-a2-scientific",
    era: 1,
    realm: "Bright Gate",
    bodyId: 6,
    slotKind: "surface",
    facilityKey: "hub_scientific",
    customName: "YTEC Scientific & Genomics Hub",
    status: "planned",
    priority: 18,
    notes: "[Era I] +5 Tech, +1 T3, Universal Cartographics & Vista Genomics links on A 2.",
  },
  {
    id: "accord-e1-06-a2-ocellus",
    era: 1,
    realm: "Bright Gate",
    bodyId: 6,
    slotKind: "orbital",
    facilityKey: "starport_ocellus",
    customName: "YTEC Flagship Ocellus",
    status: "planned",
    priority: 19,
    notes: "[Era I · Major Port #2 · Base 6 T3] Un-escalated T3 High Tech/Extraction Capital 0.23 LS from Evangelisti Reach. Pushes Tech to +38.",
  },

  // === ERA II: VERDANT ARCHIPELAGO & SELF-SUFFICIENT RED REACH (20 Builds) ===
  {
    id: "accord-e2-01-bc1e-port",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 52,
    slotKind: "surface",
    facilityKey: "planetary_port_outpost",
    customName: "BC 1 e Verdant Surface Port",
    status: "planned",
    priority: 20,
    notes: "[Era II] Zero-escalation 4-Large-pad Agricultural breadbasket anchor on retrograde thin-CO2 bio moon BC 1 e.",
  },
  {
    id: "accord-e2-02-bc1e-hydro",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 52,
    slotKind: "surface",
    facilityKey: "settlement_agri_small",
    customName: "BC 1 e Hydroponics Alpha",
    status: "planned",
    priority: 21,
    notes: "[Era II] Fast 3.1k t Agriculture T2 feeder (+0.4 Bio bonus on BC 1 e).",
  },
  {
    id: "accord-e2-03-bc1e-dome",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 52,
    slotKind: "orbital",
    facilityKey: "installation_space_farm",
    customName: "BC 1 e Orbital Agro-Dome",
    status: "planned",
    priority: 22,
    notes: "[Era II] +4 SoL, +1 T2 orbital Agriculture Strong Link above BC 1 e.",
  },
  {
    id: "accord-e2-04-bc1e-estates",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 52,
    slotKind: "surface",
    facilityKey: "settlement_agri_large",
    customName: "BC 1 e Conservatory Estates",
    status: "planned",
    priority: 23,
    notes: "[Era II] +5 SoL, +3 Pop, +2 T3 toward Era III Accord Ring Orbis.",
  },
  {
    id: "accord-e2-05-bc1e-botanical",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 52,
    slotKind: "surface",
    facilityKey: "settlement_agri_large",
    customName: "BC 1 e Botanical Works",
    status: "planned",
    priority: 24,
    notes: "[Era II] +5 SoL, +2 T3; medicinal & Onionhead-friendly hydroponic conservatory.",
  },
  {
    id: "accord-e2-06-bc1e-medical",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 52,
    slotKind: "orbital",
    facilityKey: "installation_medical",
    customName: "BC 1 e Bio-Medical Station",
    status: "planned",
    priority: 25,
    notes: "[Era II] +4 SoL, +3 Tech, +1 T3; unlocks Vista Genomics in the BC 1 bio archipelago.",
  },
  {
    id: "accord-e2-07-bc1b-cons",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 49,
    slotKind: "orbital",
    facilityKey: "outpost_civilian",
    customName: "BC 1 b Canopy Waystation",
    status: "planned",
    priority: 26,
    notes: "[Era II] Zero-bleed Colony Outpost above 5-Bio Rocky moon BC 1 b (+1 T2; keeps Rocky Refinery protected at #2 alongside Tourism).",
  },
  {
    id: "accord-e2-08-bc1b-farm",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 49,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "BC 1 b Ridge Assay Camp",
    status: "planned",
    priority: 27,
    notes: "[Era II] Fast 3.2k t Extraction T2 feeder on BC 1 b without pushing Rocky Refinery out of Top-2 protection.",
  },
  {
    id: "accord-e2-09-bc1b-retreat",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 49,
    slotKind: "surface",
    facilityKey: "settlement_tourism_large",
    customName: "BC 1 b Canopy Retreat",
    status: "planned",
    priority: 28,
    notes: "[Era II] +5 Wealth, +4 SoL, +2 T3 eco-tourism sanctuary under 0.11g thin-CO2 skies.",
  },
  {
    id: "accord-e2-10-bc1b-resort",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 49,
    slotKind: "surface",
    facilityKey: "settlement_tourism_large",
    customName: "BC 1 b Xeno-Botanical Resort",
    status: "planned",
    priority: 29,
    notes: "[Era II] +5 Wealth, +4 SoL, +2 T3; social showcase for visiting CMDRs and XPA scholars.",
  },
  {
    id: "accord-e2-11-bc1b-lounge",
    era: 2,
    realm: "Verdant Archipelago",
    bodyId: 49,
    slotKind: "orbital",
    facilityKey: "installation_tourist_bar",
    customName: "BC 1 b Horizon Lounge",
    status: "planned",
    priority: 30,
    notes: "[Era II] +4 Wealth, +3 SoL, +1 T3 overlooking BC 1's Serendibite ring.",
  },
  {
    id: "accord-e2-12-c6-port",
    era: 2,
    realm: "Crimson Furnace",
    bodyId: 43,
    slotKind: "surface",
    facilityKey: "planetary_port_outpost",
    customName: "C 6 Magma Extraction Port",
    status: "planned",
    priority: 31,
    notes: "[Era II] Zero-escalation 4-Large-pad Extraction titan (Metallic Magma + 3 Geo = +0.8 bonus, non-tidally-locked).",
  },
  {
    id: "accord-e2-13-c6-bore",
    era: 2,
    realm: "Crimson Furnace",
    bodyId: 43,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "C 6 Core Bore Site",
    status: "planned",
    priority: 32,
    notes: "[Era II] Fast 3.2k t Extraction T2 feeder on C 6.",
  },
  {
    id: "accord-e2-14-c6-ore",
    era: 2,
    realm: "Crimson Furnace",
    bodyId: 43,
    slotKind: "surface",
    facilityKey: "settlement_mining_large",
    customName: "C 6 Heavy Ore Complex",
    status: "planned",
    priority: 33,
    notes: "[Era II] +5 Wealth, +2 Dev, +2 T3 driving C 6 to 3.60 pure Extraction.",
  },
  {
    id: "accord-e2-15-c4a-port",
    era: 2,
    realm: "Crimson Furnace",
    bodyId: 40,
    slotKind: "surface",
    facilityKey: "planetary_port_outpost",
    customName: "C 4 a Polar Forge Port",
    status: "planned",
    priority: 34,
    notes: "[Era II] Zero-escalation 4-Large-pad Deep Refinery on 0.08g polar geyser moon (7.57h orbit, 2.4% Arsenic, 1.4% Tellurium).",
  },
  {
    id: "accord-e2-16-c4a-smelter",
    era: 2,
    realm: "Crimson Furnace",
    bodyId: 40,
    slotKind: "surface",
    facilityKey: "hub_refinery",
    customName: "C 4 a Silicate Smelter Hub",
    status: "planned",
    priority: 35,
    notes: "[Era II] +4 Dev, +1 T3; locks Refinery #1 + Extraction #2 locally so Cluster BC refines its own metals.",
  },
  {
    id: "accord-e2-17-bc2b-port",
    era: 2,
    realm: "Tilted Anvil",
    bodyId: 59,
    slotKind: "surface",
    facilityKey: "planetary_port_industrial",
    customName: "BC 2 b Cryo-Industrial Port",
    status: "planned",
    priority: 36,
    notes: "[Era II] Zero-escalation 4-Large-pad Industrial port (0.00 cross-body Industrial bleed; Industrial protected in Top-2 with Extraction).",
  },
  {
    id: "accord-e2-18-bc2b-foundry",
    era: 2,
    realm: "Tilted Anvil",
    bodyId: 59,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "BC 2 b Cryo-Ore Feed",
    status: "planned",
    priority: 37,
    notes: "[Era II] Fast Extraction T2 feeder on BC 2 b (zero Industrial bleed onto Star A Refineries).",
  },
  {
    id: "accord-e2-19-bc2b-fab",
    era: 2,
    realm: "Tilted Anvil",
    bodyId: 59,
    slotKind: "surface",
    facilityKey: "settlement_mining_large",
    customName: "BC 2 b Deep Geyser Extractor",
    status: "planned",
    priority: 38,
    notes: "[Era II] +5 Wealth, +2 Dev, +2 T3; feeds raw ore directly into BC 2 b's Industrial port with 0.00 Industrial weak-link bleed.",
  },
  {
    id: "accord-e2-20-bc2b-charter",
    era: 2,
    realm: "Tilted Anvil",
    bodyId: 59,
    slotKind: "orbital",
    facilityKey: "installation_government",
    customName: "BC 2 b Industrial Charter Authority",
    status: "planned",
    priority: 39,
    notes: "[Era II] +2 Sec, +3 SoL, +2 Dev, +1 T3; stabilizes outer industrial security without Military bleed.",
  },

  // === ERA III: THE ACCORD RING (6 Builds) ===
  {
    id: "accord-e3-01-a4-waystation",
    era: 3,
    realm: "Bright Gate",
    bodyId: 10,
    slotKind: "orbital",
    facilityKey: "outpost_civilian",
    customName: "A 4 Caldera Twin Waystation",
    status: "planned",
    priority: 40,
    notes: "[Era III] Scenic volcanic binary outpost at 676 LS. Zero weak-link bleed; +1 T2.",
  },
  {
    id: "accord-e3-02-a5-overlook",
    era: 3,
    realm: "Bright Gate",
    bodyId: 11,
    slotKind: "orbital",
    facilityKey: "outpost_civilian",
    customName: "A 5 Binary Overlook Outpost",
    status: "planned",
    priority: 41,
    notes: "[Era III] Mirror volcanic binary outpost at 674 LS. Zero weak-link bleed; +1 T2.",
  },
  {
    id: "accord-e3-03-a5-lounge",
    era: 3,
    realm: "Bright Gate",
    bodyId: 11,
    slotKind: "orbital",
    facilityKey: "installation_tourist_bar",
    customName: "A 5 Caldera View Lounge",
    status: "planned",
    priority: 42,
    notes: "[Era III] +4 Wealth, +3 SoL, +1 T3; boosts Star A Tourism & passenger traffic.",
  },
  {
    id: "accord-e3-04-stara-directorate",
    era: 3,
    realm: "Bright Gate",
    bodyId: 1,
    slotKind: "orbital",
    facilityKey: "installation_government",
    customName: "Star A YTEC Trade Directorate",
    status: "planned",
    priority: 43,
    notes: "[Era III] +2 Sec, +3 SoL, +2 Dev, +1 T3; corporate diplomatic headquarters at Star A.",
  },
  {
    id: "accord-e3-05-starb-patrol",
    era: 3,
    realm: "Crimson Furnace",
    bodyId: 3,
    slotKind: "orbital",
    facilityKey: "installation_government",
    customName: "Star B Red-Gate Directorate",
    status: "planned",
    priority: 44,
    notes: "[Era III] +2 Sec, +3 SoL, +2 Dev, +1 T3; hardens the Red Crossing gateway with zero Military weak-link bleed onto Star A Refineries.",
  },
  {
    id: "accord-e3-06-a7-orbis",
    era: 3,
    realm: "Bright Gate",
    bodyId: 14,
    slotKind: "orbital",
    facilityKey: "starport_orbis",
    customName: "The Accord Ring",
    status: "planned",
    priority: 45,
    notes: "[Era III · Major Port #3 · 12 T3] Diplomatic & Botanical Orbis Starport above Ammonia-Shrouded Water World A 7 (2,074 LS). Built before T2 ports to save 6 T3.",
  },

  // === ERA IV: THE TILTED ANVIL & CRIMSON SKUNKWORKS (31 Builds) ===
  {
    id: "accord-e4-01-bc1-ring",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 46,
    slotKind: "orbital",
    facilityKey: "outpost_industrial",
    customName: "BC 1 Serendibite Ring Outpost",
    status: "planned",
    priority: 46,
    notes: "[Era IV] Zero-bleed Industrial Outpost overlooking BC 1's Serendibite & Musgravite ring (+1 T2; keeps Gas Giant Industrial protected in Top-2).",
  },
  {
    id: "accord-e4-02-bc1c-stratum",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 50,
    slotKind: "surface",
    facilityKey: "settlement_agri_small",
    customName: "BC 1 c Stratum Nursery",
    status: "planned",
    priority: 47,
    notes: "[Era IV] Clean 3.1k t Agriculture T2 feeder on 5-bio moon BC 1 c.",
  },
  {
    id: "accord-e4-03-bc1c-tubus",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 50,
    slotKind: "surface",
    facilityKey: "settlement_agri_small",
    customName: "BC 1 c Tubus Hydro-Farm",
    status: "planned",
    priority: 48,
    notes: "[Era IV] Second Agriculture T2 feeder on BC 1 c.",
  },
  {
    id: "accord-e4-04-bc1c-seed",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 50,
    slotKind: "orbital",
    facilityKey: "installation_space_farm",
    customName: "BC 1 c Orbital Seed Bank",
    status: "planned",
    priority: 49,
    notes: "[Era IV] +4 SoL, +1 T2 orbital seed bank preserving BC 1 flora.",
  },
  {
    id: "accord-e4-05-bc1d-frutexa",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 51,
    slotKind: "surface",
    facilityKey: "settlement_agri_small",
    customName: "BC 1 d Frutexa Terrace",
    status: "planned",
    priority: 50,
    notes: "[Era IV] Agriculture T2 feeder on 4-bio moon BC 1 d.",
  },
  {
    id: "accord-e4-06-bc1d-tussock",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 51,
    slotKind: "surface",
    facilityKey: "settlement_agri_small",
    customName: "BC 1 d Tussock Field Station",
    status: "planned",
    priority: 51,
    notes: "[Era IV] Second Agriculture T2 feeder on BC 1 d.",
  },
  {
    id: "accord-e4-07-bc1d-biodome",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 51,
    slotKind: "orbital",
    facilityKey: "installation_space_farm",
    customName: "BC 1 d Bio-Dome Orbital",
    status: "planned",
    priority: 52,
    notes: "[Era IV] +4 SoL, +1 T2 orbital farm above BC 1 d.",
  },
  {
    id: "accord-e4-08-bc1f-meadow",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 53,
    slotKind: "surface",
    facilityKey: "settlement_agri_small",
    customName: "BC 1 f Outer Meadow Farm",
    status: "planned",
    priority: 53,
    notes: "[Era IV] Agriculture T2 feeder on outer 4-bio moon BC 1 f.",
  },
  {
    id: "accord-e4-09-bc1f-canopy",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 53,
    slotKind: "surface",
    facilityKey: "settlement_agri_small",
    customName: "BC 1 f Southern Canopy Plot",
    status: "planned",
    priority: 54,
    notes: "[Era IV] Second Agriculture T2 feeder on BC 1 f.",
  },
  {
    id: "accord-e4-10-bc1f-lodge",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 53,
    slotKind: "surface",
    facilityKey: "settlement_tourism_large",
    customName: "BC 1 f Ring-Rise Eco Lodge",
    status: "planned",
    priority: 55,
    notes: "[Era IV] +5 Wealth, +4 SoL, +2 T3 eco-lodge on BC 1's outermost moon.",
  },
  {
    id: "accord-e4-11-bc1f-bar",
    era: 4,
    realm: "Verdant Archipelago",
    bodyId: 53,
    slotKind: "orbital",
    facilityKey: "outpost_civilian",
    customName: "BC 1 f Ring-Rise Outpost",
    status: "planned",
    priority: 56,
    notes: "[Era IV] Zero-bleed Civilian Outpost overlooking all 6 moons of BC 1 (+1 T2; keeps BC 1 f Rocky Refinery protected at #2).",
  },
  {
    id: "accord-e4-12-bc2a-assay",
    era: 4,
    realm: "Tilted Anvil",
    bodyId: 57,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "BC 2 a Inner Ring Assay",
    status: "planned",
    priority: 57,
    notes: "[Era IV] 2.5% Arsenic rocky moon mining camp right outside BC 2's sideways rings (+1 T2).",
  },
  {
    id: "accord-e4-13-bc2a-tender",
    era: 4,
    realm: "Tilted Anvil",
    bodyId: 57,
    slotKind: "orbital",
    facilityKey: "outpost_commercial",
    customName: "BC 2 a Ring-Tender Outpost",
    status: "planned",
    priority: 58,
    notes: "[Era IV] Carrier support & ring-miner supply outpost (0 weak-link bleed, +1 T2).",
  },
  {
    id: "accord-e4-14-bc2c-tellurium",
    era: 4,
    realm: "Tilted Anvil",
    bodyId: 60,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "BC 2 c Tellurium Bore",
    status: "planned",
    priority: 59,
    notes: "[Era IV] Tellurium-bearing icy geyser camp (+1 T2) paired with BC 2 b.",
  },
  {
    id: "accord-e4-15-bc2c-fab",
    era: 4,
    realm: "Tilted Anvil",
    bodyId: 60,
    slotKind: "surface",
    facilityKey: "planetary_port_industrial",
    customName: "BC 2 c Twin-Geyser Industrial Port",
    status: "planned",
    priority: 60,
    notes: "[Era IV] Zero-escalation 4-Large-pad Industrial surface port on BC 2 b's binary twin (+1 T2, +3 Dev, 0.00 Industrial weak-link bleed).",
  },
  {
    id: "accord-e4-16-bc2d-rhino",
    era: 4,
    realm: "Tilted Anvil",
    bodyId: 61,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "BC 2 d Selenium Rhino Base",
    status: "planned",
    priority: 61,
    notes: "[Era IV] 4.2% Selenium (G4 Raw) Rhino surface mining base (+1 T2).",
  },
  {
    id: "accord-e4-17-bc2e-camp",
    era: 4,
    realm: "Tilted Anvil",
    bodyId: 62,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "BC 2 e Frontier Selenium Camp",
    status: "planned",
    priority: 62,
    notes: "[Era IV] 4.4% Selenium (system highest!) outer-edge Rhino camp at 28,656 LS (+1 T2).",
  },
  {
    id: "accord-e4-18-c5-ore",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 42,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "C 5 Binary Ore Site",
    status: "planned",
    priority: 63,
    notes: "[Era IV] Magma + 3 Geo extraction feeder on C 6's binary partner (+1 T2).",
  },
  {
    id: "accord-e4-19-c5-crust",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 42,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "C 5 Deep Crust Extractor",
    status: "planned",
    priority: 64,
    notes: "[Era IV] Second fast Extraction T2 feeder on C 5 (+1 T2).",
  },
  {
    id: "accord-e4-20-c4-bore",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 39,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "C 4 Inner Furnace Bore",
    status: "planned",
    priority: 65,
    notes: "[Era IV] Fast 3.2k t Extraction T2 feeder under polar moon C 4 a (+1 T2).",
  },
  {
    id: "accord-e4-21-c7-mine",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 44,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "C 7 Outer Furnace Mine",
    status: "planned",
    priority: 66,
    notes: "[Era IV] Fast 3.2k t Extraction T2 feeder on C 7 (+1 T2).",
  },
  {
    id: "accord-e4-22-c8-depot",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 45,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "C 8 Perimeter Ore Depot",
    status: "planned",
    priority: 67,
    notes: "[Era IV] Fast 3.2k t Extraction T2 feeder on Star C's outer world (+1 T2).",
  },
  {
    id: "accord-e4-23-b3-annex",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 23,
    slotKind: "surface",
    facilityKey: "settlement_mining_small",
    customName: "B 3 Kuleshov Surface Annex",
    status: "planned",
    priority: 68,
    notes: "[Era IV] Surface extraction annex directly beneath primary claim port Kuleshov Mines (+1 T2).",
  },
  {
    id: "accord-e4-24-b1-smelter",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 21,
    slotKind: "orbital",
    facilityKey: "outpost_industrial",
    customName: "B 1 Magma Smelter Outpost",
    status: "planned",
    priority: 69,
    notes: "[Era IV] Orbital smelter above 1,030 K Metal-Rich B 1 (0 weak-link bleed, +1 T2).",
  },
  {
    id: "accord-e4-25-a6a-waystation",
    era: 4,
    realm: "Bright Gate",
    bodyId: 13,
    slotKind: "orbital",
    facilityKey: "outpost_civilian",
    customName: "A 6 a High-Inclination Waystation",
    status: "planned",
    priority: 70,
    notes: "[Era IV] Clean orbital dock above Pascali Refinery on A 6 a (0 weak-link bleed, +1 T2).",
  },
  {
    id: "accord-e4-26-bc2-asteroid",
    era: 4,
    realm: "Tilted Anvil",
    bodyId: 54,
    slotKind: "orbital",
    facilityKey: "starport_asteroid",
    customName: "The Tilted Anvil",
    status: "planned",
    priority: 71,
    notes: "[Era IV · Major Port #4 · 7 T2] Carved Asteroid Base inside BC 2's vertical -86.9° Metal-Rich ring (368,810 km span).",
  },
  {
    id: "accord-e4-27-c2-skunkworks",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 37,
    slotKind: "surface",
    facilityKey: "settlement_research_large",
    customName: "C 2 Interceptor Skunkworks",
    status: "planned",
    priority: 72,
    notes: "[Era IV] +5 Tech, +2 T3; deep-sector Interceptor & xeno-propulsion R&D lab.",
  },
  {
    id: "accord-e4-28-c2-containment",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 37,
    slotKind: "surface",
    facilityKey: "hub_hightech",
    customName: "C 2 Fusion Containment Lab",
    status: "planned",
    priority: 73,
    notes: "[Era IV] +5 Tech, +1 T3; shielded off-manifest containment facility in the Red Reach.",
  },
  {
    id: "accord-e4-29-c2-xenolab",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 37,
    slotKind: "orbital",
    facilityKey: "installation_research",
    customName: "C 2 Orbital Xeno-Lab",
    status: "planned",
    priority: 74,
    notes: "[Era IV] +4 Tech, +1 T3, Vista Genomics link orbiting C 2.",
  },
  {
    id: "accord-e4-30-c2-vaultsec",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 37,
    slotKind: "orbital",
    facilityKey: "installation_government",
    customName: "C 2 Vault Directorate",
    status: "planned",
    priority: 75,
    notes: "[Era IV] +2 Sec, +3 SoL, +2 Dev, +1 T3; hardens C 2's perimeter without adding Military weak-link bleed to Star A Refineries.",
  },
  {
    id: "accord-e4-31-c2-coriolis",
    era: 4,
    realm: "Crimson Furnace",
    bodyId: 37,
    slotKind: "orbital",
    facilityKey: "starport_coriolis",
    customName: "Crimson Foundry",
    status: "planned",
    priority: 76,
    notes: "[Era IV · Major Port #5 · 9 T2] Deep-Sector High Tech & Extraction Coriolis (26,202 LS) serving Cluster BC's R&D capital.",
  },
];

export function isMasterPlanItem(item: Pick<ConstructionPlanItem, "id">): boolean {
  return item.id.startsWith("accord-");
}

export function extractEraFromPlanItem(
  item: Pick<ConstructionPlanItem, "id" | "notes">
): MasterPlanEraId | null {
  const m = item.id.match(/^accord-e([0-4])-/);
  if (m) return Number(m[1]) as MasterPlanEraId;
  if (item.notes) {
    if (item.notes.includes("[Era 0")) return 0;
    if (item.notes.includes("[Era I]") || item.notes.includes("[Era I ")) return 1;
    if (item.notes.includes("[Era II]") || item.notes.includes("[Era II ")) return 2;
    if (item.notes.includes("[Era III]") || item.notes.includes("[Era III ")) return 3;
    if (item.notes.includes("[Era IV]") || item.notes.includes("[Era IV ")) return 4;
  }
  return null;
}

/**
 * Checks whether a Master Plan entry is already represented in the user's current layer
 * (either by deterministic `accord-*` ID or by matching body + clean station name, so
 * pre-existing imported items like Evangelisti Reach or Shore Refinery are never duplicated).
 */
export function findMatchingExistingPlan(
  entry: MasterPlanEntry,
  existingPlans: readonly ConstructionPlanItem[]
): ConstructionPlanItem | undefined {
  const byId = existingPlans.find((p) => p.id === entry.id);
  if (byId) return byId;

  const targetClean = stripConstructionPrefix(entry.customName).toLowerCase();
  return existingPlans.find((p) => {
    if (p.bodyId !== entry.bodyId || p.slotKind !== entry.slotKind) return false;
    if (
      p.customName &&
      stripConstructionPrefix(p.customName).toLowerCase() === targetClean
    ) {
      return true;
    }
    return false;
  });
}

/**
 * Builds the ordered list of `ConstructionPlanItem` rows needed to stage the selected
 * Master Plan entries into `layer`, automatically skipping entries already present
 * and assigning non-overlapping `slotIndex` values per `(bodyId, slotKind)`.
 */
export function buildMasterPlanStageBatch(
  entries: readonly MasterPlanEntry[],
  existingPlans: readonly ConstructionPlanItem[],
  layer: DataLayer,
  updatedBy: string | null
): ConstructionPlanItem[] {
  const slotCounters = new Map<string, number>();
  for (const p of existingPlans) {
    const key = `${p.bodyId}:${p.slotKind}`;
    slotCounters.set(key, Math.max(slotCounters.get(key) ?? 0, p.slotIndex + 1));
  }

  const now = new Date().toISOString();
  const batch: ConstructionPlanItem[] = [];

  for (const entry of entries) {
    if (findMatchingExistingPlan(entry, existingPlans)) continue;
    const key = `${entry.bodyId}:${entry.slotKind}`;
    const slotIndex = slotCounters.get(key) ?? 0;
    slotCounters.set(key, slotIndex + 1);

    batch.push({
      id: entry.id,
      layer,
      bodyId: entry.bodyId,
      slotKind: entry.slotKind,
      slotIndex,
      facilityKey: entry.facilityKey,
      customName: entry.customName,
      status: entry.status,
      priority: entry.priority,
      notes: entry.notes,
      updatedBy: updatedBy ?? "YTEC Architect",
      updatedAt: now,
    });
  }

  return batch;
}

export const SUNGATE_PLAN_ID = "accord-e1-02-a1-gate" as const;
export const ERA_STATUS_STORAGE_PREFIX = "airelic.planning.eraStatus.v1" as const;

export type PlanCompletionLabel = "Planned" | "In Progress" | "Done (Built)";
export type EraCompletionState = "planned" | "in_progress" | "done";
export type EraCompletionOverride = EraCompletionState | "auto";
export type EraOverrideMap = Partial<Record<MasterPlanEraId, EraCompletionState>>;

export interface EraCompletionRollup {
  state: EraCompletionState;
  built: number;
  active: number;
  loaded: number;
  total: number;
}

export interface ResolvedEraCompletion {
  state: EraCompletionState;
  isOverridden: boolean;
  derivedState: EraCompletionState;
  built: number;
  total: number;
}

const VALID_ERA_IDS = new Set<number>([0, 1, 2, 3, 4]);
const VALID_ERA_STATES = new Set<string>(["planned", "in_progress", "done"]);

export function planCompletionLabel(
  status: ConstructionPlanItem["status"] | string | null | undefined
): PlanCompletionLabel {
  if (status === "built") return "Done (Built)";
  if (status === "active") return "In Progress";
  return "Planned";
}

export function deriveEraCompletion(
  eraId: MasterPlanEraId,
  plans: readonly ConstructionPlanItem[]
): EraCompletionRollup {
  const entries = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era === eraId);
  let loaded = 0;
  let built = 0;
  let active = 0;

  for (const entry of entries) {
    const match = findMatchingExistingPlan(entry, plans);
    if (!match) continue;
    loaded++;
    if (match.status === "built") {
      built++;
    } else if (match.status === "active") {
      active++;
    }
  }

  const total = entries.length;
  let state: EraCompletionState = "planned";
  if (total > 0 && built === total) {
    state = "done";
  } else if (built > 0 || active > 0) {
    state = "in_progress";
  }

  return { state, built, active, loaded, total };
}

export function eraStatusStorageKey(
  systemAddress: number | string,
  layer: DataLayer
): string {
  return `${ERA_STATUS_STORAGE_PREFIX}:${systemAddress}:${layer}`;
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadEraOverrides(
  systemAddress: number | string,
  layer: DataLayer,
  storage: Pick<Storage, "getItem"> | null = getDefaultStorage()
): EraOverrideMap {
  if (!storage) return {};
  try {
    const raw = storage.getItem(eraStatusStorageKey(systemAddress, layer));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: EraOverrideMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const id = Number(k);
      if (
        Number.isInteger(id) &&
        String(id) === k &&
        VALID_ERA_IDS.has(id) &&
        typeof v === "string" &&
        VALID_ERA_STATES.has(v)
      ) {
        result[id as MasterPlanEraId] = v as EraCompletionState;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveEraOverride(
  systemAddress: number | string,
  layer: DataLayer,
  eraId: MasterPlanEraId,
  override: EraCompletionOverride | null,
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = getDefaultStorage()
): EraOverrideMap {
  const current = loadEraOverrides(systemAddress, layer, storage);
  const next: EraOverrideMap = { ...current };
  if (override === null || override === "auto") {
    delete next[eraId];
  } else if (VALID_ERA_STATES.has(override)) {
    next[eraId] = override;
  }
  if (storage) {
    try {
      const key = eraStatusStorageKey(systemAddress, layer);
      if (Object.keys(next).length === 0) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, JSON.stringify(next));
      }
    } catch {
      // Ignore localStorage quota/privacy errors
    }
  }
  return next;
}

export function resolveEraCompletion(
  derived: EraCompletionRollup,
  override?: EraCompletionOverride | string | null
): ResolvedEraCompletion {
  if (typeof override === "string" && VALID_ERA_STATES.has(override)) {
    return {
      state: override as EraCompletionState,
      isOverridden: true,
      derivedState: derived.state,
      built: derived.built,
      total: derived.total,
    };
  }
  return {
    state: derived.state,
    isOverridden: false,
    derivedState: derived.state,
    built: derived.built,
    total: derived.total,
  };
}
