import type {
  NpcDossier,
  NpcEncounter,
  NpcEncounterFilter,
  NpcRegistryPrefs,
  NpcSyncResult,
  WikiArticleDetail,
  WikiIndexBundle,
} from "../types";
import { invoke, isTauriRuntime } from "./client";
export async function listTouristBeacons(
  limit = 2000
): Promise<import("../types").TouristBeacon[]> {
  if (isTauriRuntime()) {
    return invoke<import("../types").TouristBeacon[]>("list_tourist_beacons", {
      limit,
    });
  }
  return [];
}

export async function listCodexEntries(
  limit = 2000
): Promise<import("../types").CodexEntry[]> {
  if (isTauriRuntime()) {
    return invoke<import("../types").CodexEntry[]>("list_codex_entries", {
      limit,
    });
  }
  return [];
}

export async function searchLoreCrossRef(
  query: string,
  perSourceLimit = 80
): Promise<import("../types").CrossRefSearchResult> {
  if (isTauriRuntime()) {
    return invoke<import("../types").CrossRefSearchResult>(
      "search_lore_crossref",
      {
        query,
        perSourceLimit,
      }
    );
  }
  return {
    query,
    codexCount: 0,
    galnetCount: 0,
    beaconCount: 0,
    fieldLogCount: 0,
    cgCount: 0,
    registryCount: 0,
    wikiCount: 0,
    resolvedAlias: null,
    hits: [],
  };
}

export async function listWikiArticles(opts?: {
  query?: string | null;
  category?: string | null;
  tier?: string | null;
  limit?: number;
}): Promise<WikiIndexBundle> {
  if (isTauriRuntime()) {
    return invoke<WikiIndexBundle>("list_wiki_articles", {
      query: opts?.query ?? null,
      category: opts?.category ?? null,
      tier: opts?.tier ?? null,
      limit: opts?.limit ?? 150,
    });
  }
  return {
    totalArticles: 0,
    loreCount: 0,
    referenceCount: 0,
    categories: [],
    articles: [],
  };
}

export async function getWikiArticle(
  slug: string
): Promise<WikiArticleDetail | null> {
  if (isTauriRuntime()) {
    return invoke<WikiArticleDetail | null>("get_wiki_article", { slug });
  }
  return null;
}

export async function listFieldLogs(): Promise<
  import("../types").FieldLogEntry[]
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").FieldLogEntry[]>("list_field_logs");
  }
  return [];
}


export async function listTimelineEvents(): Promise<
  import("../types").TimelineEvent[]
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").TimelineEvent[]>("list_timeline_events");
  }
  return [];
}

export async function getLoreSourceRecord(
  sourceRef: string
): Promise<import("../types").CrossRefHit | null> {
  if (isTauriRuntime()) {
    return invoke<import("../types").CrossRefHit | null>(
      "get_lore_source_record",
      { sourceRef }
    );
  }
  return null;
}


// ---------------------------------------------------------------------------
// Plan 41: Global NPC Ship Encounter Registry
// ---------------------------------------------------------------------------

export async function listNpcEncounters(
  filter: NpcEncounterFilter | null,
  scope: "mine" | "global",
  limit?: number,
  offset?: number
): Promise<NpcEncounter[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NpcEncounter[]>("list_npc_encounters", {
    filter,
    scope,
    limit: limit ?? null,
    offset: offset ?? null,
  });
}

export async function getNpcDossier(npcKeyOrName: string): Promise<NpcDossier> {
  if (!isTauriRuntime()) {
    return {
      npcName: npcKeyOrName,
      npcKeys: [],
      sightings: 0,
      distinctCommanders: 0,
      distinctSystems: 0,
      firstSeenAt: null,
      lastSeenAt: null,
      ships: [],
      factions: [],
      timeline: [],
      killedCommanderCount: 0,
      killedCommanderAt: [],
    };
  }
  return invoke<NpcDossier>("get_npc_dossier", { npcKeyOrName });
}

