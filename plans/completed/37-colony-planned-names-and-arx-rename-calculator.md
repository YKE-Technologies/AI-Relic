---
id: "37"
title: "Colony Asset Planned Names & ARX Rename Calculator: Save Desired Names in Advance, Real In-Game Name First with Planned-Name Subtag, Auto-Detected Applied Renames & 5,000 ARX Cost Scopes"
status: planned
target_version: "v1.5.4"
priority: p2
ai_connectivity: low
identity: Grok
depends_on:
  - "[[24-audit-multi-system-isolation-and-region-sync]]"
shipped_modules: []
tags: [plan, grok, colony, construction, planning, rename, arx, planned-names, sqlite]
updated: 2026-12-27
---

# Plan 37: Colony Asset Planned Names & ARX Rename Calculator — Save Desired Names in Advance, Real In-Game Name First with Planned-Name Subtag, Auto-Detected Applied Renames & 5,000 ARX Cost Scopes

> **Status:** Planned (`v1.5.4`; Stage 11 companion — Colony UX; independent of Plans 30, 31 and 36 and of the Nadir track)
> **Identity:** Grok
> **Depends on:** [[24-audit-multi-system-isolation-and-region-sync]] (multi-system `system_address` isolation and switch race guards; planned names must never leak between managed systems)
> **Goal:** Let a Commander save a planned / desired name for any colony asset in advance, always keep the real in-game name as the primary label with the planned name shown as a secondary subtag, automatically detect when a rename has been applied in-game, and calculate the ARX needed (5,000 ARX per rename) for pending planned renames or for every asset in a system or across all tracked colony systems.

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Dylan's 2026-12-27 voice-call request. Renaming a Trailblazers facility costs about 5,000 ARX per asset. He wants to plan names ahead of time, before the rename is bought or applied in-game. His display preference is explicit: **the real in-game name of the installation or station stays the primary name, and the desired name appears as a subtag underneath or beside it**, so he never loses track of what the game and navigation panel call it.
- **What exists today (read-only inspection, 2026-12-27, while Elite Dangerous was running; no builds or tests run):**
  - **An ARX rename calculator already exists:** `src/components/construction/RenameArxCalculatorPanel.tsx` (395 lines), rendered at the bottom of Construction → Planning by `PlanningTab.tsx:1774-1779` with props `observed`, `plans`, `bodyById`, `facilityNameFor`. It came from the checked idea in `docs/issues/IDEAS.md` ("Cost Calculator for Names. 5000 ARX per Rename… one-time charge of 5k ARX per site rename") and is listed as shipped under Colony & Logistics in `docs/ROADMAP.md`.
    - `const ARX_PER_RENAME = 5_000;` (`:11`).
    - `const STORAGE_KEY = "airelic.planning.arxRenames.v2";` (`:12`) in **`localStorage`**, holding `SavedArxState { unlockedKeys, excludedKeys, extraSites }` (`:14-19`). The key is **not scoped by `system_address`**, unlike the per-system bank offsets `airelic.planning.bankOffsetT2:<sysAddr>` in `PlanningTab.tsx:173-177`. Keys from different systems share one bucket (harmless today only because keys rarely collide).
    - Site list (`:86-146`): every `ObservedBodyAsset` from `observed.byBody` and `observed.unlinked`, plus `construction_plans` rows with `status` `built` or `active`, keyed `plan:<id>` and named `p.customName || facName`. Deduplicated by `${bodyId}:${cleanName.toLowerCase()}`.
    - Body labels strip a hardcoded prefix: `bodyById.get(bodyId)?.name.replace(/^HIP 88323\s*/i, "")` (`:92`), and the help text says "across HIP 88323" (`:296`). Both are wrong for other managed systems.
    - Totals (`:148-167`): included sites + `extraSites`, minus manually toggled `unlockedKeys`, times 5,000. "Unlocked" (already paid) is **manual only**; nothing detects a rename that was applied in-game.
    - There is **no planned-name field anywhere** in the panel.
  - **Observed asset model:** `buildObservedAssetsIndex(bodies, stations, depots, signals, surfacePois, catalog)` in `src/lib/trailblazers/planner.ts:1101` returns `ObservedAssetsIndex { byBody, unlinked, humanSignalsByBody }`. Each `ObservedBodyAsset` (`:947-965`) has `key`, `bodyId`, `name` (raw), `cleanName` (via `stripConstructionPrefix`, `:973`), `kind: "station" | "depot" | "installation" | "settlement"`, `slotKind`, `state: "built" | "active"`, `stationType`, `source`, optional `marketId` / `signalKey`. Key formats:
    - `depot:<marketId>` — `active_depots` (live or completed construction depots)
    - `station:<marketId>` — `system_stations` (orbital stations, outposts, surface ports, installations)
    - `poi:<poiKey>` — `surface_pois` settlements from `ApproachSettlement`
    - `signal:<signalKey>` — `system_signals` from `FSSSignalDiscovered` (outpost / installation / station / megaship)
  - **Plan entries:** `ConstructionPlanItem.customName` (`planner.ts:59-73`; SQLite `construction_plans.custom_name`, `src-tauri/src/db/mod.rs:255`) is the blueprint's own label. `handleImportObservedToPlan` (`PlanningTab.tsx:386`) copies the observed `cleanName` into it, and the plan queue shows `p.customName || f?.name` with `(facility)` beside it (`PlanningTab.tsx:1677-1681`). It is synced to Supabase for the `global` layer (`upsert_plan_item`, `commands.rs:201`). **It must not be reused as the planned rename**, because it already means something else and is shared with the squadron.
  - **Where the real in-game name is shown today:** `BodyObservedAssetsPanel` in `ObservedAssetsPanels.tsx` (`:198`, asset name `asset.cleanName` at `:274`), `ObservedAssetsBar` (`:40`), the ARX calculator rows (`s.name`), Hauling depot headers (`HaulingTab.tsx:1030`, `:1326`), 3D body inspector stations (`BodyInspector.tsx:849`), and 3D/2D map labels (`Cartographic3DView.tsx:212`, `Orrery2DView.tsx:424`, which use `p.customName || p.facilityKey` for plans).
  - **How in-game renames reach the database:**
    - `Docked` → `sync_station_and_depot_rename(conn, market_id, station_name, ts)` (`src-tauri/src/journal/parser.rs:1463`, called at `:432`) updates `active_depots.station_name` and `system_stations.name` by `MarketID`. `upsert_docked_station_metadata` (`:2023`) writes `source = 'local_journal'`.
    - Public Spansh/Ardent sync (`persist_public_station_records`, `src-tauri/src/sourcing/system_assets.rs:398-439`) never overwrites a `local_journal` station's name, but **does** replace `name` for `spansh` / `ardent` / `baseline` rows, so public data that lags behind a rename can temporarily show the old name.
    - `surface_pois.poi_key` is `"{body_id}::{name_lowercase}"` (`src-tauri/src/db/bgs.rs:41`), and `system_signals.signal_key` is `"{SignalType}::{SignalName}"` (`parser.rs:549-553`). **Both keys contain the name**, so renaming a settlement or FSS-only installation creates a new key and leaves the old row behind.
    - There is no EDDN intake in the backend (only a mention in `ai_core/mod.rs`); live names come from the journal, Spansh and Ardent.
  - **Persistence architecture:** durable colony data lives in SQLite `%APPDATA%\YTEC\AI-Relic\relic.db`, reached through Tauri commands in `src-tauri/src/commands.rs` registered in `src-tauri/src/lib.rs`, wrapped by `src/lib/ipc.ts`, and held in Zustand `src/store/appStore.ts` (`snapshot: SystemSnapshot`, which carries `systemAddress`, `systemName`, `managedSystems`, `bodies`, `stations`, `signals`, `surfacePois`, `depots`, `plans`). Small local JSON blobs use the `app_settings (key, value_json)` table (`db/mod.rs:341`) through `set_setting_str` / `get_setting_str` (`db/mod.rs:2444-2463`), e.g. `save_squadron_bank` stores `squadron_bank_json` (`db/mod.rs:4096`). `localStorage` is used for view preferences (sort, collapse state, bank offsets, the existing ARX toggles). Multi-system tables carry `system_address` (`ensure_multi_system_schema`, `db/mod.rs:750`; `system_stations`, `active_depots`, `construction_plans` got the column at `:920-937`).
