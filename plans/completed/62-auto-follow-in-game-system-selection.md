---
id: "62"
title: "Auto-Follow In-Game System Selection with Settings Toggle"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[24-audit-multi-system-isolation-and-region-sync]]"
  - "[[38-3d-map-system-switch-transition]]"
  - "[[39-galactic-map-and-multi-scale-navigation]]"
shipped_modules: []
tags: [plan, grok, navigation, systems, journal, settings]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/62-auto-follow-in-game-system-selection.md in full, then implement Plan 62 (M62.1-M62.4) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 62 in plans/backlog/ for Grok review in plans/review/62-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 62: Auto-Follow In-Game System Selection with Settings Toggle

> **Identity: Grok**
> **Status:** Completed (2026-12-28).
> **Source:** 2026-12-28 read-only inspection of live code, local `relic.db`, and real journal files. Requested by Dylan: the app should naturally follow the system the player is in, with a Settings toggle to turn that off.

---

## 1. Verified Findings (live code, local DB & journals, 2026-12-28)

### Journal location events
- `Location` and `FSDJump` carry `StarSystem` and `SystemAddress`, e.g. `{ "event":"FSDJump", ..., "StarSystem":"Col 285 Sector SC-W b17-5", "SystemAddress":11662581441969, ... }`. `Docked` also carries `StarSystem` and `SystemAddress`.
- `parser.rs:742-751` (`"Location" | "FSDJump"`) and `parser.rs:841-846` (`"Docked"`) set `pilot.current_system` and `pilot.current_system_address`.
- `CarrierJump` is routed only to `handle_carrier_location` (`parser.rs:1075`), which updates `fleet_carriers`, not `pilot_state`. There are 0 `CarrierJump` events on disk, so it is not used as a follow source.
- Across the journals, `FSDJump`/`Location` visit many systems outside the managed set (e.g. Col 285 Sector *, Pleiades Sector *, Maia, Sterope II) as well as managed ones (HIP 88323, HIP 88536).
- Current `pilot_state`: `HIP 88536` (`628902365547`), while `active_system_address = 560182888811` (HIP 88323). The app's selected system does not follow the player today.

### Active system selection
- `set_active_system` (`commands.rs:3883`):
  - Requires the target in `managed_systems`; otherwise errors `"SystemAddress {n} is not registered in managed_systems."` (line 3894-3896).
  - Local-Only Mode refuses a system with no local bodies: `"Not cached · Local-Only Mode"` (lines 3902-3906).
  - Unhydrated systems are lazily imported through the enriched Spansh/Ardent pipeline unless Local-Only (lines 3910-3941).
  - Backend stale-switch guard `ACTIVE_SYSTEM_SWITCH_SEQ` (lines 3866, 3888, 3943-3951) only persists the latest request, then emits `journal://updated`.
- `managed_systems`: 140 rows, 11 hydrated.
- Frontend `switchManagedSystem` (`src/store/appStore.ts:535-576`) owns the Plan 24 `activeSwitchSeq` guard (line 275; stale results dropped at lines 551 and 570) and starts the Plan 38 `systemTransition` overlay via `beginSystemTransition` (line 578) unless reselecting the active system.
- `App.tsx:266-267` subscribes to journal push events and calls `refreshJournalStatus`, which reloads the system snapshot (`appStore.ts:844-853`), so `snapshot.pilot.currentSystemAddress` (`src/lib/types.ts:227`) updates after journal ingest.
- `snapshot.managedSystems` (`types.ts:719`) exposes `systemAddress`, `name`, `hydrated` (`ManagedSystem`).
- `adopt_managed_system` (`commands.rs:4307`) registers new systems from Spansh and is blocked in Local-Only Mode. Journal ingest does not register systems into `managed_systems`.

---

## 2. Milestones

### M62.1 — Preference
- Add one boolean preference `auto_follow_ingame_system`, **OFF by default**, so existing manual selection behavior is unchanged until the user opts in.
- If Plan 63 is already implemented, register it in the Plan 63 config registry (per-device scope). If Plan 62 ships first, persist it in `localStorage` under `airelic.navigation.autoFollowSystem.v1` using the existing `readBoolPref`/`writeBoolPref` helpers in `appStore.ts`, and Plan 63 later adopts that key without changing its meaning.

