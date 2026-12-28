---
id: "64"
title: "New-User Onboarding: Welcome & Approval Messaging, Account Screen & First-Run Guide"
status: completed
target_version: "v1.6.4"
priority: p1
ai_connectivity: none
identity: Grok
depends_on:
  - "[[53-release-ready-mcp-cli-and-view-control]]"
shipped_modules: []
tags: [plan, grok, onboarding, auth, account, settings, ux, copy]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/64-new-user-onboarding-account-screen-and-approval-ux.md in full, then implement Plan 64 (M64.1-M64.4) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 64 in plans/backlog/ for Grok review in plans/review/64-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 64: New-User Onboarding — Welcome & Approval Messaging, Account Screen & First-Run Guide

> **Identity: Grok**
> **Status:** Completed and verified on 2026-12-28.
> **Priority:** P1 — highest priority in the backlog. These items block a brand-new pilot from getting started.
> **Source:** 2026-12-28 new-user walkthrough of AI-Relic (welcome/sign-up flow read from code, live UI judged from Local Control Bridge screenshots), re-verified against live code on 2026-12-28.

---

## 1. Verified Findings (live code, 2026-12-28)

| ID | Severity | Location | Defect & impact |
|---|---|---|---|
| F1 | P1 | `src/components/shell/WelcomeSignInModal.tsx:81` | Welcome header reads `YKE Technologies // Squadron Access`. |
| F2 | P1 | `src/components/shell/WelcomeSignInModal.tsx:98` | Body copy: "Sign in with Discord or Email + Password to sync shared HIP 88323 plans, active depots, live carrier staging, and encrypted squadron Comms. Access is restricted to approved YTEC members." Reads as a closed club tied to one system. |
| F3 | P1 | `src-tauri/src/auth/discord_ytec.rs:371` (Discord sign-in), `:427` (email sign-in) | Unapproved sign-in error: "...authenticated on Supabase (user_id: {}), but is not yet approved on the YTEC member allowlist. Ask a YTEC Architect to approve your account in public.ytec_members, then sign in again." Database table jargon, no explanation of who an Architect is or how to reach one. |
| F4 | P1 | `src-tauri/src/auth/discord_ytec.rs:520` (`pending_approval`), `:542` (`confirm_email`) | Sign-up notices: "Ask a YTEC Architect to approve your account in public.ytec_members..." Same jargon. |
| F5 | P2 | `src/components/shell/YtecEmailAuthForm.tsx:209` | Forgot Password help: "...or ask a YTEC Architect to reset your password in Supabase." |
| F6 | — | `src/components/shell/YtecEmailAuthForm.tsx:213-239` | Approval ID + **Copy ID** button shown after a non-signed-in sign-up. Works well; keep it. |
| F7 | P1 | `src/components/settings/SettingsPage.tsx:383-545` (Settings → YTEC Cloud, sidebar label `:250`) | Cloud tab shows raw server fields: Supabase URL input (`:444-449`), Anon Key input (`:452-459`), "Save Config" (`:470`), and "Schema migration ready at `supabase/migrations/0001_ytec_core.sql` (strict Row-Level Security enforcing allowlisted `approved = true` and `architect`-only plan writes)" (`:526-532`). Reads as an admin panel. |
| F8 | P2 | `src/App.tsx:492-556` (`AppRealtimeAndWelcomeBridge`), `WelcomeSignInModal.tsx:7` (`airelic.welcomeDismissed.v1`) | The only first-run surface is the sign-in modal. Nothing explains what works offline versus what needs a signed-in account. No first-run/onboarding guide exists anywhere in `src`. |
| F9 | — | Contact channel | No squadron Discord invite or Architect contact link exists anywhere in `src` or `src-tauri/src` (only Voice Wing URL validation in `CommsPage.tsx:1250`, `commands.rs:2027-2032`). |

Available account data for M64.2 (`YtecAuthStatus`, `src/lib/types.ts:329-337`): `signedIn`, `configured`, `approved`, `role`, `cmdrName`, `discordHandle`, `supabaseUrl`; `AuthStatusBundle.lastGlobalSyncAt` (`:349`). There is no email field, so the card shows CMDR name and Discord handle.

---

## 2. Scope

**In scope:** F1–F5, F7, F8; keep F6.
**Out of scope:** auth logic, approval rules, RLS/migrations, session storage, Local-Only Mode behavior, the six hardcoded `HIP 88323` Settings labels (Plan 62 M62.4), Settings layout architecture (Plan 63).

---

## 3. Locked Decisions