- **Verified gaps:**
  1. No way to save a planned / desired name for an existing asset.
  2. No subtag showing a desired name under the real in-game name.
  3. Applied renames are not detected; "Unlocked" is a manual toggle.
  4. The calculator has no "pending planned renames" scope and no cross-system total.
  5. The calculator's saved state is unscoped `localStorage`, and its body labels and help text are hardcoded to HIP 88323.
- **Non-Goals:**
  - No purchasing, no Frontier store integration, no writing to the game. AI-Relic never renames anything in-game.
  - No replacing or hiding the real in-game name anywhere.
  - No change to `construction_plans.custom_name` semantics or its Supabase sync.
  - No Supabase table or cloud sync for planned names in this plan (local-only; squadron sharing is a possible later plan).
  - No Nadir tools or AI UI; the feature is fully available in Zero-AI Mode.
  - No new outbound network calls.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only
- [ ] The real in-game name is always the primary label; the planned name is only ever a secondary subtag
- [ ] Planned names are isolated per `system_address`; switching managed systems never shows another system's planned names
- [ ] Existing ARX calculator selections (`unlockedKeys`, `excludedKeys`, `extraSites`) are migrated, not lost
- [ ] SQLite upgrade is idempotent (`CREATE TABLE IF NOT EXISTS`) against existing `relic.db` files

