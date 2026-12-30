---
id: 88
title: "Squadron v1.0 Launch Readiness: NavRail Polish, Zero-Friction Onboarding, Shared Roleplay Sync, Runtime Hygiene & 2-Account QA Gate"
status: planned
target_version: v2.0.0-rc1
priority: P0
ai_connectivity: None
depends_on: [52, 64, 78, 80, 85, 86, 87]
shipped_modules:
  - src/components/shell/NavRail.tsx
  - src/components/shell/WelcomeSignInModal.tsx
  - src/components/social/SquadronPage.tsx
  - src/components/social/MemberApprovalsPanel.tsx
  - src/components/social/SquadronInitiativesPanel.tsx
  - src/components/social/FlightChroniclePanel.tsx
  - src/components/trade/TradePage.tsx
  - src/lib/ipc.ts
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/db/chronicle.rs
  - src-tauri/src/commands.rs
  - supabase/migrations/0015_squadron_roleplay.sql
  - docs/SQUADRON_RELEASE_GUIDE.md
  - rebuild-ai-relic.bat
tags: [plan, release-gate, onboarding, navrail, supabase, e2ee, polish, qa]
updated: 2026-12-30
---

> **Antigravity Prompt:** Implement Plan 88 (`plans/backlog/88-squadron-v1-launch-readiness-and-multi-user-polish.md`) milestone-by-milestone as the Squadron First-Release Gate: (M88.1) Fix NavRail top clipping by pinning `Dashboard` above the scroll region, disambiguate duplicate icons (`Galactic Map`, `Planetary`, `Planning`, `Territory`), and unify labels (`System Economy`, `Squadron` bottom group, `Comms`); (M88.2) Support build-time `.env.production.local` Supabase URL/anon injection for 1-click Discord onboarding, add an in-app Architect `MemberApprovalsPanel` in `Squadron -> Charter` (using existing `0014` RLS on `ytec_members` + auto channel-key re-wrap on approval), and add approval re-check in `WelcomeSignInModal`; (M88.3) Draft `supabase/migrations/0015_squadron_roleplay.sql` (strict `0014`-grade RLS) and wire opt-in cloud sync for Squadron Initiatives, shared Flight Logs (`squadron_shared = true` only), and Squadron Events/RSVPs with explicit `"Local Only"` vs `"Synced with YTEC"` badges; (M88.4) Polish Day-1 fresh-pilot empty states across Trade, Dashboard, Missions, Hauling, and Roster; (M88.5) Eliminate `sync_live_presence` slow-IPC log spam by separating local vs network latency thresholds in `invokeTracked` and stripping internal jargon from user-facing copy; (M88.6–M88.8) Execute the 2-account E2EE/Presence/Sync QA runbook, run `theme-smoke` across top themes and zoom tiers, align release versions, and write `docs/SQUADRON_RELEASE_GUIDE.md`. Do NOT apply Supabase migrations without explicit user confirmation.

# Plan 88: Squadron v1.0 Launch Readiness & Multi-User Polish Gate

## Objective & Motivation

Single-pilot operation (Missions, Hauling, Planning, Engineering, Mining, Trade, Maps, Themes, and Zero-AI release isolation) is mature, yet five specific gaps block confident handoff to **YKE Technologies** squadron members:

1. **Onboarding & Approval Friction:** Fresh installs currently prompt squadmates to paste a raw Supabase URL and publishable key unless pre-bundled, and approving new members requires manual SQL in the Supabase dashboard.
2. **NavRail Clipping & Icon/Label Drift:** Scrolling 21 entries pushes `Dashboard` off-screen and slices the `MAPS` header in half at the top border; `Planetary` and `Planning` duplicate `Compass`; `Galactic Map` uses `Sparkles`; `Overview` collides with `Dashboard`; `Forums` vs `Comms` drift across views.
3. **Local-Only vs. Shared Squadron Expectation Trap:** Squadron Initiatives, Flight Chronicles, and Squadron Events (Plan 87) currently live only in local SQLite. Handing the app to squadmates without either syncing them cleanly or clearly labeling local-vs-shared scope creates immediate confusion.
4. **Live Runtime Log Noise & Day-1 Empty States:** `sync_live_presence` spams slow-IPC warnings every 15 seconds (`516–2,093 ms`) into `app.log`, and fresh pilots with zero docked `Market.json` captures or non-HIP-88323 locations hit bare tables without Day-1 guidance.
5. **Untested 2-Account Multi-User Flows:** E2EE channel key wrapping, encrypted DMs, Realtime unread badges, live multi-system presence, and Voice Wing P2P have not yet been verified between two real accounts.

---

## Open Decisions (Confirm Before M88.3 & M88.8)

