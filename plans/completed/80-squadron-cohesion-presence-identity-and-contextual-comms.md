---
id: "80"
title: "Squadron Cohesion Spine: Multi-System Presence, Universal Identity & Contextual Comms"
status: completed
target_version: "v1.7"
priority: p1
ai_connectivity: low
depends_on:
  - "[[08-social-encrypted-comms]]"
  - "[[10-live-ship-telemetry-tracking]]"
  - "[[13-social-e2ee-realtime-voip]]"
  - "[[76-dedicated-missions-tab]]"
  - "[[78-unified-corporation-contribution-rewards-promotions]]"
  - "[[79-galactic-map-navigation-routes-and-journal-layers]]"
shipped_modules:
  - "src-tauri/src/journal/wing.rs"
  - "src/lib/social/presenceIndex.ts"
  - "src/lib/missions/wmmReadiness.ts"
  - "src/components/social/CommanderChip.tsx"
  - "src/components/social/CommsDrawer.tsx"
tags: [plan, social, squadron, presence, identity, comms, wing, wmm, galaxy-map]
updated: 2026-12-30
---

# Plan 80: Squadron Cohesion Spine: Multi-System Presence, Universal Identity & Contextual Comms

> **Antigravity Prompt:**
> Implement Plan 80 (`plans/backlog/80-squadron-cohesion-presence-identity-and-contextual-comms.md`): weave the existing YTEC account, presence, and E2EE comms architecture across the operational app so squadron coordination is no longer isolated inside the Social Hub. Add local journal wing auto-detection (`WingJoin`/`WingAdd`/`WingLeave`/`WingInvite`), a pure squadron presence & roster index (`src/lib/social/presenceIndex.ts`), a Wing Mining Mission (WMM) share-readiness calculator (`src/lib/missions/wmmReadiness.ts`), a reusable `<CommanderChip />` with live presence & 1-click locate/DM actions, a global `<CommsDrawer />` slide-over (outside `<AiGate>`, respecting Local-Only Mode) for object-bound `depot:*`, `channel:*`, and E2EE `dm:*` threads, live squadron pilot beacons on the universal Galactic Map (`<GalaxyMapCanvas />`), and operational cohesion strips across TitleBar, FlightStatusStrip, Construction → Hauling, Missions, Carriers, and Factions. Zero new Supabase migrations required (`0013` stays untouched). Verify with Rust + Vitest tests and Plan 74 UI token compliance.

> **Status:** In Progress (`v1.7`)
> **Depends on:** Plans `08`, `10`, `13`, `76`, `78`, `79`
> **Goal:** Make YKE Technologies' account, presence, and E2EE comms layers connective across the entire workspace (Galactic Map, Hauling, Missions, Carriers, Factions, TitleBar, and Flight Status Strip) with zero new Supabase migrations and strict opt-in privacy.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:** Account profiles (`ytec_members` / `snapshot.roster`), live pilot presence (`hip88323_pilot_presence` / `liveTelemetry.remoteAnchors`, which already carries `system_address`), and E2EE comms (`hip88323_comms_messages`, which already supports `channel:*`, `depot:*`, and `dm:*` rooms) are siloed inside Social Hub tabs (`CommsPage`, `ProfileRosterPage`, `SquadronPage`). Pilots flying, hauling, managing carriers, stacking Wing Mining Missions, or scanning the Galactic Map cannot see where squadron mates are operating, cannot click a pilot's name to locate or message them in place, and cannot open a depot or system comms thread without leaving their current workspace. In-game journal wing events (`WingJoin`, `WingAdd`, `WingLeave`, `WingInvite`) are also currently ignored.
- **Non-Goals:**
  - No new Supabase migrations (reuses existing `hip88323_pilot_presence`, `hip88323_comms_messages`, and `ytec_members` tables; `0013_npc_encounters.sql` stays permanently on hold).
  - No unsolicited outbound telemetry or automatic broadcasting when Local-Only Mode or privacy `off` is set.
  - No replacement of `CommsPage.tsx` (the full Forums/Comms tab remains the master inbox and Voice Wing hub).

---

## 2. Guardrails Check

- [x] Preserves HIP 88323 (`560182888811`) as Primary Home
- [x] Zero outbound public telemetry; strictly respects Local-Only Mode and existing telemetry privacy modes (`off` / `docked_only` / `live_telemetry`)
- [x] Preserves `f64` orbital physics & zero hallucinated stars on Galactic Map (squadron presence pins attach strictly to real `managed_systems` / `visited_systems` coordinates)
- [x] Zero secrets, tokens, or personal paths committed
- [x] Completely outside `<AiGate>` (works 100% in Zero-AI Mode) and leaves Nadir's 10-tool charter untouched
- [x] Zero raw Tailwind arbitrary hex classes or arbitrary `text-[Npx]` classes (Plan 74 compliant)

---

## 3. Architecture, Schema & IPC Surface

- **Rust Journal Wing Parser (`src-tauri/src/journal/wing.rs`, `parser.rs`, `status.rs`):**
  - Handles `WingJoin` (`Others`), `WingAdd` (`Name`), `WingLeave`, and `WingInvite` (`Name`) on live dispatch (local-only, persisted in `app_settings` key `pilot_active_wing_json`, cleared on `Shutdown`/`WingLeave`).
  - Surfaces `active_wing: Option<ActiveWingState>` inside `LiveTelemetrySnapshot` (`activeWing` in TypeScript).