---

## 3. Architecture, Schema & IPC Surface

- **Local SQLite (`src-tauri/src/db/mod.rs`):** new local-only table `asset_planned_names`, created idempotently in `initialize_schema_and_seed` (after `ensure_multi_system_schema`):

```sql
CREATE TABLE IF NOT EXISTS asset_planned_names (
    system_address INTEGER NOT NULL,
    asset_key TEXT NOT NULL,            -- stable key, see 3a
    market_id INTEGER,                  -- when the asset has one
    body_id INTEGER,
    asset_kind TEXT NOT NULL,           -- station | depot | installation | settlement | plan
    original_name TEXT NOT NULL,        -- real in-game name when the plan was saved
    planned_name TEXT NOT NULL,
    excluded INTEGER NOT NULL DEFAULT 0,-- keep default name; skip in budget
    applied_at TEXT,                    -- set when auto-detected as applied in-game
    updated_at TEXT NOT NULL,
    PRIMARY KEY (system_address, asset_key)
);
CREATE INDEX IF NOT EXISTS idx_asset_planned_names_market
    ON asset_planned_names (market_id);
```

  - ARX rate override: `app_settings` key `arx_per_rename` (integer JSON) via `set_setting_str` / `get_setting_str`; absent means the default constant.
  - Legacy calculator state migration marker: `app_settings` key `arx_rename_legacy_migrated_v1`.
- **Supabase Migration (`supabase/migrations/`):** None (local-only).
- **Rust types (`src-tauri/src/db/types.rs`):** `AssetPlannedName { system_address, asset_key, market_id, body_id, asset_kind, original_name, planned_name, excluded, applied_at, updated_at }` with `#[serde(rename_all = "camelCase")]`, matching the other snapshot types.
- **Tauri Commands (`commands.rs`, registered in `lib.rs`, wrapped in `src/lib/ipc.ts`):**
  - `list_asset_planned_names(system_address: Option<i64>)` → rows for one system, or all systems when `None` (for the all-colonies scope).
  - `upsert_asset_planned_name(entry: AssetPlannedName)` → validates: trims, rejects empty, caps length (e.g. 64 chars), stores `system_address` from the argument only if it is a managed system (`db::is_managed_system`).
  - `delete_asset_planned_name(system_address, asset_key)`.
  - `get_arx_rename_settings()` / `set_arx_rename_rate(rate: Option<i64>)` → rate plus legacy calculator state.
  - `save_arx_rename_calc_state(system_address, state)` → per-system `unlockedKeys` / `excludedKeys` / `extraSites` in `app_settings` key `arx_rename_calc:<system_address>`, replacing the unscoped `localStorage` key.
  - `list_colony_rename_assets()` → for the all-tracked-systems scope: per managed system, the renameable assets (market id, name, body, kind, state) built from `system_stations`, `active_depots` (`load_all_active_depots_with_system`, `db/mod.rs:1863`), `surface_pois` and `system_signals`, with the same dedup rules as `buildObservedAssetsIndex`. Systems with `hydrated = 0` are reported as "not hydrated" rather than counted as zero.
