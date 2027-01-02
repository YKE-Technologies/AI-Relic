---
id: "104-review"
plan: "[[104-yke-network-full-rebrand-and-data-migration]]"
status: verified
reviewed: "2027-01-01"
---

# Review 104: Full Identity Rebrand (AI-Relic to YKE Network)

## Verification Summary
- **M104.1 Zero-Data-Loss Migration Bridge:**
  - `src-tauri/src/db/mod.rs`: `migrate_legacy_appdata_dir()` copies `%APPDATA%\YTEC\AI-Relic\relic.db` (+ `-wal`/`-shm`) -> `%APPDATA%\YTEC\YKE-Network\yke-network.db`, plus `appearance.json`, `themes/`, `soundpacks/`, and `logs/` without overwriting existing files or deleting the legacy directory. Verified via `migrates_legacy_appdata_without_overwriting_existing_db`.
  - `src-tauri/src/auth/keyring.rs`: Switched primary Windows Credential Manager service to `YTEC.YKE-Network` with automatic read-fallback and promotion from `YTEC.AI-Relic`, and dual-service cleanup on `delete_secret()`. Verified via `promotes_legacy_secret_into_primary_service_when_missing`.
- **M104.2 Manifests, Crate, User-Agent & Scripts:**
  - Updated `package.json` (`yke-network`), `src-tauri/Cargo.toml` (`yke-network` / `yke_network_lib`), `src-tauri/tauri.conf.json` (`productName: "YKE Network"`, `identifier: "tech.yke.network"`, window title `"YKE Network"`), `src-tauri/src/main.rs`, `index.html`, `src-tauri/src/net_etiquette.rs` (`YKE-Network/<ver>`), `.github/workflows/release.yml`, `scripts/publish-local-release.ps1`, `scripts/relic-ctl.ps1`, and added `rebuild-yke-network.bat` (keeping `rebuild-ai-relic.bat` as a forwarding shim).
- **M104.3 UI Copy & Test Sweep:**
  - Updated TitleBar, `document.title`, Welcome/First-Run modals, Diagnostics, Settings, Dashboard, Trade, Comms, Construction, Commodities, and Planetary copy to **YKE Network**, while preserving "AI Relic" strictly inside Nadir's optional AI module, lore, and in-game commodity references.
  - Kept existing WebView2 `localStorage` and IndexedDB keys intact so existing preferences and planetary map caches carry over with zero loss.

## Commands Run
- `npx.cmd tsc --noEmit` -> exit 0
- `npx.cmd vitest run` -> 77/77 files, 469/469 tests passed
- `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` -> 191/191 passed
- `cargo check --manifest-path src-tauri\Cargo.toml --features lab --jobs 4` -> exit 0
