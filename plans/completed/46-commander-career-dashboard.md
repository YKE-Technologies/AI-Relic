---
id: "46"
title: "Commander Career Dashboard: Lifetime Statistics, Ranks, Reputation & Squadron Standing"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[15-squadron-bank-credits-and-ranks]]"
shipped_modules: []
tags: [plan, grok, journal, statistics, career, ranks, profile, dashboard]
updated: 2026-12-28
---

# Plan 46: Commander Career Dashboard

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source or schema has been changed.
> **Priority order:** 5 of 8 in the journal-audit batch (Plans 42–49).
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.5.
> **Goal:** Show lifetime career, exploration, exobiology, mining and squadron-bank metrics straight from the journal, with session-to-session deltas and no manual entry.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** approved the journal-audit ideas in listed order. Fifth: Commander Career Dashboard.

**In scope**
- Parse `Statistics` (18 categories), `Rank`, `Progress`, `Reputation` and `SquadronStartup`.
- Store snapshots and compute deltas between sessions.
- Show a career dashboard on Profile, with a compact summary card on Dashboard.

**Out of scope**
- Replacing Plan 15's finance and Squadron Bank ledger; this plan links to it.
- Comparing commanders against each other or uploading stats.
- Editing stats by hand.

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count | Fields / notes | Today |
|---|---|---|---|
| `Statistics` | 64 | 18 categories: `Bank_Account`, `CQC`, `Combat`, `Crafting`, `Crew`, `Crime`, `Exobiology`, `Exploration`, `FLEETCARRIER`, `Material_Trader_Stats`, `Mining`, `Multicrew`, `Passengers`, `Search_And_Rescue`, `Smuggling`, `Squadron`, `TG_ENCOUNTERS`, `Trading` | Ignored |
| `Rank` | 64 | `Combat`, `Trade`, `Explore`, `CQC`, `Empire`, `Federation`, `Soldier`, `Exobiologist` | Ignored |
| `Progress` | 64 | same eight ranks, percent to next | Ignored |
| `Reputation` | 64 | `Alliance`, `Empire`, `Federation`, `Independent` | Ignored |
| `SquadronStartup` | 64 | `SquadronName`, `SquadronID`, `CurrentRank`, `CurrentRankName` (YKE TECHNOLOGIES, Director) | Ignored |

Latest observed values: 15,031 systems visited, 776,016 ly hyperspace travelled, 54,388 planets scanned to level 2 and 54,385 to level 3, exploration profit 885.2 M, exobiology 43 species / 66 variants, mining profit 1.706 B, squadron bank credits deposited 27.04 B, carrier lifetime 1,419 jumps / 303,875 ly, Thargoid encounters 294.

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- `parser.rs` has no arms for these five events.
- Profile: `src/components/social/ProfileRosterPage.tsx` (my_profile mode) already shows a "Multi-Discipline Career Telemetry" strip (line ~1453) built from `getMultiDisciplineStats`, which counts local colony activity; it does not read journal lifetime stats.
- Dashboard: `src/components/dashboard/DashboardPage.tsx` has the Squadron Territory Pulse (line ~352).
- Plan 15 shipped finance and Squadron Bank panels; `FinanceBankPanel.tsx` is mounted on `EconomyPage.tsx`.

---

## 2. Scope Guardrails

- **Zero-AI Mode:** deterministic; optional Nadir career summary only inside `<AiGate>`.
- **Local-Only Mode:** local SQLite only; no outbound sync.
- **Directory layout:** one new `src-tauri/src/db/career.rs` and one `CareerDashboardPanel.tsx`.
- **No duplication:** the existing Multi-Discipline strip stays; the career panel sits beside it and labels its source as journal lifetime stats.

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 SQLite (`db/career.rs`)
```sql
CREATE TABLE IF NOT EXISTS career_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recorded_at TEXT NOT NULL,
  kind TEXT NOT NULL,              -- 'statistics' | 'rank' | 'progress' | 'reputation' | 'squadron'
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  UNIQUE (kind, payload_hash)
);
```
Store a snapshot only when its payload changes, so 64 session starts do not create 64 identical rows.

### 3.2 Rust
- `parser.rs`: arms for the five events, writing changed snapshots.
- Query helpers: latest snapshot per kind, and delta against the previous session's snapshot or a chosen date.
- Plan 45 reads `Statistics.Squadron` from these snapshots if Plan 46 lands first; otherwise Plan 46 reuses Plan 45's `squadron_bank_snapshots`. One writer only.

### 3.3 IPC / frontend
- Command `get_career_summary` returning latest values, ranks with progress, reputation, squadron rank and deltas.
- `ProfileRosterPage.tsx` (my_profile): "Career" section with category cards (Exploration, Exobiology, Mining, Trade, Combat, Squadron, Fleet Carrier, Thargoids) and a delta toggle.
- `DashboardPage.tsx`: compact card with systems visited, distance travelled, exobiology species and squadron rank.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M46.1** | Inspect existing target page before UI edits: read the Profile career strip and Dashboard layout. Then add table and parser arms | Latest snapshot shows 15,031 systems visited and 43 exobiology species; unchanged payloads do not add rows |
| **M46.2** | Ranks, progress, reputation, squadron startup | Eight ranks with progress shown; squadron shows YKE TECHNOLOGIES, Director |
| **M46.3** | Delta computation | Delta between first and latest snapshot matches manual difference |
| **M46.4** | Profile Career section and Dashboard card | Values render with units; existing strips unchanged; works with Nadir off |
| **M46.5** | One-time backfill (D3) | Backfill reproduces live snapshots; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Main placement | Profile "Career" section, compact Dashboard card |
| D2 | Delta baseline | Previous session start |
| D3 | Backfill past journals | Yes, one-time |
| D4 | Show all 18 categories | Yes, grouped; minor categories collapsed |

---

## 6. Risks & Edge Cases
- `Statistics` is written at session start, so in-session changes appear at the next start.
- Category field names vary by game version; store raw payloads and map known fields in the UI.
- Large credit values need thousands separators and compact units (27.04 B).
