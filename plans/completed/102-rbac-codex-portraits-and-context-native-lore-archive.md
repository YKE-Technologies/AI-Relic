---
id: 102
title: "Role-Based Access Control (Admin/Moderator/Architect/Member), Global Codex Portraits & Context-Native Lore Archive Redesign"
status: completed
target_version: v2.1
priority: P1
ai_connectivity: low
depends_on: [88, 91, 93]
shipped_modules:
  - supabase/migrations/0026_rbac_and_lore_media.sql
  - src/lib/auth/roles.ts
  - src/components/auth/RoleGate.tsx
  - src/lib/archive/portraitEncoder.ts
  - src/components/archive/LorePortraitSlot.tsx
  - src/components/archive/CodexPage.tsx
  - src/components/archive/TimelineView.tsx
  - src/components/archive/GalnetPage.tsx
  - src/components/archive/TouristBeaconsPage.tsx
  - src/components/archive/FieldLogsView.tsx
  - src/components/archive/WikiEncyclopediaPage.tsx
  - src/components/archive/CorporationsPage.tsx
  - relic-lab/scripts/enrich_lore_seed.py
  - src-tauri/resources/lore_seed.sqlite
  - src/lib/auth/__tests__/plan102RbacAndTimeline.test.ts
tags: [rbac, admin, moderator, codex, portraits, supabase-storage, lore-archive, timeline, ux, design]
updated: 2027-01-01
---

# Plan 102: Role-Based Access Control, Global Codex Portraits & Context-Native Lore Archive Redesign

> **Antigravity Prompt (Standalone):**
> Implement Plan 102 ([`plans/backlog/102-rbac-codex-portraits-and-context-native-lore-archive.md`](plans/backlog/102-rbac-codex-portraits-and-context-native-lore-archive.md)):
> 1. **Role-Based Access Control (`0026_rbac_and_lore_media.sql`, `src/lib/auth/roles.ts`, `<RoleGate />`):** Upgrade `ytec_members.role` to a clean 4-tier hierarchy (`admin`, `moderator`, `architect`, `hauler`) with helper SQL functions (`is_ytec_admin()`, `is_ytec_moderator_or_above()`, `is_ytec_architect_or_above()`) and a declarative frontend `<RoleGate allow={...} />` visibility layer so privileged controls (global media upload, member approvals, moderation, relay config) are only visible to authorized roles while strictly enforced by Supabase RLS.
> 2. **Global Codex Individual Portraits (`ytec_lore_media` + `lore-media` Supabase Storage + SQLite cache):** Allow Admins and Moderators to upload square `256x256` WebP portraits directly onto any Codex Individual (`kb_individuals_*`) or Corporation emblem, synced globally to all approved squadron members with offline SQLite fallback.
> 3. **Unified Chronological Timeline & Context-Native Lore Archive Layouts (aligned with Plan 91):** Fold Cross-Ref Search into a multi-lane chronological **Timeline** unifying Milestones, GalNet, Community Goals, Tourist Beacons, Field Logs, Codex, and Wiki Encyclopedia on one `2026-3312` spine; enrich `field_logs` (Generation Ships, Adamastor/Hesperus, Jameson Crash Site, Formidine Rift) and `community_goals` system names; and give every Lore Archive page its own context-native layout instead of repeating one 3-column clone.
> Verify with Supabase Security Advisors, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

---

## 1. Motivation & Audit Context

The 2027-01-01 Lore Archive audit and architectural review highlighted three coupled needs:
1. **Granular Role Visibility & Global Media Curation:** Currently `ytec_members` only allows `architect` or `hauler`, mixing colony planning permissions with platform administration, moderation, and global content curation (such as uploading portraits for Codex Individuals).
2. **Data Completeness Gaps:** `field_logs` holds only 25 rows (missing Generation Ships, Azimuth/Adamastor/Hesperus, Jameson Crash Site, and Formidine Rift/Zurara logs), all 359 `community_goals` rows lack `system_name`, and `codex_entries` misses several modern key figures (Jerome Archer, Nakato Kaine, Caleb Wycherley/Salvation, Seo Jin-ae, Zachary Rackham).
3. **Context-Native Lore Archive Design:** `Timeline`, `Cross-Ref Search`, `Codex`, `GalNet`, `Tourist Beacons`, `Field Logs`, and `Encyclopedia` currently share an almost identical 3-column master/reader/rail skeleton. Each archive has a different reading and exploration mental model and should be redesigned alongside Plan 91's measured, de-carded layout system.

