---
id: 93
title: "Expanded Lore Archive Category: Dedicated Pages, WikiDump Encyclopedia (Nadir-Trainable + CC BY-SA Attribution), GalNet PF Alerts/Entity Graph & Elite Corporations Map"
status: completed
target_version: v2.0.2
priority: P1
ai_connectivity: medium
depends_on: [16, 17, 51]
shipped_modules:
  - relic-lab/scripts/ingest_wiki_dump.py
  - relic-lab/scripts/export_lore_seed.py
  - src-tauri/resources/lore_seed.sqlite
  - src-tauri/src/db/schema.rs
  - src-tauri/src/db/mod.rs
  - src-tauri/src/commands/archive.rs
  - src-tauri/src/lib.rs
  - data/corporations_catalog.json
  - src/lib/archive/corporationsCatalog.ts
  - src/lib/archive/galnetIntelligence.ts
  - src/lib/ipc/archive.ts
  - src/components/archive/WikiEncyclopediaPage.tsx
  - src/components/archive/CorporationsPage.tsx
  - src/components/archive/GalnetPage.tsx
  - src/components/archive/LoreArchivePage.tsx
  - src/components/shell/NavRail.tsx
  - src/App.tsx
tags: [archive, lore, wiki, nadir, galnet, codex, beacons, corporations, graph, intelligence, navrail]
updated: 2027-01-01
---

# Plan 93: Expanded Archive & Intelligence Category (GalNet, Codex, Field Logs & Elite Corporations Map)

> **Antigravity Prompt (Standalone):**
> Implement Plan 93 ([`plans/backlog/93-expanded-archive-galnet-entity-graph-and-corporations-map.md`](plans/backlog/93-expanded-archive-galnet-entity-graph-and-corporations-map.md)): promote Lore Archive into a multi-tab **Archive / Intelligence** NavRail category separating **GalNet**, **Codex**, **Field Logs & Beacons**, **Corporations**, **Timeline**, and **NPC Registry** into dedicated top-level pages. Upgrade `GalnetPage.tsx` with automatic **`*Pilot's Federation ALERT*`** detection/filtering/visual priority framing plus an interactive **Entity & Association Graph** linking factions, superpowers, corporations, systems, and key figures across articles. Build the **Elite Corporations Intelligence Map** (`corporations_catalog` in local SQLite/seed + `CorporationsPage.tsx`) charting major galactic corporations (Incorporation Date, Subsidiaries & Parent Tree, Assets & Income, Military Capabilities, Executive Leadership such as CEO/VP, Superpower alignment, and linked GalNet corruption/accountability records). Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

---

## 1. Purpose & Narrative Vision

Today `LoreArchivePage.tsx` bundles GalNet, Codex, Field Logs, Tourist Beacons, the `2026-3312` Timeline, and the NPC Encounter Registry under a single `Lore Archive` NavRail entry. Each of those archives holds deep narrative and operational value that deserves room to breathe with its own sub-tabs, filters, and visualizations.

At the same time, Elite Dangerous's overarching story is shaped by megacorporations (Sirius Corporation, Brewer Corporation, Supratech, Core Dynamics, Gutamaya, Lakon, Faulcon DeLacy, Wreaken Construction, Azimuth Biotech, Aegis, Rackham Capital Investments, and more). As **YKE Technologies**, our corporate identity is built on proving that corruption is not inherent to the corporate structure itself, but a deliberate choice made by the individuals controlling an organization. Mapping Elite's corporations with cold, structured dossiers (incorporation dates, subsidiaries, assets, armed wings, executives, and GalNet paper trails) turns AI-Relic into an authentic corporate intelligence terminal.

---

## 2. Core Architecture & Features

### 2.1 NavRail Category Expansion (`NavRail.tsx` & `types.ts`)
Replace the cramped 2-item `Archive` group (which previously hid 8 sub-tabs inside `LoreArchivePage.tsx`) with a dedicated, **collapsed-by-default** `Lore Archive` NavRail category (auto-expanding whenever an archive route is active), while moving `Commodities` into `Pilot Ops` and `Field Manual` into `Trailblazers`:
- **Cross-Ref Search** (`archive`): Unified cross-reference search across all archive tables (Codex, GalNet, Beacons, Field Logs, CGs, Registry, Wiki Encyclopedia).
- **Timeline** (`timeline`): Chronological `2026-3312` galactic lore timeline.
- **GalNet** (`galnet`): Live + cached GalNet Intelligence Desk with `Feed | PF Alerts | Entity Graph` sub-tabs.
- **Codex** (`codex`): Galactic Codex discoveries and commander confirmation tracking.
- **Tourist Beacons** (`beacons`): Dedicated searchable Tourist Beacon browser.
- **Field Logs** (`field_logs`): Listening Posts, Generation Ships, INRA/Azimuth/California Nebula logs.
- **Encyclopedia** (`wiki`): Cleaned Elite Dangerous WikiDump corpus (`wiki_articles` + `wiki_links`) with clickable `[[wikilink]]` jumps, extracted `<ref>` sources, and per-article **CC BY-SA 3.0** contributor attribution.
- **Corporations** (`corporations`): Corporate Intelligence Dossier, Hierarchy Network, and GalNet Paper Trail Map.
- **NPC Registry** (`npc_encounters`): Global NPC ship encounter dossiers & killer cross-references.

