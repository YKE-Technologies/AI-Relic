---
id: "60"
title: "On-Foot Kit & Hired Crew Wages Ledger on Profile"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[43-ship-hangar-and-stored-modules]]"
shipped_modules: []
tags: [plan, grok, profile, hangar, crew, suits, on-foot]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/60-on-foot-kit-and-hired-crew-ledger.md in full, then implement Plan 60 (M60.1-M60.3) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 60 in plans/backlog/ for Grok review in plans/review/60-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 60: On-Foot Kit & Hired Crew Wages Ledger on Profile

> **Identity: Grok**
> **Status:** Completed (implemented & verified 2026-12-28).
> **Source:** 2026-12-28 read-only inspection of live code and real journal files.

---

## 1. Verified Findings (live code & journals, 2026-12-28)

### `NpcCrewPaidWage` (1,120 events)
- `{ "timestamp":"2026-12-13T07:08:58Z", "event":"NpcCrewPaidWage", "NpcCrewName":"Carly Holloway", "NpcCrewId":167647169, "Amount":0 }`
- Non-zero example: `{ "timestamp":"2026-12-14T14:02:10Z", "event":"NpcCrewPaidWage", "NpcCrewName":"Carly Holloway", "NpcCrewId":167647169, "Amount":148285 }`
- Per crew: Carly Holloway (`167647169`) 394 events, 178 non-zero, total 21,071,957 cr; Gregory Green (`168139520`) 394 events, 178 non-zero, total 10,535,942 cr; Judith Mayer (`171937664`) 332 events, 152 non-zero, total 8,471,924 cr.
- Most wage lines are `Amount: 0` (written on dock/session boundaries), so totals must sum `Amount` and counts should separate paid from zero lines.

### Crew status events
- `CrewAssign` (2): `{ "event":"CrewAssign", "Name":"Carly Holloway", "CrewID":167647169, "Role":"Active" }`. Note the field names differ from wage events (`Name`/`CrewID` vs `NpcCrewName`/`NpcCrewId`).
- `CrewFire` (1): `{ "timestamp":"2026-12-27T14:21:13Z", "event":"CrewFire", "Name":"Judith Mayer", "CrewID":171937664 }`.
- `CrewHire` and `NpcCrewRank`: 0 events on disk.

### `SuitLoadout` (15) and `SwitchSuitLoadout` (8)
- `{ "event":"SuitLoadout", "SuitID":1728315100075429, "SuitName":"flightsuit", "SuitName_Localised":"Flight Suit", "SuitMods":[  ], "LoadoutID":4293000000, "LoadoutName":"Self Reflection", "Modules":[ { "SlotName":"SecondaryWeapon", "SuitModuleID":1755433095258949, "ModuleName":"wpn_s_pistol_laser_sauto", "ModuleName_Localised":"TK Zenith", "Class":3, "WeaponMods":[  ] } ] }`
- `SwitchSuitLoadout` has the same fields, e.g. `"LoadoutName":"PACIS LATOR"`, `"SuitName":"tacticalsuit_class3"`, modules in `PrimaryWeapon1`, `PrimaryWeapon2`, `SecondaryWeapon`, with `WeaponMods` such as `"weapon_suppression_pressurised"`, `"weapon_backpackreloading"`; `"SuitMods":[ "suit_improvedjumpassist" ]` on `"Imhotep"`.
- Some `SuitName_Localised` values are unresolved tokens (`"$ExplorationSuit_Class1_Name;"`), so display should fall back to `SuitName` when the localised value starts with `$`.
- Distinct loadouts seen: Self Reflection, Imhotep, PACIS LATOR, The Geologist, Hazardous Materials Suit Mk1.

### `Backpack` (15)
- `{ "event":"Backpack", "Items":[  ], "Components":[  ], "Consumables":[ { "Name":"healthpack", "Name_Localised":"Medkit", "OwnerID":0, "Count":1 }, { "Name":"energycell", "Name_Localised":"Energy Cell", "OwnerID":0, "Count":3 }, ... ], "Data":[  ] }`
- `Items`, `Components` and `Data` are empty arrays in every local `Backpack`; only `Consumables` has entries. `BackpackChange`: 0 events.
- `Backpack` has no loadout ID; it is written at the same timestamp as `SuitLoadout` when going on foot.

