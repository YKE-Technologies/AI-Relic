---
id: "90"
title: "Dynamic Cross-Domain Squadron Event Engine: Multi-Module Ops, Waypoint Expeditions & Live App Integration"
status: done
target_version: "v2.1+"
priority: p1
ai_connectivity: none
depends_on:
  - "[[88-squadron-v1-launch-readiness-and-multi-user-polish]]"
  - "[[87-ytec-corporate-roleplay-initiatives-chronicles-and-profile-overhaul]]"
  - "[[89-ytec-discord-relay-galnet-and-ops-dispatch]]"
  - "[[84-galactic-map-rebuild-lifetime-flight-history-and-rte-engine]]"
shipped_modules:
  - "supabase/migrations/0017_event_engine.sql"
  - "src-tauri/src/db/events.rs"
  - "src-tauri/src/commands/events.rs"
  - "src/lib/ipc/events.ts"
  - "src/lib/social/eventEngine.ts"
  - "src/components/social/SquadronEventsHub.tsx"
  - "src/components/social/ActiveEventBanner.tsx"
tags: [plan, events, squadron, mining, engineering, trade, hauling, expedition, bgs, roleplay]
updated: 2027-01-02
---

> **Antigravity Prompt (Copy-Paste Ready):**
> Implement Plan 90 (`plans/backlog/90-dynamic-cross-domain-squadron-event-engine.md`) in AI-Relic (`C:\Users\YTEC\Projects\AI-Relic`) **only after Plan 88 multi-user squadron QA is complete**. Upgrade Plan 87's lightweight `squadron_events` table into a composable, cross-domain Squadron Event Engine (`0017_event_engine.sql` + local SQLite migration) supporting time-windowed lifecycles (`draft -> scheduled -> live -> completed`), multi-domain journal attribution (Hauling, Mining, Engineering, Trade, Expedition Waypoints, BGS/Missions, Roleplay), optional ship/role slot signups linked to Plan 43 Hangar, a quiet shared `<ActiveEventBanner />` inside matching domain pages, Galactic Map Expedition Tracks with automatic `FSDJump` check-ins, automatic Flight Chronicle After-Action Report (AAR) generation, and opt-in Plan 89 Discord announcement/summary hooks. Verify with `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`.

# Plan 90: Dynamic Cross-Domain Squadron Event Engine: Multi-Module Ops, Waypoint Expeditions & Live App Integration

> **Status:** Planned (`v2.1+`, strictly post-Plan 88 squadron rollout)
> **Depends on:** [[88-squadron-v1-launch-readiness-and-multi-user-polish]], [[87-ytec-corporate-roleplay-initiatives-chronicles-and-profile-overhaul]] (and integrates cleanly with [[89-ytec-discord-relay-galnet-and-ops-dispatch]] and [[84-galactic-map-rebuild-lifetime-flight-history-and-rte-engine]])
> **Goal:** Evolve YTEC's basic `squadron_events` RSVP cards into a unified, composable Event Engine that dynamically spans Hauling, Mining, Engineering, Trading, BGS/Missions, Expeditions, and Corporate Roleplay, automatically attributing live Elite Dangerous journal progress inside event windows without cluttering the app or Discord.

---

## 1. Current Codebase Gap & Non-Goals

### Current Gap
- Plan 87 and Plan 88 (`0015_squadron_roleplay.sql`) delivered a solid starter foundation: long-running **Squadron Initiatives** (internal CGs with journal attribution for `colonization`, `missions`, `mining`, and `exploration`) plus simple **Scheduled Squadron Events** (`squadron_events`) with `starts_at`, staging info, and `Going / Tentative / Declined` RSVP counts inside `Squadron -> Initiatives`.
- Today, `squadron_events` are passive calendar entries with five major gaps:
  1. **No active lifecycle or time window:** Events lack `ends_at`, `draft / scheduled / live / completed / cancelled` state transitions, and time-windowed journal attribution.
  2. **Missing domain coverage:** `engineering` (`engineer_craft_events` / material runs) and `trade` (market buy/sell tonnage and profit) have zero automatic attribution in either Initiatives or Events, even though SQLite already stores those journal streams.
  3. **Zero presence inside domain workspaces:** When a Mining Wing, Trade Convoy, Engineering Drive, Hauling Push, or Expedition is actively running, `MiningPage`, `EngineeringBenchTab`, `TradePage`, `HaulingPage`, `MissionsPage`, and `GalacticMapView` show nothing about it.
  4. **No multi-stage structure or wing logistics:** No ordered waypoint tracks for Distant Worlds style expeditions with automatic arrival check-ins, no optional ship/role slot signups (e.g., Haulers, Prospectors, Carrier Support, Repair/Refuel), and no automated After-Action Report (AAR) saved into the Flight Chronicle when an event concludes.
  5. **No structured Discord relay hook:** No clean handoff to Plan 89 for low-noise event launch, `T-30m` reminder, and closing summary embeds.

