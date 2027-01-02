---
id: "104"
title: "Full Identity Rebrand: AI-Relic to YKE Network (With Zero-Data-Loss Migration)"
status: planned
target_version: "v2.2"
priority: P1
ai_connectivity: low
depends_on:
  - "[[99-sync-bandwidth-hardening-and-self-hosted-backend-sovereignty]]"
shipped_modules: []
tags: [plan, rebrand, yke-network, migration, packaging, identity]
updated: "2027-01-01"
---

# Plan 104: Full Identity Rebrand — AI-Relic to YKE Network

> **Antigravity Prompt (Standalone):**
> Implement Plan 104 ([`plans/backlog/104-yke-network-full-rebrand-and-data-migration.md`](plans/backlog/104-yke-network-full-rebrand-and-data-migration.md)):
> 1. **Zero-Data-Loss Local Migration (`src-tauri/src/db/mod.rs`, `src-tauri/src/auth/keyring.rs`):** On first launch under `YKE Network`, automatically detect and copy/migrate `%APPDATA%\YTEC\AI-Relic\relic.db` -> `%APPDATA%\YTEC\YKE-Network\yke-network.db` (plus `logs/`, `sound_packs/`, `appearance.json`), and read legacy Windows Credential Manager service entries (`ai-relic:*`) seamlessly into `yke-network:*` so no pilot loses journals, E2EE keys, or sessions.
> 2. **Full Code & Manifest Rebrand:** Rename package/product identifiers (`package.json`, `Cargo.toml`, `tauri.conf.json`, `rebuild-yke-network.bat`, `User-Agent: YKE-Network/<ver>`, window titles, installer names, `localStorage` prefix with legacy fallback) while keeping **"AI Relic / Nadir (NDR-11)"** strictly scoped to the optional local AI module and lore dossier.
> 3. **Verification:** Run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, and a fresh-vs-upgrade SQLite + keyring migration test.

> **Status:** Planned (v2.2)
> **Goal:** Establish **YKE Network** as the canonical identity of the desktop application across code, installers, and storage, while reserving "AI Relic" strictly for Nadir's lore and optional local AI module.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:** The project originated as **YKE Network**, then adopted the `AI-Relic` name during early Nadir framing. Now that Nadir is opt-in and compiled out of the main Zero-AI squadron release, `AI-Relic` misrepresents the core multi-user squadron operations platform.
- **Non-Goals:** Do not wipe existing pilots' local databases, E2EE identity keys, or Supabase sessions; do not rename live Postgres tables in a breaking way while older clients exist.

---

## 2. Migration Strategy & Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M104.1 — Data & Keyring Migration Bridge** | Add startup migration from `%APPDATA%\YTEC\AI-Relic\` -> `%APPDATA%\YTEC\YKE-Network\`, legacy `localStorage` key fallback (`ai-relic:*` -> `yke-network:*`), and Windows Credential Manager fallback read + re-save. | Rust unit test verifying legacy DB + keyring entries migrate cleanly without overwrite. |
| **M104.2 — Manifest, Crate & Installer Rename** | Rename `package.json`, `src-tauri/Cargo.toml` (`yke-network` / `yke_network_lib`), `tauri.conf.json` (`productName: "YKE Network"`, identifier `tech.yke.network`), `User-Agent`, CI workflows, and rebuild/release scripts. | Default + `--features lab` builds + NSIS/MSI bundle output verified cleanly. |
| **M104.3 — UI Copy, Docs & Test Sweep** | Replace app-wide "AI-Relic" UI chrome/titles/docs with "YKE Network" while preserving "AI Relic" inside Nadir's lore, containment bay, and `relic-lab/`. | Full `tsc`, `vitest`, `cargo test`, and zero stale product-name strings in main Zero-AI UI. |

---

## 3. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/104-yke-network-full-rebrand-and-data-migration.md`](plans/backlog/104-yke-network-full-rebrand-and-data-migration.md). Implement M104.1 (idempotent `%APPDATA%` + keyring + `localStorage` migration bridge with unit tests) first, then M104.2 (manifests, crate, installer, CI, User-Agent) and M104.3 (UI & docs sweep). Verify all tests and both Zero-AI and Lab builds before committing.