---

## 2. Architecture & Design

### 2.1 4-Tier Role-Based Access Control (`0026_rbac_and_lore_media.sql`)
Extend `public.ytec_members.role` constraint to:
```sql
CHECK (role IN ('admin', 'moderator', 'architect', 'hauler'))
```
- **`admin`** (Founder / System Admin): Full platform control: promote/demote any role, approve/remove members, upload/delete global Lore/Codex portraits, configure Discord relay, moderate Comms/Gallery, edit Global colony plans, rotate channel E2EE keys.
- **`moderator`** (Community & Lore Moderator): Approve members, moderate/pin Comms & Gallery, upload/curate global Codex portraits and Lore records, manage Squadron Events & Initiatives.
- **`architect`** (Colony Operations Architect): Edit Global Trailblazers colony plans, manage adopted systems/regions, approve haulers, rotate channel E2EE keys.
- **`hauler`** (Approved Squadron Pilot): Standard operational cockpit, hauling, comms, voice wing, reactions, personal logs.

**Server-Side RLS Helpers:**
- `public.is_ytec_admin()` -> `role = 'admin'`
- `public.is_ytec_moderator_or_above()` -> `role IN ('admin', 'moderator')`
- `public.is_ytec_architect_or_above()` -> `role IN ('admin', 'moderator', 'architect')` (backwards-compatible drop-in upgrade for `is_ytec_architect()` so Admins never lose Architect capabilities!).

**Frontend Visibility Layer (`src/lib/auth/roles.ts` + `src/components/auth/RoleGate.tsx`):**
- Capability helpers: `canUploadGlobalMedia(role)`, `canApproveMembers(role)`, `canManageRoles(role)`, `canModerateComms(role)`, `canEditGlobalPlans(role)`.
- `<RoleGate capability="upload_global_media">...</RoleGate>` renders privileged controls cleanly only for eligible roles (zero UI clutter for standard pilots; server RLS enforces every write).

### 2.2 Global Codex Portraits & Archive Media (`ytec_lore_media` + Storage)
- **Supabase Storage bucket:** `lore-media` (public-read or approved-member-read; `INSERT` / `UPDATE` / `DELETE` restricted to `is_ytec_moderator_or_above()`).
- **Metadata table:**
  ```sql
  CREATE TABLE IF NOT EXISTS public.ytec_lore_media (
    target_key TEXT PRIMARY KEY, -- e.g. 'codex:kb_individuals_aisling_duval'
    media_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    credit TEXT NOT NULL DEFAULT '',
    uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ```
- **Client upload pipeline:** Admin/Moderator clicks **Upload Portrait** on any Codex Individual card -> selects PNG/JPG/WebP -> browser canvas center-crops and encodes a crisp `256x256` WebP (`~12-25 KB`) -> uploads via Rust/Supabase Storage -> upserts `ytec_lore_media` -> Realtime notifies online clients and SQLite `lore_media_cache` stores the mapping for offline display.

### 2.3 Unified Chronological Timeline & Context-Native Lore Archive Layouts
1. **Timeline as Unified Chronological Cross-Reference (`TimelineView.tsx`):**
   - Retires the separate `Cross-Ref Search` tab (routing `archive` directly to the unified Timeline with a top omni-search bar).
   - Multi-lane source filter bar: `Milestones (343)`, `GalNet (3,575)`, `Community Goals (359)`, `Beacons (729)`, `Field Logs`, `Codex (88)`, `Encyclopedia (2,326)`.
   - Plots every dated record onto one vertical chronological spine (`2026` to `3312`) with an era scrubber strip, while undated Codex/Encyclopedia matches appear in a clean side drawer (`Evergreen Reference`).