### Non-Goals
- **Do not implement before Plan 88 squadron testing:** This spec is intentionally parked in `plans/backlog/` so the squadron v1.0 rollout can ship and stabilize first.
- **No bloated MMO raid-calendar UI:** Event creation must stay under 60 seconds using quick domain presets (e.g., "Mining Wing", "Hauling Convoy", "Trade Loop", "Engineering Material Drive", "Waypoint Expedition", "BGS Push", "Corporate Assembly"), with advanced modules collapsed until toggled on.
- **No forced overlays or spam:** `<ActiveEventBanner />` appears only when a matching event is `live` (or within 60 minutes of start) and can be dismissed per session; zero unsolicited popups or mid-event Discord spam.
- **No public telemetry leakage:** Event rosters, staging systems, and progress remain strictly inside YTEC's local SQLite and approved-member Supabase RLS boundary (plus opt-in Plan 89 internal Discord channels).

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home and preserves all existing Plan 87/88 `squadron_events` and `squadron_initiatives` rows via additive idempotent migrations
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only; zero external event boards)
- [ ] Preserves `f64` orbital physics and camera-relative Floating Origin on any Galactic Map Expedition Track overlay
- [ ] Works gracefully in Local-Only Mode (solo practice events, personal expedition tracks, and local AAR chronicles work offline with zero outbound cloud calls)
- [ ] No secrets, tokens, or personal paths committed; strict `is_approved_ytec_member()` / `is_ytec_architect()` RLS on all cloud tables
- [ ] Local Nadir AI Core remains untouched and OFF by default

---

## 3. Core Architecture: Unified Event Core + Composable Domain Modules

Instead of building seven disconnected mini-apps, every Squadron Event shares one **Event Core** and attaches one or more **Composable Domain Modules** (stored as typed JSON `modules_json`, validated in both Rust and TypeScript).

### A. Event Core (Universal Across All Events)
- **Identity & Lifecycle:** `id`, `code` (e.g. `YTEC-EVT-04`), `title`, `brief`, `division` (5 YTEC corporate divisions), `host_cmdr`, optional `co_hosts[]`, `status` (`draft | scheduled | live | completed | cancelled`), `starts_at`, `ends_at` (optional open-ended until host closes), `visibility` (`squadron | public_partner_preview`).
- **Staging & Comms Links:** `staging_system`, `staging_station`, optional `staging_carrier_callsign`, optional linked `initiative_id` (so event totals automatically roll up into a parent Squadron Initiative!), and optional linked `comms_room_id` (1-click jump into `<CommsDrawer />`).
- **Optional Wing Role Slots:** Host may define lightweight role targets (e.g. `Haulers: 4`, `Prospectors: 2`, `Refuel/Repair: 1`, `Carrier Escort: 2`). Pilots RSVP (`going | tentative | declined`), optionally pick a role slot, and optionally attach a ship from their Plan 43 Hangar (`hangar_ships`) so everyone sees the actual wing composition (e.g., `3x Type-9, 1x Cutter, 1x Krait Phantom`).

### B. Composable Domain Modules (Dynamic Multi-Domain Support)
An event can attach **one primary module** or **combine multiple modules** (for example: a *Colony Supply Drive* combining `mining` + `hauling`, or a *Deep-Space Engineering Expedition* combining `expedition` + `engineering`).

