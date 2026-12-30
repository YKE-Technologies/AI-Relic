---
id: "76"
title: "Dedicated Missions Tab, Separate from Factions: Active, Completed, Failed and Abandoned Missions with Rewards and Faction Ties"
status: completed
approval: pending-dylan
target_version: "v1.6.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[44-bgs-mission-influence-ledger]]"
  - "[[74-universal-ui-system]]"
shipped_modules: []
tags: [plan, grok, missions, journal, bgs, factions, rewards, nav, sqlite, contribution-vision]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 76 (approval: pending-dylan). Dylan has answered Open Questions Q1-Q6; they are locked as D13-D18 in Section 8. Once approved, first read the saved research listed in Section 6 of the plan (plans/research/elite-dangerous/journal-event-audit-and-feature-ideas.md, plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md, docs/BGS_AND_TRAILBLAZERS.md) and do no new research. Then read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\76-dedicated-missions-tab.md in full and implement Plan 76 (M76.1-M76.8) following the locked decisions D1-D18: add a "missions" view as its own top-level entry in the left nav, pinned directly under Dashboard and outside every group, fully separate from Factions; move the Plan 44 Mission Influence Ledger out of the Factions page (FactionsPage.tsx:336-337) into the Missions tab and leave at most a small link to Missions on the Factions page; leave the Squadron summary unchanged; build one Missions view with active missions on top and a history section below (Completed, Failed, Abandoned) with light display filters, the history defaulting to 7 days with the existing 24h / 7d / 30d / all selector and an all-time option; track only mission contracts the pilot deliberately accepted, as recorded by the journal mission events Plan 44 already captures, and add no general activity logging; show each mission's stored reward credits, expiry, target faction, destination station, wing flag, commodity and cargo progress; add local-only columns for Donation, Donated, MaterialsReward, CommodityReward and PassengerMission and fill them with a one-time mission-tables-only replay of the journals; put passenger missions in their own Passengers sub-tab inside the Missions page, kept separable so it can be merged into a shared category later; add a basic local show/hide toggle per mission plus one per-pilot master toggle, hidden by default, recording what the squadron may later see, stored locally only, with no Supabase work and no deeper sharing controls; add a small local per-pilot mission summary in the same shape as the existing contribution stats; link issuer and effect factions to the existing Factions view (roster tab); leave the MissionCompleted finance write unchanged; do not build the Engineering tab (Plan 77, plans/backlog/77-dedicated-engineering-tab.md) or the unified contribution, rewards and promotions system (Plan 78, plans/backlog/78-unified-corporation-contribution-rewards-promotions.md); and write no Supabase migration (never apply 0013_npc_encounters.sql). Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/76-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 76: Dedicated Missions Tab, Separate from Factions

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`). Planning only; no app source or database changed.
> **Source:** Dylan (2026-12-28 voice) approved drafting a backlog plan for a dedicated Missions tab that shows active, completed and failed missions with their rewards and faction ties. He framed it as **"giving the mission system the weight it deserves"**, because the mission system has been neglected in the app. Later the same day he revised it: Missions must be fully separate from Factions with its own top-level nav entry; missions are opt-in and intentional, not a full activity log; and the tab is one piece of a global statistics system for running the squadron as a corporation. Later the same day he answered all six open questions (Section 8, now locked as D13–D18): one view with active missions on top and history below; history defaults to 7 days with an all-time option; passenger missions get their own sub-tab inside Missions; a basic local show/hide toggle for what the squadron sees; the Engineering tab becomes [[77-dedicated-engineering-tab|Plan 77]]; and the unified system becomes [[78-unified-corporation-contribution-rewards-promotions|Plan 78]]. Grounded in a read-only check of completed Plans 14, 15, 18, 44, 45, 46, 47, 61 and 66, the saved ED research in Section 6, `journal/bgs_missions.rs`, `db/bgs_missions.rs`, `journal/parser.rs`, `db/mod.rs`, `db/social.rs`, `commands.rs`, `lib.rs`, `src/lib/ipc.ts`, `src/lib/types.ts`, `MissionInfluencePanel.tsx`, `FactionsPage.tsx`, `MiningPage.tsx`, `ProfileRosterPage.tsx`, `NavRail.tsx`, the view registries, `supabase/migrations/0001` and `0002`, Dylan's local journals (40 files, opened read-only) and the local `relic.db` (read-only).

---

## 1. Context

Missions are recorded, but they have no place of their own in the app. The only mission UI is the Plan 44 "Mission Influence Ledger", a BGS section at the bottom of the Factions page ("Factions & Influence" tab), plus a compact Squadron summary. That ledger is built around influence and reputation tallies. Its mission lists are secondary, and several stored mission fields are never displayed. This plan gives missions a dedicated tab, as Dylan put it, **"giving the mission system the weight it deserves."**

**Revision (Dylan, 2026-12-28 voice):**
- Missions is fully separated from Factions and gets its own top-level nav entry, not a sub-panel under Factions.
- The mission system is dynamic but tracks only intentional missions. If a pilot goes off and does their own thing, that is not tracked.
- The Missions tab is one piece of a unified, app-wide statistics system (Section 2).
- Engineering should get its own tab (Section 4, follow-up).
- Use the Elite Dangerous research already saved in the project instead of new research (Section 6).

**Decisions (Dylan, 2026-12-28 voice, answers to Q1–Q6):** one view with active missions on top and a history section below, with light filters; history defaults to 7 days with an all-time option; passenger missions get their own sub-tab inside Missions; a basic show/hide toggle for what the squadron sees; Engineering tab and the unified contribution system are separate plans, now [[77-dedicated-engineering-tab|Plan 77]] and [[78-unified-corporation-contribution-rewards-promotions|Plan 78]]. See D13–D18.

---

## 2. Vision: Where This Fits

**Headline (Dylan, 2026-12-28 voice):** a unified statistics system that is **global across the app**, so the squadron can operate as an actual corporation in the game universe, with **rewards, promotions and contribution tracking**. It brings mining, missions, colonization and hauling, and later engineering, into one contribution-and-reward framework for squadrons, so squadrons can see statistics and who is contributing versus who is not. The Missions tab is one piece of that system.

### 2.1 Contribution and squadron data that already exists
| Area | What exists | Anchors | Per pilot? Synced? |
|---|---|---|---|
| Colonization / hauling | `depot_contributions` (`market_id, cmdr_name, commodity_symbol, commodity_name, amount, timestamp`), 249 local rows, all from one commander | `src-tauri/src/db/mod.rs:330-341` | Per commander name. Local only; no Supabase table (no migration creates one, and `sync/ytec_client.rs` never calls it) |
| Colonization / hauling | Colony Haulage Ledger groups `depot_contributions` by `cmdr_name` (tons, deliveries, last delivery) and adds built slots per `construction_plans.updated_by` | `load_hauler_stats` `db/mod.rs:3661-3718`; `HaulerStatsSummary` `:3430-3436`; UI `ProfileRosterPage.tsx:1645-1700` | Per commander, local |
| Colonization | Per-commander delivered tons lookup | `sum_delivered_tons_for_cmdr` `db/social.rs:23-25` | Per commander, local |
| Colonization | Plan 45 timeline reads contribution history by day and commodity | `plans/completed/45-colonization-timeline.md` §3.1; `ConstructionTimelineTab.tsx` | Not per pilot |
| Hauling | `hauler_claims` (local, 0 rows) and cloud `hip88323_hauler_claims` with `cmdr_name` and `user_id` | `db/mod.rs:343-351`; `supabase/migrations/0001_ytec_core.sql:68-77` | Per pilot, synced. Claims are reservations, not delivered contributions |
| Mining | `mining_yield_events` (`timestamp, yield_kind, symbol, display_name, qty, body_name, srv_type`), 176 rows; Mining page "Session Refined Yield" | `db/mod.rs:495-507`; `MiningPage.tsx:246-249` | No commander column: local pilot only, not synced |
| Cross-discipline | Multi-Discipline Career Telemetry: colony tons/deliveries/built slots, mining refined/raw/cores, trade, exploration | `load_multi_discipline_stats` `db/mod.rs:4825-4899`; `MultiDisciplineStats` `:3816-3828`; `get_multi_discipline_stats` `commands.rs:3372`; UI `ProfileRosterPage.tsx:1562-1643` | Local pilot totals; no missions figures; not synced |
| Missions | `pilot_missions` and `mission_faction_effects` (Plan 44) | `db/bgs_missions.rs:23-53` | No commander column: local pilot only, not synced |
| Engineering | `engineer_progress` (32), `engineering_crafts` (3), `synthesis_log` (1) (Plan 47) | `plans/completed/47-engineering-bench.md` §3.1 | Local pilot only, not synced |
| Ranks and bank | Plan 46 career dashboard shows the squadron rank from `SquadronStartup` (`CurrentRank`, `CurrentRankName`) and reads Plan 45's `squadron_bank_snapshots` | `db/career.rs:217-221, 260-261, 565`; `CareerDashboardPanel.tsx:177, 341` | Local pilot's own rank |
| Squadron membership | `ytec_members` (`cmdr_name`, `role` architect/hauler, `approved`); `ytec_user_profiles` | `supabase/migrations/0001_ytec_core.sql:5-12`; `0002_user_profiles_and_ownership.sql:6-16` | Per pilot, cloud. Roles are permissions, not earned ranks |

Plan 15 planned "multi-discipline stats per commander" and custom squadron rank names, and said personal credits stay private by default with an opt-in before sharing (`plans/completed/15-squadron-bank-credits-and-ranks.md` §3.B, §4). What shipped as multi-discipline stats is per local pilot, except the haulage ledger, which is per commander name.

**What this means for Plan 76:** mission data is local and per pilot, like mining. Plan 76 adds only a small local per-pilot mission summary (M76.6) so mission stats can later feed a unified per-pilot contribution view. Squadron-wide visibility, rewards and promotions need cloud sync and privacy rules, which belong to the umbrella plan, [[78-unified-corporation-contribution-rewards-promotions|Plan 78]] (Section 9).

---

## 3. Verified Current State (read-only, 2026-12-28)

### 3.1 What Plan 44 shipped
- **Tables** (`src-tauri/src/db/bgs_missions.rs:20-65`):
  - `pilot_missions` (`:23-41`): `mission_id TEXT PRIMARY KEY, name, localised_name, faction, target_faction, influence, reputation, destination_system, destination_station, commodity, commodity_count, reward, expiry, wing, status, accepted_at, closed_at, origin_system, origin_system_address, cargo_update_type, cargo_collected, cargo_delivered, cargo_total, cargo_progress, cargo_updated_at, last_seen_at, updated_at`. `status` is `active | complete | failed | abandoned`.
  - `mission_faction_effects` (`:42-53`): one row per faction and system in `MissionCompleted.FactionEffects`, with `influence`, `influence_trend`, `reputation`, `reputation_trend`, `state_effects_json`, `completed_at`.
  - `bgs_mission_systems` (`:54-58`): SystemAddress to name.
- **Journal capture** (`src-tauri/src/journal/bgs_missions.rs`), dispatched from `parser.rs:722-731` beside the existing finance write:
  - `MissionAccepted` (`:157-218`) stores issuer, target faction, influence/reputation steps, destination system/station, commodity and count, reward, expiry, wing, and origin system from the last `Location` / `FSDJump` / `CarrierJump`.
  - `MissionCompleted` (`:233-327`) sets `complete`, fills missing fields, stores `Reward` if the row has none, and writes `FactionEffects`.
  - `Missions` snapshot (`:346-410`): `Active` rows become active, `Complete` and `Failed` close rows, and active rows missing from every list become `abandoned` (`:394-408`).
  - `CargoDepot` (`:412-457`) updates cargo progress. `MissionFailed` / `MissionAbandoned` (`:502-515`) close rows. `MissionRedirected` (`:459-474`) updates the destination.
  - One-time and manual backfill (`:530-582`) replays journals into the mission tables only.
- **Command:** `get_mission_ledger` (`commands.rs:5745-5758`, registered `lib.rs:596-598`) with filters `window`, `faction`, `system`, `status` (`db/bgs_missions.rs:67-77`). Wrapper `getMissionLedger` (`src/lib/ipc.ts:2353-2356`); manual rebuild `backfillBgsMissions` (`ipc.ts:2359`). Types at `src/lib/types.ts:1172-1267`.
- **Ledger query limits:** `active_missions` up to 200 (`db/bgs_missions.rs:491-497`), `recent_completions` up to 30 and limited to the window (`:499-522`), `missions` up to 300 with status and faction filters (`:524-568`).
- **UI:** `MissionInfluencePanel` full variant on `FactionsPage.tsx:336-337` (roster tab), summary variant on `SquadronPage.tsx:686-687`. The full panel shows influence and reputation tallies, an "Active missions" list (`MissionInfluencePanel.tsx:338-366`), "Recent completions" (`:369-399`), and a collapsed "All tracked missions" table with Mission, Issuer, Status, Accepted, Closed (`:402-431`). It has window, faction and system filters and a "Rebuild from journals" button (`:209-263`).

### 3.2 Stored but never displayed
`reward`, `expiry`, `wing`, `targetFaction` and `destinationStation` are in `MissionRecord` (`types.ts:1224-1233`) and in the table, but no component reads them. A search of `src` for `.reward`, `.expiry`, `.wing`, `targetFaction` and `destinationStation` finds only the type declarations.

### 3.3 In the journals but not stored
From Dylan's 40 local journal files (read-only; the live journal was opened with shared read):

| Event | Count | Notes |
|---|---|---|
| `MissionAccepted` | 71 | `Donation` on 50, `Reward` on 21, `Expiry` on all 71, `TargetFaction` on 19, destination on 21, `Commodity`/`Count` on 4 |
| `MissionCompleted` | 71 | `Donation` + `Donated` on 50, `Reward` on 21, `MaterialsReward` on 1, `FactionEffects` on all 71, `CommodityReward` on 0 |
| `Missions` | 69 | `Active` entries carry `MissionID`, `Name`, `PassengerMission`, `Expires`, sometimes `Name_Localised`; `Complete` and `Failed` lists were empty in every snapshot |
| `CargoDepot` | 8 | progress fields |
| `MissionFailed`, `MissionAbandoned`, `MissionRedirected` | 0 | never seen in these journals |

- `Donation` / `Donated` (donation missions) are not read anywhere; they appear in code only inside a test fixture (`journal/bgs_missions.rs:610`).
- `MaterialsReward` is not read. The one occurrence is an array: `[ { "Name":"ScanDatabanks", "Name_Localised":"Classified Scan Databanks", "Category":"$MICRORESOURCE_CATEGORY_Encoded;", "Category_Localised":"Encoded", "Count":12 } ]`.
- `CommodityReward` does not appear in these journals. Published journal typings list it on `MissionCompleted` as an array of `{ Count, Name, Name_Localised }`.

### 3.4 Local data (`relic.db`, read-only)
- `pilot_missions`: 74 rows; `active` 3, `complete` 71; no `failed` or `abandoned` rows. `mission_faction_effects`: 90 rows.
- `reward > 0` on 22 rows; `reward` NULL on 52. `accepted_at` NULL on 3 (seen only through a snapshot or completion). `faction` NULL on 2.
- Issuers: HIP 69738 Crimson Gang 21, Xenological Protection Agency 20, YKE Technologies 18, HIP 69738 Independent Union 13, none 2.
- `pilot_finance_events` has 1 `mission_completed` row. The finance write only records `Reward > 0` (`parser.rs:1427-1444`). Not investigated here; out of scope.

### 3.5 Other plans
Completed Plans 46 (career dashboard), 49 (cockpit/incident log), 58 (NPC dossier) and 18 (squadron factions) do not mention missions. Plan 61 records `mission_completed` only as a finance kind. So Plan 44 is the only mission feature, and it is framed as a BGS ledger.

### 3.6 Navigation today
- `NavRail.tsx`: "Workspaces" heading (`:333`); Dashboard is a pinned top-level entry with no group (`:353-356`, comment "Pinned Top Anchor: Dashboard (no redundant single-item group)"; item `:59-63`); then groups Maps (`:66-74`), Colony Ops (`:75-83`), **"System & BGS"** with Overview (`economy`), Factions (`factions`), Territory (`territory`) (`:84-91`), Archive (`:92-97`); groups render at `:358-396`. The bottom Docked Comms section (`:399`) holds Forums, Gallery, Squadron, Roster (`:106-111`).
- `NavSection` (`src/lib/types.ts:5-28`) has no `missions` value. Routing is in `App.tsx:439-472` (`factions` at `:450`).
- View registries that list views: `VALID_NAV_SECTIONS` (`src/lib/bridge/controlBridge.ts:22-46`), `WORKSPACE_KEYBIND_TARGETS` (`src/lib/keybinds.ts:11-32`), `HIDEABLE_WORKSPACES` (`src/lib/uiPrefs.ts:113-128`), and the bridge description in `control_bridge.rs:582`.
- Factions sub-tabs are `roster | conflicts | states` (`FactionsPage.tsx:57-62`); the bridge can switch them with `applyPageSubTab` (`controlBridge.ts:268-290`; registry `controlBridge.ts:73`).

### 3.7 History
`git log` shows the Plan 44 mission files only in the squashed commit `85b01aa` ("Plans 23-74 work"), so the completed plan files are the record of intent. Placing the mission ledger on the Factions page was intentional Plan 44 work (Plan 44 decision D1, "Primary placement: Factions page"). Dylan's revision now overrides that placement: the ledger moves to the Missions tab.

---

## 4. Engineering Tab Finding

- Completed Plan 47 built the Engineering Bench: `engineer_progress`, `engineering_crafts` and `synthesis_log`, plus engineered modules from hangar data (`plans/completed/47-engineering-bench.md` §3).
- Its UI is a **sub-tab of the Mining page**, not a nav entry. `MiningPage.tsx` imports `EngineeringBenchTab` (`:22`), lists `"engineering"` as a Mining sub-tab (`:24`, `:29`), shows the "Engineering" tab button (`:209`), and renders it at `:650-651`. The bridge knows it as a Mining sub-tab (`controlBridge.ts:71`: `mining: ["active", "sites", "materials", "engineering"]`).
- `NavRail.tsx` has no Engineering entry.
- Local data: `engineer_progress` 32 rows, `engineering_crafts` 3, `synthesis_log` 1.

So engineering has UI, but no dedicated tab. Dylan wants one because engineering is a whole subsection of the game while Mining already has its own tab. Dylan decided it gets its own plan: [[77-dedicated-engineering-tab|Plan 77]] (plans/backlog/77-dedicated-engineering-tab.md), which promotes the bench to a top-level entry. It is not built in Plan 76 (D17).

---

## 5. Pilot's Handbook Finding

**Not found. No Elite Dangerous Pilot's Handbook import exists in the project or in `C:\Users\YTEC\Projects`.**
- File names: a search of `C:\Users\YTEC\Projects` for names containing "handbook", "pilot" or PDF/EPUB files found no Elite Dangerous handbook. The only "handbook" name hits are unrelated (NASA handbooks listed in `plans/research/real-world/stem/stem-nasa-and-university-reference-vault.md:22-41`, and Notion plugin files). `C:\Users\YTEC\Projects\Elite_Dangerous` exists but is empty.
- File contents: a search of AI-Relic `.md`, `.txt` and `.json` files for "Pilot's Handbook", "Pilots Handbook", "pilots_handbook" and "pilot-handbook" found no matches.
- `src-tauri/resources/lore_seed.sqlite` (read-only) holds `galnet_articles` 3,575, `tourist_beacons` 729, `codex_entries` 88, `lore_registry` 419, `timeline_events` 343, `field_logs` 25, `community_goals` 359 and `entity_aliases` 30. No title or body mentions a handbook.
- Plan 70 (`plans/backlog/70-field-manual-to-archive.md`) does not mention a handbook.

No handbook data is available to this plan.

---

## 6. Existing Research to Leverage

Use these saved files first. Do not do new research. Only files opened for this revision are listed.

| File | Topic | What it holds | Feeds |
|---|---|---|---|
| `plans/research/elite-dangerous/journal-event-audit-and-feature-ideas.md` | Missions, colonization, engineering, squadron, career | Audit of Dylan's journals: mission events and fields (`:168-169, 198`), the mission ledger idea (`:260-265`), colonization contributions and squadron-bank counters (`:267-271`), `Statistics` / `SquadronStartup` (`:273-278`), engineering events (`:280-285`) | M76.1 data fields; vision: missions, colonization, engineering, global stats |
| `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md` | Missions, rewards, BGS, hauling, mining | Mission rules: 20-mission cap, board refresh, reputation scales pay, wing members each get full pay (`:43-50`); payout comparison by mission type (`:52-66`); wing mining missions are hauling (`:72-77`); BGS state effects on mission rewards (`:142-162`); influence buckets including missions (`:186-197`); later UI hooks such as the mission cap and wing-shareable missions (`:215-222`) | Missions rewards context; vision: missions, rewards, hauling, mining |
| `docs/BGS_AND_TRAILBLAZERS.md` | BGS, colonization | Boundary between permanent colony architecture and the daily BGS tick; activity buckets Trade, Missions, Bounties, Exploration, Combat (`:7-13`) | Vision: colonization, BGS |
| `docs/TRAILBLAZERS_MANUAL.md` | Colonization, hauling | Facility tiers, point costs, market links, tonnage bands (`:1-14`) | Vision: colonization, hauling |
| `plans/research/elite-dangerous/elite-data-tendrils-and-research-gaps.md` | Lore vault coverage | Gap scout of the lore vault; lists missing raw-material and exobiology references (`:62-70`) | Background only |
| `plans/completed/44-bgs-mission-influence-ledger.md` | Missions, BGS | What the mission ledger stores and shows | M76.1-M76.4 |
| `plans/completed/15-squadron-bank-credits-and-ranks.md` | Squadron ranks, bank, multi-discipline stats | Journal vs manual squadron data, planned per-commander stats, private-by-default credits | Vision: promotions, rewards, global stats |
| `plans/completed/46-commander-career-dashboard.md` | Career stats, ranks | `Statistics`, `Rank`, `SquadronStartup` dashboard | Vision: global stats, promotions |
| `plans/completed/47-engineering-bench.md` | Engineering | Engineering tables and Mining sub-tab | Follow-up Engineering tab |

**Gaps (no saved research found):**
- Squadron promotions and rank progression rules, and any rewards or promotion framework for squadrons.
- A Pilot's Handbook (Section 5).
- Per-pilot contribution sharing or privacy practices beyond Plan 15's private-by-default note.

These gaps are left open for the umbrella plan, [[78-unified-corporation-contribution-rewards-promotions|Plan 78]], and for Dylan; they are not filled here.

---

## 7. Goal and Non-Goals

**Goal:** a dedicated, top-level Missions tab, separate from Factions, that shows active missions on top and a history section (Completed, Failed, Abandoned) below, keeps passenger missions in their own sub-tab, carries a basic local show/hide toggle for squadron visibility, shows each mission's rewards and faction ties, links those factions to the existing Factions view, holds the moved Mission Influence Ledger, and exposes a small local per-pilot mission summary for the later unified contribution view.

**Non-goals**
- **No general activity logging.** The tab does not track everything a pilot does. If a pilot goes off and does their own thing, that is not tracked. No new activity capture is added.
- Predicting BGS outcomes or showing influence percentages. Steps stay raw (`+`, `++`, `+++`), as Plan 44 established.
- Changing the Squadron summary or the `MissionCompleted` finance write.
- Mission sync through Supabase, squadron-wide mission sharing, rewards, promotions, or mission notifications. Plan 76 only stores the local show/hide flags (D16).
- A dedicated Engineering tab (Plan 77) and the unified contribution, rewards and promotions system (Plan 78).
- Nadir tools or AI summaries for missions.

---

## 8. Locked Decisions & Open Questions

### Locked Decisions (D1–D12)
- **D1 — Reuse Plan 44's tables.** `pilot_missions` and `mission_faction_effects` are the source. No new mission table.
- **D2 — Missions is its own top-level nav entry,** view id `missions`, pinned directly under Dashboard (`NavRail.tsx:353-356`) and outside every group. Reason: Dylan wants Missions fully separate from Factions, so it does not go in "System & BGS". Dashboard is the only existing ungrouped top-level entry, and the code comment there avoids a redundant single-item group, so Missions joins that pinned block rather than forming a new group. It is not a pilot-status view of one system, and it is the first piece of the cross-activity contribution vision, so it does not belong inside Colony Ops or Comms either.
- **D3 — One view: active missions on top, history below** (amended by D13). The history section holds Completed, Failed and Abandoned, matching the stored `status` values. Failed and Abandoned stay distinguishable because the journal distinguishes them, shown with a light status filter rather than separate views.
- **D4 — Show stored fields that are hidden today:** reward credits, expiry, target faction, destination station, wing flag, commodity and count, cargo progress, origin and destination, accepted and closed times.
- **D5 — Store the missing reward fields locally:** `Donation` and `Donated`, `MaterialsReward`, and `CommodityReward` when present, as additive columns on `pilot_missions`. Donations are shown as "Donated", not as reward credits.
- **D6 — Fill the new columns with a one-time replay of the journals into the mission tables only,** guarded by a new `app_settings` key, following Plan 44's backfill. It must not touch `journal_cursor`, `pilot_state` or `pilot_finance_events`.
- **D7 — Faction ties link to the existing Factions view:** clicking an issuer, target faction or effect faction opens `factions` on the `roster` tab through `setActiveView` and `applyPageSubTab("factions", "roster")`. No per-faction detail page exists, so none is added.
- **D8 — The Mission Influence Ledger moves from the Factions page to the Missions tab.** Remove `<MissionInfluencePanel />` from `FactionsPage.tsx:336-337` and render the same full panel on the Missions page, unchanged in behaviour. The Factions page may keep one small link that opens Missions. The Squadron summary (`SquadronPage.tsx:686-687`) stays as it is; it does not conflict.
- **D9 — Local only.** No Supabase table, sync or migration. `0013_npc_encounters.sql` stays on hold and is never applied. The D16 visibility toggle is stored locally and does not change this.
- **D10 — No commit or push** as part of implementation.
- **D11 — Intentional missions only.** Tracking covers mission contracts the pilot deliberately accepted, as recorded by the journal mission events Plan 44 already captures (`MissionAccepted`, `MissionCompleted`, `Missions`, `CargoDepot`, `MissionFailed`, `MissionAbandoned`, `MissionRedirected`). No other pilot activity is recorded for missions, and no new event capture is added.
- **D12 — Minimal contribution hook only.** Plan 76 adds a local per-pilot mission summary in the same shape as the existing contribution stats (counts and totals). It does not build the unified contribution, rewards and promotions system, and adds no shared abstraction layer.

### Decisions from Dylan's Answers (D13–D18, 2026-12-28)
- **D13 — One view, active on top, history below (answers Q1).** The Missions page is a single view: active missions on top, and a history section below listing Completed, Failed and Abandoned missions. Light display filters only (status within history, faction, system, time window). No clutter; keep it simple. This amends D3's separate status views.
- **D14 — History defaults to 7 days, with all time available (answers Q2).** The history section uses the existing ledger window selector 24h / 7d / 30d / all (`db/bgs_missions.rs:70, 178-183`; `MissionInfluencePanel.tsx:19-21`), defaulting to 7 days, with "all" as the all-time option. Active missions are not limited by the window.
- **D15 — Passenger missions get their own sub-tab (answers Q3).** Store `PassengerMission` from the `Missions` snapshot as one more local column on `pilot_missions` (`passenger_mission INTEGER`, nullable: 1 passenger, 0 not, NULL unknown). The Missions page gets two sub-tabs, **Missions** and **Passengers**. The Missions sub-tab lists missions whose flag is 0 or NULL; the Passengers sub-tab lists flag 1, with the same active-on-top, history-below layout. The flag is kept as data, not hard-wired into the layout, so the Passengers sub-tab can be merged into a shared category later. Checked read-only on 2026-12-28: `PassengerMission` appears in 19 `Missions` snapshots and never on `MissionAccepted`, and it is never `true` in Dylan's 40 journals, so the Passengers sub-tab will show its empty state on current data.
- **D16 — Basic local show/hide toggle for squadron visibility (answers Q4).** Keep it simple: a per-mission show/hide toggle and one per-pilot master show/hide toggle that control what the squadron would see. Both are stored locally (a nullable `squadron_visible INTEGER` column on `pilot_missions`, and `app_settings` key `missions_squadron_visible`), hidden by default, following Plan 15's private-by-default rule. Nothing is uploaded; the flags are the hook Plan 78 uses for squadron sharing. No deep per-pilot sharing controls, payout hiding or squadron-assigned objectives in Plan 76; those belong to Plan 78. D9 (local only, no Supabase) stands.
- **D17 — Engineering tab is its own plan (answers Q5).** Not built in Plan 76. See [[77-dedicated-engineering-tab|Plan 77]], `plans/backlog/77-dedicated-engineering-tab.md`.
- **D18 — Unified contribution, rewards and promotions system is its own umbrella plan (answers Q6).** Not built in Plan 76. See [[78-unified-corporation-contribution-rewards-promotions|Plan 78]], `plans/backlog/78-unified-corporation-contribution-rewards-promotions.md`.

### Open Questions for Dylan
None open. Q1–Q6 are answered and locked as D13–D18 above. The earlier Q1 (keep the mission lists inside the Factions ledger?) was answered by Dylan's revision: no, separate entirely (D8).

---

## 9. Related Tabs and Follow-ups

- **Dedicated Engineering tab: [[77-dedicated-engineering-tab|Plan 77]]** (`plans/backlog/77-dedicated-engineering-tab.md`, D17). Promote Plan 47's Engineering Bench (`src/components/mining/EngineeringBenchTab.tsx`, Mining sub-tab at `MiningPage.tsx:650-651`) to its own top-level nav entry. Engineering contributions, such as materials used in crafts (`engineering_crafts.ingredients_json`) and synthesis (`synthesis_log.materials_json`), could feed the unified stats system later.
- **Umbrella plan: global squadron statistics, rewards and promotions: [[78-unified-corporation-contribution-rewards-promotions|Plan 78]]** (`plans/backlog/78-unified-corporation-contribution-rewards-promotions.md`, D18). One contribution-and-reward framework across mining, missions, colonization, hauling and later engineering, so the squadron can operate as a corporation: per-pilot contribution statistics, who is contributing and who is not, rewards, and promotions tied to the squadron ranks Plan 46 shows. It must decide cloud sync (today only hauler claims sync per pilot; contributions, mining, missions and engineering are local), the privacy of opted-in sharing, and the squadron dashboard. Recorded in `plans/IDEAS.md`.

---

## 10. Milestones

### M76.1 — Local data: reward, passenger and visibility columns, and replay
- In `ensure_bgs_missions_schema` (`db/bgs_missions.rs:20`), add nullable columns to `pilot_missions`: `donation TEXT`, `donated INTEGER`, `materials_reward_json TEXT`, `commodity_reward_json TEXT`, `passenger_mission INTEGER` (D15) and `squadron_visible INTEGER` (D16). Use the same PRAGMA-then-ALTER pattern as `ensure_column` (`db/mod.rs:222-236`), since `CREATE TABLE IF NOT EXISTS` does not add columns to an existing table.
- `MissionAccepted`: store `Donation` as text exactly as written (it appears as a string in the Plan 44 fixture).
- `MissionCompleted`: store `Donation`, `Donated`, `MaterialsReward` (array) and `CommodityReward` (array) when present.
- `Missions` snapshot: store each `Active` entry's `PassengerMission` flag when present (`journal/bgs_missions.rs:355-368`). Leave it NULL when absent.
- Add the per-pilot master flag `missions_squadron_visible` in `app_settings` (`db/mod.rs:394`), default off. The replay must never overwrite `squadron_visible`.
- One-time replay guarded by `app_settings` key `missions_rewards_backfill_v1`, reusing the Plan 44 replay loop (`journal/bgs_missions.rs:530-575`) without its reset, so existing rows are updated in place and nothing is deleted.
- Extend `MissionRecord` and `row_to_mission` (`db/bgs_missions.rs:294-323`) and the TS type (`types.ts:1218-1246`) with the new fields.
- No new journal events are captured (D11).

### M76.2 — Read path
- Reuse `get_mission_ledger` with the existing `status` and `window` filters. Active missions come from `activeMissions` and ignore the window. The history section reads `missions` for the closed statuses with `window: "7d"` by default, and the user can pick 24h, 30d or all (D14).
- History rows are `missions` with `status` in `complete`, `failed` or `abandoned`; the light status filter narrows them.
- Return `passengerMission` and `squadronVisible` on each record so the page can split the Passengers sub-tab and show the toggle.
- Add a small local command (or reuse an existing settings command) to set `squadron_visible` on one mission and the per-pilot `missions_squadron_visible` flag. Local SQLite only (D9).
- No new ledger command unless the implementer finds the 300-row cap on `missions` (`db/bgs_missions.rs:549`) is reached; current data has 74 rows.

### M76.3 — Missions page
- New `src/components/status/MissionsPage.tsx`, next to `FactionsPage.tsx`. Inspect `MissionInfluencePanel.tsx` first and reuse its helpers' behaviour (title, dates, cargo progress, step chips, status tones) and the Plan 74 UI primitives and tokens.
- Sub-tabs **Missions** and **Passengers** (D15), registered for the bridge like other page sub-tabs.
- One view per sub-tab (D13): **Active** section on top with its count; **History** section below with Completed, Failed and Abandoned, counts, a light status filter, faction and system filters from `ledger.factions` and `ledger.systems`, and the window selector defaulting to 7 days with all time available (D14).
- Each mission row or card: title, status, issuer faction, target faction, origin and destination system/station, accepted, expiry (Active) or closed time, wing flag when true, commodity and count, cargo progress when present.
- Rewards: reward credits, donated amount, material rewards (localised name, category, count), commodity rewards when present, and the accepted influence/reputation steps.
- Faction effects on completed missions: faction, system, influence and reputation steps, as the ledger shows them.
- Empty states per section, including "No active missions." and "No missions in this period.", and "No passenger missions recorded." on the Passengers sub-tab. Refresh on `journal://updated`, as the ledger does (`MissionInfluencePanel.tsx:103-122`).
- Works with Nadir off and in Local-Only Mode.

