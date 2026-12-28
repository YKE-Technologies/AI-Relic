---
id: "26"
title: "Nadir Live Flight Context: Pilot Location, Ship, Cargo Hold & Nav-Panel Destination"
status: planned
target_version: "v1.6"
priority: p1
ai_connectivity: core
identity: Grok
depends_on:
  - "[[10-live-ship-telemetry-tracking]]"
  - "[[24-audit-multi-system-isolation-and-region-sync]]"
shipped_modules: []
tags: [plan, grok, nadir, ai-toolset, telemetry, in-game]
updated: 2026-12-27
---

# Plan 26: Nadir Live Flight Context — Pilot Location, Ship, Cargo Hold & Nav-Panel Destination

> **Status:** Planned (`v1.6`)
> **Identity:** Grok
> **Depends on:** [[10-live-ship-telemetry-tracking]], [[24-audit-multi-system-isolation-and-region-sync]]
> **Goal:** Let Nadir answer in-flight questions like "where am I headed?", "what am I carrying?", and "what does my target still need?" by feeding it the commander's live ship state.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:** The context sent to Nadir describes the colony, not the commander.
  - `formatAppContextForNadir` (`src/lib/telemetry/appContext.ts`) sends only UI state: view, layer, selected body, depot/carrier/plan counts, Galactic UTC.
  - `compactContext` (`RelicChatPage.tsx`, `compactContext` memo) adds BGS factions, active depot count, top net shortages, carriers in HIP 88323, planned slots, and layer.
  - Neither includes `snapshot.pilot` (`currentSystem`, `currentBodyName`, `docked`, `dockedStation`, `shipName`, `shipType`, `cargo`, `cargoCount`; `src/lib/types.ts:220-235`) nor `liveTelemetry.selfAnchor` (`mode`, `destName`, `originStationName`, `latLonAlt`; `src-tauri/src/journal/status.rs:38-60`), even though both are already in the Zustand store.
  - `aggregateActiveDepots` (`src/lib/trailblazers/planner.ts:822`) computes `inShipCargo` per commodity but `netDeficit` only subtracts carrier stock, and the Relic tools never mention what is already in the hold.
  - The context block is always labeled `[HIP_88323_STATE]` (`ai_core/mod.rs`, `query_running_sidecar`), even when another managed system is active.
  - Example: while flying toward `SHORE REFINERY` (`HIP 88323 A 2 A`), Nadir cannot tell that this is the locked destination.
- **Sequencing:** Runs after Plan 25 in Stage 12 Nadir core. **Prompt-edit sequencing:** `NADIR_SYSTEM_PROMPT` is edited by Plans 25, 26, 28, and 32; land those edits in the order `25 → 26 → 28 → 32`, and rebase onto whatever the earlier plans already changed rather than reverting it.
- **Single source of truth:** Derive flight status (location, dock state, mode, destination, hold) and the hold-versus-destination-depot overlap from `src/lib/telemetry/flightStatus.ts` (`deriveFlightStatus` + hold-to-depot match helper, [[31-ingame-glanceable-flight-hauling-status-strip]]). Do not write duplicate derivation or depot-match logic in `appContext.ts` or `RelicChatPage.tsx`; format the `[FLIGHT]` block from that helper's view model.
- **Non-Goals:** Changing telemetry capture itself, and the HIP 88323-only destination gating in `status.rs:204-218` (tracked by Plan 24's multi-system telemetry work).

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only (no shell, filesystem writes, or unconfirmed external writes)
- [ ] **Zero-AI Mode ([[35-shell-nadir-ambient-weave-and-zero-ai-mode]], `M35.1`):** Any new AI UI element introduced by this plan renders inside `<AiGate>` (Plan 35 `M35.1`); when Nadir is OFF, zero AI DOM elements, zero `llama-server` / voice processes, and zero model downloads occur.

---

## 3. Architecture, Schema & IPC Surface

- **Local SQLite (`src-tauri/src/db/`):** No schema change; read existing pilot and telemetry state.
- **Supabase Migration (`supabase/migrations/`):** None. Live flight context stays local and is never synced.
- **Tauri Commands (`commands.rs` / `ipc.ts`):** Label the state block with the active system name (e.g. `[<SYSTEM>_STATE]`) instead of the hardcoded `[HIP_88323_STATE]`, and update the system prompt's grounding list accordingly.
- **UI Surfaces (`src/lib/telemetry/appContext.ts`, `src/components/relic/RelicChatPage.tsx`):**
  - Add a compact `[FLIGHT]` line: `Ship=<shipName> (<shipType>) | System=<currentSystem> | Body=<currentBodyName> | Docked=<station|no> | Mode=<mode> | Destination=<destName> | Hold=<cargoCount>/<capacity> t`.
  - Add the top hold contents (e.g. up to 6 commodities) and, when the destination matches a known depot/station, that depot's top remaining commodities with the amount already in the hold.
  - Keep the whole addition under a small fixed character budget so the 4096-token context is not crowded out.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M26.1** | `[FLIGHT]` block from `snapshot.pilot` + `liveTelemetry.selfAnchor` | Vitest for the formatter: docked, supercruise with destination, and no-telemetry cases. |
| **M26.2** | Hold contents vs destination depot remaining; dynamic state label | Vitest: destination "Shore Refinery" resolves to its depot and shows hold overlap; Rust test that the label follows the active system. |
| **M26.3** | Verify in-game | With the game running, ask Nadir "where am I going and what should I bring?"; answer names the live destination. `cargo test`, `npm.cmd run test`, `npm.cmd run build` green. |

---

## 5. Risks & Edge Cases

- **Stale telemetry:** If `Status.json` stops updating, include the anchor's `updatedAt` age and say "last known" rather than presenting stale data as live.
- **Privacy:** Flight context is for the local Nadir only; do not add it to cloud presence payloads.
- **Destination names:** Station destinations (e.g. `SHORE REFINERY`) may not resolve to a body ID; match against `snapshot.stations`/`depots` by name as a fallback.
