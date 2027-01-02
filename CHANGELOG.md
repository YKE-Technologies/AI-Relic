# Changelog

All notable changes to **AI-Relic** (YKE Technologies) are documented in this file.
Versioning follows [Semantic Versioning](https://semver.org/) and stays aligned across `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.

## [Unreleased]

### Added
- **Construction Depot Trips / Landings Counter (`tripEstimator.ts`, `HaulingTab.tsx`):** Displays estimated remaining landings per active construction depot (`~N landings @ <cap>t`, with net vs. carrier-covered breakdown) relative to the active ship's live cargo capacity.
- **Dev Screenshot `OPEN` / `SHIPPED` Status Tag (`UiCaptureAnnotatorModal.tsx`):** 1-click toggle to mark annotated UI captures as `OPEN` or `SHIPPED` in sidecar metadata and `DEV_NOTES.md`.
- **Local Rolling `nightly` GitHub Release Uploader (`rebuild-ai-relic.bat`, `scripts/publish-local-release.ps1`):** Local non-lab release builds can now publish NSIS `.exe`, MSI `.msi`, and regenerated `SHA256SUMS.txt` directly to a rolling `nightly` GitHub prerelease via prompt or `--publish` flag, reusing Windows Git Credential Manager (or `gh` CLI) in memory while hard-blocking `--lab` builds and immutable `vX.Y.Z` tags.
- **4-Tier RBAC, Global Codex Portraits & Context-Native Lore Archive Redesign (Plan 102):** Applied `0026_rbac_and_lore_media.sql` (`admin` / `moderator` / `architect` / `hauler` with hardened RLS helpers and `<RoleGate />` visibility layers), added Admin/Moderator `256x256` WebP global portrait & corporate emblem uploads (`lore-media` Supabase Storage + `ytec_lore_media` + SQLite cache), enriched `lore_seed.sqlite` (`field_logs` 25 -> 53 with Project Seraph, all 16 Generation Ships, Zurara & Jameson; `codex_entries` +5 modern Individuals; `community_goals.system_name` 293/359 backfilled), merged Cross-Ref Search into a unified multi-lane chronological **Timeline**, and redesigned Codex, GalNet, Tourist Beacons, Field Logs, and Encyclopedia with distinct context-native layouts.
- **Social & Voice Wing Fidelity v2 (Plan 95):** Passive live voice channel occupancy broadcast via Phoenix Presence CRDT (observers see seated pilots before clicking Join, with automatic disconnect cleanup), per-peer 0% to 200% volume sliders, compact micro E2EE lock icons with 5-minute message grouping, and synced 8-icon tactical post reactions (`0022_comms_reactions.sql`).
- **Collective YTEC Database Stage 2 (`0021`):** Multi-user conflict-safe sync for System BGS snapshots, atomic two-sided Station Markets, completeness-preserving Observed Stations, and per-pilot partitioned Squadron Activity Totals surfaced in Dashboard and Roster.
- **Browser-Style Navigation History (Plan 92 Pillar 1):** Mouse 4 / Mouse 5 and `Alt+Left` / `Alt+Right` history traversal across workspaces and sub-tabs with per-page scroll memory and live thumb-button tester in Settings.
- **Expanded Lore Archive Category & WikiDump Encyclopedia (Plan 93):** Promoted Lore Archive into a dedicated collapsed-by-default NavRail category (`Cross-Ref Search`, `Encyclopedia`, `GalNet`, `Corporations`, `Timeline`, `Codex`, `Beacons`, `Field Logs`, `NPC Registry`), moved `Commodities` into `Pilot Ops` and `Field Manual` into `Trailblazers`, ingested 2,326 cleaned Elite Dangerous Wiki articles (36,945 wikilink edges, per-article CC BY-SA 3.0 contributor attribution) into `lore_seed.sqlite` plus 8,970 diegetically filtered Nadir training chunks (`relic-lab/scripts/ingest_wiki_dump.py`), added `*Pilot's Federation ALERT*` classification and Entity Graph to GalNet, and built the Galactic Corporations Intelligence Map with live GalNet paper trails.
- **Network Etiquette Engine & Session Traffic Telemetry:** Added `net_etiquette.rs` with version-synced `AI-Relic/<version>` User-Agent, per-host third-party pacing (`spansh.co.uk`, `api.ardent-insight.com`, `cms.zaonce.net`), automatic HTTP `429`/`503` `Retry-After` cooldown protection, coalesced journal syncs, jittered reconnect/delta timers with offline & hidden-window throttling, and live per-host traffic counters inside Settings -> Diagnostics.
- **GitHub Actions CI & Automated Windows Releases:** Automated `tsc`, `vitest`, and `cargo test` CI on pushes/PRs, tag-triggered Windows NSIS/MSI release builds with `SHA256SUMS.txt`, and `scripts/bump-version.ps1` for lockstep version bumps.

### Changed
- **Annotated UI Layout Overhaul (Plan 98):** Removed the 980 px right-edge table void in `.relic-manifest-wrap`, upgraded Missions to responsive multi-column grids with Dismiss/Clear Failed & Completed/Restore, de-boxed Dashboard and Profile (adding a dedicated `Profile` slot to NavRail), relocated Frontier cAPI setup to Settings, made Mining active-system and live-ship aware, removed the broken 3D Map Spacetime Filter, and sanitized Codex `"""` quotes.
- **Sync Bandwidth Hardening (Plan 99 Phase 1):** Added SHA-256 push-digest skipping, incremental `updated_at`/`created_at` watermark delta pulls, Realtime bulk-table trimming (`0025`), quiet 5-minute background delta polling, and 180 s presence write deduplication.

### Fixed
- **Zero-AI Release Bundle Tree-Shaking (`vite.config.ts`, `buildFlags.ts`):** Defined compile-time `__AI_CORE_ENABLED__` and `__DEV_BRIDGE_ENABLED__` constants so Vite/Rollup physically strips Nadir AI Core and Control Bridge JS chunks out of default Zero-AI production bundles.
- **Field Manual Link & Galactic Wiki Naming (`PlanningPage.tsx`, `ConstructionPage.tsx`, `NavRail.tsx`):** Fixed the `Field Manual` button in Trailblazers Planning/Construction so it opens `field_manual` instead of Unified Timeline, renamed `Encyclopedia` to `Galactic Wiki`, and removed orphaned `LoreArchivePage.tsx`.
- **Encyclopedia Markdown Heading & List Parsing (`wikiMarkdown.ts`):** Replaced naive blank-line splitting with a line-oriented Markdown parser so all `#` through `######` headings separated by single newlines (4,920+ blocks), nested `- *` system-layout bullet hierarchies, pipe tables, inline bold/italic spans, and `- *Title**` lead artifacts render cleanly and populate the Section Table of Contents accurately.
- **Lore Archive Data & Formatting Hygiene:** Fixed GalNet `*Pilots’ Federation ALERT*` plural-apostrophe detection and stripped the raw markdown lead line from article bodies, scrubbed residual MediaWiki HTML/brace/table artifacts and backfilled 499 missing summaries across all 2,326 ingested Wiki articles, labeled 73 scenic-only Tourist Beacons clearly, and expanded the Galactic Corporations catalog to 24 dossiers covering all major Codex corporations.
- **Multi-Monitor Dev Widget & Roster Timeouts:** Viewport-relative anchoring prevents the Dev Floating Widget from vanishing across monitors, and tightened HTTP pooling + `Connection: close` retry + Realtime self-echo filtering resolved `fetch ytec_members` stalls.

## [1.9.0] - 2026-12-30

### Added
- Release AI Core isolation (Zero-AI main build compiles out Nadir and Control Bridge by default) and custom cursor options (Plan 86).
- YKE Technologies corporate divisions, Squadron Initiatives, Flight Logs, and Events (Plan 87).
- Zero-click E2EE key distribution mesh, in-app Architect member approvals, and transparent YTEC app icon.
