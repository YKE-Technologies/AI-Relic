# AI-Relic — Master Chronological Implementation Blueprint

Self-contained technical specification and phased build plan for **AI-Relic**, a standalone Windows desktop application (Tauri 2) dedicated to the **HIP 88323** Elite Dangerous colony operated by **CMDR Dylan D / YKE Technologies (YTEC)**.

This document is written so any engineer or fresh agent session with zero prior chat context can build the exact application chronologically without ambiguity or scope drift.

---

## 1. System Scope & Core Concepts

- **Target System:** `HIP 88323` (`SystemAddress: 560182888811`, `StarPos: [-253.4375, 138.15625, 47.375]`). Full astronomical bounds and entity scale ladder live in [HIP_88323_SURVEY.md](HIP_88323_SURVEY.md).
- **Identity & Visuals:** Monochrome containment chassis + physics-driven Blackbody Thermal Spectrum (`Crimson ↔ Fusion Blue`) + Suspended Fusion Core motif. Full specification lives in [LORE_IDENTITY.md](LORE_IDENTITY.md).
- **Local vs. Global Data Layers:**
  - **Local Layer:** Parsed live from the user's local `%USERPROFILE%\Saved Games\Frontier Developments\Elite Dangerous` journals (`Journal.*.log`, `Status.json`, `Cargo.json`, `Market.json`), plus personal sandbox build drafts stored in local SQLite.
  - **Global Layer:** Served from YTEC's private Supabase backend upon Discord sign-in so colleagues who have never flown to HIP 88323 immediately receive the full star system body graph, authoritative build blueprint, active depot deficits, hauler claims, and staged Fleet Carrier holds.
  - **Bundled Baseline:** A static, verified JSON snapshot of HIP 88323's 38 bodies and 4 barycentres ships inside the app binary so the 2D/3D/4D maps work immediately offline before the first login or local scan.
- **Privacy Stance:** Outbound uploads to public community networks (Raven Colonial, EDDN, EDSM, Inara) are **strictly disabled**. External community APIs (Spansh, Ardent) are used **strictly read-only** for nearby commodity sourcing and optional static recipe refreshes.

---

## 2. Target Repository Layout

