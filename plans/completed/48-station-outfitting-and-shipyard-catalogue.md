---
id: "48"
title: "Station Outfitting & Shipyard Catalogue: Per-Station Module and Hull Cache from Visited Stations"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[09-4d-logistics-economy]]"
shipped_modules: []
tags: [plan, grok, journal, outfitting, shipyard, market, commodities, cache]
updated: 2026-12-28
---

# Plan 48: Station Outfitting & Shipyard Catalogue

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source or schema has been changed.
> **Priority order:** 7 of 8 in the journal-audit batch (Plans 42–49).
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.7.
> **Goal:** Answer "which visited station sells this module or hull, and at what price", using `Outfitting.json` and `Shipyard.json` cached per station the same way `Market.json` already is.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** approved the journal-audit ideas in listed order. Seventh: Station Outfitting & Shipyard Catalogue.

**In scope**
- Watch and read `Outfitting.json` and `Shipyard.json`.
- Use the `Outfitting`, `Shipyard` and `Market` journal events as snapshot markers.
- Cache each station's module list and hull list per `MarketID`.
- Add searchable Modules and Ships views in the Commodities area.

**Out of scope**
- Fetching outfitting or shipyard data from Spansh, EDSM or other online sources.
- Price comparison beyond visited stations.
- Buying or loadout changes.
- Tracking owned modules or ships (Plan 43 covers the hangar).

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count / size | Fields / notes | Today |
|---|---|---|---|
| `Outfitting.json` | present, 47,920 B | 585 items: `Name`, `BuyPrice`, `id`; `MarketID`, `StationName`, `StarSystem` | Ignored |
| `Shipyard.json` | present, 1,804 B | 18 hulls: `ShipType`, `ShipPrice`; `MarketID`, `StationName`, `StarSystem`, `AllowCobraMkIV` | Ignored |
| `Outfitting` event | 18 | `MarketID`, `StarSystem`, `StationName` | Ignored |
| `Shipyard` event | 45 | `MarketID`, `StarSystem`, `StationName` | Ignored |
| `Market` event | 202 | marks a `Market.json` snapshot | `Market.json` cached per `MarketID` |
| `Market.json` | present, 130,519 B | 368 items | Read and cached |

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- `mod.rs` `is_relevant_ed_path` (line ~110) accepts `Journal.*.log`, `cargo.json` and `market.json` only.
- `docked_market.rs` caches `Market.json` in `app_settings` under a per-`MarketID` key (`cache_key`, `store_cached_market`, `cache_market_file`), rejects partial files, and matches the docked station by `MarketID` with a name fallback.
- `parser.rs` has no arms for the `Outfitting` or `Shipyard` events.
- UI: `src/components/commodities/CommoditiesPage.tsx` wraps `CommodityCodexTab` in `DockedMarketProvider` and covers carrier stock, ship cargo and docked station markets.

---

## 2. Scope Guardrails

- **Zero-AI Mode:** deterministic search; optional Nadir "where can I buy" only inside `<AiGate>`.
- **Local-Only Mode:** local files and SQLite only; no outbound lookups.
- **Directory layout:** extend `docked_market.rs` or add one sibling `station_catalog.rs` in `src-tauri/src/journal/`; one frontend tab component.
- **Mirror existing pattern:** same cache approach, partial-write guard and station matching as `Market.json`.

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 SQLite
- Default: `app_settings` keys `station_outfitting:<market_id>` and `station_shipyard:<market_id>` holding the snapshot JSON plus `captured_at`, mirroring `docked_market.rs`.
- If search across many stations gets slow (D2), add `station_outfitting_items (market_id, item, buy_price, captured_at)` and `station_shipyard_ships (market_id, ship_type, ship_price, captured_at)`.

### 3.2 Rust
- `mod.rs`: accept `outfitting.json` and `shipyard.json`; cache on change.
- `parser.rs`: `Outfitting` and `Shipyard` events trigger a cache read for their `MarketID`.
- Normalise module names the way `parse_market_json` normalises commodity symbols; keep `Name` localised labels when present.
- Store station and system names from the file so results read well.

### 3.3 IPC / frontend
- Commands `search_station_modules` (query, station, system) and `search_station_ships`.
- `CommoditiesPage.tsx`: sub-tabs "Commodities", "Modules", "Ships". Each result shows station, system, price and snapshot age.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M48.1** | Inspect existing target page before UI edits: read `CommoditiesPage.tsx`, `CommodityCodexTab` and `DockedMarketContext`. Then add readers and cache | Current `Outfitting.json` caches 585 items and `Shipyard.json` 18 hulls under their `MarketID`; partial files rejected |
| **M48.2** | Watcher accepts both files; events trigger caching | Opening outfitting in game updates the cache without another journal line |
| **M48.3** | Search commands | Module search returns stations with price and snapshot age; hull search returns stations selling that hull |
| **M48.4** | Commodities Modules and Ships sub-tabs | Search works; existing commodities view unchanged; works with Nadir off |
| **M48.5** | Optional import of older snapshots | Only current files exist on disk, so history starts at first run; document this in the UI empty state |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Placement | Sub-tabs on the Commodities page |
| D2 | Storage form | `app_settings` JSON per station, tables only if search is slow |
| D3 | Stale snapshot warning | Mark snapshots older than 30 days |
| D4 | Online catalogue lookup | No; visited stations only |

---

## 6. Risks & Edge Cases
- `Outfitting.json` and `Shipyard.json` hold only the last station visited; cache immediately on change.
- Fleet carriers and some stations may write empty lists; store empty snapshots without deleting older data unless the station matches.
- Module names are internal symbols; show readable labels.
- About 48 KB per outfitting snapshot; fine for dozens of stations, worth checking at hundreds.
- Station names can change, and rename sync already exists for docked stations; key caches by `MarketID` and refresh the stored name on later visits.
- The same module can appear under several internal names across game versions; normalise before grouping search results.