### M62.2 — Follow logic
- Add a store action (e.g. `maybeFollowInGameSystem`) called after `refreshJournalStatus` updates the snapshot.
- Trigger only when the preference is ON and `snapshot.pilot.currentSystemAddress` is non-null and **different from the last in-game address already evaluated**. This way a manual selection made after arriving in a system is respected until the player changes system again.
- Decisions:
  - Same as active system: do nothing.
  - Managed and (hydrated or not Local-Only): call the existing `switchManagedSystem(address)`, which keeps the `activeSwitchSeq` stale-switch guard and the Plan 38 transition overlay.
  - Managed, unhydrated, Local-Only: do not switch; record a non-blocking follow status "Not cached · Local-Only Mode".
  - Not in `managed_systems`: do not switch and do not auto-adopt (adoption calls Spansh and changes the managed set). Record a non-blocking status "Current system <name> is not managed".
- Follow failures must not overwrite the user's `error` state with modal-style failures; show the status inline near the system selector or in the overlay only when a switch was actually attempted.
- Turning the toggle ON evaluates the current in-game system once.

### M62.3 — Settings toggle
- Add a clearly labelled toggle in Settings (Journals & Status tab, `SettingsPage.tsx` `general`): "Follow my in-game system" with helper text explaining that unmanaged or uncached systems are not switched to.

### M62.4 — Replace 6 hardcoded `HIP 88323` labels in `SettingsPage.tsx` & tests
- Replace the six hardcoded `HIP 88323` strings in `src/components/settings/SettingsPage.tsx` (the underlying `snapshot` data is already dynamic) with dynamic labels driven by the active system snapshot name (falling back to `Active System` while loading):
  - `:255` — Sidebar tab label `"HIP 88323 Data"` -> `${activeSystemLabel} Data` (or `System Data` when unloaded).
  - `:346` — Journals & Status posture card heading `"HIP 88323 System Baseline"` -> `${activeSystemLabel} System Baseline`.
  - `:413` — YTEC Cloud sync toast `` `Synced Global HIP 88323: ...` `` -> `` `Synced Global State: ...` ``.
  - `:650` — Journals & Status telemetry heading `"Live Pilot & HIP 88323 Signal Telemetry"` -> `Live Pilot & ${activeSystemLabel} Signal Telemetry`.
  - `:685` — Journals & Status signals heading `"Detected HIP 88323 Installations & Signals (...)"` -> `Detected ${activeSystemLabel} Installations & Signals (...)`.
  - `:1015` — Baseline tab orbital table heading `"HIP 88323 Verified SI Orbital Baseline Table (...)"` -> `${activeSystemLabel} Verified SI Orbital Baseline Table (...)`.
- Vitest: OFF never switches; ON switches to a managed hydrated system on address change; manual reselection is not overridden until the in-game address changes; unmanaged and Local-Only unhydrated cases do not switch; stale `activeSwitchSeq` results are ignored; all six `SettingsPage.tsx` labels render the active system name dynamically rather than hardcoded `HIP 88323`.

---

## 3. Locked Decisions

- **D1 — OFF by default.**
- **D2 — Reuse existing switch path:** `switchManagedSystem` -> `set_active_system`; no new backend switch command and no bypass of Plan 24/38 guards.
- **D3 — No automatic adoption** of unmanaged systems and no network calls caused by following.
- **D4 — Manual choice wins** until the player's in-game system changes again.
- **D5 — Sources:** `pilot_state.current_system_address` from `Location`, `FSDJump`, `Docked`. `CarrierJump` is not a follow source.
- **D6 — Scope discipline:** Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode unchanged. Do not split `commands.rs`, `db/mod.rs` or `parser.rs`.

---

## 4. Acceptance Criteria

1. With the toggle OFF, jumping in game never changes the selected system.
2. With the toggle ON, jumping into a managed system switches the app to it with the normal transition overlay.
3. Jumping into an unmanaged system leaves the selection unchanged and shows the non-managed status.
4. In Local-Only Mode, an unhydrated managed system is not switched to.
5. A manual selection after arrival is kept until the next in-game system change.
6. All six `SettingsPage.tsx` labels (lines 255, 346, 413, 650, 685, 1015) render the active system name dynamically with zero hardcoded `HIP 88323` label strings left.
7. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run when Elite Dangerous is closed).