```text
AI-Relic/
├── AGENTS.md
├── docs/
│   ├── PLAN.md                      # This master blueprint
│   ├── HIP_88323_SURVEY.md          # Measured orbital bounds & scale ladder
│   └── LORE_IDENTITY.md             # Lore, monochrome + blackbody visual tokens
├── data/
│   ├── hip_88323_baseline.json      # Bundled verified 38-body + 4-barycentre baseline (SI units)
│   └── trailblazers_catalog.json    # YTEC-editable Trailblazers facilities, T2/T3 points, costs, stats
├── supabase/
│   └── migrations/
│       └── 0001_ytec_core.sql       # Private YTEC Postgres schema + RLS policies
├── src/                             # React 19 + TypeScript + Tailwind 4 + Three.js frontend
│   ├── main.tsx
│   ├── App.tsx
│   ├── styles/
│   │   └── tokens.css               # Monochrome chassis + Blackbody CSS custom properties
│   ├── lib/
│   │   ├── ipc.ts                   # Typed Tauri invoke/listen wrappers
│   │   ├── orbital/
│   │   │   ├── kepler.ts            # f64 Kepler solver + parent-tree propagation + time epoch
│   │   │   ├── projection.ts        # Per-parent log compression & Floating Origin transform
│   │   │   └── blackbody.ts         # Kelvin-to-RGB Planck/CIE color & thermal ramp helper
│   │   ├── trailblazers/
│   │   │   └── planner.ts           # Pure deterministic T2/T3 point, slot, stat, and deficit math
│   │   └── types.ts                 # Shared TS domain interfaces matching Rust serde structs
│   ├── store/
│   │   └── appStore.ts              # Zustand state (Local vs Global layer, 4D epoch, active view)
│   └── components/
│       ├── shell/
│       │   ├── TitleBar.tsx         # Frameless Tauri chrome + Suspended Fusion Core status ring
│       │   ├── NavRail.tsx          # Map 2D | Map 3D/4D | Construction | Carriers | Settings
│       │   └── LayerToggle.tsx      # Local (Journal/Sandbox) vs Global (YTEC Server) switch
│       ├── orrery2d/
│       │   └── Orrery2DView.tsx     # Schematic SVG/Canvas hierarchy + orbital/surface slot badges
│       ├── map3d/
│       │   ├── Cartographic3DView.tsx # Three.js 4D viewport + cluster presets + Floating Origin
│       │   ├── TimeController.tsx   # 4D epoch scrubber (Live, 1h/s, 1d/s, 10d/s, 1y/s, date jump)
│       │   └── BodyInspector.tsx    # Selected body telemetry, distances over time, slots, stations
│       ├── construction/
│       │   ├── ConstructionPage.tsx # Active depots, planned build queue, T2/T3 point ledger
│       │   ├── SlotPlannerModal.tsx # Assign facility from trailblazers_catalog.json to body slot
│       │   └── SourcingDrawer.tsx   # Read-only Spansh/Ardent supply finder (depot minus carrier)
│       ├── carriers/
│       │   └── CarrierStagingPage.tsx # Staged carriers, parked body, Frontier cAPI manifest, diff
│       └── auth/
│           └── AuthSettingsModal.tsx  # Discord YTEC login, Frontier cAPI PKCE link, journal path
└── src-tauri/                       # Rust Tauri 2 native backend
    ├── Cargo.toml
    ├── tauri.conf.json
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── db/
        │   ├── mod.rs               # SQLite init & migrations (rusqlite)
        │   └── queries.rs           # Bodies, plans, depots, carriers, local state
        ├── journal/
        │   ├── mod.rs               # notify watcher over ED Saved Games folder
        │   ├── parser.rs            # Incremental JSONL reader filtered to HIP 88323 + hauling
        │   └── models.rs            # Serde structs for Scan, Depot, Contribution, Cargo, Carrier
        ├── math/
        │   └── kepler.rs            # Authoritative Rust f64 Keplerian verifier & unit tests
        ├── auth/
        │   ├── keyring.rs           # Windows Credential Manager secure token storage
        │   ├── discord_ytec.rs      # Supabase Discord OAuth + loopback callback listener
        │   └── frontier_capi.rs     # Frontier OAuth2 PKCE + rate-limited /fleetcarrier client
        ├── sync/
        │   └── ytec_client.rs       # Private Supabase PostgREST / Realtime sync (Global layer)
        ├── sourcing/
        │   └── market_query.rs      # Read-only Spansh & Ardent HTTP clients (strictly GET/search)
        └── commands.rs              # Tauri #[tauri::command] surface
```

---

## 3. Mathematical & Coordinate Specification (Map Core)

All physics and orbital calculations live in double precision (`f64`), normalized strictly to SI units (`meters`, `seconds`, `radians`) per [HIP_88323_SURVEY.md](HIP_88323_SURVEY.md).

### 3.1 4D Keplerian Solver (`kepler.ts` & `kepler.rs`)
For each body $b$ with parent $p$, scan epoch $t_0$ (UTC Unix seconds), mean anomaly $M_0$, orbital period $T$, semi-major axis $a$, eccentricity $e$, inclination $i$, argument of periapsis $\omega$, and longitude of ascending node $\Omega$:
1. Compute mean anomaly at target epoch $t$:
   $$M(t) = \left(M_0 + \frac{2\pi}{T}(t - t_0)\right) \bmod 2\pi$$
2. Solve Kepler's equation $M(t) = E - e\sin E$ for eccentric anomaly $E$ using Newton-Raphson (6 iterations, tolerance $10^{-12}$; handles up to HIP 88323's max $e = 0.183$ to machine precision in 3–4 iterations).
3. Compute orbital-plane coordinates $(x', y', 0)$:
   $$x' = a(\cos E - e), \qquad y' = a\sqrt{1 - e^2}\sin E$$
4. Rotate into parent's 3D reference frame via $R(\Omega, i, \omega) = R_y(\Omega)\,R_x(i)\,R_y(\omega)$ (calibrated and unit-tested against Elite Dangerous's left-handed Y-up convention using actual HIP 88323 `Scan` + `DistanceFromArrivalLS` values).
5. Accumulate hierarchically from root `Null 0`:
   $$\vec{P}_{\text{world}}(b, t) = \vec{P}_{\text{world}}(p, t) + \vec{p}_{\text{local}}(b, t)$$
6. Surface/docked entities (stations, settlements, Fleet Carriers, ship/SRV/Commander telemetry) attach in **parent-local `f64` frames** (body lat/lon/alt or station/carrier offset), guaranteeing millimeter accuracy even at the `9.0 × 10^12 m` outer edge (`BC 2 e`).

