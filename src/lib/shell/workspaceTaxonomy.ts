import type { NavSection } from "../types";

export type WorkspaceScope = "local" | "global" | "hybrid";

export type WorkspaceArchetype =
  | "spatial_canvas"
  | "ledger_table"
  | "split_reader"
  | "portrait_gallery"
  | "timeline_spine"
  | "command_deck"
  | "social_stream"
  | "inspector_bench";

export interface WorkspaceTaxonomyEntry {
  id: NavSection;
  label: string;
  category: string;
  scope: WorkspaceScope;
  scopeLabel: string;
  archetype: WorkspaceArchetype;
}

export const WORKSPACE_TAXONOMY: Record<NavSection, WorkspaceTaxonomyEntry> = {
  dashboard: {
    id: "dashboard",
    label: "Dashboard",
    category: "Home",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "command_deck",
  },
  galaxy: {
    id: "galaxy",
    label: "Galactic Map",
    category: "Maps",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "spatial_canvas",
  },
  map3d: {
    id: "map3d",
    label: "3D Map",
    category: "Maps",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "spatial_canvas",
  },
  orrery2d: {
    id: "orrery2d",
    label: "2D Orrery",
    category: "Maps",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "spatial_canvas",
  },
  planetary: {
    id: "planetary",
    label: "Planetary",
    category: "Maps",
    scope: "hybrid",
    scopeLabel: "Local + Gallery",
    archetype: "spatial_canvas",
  },
  planning: {
    id: "planning",
    label: "Planning",
    category: "Trailblazers",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "inspector_bench",
  },
  hauling: {
    id: "hauling",
    label: "Hauling",
    category: "Trailblazers",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "ledger_table",
  },
  field_manual: {
    id: "field_manual",
    label: "Field Manual",
    category: "Trailblazers",
    scope: "local",
    scopeLabel: "Local Reference",
    archetype: "split_reader",
  },
  carriers: {
    id: "carriers",
    label: "Carriers",
    category: "Fleet",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "ledger_table",
  },
  trade: {
    id: "trade",
    label: "Trade",
    category: "Economy",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "ledger_table",
  },
  commodities: {
    id: "commodities",
    label: "Commodities",
    category: "Economy",
    scope: "local",
    scopeLabel: "Local Catalog",
    archetype: "ledger_table",
  },
  economy: {
    id: "economy",
    label: "System Economy",
    category: "Economy",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "command_deck",
  },
  missions: {
    id: "missions",
    label: "Missions",
    category: "Operations",
    scope: "hybrid",
    scopeLabel: "Local + Opt-In",
    archetype: "ledger_table",
  },
  passengers: {
    id: "passengers",
    label: "Passengers",
    category: "Operations",
    scope: "local",
    scopeLabel: "Local Journal",
    archetype: "ledger_table",
  },
  mining: {
    id: "mining",
    label: "Mining",
    category: "Operations",
    scope: "local",
    scopeLabel: "Local Journal",
    archetype: "inspector_bench",
  },
  engineering: {
    id: "engineering",
    label: "Engineering",
    category: "Operations",
    scope: "local",
    scopeLabel: "Local Journal",
    archetype: "inspector_bench",
  },
  xenobiology: {
    id: "xenobiology",
    label: "Xenobiology",
    category: "Operations",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "ledger_table",
  },
  factions: {
    id: "factions",
    label: "Factions",
    category: "Territory & BGS",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "ledger_table",
  },
  territory: {
    id: "territory",
    label: "Territory",
    category: "Territory & BGS",
    scope: "global",
    scopeLabel: "Shared Squadron",
    archetype: "spatial_canvas",
  },
  timeline: {
    id: "timeline",
    label: "Timeline",
    category: "Lore Archive",
    scope: "local",
    scopeLabel: "Local Archive",
    archetype: "timeline_spine",
  },
  wiki: {
    id: "wiki",
    label: "Galactic Wiki",
    category: "Lore Archive",
    scope: "local",
    scopeLabel: "Local Archive",
    archetype: "split_reader",
  },
  galnet: {
    id: "galnet",
    label: "GalNet",
    category: "Lore Archive",
    scope: "local",
    scopeLabel: "Local Archive",
    archetype: "split_reader",
  },
  corporations: {
    id: "corporations",
    label: "Corporations",
    category: "Lore Archive",
    scope: "hybrid",
    scopeLabel: "Archive + Media",
    archetype: "portrait_gallery",
  },
  codex: {
    id: "codex",
    label: "Codex",
    category: "Lore Archive",
    scope: "hybrid",
    scopeLabel: "Archive + Media",
    archetype: "portrait_gallery",
  },
  beacons: {
    id: "beacons",
    label: "Beacons",
    category: "Lore Archive",
    scope: "local",
    scopeLabel: "Local Archive",
    archetype: "split_reader",
  },
  field_logs: {
    id: "field_logs",
    label: "Field Logs",
    category: "Lore Archive",
    scope: "local",
    scopeLabel: "Local Archive",
    archetype: "split_reader",
  },
  npc_encounters: {
    id: "npc_encounters",
    label: "NPC Registry",
    category: "Lore Archive",
    scope: "hybrid",
    scopeLabel: "Local + Opt-In",
    archetype: "ledger_table",
  },
  comms: {
    id: "comms",
    label: "Comms",
    category: "Squadron",
    scope: "global",
    scopeLabel: "E2EE Squadron",
    archetype: "social_stream",
  },
  gallery: {
    id: "gallery",
    label: "Gallery",
    category: "Squadron",
    scope: "global",
    scopeLabel: "Shared Squadron",
    archetype: "portrait_gallery",
  },
  squadron: {
    id: "squadron",
    label: "Squadron",
    category: "Squadron",
    scope: "global",
    scopeLabel: "Shared Squadron",
    archetype: "command_deck",
  },
  roster: {
    id: "roster",
    label: "Roster",
    category: "Squadron",
    scope: "global",
    scopeLabel: "Shared Squadron",
    archetype: "ledger_table",
  },
  profile: {
    id: "profile",
    label: "Profile",
    category: "Squadron",
    scope: "hybrid",
    scopeLabel: "Local + Profile",
    archetype: "inspector_bench",
  },
  relic: {
    id: "relic",
    label: "Nadir (NDR-11)",
    category: "Local AI",
    scope: "local",
    scopeLabel: "Local-Only AI",
    archetype: "social_stream",
  },
  construction: {
    id: "construction",
    label: "Construction",
    category: "Trailblazers",
    scope: "hybrid",
    scopeLabel: "Local + Squadron",
    archetype: "ledger_table",
  },
  archive: {
    id: "archive",
    label: "Lore Archive",
    category: "Lore Archive",
    scope: "local",
    scopeLabel: "Local Archive",
    archetype: "split_reader",
  },
  settings: {
    id: "settings",
    label: "Settings",
    category: "System",
    scope: "local",
    scopeLabel: "Local Config",
    archetype: "inspector_bench",
  },
};

export function getWorkspaceTaxonomy(view: NavSection): WorkspaceTaxonomyEntry {
  return WORKSPACE_TAXONOMY[view];
}
