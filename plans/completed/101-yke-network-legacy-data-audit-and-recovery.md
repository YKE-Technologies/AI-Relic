---
id: 101
title: "Legacy YKE-Network Forensic Audit, Data Extraction & Selective Recovery"
status: done
target_version: v2.1
priority: P2
ai_connectivity: low
depends_on: [93, 94, 100]
shipped_modules:
  - "plans/research/yke-network-recovery-inventory.md"
  - "data/recovered/galactic_regions.json"
  - "data/recovered/canonn_barnacles_catalog.json"
  - "data/recovered/ed_asset_catalog.json"
  - "data/recovered/elite_dangerous_mathematics.json"
  - "data/recovered/elite_dangerous_color_palette.json"
  - "data/recovered/ytec_physical_constants.json"
  - "data/recovered/ytec_ephemeris_elements.json"
  - "data/recovered/ytec_state_history.json"
  - "data/recovered/ytec_daisy_chain_main_bridge.csv"
tags: [recovery, archive, datasets, galnet, regions, yke-network, astrometry, lore, audit]
updated: 2027-01-02
---

# Plan 101: Legacy `YKE-Network-main` Forensic Audit, Data Extraction & Selective Recovery

> **Antigravity Prompt (Standalone):**
> Execute Plan 101 ([`plans/backlog/101-yke-network-legacy-data-audit-and-recovery.md`](plans/backlog/101-yke-network-legacy-data-audit-and-recovery.md)): run a disciplined, read-only forensic audit of `C:\Users\YTEC\Projects\.Dev\YKE-Network-main` (never copying legacy web/Python spaghetti wholesale, never importing secrets or personal credentials), catalog the schema, provenance, and quality of every recoverable dataset into a concise audit report (`plans/research/yke-network-recovery-inventory.md`), and selectively migrate verified, high-value static datasets into AI-Relic's clean `data/` and `lore_seed.sqlite` pipeline (Galactic Region IDs & Sector catalogs for Plans 84/100, historical GalNet & Community Goals archives + faction government descriptions for Plan 93, Frontier math/color/asset reference tables for Plans 91/94, and YKE Technologies historical colony/faction records for Plan 87). Verify all imported JSON/CSV files with schema validation tests (`npx.cmd vitest run` + `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`).

---

## 1. Purpose & Recovery Discipline

`C:\Users\YTEC\Projects\.Dev\YKE-Network-main` is Dylan's earlier prototype Elite Dangerous companion project. Preliminary directory inspection (2027-01-01) confirmed it contains a **large collection of curated datasets, historical archives, Galactic Region tables, YKE Technologies minor-faction records, and Elite math/astrometry references** that would take weeks to re-assemble from scratch.

**Non-Negotiable Recovery Guardrails:**
1. **Data & Verified Math Only — Zero Legacy Code Dump:** Do NOT copy ad-hoc Python/HTML/JS routes into AI-Relic; extract only clean, verified datasets, taxonomies, and proven formulas into AI-Relic's locked Tauri 2 + Rust + React 19 + TypeScript architecture.
2. **Zero Secrets or Personal Artifacts:** Never read, copy, or commit `.env`, `secrets_vault.py` outputs, credentials, cookies, personal emails, or raw local journal backups from `YKE-Network-main`.
3. **Provenance & License Hygiene:** Verify each file's origin (Frontier in-game text, public ED community catalogs, personal YTEC logs, vs third-party scraped HTML) before bundling anything into AI-Relic's tracked repo.
4. **Read-Only on Source Folder:** Never modify or delete anything inside `C:\Users\YTEC\Projects\.Dev\YKE-Network-main`.

---

## 2. Preliminary Asset Inventory (Identified 2027-01-01)