### 2.4 WikiDump Ingestion & Dual-Channel Nadir Training Pipeline (`relic-lab/scripts/ingest_wiki_dump.py`)
- Reads `elite_dangerous_vault` (2,799 Markdown pages; strictly excludes 1.55 GB `Attachments/` images) and parses per-article YAML frontmatter (`title`, `source`, `tags`, `contributors`).
- Cleans MediaWiki residue (`![[...]]`, `<gallery>`, `{{templates}}`, converts `{| ... |}` pipe tables to Markdown, extracts `<ref>` footnotes to `references_json`, and records `[[wikilink]]` edges in `wiki_links`).
- Classifies pages into **Tier A (`lore`)**, **Tier B (`reference`)**, and **Tier C (`excluded`: stubs, disambiguations, GUI/Modding/Development/CQC)**.
- Hydrates `wiki_articles` + `wiki_links` into `src-tauri/resources/lore_seed.sqlite` and auto-hydrates both fresh and existing `%APPDATA%\YTEC\AI-Relic\relic.db` installs on startup (`hydrate_lore_seed_if_empty` + `lore_fts`).
- Exports `relic-lab/work/wiki_corpus_attributed.jsonl` (Zone 1 diegetically cleaned chunks for Nadir RAG/SFT/DPO with `Ref: WIKI-ARCHIVE/<slug>#<section>` IDs plus out-of-character `provenance` metadata carrying `source_url`, `contributors`, `license: "CC BY-SA 3.0"`, and external `<ref>` links) and `relic-lab/work/WIKI_DUMP_ATTRIBUTION.md`.

### 2.2 GalNet Intelligence Upgrade (`GalnetPage.tsx` + `src-tauri/src/db/`)
1. **Pilot's Federation ALERT Distinction:**
   - Parse every GalNet headline/body for the canonical Frontier prefix `*Pilot's Federation ALERT*` (case-insensitive, normalizing optional leading/trailing asterisks and whitespace).
   - Store a clean boolean `is_pf_alert` (computed on ingest and backfilled over existing `galnet_articles` rows).
   - Render PF Alerts with a dedicated high-signal crimson/amber alert ribbon, a dedicated **PF Alerts** sub-tab & filter chip (`All | PF Alerts Only | Standard Dispatches`), and stripped/clean display titles so the alert badge replaces ugly raw markdown asterisks.
2. **GalNet Sub-Tabs & Entity Relationship Graph:**
   - **Feed:** Clean editorial two-pane reader (article list + readable serif/sans body column, linked systems/factions chips, copy-system button).
   - **PF Alerts:** Filtered emergency/CG/Thargoid/Trailblazers broadcast log with chronological urgency strip.
   - **Entity Graph (`GalnetEntityGraph.tsx`):** Deterministic client-side co-occurrence & tagged entity network built from `galnet_articles` + `timeline_events` + `corporations_catalog`:
     - Nodes typed as **Superpower (Major Faction)**, **Corporation**, **Minor Faction**, **Person/Executive**, **Star System**, and **Event**.
     - Edges weighted by shared GalNet articles and explicit parent/subsidiary links.
     - Clicking any node highlights its 1-hop neighborhood and lists every linked GalNet article in the right inspector drawer (Canvas/SVG force-directed layout with zero heavy external runtime dependencies).

### 2.3 Elite Corporations Intelligence Map (`CorporationsPage.tsx` + `data/corporations_catalog.json`)
A structured, local-first, offline-bundled intelligence database of canonical Elite Dangerous corporations (seeded alongside `lore_seed.sqlite` and editable/extensible via local notes):

```ts
export interface CorporationExecutive {
  name: string;
  title: string; // "CEO", "Vice President", "Chairman", "Founder", "Director"
  status: "active" | "former" | "deceased" | "missing" | "imprisoned";
  notes?: string;
}

export interface CorporationRecord {
  id: string;
  name: string;
  kind: "megacorp" | "shipbuilder" | "defense" | "research" | "logistics" | "finance" | "squadron_corp";
  majorFactionAlignment: "Federation" | "Empire" | "Alliance" | "Independent";
  hqSystem: string;
  hqStation?: string | null;
  incorporationYear: number | null; // e.g., 2339 for Sirius Corporation, 3311 for YKE Technologies
  parentCorpId?: string | null;
  subsidiaryIds: string[];
  executives: CorporationExecutive[];
  assetsAndIncome: {
    estimatedScale: "galactic_megacorp" | "sector_major" | "regional" | "independent_operator";
    revenueSummary: string;
    keyAssets: string[]; // shipyards, megaships, orbital networks, patents
  };
  militaryCapabilities: {
    rating: "none" | "security_detail" | "private_fleet" | "naval_contractor" | "superpower_arm";
    summary: string;
    notableForces: string[];
  };
  governanceProfile: {
    ethicsTag: "transparent" | "mixed" | "opaque" | "compromised";
    accountabilityNotes: string; // documented GalNet scandals, cover-ups, or clean-governance contrasts
  };
  linkedGalnetKeywords: string[];
  linkedSystemNames: string[];
}
```

