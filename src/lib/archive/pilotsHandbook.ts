/**
 * Plan 108 M108.2 — Official Pilots' Federation Handbook Reference Entries
 * aligned with Elite Dangerous's 4-branch Codex Hub (Commander, Discoveries,
 * Knowledge Base, Pilot's Handbook).
 */

export interface PilotsHandbookEntry {
  id: string;
  title: string;
  domain: string;
  summary: string;
  sections: Array<{ heading: string; body: string }>;
}

export const PILOTS_HANDBOOK_ENTRIES: readonly PilotsHandbookEntry[] = [
  {
    id: "hb-trailblazers",
    title: "Trailblazers Colonization & Two-Light Accord",
    domain: "Colonization",
    summary: "Orbital/surface construction slots, Strong vs. Weak economy links, and zero-cannibalization architecture.",
    sections: [
      {
        heading: "Construction Depots & Hauling",
        body: "Deploying a Colonisation Beacon opens an active Construction Depot requiring exact commodity deliveries. YKE Network tracks live depot deficits from your Elite Dangerous journals and estimates remaining landings against your active hull capacity.",
      },
      {
        heading: "Strong vs. Weak Economy Links",
        body: "Facilities on the same body form Strong Links, while system-wide installations form Weak Links. Grouping refineries on dedicated moons prevents cross-economy cannibalization on primary orbital starports.",
      },
    ],
  },
  {
    id: "hb-bgs",
    title: "Background Simulation (BGS) & Faction Hierarchy",
    domain: "Jurisdiction",
    summary: "Understanding Major Factions (Superpowers), Minor Factions, daily influence ticks, and conflict resolution.",
    sections: [
      {
        heading: "Superpowers vs. Minor Factions",
        body: "The Federation, Empire, and Alliance are Major Factions (Superpowers). System control is contested by Minor Factions such as YKE Technologies and Xenological Protection Agency via trade profit, bounty vouchers, missions, and cartographics.",
      },
      {
        heading: "Conflicts & Elections",
        body: "When two Minor Factions equalize influence, a 7-day War, Civil War, or Election determines asset ownership. Winning four days secures the contested starport or settlement.",
      },
    ],
  },
  {
    id: "hb-cartographics",
    title: "Exploration, FSS & DSS Cartographics",
    domain: "Cartographics",
    summary: "Full Spectrum System scanning, Detailed Surface Scanning, planetary rings, and exobiology surveys.",
    sections: [
      {
        heading: "Orbital & Surface Mapping",
        body: "Using the Full Spectrum System Scanner (FSS) reveals orbital parameters, barycentres, and signal sources. Mapping landable worlds with the Detailed Surface Scanner (DSS) reveals biological, geological, and Thargoid surface sites.",
      },
    ],
  },
  {
    id: "hb-carriers",
    title: "Fleet Carriers & Squadron Logistics",
    domain: "Fleet",
    summary: "Tritium fuel budgeting, 15-minute jump windows, carrier markets, and depot staging.",
    sections: [
      {
        heading: "Staging Heavy Freight",
        body: "Fleet Carriers provide up to 25,000 tons of mobile cargo storage for Trailblazers builds. YKE Network reads CarrierJumpRequest and CarrierStats directly from your journals to display live jump countdowns and commodity reserves.",
      },
    ],
  },
  {
    id: "hb-mining",
    title: "Planetary Ring Mining & Engineering",
    domain: "Operations",
    summary: "Laser, abrasion, sub-surface, and deep-core extraction plus blueprint & experimental engineering.",
    sections: [
      {
        heading: "Prospector & Refinery Telemetry",
        body: "Prospector limpets log exact asteroid composition and hotspot yields. Raw, Manufactured, and Encoded materials feed engineer blueprints and experimental effects tracked under Operations -> Engineering.",
      },
    ],
  },
];

export type CorporationSector =
  | "Shipbuilders"
  | "Weapon & Suit Manufacturers"
  | "Megacorporations"
  | "Research & Biotech"
  | "Financial & Cartographic";

export function classifyCorporationSector(corp: {
  name: string;
  kind: string;
}): CorporationSector {
  const hay = `${corp.name} ${corp.kind}`.toLowerCase();
  if (
    hay.includes("ship") ||
    hay.includes("delacy") ||
    hay.includes("lakon") ||
    hay.includes("gutamaya") ||
    hay.includes("core dynamics") ||
    hay.includes("zorgon") ||
    hay.includes("saud kruger")
  ) {
    return "Shipbuilders";
  }
  if (
    hay.includes("weapon") ||
    hay.includes("suit") ||
    hay.includes("manticore") ||
    hay.includes("kinematic") ||
    hay.includes("takahashi") ||
    hay.includes("supratech") ||
    hay.includes("rem-lok") ||
    hay.includes("remlok")
  ) {
    return "Weapon & Suit Manufacturers";
  }
  if (
    hay.includes("biotech") ||
    hay.includes("research") ||
    hay.includes("azimuth") ||
    hay.includes("aegis") ||
    hay.includes("xenolog")
  ) {
    return "Research & Biotech";
  }
  if (
    hay.includes("bank") ||
    hay.includes("zaonce") ||
    hay.includes("cartographic") ||
    hay.includes("galnet") ||
    hay.includes("exchange")
  ) {
    return "Financial & Cartographic";
  }
  return "Megacorporations";
}
