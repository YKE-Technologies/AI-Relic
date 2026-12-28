---
id: "49"
title: "Live Cockpit & Incident Log: Pips, Legal State, Balance & Heat, Shield, Hull and Docking Incidents"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[10-live-ship-telemetry-tracking]]"
  - "[[31-ingame-glanceable-flight-hauling-status-strip]]"
shipped_modules: []
tags: [plan, grok, journal, status-json, cockpit, telemetry, incidents]
updated: 2026-12-28
---

# Plan 49: Live Cockpit & Incident Log

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source or schema has been changed.
> **Priority order:** 8 of 8 in the journal-audit batch (Plans 42–49).
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.8.
> **Goal:** Show a fuller live cockpit readout (pip distribution, fire group, GUI focus, legal state, credit balance, cargo) and keep a small incident log of heat warnings, shield drops, hull hits, attacks and denied dockings.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** approved the journal-audit ideas in listed order. Eighth: Live Cockpit & Incident Log.

**In scope**
- Read the `Status.json` fields that are skipped today: `Pips`, `FireGroup`, `GuiFocus`, `LegalState`, `Balance`, `Cargo`.
- Parse incident events: `HeatWarning`, `HeatDamage`, `ShieldState`, `HullDamage`, `UnderAttack`, `SystemsShutdown`, `DockingDenied`, plus `Died` and `Resurrect`.
- Add cockpit values to the live telemetry strip and an incident feed.

**Out of scope**
- Alerts that play sounds or interrupt play (possible later through the notification system).
- Combat analytics.
- Publishing cockpit state to other commanders.

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count | Fields / notes | Today |
|---|---|---|---|
| `Status.json` unread fields | live | `Pips` `[2,8,2]`, `FireGroup`, `GuiFocus`, `LegalState` `Clean`, `Balance` `145,988,673`, `Cargo` | Not read |
| `HeatWarning` | 46 | none | Ignored |
| `HeatDamage` | 2 | none | Ignored |
| `ShieldState` | 13 | `ShieldsUp` | Ignored |
| `HullDamage` | 9 | `Health`, `PlayerPilot`, `Fighter` | Ignored |
| `UnderAttack` | 20 | `Target` | Ignored |
| `SystemsShutdown` | 1 | none | Ignored |
| `DockingDenied` | 143 | `Reason`, `StationName`, `StationType`, `MarketID`; 133 Distance, 7 Offences, 2 NoSpace, 1 Hostile | Ignored |
| `FuelScoop` / `ReservoirReplenished` | 139 / 793 | scoop totals | Ignored; optional context only |
| `Died` / `Resurrect` | 1 / 1 | `KillerShip` `outpost_weaponsplatform_depot`; rebuy 2,902,999 | Ignored |

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- `status.rs` `ingest_status_json` (line ~147) reads flags, fuel, surface position and managed-colony `Destination`. It does not read `Pips`, `FireGroup`, `GuiFocus`, `LegalState`, `Balance` or `Cargo`.
- `mod.rs` already handles `Status.json` on a fast path throttled to about 2 Hz and emits `telemetry://updated` with `LiveTelemetrySnapshot`.
- `parser.rs` has no arms for the incident events.
- UI: `src/components/shell/FlightStatusStrip.tsx` reads `liveTelemetry` from the store.

---

## 2. Scope Guardrails

- **Zero-AI Mode:** deterministic; optional Nadir incident summary only inside `<AiGate>`.
- **Local-Only Mode:** local only; no outbound sync.
- **Directory layout:** extend `status.rs` and `parser.rs`; one new `src-tauri/src/db/incidents.rs`; incident feed as a small component near the strip or Dashboard.
- **Performance:** live values stay in memory on the existing telemetry path; no DB writes for pips or balance changes.

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 Rust live telemetry
- `status.rs`: add optional `pips: [u8; 3]`, `fire_group`, `gui_focus`, `legal_state`, `balance`, `cargo` to `LiveTelemetrySnapshot`. Confirm the `Pips` scale against a live `Status.json` during implementation (the audit sample was `[2,8,2]`) and display whole and half pips correctly.
- Keep the fast path free of DB access.

### 3.2 SQLite (`db/incidents.rs`)
```sql
CREATE TABLE IF NOT EXISTS cockpit_incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  kind TEXT NOT NULL,              -- 'heat_warning' | 'heat_damage' | 'shields_down' | 'shields_up' | 'hull_damage' | 'under_attack' | 'systems_shutdown' | 'docking_denied' | 'died' | 'resurrect'
  system_name TEXT, body_name TEXT, station_name TEXT,
  detail_json TEXT,
  UNIQUE (timestamp, kind, detail_json)
);
```

### 3.3 Parser
- Arms for the incident events; location from `pilot_state`.
- `ShieldState` logs both down and restored, with restored shown as low severity.
- `DockingDenied` stores `Reason`.
- Collapse repeated `HeatWarning` or `UnderAttack` within a short window into one incident with a count (D2).

### 3.4 IPC / frontend
- Cockpit values arrive through existing `telemetry://updated`.
- Command `get_cockpit_incidents` (time range, kind).
- `FlightStatusStrip.tsx`: pips (SYS / ENG / WEP), legal state, balance. Incident feed: recent incidents with time, place and detail, reachable from the strip.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M49.1** | Inspect existing target page before UI edits: read `FlightStatusStrip.tsx` and the telemetry store. Then extend `status.rs` | Sample `Status.json` yields the pip distribution shown in game for `[2,8,2]`, legal state Clean, balance 145,988,673; missing fields stay null |
| **M49.2** | Incident parser arms and table | Replaying journals stores heat, shield, hull, attack and docking-denied incidents with location |
| **M49.3** | Repeat collapsing | Bursts of `HeatWarning` become one incident with a count |
| **M49.4** | Strip cockpit values and incident feed | Values update live; feed lists incidents; strip layout holds at 150% zoom; works with Nadir off |
| **M49.5** | One-time backfill of incidents (D3) | Backfill reproduces live rows; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Incident feed placement | Panel opened from the `FlightStatusStrip` |
| D2 | Repeat collapse window | 60 seconds, same kind and system |
| D3 | Backfill past journals | Yes, incidents only |
| D4 | Log `DockingDenied` reason Distance (133 of 143) | Yes, but low severity and hidden by default filter |

---

## 6. Risks & Edge Cases
- `Status.json` can be read mid-write; keep the existing tolerant read.
- `HullDamage` from fighter or SRV hits carries `Fighter` / `PlayerPilot`; label the source.
- Balance changes often; never write them to the incident table.
- Privacy modes from Plan 10 govern publishing; cockpit values stay local regardless.
