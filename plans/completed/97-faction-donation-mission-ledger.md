---
id: 97
title: "Faction Support & Donation Mission Ledger (Personal & Global Squadron Totals)"
status: done
target_version: v2.1
priority: P2
ai_connectivity: none
depends_on: [44, 76, 81]
shipped_modules:
  - "supabase/migrations/0024_faction_donations.sql"
  - "src-tauri/src/db/bgs_missions.rs"
  - "src-tauri/src/commands/journal_suites.rs"
  - "src/lib/ipc/journalSuites.ts"
  - "src/components/missions/FactionDonationsPanel.tsx"
tags: [missions, bgs, donations, factions, finance, collective-db, ledger]
updated: 2027-01-02
---

# Plan 97: Faction Support & Donation Mission Ledger (Personal & Global Squadron Totals)

> **Antigravity Prompt (Standalone):**
> Implement Plan 97 ([`plans/backlog/97-faction-donation-mission-ledger.md`](plans/backlog/97-faction-donation-mission-ledger.md)): add dedicated **Support / Donation Mission Tracking by Faction** across both local SQLite and the Stage 2 YTEC Collective Database so individual commanders and the squadron can view exact credit and commodity donation totals per Minor Faction (`Mission_AltruismCredits` and `Mission_Altruism` cargo donations). Add `get_faction_donation_ledger(window)` in `src-tauri/src/db/bgs_missions.rs` grouping `pilot_missions` donations by `faction` and `origin_system` (credit donations + commodity ton donations + mission count + INF/REP gained), add owner-partitioned Supabase table `ytec_pilot_faction_donations` (`0024_faction_donations.sql`, respecting `corp_share_payouts` privacy opt-in so credit figures are only shared globally when opted in), and surface a clean **Faction Donations** view inside `MissionsPage` (`BGS Ledger` sub-tab) and `FactionsPage` with Local vs Global YTEC totals and per-pilot breakdowns. Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

---

## 1. Purpose

Support and Donation missions (`Mission_AltruismCredits*` for credit donations and `Mission_Altruism*` for commodity donations) are one of the fastest, highest-leverage BGS levers for boosting Minor Faction influence and reputation during elections, expansions, and boom cycles — and they can quietly consume hundreds of millions of credits across a campaign.

Today `pilot_missions` already captures `donation` (`TEXT`), `donated` (`INTEGER`), `faction`, `commodity`, and `commodity_count`, and aggregates one flat scalar (`total_donated_credits`), **without grouping by Minor Faction** or separating credit vs commodity donations, and without a shared global per-faction tally across YTEC pilots.

---

## 2. Architecture & Privacy-Safe Collective Aggregation

### 2.1 Local Per-Faction Aggregation (`src-tauri/src/db/bgs_missions.rs`)
Add `load_faction_donation_ledger(conn, window)` returning:
```rust
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactionDonationSummary {
    pub faction: String,
    pub major_faction: Option<String>, // aligns with Plan 94 hierarchy
    pub credit_donation_count: i64,
    pub total_credits_donated: i64,
    pub commodity_donation_count: i64,
    pub total_commodity_tons: i64,
    pub top_commodities: Vec<(String, i64)>,
    pub systems: Vec<String>,
    pub last_donated_at: Option<String>,
}
```
- Classification rules (verified against real Frontier journals):
  - **Credit Donation Mission:** `donated > 0` OR `name LIKE 'Mission_AltruismCredits%'` OR (`donation` parses to positive integer).
  - **Commodity Donation Mission:** `name LIKE 'Mission_Altruism%'` AND `name NOT LIKE 'Mission_AltruismCredits%'` AND (`commodity_count > 0` OR `cargo_delivered > 0`).
- Supports the existing time windows (`24h`, `7d`, `30d`, `all`) and filters cleanly by overseen squadron factions (`YKE Technologies`, `Xenological Protection Agency`) vs all factions.

