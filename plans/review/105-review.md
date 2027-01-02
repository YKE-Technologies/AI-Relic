---
id: "105-review"
plan: "[[105-in-app-auto-updater-and-release-channels]]"
status: verified
reviewed: "2027-01-01"
---

# Review 105: Signed In-App Auto-Updater & Release Channels

## Verification Summary
- **M105.1 Signed Updater & Release Pipeline:**
  - Generated local Ed25519 signing keypair at `%USERPROFILE%\.tauri\yke-network.key` / `.pub` (strictly outside the repo) and embedded the public key in `src-tauri/tauri.conf.json` with `bundle.createUpdaterArtifacts = true`.
  - Added `tauri-plugin-updater = "2"` to `src-tauri/Cargo.toml`, registered the plugin in `src-tauri/src/lib.rs`, and implemented `src-tauri/src/commands/updater.rs` (`get_update_channel_state`, `set_update_channel`, `check_for_app_update`, `install_app_update`) with hard `local_only_mode` suppression, 6-hour background check cooldown, Stable/Nightly endpoint routing, and `app-updater://progress` event streaming.
  - Updated `.github/workflows/release.yml`, `rebuild-yke-network.bat`, and `scripts/publish-local-release.ps1` to sign NSIS builds with `TAURI_SIGNING_PRIVATE_KEY` and emit `latest.json` + `.exe.sig` for both Stable (`releases/latest`) and Nightly (`releases/download/nightly`).
- **M105.2 Update UI & Tests:**
  - Built `src/store/updaterStore.ts` + `src/components/settings/AppUpdatesPanel.tsx` (wired into `Settings -> Journals & Status`) and a quiet `Update vX.Y.Z` pill + silent boot check in `TitleBar.tsx`.
  - Added unit tests in `src-tauri/src/commands/updater.rs` and `src/store/__tests__/updaterStore.test.ts`.

## Commands Run
- PowerShell AST check on `scripts/publish-local-release.ps1` -> 0 errors
- `npx.cmd tsc --noEmit` -> exit 0
- `npx.cmd vitest run` -> 78/78 files passed (including `updaterStore.test.ts` and `uiTokenAudit.test.ts`)
- `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` -> 193/193 passed
