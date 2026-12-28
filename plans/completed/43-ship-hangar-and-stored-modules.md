---
id: "43"
title: "Ship Hangar & Stored Modules Registry: Where Every Ship and Stored Module Is Parked"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[15-squadron-bank-credits-and-ranks]]"
shipped_modules: []
tags: [plan, grok, journal, hangar, loadout, stored-ships, stored-modules, profile]
updated: 2026-12-28
---

# Plan 43: Ship Hangar & Stored Modules Registry

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source or schema has been changed.
> **Priority order:** 2 of 8 in the journal-audit batch (Plans 42–49).
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.1.
> **Goal:** One view that answers where every ship and stored module is parked, what is fitted to each ship, and each ship's jump range, cargo capacity and rebuy.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** approved the journal-audit ideas in listed order. Second: Ship Hangar & Stored Modules tracker for all 10 ships and 118 stored modules, with jump range, cargo and rebuy.

**In scope**
- Track the current ship and its fitted modules from `Loadout`.
- Track stored ships (`StoredShips`) and stored modules (`StoredModules`), including each item's own storage location.
- Follow swaps, transfers, purchases, sales, remote fetches and renames.
- Merge power and priority per slot from `ModulesInfo.json`.
- Add a Hangar pane on the Profile page.

**Out of scope**
- Outfitting or shipyard shopping lists (Plan 48).
- Engineering roll history (Plan 47), though engineered module data is stored here and shared.
- Loadout optimisation or build advice.
- Syncing the hangar to Supabase.

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count | Fields / notes | Today |
|---|---|---|---|
| `Loadout` | 105 | `ShipID`, `Ship`, `ShipName`, `ShipIdent`, `MaxJumpRange`, `CargoCapacity`, `UnladenMass`, `HullValue`, `ModulesValue`, `Rebuy`, `FuelCapacity`, `Modules[]` with `Engineering` | Ignored |
| `StoredShips` | 46 | `ShipsHere`, `ShipsRemote` (location, `TransferPrice`, `Value`), `StarSystem`, `StationName`, `MarketID` | Ignored |
| `StoredModules` | 118 | `Items`, each with its own `StarSystem` / `MarketID`, `EngineerModifications`, `Level` | Ignored |
| `ShipyardSwap` / `ShipyardTransfer` | 25 / 20 | swap and remote ship transfer (`TransferPrice`, `TransferTime`, `System`) | Ignored |
| `FetchRemoteModule` | 55 | `StoredItem`, `TransferCost`, `TransferTime` | Ignored |
| `ModuleStore` / `ModuleRetrieve` / `ModuleBuy` / `ModuleSell` / `ModuleSellRemote` | 20 / 15 / 10 / 1 / 10 | module moves in and out of storage | Ignored |
| `ShipyardBuy` / `ShipyardNew` / `ShipyardSell` / `SetUserShipName` | 1 each | new, sold and renamed ships | Ignored |
| `ModuleInfo` event | 83 | signals `ModulesInfo.json` rewrite | Ignored |
| `ModulesInfo.json` (companion) | present, 3,159 B | 33 modules: `Slot`, `Item`, `Power`, `Priority` | Ignored |
| `LoadGame` | 64 | current ship name / ident | Handled (ship identity only) |

Observed fleet: 10 distinct ships, e.g. Panther Clipper Mk II "The Harbinger" (1,040 t cargo, 39.1 ly), "Argent's Conviction" (`explorer_nx`, about 60.9 ly), Type-8 "Innuitu's Hope", Kestrel Mk II "STARSHIELD SECURITY". Stored ships are split between HIP 88323 and Mech.

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- `parser.rs` `apply_journal_event` has no arms for any shipyard, storage or `Loadout` event.
- `mod.rs` `is_relevant_ed_path` does not include `modulesinfo.json`.
- No SQLite table stores ships or modules. `pilot_state` holds only the current location.
- Profile UI: `src/components/social/ProfileRosterPage.tsx` serves `profile` ("my_profile") and `roster`. It has panes `loadout` ("Loadout & Telemetry", line ~613) and `security`, plus a "Multi-Discipline Career Telemetry" strip (line ~1453). The loadout pane today holds profile fields such as `shipCargoCapacity`, not journal loadouts.

