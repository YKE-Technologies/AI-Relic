# YKE Network

## DISCLAIMER: 
1. This was created using Google's Antigravity Neon Agentic Model. If you are uncomfortable with using AI-created tools, here is your disclaimer. 
2. I've spent extensive time testing and experimenting with the app, and have confidence that "AI Slop" is minimized.
3. There is no AI within the actual app. There is a plan for a lightweight model in the future, locally hosted, but this remains unfinished.

Standalone Windows desktop operations suite for **YKE Technologies (`[YTEC]`)** in *Elite Dangerous*, built for Trailblazers colony development around **HIP 88323** and dynamic multi-system squadron coordination.

Diegetically framed as an authenticated pre-ban AI Relic suspended inside a YTEC fusion containment core, the main release ships **Zero-AI by default**, runs **local-first** against your local Elite Dangerous journals, and enforces **zero outbound public telemetry**.

---

## Core Capabilities

- **Multi-Scale Astrometry & Maps:** Interactive Galactic Map (squadron systems, colony reach, plotted routes, and embeddable cards), `f64` Keplerian 4D System Map with camera-relative Floating Origin, topology-agnostic 2D Orrery, and 3D/2D Planetary Surface Map with geotagged `F10` screenshot pins.
- **Trailblazers Planning & Hauling Pipeline:** Dedicated Planning workspace (Two-Light Accord 77-slot zero-cannibalization blueprint, orbital/surface slot budgeting, economy link preview, ARX planned-name calculator) bridged directly to a live Hauling desk with depot-plan linking, hold-to-depot matching, and read-only commodity sourcing.
- **FinTech Trade Desk & Fleet Carriers:** Docked market ledger, multi-hop arbitrage cycle router, carrier staging and 25k/60k par-level backfill reserves, live jump countdowns, and personal/squadron credit ledgers.
- **Pilot Operations:** Dedicated Mission Board (classification, expiry countdowns, Wing Mining Mission share readiness, Pirate Massacre parallel-stack analyzer, one-click commodity sourcing), Passengers lounge, Mining & Rhino SRV extraction telemetry, Engineering Bench, and Hangar / Kit & Crew ledgers.
- **BGS, Lore & Squadron Roleplay:** Multi-faction BGS oversight (`YKE Technologies` + `Xenological Protection Agency`), 15 LY spatial region clustering across YTEC-controlled systems, offline-seeded Lore Archive + live read-only GalNet reader, Squadron Initiatives (internal CGs), Commander Flight Chronicles, and Scheduled Events.
- **Private Squadron Cloud & E2EE Comms:** Optional Discord sign-in backed by YTEC's private Supabase instance with client-side `X25519` + `AES-256-GCM` end-to-end encrypted channels/DMs, live system presence, P2P WebRTC Voice Wing (Push-to-Talk), and Squadron F10 Gallery. Includes a full **Local-Only Mode** that disables all cloud sync.
- **Cockpit Customization:** Per-monitor viewport scaling, signature monochrome/blackbody cockpit themes with WCAG contrast floors, custom SVG/animated cockpit cursors, sound packs, and configurable workspace keybinds.

---

## Privacy, Telemetry & AI Isolation

- **Zero Outbound Public Telemetry:** YKE Network never sends squadron build plans, carrier cargo, flight journals, or notes to EDDN, EDSM, Inara, or Raven Colonial. Market and system lookups (Spansh, Ardent, Frontier GalNet) are strictly one-way read-only.
- **Zero-AI Main Release:** The experimental local AI core (`Nadir`) and dev control bridge are gated out of default release builds at compile time via Cargo and Vite feature flags. Nothing downloads or runs in the background.
- **Local Secrets Only:** Session credentials live in Windows Credential Manager via Tauri keyring. Build-time public server URLs live in gitignored `.env.production.local` (see [.env.example](.env.example)).

---

## For Squadron Members

See the step-by-step installation, Discord sign-in, and first-run guide in **[docs/SQUADRON_RELEASE_GUIDE.md](docs/SQUADRON_RELEASE_GUIDE.md)**.

---

## Building from Source (Windows)

### Prerequisites
- Windows 10/11 (x64) with WebView2 Runtime
- Node.js 20+ (`npm.cmd`)
- Rust toolchain (`cargo`, MSVC build tools)

### Local Setup & Commands (PowerShell)

```powershell
# 1. Install frontend dependencies
npm.cmd install

# 2. Optional: configure build-time YTEC Cloud URL & publishable key
Copy-Item .env.example .env.production.local

# 3. Run in development mode (Vite HMR + Tauri dev shell)
npm.cmd run tauri dev

# 4. Run checks and unit tests
npx.cmd tsc --noEmit
npx.cmd vitest run
cargo test --manifest-path src-tauri\Cargo.toml --jobs 4

# 5. Build clean Zero-AI Windows release installer
.\rebuild-yke-network.bat
```

The compiled installer is written to `src-tauri\target\release\bundle\nsis\`.

---

## Repository Layout

| Path | Contents |
|---|---|
| `src/` | React 19 + TypeScript + Tailwind CSS 4 + Three.js + Zustand frontend |
| `src-tauri/` | Tauri 2 Rust backend, SQLite (`rusqlite`), `f64` orbital math, ED journal watcher, E2EE crypto |
| `supabase/` | Postgres migrations (`0001` through `0015`) with strict RLS policies |
| `data/` | Static commodity, baseline, and orbital reference datasets |
| `docs/` | Architecture specs, lore identity, Trailblazers manuals, and the Squadron Release Guide |
| `plans/` | Engineering roadmap ([plans/ROADMAP.md](plans/ROADMAP.md)), backlog, completed specs, and domain research |
| `relic-lab/` | Decoupled offline Python training/evaluation tooling for optional Nadir R&D |

---

## Documentation Index

- **[ARCHITECTURE.md](ARCHITECTURE.md)** - Technical architecture, data flow, module map, and contributor invariants
- **[docs/SQUADRON_RELEASE_GUIDE.md](docs/SQUADRON_RELEASE_GUIDE.md)** - Installer handoff, sign-in, and troubleshooting for YTEC members
- **[PLANS.md](PLANS.md)** & **[plans/ROADMAP.md](plans/ROADMAP.md)** - Release history and active engineering roadmap
- **[docs/HIP_88323_COLONY_PLAN.md](docs/HIP_88323_COLONY_PLAN.md)** - Verified 77-slot Two-Light Accord colony blueprint
- **[docs/LORE_IDENTITY.md](docs/LORE_IDENTITY.md)** - Diegetic design language and visual identity
- **[AGENTS.md](AGENTS.md)** - Canonical engineering guardrails and contributor workflow
