# AI-Relic Architecture

Technical orientation for developers reviewing or contributing to **AI-Relic**.

---

## 1. Runtime Topology & Data Flow

AI-Relic is a local-first Windows desktop application built on **Tauri 2** (Rust backend + WebView2) and **React 19 / TypeScript / Tailwind CSS 4 / Three.js / Zustand**.

```mermaid
flowchart LR
  ED["Elite Dangerous<br/>Journal.*.log &amp; Status.json"] --> W["Rust Watcher &amp; Parser<br/>src-tauri/src/journal/"]
  W --> DB["Local SQLite (WAL)<br/>%APPDATA%/YTEC/AI-Relic/relic.db"]
  RO["Read-Only External Lookups<br/>Spansh · Ardent · GalNet"] --> SRC["Rust Sourcing<br/>src-tauri/src/sourcing/"]
  SRC --> DB
  DB --> CMD["Tauri IPC Commands<br/>src-tauri/src/commands/"]
  CMD <--> IPC["Typed IPC Client<br/>src/lib/ipc/"]
  IPC <--> STORE["Zustand Store<br/>src/store/appStore.ts"]
  STORE --> UI["React 19 Views &amp; Three.js<br/>src/components/"]
  DB <--> SYNC["Optional YTEC Cloud Sync<br/>src-tauri/src/sync/ytec_client.rs"]
  SYNC <--> SB["Private Supabase (Postgres + RLS)<br/>supabase/migrations/0001..0016"]
```

### Core Architectural Boundaries
- **Local-First Persistence:** All Elite Dangerous journals, construction plans, docked markets, hangar ships, mining yields, missions, and personal flight logs persist in embedded SQLite (`rusqlite`, WAL mode). Enabling **Local-Only Mode** disables all outbound cloud sync, Realtime sockets, and presence polling.
- **Zero Outbound Public Telemetry:** AI-Relic never pushes player data, build plans, or carrier cargo to public community aggregators (EDDN, EDSM, Inara, Raven Colonial). External calls (`src-tauri/src/sourcing/`, GalNet) are strictly one-way read-only.
- **Private Squadron Cloud & E2EE:** Squadron state syncs to a private Supabase instance behind Postgres RLS (`is_approved_ytec_member()` / `is_ytec_architect()`). Channel messages and direct messages are encrypted client-side in Rust (`src-tauri/src/crypto/e2ee.rs`) using `X25519` + `HKDF-SHA256` + `AES-256-GCM` before leaving the device. Session tokens are stored in Windows Credential Manager via `keyring`.
- **Compile-Time AI & Bridge Isolation:** Default release builds (`cargo build --release`, `default = []`) completely compile out both the experimental local AI sidecar (`src-tauri/src/ai_core/`, gated behind `#[cfg(feature = "ai-core")]`) and the loopback automation bridge (`src-tauri/src/control_bridge.rs`, gated behind `#[cfg(any(debug_assertions, feature = "dev-bridge"))]`). Passing `--features lab` enables both for local R&D.

---

## 2. Where Everything Lives

### Rust Backend (`src-tauri/src/`)
| Path | Responsibility |
|---|---|
| `lib.rs` / `main.rs` | App bootstrap, Tauri state setup, IPC handler registration |
| `commands/` | Modular Tauri `#[tauri::command]` IPC entrypoints (`colony.rs`, `auth.rs`, `comms.rs`, `squadron.rs`, `telemetry.rs`, `archive.rs`, `journal_suites.rs`, `bridge.rs`, `ai.rs`, re-exported via `mod.rs`) |
| `db/` | SQLite bootstrap & migrations (`schema.rs`, `mod.rs`), plus modular domain ledgers (`chronicle.rs`, `trade_market.rs`, `bgs_missions.rs`, `contribution.rs`, `depot_plan_links.rs`, `galaxy_journal.rs`, `social.rs`, etc.) |
| `journal/` | File watcher, `Status.json` 1 Hz telemetry (`status.rs`), journal event dispatcher (`parser.rs`), and domain ingestors (`hangar.rs`, `bgs_missions.rs`, `station_catalog.rs`, `cost_ledger.rs`, etc.) |
| `auth/` | YTEC Cloud auth (`discord_ytec.rs` covers Discord OAuth PKCE, Email + Password, native OTP/link verification, and password recovery), `frontier_capi.rs`, `pkce.rs`, and Windows Credential Manager (`keyring.rs`) |
| `crypto/e2ee.rs` | Client-side `X25519` + `AES-256-GCM` channel/DM encryption and epoch key wrapping |
| `math/kepler.rs` | `f64` SI-unit Keplerian 4D orbital propagation and parent-chain transforms |
| `sourcing/` | One-way read-only Spansh / Ardent astrometry, market, colony-reach, and 15 LY region clustering |
| `sync/ytec_client.rs` | Authenticated Supabase REST client for squadron sync, E2EE envelopes, and Architect member approvals |
| `diagnostics.rs` | Rotating `app.log` / `crash.log` writer with automatic username/token redaction |
| `ai_core/` *(feature-gated)* | Optional local Nadir sidecar (`llama-server.exe`) and read-only tool sandbox; excluded from main release builds |
| `control_bridge.rs` *(dev/feature-gated)* | Loopback inspection/testing bridge (`127.0.0.1:47321`) used by `scripts/relic-ctl.ps1`; excluded from main release builds |