### 3.2 Dual Rendering Projection Modes
- **Mode A — Hierarchical Compressed 4D Cartographic (Default):**
  - Preserves exact 3D unit direction vectors, orbital inclination planes, eccentricity shapes, and live 4D motion.
  - Compresses each body's *local* semi-major axis relative to its immediate parent using a smooth per-parent logarithmic mapping with a guaranteed clearance floor:
    $$r_{\text{vis}}(b) \ge r_{\text{vis}}(\text{parent}) + r_{\text{ring\_outer,vis}}(\text{parent}) + \Delta_{\text{margin}}$$
  - Prevents tight binaries (`C 5`/`C 6` at `4,416 km`), tight polar moons (`C 4 a` at `4,819 km`), and ringed gas giants (`BC 1`, `BC 2`) from clipping while keeping `Star A` (`0–3,500 LS`) and `Cluster BC` (`26,150–28,680 LS`) inspectable.
  - Provides instant camera presets: `Whole System`, `Star A`, `Cluster BC`, `BC 1 / BC 2`, and click-to-focus any body.
- **Mode B — True 1:1 Scale (Inspection Mode):**
  - Uses Three.js `logarithmicDepthBuffer: true` and **Camera-Relative Floating Origin**:
    $$\vec{p}_{\text{gpu,f32}} = \text{f32}\!\left(\vec{P}_{\text{world,f64}} - \vec{C}_{\text{camera,f64}}\right)$$
  - Eliminates GPU `float32` jitter (`~1,048 km` error at `30,000 LS`) down to sub-meter fidelity around whichever body, carrier, or station the camera focuses on.

### 3.3 Blackbody Thermal Coloring (`blackbody.ts`)
- Star colors compute directly from real Kelvin surface temperature (`HIP 88323 A` F-class ≈ `6,500–7,000 K` blue-white; `B` and `C` M-class ≈ `2,600–3,200 K` deep thermal red-orange).
- Optional map telemetry overlays (orbital velocity, proximity insolation, depot heat/urgency) share the continuous thermal ramp from `#D93848` (low/containment) → `#D99B38` → `#EDF2FA` → `#3B9EFF` (high-energy fusion blue).

---

## 4. Data Schemas (Local SQLite & Private YTEC Supabase)

### 4.1 Local SQLite (`%APPDATA%/YTEC/AI-Relic/relic.db`)
- `system_bodies`: `body_id INTEGER PRIMARY KEY`, `name TEXT`, `body_type TEXT`, `sub_type TEXT`, `parent_id INTEGER`, `parent_type TEXT`, `radius_m REAL`, `mass REAL`, `surface_temp_k REAL`, `landable INTEGER`, `semi_major_axis_m REAL`, `eccentricity REAL`, `inclination_rad REAL`, `periapsis_rad REAL`, `ascending_node_rad REAL`, `mean_anomaly_rad REAL`, `orbital_period_s REAL`, `epoch_utc REAL`, `rings_json TEXT`, `orbital_slots INTEGER`, `surface_slots INTEGER`, `source TEXT` (`baseline` | `local_journal` | `global_ytec`), `updated_at TEXT`.
- `construction_plans`: `id TEXT PRIMARY KEY`, `layer TEXT` (`local_sandbox` | `global_ytec`), `body_id INTEGER`, `slot_kind TEXT` (`orbital` | `surface`), `slot_index INTEGER`, `facility_key TEXT`, `custom_name TEXT`, `status TEXT` (`planned` | `active` | `built`), `priority INTEGER`, `notes TEXT`, `updated_by TEXT`, `updated_at TEXT`.
- `active_depots`: `market_id INTEGER PRIMARY KEY`, `body_id INTEGER`, `plan_id TEXT`, `station_name TEXT`, `progress REAL`, `complete INTEGER`, `failed INTEGER`, `resources_json TEXT` (`[{symbol, name, required, provided, payment}]`), `source_cmdr TEXT`, `updated_at TEXT`.
- `fleet_carriers`: `market_id INTEGER PRIMARY KEY`, `callsign TEXT`, `name TEXT`, `owner_cmdr TEXT`, `current_system TEXT`, `parked_body_id INTEGER`, `tritium INTEGER`, `cargo_json TEXT` (`[{symbol, qty, for_sale, buy_order}]`), `source TEXT` (`capi` | `market_json` | `journal_delta`), `updated_at TEXT`.
- `journal_cursor`: `file_name TEXT PRIMARY KEY`, `byte_offset INTEGER`, `updated_at TEXT`.
- `app_settings`: `key TEXT PRIMARY KEY`, `value_json TEXT` (`ed_journal_path`, `active_layer`, `capi_poll_minutes`, `ai_core_enabled: false`, `local_only_mode: false`).