- **Frontend state:** a small slice in `src/store/appStore.ts`: `plannedNames: Record<string, AssetPlannedName>` for the active `snapshot.systemAddress`, `loadPlannedNames()`, `savePlannedName(...)`, `clearPlannedName(...)`, reloaded inside `loadSnapshot`, `switchManagedSystem` and `applyAdoptedSnapshot` so a system switch swaps the map atomically (respecting the Plan 24 switch race guards).
- **Pure logic module (new):** `src/lib/construction/plannedNames.ts` with unit tests in `src/lib/construction/__tests__/plannedNames.test.ts`:
  - `DEFAULT_ARX_PER_RENAME = 5_000`
  - `stableAssetKey(asset)` (3a)
  - `normalizeName(s)` = `stripConstructionPrefix(s).trim().replace(/\s+/g, " ").toLocaleLowerCase()`
  - `plannedNameStatus(realName, planned)` → `"none" | "pending" | "applied"`
  - `computeRenameCost(assets, planned, calcState, rate, scope)` → counts and ARX for each scope
- **UI surfaces:** `RenameArxCalculatorPanel.tsx` (extended), `ObservedAssetsPanels.tsx` (`BodyObservedAssetsPanel`, `ObservedAssetsBar`), `PlanningTab.tsx` (wiring, active system name), and a shared `PlannedNameSubtag.tsx` (new, `src/components/construction/`).

### 3a. Stable Asset Identity

- **Market-backed assets** (`depot:<marketId>`, `station:<marketId>`): store as `market:<marketId>`. A construction depot keeps its `MarketID` when it completes into a permanent station, and `buildObservedAssetsIndex` already skips stations whose `marketId` was seen in depots, so the planned name follows the asset through completion. `sync_station_and_depot_rename` already tracks renames by `MarketID`.
- **Plan-only entries** (`plan:<id>`): keep `plan:<id>`. If the plan is later matched to an observed asset with a market id, carry the planned name over to `market:<marketId>` on the next load (match by body + normalized name, the same dedup the calculator uses).
- **Settlements and FSS signals** (`poi:<poiKey>`, `signal:<signalKey>`): the key contains the name. Store the key as saved, plus `body_id` and `original_name`. On load, if the saved key no longer exists, re-link to an asset on the same body whose normalized name equals the normalized `planned_name` (applied) — otherwise keep the row as **orphaned** and show it in the calculator with a "re-link" picker instead of silently dropping it.
- Every lookup is scoped by `system_address`.

### 3b. Planned Name Editing

- Each asset row in `BodyObservedAssetsPanel` and in the calculator table gets a small "Plan name" affordance (pencil icon) that opens an inline input. Enter saves, Escape cancels, and a clear (×) button removes the planned name.
- Works for orbital stations, outposts, surface ports, planetary settlements, orbital and surface installations, and active or completed construction sites, plus built/active plan entries.
- Saving never changes the displayed real name and never writes to `construction_plans`.

### 3c. Display Rule (Explicit User Requirement)

- **Primary label: always the real in-game name** (`asset.cleanName` / station or depot name), unchanged in weight and position.
- **Secondary subtag** directly underneath (preferred) or beside it when the row is too narrow:

```
Shore Refinery                     <- real in-game name (primary, unchanged)
  ↳ Planned: YTEC Refinery Prime   <- subtag, smaller, accent-tinted, prefixed "Planned:"
```

- Subtag states:
  - **Pending:** `Planned: <name>` (accent tint).
  - **Applied in-game:** `Applied: <name>` with a check icon in the verified teal (`#4FB39A`), shown only briefly or as a quiet badge; once applied, the real name already equals the planned name.
  - **Orphaned:** `Planned: <name> · re-link` (amber).