| Recovery Bucket | Candidate Source Files in `YKE-Network-main` | Target AI-Relic Plan / Module |
|---|---|---|
| **A. Galactic Regions, Sectors & Deep-Space Cartography** | `data/region/regionID.csv`, `regionID_numsort.csv`, `sector-list.csv`, `sector-dates.csv`, `sector-discovery.csv`, `data/out_of_galaxy_systems.csv`, `data/archive/sources/neutron_positions.bin`, `data/orrery/psrj.json`, `scripts/seed/seed_galmap_investigations.py`, `scripts/util/normalize_system_names.py` | **Plan 84** (42 Galactic Regions & Living Atlas) & **Plan 100** (Astrometric Ingest) |
| **B. Historical GalNet, Community Goals & Lore Codex** | `data/archive/sources/pre2020_GalNet.json`, `post2020_GalNet.json`, `inara_cgs.json`, `post_05_2021_cgs.json`, `Guardians Codex _ Canonn Research Group.htm`, `FrontierAstro - Gazetteer.htm`, `data/faction_government_ingame_descriptions.ods`, `scripts/seed/seed_codex_taxonomy.py`, `seed_knowledge_core.py`, `scripts/scrape/tag_brookes.py` | **Plan 93** (Expanded Archive, GalNet PF Alerts & Entity Graph, Corporations) & `lore_seed.sqlite` |
| **C. YKE Technologies Historical Colony & Faction Records** | `data/minor_faction/yke_technologies/**` (controlled/colonized snapshots), `data/Stock 1 Daisy Chain (V.2) - Main Bridge.csv`, `data/archive/sources/architect_blueprint_V005.json`, `data/archive/sources/cmdr_discoveries.json`, `docs/state_history.json` | **Plan 87** (YTEC Chronicle & Initiatives) & Trailblazers historical archive |
| **D. Elite Mathematics, Reference Tables & Normalization** | `data/archive/sources/ed_asset_catalog.json`, `elite_dangerous_mathematics.json`, `elite_dangerous_color_palette.json`, `data/constants.json`, `data/ephemeris_elements.json`, `data/Hyperspace.ods`, `data/Distances.ods`, `data/spectrum.csv`, `data/sound/librosa/hyperspace.ogg` | **Plan 94** (Name Normalization & Terminology), **Plan 91** (Palette/Color research), & Orbital Engine |

---

## 3. Milestones

- **M101.1 — Deep Read-Only Audit & Provenance Report (`plans/research/yke-network-recovery-inventory.md`):** Inspect file sizes, schemas, row counts, encoding cleanliness, and overlap with AI-Relic's existing `lore_seed.sqlite` / `data/` for every file in Buckets A–D; classify each as `MIGRATE_CLEAN`, `MERGE_DEDUPE`, `REFERENCE_ONLY`, or `SKIP_DUPLICATE/UNSAFE`.
- **M101.2 — Cartography & Region Dataset Extraction (Bucket A):** Import clean `regionID` (42 canonical Galactic Regions) + sector tables and any verified anchor/anomaly coordinates into `data/` (with TypeScript/Rust schema tests).
- **M101.3 — Historical GalNet, CGs & Faction Government Descriptions (Bucket B):** Deduplicate `pre2020_GalNet.json` / `post2020_GalNet.json` and `faction_government_ingame_descriptions` against existing `lore_seed.sqlite` (applying Plan 98 `M98.6` text sanitization and Plan 93 `*Pilot's Federation ALERT*` tagging!).
- **M101.4 — YTEC Historical Records & Reference Tables (Buckets C & D):** Archive verified YTEC colony bridge plans, minor faction history snapshots, and Elite asset/math reference tables cleanly into `data/` or `plans/research/` as appropriate.

---

## 4. Verification Checklist

- [ ] `C:\Users\YTEC\Projects\.Dev\YKE-Network-main` remains 100% unmodified.
- [ ] Zero secrets, personal tokens, or raw personal journals entered AI-Relic's tracked files.
- [ ] Every recovered dataset has a documented provenance entry in `plans/research/yke-network-recovery-inventory.md` and passes automated JSON/CSV schema validation tests.
- [ ] `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` pass.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/101-yke-network-legacy-data-audit-and-recovery.md`](plans/backlog/101-yke-network-legacy-data-audit-and-recovery.md) completely, then execute Milestones `M101.1` through `M101.4`:
> 1. Inspect `C:\Users\YTEC\Projects\.Dev\YKE-Network-main` strictly read-only (skipping any secrets, credentials, or `.env` files) and write a structured provenance & schema inventory to `plans/research/yke-network-recovery-inventory.md` classifying every dataset in Buckets A–D.
> 2. Present the `MIGRATE_CLEAN` vs `MERGE_DEDUPE` shortlist cleanly before importing large binaries (such as `neutron_positions.bin`), and immediately migrate verified compact datasets (42 Galactic Regions, faction government descriptions, YTEC historical records, and clean GalNet/CG deltas) into AI-Relic's `data/` / seed pipeline.
> 3. Add schema validation unit tests covering all newly recovered datasets and run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.