---

## 2. Scope Guardrails

- **Zero-AI Mode:** deterministic journal data; optional Nadir "which ship for this haul" prompt only inside `<AiGate>`.
- **Local-Only Mode:** local only; no outbound sync.
- **Directory layout:** one new `src-tauri/src/db/hangar.rs` and one new `src/components/social/HangarPanel.tsx`. Existing files get small hooks only.
- **Shared data:** Plan 47 reads engineered modules from these tables instead of duplicating them.

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 SQLite (additive, `CREATE TABLE IF NOT EXISTS` in `db/hangar.rs`)
```sql
CREATE TABLE IF NOT EXISTS hangar_ships (
  ship_id INTEGER PRIMARY KEY,
  ship_type TEXT NOT NULL,
  ship_name TEXT, ship_ident TEXT,
  location_system TEXT, location_station TEXT, location_market_id INTEGER,
  state TEXT NOT NULL,            -- 'current' | 'stored' | 'in_transit' | 'sold'
  max_jump_range REAL, cargo_capacity INTEGER, rebuy INTEGER,
  hull_value INTEGER, modules_value INTEGER, unladen_mass REAL,
  modules_json TEXT NOT NULL DEFAULT '[]',
  transfer_arrival_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hangar_stored_modules (
  storage_key TEXT PRIMARY KEY,   -- MarketID + StorageSlot or item id from StoredModules
  item TEXT NOT NULL, item_localised TEXT,
  star_system TEXT, station_name TEXT, market_id INTEGER,
  engineering_json TEXT, level INTEGER, quality REAL,
  in_transit INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
```

### 3.2 Rust
- `parser.rs`: arms for the events in §1.1. `Loadout` upserts the current ship and marks the previous current ship stored at its last known station. `StoredShips` replaces the stored-ship snapshot for the visited station and updates remote ships. `StoredModules` replaces the stored-module snapshot. Transfers set `in_transit` with arrival time.
- `mod.rs`: accept `modulesinfo.json`; merge `Power` and `Priority` into the current ship's `modules_json` by `Slot`.

### 3.3 IPC / frontend
- Commands `get_hangar_ships` and `get_stored_modules` in `commands.rs`, wrappers in `src/lib/ipc.ts`.
- `ProfileRosterPage.tsx` (my_profile mode): new pane "Hangar" beside "Loadout & Telemetry". Ship table grouped by station, module list per ship, stored modules grouped by station, filters for jump range and cargo.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M43.1** | Inspect existing target page before UI edits: read `ProfileRosterPage.tsx` pane structure and profile fields. Then add tables and `Loadout` parsing | Replaying journals yields 10 distinct ships; "The Harbinger" shows 1,040 t cargo and 39.1 ly; exactly one ship is `current` |
| **M43.2** | `StoredShips`, `StoredModules`, swaps, transfers, buys, sales, renames | Stored ships group under HIP 88323 and Mech; a `ShipyardTransfer` shows in transit until arrival; sold ships leave the active list |
| **M43.3** | `ModulesInfo.json` watcher and merge | Current ship slots show Power and Priority; other ships unaffected |
| **M43.4** | IPC commands and Hangar pane on Profile | Pane lists ships and stored modules by station; filters work; Roster mode unchanged; works with Nadir off |
| **M43.5** | One-time backfill from existing journals (D3) | Backfill matches live ingest results; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Hangar placement | New "Hangar" pane on Profile (my_profile) |
| D2 | Show sold ships | Hidden by default, optional "Sold" filter |
| D3 | Backfill past journals | Yes, one-time, hangar tables only |
| D4 | Show rebuy | Yes, from `Loadout.Rebuy` |

---

## 6. Risks & Edge Cases
- `StoredShips` and `StoredModules` are snapshots taken when visiting storage; locations can be stale until the next visit. Show "last seen" timestamps.
- Remote module fetches take time; keep `in_transit` until a later snapshot confirms arrival.
- Ships never flown since 2026-12-12 and never listed in storage will be missing until seen.
- Ship names can be blank; fall back to ship type and ident.