- `PlannedNameSubtag` renders nothing when there is no planned name, so existing layouts do not shift.
- Surfaces in scope: `BodyObservedAssetsPanel`, `ObservedAssetsBar`, the ARX calculator rows, Hauling depot headers (`HaulingTab.tsx:1030`, `:1326`) and the 3D `BodyInspector` station list (`BodyInspector.tsx:849`). Map labels (3D / 2D) are **out of scope** for the first pass to avoid clutter; revisit after Dylan sees the panels.
- Typography follows Plan 36 once it lands (subtag ≥ 11 px, contrast ≥ 4.5:1); until then use `text-[10px] text-[#8B93A7]` or accent, never `#5A6275`.

### 3d. Auto-Detect "Applied in-game"

- An asset is **applied** when `normalizeName(realInGameName) === normalizeName(plannedName)`.
- Real name sources: `system_stations.name` and `active_depots.station_name` (updated on `Docked` by `sync_station_and_depot_rename`), `surface_pois.poi_name`, `system_signals.signal_name`, and public Spansh/Ardent rows.
- Detection runs in the frontend whenever the snapshot or planned names change; when a row newly becomes applied, persist `applied_at` once through `upsert_asset_planned_name`. If the real name later differs again (e.g. renamed a second time, or a stale public row briefly reverts the name), the row returns to **pending** and `applied_at` is cleared.
- Applied rows are excluded from the pending ARX cost automatically. The manual `UNLOCKED` toggle stays as an override for renames the app cannot see.

### 3e. ARX Rename Cost Calculator (extends `RenameArxCalculatorPanel.tsx`)

- **Rate:** `DEFAULT_ARX_PER_RENAME = 5_000`, overridable by the `arx_per_rename` setting (for a Frontier sale or price change). The header shows the active rate: "5,000 ARX / Site".
- **Scope switch** (segmented control):
  1. **Pending Planned Renames** — assets with a saved planned name whose status is `pending`, minus excluded and manually unlocked. Cost = `N × rate`.
  2. **All System Assets** — every renameable asset in the active system (the current site list), minus excluded and unlocked/applied. Cost = `N × rate`. Keeps today's "Future sites" stepper.
  3. **All Tracked Colony Systems** (optional toggle inside scope 2) — same rule summed across `managed_systems`, using `list_colony_rename_assets()`, with a per-system breakdown table and a note listing unhydrated systems.
