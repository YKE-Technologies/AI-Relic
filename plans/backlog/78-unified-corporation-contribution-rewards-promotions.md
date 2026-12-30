---
id: "78"
title: "Unified Corporation Contribution, Rewards and Promotions System: Global Squadron Statistics across Mining, Missions, Colonization and Hauling"
status: ready
approval: pending-dylan
target_version: "v1.7"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[15-squadron-bank-credits-and-ranks]]"
  - "[[45-colonization-timeline]]"
  - "[[46-commander-career-dashboard]]"
  - "[[76-dedicated-missions-tab]]"
  - "[[77-dedicated-engineering-tab]]"
shipped_modules: []
tags: [plan, grok, squadron, contribution, statistics, rewards, promotions, privacy, sqlite, supabase, corporation]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 78 (approval: pending-dylan) and answered Open Questions Q1-Q6. Plans 76 and 77 should land first, because Plan 78 reads Plan 76's local mission summary and visibility flags. Once approved, first read the saved research listed in Section 6 of the plan and do no new research. Then read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\78-unified-corporation-contribution-rewards-promotions.md in full and implement Plan 78 (M78.1-M78.6) following the locked decisions D1-D12 in Section 5: build one local contribution summary per pilot across colonization depot contributions, hauling, mining and missions, with engineering added later, reusing depot_contributions, mining_yield_events, pilot_missions and the existing hauler and multi-discipline stat queries; show it on the Squadron page as a corporation contribution view listing approved squadron members, with members who shared nothing shown as "Not shared" rather than zero; keep everything private by default (Plan 15) and upload a pilot's figures only for the activities that pilot turned on, honouring Plan 76's local mission visibility flags; add the deeper sharing controls deferred from Plan 76 (per-activity sharing, payout hiding, squadron-assigned objectives) as local settings and, only after Dylan approves the sharing design, as server tables; keep ytec_members roles as permissions and treat earned ranks and promotions separately, with promotions recorded manually by an architect until Dylan defines rules; give no automatic credit rewards; build no BGS features; if any server table is proposed, enable RLS on every table, never expose or commit the service role key, write the migration as a new file after 0014 without applying it, and never apply 0013_npc_encounters.sql. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/78-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 78: Unified Corporation Contribution, Rewards and Promotions System

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`) and answers the open questions. Planning only; no app source or database changed.
> **Source:** Dylan (2026-12-28 voice), while revising Plan 76: there needs to be a unified statistics system that is global across the app, so the squadron can operate as an actual corporation in the game universe, with rewards, promotions and contribution tracking. It unifies mining, missions, colonization and hauling, and later engineering, so squadrons can see statistics and who is contributing versus who is not. He approved writing it as its own umbrella plan (Plan 76 Q6) and deferred the deeper sharing controls from Plan 76 (Q4) to it. Dylan frames AI-Relic as built for **iTechnologies Corporation** in a real operational context (`plans/IDEAS.md`, "Corporate BGS intelligence view"). Grounded in a read-only check of `db/mod.rs`, `db/social.rs`, `journal/parser.rs`, `db/bgs_missions.rs`, `db/engineering.rs`, `db/career.rs`, `sync/ytec_client.rs`, `supabase/migrations/0001`, `0002` and `0014`, completed Plans 15, 44, 45, 46 and 47, Plans 76 and 77, `plans/IDEAS.md`, and the saved ED research in Section 6.

---

## 1. Context

Contribution data already exists, but it is split across pages and mostly limited to the local pilot. There is no single place where a squadron sees each member's contribution across activities, and no rewards or promotions tied to contribution.

- Plan 76 builds the Missions tab and a small local per-pilot mission summary, plus local squadron-visibility flags (Plan 76 D12, D16).
- Plan 77 promotes the Engineering Bench to its own tab.
- This plan is the umbrella that brings those pieces, colonization and hauling together.

---

## 2. Verified Current State (read-only, 2026-12-28)

| Area | What exists | Anchors | Per pilot? Synced? |
|---|---|---|---|
| Colonization / hauling | `depot_contributions` (`market_id, cmdr_name, commodity_symbol, commodity_name, amount, timestamp`) | `db/mod.rs:330-341`; written at `journal/parser.rs:2225-2228` with `pilot.cmdr_name`, the local journal's commander | Has a commander name, but it is the local pilot's own journal. Local only; no Supabase table, and sync never reads it |
| Colonization / hauling | Colony Haulage Ledger groups `depot_contributions` by `cmdr_name` (tons, deliveries, last delivery) | `load_hauler_stats` `db/mod.rs:3661-3672`; `sum_delivered_tons_for_cmdr` `db/social.rs:23-25` | Per commander name, local |
| Hauling claims | `hauler_claims` (`cmdr_name`, `owner_user_id`) syncs with `hip88323_hauler_claims` | `db/mod.rs:343-351, 688`; `sync/ytec_client.rs:257, 553-564, 662-691`; RLS `0001_ytec_core.sql:121, 145-146, 179-180` | Per pilot, cloud. Claims are intentions, not delivered contribution |
| Mining | `mining_yield_events` (`timestamp, yield_kind, symbol, display_name, qty, body_name, srv_type`) | `db/mod.rs:495-507` | No commander column: local pilot only |
| Missions | `pilot_missions`, `mission_faction_effects` (Plan 44); Plan 76 adds reward columns, `passenger_mission`, `squadron_visible` and a local mission summary | `db/bgs_missions.rs:23-53`; Plan 76 M76.1, M76.6 | Local pilot only |
| Engineering | `engineer_progress`, `engineering_crafts`, `synthesis_log` (Plan 47) | `db/engineering.rs:27-49` | Local pilot only |
| Cross-discipline | Multi-Discipline Career Telemetry | `MultiDisciplineStats` `db/mod.rs:3816-3828`; `load_multi_discipline_stats` `db/mod.rs:4825` | Local pilot totals |
| Ranks | Plan 46 stores `SquadronStartup` snapshots (`CurrentRank`, `CurrentRankName`) | `db/career.rs:3, 23, 138` | Local pilot's own in-game squadron rank. `SquadronPromotion` / `SquadronDemotion` are not parsed |
| Membership | `ytec_members` (`cmdr_name`, `role` architect/hauler, `approved`); `ytec_user_profiles` | `0001_ytec_core.sql:5-12`; `0002_user_profiles_and_ownership.sql:6-16` | Per pilot, cloud. Roles are permissions, not earned ranks |

**Privacy baseline:** Plan 15 says personal credits remain private by default, with an opt-in toggle before sharing any personal balance on YTEC cloud, and asks for passive, polite statistics only (`plans/completed/15-squadron-bank-credits-and-ranks.md` §4). Plan 46 puts comparing commanders or uploading stats out of scope.

**Sync today:** the sync client reads and writes `colony_regions`, `managed_systems`, `npc_encounters`, `squadron_factions`, `squadrons`, `ytec_channel_keys`, `ytec_members`, `ytec_user_profiles`, `hip88323_*` tables including `hip88323_hauler_claims`. No contribution table syncs. Migrations run `0001`–`0014`; `0013_npc_encounters.sql` is on hold.

---

## 3. Goal and Non-Goals

**Goal:** one contribution statistics system across the app, viewed through the corporation lens, that shows each squadron member's contribution to colonization, hauling, mining and missions (engineering later), shows who is contributing and who is not, and gives the squadron a basis for rewards and promotions, while keeping each pilot's data private until that pilot chooses to share it.

**Non-goals**
- BGS features. BGS activity buckets (Trade, Missions, Bounties, Exploration, Combat; `docs/BGS_AND_TRAILBLAZERS.md:7-13`) are related context only.
- Automatic credit payouts or moving squadron bank funds.
- Changing `ytec_members` permission roles.
- Tracking everything a pilot does. Only intentional, recorded activity counts, consistent with Plan 76 D11.
- Applying any Supabase migration.

---

## 4. Design Outline

### 4.1 Local contribution summary (first, no server work)
One local query returns, for the local pilot, per activity:
- **Colonization / hauling:** tons delivered and delivery count from `depot_contributions`, reusing `load_hauler_stats`.
- **Mining:** refined tons, raw collected, cores cracked, as `MultiDisciplineStats` already computes.
- **Missions:** counts by status, reward credits and donated totals from Plan 76's mission summary.
- **Engineering (later):** see Section 7 gap.

Same flat counts-and-totals shape as `MultiDisciplineStats`. A time window reuses the 24h / 7d / 30d / all selector used by the mission ledger, default 7 days, matching Plan 76 D14.

### 4.2 Squadron view
A contribution table on the Squadron page: one row per approved `ytec_members` member, columns per activity, plus last contribution time. The local pilot's row always shows their own figures. Other members show only what they shared; members with nothing shared show "Not shared", never zero, so privacy is not mistaken for inactivity.

### 4.3 Sharing (opt-in)
- Per pilot, per activity on/off, default off.
- Plan 76's mission flags (`squadron_visible` per mission, `missions_squadron_visible` per pilot) decide which missions count toward the shared mission figures.
- Payout hiding: reward credits and donated amounts are hidden from shared mission figures unless the pilot turns payout sharing on.
- Squadron-assigned objectives: an architect posts an objective (activity, target amount, optional deadline); members opt in to it; progress comes from the same contribution figures. Local first.

### 4.4 Rewards and promotions
- Show each pilot's in-game squadron rank from `SquadronStartup` (Plan 46) as the current rank.
- Promotions are recorded manually by an architect, with a note, until Dylan defines rules. No automatic thresholds.
- Rewards are recognition entries (for example "top contributor this period"), not credit transfers.

### 4.5 Server side (only after Dylan approves sharing)
If squadron-wide sharing is approved, a new migration after `0014` would add a contribution table keyed by `user_id` and activity, and optionally objectives. Requirements: RLS enabled on every new table; a pilot writes only their own rows; approved members read only rows the owner marked shared; architects manage objectives; anon has no access, following `0014_rls_hardening.sql`. The service role key is never exposed client-side or committed. The migration is written, not applied, until Dylan approves applying it. `0013_npc_encounters.sql` is never applied.

---

## 5. Locked Decisions & Open Questions

### Locked Decisions (D1–D12)
- **D1 — One contribution summary, reusing existing queries.** Build on `depot_contributions`, `mining_yield_events`, `pilot_missions` and the existing hauler and multi-discipline stats. No duplicate capture of activity.
- **D2 — Activities:** colonization depot contributions, hauling, mining and missions first; engineering later, after its metrics are defined (Section 7).
- **D3 — Local first.** The local summary and the local pilot's view ship without any server change.
- **D4 — Private by default.** Nothing is shared until the pilot turns sharing on for that activity, following Plan 15. Plan 76's local mission visibility flags are honoured.
- **D5 — "Not shared" is not "not contributing".** Members who share nothing are labelled "Not shared".
- **D6 — Deeper sharing controls live here:** per-activity sharing, payout hiding and squadron-assigned objectives, deferred from Plan 76 Q4.
- **D7 — Roles are not ranks.** `ytec_members.role` stays a permission. Earned ranks and promotions are separate.
- **D8 — Promotions are manual** until Dylan defines rules. No automatic thresholds.
- **D9 — Rewards are recognition only.** No automatic credit payouts or bank movements.
- **D10 — No BGS features.** Relationships are noted only.
- **D11 — Server rules if tables are added:** RLS on all tables; service role key never client-side or committed; new migration written but not applied without approval; never apply `0013`.
- **D12 — No commit or push** as part of implementation.

### Open Questions for Dylan
- **Q1 — Where does the squadron contribution view live?** Default: Squadron page. Alternative: a new top-level "Corporation" entry.
- **Q2 — Should squadron-wide sharing be built in this plan, or only the local view?** Default: local view and local sharing settings in this plan; server tables only after a separate approval of the sharing design.
- **Q3 — Who sees the squadron contribution table?** Default: all approved members see shared figures. Alternative: architects only.
- **Q4 — How are promotions earned?** Default: manual architect record, until rules are defined. Research gap.
- **Q5 — What counts as a reward?** Default: recognition entries only, no credits.
- **Q6 — Which engineering figures count as contribution?** Default: leave engineering out until defined. Research gap.

---

## 6. Existing Research to Leverage
Use saved research only; do no new research.

| File | Relevant to |
|---|---|
| `plans/research/elite-dangerous/journal-event-audit-and-feature-ideas.md` §3.4 (`:267-271`) | Colonization contributions; squadron-bank totals are cumulative and do not show who deposited what |
| same, §3.5 (`:273-278`) | `Statistics`, `Rank`, `SquadronStartup` |
| same, §3.6 (`:280-285`) | Engineering events |
| `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md` §1.1 (`:43-50`), §2.5–2.6 (`:113-127`) | Mission rewards, wing members each get full pay |
| `docs/BGS_AND_TRAILBLAZERS.md` (`:7-13`) | BGS activity buckets, relationship only |
| `docs/TRAILBLAZERS_MANUAL.md` | Colonization facility tiers and tonnage, hauling context |
| `plans/research/elite-dangerous/elite-data-tendrils-and-research-gaps.md` §1.3 (`:62-70`) | Lore vault gaps; background only |
| `plans/completed/15-squadron-bank-credits-and-ranks.md` | Private-by-default credits, planned per-commander multi-discipline stats, squadron rank names |
| `plans/completed/46-commander-career-dashboard.md` | Career stats and squadron rank |
| `plans/backlog/76-dedicated-missions-tab.md` D12, D16, D18 | Mission summary and visibility flags |
| `plans/backlog/77-dedicated-engineering-tab.md` §6 | Engineering figures available later |

---

## 7. Research Gaps
- **Promotions and rank earning:** no saved research on squadron promotion rules or a rewards framework.
- **Engineering contribution metrics:** no saved research on what engineering work counts as squadron contribution.
- **Sharing and privacy practices** beyond Plan 15's private-by-default note.

---

## 8. Milestones

### M78.1 — Local contribution summary
- Add a local query and command returning per-activity counts and totals for the local pilot, with the time window (Section 4.1).
- Read Plan 76's mission summary rather than recomputing it differently.

### M78.2 — Local sharing settings
- Per-activity sharing flags and payout sharing flag in `app_settings`, default off.
- Read Plan 76's mission visibility flags.

### M78.3 — Squadron contribution view
- Inspect the Squadron page before editing. Add the contribution table (Section 4.2), showing only the local pilot's figures until sharing exists.

### M78.4 — Rewards, promotions and objectives (local)
- Show the in-game squadron rank; manual promotion records by an architect; recognition entries; local squadron objectives with opt-in.

### M78.5 — Server sharing (only if Q2 is answered to include it)
- Write, do not apply, a new migration after `0014` per Section 4.5. Sync only opted-in figures, and nothing in Local-Only Mode.

### M78.6 — Tests
Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.
- Summary totals match the source tables for each activity and window.
- Sharing flags default off; nothing is uploaded while off.
- Hidden payouts are excluded from shared mission figures.
- Members without shared data show "Not shared".
- Existing hauler, multi-discipline, mission and engineering tests still pass.

---

## 9. Files to Touch
- `src-tauri/src/db/mod.rs` or a new `src-tauri/src/db/contribution.rs` (summary query)
- `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs` (command registration)
- `src/lib/ipc.ts`, `src/lib/types.ts`
- Squadron page component (inspect first)
- `src-tauri/src/sync/ytec_client.rs` and a new migration only under M78.5
- `plans/README.md` on completion

---

## 10. Acceptance Criteria
1. The local pilot sees one contribution summary across colonization, hauling, mining and missions.
2. The Squadron page shows the contribution table; members without shared data show "Not shared".
3. All sharing is off by default, and nothing is uploaded unless the pilot turns it on.
4. Payouts stay hidden from shared figures unless payout sharing is on.
5. Permission roles are unchanged; promotions are manual records.
6. No BGS feature is added.
7. No Supabase migration is applied; `0013` is never applied.
8. `cargo test --jobs 2`, `npx.cmd tsc --noEmit` and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 11. Out of Scope
- BGS features and the corporate BGS intelligence view (`plans/IDEAS.md`).
- Automatic credit rewards or squadron bank transfers.
- Engineering contribution until its metrics are defined.
- Applying migrations.
- Any release build; builds follow the current batch rule.
