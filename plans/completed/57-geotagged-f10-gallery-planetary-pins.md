---
id: "57"
title: "Geotagged Squadron F10 Gallery Pins on the Planetary Map"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[12-planetary-terrain-capture]]"
shipped_modules: []
tags: [plan, grok, gallery, planetary-map, screenshots, geotag]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/57-geotagged-f10-gallery-planetary-pins.md in full, then implement Plan 57 (M57.1-M57.3) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 57 in plans/backlog/ for Grok review in plans/review/57-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 57: Geotagged Squadron F10 Gallery Pins on the Planetary Map

> **Identity: Grok**
> **Status:** Completed 2026-12-28 (batch mode: cargo test 167 passed, tsc exit 0, vitest 39 files / 292 passed).
> **Source:** 2026-12-28 read-only inspection of live code, the local `relic.db` (read-only), and the commander's real journal files.

---

## 1. Verified Findings (live code, local DB & journals, 2026-12-28)

### Journal `Screenshot` payloads (23 events on disk)
- Surface shot with coordinates: `"event":"Screenshot", "Filename":"\\ED_Pictures\\Screenshot_0001.bmp", "Width":1920, "Height":1080, "System":"HIP 88323", "Body":"HIP 88323 BC 1 b", "Latitude":27.195911, "Longitude":-55.977501, "Heading":0`.
- Later shots add `"Altitude"` (e.g. `Screenshot_0003.bmp`, `"Altitude":1112.235596`).
- Shots without surface coordinates omit `Latitude`/`Longitude`/`Heading` (e.g. `Screenshot_0000.bmp` at `"Body":"HIP 88323 A"`, and `Screenshot_0018/0019/0021.bmp`).
- One shot has no `System`/`Body` at all (`Screenshot_0012.bmp`).
- `Screenshot_0014.bmp`: `"System":"HIP 89822", "Body":"HIP 89822 A 3 a", "Latitude":12.222867, "Longitude":79.051804, "Heading":3, "Altitude":2783.350098`.
- The journal `Screenshot` event is **not parsed anywhere** in `src-tauri/src` (no `"Screenshot"` literal).

### Plan 12 watcher (`src-tauri/src/journal/screenshots.rs`)
- `start_screenshot_watcher` watches the Elite screenshots folder and `record_captured_screenshot` pairs each new file with the live `Status.json` anchor (`state.live_telemetry` -> `self_anchor.lat_lon_alt`), then calls `db::upsert_planet_capture`.
- `upsert_planet_capture` (`db/mod.rs:2752`) falls back to `get_active_system_address(conn)` when the record has no `system_address`.

### Local `planet_captures` table (`db/mod.rs:435`)
- Columns: `file_path` (PK), `file_name`, `system_address` (added by migration at `db/mod.rs:1020-1025`), `body_id`, `body_name`, `latitude_deg`, `longitude_deg`, `altitude_m`, `heading_deg`, `planet_radius_m`, `captured_at`.
- 22 rows stored. 16 have `latitude_deg`/`longitude_deg`; 6 have NULL body and coordinates (`Screenshot_0000, 0012, 0014, 0018, 0019, 0021`).
- `Screenshot_0014.bmp` is stored with `system_address = 560182888811` (HIP 88323, the active-system fallback) and NULL body/coordinates, although its journal line places it at HIP 89822 A 3 a with coordinates. The journal line is the authoritative geotag.

### Squadron Gallery (`src/components/social/GalleryPage.tsx`)
- Gallery posts are comms messages in room `channel:gallery` (`GALLERY_ROOM_ID`, line 28), stored locally in `comms_messages.attachment_json`.
- Attachment type `kind: "screenshot"` (`src/lib/types.ts:447`) carries `fileName`, `bodyId`, `bodyName`, `systemName`, `latitudeDeg`, `longitudeDeg`, `altitudeM`, `shipType`, `capturedAt`. There is **no `systemAddress`** on the attachment.
- `handleSelectEdShot` (lines 173-196) copies coordinates from `capturesByName[shot.fileName]` (Plan 12 captures keyed by file name).
- Local DB holds 2 gallery posts: `Screenshot_0006.bmp` (HIP 88323 A 2, `latitudeDeg 44.346203`, `longitudeDeg 80.554016`) and `Screenshot_0014.bmp` (HIP 89822 A 3 a, `bodyId 8`, `latitudeDeg null`, `longitudeDeg null`).

