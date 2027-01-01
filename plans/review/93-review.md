---
id: 93-review
title: "Plan 93 Review — Expanded Lore Archive Category, WikiDump Encyclopedia, GalNet Intelligence & Corporations Map"
status: completed
updated: 2027-01-01
---

# Plan 93 Review: Expanded Lore Archive, WikiDump Encyclopedia, GalNet Intelligence & Corporations Map

## Scope Shipped
1. **WikiDump Ingestion & Dual-Channel Nadir Corpus (`relic-lab/scripts/ingest_wiki_dump.py`, `export_lore_seed.py`):**
   - Parsed the 2,799-article Fandom Elite Dangerous Wiki dump (strictly excluding 1.55 GB of `Attachments/` media), stripped MediaWiki `{{templates}}`, `<gallery>`, and Obsidian embeds, converted `{| ... |}` tables to Markdown, extracted `<ref>` external sources, and built a 36,945-edge internal wikilink graph.
   - Hydrated **2,326 cleaned articles** (`1,202 lore`, `1,124 reference`; 162 meta/stub + 311 short pages excluded) into `src-tauri/resources/lore_seed.sqlite` (`24.30 MB`) with per-article `source_url`, `contributors_json`, `references_json`, and `CC BY-SA 3.0` attribution.
   - Exported **8,970 Zone 1 diegetically cleaned Nadir chunks** to `relic-lab/work/wiki_corpus_attributed.jsonl` (each carrying `Ref: WIKI-ARCHIVE/<slug>#<section>` for in-character retrieval plus out-of-character CC BY-SA 3.0 `provenance`) and generated `relic-lab/work/WIKI_DUMP_ATTRIBUTION.md`.
2. **Rust SQLite Schema, Auto-Hydration & IPC (`db/schema.rs`, `db/mod.rs`, `commands/archive.rs`, `lib.rs`):**
   - Added `wiki_articles` and `wiki_links` tables and updated `hydrate_lore_seed_if_empty` so both fresh installs and existing installs hydrate `wiki_articles` + `wiki_links` and rebuild `lore_fts` (indexing `wiki:` rows alongside Codex, GalNet, Beacons, Field Logs, CGs, and Registry).
   - Exposed `list_wiki_articles` and `get_wiki_article` (with resolved outbound and inbound backlinks) and extended `search_lore_crossref` + `load_lore_source_by_ref` with `wikiCount` and `"wiki"` source hits.
3. **Dedicated Lore Archive Pages & Collapsible NavRail Category:**
   - Promoted Lore Archive into a collapsed-by-default `Lore Archive` NavRail category (auto-expanding when active) containing 9 dedicated routes (`archive` Cross-Ref Search, `wiki` Encyclopedia, `galnet` GalNet, `corporations` Corporations, `timeline` Timeline, `codex` Codex, `beacons` Beacons, `field_logs` Field Logs, `npc_encounters` NPC Registry), relocating `Commodities` into `Pilot Ops` and `Field Manual` into `Trailblazers`.
   - Built `WikiEncyclopediaPage.tsx` (split-pane reader, Markdown table renderer, outbound/inbound wikilink rail, extracted external references, and CC BY-SA 3.0 contributor attribution footer).
   - Built `CorporationsPage.tsx` + `data/corporations_catalog.json` (16 canonical corporate dossiers including YKE Technologies, Dossiers / Alignment Map / Comparison Matrix views, and live GalNet paper-trail matching).
   - Upgraded `GalnetPage.tsx` + `galnetIntelligence.ts` with `*Pilot's Federation ALERT*` classification/badges (`Feed | PF Alerts | Entity Graph`) and interactive entity co-occurrence explorer.

## Verification Output (2027-01-01)
- **WikiDump Ingestion:** `ingest_wiki_dump.py` exited `0` (2,326 articles, 36,945 wikilink edges, 8,970 Nadir chunks, `lore_seed.sqlite` 24.30 MB).
- **TypeScript:** `npx.cmd tsc --noEmit` exited `0` (0 errors).
- **Frontend Tests:** `npx.cmd vitest run` passed **73/73 test files (456/456 tests)**, including new `plan93ArchiveIntelligence.test.ts` (3 tests) and updated `controlBridge.test.ts` / `MissionsPage.test.ts`.
- **Rust Check & Tests:** `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4` exited `0`; `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` passed **188/188 tests**.
