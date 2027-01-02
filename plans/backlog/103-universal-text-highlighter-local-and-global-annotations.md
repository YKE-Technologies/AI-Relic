---
id: "103"
title: "Universal Multi-Tab Text Highlighter (Per-User Local & Admin Global Annotations)"
status: planned
target_version: "v2.1"
priority: P1
ai_connectivity: low
depends_on:
  - "[[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]]"
  - "[[102-rbac-codex-portraits-and-context-native-lore-archive]]"
shipped_modules: []
tags: [plan, lore-archive, highlights, annotations, rbac, global-element, ux]
updated: "2027-01-01"
---

# Plan 103: Universal Multi-Tab Text Highlighter (Per-User Local & Admin Global Annotations)

> **Antigravity Prompt (Standalone):**
> Implement Plan 103 ([`plans/backlog/103-universal-text-highlighter-local-and-global-annotations.md`](plans/backlog/103-universal-text-highlighter-local-and-global-annotations.md)):
> 1. **Database & RBAC (`supabase/migrations/0027_text_highlights.sql`, SQLite `text_highlights`):** Create a generic `doc_key`-addressed highlight store supporting `scope IN ('local', 'global')`, W3C `TextQuoteSelector` anchoring (`exact_text`, `prefix`, `suffix`, `block_index`), semantic tactical ink keys (`amber`, `blue`, `emerald`, `crimson`), and optional margin notes. Enforce strict RLS so pilots read/write their own `local` highlights privately, all approved members read `global` highlights, and Administrators & Moderators (`is_ytec_moderator_or_above()`) create/edit/delete `global` highlights.
> 2. **Universal Frontend Primitive (`src/lib/annotations/quoteAnchor.ts`, `src/components/ui/HighlightableDocument.tsx`, `src/components/ui/HighlightsDrawer.tsx`):** Build a reusable selection-to-highlight wrapper with a compact floating toolbar, theme-safe `<mark>` rendering (distinct visual grammar for personal vs Administrator global highlights), visibility filter (`All | Mine | Global | Off`), and a global cross-tab Highlights Index drawer with 1-click jump back to the exact tab, document, and passage.
> 3. **Rollout & Backfill:** Mount `<HighlightableDocument />` across every Lore Archive reading surface first (`Timeline`, `Encyclopedia`, `GalNet`, `Corporations`, `Codex`, `Tourist Beacons`, `Field Logs`), then verify 1-line backfill compatibility for `Field Manual`, `Squadron Flight Chronicles`, and `Mission/Initiative Briefings`.
> Verify with Supabase Security checks, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

> **Status:** Planned (v2.1)
> **Depends on:** [[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]], [[102-rbac-codex-portraits-and-context-native-lore-archive]]
> **Goal:** Give every YKE Technologies pilot private multi-tab text highlighting and notes across the Lore Archive (and any future text category), while letting Administrators publish shared Global Canon highlights that surface across the whole squadron.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:**
  - The Lore Archive now holds 2,326 Wiki Encyclopedia articles, 3,575 GalNet dispatches, 729 Tourist Beacons, 93 Codex entries, 53 Field Logs, 343 Timeline events, and 24 Corporation dossiers, but pilots have no way to mark key passages, attach research notes, or revisit saved excerpts across tabs.
  - Administrators cannot call out critical squadron-relevant canon (such as Azimuth lore tied to HIP 88323, Brewer Corporation Trailblazers rules, or key GalNet dispatches) directly inside the primary text for every squadron member to see.
  - Any naive DOM-offset highlighter would break whenever `lore_seed.sqlite` is re-ingested or layout typography changes under Plan 91.
