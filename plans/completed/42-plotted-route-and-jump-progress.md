---
id: "42"
title: "Plotted Route & Jump Progress: NavRoute Watcher, Remaining-Jumps Strip & Galactic Map Route Overlay"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[39-galactic-map-and-multi-scale-navigation]]"
  - "[[31-ingame-glanceable-flight-hauling-status-strip]]"
shipped_modules: []
tags: [plan, grok, journal, navroute, route, galactic-map, flight-status]
updated: 2026-12-28
---

# Plan 42: Plotted Route & Jump Progress

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source, schema, or watcher code has been changed.
> **Priority order:** 1 of 8 in the journal-audit batch (Plans 42–49), in the order Dylan listed them on 2026-12-28.
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.2 (read-only audit of 37 journals, 2026-12-12 → 2026-12-28).
> **Goal:** Show the route the commander has plotted in game: remaining jumps, the next hop and its star class, and the full hop list with 3D coordinates, then hand that list to Plan 39's Galactic Map as a route overlay.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** all eight journal-audit ideas should become plans, "in order from the way you described them". First on that list: Plotted Route & Jump Progress from `NavRoute.json`, with live remaining jumps and a 3D route overlay for Plan 39.

**In scope**
- Watch and read `NavRoute.json`, which holds the plotted hops with `StarPos`.
- Parse `NavRoute`, `NavRouteClear`, `FSDTarget` and `StartJump`.
- Keep `FSDJump.JumpDist` and `FuelUsed`, which are already available on a handled event.
- Add a route readout to the existing `FlightStatusStrip`.
- Add a route overlay hook that Plan 39's `GalacticLayer` registry can consume.

**Out of scope**
- Plotting routes inside AI-Relic or computing jump paths. The game owns the route; AI-Relic only displays it.
- Route planning against fuel, scooping or neutron boosts.
- Drawing the overlay before Plan 39's Galactic Map exists. This plan delivers the data and the layer contract only.
- Any Nadir dependency.

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count | Fields | Today |
|---|---|---|---|
| `NavRoute.json` (companion) | present, 80 B at audit | `Route[]`: `StarSystem`, `SystemAddress`, `StarPos`, `StarClass` | Ignored. Empty at audit time because the route had been cleared |
| `NavRoute` event | 110 | none (signals that `NavRoute.json` was rewritten) | Ignored |
| `NavRouteClear` | 98 | none | Ignored |
| `FSDTarget` | 263 | `Name`, `RemainingJumpsInRoute`, `StarClass`, `SystemAddress` | Ignored. One sample showed `RemainingJumpsInRoute: 77` |
| `StartJump` | 523 | `JumpType` (213 Hyperspace, 310 Supercruise), `StarClass`, `StarSystem`, `SystemAddress`, `Taxi` | Ignored |
| `FSDJump` | 212 | `JumpDist`, `FuelUsed`, plus location | Handled for location and managed-system BGS; jump distance and fuel are not kept |

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- **Watcher** `src-tauri/src/journal/mod.rs`: `is_relevant_ed_path` (line ~110) accepts only `Journal.*.log`, `cargo.json` and `market.json`. `Status.json` has its own fast path (`is_status_json_path`). A change to `NavRoute.json` alone triggers nothing.
- **Parser** `src-tauri/src/journal/parser.rs`: `apply_journal_event` has no arms for the four route events, so they fall to `_ => {}`.
- **Status strip** `src/components/shell/FlightStatusStrip.tsx` (249 lines, mounted in `App.tsx` line ~430) reads `liveTelemetry` from the store and already hosts an `<AiGate>` brief pill.
- **Plan 39** §4b defines a `GalacticLayer` registry and lists routes as a future layer; its Phase 1 non-goals say "no route plotting". This plan supplies route data for a later layer and does not change Plan 39 Phase 1.

---

## 2. Scope Guardrails