- **D1 (Cloud Roleplay Sync Scope):** Apply `0015_squadron_roleplay.sql` to live YTEC Supabase so **Squadron Initiatives**, opt-in shared **Flight Logs**, and **Squadron Events/RSVPs** sync across members before first release (recommended), OR ship v1.0 with those three explicitly badged `"Local Preview"` and defer `0015` to v1.1?
- **D2 (Plan 78 Contribution Sync):** Keep Plan 78's personal contribution/recognition ledger local-only for v1.0 (honoring Plan 78's privacy hold) or include opt-in rollup sync in the same release?
- **D3 (Release Version Number):** Tag the first public squadron release as `v1.0.0` (resetting from internal `1.2.1`), `v1.5.0`, or `v2.0.0`?

---

## Milestones

### M88.1: NavRail Architecture, Iconography & Label Unification
- **Pin `Dashboard` Above Scroll Region (`src/components/shell/NavRail.tsx`):** Move the `Workspaces` collapse bar and `Dashboard` anchor into a non-scrolling top header block above the scrollable `<nav>` so `Dashboard` is always 1 click away and `MAPS` never clips at the top edge.
- **Tighten Vertical Rhythm:** Trim excess group vertical gap (`gap-2` -> `gap-1.5`) and add a subtle top/bottom fade mask on the scroll container so overflow reads intentionally rather than slicing text mid-letter.
- **Disambiguate Icons:**
  - `Galactic Map`: replace `Sparkles` with `Telescope` or `Orbit` (distinct from AI iconography).
  - `Planetary`: replace `Compass` with `Globe` / `MapPin`.
  - `Planning`: keep `Compass` (or `DraftingCompass` / `Layers`).
  - `Territory`: `Map` (distinct from `Planning` and `Planetary`).
- **Unify Nomenclature Across App:**
  - `System & BGS -> Overview` -> `System Economy` (matches `economy` view and eliminates collision with `Dashboard`).
  - Bottom docked section header `Comms` -> `Squadron` (contains `Comms`, `Gallery`, `Squadron HQ`, `Roster` — matching the exact label used on Dashboard, TitleBar, and CommsDrawer!).
- Update any snapshot/source tests referencing old NavRail labels (`NavRail.tsx` / `plan55FrontendShell.test.ts` / `uiTokenAudit.test.ts`).

### M88.2: Zero-Friction Squadmate Onboarding & In-App Architect Approval Queue
- **Build-Time Bundled Squadron Endpoint (Zero Secrets):**
  - Add `.env.example` documenting `VITE_YTEC_SUPABASE_URL` and `VITE_YTEC_SUPABASE_ANON_KEY` (public anon publishable key only; never service role key) and ensure `.env.production.local` stays in `.gitignore`.
  - Update `WelcomeSignInModal.tsx` so when bundled config is present, squadmates see a single clean **Sign in with Discord** (or **Email & Password**) flow with zero manual URL/key prompts, plus a collapsible `"Use a different server"` link for self-hosters.
  - Add a 1-click **"Check Approval Status"** refresh button on the pending-approval state so newly approved members do not have to guess when to retry.
- **In-App Architect Member Approval & Role Queue (`src/components/social/MemberApprovalsPanel.tsx`):**
  - Add Rust commands `list_ytec_members_admin` and `set_ytec_member_approval` in `commands.rs` / `ytec_client.rs` calling `public.ytec_members` using the user's authenticated JWT (governed strictly by existing `0014_rls_hardening.sql` `is_ytec_architect()` RLS policies — zero service key ever on client!).
  - Mount `MemberApprovalsPanel` inside `Squadron -> Charter` strictly when `activeProfile.role === "architect"`.
  - Shows pending applicants (`Discord Handle`, `CMDR Name`, `Approval ID`, `Requested At`) with 1-click **Approve (Hauler)**, **Approve (Architect)**, and **Decline** buttons, plus a role manager for existing approved members.
  - **Auto E2EE Key Provisioning on Approval:** After approving a member who already uploaded their X25519 public key (or on the next sync once they sign in), surface a 1-click **"Wrap Channel Key for New Member"** action (reusing Plan 13/23 `rotate_squadron_channel_key` / envelope wrap) so they can decrypt `#colony-ops` immediately.