- **Pure Frontend Libraries (`src/lib/social/presenceIndex.ts`, `src/lib/missions/wmmReadiness.ts`):**
  - `presenceIndex.ts`: cross-indexes `snapshot.roster`, `liveTelemetry.remoteAnchors`, `managedSystems`, and `liveTelemetry.activeWing` by `userId`, normalized `cmdrName`, and `systemAddress`; computes online status, active system name, ship, mode, local shift clock (from member `timezone`), and per-system squadron presence lists.
  - `wmmReadiness.ts`: implements the verified Wing Mining Mission rules from `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md` (buyable WMM set: Gold, Silver, Bertrandite, Indite, Gallite, Rutile, Coltan; flags Bromellite, Indium, and short-expiry Source-and-Return traps; computes stack progress out of 20, shareable reward total, projected 4-CMDR wing share payout, and formatted Comms Share Card).
- **Global Store & Shell (`src/store/appStore.ts`, `src/App.tsx`, `TitleBar.tsx`, `FlightStatusStrip.tsx`):**
  - `commsDrawer` state in `appStore.ts` (`openCommsDrawer({ roomId, roomKind, peerId?, title?, subtitle?, draft? })`, `closeCommsDrawer()`).
  - Global `<CommsDrawer />` slide-over mounted in `App.tsx` outside `<AiGate>`, backed by existing `listCommsMessages`, `sendChannelMessage`, `sendEncryptedDm`, and `commsRealtimeNonce`, with tactical ack pills (`COPY`, `EN ROUTE`, `DONE`) and 1-click jump to full Comms tab.
  - `<CommanderChip />` reusable identity pill + live popover (`Locate on Galaxy Map`, `Quick DM`, `Full Comms`, `Roster`).
  - `TitleBar` online squadron pill + quick Comms Drawer trigger (with unread badge); `FlightStatusStrip` Active Wing pill cross-referenced against squadron roster.
- **Operational Workspace Integrations:**
  - **Galactic Map & `<GalaxyMapCard />`:** Live `squadron` layer plotting opted-in `remoteAnchors` onto real system coordinates with pulsing emerald callsign markers, plus `<CommanderChip />` list & **System Comms** button in the Selected System inspector.
  - **Construction → Hauling (`HaulingTab.tsx`):** Live "Squadron in System" `<CommanderChip />` bar, clickable `<CommanderChip />` on hauler claims, and a **Depot Comms** button on every active depot card that opens `depot:<marketId>` in `<CommsDrawer />`.
  - **Missions (`MissionsPage.tsx`):** Compact **WMM Wing-Share Readiness** card with stack count, trap warnings, projected 4-CMDR share value, and 1-click **Share to #hauling-dispatch** / **Open Dispatch Drawer**.
  - **Carriers (`CarrierStagingPage.tsx`):** Live squadron-in-system strip, `<CommanderChip />` on carrier owners, and 1-click **Post Boarding / Loading Call** into `#carrier-traffic` via `<CommsDrawer />`.
  - **Factions (`FactionsPage.tsx`):** Live squadron-in-system `<CommanderChip />` strip and **Open Ops Comms** trigger.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M80.1** | Rust local journal wing parser (`wing.rs` + `parser.rs` + `status.rs`) | `cargo test` unit test covering `WingJoin`, `WingAdd`, `WingLeave`, `WingInvite`, and `Shutdown` reset |
| **M80.2** | `presenceIndex.ts` + `wmmReadiness.ts` pure libs | Vitest suite (`plan80SquadronCohesion.test.ts`) verifying roster/anchor/wing joins, per-system presence counts, WMM buyable vs trap detection, and 4-CMDR share math |
| **M80.3** | `appStore` Comms Drawer state + `<CommanderChip />` + `<CommsDrawer />` + `App.tsx` / `TitleBar` / `FlightStatusStrip` | Drawer opens for `channel:*`, `depot:*`, and `dm:*` from any page without unmounting the active view; clean offline guard in Local-Only Mode |
| **M80.4** | Operational cohesion weave across Galactic Map, Hauling, Missions, Carriers, and Factions | Live squadron pilots render on Galaxy Map nodes by real `systemAddress`; Depot Comms, WMM Share, and Carrier Boarding Calls flow into `<CommsDrawer />` |

---

## 5. Risks & Edge Cases

- **Stale presence anchors:** `fetch_pilot_presence` already applies a 5-minute cutoff; `presenceIndex.ts` also checks `updatedAt` defensively so stale anchors degrade gracefully to offline.
- **Local-Only Mode & Zero-AI Mode:** `<CommsDrawer />` renders outside `<AiGate>` and checks `authStatus.localOnlyMode` / `!authStatus.signedIn`, showing a clear local-only notice instead of throwing network errors.
- **Plan 74 Token Audit:** All new UI classes use semantic tokens (`bg-surface-*`, `border-hairline`, `text-ink*`, `text-accent*`, `text-status-*`, `text-micro`/`text-caption`/`text-xs`).

---

## Follow-Up Prompt

> Review Plan 80's implementation against all guardrails, run `cargo check --all-targets --jobs 2`, `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run --maxWorkers=2` once Elite Dangerous is closed, write `plans/review/80-review.md`, and promote Plan 80 to `plans/completed/`.