| Module ID | Target Configuration (`module_config`) | Automatic Journal Attribution (`[starts_at, ends_at]`) | Domain Tab Integration |
|---|---|---|---|
| **`hauling`** | `target_system`, optional `depot_market_id`, optional `commodities[]`, `goal_tons` | Sums `depot_contributions` matching system/commodity inside the event window | Quiet `<ActiveEventBanner domain="hauling" />` on `HaulingPage.tsx` with live tonnage progress & remaining gap |
| **`mining`** | `target_system`, optional `ring_body`, optional `commodities[]`, `goal_tons` | Sums `mining_yield_events` (`yield_kind = 'refined'`) matching commodity/system inside the event window | Quiet `<ActiveEventBanner domain="mining" />` on `MiningPage.tsx` + refined tonnage counter |
| **`engineering`** | `goal_kind` (`material_drive \| craft_sprint \| unlock_push`), optional `target_engineer`, optional `materials[]`, `goal_count` | Counts `engineer_craft_events` (`EngineerCraft`), `Synthesis`, and journal `MaterialCollected` pickups inside the event window | Quiet `<ActiveEventBanner domain="engineering" />` on `EngineeringBenchTab.tsx` (and `MiningPage.tsx`) |
| **`trade`** | `goal_kind` (`tonnage \| profit_cr \| carrier_order`), optional `commodities[]`, optional `origin_system` / `dest_system`, `goal_amount` | Sums `MarketBuy` / `MarketSell` tonnage and realized net profit from local trade/finance events inside the event window | Quiet `<ActiveEventBanner domain="trade" />` on `TradePage.tsx` with live tons/Cr progress |
| **`expedition`** | Ordered `waypoints[]`: `{ seq, label, system_name, x, y, z, body_name?, carrier_callsign?, arrive_by? }` | Automatically stamps pilot waypoint check-ins when `FSDJump` / `Location` visits a waypoint system inside `[starts_at, ends_at]` (plus manual check-in fallback) | Renders as an interactive **Expedition Track** layer (`expedition-track`) on `GalacticMapView` / Plan 84 Living Atlas showing route legs, waypoint markers, and squadron check-in counts |
| **`bgs_missions`** | `target_factions[]`, `target_systems[]`, `goal_kind` (`missions \| inf_pluses \| cz_bonds`), `goal_amount` | Counts completed `pilot_missions` and `+` influence pushes matching faction/system inside the event window | Quiet `<ActiveEventBanner domain="missions" />` on `MissionsPage.tsx` & `FactionsPage.tsx` |
| **`roleplay`** | `agenda_items[]`, optional `photo_prompt`, optional `dress_code_note` | Captures geotagged F10 `planet_captures` taken in `staging_system` during `[starts_at, ends_at]` for the closing Chronicle | Surfaces on `SquadronPage.tsx` and `DashboardPage.tsx` |

### C. Live Event Attribution & Privacy Discipline
- **Opt-In Participation Boundary:** A pilot's journal events are attributed and pushed to `squadron_event_contributions` **only if** the pilot has RSVP'd `going` (or clicked `Join Live Event`) and is signed into YTEC Cloud (not Local-Only Mode). Zero silent tracking of non-participating pilots.
- **Per-Event Contribution Sync:** Uses the exact same idempotent `(event_id, user_id, module_id)` upsert pattern as `squadron_initiative_contributions` in `0015_squadron_roleplay.sql`, so multi-pilot totals aggregate cleanly without double-counting.

### D. Automatic After-Action Report (AAR) & Discord Integration
- **1-Click Event Wrap-Up (`Conclude Event`):** Transitions `live -> completed`, freezes final participant metrics and waypoint check-ins, and pre-fills a **Flight Chronicle AAR** entry (`entry_kind = 'event_aar'`, linked via `event_id` and optional `initiative_id`) summarizing participants, ships flown, total tonnage/profit/crafts/waypoints, and linked F10 screenshots taken during the op.
- **Plan 89 Discord Relay Hooks (Strictly Anti-Noise):**
  - Max **3 automated touches** over an event's entire life: (1) Initial schedule announcement when published, (2) Optional single `T-30m` staging reminder, (3) Optional closing AAR summary when concluded. Zero mid-event progress spam; live progress stays on the edit-in-place board (`#initiatives-board` or `#ops-board`).

---

## 4. Schema, Backend & IPC Surface

### Local SQLite (`src-tauri/src/db/events.rs`, evolving `chronicle.rs`)
- Additive columns on `squadron_events`:
  - `code TEXT`
  - `status TEXT NOT NULL DEFAULT 'scheduled'` (`draft | scheduled | live | completed | cancelled`)
  - `ends_at TEXT`
  - `staging_carrier TEXT`
  - `comms_room_id TEXT`
  - `modules_json TEXT NOT NULL DEFAULT '[]'`
  - `role_slots_json TEXT NOT NULL DEFAULT '[]'`
  - `waypoints_json TEXT NOT NULL DEFAULT '[]'`
  - `discord_notify INTEGER NOT NULL DEFAULT 0`
  - `aar_log_id TEXT`
  - `updated_at TEXT`
- New local tables:
  - `squadron_event_signups (event_id, user_id, cmdr_name, rsvp_status, role_slot, ship_name, updated_at, PRIMARY KEY (event_id, user_id))`
  - `squadron_event_contributions (event_id, user_id, module_id, cmdr_name, amount, unit, detail_json, updated_at, PRIMARY KEY (event_id, user_id, module_id))`
  - `squadron_event_checkins (event_id, user_id, waypoint_seq, cmdr_name, checked_in_at, source, PRIMARY KEY (event_id, user_id, waypoint_seq))`
  - `pilot_material_events` / trade summary index (lightweight local journal hook if `MaterialCollected` or `MarketBuy`/`MarketSell` totals are not yet indexed by timestamp for `engineering` and `trade` attribution).

