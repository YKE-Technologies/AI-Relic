---
title: "External Elite Dangerous APIs & Datasets, and Plan 39–49 Expansion Review"
identity: Grok
status: research
created: 2026-12-28
tags: [research, grok, elite-dangerous, api, spansh, ardent, edsm, eddn, edastro, raven-colonial, edcd, plans-39-49]
---

# External Elite Dangerous APIs & Datasets, and Plan 39–49 Expansion Review

> **Identity: Grok**
> **Scope:** Research only. No app source, plan file (39–49) or `plans/README.md` was changed. The only file written on WS01 is this one.
> **Checked:** 2026-12-28, about 02:37–02:50 ET. "Live" below means a request from the research box returned data at that time. Status can change.
> **Inputs read:** Plans 39–49 in `plans/backlog/`, the three existing ED research dossiers, and a read-only grep of `src-tauri/src` and `src` for external hosts.

---

## 1. What AI-Relic already uses (read-only source check)

| Source | Where in code | What it is used for |
|---|---|---|
| **Spansh** `https://spansh.co.uk/api/dump/{system_address}` | `src-tauri/src/sourcing/import_pipeline.rs`, `system_assets.rs` | System hydration (bodies, stations, BGS) |
| **Spansh** `POST https://spansh.co.uk/api/stations/search` | `src-tauri/src/sourcing/market_query.rs` | Commodity source search (multi-commodity and single) |
| **Ardent** `https://api.ardent-insight.com/v2/system/name/{system}/stations` | `import_pipeline.rs` (`ardent_stations_url`) | Best-effort station overlay on Spansh import |
| **Frontier cAPI** `auth.frontierstore.net` (OAuth2 PKCE) and `companion.orerve.net/fleetcarrier` | `src-tauri/src/auth/frontier_capi.rs` | Fleet carrier telemetry and hold manifest; 15-minute background cooldown, 60-second manual debounce |
| GalNet CMS `cms.zaonce.net` | lore/GalNet | News articles |
| YTEC Supabase | sync | Squadron sync (private) |

So Ardent and cAPI are **not new** to AI-Relic. EDSM, EDDN, EliteBGS, Inara, EDAstro, Raven Colonial and the EDCD static datasets are not called by the app today (EDSM and Canonn appear only as names in `domain_intel.rs` source lists).

**Finding that matters for Plan 48:** the Spansh `/api/stations/search` response that AI-Relic already calls includes per-station `modules` and `ships` arrays. A live Sol query returned Ehrlich City with 253 modules (230 with `price`) and 22 ships with prices, plus `outfitting_updated_at`, `shipyard_updated_at`, `has_outfitting`, `has_shipyard` and `system_is_colonised` / `system_is_being_colonised`. The published Spansh OpenAPI (`spansh/elite_dangerous_schemas/api.openapi.json`) also lists `POST /colonisation/route`, `POST /engineer/route`, `POST /fleetcarrier/route` and `GET /station/{marketId}`.

---

## 2. Comparison table: APIs and datasets beyond Spansh

