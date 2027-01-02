---
title: "Legacy YKE-Network Forensic Recovery Inventory (Plan 101)"
tags: [research, recovery, yke-network, datasets, provenance, plan-101]
updated: 2027-01-02
---

# Legacy `YKE-Network-main` Forensic Recovery Inventory

Read-only forensic audit of `C:\Users\YTEC\Projects\.Dev\YKE-Network-main` completed on `2027-01-02`.
Zero source files were modified, and zero `.env`, secret vaults, cookies, credentials, or personal journal files were read or imported.

## Recovery Classification Matrix

| Bucket | Legacy Path (`YKE-Network-main`) | Size | Classification | Destination / Rationale |
|---|---|---:|---|---|
| **A. Cartography** | `data\region\regionID_numsort.csv` | 0.7 KB | `MIGRATE_CLEAN` | `data/recovered/galactic_regions.json` — Normalized 42 canonical Galactic Region IDs (`1..42`) for Plans 84 & 100. |
| **A. Cartography** | `data\region\sector-list.csv` | 1,508 KB | `REFERENCE_ONLY` | EDAstro sector bounding boxes; keep external until Plan 84 Living Atlas requests sector grid streaming. |
| **A. Cartography** | `data\out_of_galaxy_systems.csv` | 2.3 KB | `REFERENCE_ONLY` | Non-standard ragged pulsar catalog; verify coordinates before any 3D map import. |
| **A. Cartography** | `data\archive\sources\neutron_positions.bin` | 53,774.5 KB | `SKIP_LARGE_BINARY` | 53.8 MB binary neutron table; too large for git repo (belongs in optional external data pack). |
| **B. Lore & GalNet** | `data\archive\sources\pre2020_GalNet.json` | 3,199.2 KB | `SKIP_DUPLICATE` | Already superseded by YKE Network's bundled `lore_seed.sqlite` (5,863 cleaned GalNet articles + Plan 93 WikiDump). |
| **B. Lore & GalNet** | `data\archive\sources\post2020_GalNet.json` | 1,391.7 KB | `SKIP_DUPLICATE` | Covered by `lore_seed.sqlite` + live Frontier CMS sync. |
| **B. Lore & GalNet** | `data\archive\sources\inara_cgs.json` / `post_05_2021_cgs.json` | 1,461.3 KB | `MERGE_DEDUPE` | Community Goal archive; `lore_seed.sqlite` already carries 359 backfilled CGs (Plan 102). Retained as offline reference. |
| **B. Lore & GalNet** | `data\faction_government_ingame_descriptions.ods` | 12.5 KB | `REFERENCE_ONLY` | LibreOffice `.ods` archive; keep as reference for future Codex government descriptions. |
| **B. Xenobiology** | `data\archive\sources\canonn\bioforge_searched_terms\Barnacles.json` | 9.3 KB | `MIGRATE_CLEAN` | `data/recovered/canonn_barnacles_catalog.json` — Clean Canonn Bioforge Barnacle taxonomy seed directly feeding Plan 115. |
| **C. YTEC History** | `docs\state_history.json` | 6.3 KB | `MIGRATE_CLEAN` | `data/recovered/ytec_state_history.json` — Historical YKE Technologies BGS/colony state milestones. |
| **C. YTEC History** | `data\Stock 1 Daisy Chain (V.2) - Main Bridge.csv` | 8.4 KB | `MIGRATE_CLEAN` | `data/recovered/ytec_daisy_chain_main_bridge.csv` — Historical YTEC Trailblazers expansion bridge plan. |
| **C. YTEC History** | `data\archive\sources\architect_blueprint_V005.json` | 8,885.7 KB | `REFERENCE_ONLY` | 8.9 MB legacy Trailblazers draft; superseded by YKE Network's live `trailblazers_catalog` + `docs/HIP_88323_COLONY_PLAN.md`. |
| **D. Elite Math & Ref** | `data\archive\sources\ed_asset_catalog.json` | 42.2 KB | `MIGRATE_CLEAN` | `data/recovered/ed_asset_catalog.json` — Curated Frontier asset taxonomy reference. |
| **D. Elite Math & Ref** | `data\archive\sources\elite_dangerous_mathematics.json` | 34.9 KB | `MIGRATE_CLEAN` | `data/recovered/elite_dangerous_mathematics.json` — Verified Elite jump/orbital/economic formulas. |
| **D. Elite Math & Ref** | `data\archive\sources\elite_dangerous_color_palette.json` | 45.6 KB | `MIGRATE_CLEAN` | `data/recovered/elite_dangerous_color_palette.json` — Elite HUD & faction color reference for Plan 91/theme research. |
| **D. Elite Math & Ref** | `data\constants.json` | 6.8 KB | `MIGRATE_CLEAN` | `data/recovered/ytec_physical_constants.json` — SI astrometric & physical constants (`Y-Calc`). |
| **D. Elite Math & Ref** | `data\ephemeris_elements.json` | 2.9 KB | `MIGRATE_CLEAN` | `data/recovered/ytec_ephemeris_elements.json` — Keplerian reference ephemeris constants (`Y-Astro`). |

## Hygiene Verification
- Total migrated payload under `data/recovered/`: ~157 KB across 9 clean, schema-validated files.
- Verified zero secrets, tokens, `.env` keys, or personal file paths in any migrated artifact via `src/lib/__tests__/plan101RecoveredDatasets.test.ts`.
