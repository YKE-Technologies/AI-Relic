---
id: "47"
title: "Engineering Bench: Engineer Unlocks, Roll History with Before/After Modifiers & Engineered Modules"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[14-mining-materials-rhino]]"
  - "[[43-ship-hangar-and-stored-modules]]"
shipped_modules: []
tags: [plan, grok, journal, engineering, engineers, synthesis, materials, mining]
updated: 2026-12-28
---

# Plan 47: Engineering Bench

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source or schema has been changed.
> **Priority order:** 6 of 8 in the journal-audit batch (Plans 42–49).
> **Source:** [[journal-event-audit-and-feature-ideas]] §3.6.
> **Goal:** Track engineer unlocks and ranks, keep a history of engineering rolls with before/after modifiers, log synthesis, and list where engineered modules are fitted or stored.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** approved the journal-audit ideas in listed order. Sixth: Engineering Bench.

**In scope**
- Parse `EngineerProgress`, `EngineerCraft` and `Synthesis`.
- Read engineered module data from `Loadout.Modules[].Engineering` and `StoredModules.EngineerModifications` through Plan 43's hangar tables when available.
- Add an Engineering view in the Mining / Materials area.

**Out of scope**
- Blueprint recipes, material shopping lists or roll prediction.
- Editing loadouts.
- Duplicating hangar storage; Plan 43 owns ship and module location.

---

## 1. Grounded Journal & Codebase Inputs

### 1.1 Journal evidence (from the audit)
| Input | Count | Fields / notes | Today |
|---|---|---|---|
| `EngineerProgress` | 63 | `Engineers[]`: per-engineer Unlocked / Invited / Known and rank | Ignored |
| `EngineerCraft` | 3 | `Engineer`, `EngineerID`, `BlueprintID`, `BlueprintName`, `Level`, `Quality`, `Module`, `Slot`, `Ingredients`, `Modifiers` with `OriginalValue` | Ignored |
| `Synthesis` | 1 | `Name`, `Materials` | Ignored |
| `Loadout` | 105 | `Modules[].Engineering`: blueprint, level, quality, modifiers | Ignored (Plan 43 stores it) |
| `StoredModules` | 118 | `EngineerModifications`, `Level` | Ignored (Plan 43 stores it) |

Observed: Lei Cheung reinforced shield generator rolls on 2026-12-27; a stored AX Missile Rack with High Capacity G5.

### 1.2 Codebase gaps (read-only check, 2026-12-28)
- `parser.rs` has no arms for `EngineerProgress`, `EngineerCraft` or `Synthesis`. `Materials` (64) and `MaterialCollected` (64) are handled into `pilot_materials_cache`.
- UI: `src/components/mining/MiningPage.tsx` tabs are "Active Run", "<system> Sites" and "Materials & Locker" (lines ~195–197), with material category filters All / Raw / Manufactured / Encoded / Locker Items / Components / Data.

---

## 2. Scope Guardrails

- **Zero-AI Mode:** deterministic; optional Nadir engineering question only inside `<AiGate>`.
- **Local-Only Mode:** local SQLite only; no outbound sync.
- **Directory layout:** one new `src-tauri/src/db/engineering.rs` and one `EngineeringBenchTab.tsx` beside the Mining tabs.
- **Dependency:** if Plan 43 has not landed, read engineered modules directly from `Loadout` and `StoredModules` into the engineering tables, and switch to hangar tables later.

---

## 3. Schema / Rust / Frontend Integration Points

### 3.1 SQLite (`db/engineering.rs`)
```sql
CREATE TABLE IF NOT EXISTS engineer_progress (
  engineer_id INTEGER PRIMARY KEY,
  engineer TEXT NOT NULL,
  progress TEXT,                   -- 'Known' | 'Invited' | 'Unlocked'
  rank INTEGER,
  rank_progress INTEGER,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS engineering_crafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  engineer TEXT, blueprint_name TEXT, level INTEGER, quality REAL,
  module TEXT, slot TEXT,
  ingredients_json TEXT, modifiers_json TEXT,
  UNIQUE (timestamp, blueprint_name, module, slot)
);
CREATE TABLE IF NOT EXISTS synthesis_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  name TEXT NOT NULL,
  materials_json TEXT,
  UNIQUE (timestamp, name)
);
```

### 3.2 Rust
- `parser.rs`: `EngineerProgress` upserts each engineer; `EngineerCraft` inserts a roll with modifiers; `Synthesis` inserts a row.
- Query helper joins engineered modules from Plan 43 `hangar_ships.modules_json` and `hangar_stored_modules.engineering_json`.

### 3.3 IPC / frontend
- Commands `get_engineer_progress`, `get_engineering_history`, `get_engineered_modules`.
- `MiningPage.tsx`: new "Engineering" tab. Engineer grid by status and rank, roll history with before/after modifier table (`OriginalValue` → current), synthesis log, engineered modules with location.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M47.1** | Inspect existing target page before UI edits: read `MiningPage.tsx` tabs and material filters. Then add tables and parser arms | Latest `EngineerProgress` populates the engineer grid; 3 crafts stored |
| **M47.2** | Roll history with modifiers and synthesis | Lei Cheung shield rolls show before/after values; synthesis row stored |
| **M47.3** | Engineered modules from hangar data (or direct parse) | Stored AX Missile Rack with High Capacity G5 listed with its storage location |
| **M47.4** | Mining "Engineering" tab | Grid, history and module list render; existing tabs unchanged; works with Nadir off |
| **M47.5** | One-time backfill (D3) | Backfill reproduces live rows; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Placement | New "Engineering" tab on the Mining page |
| D2 | Show experimental effects | Yes, when present in `Engineering` |
| D3 | Backfill past journals | Yes, one-time |
| D4 | Link materials needed for a blueprint | No; out of scope for this plan |

---

## 6. Risks & Edge Cases
- Only 3 crafts in the span; history will be thin until more rolls happen or backfill covers older journals outside the folder.
- `EngineerProgress` can arrive as a single engineer update or a full list; handle both.
- Modifier values may be strings for non-numeric modifiers; display as given.