- **Zero-AI Mode:** fully deterministic. The strip readout and route data work with Nadir off. An optional "Discuss route with Nadir" action, if added, sits inside `<AiGate>`.
- **Local-Only Mode:** all data is local journal and companion files. No outbound calls, no Supabase table.
- **Directory layout:** one new Rust helper `src-tauri/src/journal/nav_route.rs` beside the existing companion readers, and one small frontend helper. No reshuffling.
- **Plain copy:** strip labels read like "Route: 12 jumps left · Next: HIP 88536 (K)".

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 Rust
- `mod.rs`: extend `is_relevant_ed_path` to include `navroute.json`, and after a journal ingest (or a `NavRoute.json`-only change) call `nav_route::read_nav_route_file(dir)`.
- `nav_route.rs`: parse `Route[]` into `Vec<RouteHop { star_system, system_address, star_pos: [f64; 3], star_class }>`. Treat an empty `Route` as "no route". Guard against partial writes the same way `docked_market.rs` rejects partial `Market.json`.
- `parser.rs`: add arms for `NavRoute`, `NavRouteClear`, `FSDTarget`, `StartJump`. `NavRouteClear` drops the stored route. `FSDTarget` stores the next target and `RemainingJumpsInRoute`. `StartJump` with `JumpType = "Hyperspace"` records the pending destination; Supercruise jumps are ignored for route progress.

### 3.2 SQLite
- Current route only, stored in `app_settings` under key `nav_route_current` as JSON (`hops`, `plotted_at`, `next_target`, `remaining_jumps`, `updated_at`). No new table unless D2 keeps history.

### 3.3 IPC / frontend
- Add `navRoute` to the snapshot or telemetry payload in `src/lib/ipc.ts` / `src/lib/types.ts`, refreshed on `journal://updated`.
- `FlightStatusStrip.tsx`: compact route segment, hidden when no route is plotted.
- New `src/lib/galaxy/routeLayer.ts` (created only when Plan 39's `src/lib/galaxy/` exists): maps hops to Three.js `(x, y, -z)` per Plan 39 §4h and exposes a `GalacticLayer` with id `plotted-route`. Hops outside `managed_systems` still draw, because `StarPos` comes from the game.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M42.1** | Inspect existing target page before UI edits: read `FlightStatusStrip.tsx` and its store inputs, and check Plan 39's layer registry state. Then add parser arms and the `NavRoute.json` reader | Fixture tests: a 5-hop `NavRoute.json` parses with `StarPos`; empty `Route` gives no route; partial JSON is rejected and the previous route kept |
| **M42.2** | Watcher accepts `navroute.json`; route state saved to `app_settings` | Plotting a route in game updates stored hops without a journal line arriving first; `NavRouteClear` removes them |
| **M42.3** | Progress tracking from `FSDTarget`, hyperspace `StartJump` and `FSDJump` | Sample with `RemainingJumpsInRoute: 77` shows 77; after one hyperspace jump the count drops; supercruise `StartJump` leaves it unchanged |
| **M42.4** | `FlightStatusStrip` route segment | Shows remaining jumps, next system and star class; hidden with no route; layout unchanged when hidden; works with Nadir off |
| **M42.5** | Galactic Map route layer hook (after Plan 39 Phase 1 lands) | Layer returns hops in `(x, y, -z)`; toggling it off removes the lines; Plan 39 Phase 1 behaviour unchanged when the layer is absent |
| **M42.6** | Optional one-time backfill of the latest route state from existing journals (D3) | Backfill ends in the same state as live ingest; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Where the route readout lives | Segment inside the existing `FlightStatusStrip`; no new panel |
| D2 | Keep route history | No; current route only |
| D3 | Backfill past journals | Yes, restore only the latest route state |
| D4 | Mark scoopable next hops (K, G, B, F, O, A, M) | Yes, small "scoopable" tag from `StarClass` |

---

## 6. Risks & Edge Cases
- `NavRoute.json` can be rewritten slightly after the `NavRoute` event; re-read on file change and tolerate a short lag.
- Taxi jumps (`StartJump.Taxi = true`) still advance the route; count them.
- A route plotted before AI-Relic started is only known from the file on disk, so read `NavRoute.json` once at watcher start.
- Game updates can clear the route without `NavRouteClear` in rare cases; an empty file wins over stored state.
