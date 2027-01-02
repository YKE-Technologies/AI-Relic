---
id: 96
title: "Per-User & Squadron Astrometric Bookmarks System (Multi-Scale Map Pins)"
status: done
target_version: v2.1
priority: P2
ai_connectivity: low
depends_on: [39, 57, 79]
shipped_modules:
  - "src-tauri/src/db/bookmarks.rs"
  - "supabase/migrations/0023_squadron_bookmarks.sql"
  - "src-tauri/src/commands/astrometry.rs"
  - "src/lib/ipc/astrometry.ts"
  - "src/components/maps/BookmarksDrawer.tsx"
tags: [bookmarks, maps, galaxy, map3d, planetary, sqlite, sync, navigation, qol]
updated: 2027-01-02
---

# Plan 96: Per-User & Squadron Astrometric Bookmarks System

> **Antigravity Prompt (Standalone):**
> Implement Plan 96 ([`plans/backlog/96-per-user-and-squadron-astrometric-bookmarks.md`](plans/backlog/96-per-user-and-squadron-astrometric-bookmarks.md)): build a local-first per-user (and optional Architect-curated Squadron) **Astrometric Bookmarks** system spanning Galactic Map, 3D System Map, 2D Orrery, and Planetary Map. Add local SQLite table `pilot_bookmarks` (scoped by `user_id` + `layer`, supporting `system`, `body`, `station`, and `surface_coord` lat/lon targets with category tags, color accents, notes, and 1-click jump/copy), IPC CRUD commands (`list_bookmarks`, `upsert_bookmark`, `delete_bookmark`), optional Supabase shared table `ytec_squadron_bookmarks` (`0023_squadron_bookmarks.sql` with owner-write / architect-curate RLS and Realtime sync), a clean Bookmarks drawer/filter across map views + Quick Jump integration, and an explicit note that Frontier does not export in-game bookmarks to Journal files (so AI-Relic supports fast 1-click bookmarking from any live location, station, body, or surface coordinate plus CSV/JSON import/export). Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

---

## 1. Frontier Journal Feasibility Check (Honest Constraint)

**Do Elite Dangerous in-game User Bookmarks appear in `Journal.*.log` or Frontier cAPI?**
**No.** Frontier stores player Galaxy Map bookmarks strictly server-side inside the game client and does **not** emit them to `Journal.*.log`, `Status.json`, `NavRoute.json`, or the Frontier Companion API.

Because we cannot read Frontier's server-side bookmarks automatically (and will never inspect game memory), AI-Relic should deliver a **superior native Astrometric Bookmarks system** that actually does things Frontier's in-game bookmarks cannot:
- Bookmark **exact surface coordinates (`lat / lon`)** straight from live `Status.json` (like mining ridges, exobiology clusters, scenic F10 vistas, or settlement landing pads).
- Organize bookmarks into **categories** (`Colony`, `Mining`, `Trade`, `Exploration`, `Scenic`, `Hazard`, `Personal`) with rich notes.
- Separate **Personal Bookmarks** (local-only by default, private per user) from opt-in **Squadron Bookmarks** (shared waypoints, carrier staging rings, pristine hotspots, and colony landmarks visible to all approved YTEC pilots on Global layer).
- Jump straight from any bookmark to Galactic Map, 3D System Map, Planetary Globe, or 1-click copy the system name for Elite's Galaxy Map search box!

---

## 2. Data Model & Sync Architecture

### 2.1 Local SQLite Table (`pilot_bookmarks`)
```sql
CREATE TABLE IF NOT EXISTS pilot_bookmarks (
  id TEXT PRIMARY KEY,
  layer TEXT NOT NULL DEFAULT 'local', -- 'local' | 'global'
  owner_user_id TEXT NOT NULL,
  owner_cmdr TEXT NOT NULL DEFAULT 'Commander',
  scope TEXT NOT NULL, -- 'system' | 'body' | 'station' | 'surface'
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'personal', -- 'colony'|'mining'|'trade'|'exploration'|'scenic'|'hazard'|'personal'
  system_address INTEGER NOT NULL,
  system_name TEXT NOT NULL,
  star_pos_x REAL,
  star_pos_y REAL,
  star_pos_z REAL,
  body_id INTEGER,
  body_name TEXT,
  station_name TEXT,
  latitude_deg REAL,
  longitude_deg REAL,
  notes TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pilot_bookmarks_sys ON pilot_bookmarks(system_address, scope);
CREATE INDEX IF NOT EXISTS idx_pilot_bookmarks_layer ON pilot_bookmarks(layer, owner_user_id);
```