export async function listRecentNpcEncounters(limit?: number): Promise<NpcEncounter[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NpcEncounter[]>("list_recent_npc_encounters", { limit: limit ?? null });
}

export async function getNpcRegistryPrefs(): Promise<NpcRegistryPrefs | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NpcRegistryPrefs>("get_npc_registry_prefs");
}

export async function setNpcRegistryPrefs(
  share: boolean | null,
  includeRoleNpcs: boolean | null,
  cooldownMin: number | null
): Promise<NpcRegistryPrefs> {
  return invoke<NpcRegistryPrefs>("set_npc_registry_prefs", {
    share,
    includeRoleNpcs,
    cooldownMin,
  });
}

export async function syncNpcEncounters(force = false): Promise<NpcSyncResult> {
  if (!isTauriRuntime()) {
    throw new Error("NPC registry sync requires the desktop app");
  }
  return invoke<NpcSyncResult>("sync_npc_encounters", { force });
}

export async function backfillNpcEncounters(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_npc_encounters");
}

// ---------------------------------------------------------------------------
// Plan 102 M102.2: Global Lore Archive / Codex Portraits & Emblems
// ---------------------------------------------------------------------------

export interface LoreMediaItem {
  targetKey: string;
  mediaUrl: string;
  storagePath: string;
  caption: string;
  credit: string;
  uploadedBy: string | null;
  updatedAt: string;
}

export async function listLoreMedia(): Promise<LoreMediaItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<LoreMediaItem[]>("list_lore_media");
}

export async function syncLoreMedia(): Promise<LoreMediaItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<LoreMediaItem[]>("sync_lore_media");
}

export async function uploadLoreMedia(input: {
  targetKey: string;
  dataBase64: string;
  mimeType: string;
  caption?: string;
  credit?: string;
}): Promise<LoreMediaItem> {
  if (!isTauriRuntime()) {
    throw new Error("Global Lore media uploads require the desktop runtime.");
  }
  return invoke<LoreMediaItem>("upload_lore_media", {
    targetKey: input.targetKey,
    dataBase64: input.dataBase64,
    mimeType: input.mimeType,
    caption: input.caption ?? null,
    credit: input.credit ?? null,
  });
}

export async function deleteLoreMedia(targetKey: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("delete_lore_media", { targetKey });
}

// ---------------------------------------------------------------------------
// Plan 103: Universal Multi-Tab Text Highlights (Per-User Local & Global)
// ---------------------------------------------------------------------------

export interface TextHighlightRecord {
  id: string;
  scope: "local" | "global";
  ownerUserId: string;
  ownerCmdr: string;
  category: string;
  navView: string;
  docKey: string;
  docTitle: string;
  exactText: string;
  prefix: string;
  suffix: string;
  blockIndex: number | null;
  colorKey: "amber" | "blue" | "emerald" | "crimson";
  note: string;
  tags: string[];
  synced: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertTextHighlightInput {
  id?: string;
  scope?: "local" | "global";
  category?: string;
  navView?: string;
  docKey: string;
  docTitle?: string;
  exactText: string;
  prefix?: string;
  suffix?: string;
  blockIndex?: number | null;
  colorKey?: "amber" | "blue" | "emerald" | "crimson";
  note?: string;
  tags?: string[];
}

export async function listTextHighlights(params?: {
  docKey?: string;
  category?: string;
  scope?: "all" | "local" | "global";
}): Promise<TextHighlightRecord[]> {
  if (!isTauriRuntime()) return [];
  return invoke<TextHighlightRecord[]>("list_text_highlights", {
    docKey: params?.docKey ?? null,
    category: params?.category ?? null,
    scope: params?.scope ?? null,
  });
}

export async function upsertTextHighlight(
  input: UpsertTextHighlightInput
): Promise<TextHighlightRecord | null> {
  if (!isTauriRuntime()) return null;
  return invoke<TextHighlightRecord>("upsert_text_highlight", { input });
}

export async function deleteTextHighlight(id: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("delete_text_highlight", { id });
}