### M88.3: Shared Squadron Cloud Sync for Initiatives, Flight Chronicles & Events (`0015_squadron_roleplay.sql`)
- **Supabase Migration (`supabase/migrations/0015_squadron_roleplay.sql` — applied only after D1 approval):**
  - Tables:
    - `public.ytec_squadron_initiatives` (`id`, `squadron_id`, `code`, `title`, `narrative_brief`, `division`, `sponsor_faction`, `activity_kind`, `target_system`, `target_commodity`, `target_amount`, `unit`, `manual_progress`, `status`, `starts_at`, `ends_at`, `created_by`, `updated_at`, `deleted_at`)
    - `public.ytec_initiative_contributions` (`initiative_id`, `user_id`, `cmdr_name`, `contributed_amount`, `updated_at`, PK `(initiative_id, user_id)` — opt-in per-pilot journal contribution rollups so the Squadron Initiative bar reflects the whole squadron!)
    - `public.ytec_flight_logs` (`id`, `squadron_id`, `author_user_id`, `cmdr_name`, `entry_kind`, `title`, `body`, `division`, `system_name`, `body_name`, `ship_name`, `tags_json`, `initiative_id`, `pinned`, `logged_at`, `updated_at`, `deleted_at`) — **ONLY rows where `squadron_shared = true` ever upload; private logs never leave SQLite!**
    - `public.ytec_squadron_events` + `public.ytec_event_rsvps` (`event_id`, `user_id`, `cmdr_name`, `rsvp_status`, `updated_at`) so every member sees live `"4 Going · 2 Tentative"` headcounts.
  - Strict `0014`-grade RLS on every table: `REVOKE ALL FROM anon`, `TO authenticated`, `(SELECT auth.uid())`, `public.is_approved_ytec_member()` read/write scoped to author or `is_ytec_architect()` for directives, plus indexes on FKs and `updated_at`.
- **Rust Sync Engine (`src-tauri/src/sync/ytec_client.rs` & `db/chronicle.rs`):**
  - Extend `sync_global_state` with newest-wins timestamp checks (`updated_at`), tombstone deletes (`deleted_at`), and hard `localOnlyMode` short-circuiting.
  - Add unmistakable `"Local Only"` / `"Shared · YTEC Sync"` status pills on Initiatives, Flight Logs, and Events in the UI so no pilot ever mistakes local draft state for shared state.

### M88.4: Fresh-Pilot Day-1 Empty States & Non-HIP-88323 Ergonomics
- Audit all operational pages against a completely fresh SQLite DB (0 journals, 0 docked markets, 0 active missions, local-only mode AND signed-in mode):
  - **Trade Desk & Market Book (`TradePage.tsx`):** Add a clear Day-1 empty-state card explaining that docking at stations in Elite Dangerous automatically captures live two-sided `Market.json` quotes into your local order book, with a quick shortcut to **Commodities** (which supports read-only Spansh/Ardent market queries immediately).
  - **Dashboard (`DashboardPage.tsx`):** When `journalStatus.filesTracked === 0`, surface a compact **Locate Elite Dangerous Journals** banner pointing straight to `Settings -> Journals & Status` instead of silent `"--"` readouts.
  - **Missions / Passengers / Hauling / Mining / Engineering:** Ensure every empty state has a crisp 1-sentence explanation of what in-game action populates it (e.g., accepting contracts, docking at a colonization depot, prospecting rings, visiting engineers).
  - **Non-HIP-88323 Pilots:** Verify that a squadmate parked 150 LY away sees their live system cleanly in `FlightStatusStrip`, `TitleBar`, `Profile`, and `Galactic Map` without any broken assumptions that they are physically in HIP 88323.

### M88.5: Runtime Stability, Slow-IPC Noise Elimination & Diagnostics Hygiene
- **Fix `sync_live_presence` Slow-IPC Spam (`src/lib/ipc.ts`):**
  - Classify network-bound commands (`sync_live_presence`, `sync_global_state`, `sync_ytec_territory`, `sync_live_galnet`, `query_commodity_sources`, `query_multi_commodity_sources`, `query_colony_reach_candidates`, `probe_dynamic_system`, `hydrate_region_systems`, `import_all_controlled_systems`, `refresh_active_system_astrometry`) with a `NETWORK_IPC_WARN_MS = 4000` threshold while keeping `LOCAL_IPC_WARN_MS = 500` for local SQLite/filesystem commands.
  - Add per-scope rate-limiting in `diagnostics.rs` / `errorReporter.ts` so repeated transient network errors while offline do not inflate `app.log` beyond its rotation budget.
- **User-Facing Copy Sweep:** Audit `WelcomeSignInModal`, `FirstRunGuideCard`, `SettingsPage`, and `ProfileRosterPage` to ensure no internal developer jargon (`SQLite`, `PostgREST`, `RLS`, `0001_ytec_core.sql`, `IPC`) appears outside collapsed Advanced / Diagnostics panels.
- **Crash-Free Startup Audit:** Verify `db::open_and_initialize` and all `ensure_*_schema` migrations pass cleanly both on a brand-new empty DB and on an upgraded v1.2.1 DB (with Rust unit tests covering both paths).