### M76.4 — Move the Mission Influence Ledger and faction ties
- Render the full `<MissionInfluencePanel />` on the Missions page, below the mission views, keeping its filters, tallies, estimate toggle and rebuild button.
- Remove it from `FactionsPage.tsx:336-337`. Optionally add one small "Missions" link on the Factions roster tab that calls `setActiveView("missions")`.
- Leave `SquadronPage.tsx:686-687` unchanged.
- Issuer, target faction and effect faction names are buttons that call `setActiveView("factions")` and `applyPageSubTab("factions", "roster")`.

### M76.5 — Nav and view registration
- Add `"missions"` to `NavSection` (`types.ts:5-28`).
- Add a `MISSIONS_ITEM` (`{ id: "missions", label: "Missions" }`) and render it in the pinned top block directly under Dashboard (`NavRail.tsx:353-356`), outside `PRIMARY_GROUPS`. Apply the same hidden-workspace rule the groups use (`:363-365`).
- Render `<MissionsPage />` in `App.tsx` beside the factions route (`App.tsx:450`).
- Add `missions` to `VALID_NAV_SECTIONS` (`controlBridge.ts:22-46`), `WORKSPACE_KEYBIND_TARGETS` (`keybinds.ts:11-32`) and `HIDEABLE_WORKSPACES` (`uiPrefs.ts:113-128`), and to the bridge view list description (`control_bridge.rs:582`).