### 2.2 Global Collective Faction Donation Table (`0024_faction_donations.sql`)
Following Stage 2's conflict-free owner-partitioned pattern:
- Table `public.ytec_pilot_faction_donations`:
  - Primary key: `(user_id, window_key, faction)`
  - Columns: `cmdr_name`, `credit_donation_count`, `total_credits_donated`, `commodity_donation_count`, `total_commodity_tons`, `last_donated_at`, `updated_at`
  - **Privacy guard:** `total_credits_donated` is pushed **only** when the pilot's `corp_share_payouts` preference is enabled (otherwise `0`, while mission counts and commodity tons still aggregate safely if opted in — or full local-only when in Local-Only Mode).
  - **RLS:** `SELECT` for `is_approved_ytec_member()`, `INSERT/UPDATE/DELETE` strictly `is_approved_ytec_member() AND user_id = (select auth.uid())`. Two pilots can never overwrite each other's rows; Global totals are `SUM(...)` across approved squadron members!
- Local SQLite cache table `squadron_faction_donations` synced in `sync_global_state` and cleared on sign-out.

### 2.3 UI Integration (`MissionsPage.tsx` & `FactionsPage.tsx`)
- **Missions -> BGS Ledger sub-tab:** Add a clean **Support & Donation Missions by Faction** card featuring:
  - Headline metrics: Total Credits Donated, Support Missions Completed, Commodity Tons Donated, Top Supported Faction.
  - Proportional `MagnitudeBarRow` table grouped by Minor Faction showing Credit Donations, Commodity Tons, Mission Count, and Last Donation date.
  - Respects the active **Local / Global** toggle: Local shows your personal ledger; Global shows the YTEC Collective total per faction + expandable per-pilot breakdown!
- **Factions Page:** Show each Minor Faction's cumulative donation investment pill right beside its BGS influence row (clickable to filter Missions -> History to that faction's support contracts).

---

## 3. Milestones

- **M97.1 — Local Faction Donation Query & IPC:** Implement `load_faction_donation_ledger` in `src-tauri/src/db/bgs_missions.rs` (handling both credit and commodity `Mission_Altruism*` contracts) and expose `get_faction_donation_ledger(window)` IPC.
- **M97.2 — Collective Per-Faction Sync (`0024`):** Author `supabase/migrations/0024_faction_donations.sql` with owner-partitioned RLS + `corp_share_payouts` privacy guard, add SQLite cache `squadron_faction_donations`, and wire into `sync_global_state`.
- **M97.3 — Missions & Factions UI Surfaces:** Render the **Faction Donations** breakdown in `MissionsPage.tsx` (`BGS Ledger`) and inline faction investment chips in `FactionsPage.tsx` (Local vs Global aware).
- **M97.4 — Automated Tests:** Add Rust SQLite tests covering credit + commodity donation grouping, deduplication, and `corp_share_payouts` redaction, plus frontend verification (`tsc`, `vitest`).

---

## 4. Verification Checklist

- [ ] Credit donations (`Mission_AltruismCredits`) and commodity donations (`Mission_Altruism`) are both parsed accurately and never double-counted.
- [ ] Grouping by Minor Faction reconciles 100% with the overall `total_donated_credits` scalar.
- [ ] Pilots with `corp_share_payouts = false` never leak credit figures into `ytec_pilot_faction_donations`.
- [ ] `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` pass.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/97-faction-donation-mission-ledger.md`](plans/backlog/97-faction-donation-mission-ledger.md) completely, then implement Milestones `M97.1` through `M97.4`:
> 1. Implement `load_faction_donation_ledger` in `src-tauri/src/db/bgs_missions.rs` separating credit (`Mission_AltruismCredits` / `donated > 0`) and commodity (`Mission_Altruism`) support missions grouped by Minor Faction across `24h | 7d | 30d | all` windows, and expose `get_faction_donation_ledger` via Tauri IPC.
> 2. Author and apply `supabase/migrations/0024_faction_donations.sql` (`ytec_pilot_faction_donations`, PK `(user_id, window_key, faction)`, strictly owner-write RLS, `anon` revoked), cache locally in `squadron_faction_donations`, enforce `corp_share_payouts` redaction, and wire into `sync_global_state`.
> 3. Add the **Faction Donations** panel to `MissionsPage.tsx` (`BGS Ledger`) and per-faction donation pills to `FactionsPage.tsx` responding cleanly to the Local/Global toggle.
> 4. Add Rust unit tests and run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.