### 4.2 Private YTEC Supabase Schema (`0001_ytec_core.sql`)
- `ytec_members`: `discord_user_id TEXT PRIMARY KEY`, `cmdr_name TEXT`, `role TEXT CHECK (role IN ('architect','hauler'))`, `approved BOOLEAN DEFAULT false`, `created_at TIMESTAMPTZ`.
- `hip88323_bodies`, `hip88323_plans`, `hip88323_depots`, `hip88323_carriers`, `hip88323_hauler_claims` (`claim_id`, `depot_market_id`, `commodity_symbol`, `cmdr_name`, `claimed_tons`, `expires_at`), `hip88323_notes`.
- **Row-Level Security (RLS):**
  - `SELECT` on all HIP 88323 tables: requires authenticated Discord user present in `ytec_members` with `approved = true`.
  - `INSERT / UPDATE / DELETE` on `hip88323_plans` & slot definitions: requires `role = 'architect'`.
  - `UPSERT` on `hip88323_depots`, `hip88323_bodies` (monotonic newer timestamps), `hip88323_hauler_claims`, and own carrier row in `hip88323_carriers`: allowed for any approved `architect` or `hauler`.

---

## 5. Journal, Frontier cAPI, & Sourcing Contracts

### 5.1 Elite Dangerous Journal Events Parsed (Read-Only)
- **Identity & Location:** `LoadGame`, `Commander`, `Location`, `FSDJump`, `Docked`, `Undocked`, `SupercruiseEntry`, `SupercruiseExit`.
- **System Cartography (HIP 88323 only):** `FSSDiscoveryScan`, `FSSAllBodiesFound`, `Scan`, `SAAScanComplete`, `SAASignalsFound`, `FSSSignalDiscovered`.
- **Construction (HIP 88323 only):** `ColonisationSystemClaim`, `ColonisationConstructionDepot`, `ColonisationContribution`.
- **Cargo & Carrier Staging:** `Cargo` + `Cargo.json`, `Market.json`, `MarketBuy`, `MarketSell`, `CargoTransfer`, `CarrierLocation`, `CarrierJump`, `CarrierStats`.

### 5.2 Frontier cAPI PKCE Contract
- OAuth2 Authorization Code + PKCE against `auth.frontierstore.net` using loopback redirect `http://127.0.0.1:<ephemeral_port>/callback`.
- No client secret embedded in binary; refresh/access tokens stored strictly in **Windows Credential Manager** via Tauri keyring.
- Endpoint: `GET https://companion.orerve.net/fleetcarrier`.
- Rate limiting: enforce minimum 15-minute background cooldown plus manual refresh button (with 60-second debounce) and debounced refresh on `CarrierJump` / `CargoTransfer` events.

### 5.3 Read-Only Commodity Sourcing
- Computes net deficit per commodity:
  $$\text{NetDeficit}(c) = \max\!\left(0,\ \text{Required}(c) - \text{Provided}(c) - \sum_{\text{YTEC carriers}} \text{Staged}(c)\right)$$
- Queries Spansh (`POST /api/stations/search` read-only search) or Ardent API near `[-253.4375, 138.15625, 47.375]` filtering by landing pad size (`L` default, `M` optional), minimum supply, max distance LY, and max market age. Zero user/project identifiers sent.

---

## 6. Tauri IPC Surface (`src-tauri/src/commands.rs`)

- **System & Maps:** `get_system_snapshot(layer)`, `import_local_journals()`, `get_journal_status()`, `set_journal_path(path)`.
- **Construction:** `get_trailblazers_catalog()`, `upsert_plan_item(layer, item)`, `delete_plan_item(layer, id)`, `get_active_depots(layer)`, `claim_hauling_task(depot_id, commodity, tons)`.
- **Fleet Carriers:** `get_staged_carriers(layer)`, `refresh_frontier_carrier()`, `reconcile_carrier_from_market()`.
- **Sourcing:** `query_commodity_sources(commodity, min_supply, pad_size, max_ly)` (respects `local_only_mode`).
- **Auth & Sync:** `sign_in_discord_ytec()`, `sign_out_ytec()`, `sync_global_state()`, `link_frontier_capi()`, `unlink_frontier_capi()`, `get_auth_status()`.
- **Push Events (Rust → React):** `journal://updated`, `depot://updated`, `carrier://updated`, `sync://status`.

