---
id: "12"
title: "Accurate Planetary Terrain Capture & Surface Recon"
status: done
target_version: "v1.0"
priority: p2
ai_connectivity: low
depends_on:
  - "[[10-live-ship-telemetry-tracking]]"
shipped_modules:
  - src-tauri/src/journal/screenshots.rs
  - src/lib/orbital/sphereUnwrap.ts
  - src/components/planetary/PlanetaryMapView.tsx
tags: [plan, planetary, terrain, screenshots]
updated: 2026-12-27
---

# Phase 12: Accurate Planetary Terrain Capture & Surface Recon

- **Status:** `Verified (Code Complete — Ready for Live In-Game Capture Test)`
- **Target Area:** Frontend | Rust Backend | Docs
- **Depends On:** Planetary Surface Map (`PlanetaryMapView.tsx`, `planetary.ts`, `sphereUnwrap.ts`)

## 1. Goal
Capture geometrically accurate Odyssey planetary surface terrain for HIP 88323's 27 landable bodies directly from live space using `F10` screenshots + `Status.json` telemetry, with dynamic per-planet altitude guidance and incremental multi-session mosaicking on both the 3D Globe and 2D Equirectangular Chart.

## 2. Guardrails Check
- [x] Hard-scoped to HIP 88323 (`560182888811`)
- [x] Zero outbound public telemetry (no Raven Colonial / EDDN / EDSM / Inara writes)
- [x] Preserves `f64` orbital physics & Floating Origin (`f64` perspective ray-sphere projection)
- [x] No secrets, tokens, or personal paths committed (read-only ED config/screenshots access; textures stored locally in IndexedDB)
- [x] Local AI Core remains OFF by default

---

## 3. Why Naive Capture Methods Fail (Documented Constraints)

1. **System Map preview mismatch:** Elite's System Map / Planetary Map sphere does not match live Odyssey Stellar Forge terrain (craters, flat plains, ridges, and albedo boundaries differ).
2. **GPU frame capture (RenderDoc / Ninja Ripper):** Violates EULA via DLL injection into a live online client, and Stellar Forge synthesizes terrain as frustum LOD patches rather than a whole-planet VRAM texture.
3. **Supercruise Assist (SCA) orbit + Free Camera:** Locks into a fixed near-equatorial orbit (~`0.4R–1.0R`) with steep perspective foreshortening ($\theta_{\max} = \arccos(R/(R+h))$), unlogged Free Camera attitude/FOV, nightside shadows, polar blind spots, and multi-degree 1 Hz `Status.json` lag at orbital speed.
4. **Orbital Cruise `Status.json` boundary:** Elite Dangerous only populates `Latitude`, `Longitude`, and `Altitude` in `Status.json` **inside Orbital Cruise (OC)** or normal space near the surface. Above the OC ceiling in regular Supercruise, those fields disappear.

---

## 4. Dynamic Per-Planet Altitude & Coverage Model

