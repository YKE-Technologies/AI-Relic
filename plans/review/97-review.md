# Plan 97 Review — Faction Support & Donation Mission Ledger

**Reviewed:** 2027-01-02
**Status:** Verified & Promoted to `plans/completed/`

## Scope Shipped
1. **Local & Global Per-Faction Donation Engine (`src-tauri/src/db/bgs_missions.rs`, `supabase/migrations/0024_faction_donations.sql`):**
   - Added `load_faction_donation_ledger(conn, window, include_global)` grouping completed credit (`Mission_AltruismCredits*` / `donated > 0`) and commodity (`Mission_Altruism*`) support contracts by Minor Faction across `24h | 7d | 30d | all` windows with zero double-counting.
   - Added `redact_donation_for_cloud_push` respecting `corp_share_payouts` so credit figures stay private unless opted in.
   - Authored owner-partitioned `supabase/migrations/0024_faction_donations.sql` (`ytec_pilot_faction_donations`, strict `is_approved_ytec_member()` + owner-write RLS, `anon` revoked) and local SQLite cache table `squadron_faction_donations`.
2. **Tauri IPC & UI (`src-tauri/src/commands/journal_suites.rs`, `src/lib/ipc/journalSuites.ts`, `FactionDonationsPanel.tsx`, `MissionsPage.tsx`):**
   - Exposed `get_faction_donation_ledger` via Tauri IPC.
   - Built `<FactionDonationsPanel />` inside `Missions -> BGS Ledger` displaying Total Credits Donated, Credit Contracts, Cargo Donated, Top Faction, and proportional per-faction bars aware of the Local / Global YTEC toggle.

## Verification
- `npx.cmd tsc --noEmit`: 0 errors.
- `npx.cmd vitest run`: 89/89 files, 505/505 tests passed.
- `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`: 201/201 passed (including `plan97_donation_tests`).
