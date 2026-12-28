---
title: "Elite Data Tendrils & Research Gaps Dossier: Gap Scout Across the Lore Vault, Fandom, Planetary Materials, Exobiology, and Community Data"
identity: Grok
tags: [research, grok, lore, data-sources, fandom, planetary-materials, exobiology, spansh, canonn, edcd, edsm, eddn, galnet, gaps]
related_plans:
  - "[[33-nadir-frontier-grade-domain-intelligence]]"
  - "[[34-nadir-moonshot-research-synthesis]]"
updated: 2026-12-27
---

# Elite Data Tendrils & Research Gaps Dossier

> **Identity:** Grok
> **Feeds:** [[33-nadir-frontier-grade-domain-intelligence]] (lore vault embeddings + hybrid retrieval) and [[34-nadir-moonshot-research-synthesis]] (HippoRAG-style memory graph), as the "what data is actually missing" companion to [[stem-nasa-and-university-reference-vault]]
> **Question:** Which research and data sources would genuinely extend AI-Relic's knowledge, as opposed to re-pulling what the lore vault already holds?
> **Verification:** Local inventory was read-only (SQLite opened with `mode=ro`). Every external URL, endpoint, dump, size, and license below was checked on 2026-12-27 by a live request or page fetch. Where a page could not be loaded, that is stated rather than guessed. No source code or database was changed, and no builds or tests were run.

---

## 1. Current Vault Coverage vs. Real Gaps

### 1.1 What the runtime lore vault holds today

Runtime vault: `%APPDATA%\YTEC\AI-Relic\relic_core\relic-lore-v1.sqlite` (10.2 MB), opened read-only.

| Table | Rows | Notes |
|---|---|---|
| `lore_records` | **3,815** | Main text corpus, FTS5 index `lore_records_fts` (3,815) |
| `lore_entities` | 426 | institution 151, character 104, artifact 70, incident 44, location 32, powerplay_power 13, superpower 8, minor_faction 2, species 2 |
| `lore_entity_aliases` | 469 | |
| `lore_edges` | 2,638 | belongs_to_arc 932, mentions 676, mentioned_in 676, affiliated_with 165, allegiance_to 135, led_by 32, power_of 13, opposed 7, occurred_at 2 |
| `lore_arcs` | 10 | Superpowers/Powerplay, AI ban relics, Guardians, INRA/first Thargoid war, Dynasty/Formidine, Azimuth/Titan war, Trailblazers, YTEC chronicle, California Nebula/Nadir, HIP 88323 |

`lore_records` by source:

| `source_kind` | Records | With embedding | Date span | License origin |
|---|---|---|---|---|
| `galnet` | 2,661 | 80 | 3301-01-06 → **3312-12-17** | Frontier GalNet (2,581) + `frontier_galnet_rag_only` (80) |
| `tourist_beacon` | 729 | 0 | — | Community Tourist Beacon Index |
| `dossier` | 276 | 276 | 3113–3312 | `fandom_cc_by_sa` (272) + ytec_original (4) |
| `codex` | 143 | 143 | 3111–3310 | `fandom_cc_by_sa` |
| `ytec_doc` | 6 | 6 | 3308–3312 | ytec_original |
| **Total** | **3,815** | **505** | | |