- **Non-Goals:**
  - Not a collaborative real-time rich-text editor (source documents remain immutable read-only archives).
  - Not a public sharing or external telemetry surface (all sync stays strictly inside private YTEC Supabase + local SQLite).
  - Does not require Nadir AI Core (works 100% offline in Zero-AI Mode; optional future Nadir read tool can inspect a user's own local highlights only if opted in).

---

## 2. Guardrails Check

- [x] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [x] Zero outbound public telemetry (local SQLite first; private YTEC Supabase sync only when signed in & Local-Only Mode is off)
- [x] Preserves `f64` orbital physics & camera-relative Floating Origin (no map math touched)
- [x] No secrets, tokens, or personal paths committed (uses existing authenticated YTEC JWT + Postgres RLS)
- [x] Local Nadir AI Core stays opt-in and OFF by default

---

## 3. Architecture, Schema & IPC Surface

### 3.1 Generic Document Addressing (`doc_key` + `category`)
To ensure the highlighter is a **global app element** that starts in Lore Archive and backfills into other categories cleanly without schema migrations, every highlight addresses a stable namespaced key:

| Category (`category`) | Document Key Pattern (`doc_key`) | Nav Jump Target (`nav_view`) | Phase |
|---|---|---|---|
| `lore` | `codex:<entry_id>` | `codex` | Phase 1 (Initial) |
| `lore` | `wiki:<slug>` | `wiki` | Phase 1 (Initial) |
| `lore` | `galnet:<uid>` | `galnet` | Phase 1 (Initial) |
| `lore` | `beacon:<beacon_id>` | `beacons` | Phase 1 (Initial) |
| `lore` | `field_log:<log_id>` | `field_logs` | Phase 1 (Initial) |
| `lore` | `timeline:<event_id>` | `timeline` | Phase 1 (Initial) |
| `lore` | `corp:<corp_id>` | `corporations` | Phase 1 (Initial) |
| `trailblazers` | `manual:<section_id>` | `field_manual` | Phase 2 (Backfill) |
| `squadron` | `chronicle:<log_id>` | `squadron` | Phase 2 (Backfill) |
| `squadron` | `initiative:<init_id>` | `squadron` | Phase 2 (Backfill) |

### 3.2 Resilient Text Anchoring (W3C `TextQuoteSelector`)
Storing DOM XPaths or raw byte indices breaks whenever prose reflows, Markdown headings change, or `lore_seed.sqlite` updates. Each highlight instead stores:
- `exact_text` (`TEXT`, max 1,200 chars): exact selected passage.
- `prefix` (`TEXT`, up to 48 chars): immediate preceding plain text for disambiguation.
- `suffix` (`TEXT`, up to 48 chars): immediate following plain text for disambiguation.
- `block_index` (`INTEGER`, nullable): paragraph/block hint when identical boilerplate repeats in one document.

**Resolution order in `src/lib/annotations/quoteAnchor.ts`:**
1. Exact match of `prefix + exact_text + suffix` (whitespace-normalized) inside the document's plain text.
2. Exact match of `exact_text` at `block_index` (if supplied and unique inside that block).
3. First unique match of `exact_text` in the document.
4. **Orphan handling (never silent loss):** If upstream wiki/lore edits alter a highlighted sentence so it no longer matches, the highlight still renders in the document's **Annotations Margin / Highlights Drawer** labeled `Unanchored (source text changed)` so notes are never lost.

### 3.3 Ink Palette & Monochrome + Additive Contrast Compliance (Plan 91 Ready)
Four semantic tactical inks mapped strictly through CSS custom properties in `src/styles/tokens.css` (zero hardcoded hex inside components, compliant with `uiTokenAudit.test.ts` and Plan 91's monochrome + additive contrast rules):
- `amber` — **Key Fact / Study** (`--relic-hl-amber-bg`, `--relic-hl-amber-border`)
- `blue` — **Cross-Reference / System** (`--relic-hl-blue-bg`, `--relic-hl-blue-border`)
- `emerald` — **Verified / Canon** (`--relic-hl-emerald-bg`, `--relic-hl-emerald-border`)
- `crimson` — **Alert / Anomaly / Redacted** (`--relic-hl-crimson-bg`, `--relic-hl-crimson-border`)

**Visual Distinction Between Local vs. Global Highlights:**
- **Personal (`scope = 'local'`):** Soft translucent wash + thin bottom accent rule (`border-b`), editable/deletable by the owner on click.
- **Global (`scope = 'global'`):** Crisp left-tick pin (`YTEC` micro-marker on hover/popover) + double/dashed underline style + Curator attribution (`Pinned by CMDR <name>`), visually distinct even when both personal and global highlights exist on the same page.
- **Overlap Rule:** When a pilot's local highlight overlaps an Administrator's global highlight, split ranges cleanly into non-overlapping segments so both inks and both notes remain inspectable in one unified click popover.

### 3.4 Local SQLite Schema (`src-tauri/src/db/schema.rs`)
```sql
CREATE TABLE IF NOT EXISTS text_highlights (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL DEFAULT 'local' CHECK (scope IN ('local', 'global')),
    owner_user_id TEXT NOT NULL DEFAULT 'local:default',
    owner_cmdr TEXT NOT NULL DEFAULT 'Commander',
    category TEXT NOT NULL DEFAULT 'lore',
    nav_view TEXT NOT NULL DEFAULT 'codex',
    doc_key TEXT NOT NULL,
    doc_title TEXT NOT NULL DEFAULT '',
    exact_text TEXT NOT NULL,
    prefix TEXT NOT NULL DEFAULT '',
    suffix TEXT NOT NULL DEFAULT '',
    block_index INTEGER,
    color_key TEXT NOT NULL DEFAULT 'amber' CHECK (color_key IN ('amber', 'blue', 'emerald', 'crimson')),
    note TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    synced INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_text_highlights_doc ON text_highlights (doc_key, scope, deleted_at);
CREATE INDEX IF NOT EXISTS idx_text_highlights_owner ON text_highlights (owner_user_id, scope, updated_at DESC);
```
- **Offline-first & Local-Only Mode:** Local highlights work immediately with zero network dependency. Account isolation clears remote global rows and switches `owner_user_id` cleanly on sign-out/account switch (matching Plan 86/88 account isolation hygiene).
- **Soft-delete tombstones (`deleted_at`):** Prevents offline deletes from resurrecting on the next cloud delta pull.

### 3.5 Supabase Migration (`supabase/migrations/0027_text_highlights.sql`)
```sql
CREATE TABLE IF NOT EXISTS public.ytec_text_highlights (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('local', 'global')),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  category TEXT NOT NULL DEFAULT 'lore',
  nav_view TEXT NOT NULL DEFAULT 'codex',
  doc_key TEXT NOT NULL,
  doc_title TEXT NOT NULL DEFAULT '',
  exact_text TEXT NOT NULL CHECK (char_length(exact_text) BETWEEN 1 AND 1200),
  prefix TEXT NOT NULL DEFAULT '' CHECK (char_length(prefix) <= 64),
  suffix TEXT NOT NULL DEFAULT '' CHECK (char_length(suffix) <= 64),
  block_index INTEGER,
  color_key TEXT NOT NULL DEFAULT 'amber' CHECK (color_key IN ('amber', 'blue', 'emerald', 'crimson')),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_text_highlights_user_id ON public.ytec_text_highlights (user_id);
CREATE INDEX IF NOT EXISTS idx_ytec_text_highlights_doc_scope ON public.ytec_text_highlights (doc_key, scope);
CREATE INDEX IF NOT EXISTS idx_ytec_text_highlights_updated_at ON public.ytec_text_highlights (updated_at DESC);

ALTER TABLE public.ytec_text_highlights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ytec_text_highlights FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ytec_text_highlights TO authenticated;

-- SELECT: approved members read all Global highlights + their own private Local highlights
CREATE POLICY "text_highlights_select_own_or_global"
  ON public.ytec_text_highlights FOR SELECT TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (
      scope = 'global'
      OR (scope = 'local' AND user_id = (SELECT auth.uid()))
    )
  );

-- INSERT: own Local highlights for any approved member; Global highlights for Admins & Moderators
CREATE POLICY "text_highlights_insert_scoped"
  ON public.ytec_text_highlights FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
    AND (
      scope = 'local'
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  );

-- UPDATE: own Local highlights OR Admin/Moderator managing Global highlights (no scope escalation)
CREATE POLICY "text_highlights_update_scoped"
  ON public.ytec_text_highlights FOR UPDATE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (
      (scope = 'local' AND user_id = (SELECT auth.uid()))
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  )
  WITH CHECK (
    public.is_approved_ytec_member()
    AND (
      (scope = 'local' AND user_id = (SELECT auth.uid()))
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  );

-- DELETE: own Local highlights OR Admin/Moderator deleting Global highlights
CREATE POLICY "text_highlights_delete_scoped"
  ON public.ytec_text_highlights FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (
      (scope = 'local' AND user_id = (SELECT auth.uid()))
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  );
```
*Sync bandwidth etiquette (Plan 99):* Pulls incrementally via `updated_at=gt.<watermark>` inside `sync_global_state` (no high-churn Realtime table subscription needed unless explicitly desired later).

### 3.6 Tauri IPC Commands (`src-tauri/src/commands/archive.rs` & `src/lib/ipc/archive.ts`)
- `list_text_highlights(doc_key?: string, category?: string, scope?: "all" | "local" | "global")`
- `upsert_text_highlight(input: UpsertTextHighlightInput)` (writes SQLite immediately, pushes to Supabase if online & approved; validates `session.is_moderator_or_above()` before accepting `scope = "global"`)
- `delete_text_highlight(id: string)` (tombstones in SQLite + remote delete/tombstone)
- `sync_text_highlights()` (watermark delta pull + flush unsynced local mutations)

### 3.7 Global UI Primitives (`src/components/ui/`)
1. **`<HighlightableDocument docKey docTitle category navView>`**:
   - Captures `mouseup` / keyboard `Shift+Arrow` text selection inside its container.
   - Opens a lightweight floating **Selection Toolbar** positioned cleanly above the selection:
     - 4 ink swatch buttons (`Amber`, `Blue`, `Emerald`, `Crimson`).
     - Optional inline 1-line note input (`Add note...`).
     - Inside `<RoleGate capability="upload_global_media">` (Admins & Moderators): **`Global (YTEC)`** toggle pill so regular pilots never see clutter while Admins and Moderators can promote any highlight to Global in one click.
   - Renders resolved highlights directly over prose blocks via `renderHighlightedText(text, blockHighlights)` without breaking links, blockquotes, or Markdown tables.
   - Clicking any highlighted `<mark>` opens a compact **Annotation Popover** showing the scope badge (`Personal` vs `Global · CMDR <name>`), note editor, ink swapper, copy excerpt button, Share to Comms button, and Delete button (gated by ownership / Admin role).
2. **`<HighlightsToolbarStrip />` (Compact Per-Page Filter + Drawer Trigger)**:
   - Quiet 1-line toggle in any highlight-enabled header: `Highlights: All | Mine | Global | Off` + counter pill opening the cross-tab Drawer.
   - Persists visibility filter per account in `uiPrefs` so pilots who want a clean un-highlighted read can toggle `Off` in one click.
3. **`<HighlightsDrawer />` (Global Multi-Tab Highlights Index)**:
   - Accessible from any Lore Archive page (and via Command Palette / keyboard shortcut `Ctrl+Shift+H` in future QoL pass).
   - Filter by Scope (`All`, `Mine`, `Global YTEC`), Category (`Lore Archive`, `Trailblazers`, `Squadron`), Ink Color, or search text/notes.
   - Each card shows excerpt, note, source tab badge, and **Jump to Passage** (sets `activeView = nav_view`, passes `pendingDocFocus = { docKey, highlightId }` in `appStore`, opens the exact article/entry, and smoothly scrolls + pulses the highlighted `<mark>`!).

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M103.1 — Migration, SQLite & Sync** | Author & apply `0027_text_highlights.sql`, add SQLite `text_highlights` table, watermark delta sync, and 4 Tauri IPC commands + Rust unit tests (scope guard, tombstones, account isolation). | Live Postgres RLS verification (anon revoked, hauler blocked from `global`, admin allowed); `cargo test --jobs 4` green. |
| **M103.2 — Quote Anchor Engine & Global Primitives** | Build `quoteAnchor.ts` (W3C `TextQuoteSelector` matching, overlap segmentation, orphan detection), semantic `--relic-hl-*` tokens in `tokens.css`, `<HighlightableDocument />`, `<HighlightsToolbarStrip />`, and `<HighlightsDrawer />`. | Vitest suite (`plan103Highlights.test.ts`) covering duplicate phrase disambiguation via prefix/suffix, overlapping local+global ranges, orphan preservation, and `uiTokenAudit.test.ts` (zero raw hex). |
| **M103.3 — Multi-Tab Lore Archive Integration** | Wrap readable prose in `CodexPage`, `WikiEncyclopediaPage`, `GalnetPage`, `TouristBeaconsPage`, `FieldLogsView`, `TimelineView`, and `CorporationsPage`, plus deep-link focus (`pendingDocFocus`) so clicking any highlight in the Drawer jumps straight to that tab, entry, and `<mark>`. | `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, end-to-end jump test across all 7 Lore tabs. |
| **M103.4 — Cross-Category Backfill Readiness** | Wire optional 1-line `<HighlightableDocument />` integration into `FieldManualTab` and `FlightChroniclePanel` (or confirm zero-friction adapter contract for Phase 2 backfill). | Verified highlights created in Trailblazers/Squadron appear in the same global Drawer under their respective category filter. |

---

## 5. Open Design Decisions to Align Before Implementation

1. **Global Highlight Permissions (DECIDED):** Open to **Admins and Moderators** (`is_ytec_moderator_or_above()`, matching Codex portrait curation).
2. **Personal Local Highlight Sync:** Should personal `local` highlights stay **device-local SQLite only**, or sync privately across a pilot's own devices (Desktop <-> Laptop) via RLS (`user_id = auth.uid()`) when signed in? *(Syncing privately via RLS is recommended so your Desktop and Laptop stay in sync without anyone else ever seeing your personal highlights.)*
3. **Initial Backfill Scope:** Ship across all **7 Lore Archive tabs** first (`M103.1-M103.3`), or also wire `Field Manual` and `Squadron Flight Chronicles` in the same pass (`M103.4`)?
4. **Sequencing vs. Plan 91:** Build Plan 103 now while Lore Archive is fresh, or sequence it right after Plan 91's typography/monochrome+additive color engine so `--relic-hl-*` inks sit directly on top of the new OKLCH/APCA token layer?

---

## 6. Risks & Edge Cases

- **Selection across multiple HTML elements (headings + paragraphs + blockquotes):** Capture plain-text selection via `Range` offset within the container's normalized text content; clamp cross-section selections cleanly or split per block so `<mark>` injection never produces invalid nested DOM nodes.
- **Overlapping Local + Global highlights:** Resolve all active ranges into sorted atomic boundary intervals (`[start, end, activeIds[]]`) before rendering spans, avoiding nested `<mark>` visual double-stacking.
- **Readability across all 10+ cockpit themes:** Keep highlight washes translucent (`14%-22%` alpha) with crisp bottom/left border rules so highlighted prose never drops below 4.5:1 / APCA reading contrast in light-accent or high-contrast themes.
- **Spam / clutter protection:** Cap highlight length (`1,200` chars) and notes (`1,000` chars) in both frontend validation and Postgres `CHECK` constraints, and keep a 1-click `Off` toggle always visible in the reader header.

---

## 7. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/103-universal-text-highlighter-local-and-global-annotations.md`](plans/backlog/103-universal-text-highlighter-local-and-global-annotations.md) completely, then implement Milestones `M103.1` through `M103.4`:
> 1. Apply `supabase/migrations/0027_text_highlights.sql` with verified RLS policies (`anon` revoked, own `local` read/write, approved `global` read, Admin-only `global` writes) and add SQLite `text_highlights` + watermark delta sync + Tauri IPC commands (`list_text_highlights`, `upsert_text_highlight`, `delete_text_highlight`, `sync_text_highlights`).
> 2. Implement `src/lib/annotations/quoteAnchor.ts` (W3C `TextQuoteSelector` + overlap interval merger + orphan tracking), semantic `--relic-hl-*` tokens in `src/styles/tokens.css`, `<HighlightableDocument />`, `<HighlightsToolbarStrip />`, and `<HighlightsDrawer />` with cross-tab `pendingDocFocus` jump support.
> 3. Wire `<HighlightableDocument />` across all 7 Lore Archive pages (and approved backfill tabs), write `src/lib/annotations/__tests__/plan103Highlights.test.ts` + Rust tests, verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, write `plans/review/103-review.md`, promote to `plans/completed/`, update `CHANGELOG.md`, and push to `origin/master`.