### 2.2 Optional Squadron Shared Bookmarks (`0023_squadron_bookmarks.sql`)
- Mirrors `pilot_bookmarks` for `layer = 'global'` rows only (personal `local` bookmarks NEVER leave the user's machine!).
- Strict RLS: `SELECT` for `is_approved_ytec_member()`, `INSERT` for `is_approved_ytec_member() AND owner_user_id = (select auth.uid())`, `UPDATE`/`DELETE` for owner or `is_ytec_architect()`.
- Published to `supabase_realtime` and merged into local SQLite during `sync_global_state` (cleared on sign-out for remote rows).

### 2.3 Multi-Scale Map Integration & Quick Capture
- **1-Click "Bookmark Here" Action:** Available in `FlightStatusStrip`, `TitleBar` system menu, `PlanetaryMapView` (auto-fills live `lat/lon` from `Status.json`), `Cartographic3DView` inspector (bookmarks selected body/station), and `GalacticMapView` inspector (bookmarks selected star).
- **Map Layer Pins:**
  - `GalacticMapView` (and future Plan 84 Living Atlas): crisp bookmark star/pin overlay toggleable in the layer bar.
  - `Cartographic3DView` & `Orrery2DView`: subtle bookmark tag on bookmarked bodies/stations.
  - `PlanetaryMapView`: surface coordinate pins alongside Plan 57 F10 Gallery pins.
- **Portable JSON Export / Import:** Users can export/import their personal bookmark list locally as JSON (e.g. sharing a mining route or backing up between PCs without cloud sync).

---

## 3. Milestones

- **M96.1 — SQLite Schema & Rust CRUD IPC:** Add `pilot_bookmarks` table, `list_bookmarks`, `upsert_bookmark`, `delete_bookmark`, and JSON import/export helpers with Local-Only Mode compatibility.
- **M96.2 — Optional Squadron Bookmark Sync (`0023`):** Add `ytec_squadron_bookmarks` migration with RLS + Realtime and wire into `sync_global_state` (strictly excluding `layer = 'local'` rows).
- **M96.3 — Bookmarks Drawer & Quick "Bookmark Here" Flow:** Build `src/components/maps/BookmarksDrawer.tsx` (search, category filter, Personal/Squadron toggle, 1-click Copy System, 1-click Focus Map) and add "Bookmark Here" buttons in `TitleBar`, `PlanetaryMapView`, `Cartographic3DView`, and `GalacticMapView`.
- **M96.4 — Multi-Scale Map Pin Overlays & Tests:** Render bookmark pins on Galactic, 3D System, 2D Orrery, and Planetary maps; add Rust & Vitest unit tests verifying local/global privacy isolation and coordinate roundtrips.

---

## 4. Verification Checklist

- [ ] Personal (`local`) bookmarks never push to Supabase, even when signed in and viewing Global layer.
- [ ] "Bookmark Here" while landed/in orbital cruise captures exact `system_address`, `body_id`, `latitude_deg`, and `longitude_deg` automatically.
- [ ] Bookmarks render cleanly on Galactic, 3D System, 2D Orrery, and Planetary maps and support 1-click focus and clipboard copy.
- [ ] `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` pass.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/96-per-user-and-squadron-astrometric-bookmarks.md`](plans/backlog/96-per-user-and-squadron-astrometric-bookmarks.md) completely, then implement Milestones `M96.1` through `M96.4`:
> 1. Add the `pilot_bookmarks` SQLite table in `src-tauri/src/db/` with CRUD commands (`list_bookmarks`, `upsert_bookmark`, `delete_bookmark`) and local JSON import/export.
> 2. Author `supabase/migrations/0023_squadron_bookmarks.sql` with approved-member read and owner/architect write RLS + `supabase_realtime`, and sync strictly `layer = 'global'` bookmarks in `ytec_client.rs` (keeping `layer = 'local'` strictly private on-device).
> 3. Build `src/components/maps/BookmarksDrawer.tsx` and wire 1-click "Bookmark Here" + map pin overlays across `GalacticMapView`, `Cartographic3DView`, `Orrery2DView`, and `PlanetaryMapView`.
> 4. Add Rust and TypeScript unit tests covering coordinate persistence, local/global privacy isolation, and map filtering, then run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.
