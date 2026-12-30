---
id: 87
title: "YKE Technologies Corporate Roleplay, Squadron Initiatives, Flight Chronicles & Profile/Roster Overhaul"
status: completed
target_version: v1.9
priority: P1
ai_connectivity: None
depends_on: [78, 80, 85, 86]
shipped_modules:
  - src-tauri/src/db/chronicle.rs
  - src-tauri/src/db/mod.rs
  - src-tauri/src/commands.rs
  - src-tauri/src/lib.rs
  - src/lib/social/corporateDivisions.ts
  - src/lib/social/devSquadronPreview.ts
  - src/components/social/SquadronInitiativesPanel.tsx
  - src/components/social/FlightChroniclePanel.tsx
  - src/components/social/CommanderDossierView.tsx
  - src/components/social/SquadronRosterBoard.tsx
  - src/components/social/ProfileRosterPage.tsx
  - src/components/social/SquadronPage.tsx
  - src/components/dashboard/DashboardPage.tsx
  - src/components/shell/NavRail.tsx
tags: [plan, social, roleplay, squadron, profile, roster, flight-logs, ux]
updated: 2026-12-30
---

> **Antigravity Prompt:** Implement Plan 87 (`plans/backlog/87-ytec-corporate-roleplay-initiatives-chronicles-and-profile-overhaul.md`): (M87.1) Add local-first SQLite tables `squadron_initiatives`, `flight_log_entries`, and `squadron_events` in `src-tauri/src/db/chronicle.rs` with automatic journal attribution (depot hauling, completed missions, mining yields, explored systems) and Tauri IPC commands; (M87.2) Refactor `SquadronPage.tsx` into 4 focused sub-tabs (`Initiatives`, `Chronicle`, `Charter`, `Corp Ledger`) with YTEC Corporate Divisions (*Peace is Paramount*), 4-tier Squadron Initiatives, Commander Flight Logs & Stories composer (`.relic-prose`, F10 screenshot links, initiative tie-ins), and Squadron Events with RSVP, plus Dashboard Active Mandate card and quiet NavRail initiative count badge; (M87.3) Overhaul Profile & Roster by decomposing `ProfileRosterPage.tsx` into `CommanderDossierView.tsx` (executive dossier hero, flagship telemetry, division/rank/recognitions shelf, streamlined tabs) and `SquadronRosterBoard.tsx` (expanded-by-default pilot telemetry cards, division filter, solo-graceful readiness panel); (M87.4) Add a dev-only Simulated Squadron Wing preview toggle (`IS_DEV_BRIDGE_BUILD`) so multi-pilot Roster/Presence states can be verified solo without polluting main release builds. Run `npx.cmd tsc --noEmit` and unit tests.

# Plan 87: YKE Technologies Corporate Roleplay, Squadron Initiatives, Flight Chronicles & Profile/Roster Overhaul

## Objective & Motivation

1. **Make YKE Technologies Visible in Day-to-Day Play (M87.1 & M87.2):** Elevate Plan 78's buried corporate objectives into first-class **Squadron Initiatives** (internal YTEC / Xenological Protection Agency Community Goals) with 4-tier milestones, narrative briefings, corporate division sponsorship, and automatic local journal attribution from hauling, missions, mining, and exploration, surfaced directly on Squadron, Dashboard, and the NavRail.
2. **Commander Flight Logs, Shared Stories & Squadron Events (M87.1 & M87.2):** Give pilots a dedicated **Flight Log & YTEC Chronicle** where they author timestamped operational dispatches, roleplay stories, and expedition logs tied to systems, ships, F10 gallery captures, and active initiatives, alongside a Squadron Events schedule with RSVP states.
3. **Profile & Roster Visual Overhaul (M87.3):** Replace the monolithic 1,542-line `ProfileRosterPage.tsx` with a sharp **YTEC Commander Dossier** (executive header, division badge, flagship readout, service recognitions shelf, toggleable edit drawer) and a **Squadron Roster Board** with expanded-by-default telemetry cards, live presence, division filters, and a balanced solo/small-crew layout.
4. **Solo-Testable Multi-Pilot Verification (M87.4):** Provide a dev/lab-only simulated wing preview (`IS_DEV_BRIDGE_BUILD`) on the Roster Board so multi-pilot layout, division filters, shift clocks, and presence badges can be verified solo while remaining 100% excluded from main release builds.

