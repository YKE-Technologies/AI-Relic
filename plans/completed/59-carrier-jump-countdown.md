---
id: "59"
title: "Squadron/Fleet Carrier Jump Countdown from CarrierJumpRequest"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[09-4d-logistics-economy]]"
shipped_modules: []
tags: [plan, grok, carriers, journal, countdown]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/59-carrier-jump-countdown.md in full, then implement Plan 59 (M59.1-M59.3) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 59 in plans/backlog/ for Grok review in plans/review/59-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 59: Squadron/Fleet Carrier Jump Countdown from `CarrierJumpRequest`

> **Identity: Grok**
> **Status:** Completed. Implemented and verified 2026-12-28.
> **Source:** 2026-12-28 read-only inspection of live code, local `relic.db`, and real journal files.

---

## 1. Verified Findings (live code, local DB & journals, 2026-12-28)

### Journal events
- `CarrierJumpRequest` (2 events), both for Squadron Carrier YTEC:
  - `{ "timestamp":"2026-12-21T16:32:09Z", "event":"CarrierJumpRequest", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "SystemName":"HIP 88323", "Body":"HIP 88323 BC 2", "SystemAddress":560182888811, "BodyID":54, "DepartureTime":"2026-12-21T16:48:10Z" }`
  - `{ "timestamp":"2026-12-21T18:47:58Z", "event":"CarrierJumpRequest", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "SystemName":"HIP 88323", "Body":"HIP 88323 A 2", "SystemAddress":560182888811, "BodyID":6, "DepartureTime":"2026-12-21T19:03:10Z" }`
  - Departure is about 16 minutes after the request in both cases.
- Completion is observed as `CarrierLocation` at exactly `DepartureTime`, same `CarrierID`, with the destination `BodyID`:
  - `{ "timestamp":"2026-12-21T16:48:10Z", "event":"CarrierLocation", "CarrierType":"SquadronCarrier", "CarrierID":3715220224, "StarSystem":"HIP 88323", "SystemAddress":560182888811, "BodyID":54 }`
  - `{ "timestamp":"2026-12-21T19:03:10Z", "event":"CarrierLocation", ..., "BodyID":6 }`
- `CarrierJumpCancelled`, `CarrierJump` and `CarrierJumpComplete`: **0 events** on disk. Their field layouts are therefore **not verified** by local data and must not be assumed beyond `CarrierID` matching if the event appears.
- `CarrierStats` follows each request within seconds and carries `Callsign":"YTEC"`, `Name":"ALTAEAYUSH"`, `FuelLevel`.

### Code
- `parser.rs:1075-1079` routes `"CarrierLocation" | "CarrierJump"` to `handle_carrier_location` (`parser.rs:2138`), which upserts `fleet_carriers` (`market_id` = `CarrierID`, `current_system`, `parked_body_id`).
- `CarrierJumpRequest` is **not handled** anywhere.
- `fleet_carriers` (`db/mod.rs:337`): `market_id, callsign, name, carrier_type, owner_cmdr, current_system, parked_body_id, tritium, total_capacity, cargo_used, free_space, cargo_json, source, updated_at`. Local row: `3715220224, YTEC, ALTAEAYUSH, SquadronCarrier, HIP 88323, parked_body_id 6`.
- `system_bodies` can resolve `BodyID` to a name within a system (`body_id` 54 = HIP 88323 BC 2, 6 = HIP 88323 A 2).
- Carriers page `src/components/carriers/CarrierStagingPage.tsx`: tabs `fleet` ("Fleet & Manifests"), `loadout`, `transit` ("4D Transit Windows") (lines 223-225); carrier cards from `snapshot?.carriers` (line 47); Plan 09 4D predictor section `transit_4d` (lines 639-653). Ingest emits `carrier://updated` (`journal/mod.rs:91-92`).

---

## 2. Milestones

### M59.1 — Persist scheduled carrier jumps
- New module `src-tauri/src/journal/carrier_jumps.rs` + table `carrier_jump_schedule` (created by its own `ensure_*_schema`): `carrier_id INTEGER`, `carrier_type TEXT`, `destination_system TEXT`, `destination_system_address INTEGER`, `destination_body TEXT`, `destination_body_id INTEGER`, `requested_at TEXT`, `departure_time TEXT`, `status TEXT` (`scheduled` | `completed` | `superseded`), `completed_at TEXT`, `PRIMARY KEY (carrier_id, requested_at)`.
- On `CarrierJumpRequest`, store the verified fields `CarrierID`, `CarrierType`, `SystemName`, `SystemAddress`, `Body`, `BodyID`, `DepartureTime`, `timestamp`. A newer request for the same `CarrierID` marks the older `scheduled` row `superseded`.
- On `CarrierLocation` (and `CarrierJump`, already routed to the carrier handler) for the same `CarrierID` at or after `DepartureTime`, mark the `scheduled` row `completed` with `completed_at`. Also mark completed when the arrival `BodyID`/`SystemAddress` equals the destination, even slightly early.
- If a `CarrierJumpCancelled` event is ever seen, mark the matching `scheduled` row for that `CarrierID` cancelled **only if** the event carries `CarrierID`; otherwise ignore it. Do not depend on other unverified fields.
- Add one dispatch call in `parser.rs`; do not split it. Add an idempotent one-shot backfill with its own `app_settings` flag (`carrier_jump_schedule_backfill_v1`) that does not touch `journal_cursor`.

### M59.2 — Countdown UI on the Carriers page
- Read command `get_carrier_jump_schedule()` returning the latest row per carrier.
- On the `fleet` tab, each carrier card shows, when its latest row is `scheduled`: destination system + body, departure time (UTC and local), and a live countdown computed client-side every second from `DepartureTime`. When `DepartureTime` has passed but no completion was recorded, show "Departure time passed · awaiting CarrierLocation". Completed rows show "Last jump completed <time>" compactly or nothing.
- Place it on the carrier card, not inside the Plan 09 `transit_4d` predictor, so the 4D window UI is unchanged.
- Refresh on `carrier://updated` and `journal://updated`.

### M59.3 — Tests
- Rust: both real request payloads; completion by `CarrierLocation` at `DepartureTime`; superseding request; idempotent replay/backfill.
- Vitest: countdown formatting and "passed" state.

---

## 3. Locked Decisions

- **D1 — Verified fields only:** `CarrierJumpRequest` fields listed above; completion from `CarrierLocation` as observed.
- **D2 — Local only:** journal + local SQLite; no cAPI or network dependency. Works in Local-Only Mode.
- **D3 — Plan 09 untouched:** the 4D transit predictor and its inputs stay as they are.
- **D4 — Scope discipline:** Nadir's 10-tool charter and Zero-AI Mode unchanged. Do not split `commands.rs`, `db/mod.rs` or `parser.rs`.

---

## 4. Acceptance Criteria

1. Backfill stores both 2026-12-21 requests and marks both `completed` at 16:48:10Z and 19:03:10Z.
2. A new request shows destination and a live countdown on the matching carrier card.
3. Replaying journals does not duplicate schedule rows.
4. The 4D Transit Windows tab behaves exactly as before.
5. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run when Elite Dangerous is closed).
