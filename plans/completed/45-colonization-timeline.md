---
id: "45"
title: "Colonization Timeline: Claim, Beacon, Depot and Completion History per Colony"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[37-colony-planned-names-and-arx-rename-calculator]]"
  - "[[39-galactic-map-and-multi-scale-navigation]]"
shipped_modules: []
tags: [plan, grok, journal, colonization, trailblazers, timeline, construction]
updated: 2026-12-28
---

# Plan 45: Colonization Timeline

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source or schema has been changed.
> **Priority order:** 4 of 8 in the journal-audit batch (Plans 42–49).
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.4.
> **Goal:** Show each colony's history from system claim to beacon, depot construction, contributions and completion, with per-commodity contribution history and the squadron-bank deposit curve.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** approved the journal-audit ideas in listed order. Fourth: Colonization Timeline from claim and beacon events.

**In scope**
- Parse `ColonisationSystemClaim` and `ColonisationBeaconDeployed`.
- Derive timeline milestones from the already-parsed `ColonisationConstructionDepot` and `ColonisationContribution` data.
- Record squadron-bank commodity deposit totals from `Statistics.Squadron` as a cumulative curve.
- Add a Timeline view in the Construction tab.
- Expose claim data as a hook for Plan 39's faction origin markers.

**Out of scope**
- Changing depot progress logic, hauling, or contribution dedup.
- Attributing squadron-bank deposits to individual commanders. `Statistics.Squadron` holds cumulative lifetime counters only.
- Deciding faction Home / Origin vs Designated HQ. Plan 39 §4g owns that.

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count | Fields / notes | Today |
|---|---|---|---|
| `ColonisationSystemClaim` | 1 | `StarSystem`, `SystemAddress` (HIP 88536, 628902365547) | Ignored |
| `ColonisationBeaconDeployed` | 1 | no extra fields recorded | Ignored |
| `ColonisationConstructionDepot` | 3,753 | depot progress and per-commodity required/provided; 8 distinct depot MarketIDs | Handled into `active_depots` |
| `ColonisationContribution` | 138 | contribution amounts per depot; 36 distinct commodities contributed | Handled into `depot_contributions` |
| `Statistics` (`Squadron`) | 64 | squadron-bank commodity deposits 368 → 1,453; colonization-contribution leaderboard high 43,670 → 117,647 | Ignored |

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- `parser.rs` handles `ColonisationConstructionDepot` (line ~633) and `ColonisationContribution` (line ~639) but has no arms for the claim or beacon events.
- `active_depots` keeps only the current state (`market_id`, `progress`, `complete`, `failed`, `resources_json`); history has to be derived. `depot_contributions` keeps per-contribution rows (`market_id`, `cmdr_name`, `commodity_symbol`, `amount`, `timestamp`) with a dedup index, which is enough to build contribution history.
- UI: `src/components/construction/ConstructionPage.tsx` tabs are Hauling, Planning and Field Manual (lines ~121–123).

---

## 2. Scope Guardrails

- **Zero-AI Mode:** deterministic timeline; optional Nadir colony brief only inside `<AiGate>`.
- **Local-Only Mode:** local SQLite only; no outbound sync.
- **Directory layout:** one new `src-tauri/src/db/colonization_timeline.rs` and one `ConstructionTimelineTab.tsx` beside the existing Construction tabs.
- **Additive only:** `active_depots` and `depot_contributions` are read, not restructured.

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 SQLite (`db/colonization_timeline.rs`)
```sql
CREATE TABLE IF NOT EXISTS colonization_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,              -- 'claim' | 'beacon' | 'depot_first_seen' | 'depot_complete' | 'depot_failed'
  system_name TEXT, system_address INTEGER,
  market_id INTEGER,
  timestamp TEXT NOT NULL,
  detail_json TEXT,
  UNIQUE (kind, system_address, market_id, timestamp)
);
CREATE TABLE IF NOT EXISTS squadron_bank_snapshots (
  recorded_at TEXT PRIMARY KEY,
  commodities_deposited INTEGER,
  credits_deposited INTEGER,
  colonisation_contribution_high INTEGER
);
```
Contribution history is queried from `depot_contributions` grouped by day and commodity; no copy is stored.

### 3.2 Rust
- `parser.rs`: arms for `ColonisationSystemClaim` and `ColonisationBeaconDeployed`. The beacon event carries no system, so bind it to `pilot_state.current_system` / `current_system_address`.
- In the existing depot arm, write `depot_first_seen` on first sight of a MarketID and `depot_complete` / `depot_failed` when the flag flips.
- `Statistics`: store the `Squadron` counters when they change (shared with Plan 46 if both land; one writer only).

### 3.3 IPC / frontend
- Command `get_colonization_timeline` (system filter) returning milestones, daily contribution totals and bank snapshots.
- `ConstructionPage.tsx`: new "Timeline" tab. Per colony: claim → beacon → first depot → contribution curve → completion. Commodity breakdown from `depot_contributions`.
- Plan 39 hook: expose claimed systems (`kind = 'claim'`) so the origin/HQ marker layer can show claim dates.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M45.1** | Inspect existing target page before UI edits: read `ConstructionPage.tsx` tab strip and depot panels. Then add tables and claim/beacon parsing | HIP 88536 claim stored with address 628902365547; beacon bound to the current system |
| **M45.2** | Depot milestones from existing depot handling | 8 depot MarketIDs produce first-seen rows; completion rows appear once per depot |
| **M45.3** | Contribution history queries and squadron-bank snapshots | Daily totals match `depot_contributions`; bank curve shows 368 → 1,453 |
| **M45.4** | Construction "Timeline" tab | Milestones in time order per colony; existing tabs unchanged; works with Nadir off |
| **M45.5** | Plan 39 origin hook and one-time backfill (D3) | Claim list available to Plan 39; backfill reproduces live results; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Timeline placement | New "Timeline" tab in Construction |
| D2 | Show squadron-bank curve | Yes, labelled as cumulative squadron totals |
| D3 | Backfill past journals | Yes, one-time |
| D4 | Group timeline by system or by depot | By system, depots nested |

---

## 6. Risks & Edge Cases
- Claims made before the journal span (starts 2026-12-12) have no claim event; show "claim date unknown" for those systems.
- `ColonisationBeaconDeployed` has no system field; a beacon deployed outside the current system context cannot be placed reliably.
- Depot snapshots repeat thousands of times; milestone writes must be idempotent.
- Squadron counters are lifetime totals and can include activity outside tracked colonies.