### Code
- None of `NpcCrewPaidWage`, `SuitLoadout`, `SwitchSuitLoadout`, `Backpack`, `CrewAssign`, `CrewFire` is parsed today.
- Profile page `src/components/social/ProfileRosterPage.tsx`: `profilePane` is `"loadout" | "hangar" | "security"` (line 199); Hangar pane button at lines 666-677; `{profilePane === "hangar" && <HangarPanel />}` at lines 1018-1019; `CareerDashboardPanel` at line 1245.
- Plan 43 Hangar tables: `hangar_ships`, `hangar_stored_modules`, `hangar_stations` (`db/hangar.rs:24-51`). Plan 46 career stores `career_snapshots` and lists "Crew"/"Multicrew" statistic categories (`db/career.rs:281-284`).

---

## 2. Milestones

### M60.1 — Journal capture & storage
- New module `src-tauri/src/journal/on_foot_crew.rs` and `src-tauri/src/db/on_foot_crew.rs` with tables:
  - `npc_crew_members`: `crew_id INTEGER PRIMARY KEY`, `name TEXT`, `role TEXT`, `status TEXT` (`active` | `fired` | `unknown`), `first_seen_at`, `last_seen_at`, `fired_at`, `wages_paid_total INTEGER`, `wage_payment_count INTEGER`, `wage_event_count INTEGER`, `last_wage_at`.
  - `npc_crew_wage_events`: `timestamp`, `crew_id`, `amount`, `UNIQUE (timestamp, crew_id, amount)` for idempotent replay.
  - `suit_loadouts`: `loadout_id INTEGER PRIMARY KEY`, `loadout_name`, `suit_id`, `suit_name`, `suit_name_localised`, `suit_mods_json`, `modules_json`, `last_event` (`SuitLoadout` | `SwitchSuitLoadout`), `updated_at`; plus `current_suit_loadout_id` in `app_settings` updated by `SwitchSuitLoadout` (and by `SuitLoadout` only as last-seen).
  - `backpack_snapshot`: single latest row with `timestamp`, `items_json`, `components_json`, `consumables_json`, `data_json`.
- Handle `NpcCrewPaidWage`, `CrewAssign`, `CrewFire`, `SuitLoadout`, `SwitchSuitLoadout`, `Backpack` with the verified fields above. `CrewFire` sets `status = 'fired'`.
- One dispatch call in `parser.rs`; one-shot idempotent backfill with flag `on_foot_crew_backfill_v1`, not touching `journal_cursor`, `pilot_state` or finance tables.

### M60.2 — Profile UI beside Hangar
- Add a "Kit & Crew" pane next to Hangar in the Profile pane switcher (`profilePane` union gains `"kit_crew"`), or, if the implementer finds the pane row too crowded, a section directly below `<HangarPanel />` inside the Hangar pane. Either way it sits beside Plan 43's Hangar and does not alter Hangar data.
- Crew table: name, status, role (last `CrewAssign`), total wages paid, paid-wage count, last wage time.
- Suit loadouts: each `LoadoutName`, suit display name (fallback rules above), suit mods, weapons per slot with class and weapon mods; mark the current loadout.
- Backpack: latest consumables with counts; show Items/Components/Data only when non-empty.
- Read command `get_on_foot_crew_ledger()`; refresh on `journal://updated`. Load errors are shown, not swallowed.

### M60.3 — Tests
- Rust: real payload shapes above; zero-amount wages counted but not added; `CrewFire` status; unresolved `$...;` localised suit names; idempotent replay/backfill.
- Vitest: pane renders crew totals and loadouts.

---

## 3. Locked Decisions

- **D1 — Verified events only:** `NpcCrewPaidWage`, `CrewAssign`, `CrewFire`, `SuitLoadout`, `SwitchSuitLoadout`, `Backpack`. `CrewHire`, `NpcCrewRank`, `BackpackChange` are not used because they do not appear in the journals.
- **D2 — Local only:** no network, no sync. Works in Local-Only Mode.
- **D3 — Hangar untouched:** Plan 43 tables and `HangarPanel` behavior unchanged.
- **D4 — Scope discipline:** Nadir's 10-tool charter and Zero-AI Mode unchanged. Do not split `commands.rs`, `db/mod.rs` or `parser.rs`.

---

## 4. Acceptance Criteria

1. Backfill shows three crew with wage totals 21,071,957 / 10,535,942 / 8,471,924 cr, and Judith Mayer marked fired.
2. Suit loadouts list the five distinct loadouts with their weapons and mods.
3. Backpack shows the latest consumables.
4. Replaying journals does not double wage totals.
5. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run when Elite Dangerous is closed).