### Supabase Migration (`supabase/migrations/0017_event_engine.sql`)
- Additive `ALTER TABLE public.squadron_events` for the new core columns (`code`, `status`, `ends_at`, `staging_carrier`, `comms_room_id`, `modules_json`, `role_slots_json`, `waypoints_json`, `aar_log_id`).
- Extend `public.squadron_event_rsvps` with optional `role_slot text`, `ship_name text`.
- New tables with strict `is_approved_ytec_member()` RLS (read for approved members, write restricted to `(select auth.uid()) = user_id` for own contributions/check-ins, host or `is_ytec_architect()` for event lifecycle transitions):
  - `public.squadron_event_contributions`
  - `public.squadron_event_checkins`

### Tauri Commands (`src-tauri/src/commands.rs`, `src/lib/ipc.ts`)
- `list_squadron_events_full(status_filter?, domain_filter?)` -> returns hydrated events with computed local + remote module progress, signups, role counts, and waypoint check-in tallies.
- `upsert_squadron_event_full(input)` -> create/edit event core + modules + role slots + waypoints.
- `set_squadron_event_status(event_id, status)` -> lifecycle transition (`scheduled -> live -> completed / cancelled`), optionally generating a draft Flight Chronicle AAR.
- `set_squadron_event_signup(event_id, rsvp_status, role_slot?, ship_name?)` -> RSVP + role slot + Hangar ship attachment.
- `record_expedition_checkin(event_id, waypoint_seq, source)` -> auto-triggered from journal `FSDJump`/`Location` or manual fallback.
- `sync_squadron_events_cloud()` -> pulls/pushes events, signups, contributions, and check-ins cleanly via `ytec_client.rs` (blocked in Local-Only Mode).
- Also closes the Plan 87 gap in `chronicle.rs`: adds real `trade` and `engineering` journal attribution to `compute_auto_progress()` so **both** Squadron Initiatives and Dynamic Events support all domains consistently.

### UI Surfaces (`src/components/`)
- **`SquadronPage.tsx`:** Promote **Events** to its own clean sub-tab (`Initiatives | Events | Chronicle | Charter | Contributions`) so events are no longer tucked underneath Initiatives.
- **`src/components/social/SquadronEventsHub.tsx`:**
  - Quick-create preset strip (`Hauling Convoy`, `Mining Wing`, `Engineering Drive`, `Trade Run`, `Expedition`, `BGS Op`, `Corporate Assembly`) + multi-module composer.
  - Active / Upcoming / Completed filter tabs, role-slot signup pills (with 1-click Hangar ship selector), live module progress bars (`MagnitudeBarRow`), waypoint check-in ladder for expeditions, and 1-click `Conclude & Draft AAR`.
- **`src/components/social/ActiveEventBanner.tsx`:**
  - Slim, single-row contextual cockpit strip rendered at the top of `HaulingPage`, `MiningPage`, `EngineeringBenchTab`, `TradePage`, `MissionsPage`, `FactionsPage`, and `GalacticMapView` **only** when a matching event is `live` (or starting within 60 minutes). Shows event title, live objective readout, `Join / Joined` toggle, and 1-click jump to event details or `<CommsDrawer />`.
- **Galactic Map Layer (`src/lib/galaxy/expeditionTrackLayer.ts`):**
  - Registers `expedition-track` inside the existing `GalacticLayer` registry so any active/selected Expedition plots its ordered waypoints and legs cleanly on the Galactic Map (and Plan 84 Living Atlas).

---