**Views inside `CorporationsPage.tsx`:**
1. **Corporate Map / Network View:** Interactive hierarchy & influence map showing Parent -> Subsidiary trees, Superpower alignments, and cross-corporate executive/conflict links (filterable by Superpower, Sector, and Ethics/Accountability profile, including **YKE Technologies** framed as a transparent independent contrast!).
2. **Dossier View:** Clean structured corporate profile card showing Incorporation Date, HQ System (with 1-click jump to Galactic Map), Executive Roster (`CEO`, `VP`, Directors), Subsidiaries, Assets & Income, Military Capabilities, and auto-matched live **GalNet Paper Trail** articles mentioning the corporation or its executives.
3. **Comparison Matrix:** Side-by-side table comparing corporations across Incorporation Year, Alignment, Scale, Military Tier, Subsidiary Count, and Documented Incidents.

---

## 3. Milestones

- **M93.1 — NavRail Category Expansion & Routing:** Promote `galnet`, `codex`, `beacons`, `corporations`, and `archive` cleanly inside the NavRail Archive/Intelligence category; update `VALID_NAV_SECTIONS`, `KNOWN_PAGE_SUB_TABS`, and `keybinds.ts` targets without breaking saved user preferences or Control Bridge routes.
- **M93.2 — GalNet PF Alert Classifier & Sub-Tab Overhaul:** Add `is_pf_alert` detection (Rust + TypeScript fallback), clean raw `*Pilot's Federation ALERT*` formatting, add `Feed | PF Alerts | Entity Graph` sub-tabs to `GalnetPage.tsx`.
- **M93.3 — GalNet Entity & Association Graph:** Build pure graph extractor (`src/lib/archive/galnetEntityGraph.ts`) + interactive SVG/Canvas explorer with node-type filters and linked article sidebar.
- **M93.4 — Elite Corporations Catalog & Intelligence Map:** Author verified canonical seed dataset (`data/corporations_catalog.json` covering Sirius Corp, Brewer Corp, Azimuth Biotech, Core Dynamics, Gutamaya, Lakon, Faulcon DeLacy, Zorgon Peterson, Saud Kruger, Wreaken Construction, Supratech, Aegis, Rackham Capital, Achilles Aerospace, and YKE Technologies), plus `CorporationsPage.tsx` with Network View, Dossier View, and GalNet Paper Trail matching.
- **M93.5 — Codex & Field Logs Polish + Tests:** Give `CodexPage.tsx` and `TouristBeaconsPage.tsx`/`FieldLogsView.tsx` clean standalone page headers and sub-tabs; add unit tests for PF Alert parsing, entity graph construction, and corporation dossier linking.

---

## 4. Verification Checklist

- [ ] `npx.cmd tsc --noEmit` exits `0`.
- [ ] `npx.cmd vitest run` passes all suites including new `galnetAlertAndGraph.test.ts` and `corporationsCatalog.test.ts`.
- [ ] `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` passes with 0 failures.
- [ ] GalNet articles containing `*Pilot's Federation ALERT*` display clean Alert badges and populate the `PF Alerts` sub-tab without duplicate raw asterisks.
- [ ] Corporations page displays Incorporation Date, Subsidiaries, Assets & Income, Military Capabilities, and Executives, and cross-links live GalNet articles accurately offline.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/93-expanded-archive-galnet-entity-graph-and-corporations-map.md`](plans/backlog/93-expanded-archive-galnet-entity-graph-and-corporations-map.md) completely, then implement Milestones `M93.1` through `M93.5`:
> 1. Promote `galnet`, `codex`, `beacons`, `corporations`, and `archive` as dedicated views under the Archive/Intelligence NavRail group and register `corporations` in `NavSection`, `VALID_NAV_SECTIONS`, `KNOWN_PAGE_SUB_TABS`, `navigationHistory.ts`, and `keybinds.ts`.
> 2. Add `*Pilot's Federation ALERT*` classification (`isPfAlert`, clean headline stripping) to GalNet ingestion/display and refactor `GalnetPage.tsx` into `Feed | PF Alerts | Entity Graph` sub-tabs.
> 3. Implement `src/lib/archive/galnetEntityGraph.ts` and `src/components/archive/GalnetEntityGraph.tsx` linking Superpowers, Corporations, Minor Factions, Figures, and Systems across cached GalNet articles and lore events.
> 4. Create `data/corporations_catalog.json` (canonical Elite megacorps + YKE Technologies with Incorporation Date, Subsidiaries, Assets & Income, Military Capabilities, Executives, and governance notes) and build `src/components/archive/CorporationsPage.tsx` with Network, Dossier, and Comparison views plus automatic GalNet paper-trail matching.
> 5. Add unit tests, run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, and report real output.