### M76.6 — Local per-pilot mission summary
- Add mission totals for the local pilot, computed from `pilot_missions`: counts by status (active, complete, failed, abandoned), total reward credits on completed missions, and total donated. Use the same flat counts-and-totals shape as `MultiDisciplineStats` (`db/mod.rs:3816-3828`).
- Show it as a small summary strip at the top of the Missions page. Do not add it to the Roster telemetry strip, and do not sync it (D9, D12).
- Return it from `get_mission_ledger` as extra fields on `MissionLedger`, so no new command is needed.

### M76.7 — Local squadron-visibility toggle
- Each mission row gets a simple show/hide control labelled for squadron visibility; the page header gets one per-pilot master show/hide control (D16). Both default to hidden.
- A mission counts as visible to the squadron only when the master flag and its own flag are both on. Show that state plainly; do not upload anything.
- No payout hiding, per-pilot sharing matrix or objective assignment (Plan 78).

### M76.8 — Tests
Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.

**Rust (`cargo test --jobs 2`)**
- `MissionAccepted` with `Donation` stores it; `MissionCompleted` with `Donated` stores it.
- `Missions` snapshot stores `PassengerMission` when present; absent stays NULL.
- Visibility flags default to hidden, and the reward replay does not overwrite `squadron_visible`.
- `MissionCompleted` with `MaterialsReward` array stores the JSON with name, category and count; `CommodityReward` stored when present; absent fields stay NULL.
- Existing rows gain the new columns on an older database without losing data.
- Reward replay fills the new columns, runs once, and leaves `journal_cursor` and `pilot_finance_events` unchanged.
- `get_mission_ledger` with `status` returns only that status, and records include the new fields.
- Mission summary counts by status, reward total and donated total match the rows.
- Non-mission events do not create mission rows.
- Existing Plan 44 tests still pass.