- **D1 (M64.1) — Welcoming copy:** Replace `:81` with a general-pilot title (e.g. "Welcome to AI-Relic") and `:98` with copy that names no single star system, says the app works fully offline, and describes sign-in as optional squadron sharing rather than "restricted access". Keep the three entry paths (Discord, Email + Password, Continue Offline) unchanged.
- **D2 (M64.1) — Plain approval messages:** Rewrite `discord_ytec.rs:371, 427, 520, 542` and `YtecEmailAuthForm.tsx:209` in plain language. Remove `public.ytec_members`, `Supabase`, and "allowlist" from user-facing text. Keep the user id in the message only where the Approval ID box is not shown; where it is shown (`YtecEmailAuthForm.tsx:213-239`), keep the Approval ID + Copy ID button as is. Status values (`signed_in`, `pending_approval`, `confirm_email`) and approval logic do not change.
- **D3 (M64.1) — How to reach an Architect:** Because no contact link exists (F9), add one short shared hint used by the welcome modal and the pending/reset states, e.g. "A YTEC Architect is a squadron admin who approves new members. Send your Approval ID to a YTEC Architect through your squadron's Discord." Do not hardcode an invite URL that is not in the repo. If Dylan later supplies a contact link, it can be added as an optional link; until then the text hint is the deliverable.
- **D4 (M64.2) — Account card:** Settings → YTEC Cloud opens on a user-facing Account card: signed-in / not signed-in, CMDR name, Discord handle, role and approval state (Approved / Waiting for approval / Not signed in), Discord sign-in and Sign Out, the existing email form when signed out, and last sync time plus the existing Sync button. Rename the panel heading "YTEC Cloud Sync & Auth" (`:388`) to plain "Account & Squadron Sync".
- **D5 (M64.2) — Advanced disclosure:** Move the Supabase URL input, Anon Key input, Save Config, and the `0001_ytec_core.sql` migration note into a collapsed-by-default `<details>` titled "Advanced / Self-Hosted Server". Same handlers (`setYtecSupabaseConfig`), same values; nothing is removed, only relocated. The welcome modal's unconfigured URL/key inputs (`WelcomeSignInModal.tsx:101-117`) stay functional; only their placeholder wording may be softened if bundled config is absent.
- **D6 (M64.3) — First-run guide:** Add a dismissible, non-blocking orientation card (not a modal) shown once per device, persisted in `localStorage` under a new device key (e.g. `airelic.firstRunGuideDismissed.v1`), shown after the welcome modal is dismissed or the user is signed in. Two short lists:
  - **Works offline (Local-Only Mode):** local journals, maps, fleet, mining, construction planning.
  - **Needs a signed-in, approved account:** shared squadron sync, encrypted Comms, live carrier staging.
  Add a "Show getting-started guide" link in Settings (General / Journals & Status) that clears the dismissed flag and reopens the card. No network calls; works identically in Local-Only Mode and Zero-AI Mode; no AI elements.
- **D7 — Coordination:** Plan 62 M62.4 owns the six `HIP 88323` labels in `SettingsPage.tsx` (`:255, 346, 413, 650, 685, 1015`); Plan 64 does not touch them. Plan 63 owns the config registry; the first-run dismissed flag may be registered there later but is plain `localStorage` here.

---

## 4. Milestones

### M64.1 — Rewrite Welcome Pop-up & Approval / Reset Messaging (F1–F5)
- Implement D1, D2, D3 in `WelcomeSignInModal.tsx`, `YtecEmailAuthForm.tsx`, and `discord_ytec.rs`.

### M64.2 — Non-Technical Account Screen in Settings → YTEC Cloud (F7)
- Implement D4, D5 in `SettingsPage.tsx` cloud block (`:383-545`).

### M64.3 — Lightweight First-Run Guide (Offline vs. Online) (F8)
- Implement D6.

### M64.4 — Vitest Coverage
- Welcome modal copy contains no `HIP 88323`, `Squadron Access`, or "restricted".
- Pending / confirm-email / reset help text contains no `public.ytec_members` or `Supabase`, and shows the Architect contact hint; Approval ID + Copy ID still renders.
- Rust: update or add assertions on the rewritten `discord_ytec.rs` messages if existing tests assert the old text.
- Account card renders status fields; Advanced disclosure is collapsed by default and still contains the URL/key inputs and migration note when expanded.
- First-run guide shows on first launch, stays dismissed after dismissal (persisted), and reopens from the Settings link.

---

## 5. Acceptance Criteria

1. Welcome pop-up reads as a general pilot welcome, with no `HIP 88323` or closed-club wording.
2. No user-facing pending, unapproved, confirm-email, or password-reset message contains `public.ytec_members` or `Supabase`; each explains how to reach a YTEC Architect.
3. Approval ID + Copy ID still works after sign-up.
4. Settings → YTEC Cloud shows the Account card first; server URL, anon key, and migration path are only visible inside the collapsed "Advanced / Self-Hosted Server" disclosure and still work.
5. First-run guide explains offline vs. online, is dismissible, persists per device, and can be reopened from Settings.
6. Nadir's 10-tool charter, Zero-AI Mode, and Local-Only Mode are unchanged.
7. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run only when Elite Dangerous is closed). Plan 64 stays in `plans/backlog/` for Grok review in `plans/review/64-review.md`.