### Planetary Map (`src/components/planetary/PlanetaryMapView.tsx`)
- Loads `listPlanetCaptures(activeBody.bodyId, 32)` into `bodyCaptures` (lines 978, 1020) and refreshes on `subscribeScreenshotCaptured` (line 1028).
- `bodyCaptures` is only used for the `"N F10"` badge (lines 1596-1599) and passed to `TerrainUnwrapModal` as `autoCaptures` (line 1967). **Captures are not drawn on the globe or equirectangular view.**
- Existing surface markers are drawn with `latLonToUnitVec` for stations (line 511), observed POIs (line 523), planned pins (line 538), draft pin (line 551) and ship (line 569), in both `globe3d` and `equirect2d` projections.
- Planned pins are local-only `localStorage` (`airelic.planetary.pins.v1:<systemAddress>`).
- `list_planet_captures` (`commands.rs:2288`) filters by the **active** system address and body.

---

## 2. Milestones

### M57.1 — Record the journal `Screenshot` geotag
- Add a small journal hook (new module `src-tauri/src/journal/screenshot_events.rs`, or inside `journal/screenshots.rs`) that handles the `Screenshot` event using only verified fields: `Filename`, `System`, `Body`, `Latitude`, `Longitude`, `Heading`, `Altitude`, `timestamp`.
- Derive `file_name` from the last path segment of `Filename`.
- Resolve `system_address` from `managed_systems`/known systems by `System` name when possible; resolve `body_id` from `system_bodies` by `(system_address, name = Body)`. If either cannot be resolved, leave it NULL rather than guessing.
- Update the matching `planet_captures` row by `file_name`: fill `latitude_deg`, `longitude_deg`, `heading_deg`, `altitude_m`, `body_name`, `body_id`, and correct `system_address` from the journal `System`. Never overwrite a non-NULL watcher value with NULL. If no row exists (screenshot taken while the app was closed), insert one keyed by the resolved screenshots-folder path.
- Wire the hook into the live ingest path and add a one-shot idempotent history backfill (own `app_settings` flag, e.g. `screenshot_geotag_backfill_v1`) that replays journal files without touching `journal_cursor` or `pilot_state`, following the Plan 49 incidents backfill pattern.
- Do not split `parser.rs` or `db/mod.rs`; add one dispatch call.

### M57.2 — Gallery photo pins on the Planetary Map
- Add a read command `list_gallery_photo_pins(system_address, body_id)` that returns gallery posts from local `comms_messages` where `room_id = 'channel:gallery'` and the attachment `kind` is `"screenshot"`, joined by `fileName` to `planet_captures` for journal-corrected coordinates and `system_address`.
- A pin is produced only when latitude and longitude are known (attachment value, else the capture/journal value) and the photo belongs to the requested system and body (match `system_address` from `planet_captures` when available, otherwise `systemName` against the active system name; match `bodyId` or `bodyName`).
- Render these pins in `PlanetaryMapView.tsx` with `latLonToUnitVec` in both projections, visually distinct from planned pins, stations and POIs, with a small toggle/list entry ("Gallery Photos (N)") showing file name, caption/body text, author and coordinates. Selecting a pin shows the photo thumbnail via the existing attachment `dataUrl`.
- Works in Local-Only Mode because it reads the local `comms_messages` cache only; no network calls.

### M57.3 — Tests
- Rust: parse the real `Screenshot` shapes above (with coordinates, without coordinates, without `System`); verify `Screenshot_0014`-style correction of a fallback `system_address`; verify idempotent backfill.
- Vitest: pin filtering by system/body and missing-coordinate exclusion.

---

## 3. Locked Decisions

- **D1 — Journal `Screenshot` is authoritative** for system, body and coordinates when present; the Plan 12 `Status.json` watcher remains the live source and is not removed.
- **D2 — No guessed geotags:** photos without latitude/longitude are listed in the Gallery but never pinned.
- **D3 — Local only:** pins read local SQLite (`comms_messages`, `planet_captures`); no Supabase reads are added, so Local-Only Mode is unaffected.
- **D4 — Scope discipline:** no changes to planned-pin storage, terrain unwrap, Nadir tools, or Zero-AI Mode. Do not split `commands.rs`, `db/mod.rs` or `parser.rs`.

---

## 4. Acceptance Criteria

1. After backfill, `Screenshot_0014.bmp` in `planet_captures` carries HIP 89822 A 3 a and its journal coordinates (or stays unpinned if HIP 89822 cannot be resolved), and no longer claims HIP 88323 with NULL coordinates while the journal line has them.
2. The Planetary Map for HIP 88323 A 2 shows a gallery pin for `Screenshot_0006.bmp` at 44.35°, 80.55°.
3. Gallery photos without coordinates never produce pins.
4. Pins render in both `globe3d` and `equirect2d` and stay correct after system switches.
5. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run when Elite Dangerous is closed).