## 5. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M90.1 — Multi-Domain Attribution Core & Schema (`0017` + SQLite)** | Upgrade `squadron_events` schema in SQLite and `0017_event_engine.sql`; add `trade` + `engineering` attribution to `chronicle.rs` and build time-windowed multi-module attribution engine in `db/events.rs`. | Rust unit tests verify deterministic attribution across all 7 module kinds (`hauling`, `mining`, `engineering`, `trade`, `expedition`, `bgs_missions`, `roleplay`), strict `[starts_at, ends_at]` window filtering, and zero attribution for non-RSVP pilots; `supabase_mcp:get_advisors` returns 0 warnings on `0017`. |
| **M90.2 — Squadron Events Hub & Role-Slot Signups** | Add dedicated `Events` sub-tab on `SquadronPage.tsx`, quick preset composer, Hangar-linked ship/role slot signups, and lifecycle transitions (`scheduled -> live -> completed`). | Vitest suite verifies preset module generation, role-slot capacity math, and lifecycle state guards; Local-Only Mode runs cleanly offline. |
| **M90.3 — Cross-Domain `<ActiveEventBanner />` Integration** | Wire shared `<ActiveEventBanner />` into `HaulingPage`, `MiningPage`, `EngineeringBenchTab`, `TradePage`, `MissionsPage`, and `FactionsPage` plus Dashboard live-event badge. | Verify banner stays completely hidden when no event matches, appears cleanly when an event is `live` or within 60 min, and passes Plan 74 / M85.1 semantic token audit (`uiTokenAudit.test.ts`). |
| **M90.4 — Expedition Waypoints & Galactic Map Track Layer** | Add ordered waypoint editor, automatic `FSDJump`/`Location` arrival check-ins, and `expedition-track` `GalacticLayer` rendering in `GalacticMapView` (compatible with Plan 84). | Unit tests verify waypoint check-in deduplication and `f64` coordinate plotting; Galactic Map toggles `expedition-track` without regressing existing layers. |
| **M90.5 — Automatic Chronicle AAR & Plan 89 Discord Hooks** | Implement `Conclude & Draft AAR` generating a structured `flight_log_entries` record with metrics + F10 screenshots, plus optional Plan 89 Discord announcement / `T-30m` / closing summary triggers. | Verify AAR markdown aggregation across multiple modules and verify Plan 89 hooks obey anti-noise caps and Local-Only Mode isolation; full `cargo test --jobs 4`, `tsc --noEmit`, `vitest run` pass. |

---

## 6. Risks & Edge Cases

- **Double Counting Between Event & Parent Initiative:** When an event links to an `initiative_id`, the Initiative already reads local journal tables directly; do not add `event_contributions` on top of `auto_progress` for the same local pilot (only display the event as a contributing sub-op or union distinct remote pilots cleanly).
- **Timezone Confusion Across International Squadron Members:** Store all `starts_at` / `ends_at` in UTC RFC 3339, display both **in-game UTC (Galactic Standard Time)** and the commander's local timezone side-by-side (`19:00 UTC · 3:00 PM EDT`), and show a live countdown.
- **Unclosed Events Drifting Forever:** Add a soft auto-finish prompt (or automatic transition to `completed` once `now > ends_at`) so forgotten events do not leave stale `<ActiveEventBanner />` strips pinned across tabs days later.
- **Journal Gaps for `MaterialCollected` / `MarketSell`:** Confirm during `M90.1` whether `MaterialCollected` and `MarketBuy`/`MarketSell` timestamps are already stored in SQLite (`pilot_finance_events` / `mining_yield_events`); if not, add a minimal bounded local log table rather than rescanning full journal history on every UI refresh.

---

## 7. Open Decisions Before Implementation

1. **Who Can Launch Events:** Should any approved YTEC member be able to host a scheduled Squadron Event (e.g. an impromptu Mining Wing or Trade Convoy) while only Architects/Officers can pin official Corporate Events or trigger Discord broadcasts, or should all event creation be Officer/Architect-only?
2. **Expedition Check-In Strictness:** Should waypoint check-ins trigger automatically on any `FSDJump` / `Location` into the waypoint system during the expedition window, or also allow optional `body_name` surface/orbit verification for planetary meetup waypoints?

---

> **Detailed Follow-Up Prompt (For Execution Session — Post-Plan 88 Rollout):**
> Read `AGENTS.md`, `plans/backlog/90-dynamic-cross-domain-squadron-event-engine.md`, `src-tauri/src/db/chronicle.rs`, `supabase/migrations/0015_squadron_roleplay.sql`, `src/components/social/SquadronInitiativesPanel.tsx`, and `src/components/social/SquadronPage.tsx`. Implement M90.1 through M90.5 cleanly: (1) add `0017_event_engine.sql` + SQLite schema upgrades + multi-domain time-windowed journal attribution (`hauling`, `mining`, `engineering`, `trade`, `expedition`, `bgs_missions`, `roleplay`), (2) build `SquadronEventsHub.tsx` as a dedicated `Events` tab in `SquadronPage.tsx` with quick domain presets, optional Hangar-linked wing role slots, and lifecycle controls, (3) wire the quiet `<ActiveEventBanner />` across matching domain tabs, (4) register the `expedition-track` layer on the Galactic Map with automatic `FSDJump` waypoint check-ins, and (5) wire 1-click Chronicle AAR generation and opt-in Plan 89 Discord hooks. Verify with `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `supabase_mcp:get_advisors`.