**Vitest (`npx.cmd vitest run --maxWorkers=2`)**
- Missions page renders Active on top and History below, puts missions in the right section, and defaults the history window to 7 days with all time selectable.
- Missions page renders the moved Mission Influence Ledger; the Factions roster tab no longer renders it.
- Reward credits, donated amount and material rewards render; raw steps are not turned into percentages.
- Clicking a faction calls the Factions navigation with the roster tab.
- Passenger missions (flag 1) appear only on the Passengers sub-tab; flag 0 and NULL stay on the Missions sub-tab.
- The per-mission and per-pilot visibility toggles default to hidden and persist locally.
- `missions` is accepted by `VALID_NAV_SECTIONS`.
- `tsc --noEmit` clean.

---

## 11. Files to Touch
- `src-tauri/src/db/bgs_missions.rs` (columns, record fields, replay flag, mission summary, visibility flags)
- `src-tauri/src/journal/bgs_missions.rs` (store `Donation`, `Donated`, `MaterialsReward`, `CommodityReward`, `PassengerMission`; one-time replay)
- `src-tauri/src/commands.rs` for the local visibility toggle command, and if the replay needs a startup or manual hook alongside the Plan 44 backfill
- `src/lib/types.ts`, `src/lib/ipc.ts` if needed
- New `src/components/status/MissionsPage.tsx`
- `src/components/status/FactionsPage.tsx` (remove the ledger, optional link)
- `src/components/shell/NavRail.tsx`, `src/App.tsx`
- `src/lib/bridge/controlBridge.ts` (view list and the Missions / Passengers sub-tabs), `src/lib/keybinds.ts`, `src/lib/uiPrefs.ts`, `src-tauri/src/control_bridge.rs`
- New Vitest file for the Missions page
- `plans/README.md` on promotion
- Not touched: `supabase/migrations/*`, `MissionInfluencePanel.tsx` (moved, not rewritten), `SquadronPage.tsx`, `MiningPage.tsx`, the finance write in `parser.rs`, directory layout.