| Source | What it gives | Live status on 2026-12-28 | Auth | Rate limits / terms | Local-Only Mode fit | Plans it could upgrade |
|---|---|---|---|---|---|---|
| **Spansh** (already used) | System dumps; station search that **includes module and ship lists with prices**; nightly dumps; colonisation and engineer route jobs | Station search returned 200 | None | Not re-checked here | Blocked when Local-Only is on, like today | 48 (online catalogue), 45 (colonisation flags) |
| **Ardent Insight** `api.ardent-insight.com` (already used for stations) | Systems and stations with service flags (`outfitting`, `shipyard`, `materialTrader`, `technologyBroker`, pad sizes, `updatedAt`); commodity imports/exports and nearby markets; nearest station by service (`/nearest/outfitting`, `/nearest/shipyard`, `/nearest/material-trader`, …); full DB dumps at ardent-insight.com/downloads | `/v2/version` = 6.4.1; `/v2/stats`: 201,768,967 systems, 729,767 stations, 19,745 carriers | None ("All of the routes handled by this API are anonymous") | README: "does not currently enforce any rate limits"; asks for respectful use. Code is AGPL-3.0 (licence of the software, not a data restriction) | Blocked when Local-Only is on | 48 (which nearby stations have outfitting/shipyard), 47 (nearest material trader / tech broker) |
| **EDSM** `edsm.net` | System coords, sphere search (max radius 100 ly), stations per system (`haveShipyard`, `haveOutfitting`, pads), factions per system (`influence`, `state`, `activeStates`, `happiness`, `lastUpdate`) | `api-v1/system?systemName=Sol`, `api-system-v1/stations`, `api-system-v1/factions`, `sphere-systems` all returned 200 via curl. Some doc pages returned a Cloudflare challenge (403) to scripted requests | None for read endpoints | No numeric limit stated on the Systems v1 page (last revised Oct 6, 2020). Treat as unknown; cache and pace | Blocked when Local-Only is on | 44 (faction influence/state context), 39 Phase 3 (neighbour stars) |
| **EDDN** `tcp://eddn.edcd.io:9500` | Live ZeroMQ firehose, zlib-compressed JSON. Live schemas: commodity v3, outfitting v2, shipyard v2, journal v1, navroute, codexentry, fss*, docking*, blackmarket, fcmaterials, navbeaconscan, approachsettlement | Repo active (pushed 2026-12-05); live branch last synced 2026-06-17 | None to listen | Listeners receive everything; no server-side filtering. EDDN stores no data | A permanent outbound socket; poor fit | None directly. The outfitting schema carries module **names only**, no prices |
| **EDDN RealTime** `eddn-realtime.space` | Community live monitor board for EDDN (repo pushed 2026-12-24) | Site returned 200 | None | Third-party, no published API contract found | Poor fit | None |
| **EliteBGS** `elitebgs.app/api/ebgs/v5` | Factions, stations, systems, `/ticks` (last tick and tick history) per v5 docs | **Down.** `/ticks` and `/systems?name=Sol` both returned HTTP 500 `connect ECONNREFUSED 127.0.0.1:27017` after ~30 s, twice | None | n/a while down. GitHub repo last pushed 2024-11-14 | n/a | 44, only if it recovers |
| **Inara API** `https://inara.cz/inapi/v1/` | Mostly **writes** the commander's own profile (ships, loadouts, materials, missions, ranks). Reads: `getCommanderProfile`, `getCommunityGoalsRecent` | Docs reachable | App name must be whitelisted by Inara; personal key or generic app key for read-only events | Batch events; excessive requests can get the key invalidated; bans mass scraping of commander info. Dev guide: API "does not include markets, minor faction influences, star systems, stations" | Would upload commander data; conflicts with Local-Only and privacy stance | None worth adding |
| **Frontier cAPI** (already used for `/fleetcarrier`) | `/profile`, `/market`, `/shipyard`, `/fleetcarrier`, `/journal`, `/squadron`; `/communitygoals` is linked from the root | Not called (needs the commander's token) | Developer must **apply** at user.frontierstore.net and be approved; OAuth2 PKCE, scope `auth capi` | Community notes: about one query a minute in general; Frontier said limiting might start above 2 queries/second; data can lag the game | Needs Frontier login; blocked when Local-Only is on | 43 (could confirm owned ships), 48 (`/shipyard` and `/market` only cover the **last docked** station, so no gain over local files) |
| **EDAstro** `edastro.com` | Top-down galactic map tiles `/galmap/tiles/{id}/{z}/{x}/{y}.png` (ids: `galaxy`, `heatmap`, `indexedheat`, `starclass`, `saturation`, `exploration`, `averagebodies`, `regionlines`, `sectorlines`, `inhabited`); POI JSON `/galmap/POI0..3.json`; `/sectordata/sectorcoords.json`, `sectorlist.json`; GEC POI API `/gec/json/all` (665 POIs with `coordinates`, `region`); `/api/starsystem?q=` | Tiles, POI JSON, sector coords, GEC all returned 200. Tile timestamp 2026-12-26 10:06 ET. galmap.js version stamp 2026-12-28 | None | API pages state **100 requests per 15 minutes** (headers `ratelimit-limit: 100`). Site footer: "Copyright © CMDR Orvidius, All Rights Reserved". Tiles credit "Map data provided by EDDN & EDSM.net, Images by EDastro.com" | Tiles/JSON can be downloaded once and cached locally; later views need no network | **39** (real-data spiral-arm backdrop, region lines, POIs) |
| **Raven Colonial** (backend `ravencolonial100-…azurewebsites.net`, site ravencolonial.com) | Colonisation build projects: `GET /api/system/{id64OrName}`, `/{name}/all`, `/{name}/complete`, project stats, commander projects, fleet carrier cargo `GET /api/fc/{marketId}/cargo`, build chains | `/api/stats` returned 200 (19,455 active projects, 140,900 complete, 12,731 commanders). HIP 88536 returned `[]` for active and all projects; `/api/v2/system/HIP 88536` returned 404 | No security scheme in its OpenAPI; reads worked anonymously | No published rate limit found | Blocked when Local-Only is on | 45 (optional community view of projects) |
| **EDCD FDevIDs** | CSV id tables: `outfitting.csv` (1,260 rows: id, symbol, category, name, mount, ship, class, rating), `shipyard.csv`, `engineers.csv` (id, system_address, market_id, name), `commodity.csv`, `dockingdeniedreasons.csv`, rank tables | Repo pushed 2026-12-12 | None (GitHub raw) | No licence file | Static file, can ship with the app; works offline | 43, 47, 48, 49 |
| **EDCD coriolis-data** | Ship and module JSON; `modifications/blueprints.json` (81 blueprints with per-grade components and feature ranges), `modules.json`, `specials.json` | Last content commit 2026-04-24; repo pushed 2026-10-25 | None | LICENSE.md: data and JSON © Frontier Developments | Static, offline | 47 (later, if blueprint materials are wanted), 43 |
| **EDSY** `taleden/EDSY` | Ship builder app, maintained (pushed 2026-12-11). `fdapi` is its cAPI login script, not a dataset. CC BY-NC 4.0 for code; game data © Frontier | Active | n/a | Non-commercial licence on code | n/a | Not a data source; use coriolis-data instead |
| **Canonn** | BioForge `samples.json` (exobiology stats, BSD-3-Clause), signals site, research articles | Org active (EDMC-Canonn pushed 2026-12-26) | None | Varies by repo | Static snapshot possible | Exploration/biology overlays later; not needed by 39–49 |

---

## 3. Plan-by-plan expansion review

| Plan | Verdict | Notes |
|---|---|---|
| **39 Galactic Map** | **High-leverage, but only after Phase 1** | Phase 1 is locked to squadron systems + Sol. §4i already requires any spiral-arm backdrop to come from real data and names EDAstro density maps. EDAstro tiles are real and live. Caveats: tiles are a **top-down projection only** (no height), they show **visited/discovered** systems, so they reflect commander activity as well as real distribution, and the images are © CMDR Orvidius, all rights reserved. Download a fixed tile set once, ship or cache it locally, credit EDAstro/EDSM/EDDN, and ask the author before redistributing. GEC POIs (665, with coordinates) and `regionlines` tiles are cheap later layers. EDSM `sphere-systems` could feed the Phase 3 neighbour backdrop, capped at 100 ly radius per call. |
| **40 Operating Charter** | **No expansion** | Copy and wording only. No data source applies. |
| **41 NPC Encounter Registry** | **Keep tight** | No external API found that offers NPC encounter records. Sharing stays inside YTEC Supabase as planned. Inara is the wrong fit (profile writes, anti-scraping rules). |
| **42 Plotted Route** | **Keep tight** | `NavRoute.json` already carries `StarPos` and `StarClass`, which is all the strip and overlay need. EDDN has a navroute schema, but it is an upload format, not a lookup. |
| **43 Ship Hangar** | **Medium** | Journal `Loadout` stores internal symbols. `FDevIDs/outfitting.csv` and `shipyard.csv` map symbols to English names, class and rating offline. Small, static, no network. cAPI `/profile` could list owned ships, but the journal already does. |
| **44 BGS Mission Ledger** | **Medium, optional later** | EDSM `api-system-v1/factions` returned live influence, state and `lastUpdate` per faction, which could sit beside the journal `+`/`++`/`+++` tally as context. EliteBGS, the usual tick source, was returning HTTP 500 today, so do not depend on it. Keep the plan's rule: no influence percentages or predictions. |
| **45 Colonization Timeline** | **Low to medium** | Local journal data already covers the timeline. Raven Colonial is live but had no projects for HIP 88536, so its value for Dylan's own colonies is unproven. Spansh station search carries `system_is_colonised` / `system_is_being_colonised`, which could label systems whose claim predates the journal span. cAPI `/fleetcarrier` is already integrated for carrier cargo. |
| **46 Career Dashboard** | **Keep tight** | Journal `Statistics`, `Rank`, `Progress`, `Reputation` cover it. Inara would duplicate it and needs keys. |
| **47 Engineering Bench** | **Medium, later** | `FDevIDs/engineers.csv` gives engineer locations offline. `coriolis-data` blueprints give grade materials, but Plan 47 D4 deliberately leaves blueprint shopping lists out; only add if Dylan changes that. Ardent `/nearest/material-trader` and `/nearest/technology-broker` are live if a "nearest trader" hint is ever wanted. |
| **48 Outfitting & Shipyard Catalogue** | **High-leverage** | D4 says visited stations only. If Dylan wants more, the Spansh station search AI-Relic already calls returns module and ship lists with prices and update times, so an opt-in "search online" toggle needs no new provider. Ardent `/nearest/outfitting` and `/nearest/shipyard` list nearby stations that have the service, but not what they sell. EDDN outfitting messages have names only, no prices. Label online rows with source and age, keep local snapshots first. |
| **49 Live Cockpit & Incidents** | **Keep tight, tiny label win** | `FDevIDs/dockingdeniedreasons.csv` can give readable labels for `DockingDenied` reasons. Everything else is local telemetry. |

---

## 4. Top expansion opportunities

1. **Plan 48: opt-in online module and hull search through the existing Spansh station search.** Verified that the response includes `modules` (with price, class, rating) and `ships` (with price). Keep D4 as the default; add it only if Dylan wants stations he has not visited. Ardent nearest-service lookup is a secondary hint.
2. **Plan 39 later phase: EDAstro real-discovery tiles as the spiral-arm backdrop.** Live tiles (`galaxy`, `heatmap`, `indexedheat`), updated about every two days. Top-down only; copyright reserved, so get permission before bundling; cache locally for Local-Only Mode.
3. **Plans 43, 47, 48, 49: bundle EDCD FDevIDs CSVs offline.** Readable module, ship, engineer and docking-denial names with no network and no Local-Only conflict.
4. **Plan 44: optional EDSM faction context.** Live influence and state per faction per system. Do not use EliteBGS until its API stops returning database errors.
5. **Plan 39 later layers: EDAstro GEC POIs and region-line tiles.** 665 POIs with coordinates and galactic region names; rate limit 100 requests per 15 minutes.
6. **Plan 45: optional colonisation flags from Spansh** (`system_is_colonised`, `system_is_being_colonised`) for systems claimed before the journal span. Raven Colonial only if squadron members actually track projects there.

**Not recommended:** EDDN live listener (always-on outbound socket, no stored history), Inara API (profile sync, whitelisting, no market or faction data), EliteBGS (down at check time), full galaxy dumps (Spansh `galaxy.json.gz` is 117.2 GiB).

---

## 5. Sources checked

- Ardent API README: https://github.com/iaincollins/ardent-api ; live `/v2/version`, `/v2/stats`, `/v2/system/name/Sol/stations`, `/v2/system/name/Sol/nearest/outfitting`
- EDDN developers doc and schema list: https://github.com/EDCD/EDDN/blob/live/docs/Developers.md , https://github.com/EDCD/EDDN/tree/live/schemas
- EDSM: https://www.edsm.net/api-v1 ; live `api-system-v1/stations`, `api-system-v1/factions`, `api-v1/sphere-systems`
- EliteBGS v5 docs: https://elitebgs.app/ebgs/docs/V5/ ; live `/api/ebgs/v5/ticks` (HTTP 500)
- Inara: https://inara.cz/elite/inara-api-devguide/ , https://inara.cz/elite/inara-api-docs/
- cAPI: https://github.com/EDCD/FDevIDs/tree/master/Frontier%20API
- EDAstro: https://edastro.com/galmap , https://edastro.com/galmap/galmap.js , https://edastro.com/api-details.html , https://edastro.com/mapcharts/descriptions.html
- Raven Colonial API: https://ravencolonial100-awcbdvabgze4c5cq.canadacentral-01.azurewebsites.net/about and `/openapi/v1.json`
- Spansh dumps: https://spansh.co.uk/dumps ; OpenAPI in https://github.com/spansh/elite_dangerous_schemas
- EDCD: https://github.com/EDCD/FDevIDs , https://github.com/EDCD/coriolis-data ; EDSY: https://github.com/taleden/EDSY