---

## 7. Chronological Build Phases & Verification Gates

Build strictly in order. Do not begin Phase $N+1$ until Phase $N$'s verification gate passes.

### Phase 0 — Scaffold, Visual Shell, & Bundled Baseline
- Initialize Tauri 2 + Rust workspace + React 19 + TypeScript + Vite + Tailwind 4 + Three.js.
- Implement monochrome containment CSS tokens, blackbody thermal ramp, frameless custom title bar, nav rail, and animated SVG **Suspended Fusion Core** status indicator.
- Generate and bundle `data/hip_88323_baseline.json` (38 bodies + 4 barycentres normalized to SI `m`/`s`/`rad`, with barycentre parent links reconstructed per [HIP_88323_SURVEY.md](HIP_88323_SURVEY.md)) and initialize local SQLite `relic.db`.
- **Gate 0:** `cargo check` and `npm run build` pass; `tauri dev` launches standalone window pinnable to taskbar; baseline DB seeds all 42 HIP 88323 nodes cleanly.

### Phase 1 — 4D Orbital Math Engine & Verification Harness
- Implement `f64` Keplerian solver, hierarchical parent-chain propagation, barycentre resolver, and Kelvin blackbody RGB conversion in both Rust (`math/kepler.rs`) and TypeScript (`lib/orbital/`).
- Write deterministic unit tests verifying:
  - Newton-Raphson convergence across `e = 0` to `e = 0.2`.
  - Exact `DistanceFromArrivalLS` reproduction against HIP 88323's measured Spansh distances (`A 1` ~157 LS, `A 8` ~3,496 LS, `B`/`C` ~26,220 LS, `BC 2 d` ~28,679 LS) to validate ED's coordinate handedness.
  - Per-parent log compression non-clipping invariant for `C 5`/`C 6` (`4,416 km`), `C 4 a` (`4,819 km`), and `BC 2` outer ring (`368,810 km`).
  - Floating Origin residual error `< 0.01 m` at `9.0 × 10^12 m`.
- **Gate 1:** All Rust (`cargo test`) and Vitest math tests pass with zero skipped assertions.

### Phase 2 — 2D Orrery & 3D/4D Cartographic Map
- Build **2D Orrery** (`Orrery2DView.tsx`): schematic parent-child tree for `Star A` and `Cluster BC`, showing landable markers, rings, orbital/surface slot counts, built stations (`Kuleshov Mines`), active depots, and parked Fleet Carriers.
- Build **3D/4D Cartographic Map** (`Cartographic3DView.tsx`): Three.js WebGL2 viewport implementing both **Compressed 4D Mode** (default) and **1:1 Floating Origin Mode**, blackbody star shading, inclined orbital ribbons, barycentre markers, cluster focus presets (`Whole System`, `Star A`, `Cluster BC`, `BC 1 / BC 2`), click-to-focus body inspector, and **4D Time Scrubber** (`Live`, `1 hr/s`, `1 day/s`, `10 days/s`, `1 yr/s`, date jump) with live body-to-body LS distance readout over time.
- **Gate 2:** Smooth 60 FPS interaction on HIP 88323 with zero clipping on `C 4 a`, `C 5`/`C 6`, and `BC 2` rings; toggling `Live` ↔ `+1 year` smoothly propagates orbits and updates LS distances accurately.

### Phase 3 — Local Elite Dangerous Journal Watcher (`Local` Layer)
- Implement Rust `notify` watcher + incremental JSONL cursor over `%USERPROFILE%\Saved Games\Frontier Developments\Elite Dangerous` (configurable path in settings).
- Parse and persist `Scan`, `Location`, `FSDJump`, `Docked`, `ColonisationConstructionDepot`, `ColonisationContribution`, `Cargo.json`, `Market.json`, `CargoTransfer`, and `CarrierLocation` filtered to HIP 88323 + active hauling.
- Wire real-time Tauri push events (`journal://updated`, `depot://updated`, `carrier://updated`) so the UI and Fusion Core react live while flying without polling.
- **Gate 3:** Replaying mock + real journal fixtures updates SQLite, shifts body/depot/carrier state live in the 2D/3D maps, and survives partial line writes without corrupting the cursor.