### Frontend (`src/`)
| Path | Responsibility |
|---|---|
| `App.tsx` | Lazy-loaded workspace router, shell chrome, global event/telemetry wiring |
| `store/appStore.ts` | Central Zustand state (active system snapshot, auth, display profile, system-switch sequence guards) |
| `lib/ipc/` & `lib/types.ts` | Modular typed wrappers around Tauri `invoke()` (`client`, `colony`, `auth`, `ai`, `comms`, `telemetry`, `archive`, `journalSuites`, re-exported via `index.ts`) and shared DTO interfaces |
| `lib/orbital/` & `lib/galaxy/` | `f64` 3D/2D projection, Floating Origin camera math, Galactic Map scene/layers/routes |
| `lib/trailblazers/` & `lib/construction/` | Trailblazers v2 slot/economy math, Two-Light Accord blueprint, Planning-to-Hauling pipeline, depot linking |
| `lib/trade/` & `lib/missions/` | Arbitrage cycle router, execution math, macro economy, mission classification, WMM/massacre analysis |
| `lib/social/` & `lib/comms/` | Squadron presence index, corporate divisions, Supabase Realtime client, WebRTC Voice Wing |
| `components/shell/` | `TitleBar`, `NavRail`, `FlightStatusStrip`, `WelcomeSignInModal`, `YtecEmailAuthForm`, `NativeChromeOverride`, `CockpitCursorLayer` |
| `components/ui/` | Reusable design-system primitives (semantic tokens only, zero hardcoded hex or arbitrary pixel sizes) |
| `components/galaxy/`, `map3d/`, `orrery2d/`, `planetary/` | Multi-scale astrometry and terrain views |
| `components/construction/`, `carriers/`, `trade/`, `mining/`, `engineering/`, `commodities/` | Trailblazers Planning/Hauling, Fleet Carriers, Trade Desk, Mining, Engineering Bench, and Commodities archive |
| `components/missions/`, `bgs/`, `economy/`, `archive/` | Missions & Passengers, Factions/BGS/Territory/Regions, System Economy & Finance, and Lore Archive (`GalNet`, `Codex`, `Beacons`, `Timeline`, `Field Logs`, `NPC Registry`) |
| `components/social/` | E2EE Comms, F10 Gallery, Squadron Initiatives/Chronicles/Charter/Approvals, Profile & Roster |
| `styles/tokens.css` | Semantic monochrome + blackbody thermal design tokens and cockpit theme presets |

---

## 3. Intentional Naming & Historical Compatibility Notes

A few legacy names are preserved intentionally so live local databases and Supabase migrations remain backwards-compatible:

- **`hip88323_*` SQL tables (`hip88323_bodies`, `hip88323_depots`, `hip88323_pilot_presence`):** Originally built for HIP 88323 in v1.0 and later extended with composite `system_address` keys (`0009` / `0012`) to support 139+ dynamic YTEC/XPA systems without destructive table renames on live databases.
- **`src-tauri/src/auth/discord_ytec.rs`:** Originally Discord-only OAuth; now houses all YTEC Cloud authentication (Discord OAuth, Email + Password, OTP verification, and password recovery).
- **`docs/` vs. `plans/`:** `docs/` contains stable reference specifications (astrometry, lore identity, Trailblazers manuals, release guide). `plans/` is the Obsidian-compatible engineering vault (`plans/backlog/` for upcoming specs, `plans/completed/` for shipped history, `plans/ROADMAP.md` for the execution map).

---

## 4. Key Engineering Invariants

1. **`f64` Physics + Floating Origin:** Never pass raw world meters directly to WebGL `float32`. All orbital mechanics run in `f64` SI units (`m`, `s`, `rad`), subtracting camera position in `f64` before casting to `f32`.
2. **Semantic UI Tokens:** Components in `src/components/ui/` and across views must use semantic Tailwind tokens defined in `src/styles/tokens.css` (guarded by `src/lib/__tests__/uiTokenAudit.test.ts` and `src/components/ui/__tests__/uiPrimitives.test.tsx`).
3. **RLS & Secret Discipline:** Every Supabase table enables RLS, revokes `anon`, uses `TO authenticated` with `(select auth.uid())`, and keeps `service_role` keys completely out of client code and git.
4. **Verification Gate:** Before opening a PR or cutting a build, run:
   ```powershell
   npx.cmd tsc --noEmit
   npx.cmd vitest run
   cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4
   cargo test --manifest-path src-tauri\Cargo.toml --jobs 4
   ```