## Milestones

### M87.1: Local-First SQLite Backend (`src-tauri/src/db/chronicle.rs`)
- Create `squadron_initiatives`, `flight_log_entries`, and `squadron_events` tables in `ensure_chronicle_schema(conn)`.
- Compute live `auto_progress` on initiatives from `depot_contributions`, `pilot_missions`, `mining_yield_events`, and `visited_systems` inside `[starts_at, ends_at]`.
- Seed 2 editable/deletable starter YTEC directives (`YTEC-INIT-01` Two-Light Accord HIP 88323 Industrial Backbone; `YTEC-INIT-02` Xenological Protection Mandate HIP 88536 Sector Support) when the table is empty.
- Expose Tauri IPC commands (`get_squadron_roleplay_bundle`, `upsert_squadron_initiative`, `delete_squadron_initiative`, `create_flight_log_entry`, `update_flight_log_entry`, `delete_flight_log_entry`, `upsert_squadron_event`, `set_squadron_event_rsvp`, `delete_squadron_event`).

### M87.2: YTEC Corporate Divisions, Initiatives, Flight Chronicles & Cohesion Surfaces
- Add `src/lib/social/corporateDivisions.ts` defining canonical YKE Technologies divisions (*Peace is Paramount*): `trailblazers`, `astrometry`, `xenological`, `treasury`, `directorate`, plus pure 4-tier initiative progress math (`computeInitiativeTier`).
- Create `src/components/social/SquadronInitiativesPanel.tsx` and `src/components/social/FlightChroniclePanel.tsx`.
- Refactor `src/components/social/SquadronPage.tsx` into 4 clean bridge-registered sub-tabs: `initiatives` | `chronicle` | `charter` | `contributions`.
- Surface active Squadron Initiatives on `DashboardPage.tsx` (compact Active YTEC Mandate panel) and `NavRail.tsx` (quiet active-initiative count badge on `Squadron`).

### M87.3: Profile Dossier & Squadron Roster Overhaul
- Create `src/components/social/CommanderDossierView.tsx` (executive dossier hero, flagship telemetry, division/rank/recognitions shelf, pinned flight log highlights, streamlined tabs with edit drawer instead of an exposed settings form).
- Create `src/components/social/SquadronRosterBoard.tsx` (expanded-by-default pilot telemetry cards with live presence, division filters, shift clocks, `MagnitudeBarRow` contribution meter, and solo-balanced Squadron Readiness panel).
- Keep `src/components/social/ProfileRosterPage.tsx` as a clean compatibility router preserving `mode="my_profile" | "roster"` and all Plan 53 Control Bridge sub-tab contracts.

### M87.4: Dev-Only Multi-Pilot Preview Harness
- Create `src/lib/social/devSquadronPreview.ts` (strictly gated behind `IS_DEV_BRIDGE_BUILD`) supplying simulated YTEC wing profiles and presence anchors so Roster Board & division filtering can be verified solo in dev/lab builds with zero impact on main releases.

## Verification Plan
- `npx.cmd tsc --noEmit` exits `0`.
- Unit tests (`src/lib/social/__tests__/plan87RoleplayAndRoster.test.ts`, `controlBridge.test.ts`, `uiTokenAudit.test.ts`) verify division metadata, 4-tier initiative calculations, `squadron` sub-tab bridge routing, and dev-only preview isolation.
- Rust unit tests in `src-tauri/src/db/chronicle.rs` verify schema creation, starter directive seeding, journal auto-attribution math, flight log CRUD, and event RSVP updates.

---

> **Follow-Up Prompt:** Verify Plan 87 by running `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`. Perform a visual pass over `squadron` (all 4 sub-tabs), `profile`, `roster` (including dev wing preview), and `dashboard` via `scripts/relic-ctl.ps1`. Write `plans/review/87-review.md` and promote Plan 87 to `plans/completed/`.