### Phase 4 — Construction Page, Trailblazers Planner, & Read-Only Sourcing
- Author `data/trailblazers_catalog.json` (Tier 1/2/3 orbital & surface facility definitions, point costs/rewards, commodity recipes, stat modifiers).
- Build **Construction Page**:
  - Live active depots from `ColonisationConstructionDepot` with per-commodity progress bars and ship cargo delta preview.
  - Interactive Slot Planner tied directly to HIP 88323's 2D/3D body selection, computing live **Tier 2 / Tier 3 point balances**, cumulative commodity shopping lists, and system stat deltas.
  - Local Sandbox vs. Global YTEC comparison toggle.
- Build **Read-Only Sourcing Drawer**: subtracts staged carrier holds from depot deficits and queries Spansh/Ardent read-only for nearest large-pad supply stations (disabled cleanly when `local_only_mode` is toggled on).
- **Gate 4:** Unit tests verify Tier 2/3 point arithmetic and net deficit subtraction; planner adds/removes facilities on any HIP 88323 body slot and reflects icons immediately on both maps.

### Phase 5 — Fleet Carrier Staging & Frontier cAPI PKCE
- Implement Frontier OAuth2 PKCE login + Windows Credential Manager token storage + rate-limited `/fleetcarrier` fetcher in Rust (`auth/frontier_capi.rs`).
- Build **Fleet Carrier Staging Page**: displays each YTEC carrier (`YTEC` and colleagues' linked carriers), parked HIP 88323 body (linked directly onto the 2D/3D maps), exact hold manifest vs. active depot requirements, tritium reserve, and automatic `Market.json` / `CargoTransfer` fallback when cAPI is not linked.
- **Gate 5:** PKCE flow authenticates cleanly, stores no secrets in plaintext or repo, respects cooldown limits, and accurately subtracts carrier hold stock from HIP 88323 depot deficits.

### Phase 6 — Private YTEC Server Sync & Discord Sign-In (`Global` Layer)
- Deploy `supabase/migrations/0001_ytec_core.sql` (private YTEC Postgres tables + strict RLS enforcing `approved = true` and `architect` vs. `hauler` write rules).
- Implement Discord OAuth loopback login in Tauri (`auth/discord_ytec.rs`) + `Local` vs. `Global` state switcher.
- Sync HIP 88323 body discoveries, Architect-authored build plans, live depot deficits, hauler commodity claims, and staged carrier inventories so newly onboarded YTEC colleagues see full system state immediately upon login without visiting HIP 88323 first.
- **Gate 6:** Fresh install with zero local ED journals logs in via approved Discord account and renders full Global HIP 88323 maps, plans, depots, and carrier holds; unapproved Discord account is rejected by RLS; `hauler` role cannot mutate `hip88323_plans`.

### Phase 7 — Opt-In Local AI Relic Core (Parked, Off by Default)
- **Strictly off by default** (`ai_core_enabled: false`); zero model downloads and zero sidecar processes until user opts in.
- Bundle SHA-256-verified `llama-server` sidecar (CPU-default to preserve GPU VRAM for Elite Dangerous, optional Vulkan toggle); first-run opt-in downloads one SHA-256-verified 3B–4B instruct GGUF model into `%APPDATA%`.
- Bind strictly to `127.0.0.1` on an ephemeral port with a per-launch random bearer token.
- Expose strictly sandboxed, reversible tool calls (`focus_body`, `set_map_epoch`, `query_depot_bottleneck`, `simulate_slot_plan`, `query_carrier_staging`) — never shell/filesystem writes, and explicit UI click confirmation required before any external API mutation.
- **Gate 7:** Fresh boot with setting off spawns zero sidecar processes and makes zero model network calls; when opted in, checksum mismatch aborts cleanly, and tool calls drive the 3D map and planner without hallucinating numbers.

---

## 8. Explicit Post-v1 Backlog (Do Not Pull Into v1)

- Optional per-user opt-in sync to external community trackers (Raven Colonial, Inara, EDSM) for commanders who individually want cross-tool sync.
- Regional 3D sector map (20–50 LY bubble around HIP 88323) beyond the v1 nearby-supply table.
- Automated Windows code-signing certificate pipeline for SmartScreen-clean distribution.