---

## 12. Acceptance Criteria
1. The left nav shows **Missions** as a top-level entry directly under Dashboard, not inside "System & BGS", and opens the Missions page.
2. The Factions page no longer shows the Mission Influence Ledger; the ledger appears on the Missions page with the same behaviour. The Squadron summary is unchanged.
3. The page is one view with Active on top and History (Completed, Failed, Abandoned) below; on current data Active shows 3, and History with all time shows 71 completed, with Failed and Abandoned empty. History opens on 7 days.
4. Each mission shows its stored reward credits, expiry, target faction, destination station, wing flag, commodity and cargo progress where present.
5. Donation missions show the donated amount; the one mission with `MaterialsReward` shows "Classified Scan Databanks", Encoded, 12.
6. Completed missions show their faction effects with raw influence and reputation steps.
7. Clicking an issuer, target or effect faction opens the Factions view on the roster tab.
8. Only mission-contract events create or change mission rows; no other activity is recorded.
9. The Passengers sub-tab lists only missions with `passenger_mission = 1`; on current data it shows its empty state.
10. Each mission and the page have a local squadron-visibility toggle, hidden by default; nothing is uploaded.
11. The Missions page shows the local per-pilot mission summary.
12. The reward replay runs once and does not change `journal_cursor` or `pilot_finance_events`. Finance rows are otherwise unchanged.
13. No Supabase migration is written or applied.
14. `cargo test --jobs 2`, `npx.cmd tsc --noEmit` and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 13. Out of Scope
- The single `mission_completed` finance row against 22 missions with `reward > 0` (Section 3.4). Separate observation; not investigated here.
- Supabase sync or sharing of missions.
- The unified contribution, rewards and promotions system and the squadron dashboard, including deeper sharing controls, payout hiding and squadron-assigned objectives ([[78-unified-corporation-contribution-rewards-promotions|Plan 78]]).
- A dedicated Engineering tab ([[77-dedicated-engineering-tab|Plan 77]]).
- Mission expiry notifications.
- Any release build; builds follow the current batch rule.