- **Breakdown block:** `N assets × 5,000 ARX = Total ARX`, plus counts of applied, manually unlocked, excluded and orphaned rows.
- **Per-asset rows:** real name (primary) + planned-name subtag, body, state, status badge (`PENDING` / `APPLIED` / `UNLOCKED` / `SKIP`), inline edit/clear of the planned name, and the existing RENAME/SKIP and UNLOCKED/DUE toggles.
- **Optional ARX pack / budget helper (reference only):** collapsed by default, clearly labeled "Reference only — pack sizes and prices are not verified by AI-Relic". The Commander enters the ARX they currently hold and optionally a pack size; the helper shows the shortfall and how many packs of that size would cover it. No hardcoded store prices.
- **Multi-system fixes:** pass `activeSystemName` / `activeSystemAddress` from `PlanningTab.tsx:134-138`; replace the hardcoded `/^HIP 88323\s*/i` body-prefix strip with the existing `shortBodyLabel(name, systemName)` logic (`PlanningTab.tsx:98`), and change the help text to name the active system.
- **Migration:** on first load after upgrade, if `localStorage["airelic.planning.arxRenames.v2"]` exists and `arx_rename_legacy_migrated_v1` is unset, import it into `arx_rename_calc:560182888811` (the panel predates multi-system scoping and its copy refers to HIP 88323), set the marker, and leave the old `localStorage` value untouched as a fallback.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M37.1 — Durable planned-name storage** | `asset_planned_names` table (idempotent), `AssetPlannedName` type, list/upsert/delete commands, ARX rate + legacy calc-state settings commands, `ipc.ts` wrappers, `appStore` slice reloaded on snapshot load and system switch, legacy `localStorage` migration | Rust unit tests: table creation is idempotent on an existing DB; upsert/list/delete round-trip; rows for system A are not returned for system B; unmanaged `system_address` rejected; empty/whitespace planned name rejected. Legacy calculator state imported once into HIP 88323 and not re-imported. `cargo test --manifest-path src-tauri\Cargo.toml` green. |
| **M37.2 — Stable keys, status & cost logic** | `src/lib/construction/plannedNames.ts`: `stableAssetKey`, `normalizeName`, `plannedNameStatus`, `computeRenameCost`, orphan re-link, plan→market carry-over | Vitest: `depot:123` and `station:123` map to the same `market:123`; "  ytec   hub " matches "YTEC Hub"; `"Orbital Construction Site: X"` matches `"X"`; applied rows excluded from pending cost; pending scope counts only assets with a differing planned name; all-assets scope counts every non-excluded asset; rate override changes totals; orphaned settlement re-links when a same-body asset carries the planned name. `npm.cmd run test` green. |
| **M37.3 — Planned-name editing & subtag display** | Inline edit/clear in `BodyObservedAssetsPanel` and calculator rows; shared `PlannedNameSubtag`; subtags in observed panels, calculator, Hauling depot headers and `BodyInspector` | Manual check: saving a planned name leaves the real in-game name as the primary label and shows `Planned: <name>` underneath; clearing removes the subtag; planned names survive app restart; switching to another managed system shows only that system's planned names and switching back restores them. No surface shows the planned name in place of the real name. |
| **M37.4 — Applied detection & calculator scopes** | Auto-applied detection with `applied_at` persistence; scope switch (Pending Planned / All System Assets / All Tracked Colony Systems); breakdown `N × 5,000 ARX = Total`; optional reference-only ARX budget helper; multi-system label fixes | Dock at a renamed station (or replay a journal `Docked` event with the new `StationName`): the row flips to `APPLIED` and drops out of the pending cost. Pending scope total equals pending count × rate; all-assets scope equals asset count × rate. All-colonies view lists per-system totals and flags unhydrated systems. Body labels and help text use the active system name, not HIP 88323. Budget helper is labeled reference-only. |
| **M37.5 — Verification gate** | Full standing gate | `cargo test --manifest-path src-tauri\Cargo.toml`, `npm.cmd run test`, `npm.cmd run build` green, `cargo clippy --all-targets -- -D warnings` clean (run while Elite Dangerous is closed). Existing calculator selections preserved. HIP 88323 data unchanged. |

Sequencing: `M37.1` → `M37.2` → `M37.3` → `M37.4` → `M37.5`. Independent of Plans 30, 31 and 36 (adopt Plan 36 typography tokens if they have landed) and of the Gate & Guardrails / Stage 12 Nadir track.

---

## 5. Risks & Edge Cases

- **Name-bearing keys:** `surface_pois.poi_key` and `system_signals.signal_key` change when the asset is renamed, and the old row may remain. Use `market:<marketId>` wherever a market id exists; for POIs/signals keep `original_name`, re-link by body + planned name, and surface orphans instead of dropping them.
- **Stale public data:** Spansh/Ardent rows can lag behind an in-game rename and overwrite `name` for non-`local_journal` stations (`system_assets.rs:439`). An applied row may flip back to pending until the next dock or refresh; show the source badge so the Commander understands why.
- **Duplicate names:** two assets in one system can share a display name; identity is always the stable key, never the name. Name matching is used only for applied detection on the same asset and orphan re-linking on the same body.
- **`custom_name` confusion:** plan `customName` is the blueprint label and may be synced to the squadron. Planned renames live only in `asset_planned_names`.
- **Construction prefix:** depots are named `"Orbital Construction Site: …"` / `"Planetary Construction Site: …"`; always compare normalized names through `stripConstructionPrefix`.
- **Unhydrated systems:** bulk-imported systems with `hydrated = 0` have no asset rows; the all-colonies scope must say so rather than report 0 ARX.
- **Legacy state ambiguity:** the old `localStorage` key mixes systems; importing it into HIP 88323 is the safest default, and the untouched old value allows manual recovery.
- **Pricing changes:** 5,000 ARX is the current Trailblazers rename price and, per `docs/issues/IDEAS.md`, a one-time permanent unlock per site. Keep the rate configurable and label totals as estimates.
- **UI clutter:** subtags add a line per asset; render nothing when no planned name exists, and keep map labels out of the first pass.