HIP 88323's 27 landable worlds span a 7.6× radius range (`C 4 a` at `638 km` to `A 2` at `4,832 km`). All capture guidance is computed dynamically from `body.radiusM` and the player's vertical FOV (`FOV_v`, read from Elite's `Settings.xml`, default `56.25°`):

| Regime | Target Altitude | Example HIP 88323 Heights | Typical Swath (60° FOV, 16:9) | Best Use |
| :--- | :--- | :--- | :--- | :--- |
| **Wide Survey (Upper OC)** | `0.20R – 0.35R` (just below OC ceiling, 0% throttle = `2.5 km/s`) | `C 4 a`: `130–220 km`<br>`C 3 / C 7`: `250–450 km`<br>`B 3`: `570–990 km`<br>`A 2`: `970–1,600 km` | `~25°–40° lon × 15°–25° lat` | Sunlit regional/hemisphere mosaics |
| **Site Recon (Low OC / Normal)** | `10 – 80 km` (just above `DRP` or hovering in normal space) | Same across all bodies (`40–80 km` OC or `10–20 km` normal) | `~20–80 km` wide patch | Inspecting exact crater flatness & port build sites |

---

## 5. Exact `f64` Perspective Ray-Sphere Projection Math

For each nadir `F10` shot with `Status.json` `(lat0, lon0, h = altitudeM, R = planetRadiusM, headingDeg)` and vertical field of view `FOV_v`:

1. **Camera & surface vectors (`f64`):**
   - $\mathbf{C} = (R + h)\,\hat{\mathbf{u}}(\text{lat}_0, \text{lon}_0)$
   - For each target equirectangular pixel $(\text{lat}, \text{lon})$, $\mathbf{P} = R\,\hat{\mathbf{u}}(\text{lat}, \text{lon})$ and $\mathbf{V} = \mathbf{P} - \mathbf{C}$.
2. **True horizon & grazing-angle cull:**
   - Surface normal at $\mathbf{P}$ is $\hat{\mathbf{n}}_P = \mathbf{P}/R$, view ray toward camera is $\hat{\mathbf{v}} = (\mathbf{C} - \mathbf{P})/\|\mathbf{C} - \mathbf{P}\|$.
   - Reject any pixel where $\hat{\mathbf{n}}_P \cdot \hat{\mathbf{v}} \le \sin(10^\circ)$ (past the horizon or too foreshortened near the limb).
3. **Heading-aligned tangent camera frame:**
   - Local zenith $\hat{\mathbf{z}} = \hat{\mathbf{u}}(\text{lat}_0, \text{lon}_0)$, East $\hat{\mathbf{e}} = \text{normalize}(\hat{\mathbf{Y}} \times \hat{\mathbf{z}})$, North $\hat{\mathbf{n}} = \hat{\mathbf{z}} \times \hat{\mathbf{e}}$.
   - Rotate $(\hat{\mathbf{n}}, \hat{\mathbf{e}})$ by `headingDeg` so camera `+Up` points along ship heading, `+Right` is starboard, and `+Forward` is $-\hat{\mathbf{z}}$ (straight nadir).
4. **Pinhole frustum projection:**
   - Focal length in pixels: $f = \frac{H_{\text{px}}}{2 \tan(\text{FOV}_v / 2)}$.
   - $s_x = \frac{W_{\text{px}}}{2} + f\,\frac{\text{camX}}{\text{camZ}}$, $s_y = \frac{H_{\text{px}}}{2} - f\,\frac{\text{camY}}{\text{camZ}}$ (requiring $\text{camZ} > 0$ and optional center-crop margin to exclude cockpit canopy struts).
5. **Multi-session solar mask & resolution weighting:**
   - Optional **Nightside Mask**: skip pixels where `solarElevationDeg(lat, lon, subSolarLat, subSolarLon) < 6°` so dark nightside frames never overwrite sunlit captures from an earlier/later flight.
   - Weight pixels by $(\hat{\mathbf{n}}_P \cdot \hat{\mathbf{v}})^3 / \max(h / R, 0.01)$ so crisp low-altitude recon patches automatically take priority over lower-res wide OC shots where they overlap.
   - **Incremental Merge:** Optionally composite new shots on top of the body's existing IndexedDB equirectangular texture rather than starting from blank each time.

---

## 6. Data, Schema & IPC Changes

- **Local SQLite (`src-tauri/src/db/mod.rs`):**
  - New `planet_captures` table: `(file_path PRIMARY KEY, file_name, body_id, body_name, latitude_deg, longitude_deg, altitude_m, heading_deg, planet_radius_m, captured_at)`.
- **Rust Screenshot Watcher (`src-tauri/src/journal/mod.rs` or `screenshots.rs`):**
  - Watch `Pictures\Frontier Developments\Elite Dangerous\` via `notify` (250 ms flush debounce).
  - On new image file, read `AppState.live_telemetry.self_anchor.lat_lon_alt`, insert into `planet_captures` (if on a HIP 88323 body), and emit `screenshot://captured`.
- **Tauri Commands (`src-tauri/src/commands.rs`, `src/lib/ipc.ts`):**
  - `get_ed_graphics_fov() -> Option<f64>`: read-only parse of `<FOV>` from `%LOCALAPPDATA%\Frontier Developments\Elite Dangerous\Options\Graphics\Settings.xml`.
  - `list_planet_captures(body_id: Option<i64>) -> Vec<PlanetCaptureRecord>`: returns `F10` shots paired with their saved `Status.json` telemetry.
  - `delete_planet_capture(file_path: String)`: removes metadata row (never deletes user's screenshot file on disk).

---

## 7. UI Surfaces

1. **`PlanetaryMapView.tsx` — Dynamic Survey Guide Card (Right Sidebar):**
   - Computes this planet's **Wide OC Survey** (`0.20R–0.35R`) and **Site Recon** (`10–80 km`) altitude targets and expected ground swath (`km` and `deg`) automatically.
   - When the ship is near this body, shows a live **Capture Readiness Strip**: `OC Active`, `ALT Band`, `HDG`, `Sun Elevation`, plus a suggested next-shot `(lat, lon)` step (~25% overlap).
   - Displays a live badge when new `F10` captures arrive for this body (`N F10 captures ready`) so you never need to hunt through folders.
2. **`TerrainUnwrapModal.tsx` — Perspective Nadir (`F10` Live Space) Mode:**
   - Default mode for live-space captures, listing auto-tagged `planet_captures` for the active body with `Lat, Lon, Alt, Hdg` already populated.
   - Auto-loads vertical `FOV` from `Settings.xml` (editable override), plus toggles for **Merge onto existing terrain map**, **Mask nightside (`< 6°` sun)**, and **Crop margin %** (to trim canopy edges if shooting from the cockpit).
   - Retains **Orthographic Disc** and **Direct Equirectangular Import** tabs as secondary options.

---

## 8. Verification Gate
1. **Unit tests (`npm.cmd run test`):**
   - `f64` perspective projection round-trip at $h = 0.05R, 0.25R, 0.50R$ across arbitrary headings (`0°, 90°, 180°, 270°`), horizon culling at $\arccos(R/(R+h))$, and nightside solar mask exclusion.
2. **Build checks:** `npm.cmd run build` and `cargo check --manifest-path src-tauri\Cargo.toml` pass with zero errors.
3. **Live in-game acceptance check:**
   - Fly to a landable HIP 88323 body with a known surface settlement (e.g., `B 3` or `C 3`), check the Survey Guide's dynamic altitude band, press `F10` nadir with HUD hidden (`Ctrl+Alt+G`), confirm the shot auto-appears in AI-Relic with exact `Status.json` coordinates, project it onto the 3D Globe & 2D Chart, and verify the photographed settlement lines up with the plotted `StationInfo` pin.