Related local stores (also read-only):
- `relic.db` (app DB) `lore_fts` holds **5,195** entries: galnet 3,575, beacon 729, registry 419, cg 359 (Community Goals), codex 88, field_log 25 (INRA settlements, listening posts, Guardian obelisk logs). So Community Goals and field logs are searchable in the app but are **not** in the Nadir lore vault.
- `relic.db` `system_bodies`: 53 bodies; `materials_json` populated on 28, `volcanism_type` on 19, `surface_genuses_json` on only 5. Per-body material percentages for HIP 88323 already exist as data.
- `relic.db` `pilot_materials_cache`: raw 26 (the pilot's inventory counts, not reference rules).
- `relic-lab/work/wiki_cache/pages.json`: 422 Fandom pages fetched 2026-12-15 (CC BY-SA 3.0), lore/character/corporation focused. No raw-material, geology, or exobiology pages.
- `src-tauri/resources/lore_seed.sqlite`: seed tables (codex_entries 88, lore_registry 419, galnet_articles 3,575, tourist_beacons 729, community_goals 359, timeline_events 343, field_logs 25).

### 1.2 Already covered, so do not re-pull

| Tendril | Status | Evidence |
|---|---|---|
| **GalNet archive** | **Covered and current** | Vault GalNet runs to 3312-12-17; the Frontier CMS latest article on 2026-12-27 was published 2026-12-17. Nothing newer to fetch. |
| **Fandom lore / Codex / dossiers** | **Covered** | 415 vault records are `fandom_cc_by_sa`; 422 pages cached in `relic-lab/work/wiki_cache`. |
| **Tourist beacons** | **Covered** | 729 beacon records. |
| **Thargoid / Guardian narrative** | **Covered** | 695 records mention Thargoid, 182 mention Guardian; Codex includes Guardian/Thargoid material entries. |
| **Per-body material percentages (HIP 88323)** | **Covered as data** | `system_bodies.materials_json` (28 bodies) and `data/hip_88323_baseline.json`. |

### 1.3 Genuine gaps (keyword counts inside the 3,815 vault records)

| Gap | Evidence | Verdict |
|---|---|---|
| **Raw material reference rules** (grades, categories, surface vs asteroid sources, prospecting deposits, volcanism/fungal sites) | `Polonium` 0, `Technetium` 0, `Yttrium` 0, `Antimony` 0, `Tellurium` 0, `Ruthenium` 0; `surface material` 0 | **Missing.** The app knows counts and body percentages but Nadir has no reference explaining what they mean or where they come from. |
| **Exobiology spawn rules** (genus/species by body type, atmosphere, temperature, gravity, materials) | `exobiology` 6 (mostly GalNet/Vista Genomics news), `Bacterium` 1, `Stratum` 1, `Brain Tree` 0; genus data on only 5 bodies | **Missing.** |
| **Structured community science / field articles beyond lore** | Canonn Science listed as **NOT YET USED** in `docs/DATA_SOURCES.md`; Canonn appears only as 64 mentions | **Partly missing.** |
| Internal: Community Goals (359) and field logs (25) live in `relic.db` but not in the lore vault | table counts above | Cheap internal merge, no download needed. |
| Internal: embeddings on only 505 / 3,815 records; tourist beacons have 0 | counts above | Already planned in Plan 33 (backfill). |

---

## 2. Fandom Wiki Feasibility & Licensing

| Check | Result (2026-12-27) |
|---|---|
| MediaWiki API | `https://elite-dangerous.fandom.com/api.php` answered **HTTP 200** from Dylan's PC. `meta=siteinfo` reports MediaWiki **1.43.14**, **2,801** content articles (66,309 pages). |
| License declared by the wiki | `rightsinfo`: text **"CC-BY-SA"**, url `https://www.fandom.com/licensing`. Fandom's licensing page states wiki text is under **Creative Commons Attribution-Share Alike 3.0 (Unported)**. |
| Attribution duties (CC BY-SA 3.0 deed) | Give appropriate credit, link the license, indicate if changes were made; derivatives must stay under the same license. Keep attribution in `docs/DATA_SOURCES.md` / offline metadata, consistent with the local-only attribution rule. |
| XML export | `Special:Export` returned **403**. The API alternative `api.php?action=query&export=1&titles=Polonium` returned **200** XML. Use the API, not Special:Export. |
| Anti-bot | No challenge on `api.php` from the PC. (A datacenter fetch got HTTP 402, so run pulls from Dylan's machine, politely rate-limited.) |

**Targeted pages that fill the gaps (all confirmed to exist via the API):**
- `Raw Materials` (6,424 chars, rev 2025-06-23): grade/category table, surface vs asteroid sources, prospecting deposits, volcanic protrusions, fungal growths. States Lead and Rhenium are asteroid-only, and every landable body carries 1 Rare, 2 Standard, 3 Common, and 5 Very Common materials.
- `Category:Raw_materials`: 29 members (28 materials + the list page).
- `Polonium` and sibling material pages (infobox + known sources).
- Exobiology: `Exobiologist` (rev 2026-09-20), `Exobiology Sample Values and Details` (rev 2026-06-21), `Potential Samples by Planetary Type` (rev 2025-03-11), `Bacterium`, `Species`.
- `Geology` (rev 2024-06-10): geological site types and material farming.

**Verdict:** Feasible and already proven by the existing 422-page cache. **Do not bulk-pull the wiki.** Pull only the ~35 targeted material/geology/exobiology pages above (well under 1 MB of wikitext).

---

## 3. Planetary Materials & Exobiology Tendril

### 3.1 Elite-side structured sources

| Source | URL | Format | License | Size | What it adds |
|---|---|---|---|---|---|
| **EDCD FDevIDs `material.csv`** | https://github.com/EDCD/FDevIDs (raw: https://raw.githubusercontent.com/EDCD/FDevIDs/master/material.csv) | CSV `id,symbol,rarity,type,category,name` | No license file in repo | 9.2 KB | Canonical IDs. **28 Raw** rows (the 25 classic surface materials plus **Rhenium, Lead, Boron**, which the wiki lists as asteroid sources), 64 Manufactured, 45 Encoded. |
| **Canonn BioForge `data/samples.json`** | https://github.com/canonn-science/bioforge | Condensed JSON snapshot of the Canonn biostats API | **BSD-3-Clause** (repo) | **557 KB**, generated 2026-10-18 | **815** species/variant entries across **21 genera** and 96 species; 42 galactic regions. Each entry carries body type (`bt`: Rocky 448, High metal content 168, Icy 177, Rocky Ice 20, Metal-rich 2), atmosphere (`at`), sample count, value, and a **material co-occurrence map** (`m`) over the raw materials. 628 entries carry extra material flags (`u`/`f`). This directly links exobiology to surface materials. |
| **Canonn biostats API** | `https://us-central1-canonn-api-236217.cloudfunctions.net/query/biostats/<Genus>` | JSON per genus | Not stated | e.g. Bacterium response 1.26 MB | Live histograms for atmosphere, body type, gravity, temperature, pressure, distance, stars, materials, and volcanic body types. Use only to refresh; the snapshot is enough. |
| **Fandom targeted pages** | see §2 | Wikitext via API | CC BY-SA 3.0 | < 1 MB | Human-readable rules and prose for Nadir explanations. |

Note on the "25 raw surface materials": the verified lists contain **28 raw materials** in total; Lead, Rhenium, and Boron are the additions, and the wiki says Lead and Rhenium come only from asteroid mining.

### 3.2 Real-world planetary geology & geochemistry references

| Source | URL | Verified content | License / use |
|---|---|---|---|
| **USGS Planetary Geologic Mapping** | https://www.usgs.gov/special-topics/planetary-geologic-mapping | Program producing standardized geologic maps of planetary bodies, coordinated with NASA and the USGS Astrogeology Science Center | USGS-authored data is U.S. public domain; credit requested (USGS Copyrights and Credits page) |
| **USGS Astrogeology Science Center** | https://astrogeology.usgs.gov/ | Planetary geoscience, cartography, remote sensing | Public domain (USGS-authored) |
| **NASA PDS Geosciences Node** | https://pds-geosciences.wustl.edu/ | Archives surfaces and interiors of terrestrial planetary bodies; free downloads | FAQ: "Data sets archived in the PDS are in the public domain." |
| **PDS Geosciences Node Spectral Library** | https://pds-speclib.rsl.wustl.edu/ | RELAB: 12,503 specimens, 23,598 spectral measurements of Earth, lunar, and meteorite materials | Public domain (PDS) |
| **NASA NSSDC Planetary Fact Sheet** | https://nssdc.gsfc.nasa.gov/planetary/factsheet/ | Physical parameters for planets and moons | NASA |
| **Lodders (2003)**, "Solar System Abundances and Condensation Temperatures of the Elements" | DOI https://doi.org/10.1086/375492 (The Astrophysical Journal, 2003-07-10; verified via Crossref) | Reference table for elemental abundances and condensation temperatures, useful for explaining why certain elements concentrate on certain body types | Paper is copyrighted by the publisher; cite, do not redistribute |

Mindat (https://www.mindat.org/) returned a bot-check page, so it is not verified here and is not recommended for automated pulls.

These real-world sources are background science for Nadir's explanations. They do not contain Elite game rules, so they rank below the Elite-side structured sources.

---

## 4. Structured Elite Community Data Ecosystem

Disk context on Dylan's PC: **C: 139.7 GB free**, D: 10.3 GB free, 16 GB RAM. Anything multi-GB compressed expands several times over when decompressed.

| Source | Verified endpoint / files | Format | License | Size & storage guidance |
|---|---|---|---|---|
| **Spansh dumps** | https://spansh.co.uk/dumps (files served from `downloads.spansh.co.uk`) | gzip JSON, nightly | Dump page states no data license; schema repo https://github.com/spansh/elite_dangerous_schemas is MIT | `galaxy.json.gz` **117.2 GiB** (entire galaxy incl. bodies and stations): **do not download**. `systems.json.gz` 6.2 GiB; `galaxy_populated.json.gz` 4.5 GiB; `galaxy_stations.json.gz` 4.5 GiB; `galaxy_1month.json.gz` 5.1 GiB; `galaxy_7days.json.gz` 2.8 GiB; `galaxy_1day.json.gz` 1.1 GiB; `systems_6months.json.gz` 542.3 MiB; `systems_neutron.json.gz` 181.4 MiB; `systems_1month.json.gz` 74.7 MiB; `systems_2weeks.json.gz` 33.9 MiB; `station_popularity.json.gz` 27.4 MiB; `factions.json.gz` 17.6 MiB; `systems_1week.json.gz` 16.9 MiB; `systems_1day.json.gz` 2.6 MiB. **Strategy:** AI-Relic already queries the Spansh API for nearby systems; if bulk body data is ever needed, stream-filter a dump to a radius around HIP 88323 and keep only the extracted rows. |
| Spansh body schema | `galaxy.schema.json` | JSON Schema | MIT (schema) | Body objects include `volcanismType`, `atmosphereType`, `atmosphereComposition`, `solidComposition`, `materials` ("Materials which can be found on the planet, mapping each material to its percentage"), and `signals.genuses`. So Spansh can supply per-body materials/genus data, but only as a filtered subset. |
| **Canonn Research** | GitHub org https://github.com/canonn-science ; site source https://github.com/canonn-science/canonn.science | Articles as folders (`article.json` + `body.md`/`body.html`) | Site repo: no license declared; BioForge BSD-3-Clause; many org repos MIT/GPL | **858** articles, ~6.3 MB of article text. Slug counts: thargoid 33, guardian 21, generation 20, volcan 5, biolog 3, geolog 3, listening 4, inra 2, exobio 1. `canonn.science` itself did not answer from the PC during this check; the GitHub source did. License unclear, so treat as reference/attribution-only until clarified. |
| **EDCD FDevIDs** | https://github.com/EDCD/FDevIDs | CSV tables (materials, commodities, outfitting, ranks, etc.) | No license file | Repo 382 KB; `material.csv` 9.2 KB. Tiny, ideal. |
| **EDCD coriolis-data** | https://github.com/EDCD/coriolis-data | JSON ships/modules; `modifications/blueprints.json` 196 KB, `modules.json` 184 KB | LICENSE.md: data and JSON are © Frontier Developments; Coriolis code MIT | Repo ~8 MB. Useful only if Nadir needs outfitting/engineering math; not a lore gap. |
| **EDSY** | https://github.com/EDCD/EDSY | Static site | None declared | Last push 2018-11-14; README is just "# EDSY". Not a useful data source now. |
| **EDDN** | https://github.com/EDCD/EDDN | JSON schemas (`journal-v1.0`, `commodity-v3.0`, `fssbodysignals-v1.0`, `codexentry-v1.0`, `scanbarycentre-v1.0`, etc.) | BSD-3-Clause | Live stream only; README says EDDN stores no data. AI-Relic is deliberately zero-outbound, so use schemas as documentation only, never as a feed. |
| **EDSM** | API `https://www.edsm.net/api-v1/systems?systemName=HIP%2088323&showCoordinates=1` returned 200 with coordinates. Nightly dump page returned 403, but dump files answered HEAD 200. | gzip JSON | Not stated | `systemsWithCoordinates.json.gz` **3.73 GB**; `stations.json.gz` 3.04 GB; `systemsPopulated.json.gz` 551 MB; `bodies7days.json.gz` 213 MB; `systemsWithoutCoordinates.json.gz` 15.8 MB. EDDN README notes EDSM has only a last-7-days bodies dump. For coordinates of lore locations, the API per system is enough; no dump needed. |
| **GalNet** | CMS `https://cms.zaonce.net/en-GB/jsonapi/node/galnet_article`; archive https://github.com/leodutra/ed-galnet-scraper (AGPL-3.0 scraper; article text © Frontier) | JSON:API / JSON per article | Frontier Developments | **Already current** through 3312-12-17. No pull needed. |

---

## 5. Recommended Next High-Value Pulls (Ranked Top 3)

1. **Canonn BioForge `data/samples.json` (557 KB, BSD-3-Clause).** Fills the exobiology gap and ties genera/species to body type, atmosphere, and raw-material co-occurrence. Small enough to load fully into SQLite on a 16 GB machine.
2. **Raw-material reference pack: EDCD `material.csv` (9 KB) + ~35 targeted Fandom pages** (`Raw Materials`, the 28 material pages, `Geology`, and the exobiology pages; CC BY-SA 3.0, API only). Gives Nadir grades, categories, surface vs asteroid sources, and prospecting/volcanic/fungal deposit rules that are currently absent (0 mentions of Polonium, Technetium, etc.).
3. **Internal merge, no download: bring `relic.db` Community Goals (359) and field logs (25) into the lore vault**, and finish the Plan 33 embedding backfill (505 / 3,815 embedded; tourist beacons at 0). Then, optionally, a curated subset of Canonn Science articles (858 available, license undeclared) for field and xenology narratives.

**Not recommended:** full Spansh `galaxy.json.gz` (117 GiB) or EDSM `systemsWithCoordinates.json.gz` (3.7 GB) / `stations.json.gz` (3.0 GB); bulk Fandom re-pulls; GalNet re-pulls (already current).