2. **Context-Native Page Layouts (built on Plan 91's measured spatial grid):**
   - **Codex:** Visual Portrait & Emblem Gallery (16+ Individuals rendered as portrait cards with Admin upload overlay; Superpower/Corporate crests for Factions & Corporations) opening a clean editorial dossier pane.
   - **GalNet:** Editorial Broadsheet / Wire (pinned PF Alert banner, featured lead transmission, compact chronological wire, Entity Graph).
   - **Tourist Beacons:** Astrometric Waypoint Atlas (set/region grouping, distance from Sol/HIP 88323, 1-click Copy System + Galactic Map focus, Lore Plaques vs Scenic Landmarks).
   - **Field Logs:** Black-Box Transcript Reader (grouped by Generation Ship / INRA Settlement / Azimuth Wreck / Listening Post with sequential Part `1..N` audio-log playback framing).
   - **Encyclopedia (Wiki):** Calm Knowledge Reader (section Table of Contents on left, 68ch prose center, infobox + wikilink graph + CC BY-SA 3.0 attribution rail right).
   - **Corporations & NPC Registry:** Corporate Org Terminal (Dossiers, Alignment Map, Comparison Matrix) and Tactical Intel Blotter (filterable sighting ledger + killer badges).
3. **Lore Data Enrichment:**
   - Extract Generation Ships, Adamastor/Hesperus, Jameson Crash Site, and Formidine Rift/Zurara logs into `field_logs` from the ingested wiki archive with full CC BY-SA provenance.
   - Backfill `system_name` onto the 359 `community_goals` rows by parsing their body text.
   - Add modern key figures (Jerome Archer, Nakato Kaine, Caleb Wycherley/Salvation, Seo Jin-ae, Zachary Rackham) to Codex/Dossiers.

---

## 3. Milestones

- **M102.1 — RBAC Migration & `<RoleGate />` Visibility Layer:** Apply `0026_rbac_and_lore_media.sql`, add role-management controls for Admins in `MemberApprovalsPanel.tsx`, and wire `src/lib/auth/roles.ts` + `<RoleGate />`.
- **M102.2 — Global Codex Individual Portrait Upload Pipeline:** Wire `lore-media` Supabase Storage + `ytec_lore_media` sync + SQLite cache + client-side `256x256` WebP crop/upload widget gated behind `<RoleGate capability="upload_global_media" />`.
- **M102.3 — Lore Content Enrichment (`field_logs` & `community_goals`):** Extract missing Generation Ship / Azimuth / Jameson / Formidine Rift logs into `field_logs` and parse `system_name` for `community_goals` in `lore_seed.sqlite`.
- **M102.4 — Unified Chronological Timeline Cross-Reference:** Merge Cross-Ref Search into `TimelineView.tsx` with multi-lane dated plotting (`2026-3312`) + Evergreen Reference drawer.
- **M102.5 — Context-Native Lore Archive Layouts & Verification:** Redesign Codex (Portrait/Emblem Gallery), GalNet (Broadsheet Wire), Tourist Beacons (Waypoint Atlas), Field Logs (Black-Box Tape Reader), and Encyclopedia (TOC Knowledge Reader) on Plan 91's proportional grid; verify with Supabase Advisors, `tsc`, `vitest`, and `cargo test`.

---

## 4. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/102-rbac-codex-portraits-and-context-native-lore-archive.md`](plans/backlog/102-rbac-codex-portraits-and-context-native-lore-archive.md) completely, then implement Milestones `M102.1` through `M102.5`:
> 1. Author and apply `supabase/migrations/0026_rbac_and_lore_media.sql` (4-tier `admin`/`moderator`/`architect`/`hauler` RBAC + `ytec_lore_media` table + `lore-media` Storage bucket RLS), verify via Supabase Security Advisors, and add `src/lib/auth/roles.ts` + `<RoleGate />`.
> 2. Implement Admin/Moderator `256x256` WebP portrait uploads for Codex Individuals with Supabase sync and local SQLite caching.
> 3. Enrich `field_logs` (Generation Ships, Azimuth/Adamastor/Hesperus, Jameson Crash Site, Formidine Rift) and backfill `community_goals.system_name` in `lore_seed.sqlite`.
> 4. Merge Cross-Ref Search into the unified multi-lane chronological `TimelineView.tsx` and rebuild Codex, GalNet, Tourist Beacons, Field Logs, and Encyclopedia with distinct context-native layouts aligned to Plan 91.
> 5. Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, then write `plans/review/102-review.md` and promote to `plans/completed/`.
