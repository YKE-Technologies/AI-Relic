---
id: "44"
title: "BGS Mission Influence Ledger: Per-Faction, Per-System Influence Pushes from Missions"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[18-squadron-factions-and-dynamic-systems]]"
shipped_modules: []
tags: [plan, grok, journal, bgs, missions, influence, factions, squadron]
updated: 2026-12-28
---

# Plan 44: BGS Mission Influence Ledger

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source or schema has been changed.
> **Priority order:** 3 of 8 in the journal-audit batch (Plans 42–49).
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.3 and §1.1 partial-handling notes.
> **Goal:** Record which missions were accepted and completed, and tally the influence and reputation pushes each completion applied, per faction and per system, in the Factions and Squadron BGS views.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** approved the journal-audit ideas in listed order. Third: BGS Mission Influence Ledger using the `FactionEffects` data that AI-Relic currently drops on `MissionCompleted`.

**In scope**
- Parse `MissionAccepted` and `Missions`. `MissionFailed` and `MissionAbandoned` were not seen in the audited journals; handle them if they appear, and otherwise close missions from the `Missions` snapshot.
- Keep `MissionCompleted.FactionEffects`, which the current handler drops.
- Track `CargoDepot` delivery progress for source-and-return missions.
- Show a mission list and per-faction, per-system influence tallies.

**Out of scope**
- Predicting BGS outcomes or influence percentages. The journal gives `+`/`++`/`+++` steps, not numbers.
- Changing the finance ledger entry that `MissionCompleted` already writes.
- Squadron-wide mission sharing through Supabase (possible later, not in this plan).

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count | Fields / notes | Today |
|---|---|---|---|
| `MissionAccepted` | 56 | `MissionID`, `Name`, `LocalisedName`, `Faction`, `TargetFaction`, `Influence`, `Reputation`, `DestinationSystem`, `DestinationStation`, `Expiry`, `Reward`, `Commodity`, `Count`, `Donation`, `Wing` | Ignored |
| `MissionCompleted` | 57 | `FactionEffects` on all 57: per-faction `Influence` (`+`/`++`/`+++`) with `SystemAddress`, state effects, `Reputation` trend | Handled for `Reward` only, into `pilot_finance_events`; `FactionEffects` dropped |
| `Missions` | 63 | `Active`, `Complete`, `Failed` | Ignored |
| `CargoDepot` | 8 | `MissionID`, `UpdateType`, `Progress`, `ItemsCollected`, `ItemsDelivered`, `TotalItemsToDeliver` | Ignored |

Accepts by type: 36 altruism donations, 17 expansion data couriers, 2 delivery, 1 collect. Issuers: HIP 69738 Crimson Gang (21), YKE Technologies (18), HIP 69738 Independent Union (12), XPA (5).

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- `parser.rs` `"MissionCompleted"` arm (line ~876) reads `Reward` and calls `db::record_finance_event`. It never reads `FactionEffects`.
- `system_bgs_snapshots` stores daily faction snapshots (`factions_json`, `controlling_faction`) from `FSDJump` / `Location`, with no link to the missions that moved them.
- UI: `src/components/status/FactionsPage.tsx` ("System & BGS" group) has tabs "Factions & Influence" and "Conflicts & CZ Tracker", plus "BGS States & Buckets". `src/components/social/SquadronPage.tsx` holds squadron faction roles (primary, secondary, allied, watchlist).

---

## 2. Scope Guardrails

- **Zero-AI Mode:** deterministic tallies; optional Nadir BGS summary only inside `<AiGate>`.
- **Local-Only Mode:** local SQLite only; no outbound sync.
- **Directory layout:** one new `src-tauri/src/db/missions.rs` and one panel component used by the Factions page. No reshuffling.
- **Additive only:** the existing finance write on `MissionCompleted` stays as it is.

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 SQLite (`db/missions.rs`)
```sql
CREATE TABLE IF NOT EXISTS pilot_missions (
  mission_id INTEGER PRIMARY KEY,
  name TEXT, localised_name TEXT,
  faction TEXT, target_faction TEXT,
  influence TEXT, reputation TEXT,
  destination_system TEXT, reward INTEGER, expiry TEXT,
  status TEXT NOT NULL,            -- 'active' | 'complete' | 'failed' | 'abandoned'
  accepted_at TEXT, closed_at TEXT,
  origin_system TEXT, origin_system_address INTEGER,
  cargo_progress REAL
);
CREATE TABLE IF NOT EXISTS mission_faction_effects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mission_id INTEGER NOT NULL,
  faction TEXT NOT NULL,
  system_address INTEGER,
  influence TEXT,                  -- '+', '++', '+++', '-', ...
  influence_trend TEXT,
  reputation TEXT, reputation_trend TEXT,
  state_effects_json TEXT,
  completed_at TEXT NOT NULL,
  UNIQUE (mission_id, faction, system_address)
);
```

### 3.2 Rust
- `parser.rs`: `MissionAccepted` inserts with `origin_system` from `pilot_state.current_system`. The `MissionCompleted` arm keeps its finance write and adds `FactionEffects` rows plus status `complete`. `MissionFailed` / `MissionAbandoned` close the row when present; the `Missions` snapshot's `Failed` list also marks failures. `Missions` reconciles active missions at session start. `CargoDepot` updates `cargo_progress`.
- Resolve `SystemAddress` to a system name through `managed_systems` when known; otherwise show the address.

### 3.3 IPC / frontend
- Commands `get_mission_ledger` (filters: faction, system, status, date range) and `get_influence_tally`.
- `FactionsPage.tsx`: "Mission Influence" section under "Factions & Influence", with tally chips per faction (`+` count, `++` count, `+++` count) and a recent missions list.
- `SquadronPage.tsx`: small read-only summary for tracked squadron factions (YKE Technologies, XPA).

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M44.1** | Inspect existing target page before UI edits: read `FactionsPage.tsx` tabs and `SquadronPage.tsx` faction sections. Then add tables and `MissionAccepted` parsing | 56 accepts stored with issuer and influence; issuer counts match the audit (21 / 18 / 12 / 5) |
| **M44.2** | Keep `FactionEffects` on `MissionCompleted` | All 57 completions produce effect rows; finance ledger rows unchanged in count and values |
| **M44.3** | `Missions`, `CargoDepot`, plus `MissionFailed` / `MissionAbandoned` if present | Active list matches the latest `Missions` snapshot; cargo progress updates |
| **M44.4** | Factions page section and Squadron summary | Tally per faction and system renders; filters work; works with Nadir off |
| **M44.5** | One-time backfill from existing journals (D3) | Backfill reproduces live-ingest rows; no duplicate finance entries; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Primary placement | Factions page, "Factions & Influence" tab, with a short Squadron summary |
| D2 | Tally window | Last 7 days, with a toggle for all time |
| D3 | Backfill past journals | Yes, one-time, mission tables only |
| D4 | Weight `+`/`++`/`+++` numerically | Show counts per step; optional 1/2/3 weighting labelled as an estimate |

---

## 6. Risks & Edge Cases
- `FactionEffects` can list several factions and systems for one mission; store one row per faction and system.
- Missions accepted before the journal span appear only through `Missions` or completion.
- Influence steps are relative; do not present them as percentages.
- System names for unmanaged `SystemAddress` values may be unknown until the system is visited.
