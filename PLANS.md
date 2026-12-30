# AI-Relic Roadmap

> **Active Engineering Plans & Obsidian Vault:** All v1.0–v2.1+ specifications live in [`plans/`](./plans/README.md) with standardized YAML frontmatter, Obsidian Bases (`plans/Plans.base`), and a closed-loop execution map (`plans/ROADMAP.md`).

## Shipped History (`78` Completed Plans)
- **v1.0.0 (`e96ea74`):** Tauri 2 desktop `.exe`, Fusion Core HUD, 42-node HIP 88323 baseline, SQLite `relic.db`, `f64` Keplerian 4D engine + Floating Origin, 3D System Map, 2D Orrery, Planetary Surface Map + terrain capture, Trailblazers v2 planner (`3->3->5->7` / `6->6->12->18`), 4D logistics & carrier backfill, local ED journal watcher + 1 Hz live telemetry, 18-state BGS catalog, private YTEC Supabase sync + Discord OAuth (`0001`–`0006`), `X25519` + `AES-256-GCM` E2EE DMs, Frontier cAPI PKCE, and opt-in local Nadir AI Core (`OFF` by default).
- **v1.0.1–v1.2.1:** Collapsible NavRail, sound packs, keybinds, Mining & Materials (Rhino SRV + ring mining), live GalNet reader, Personal/Carrier/Squadron Bank finance, Galactic Lore Timeline (`2026–3312`), bundled offline `lore_seed.sqlite`, Squadron F10 Gallery (`0007`), **Two-Light Accord** 77-slot blueprint, and Squadron Registry + Multi-Faction BGS (`0008`, `YKE Technologies` + `Xenological Protection Agency`).
- **v1.3–v1.5.2:** Dynamic multi-system intake & switching (`HIP 88536` + 139+ YTEC/XPA controlled systems, 15 LY spatial regions, `0009`/`0011`), recursive 2D Orrery, universal Channel & Depot E2EE (`0010`) + WebRTC Voice Wing PTT, barycentre 3D hardening, and Code Audit Tracks A & B (`0012`).
- **v1.5.3–v1.7.0 (Plans 25–77):** Per-display proportional zoom, glanceable Flight & Hauling Status Strip, Zero-AI Gate & resource budget, Nadir toolset & domain intelligence, Galactic Map & Colony Reach (`39`, `50`), 8-batch local journal suites (`41`–`49`, `57`–`61`), startup-hang & diagnostics hardening (`52`, `54`), Local Control Bridge & `relic-ctl` (`53`, `56`), Universal UI System (`74`), Depot-Plan Linking (`75`), Dedicated Missions (`76`), and Dedicated Engineering (`77`).
- **v1.7.1–v1.9 (Plans 79–83, 85–87):** Universal Galactic Map with plotted routes & embeddable cards (`79`), Squadron Cohesion & `<CommsDrawer />` (`80`), Mission Board Overhaul + dedicated Passengers Lounge (`81`), FinTech Trade Desk (`82`), Split Planning & Hauling Pipeline (`83`), Theme Architecture v2 with Chromatic Separation Contract (`85`), compile-time Release AI Isolation + Bridge v2 + cockpit cursors (`86`), and YTEC Corporate Roleplay, Squadron Initiatives, Flight Chronicles & Profile/Roster Overhaul (`87`).

## Active & Planned Backlog
- **v2.0.0-rc1 (Active P0 Gate — Plan 88):** Squadron v1.0 Launch Readiness (`M88.1`–`M88.5` + `0015_squadron_roleplay.sql` + `SQUADRON_RELEASE_GUIDE.md` implemented; `M88.6` 2-account multi-user QA in progress).
- **Post-Launch Backlog (Planned):**
  - **Plan 89 (P1):** YTEC Discord Relay (resilient GalNet replacement + anti-noise edit-in-place Hauling/Carrier/Initiative boards and Trade/Engineering/BGS digests, rack-portable).
  - **Plan 90 (P1):** Dynamic Cross-Domain Squadron Event Engine (multi-module ops across Hauling, Mining, Engineering, Trade, Expeditions, BGS, and Roleplay).
  - **Plan 84 (P1):** Galactic Map Rebuild (YTEC Living Atlas, lifetime flight history & binary RTE engine).
  - **Plan 78 (P2):** Unified Corporation Contribution cloud-sharing phase (local SQLite complete; cloud phase held).

See [`README.md`](./README.md) for project overview, [`AGENTS.md`](./AGENTS.md) for canonical agent instructions, and [`plans/README.md`](./plans/README.md) / [`plans/ROADMAP.md`](./plans/ROADMAP.md) for the live plan index.