### M88.6: End-to-End Two-Account Multi-User QA Runbook (Mandatory Pre-Ship Gate)
Run and record pass/fail evidence with **two real accounts** (Pilot A = Architect, Pilot B = fresh test account on a separate Windows profile / VM / second PC):
1. **Fresh Install & Onboarding:** Install via NSIS bundle -> verify bundled server config -> Pilot B clicks **Sign in with Discord** (or Email) -> sees clean Pending Approval screen with Approval ID -> Pilot A approves Pilot B in-app via `Squadron -> Charter -> Member Approvals` -> Pilot B clicks **Check Approval Status** -> lands signed-in as approved YTEC member.
2. **E2EE Comms & Channel Key Wrapping:** Pilot A triggers channel key wrap -> Pilot B opens `#colony-ops` and decrypts existing/new messages with zero `"decryption failed"` errors -> both exchange encrypted 1:1 DMs -> verify Realtime unread badge increments and message deletion propagates without resurrecting.
3. **Live Multi-System Presence & Wing:** Both pilots fly or mock-dock -> verify live presence dots and ships appear on `Roster`, `TitleBar`, `Galactic Map`, and `<CommanderChip />`.
4. **Shared Operations & Roleplay:** Pilot A stages a construction slot and charters a Squadron Initiative -> Pilot B sees both after sync -> Pilot B logs a **private** flight log (confirm Pilot A does NOT see it) and a **shared** flight log (confirm Pilot A DOES see it) -> both RSVP to a Squadron Event and see updated counts.
5. **Voice Wing P2P:** Join Voice Wing together -> test Push-to-Talk audio -> leave Voice Wing -> confirm microphone indicator releases cleanly.
6. **Zero-AI Main Release Isolation Check:** Inspect the release `.exe` UI and confirm zero AI Core tab, zero Nadir nav entry, zero Control Bridge panel, zero simulated wing toggle, and `Settings -> Diagnostics` reads `Main Release · Zero-AI Isolated`.

### M88.7: Full-App Visual Polish & Multi-Zoom QA Sweep
- Run `scripts/relic-ctl.ps1 theme-smoke --two-shot` in dev/lab mode across `Containment Monochrome`, `Ion Wake`, `California Salvage`, `Astral Observatory`, `Zaonce Exchange`, and `Deep-Space High Contrast` at `100%`, `125%`, and `150%` WebView zoom.
- Verify `0` horizontal overflows, `0` runtime errors, zero NavRail header clipping, crisp `.relic-prose` rendering on `FlightChroniclePanel`, and balanced Profile & Roster layouts (both solo and with simulated wing).

### M88.8: Release Packaging, Version Alignment & Squadron Distribution Kit
- Align version across `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` per **D3**.
- Build clean Main Squadron Release via `rebuild-ai-relic.bat` (Confirm `VITE_ENABLE_AI_CORE=false`, `VITE_ENABLE_DEV_BRIDGE=false`, Cargo default features `[]`, and all Vitest + Cargo tests green).
- Generate SHA-256 checksums for the NSIS installer and standalone `.exe`.
- Write concise, squadmate-friendly `docs/SQUADRON_RELEASE_GUIDE.md` covering:
  - Installation & Windows SmartScreen explanation (unsigned private squadron build)
  - 1-click Discord Sign-In & Architect approval flow
  - Strict privacy guarantee (zero EDDN / Inara / EDSM / Raven outbound telemetry; Local-Only Mode toggle; private-by-default logs & contributions)
  - How to open the Logs folder (`Settings -> Diagnostics`) if reporting a bug.

---

## Verification Plan
- `npx.cmd tsc --noEmit` exits `0`.
- `npx.cmd vitest run` passes 100% (including new Plan 88 tests covering NavRail pinning/labels, `invokeTracked` network thresholds, bundled onboarding config fallback, and `0015` sync merge/privacy rules).
- `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` passes 100% (including fresh-DB + upgraded-DB boot tests and `chronicle` sync tests).
- `cargo check --manifest-path src-tauri\Cargo.toml --release --jobs 4` passes with zero warnings and zero `ai_core` / `control_bridge` symbols.
- All 6 steps of the **M88.6 Two-Account QA Runbook** signed off before distributing the installer to YKE Technologies.

---

> **Follow-Up Prompt:** Execute Plan 88 (`plans/backlog/88-squadron-v1-launch-readiness-and-multi-user-polish.md`) after confirming Open Decisions D1–D3. Implement M88.1 (NavRail pin/icons/labels), M88.2 (bundled onboarding + in-app Architect Member Approvals), M88.3 (optional `0015_squadron_roleplay.sql` cloud sync or Local Preview badges), M88.4 (Day-1 empty states), and M88.5 (slow-IPC network threshold + copy cleanup). Verify with `tsc --noEmit`, `vitest run`, `cargo test`, `theme-smoke`, and the M88.6 2-account QA runbook, then write `plans/review/88-review.md` and promote Plan 88 to `plans/completed/`.
