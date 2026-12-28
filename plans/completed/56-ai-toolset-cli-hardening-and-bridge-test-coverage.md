---
id: "56"
title: "AI Toolset Hardening: relic-ctl CLI Fixes, Bridge/CLI Behavioral Tests & Settings Whitelist Sync"
status: completed
target_version: "v1.6.3"
priority: p1
ai_connectivity: low
identity: Grok
depends_on:
  - "[[53-release-ready-mcp-cli-and-view-control]]"
shipped_modules: []
tags: [plan, grok, cli, mcp, control-bridge, testing, nadir, settings]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/56-ai-toolset-cli-hardening-and-bridge-test-coverage.md in full, then implement Plan 56 (M56.1–M56.4) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: fix only the verified items listed, keep Nadir's 10-tool charter, Zero-AI Mode, Local-Only Mode and Plan 53's OFF-by-default release bridge security untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, npx.cmd vitest run, and the new relic-ctl CLI tests (only when Elite Dangerous is closed), and leave Plan 56 in plans/backlog/ for Grok review in plans/review/56-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 56: AI Toolset Hardening — `relic-ctl` CLI Fixes, Bridge/CLI Behavioral Tests & Settings Whitelist Sync

> **Identity: Grok**
> **Status:** Completed 2026-12-28 (M56.1–M56.4 implemented & verified: `cargo test --jobs 2` 162 passed, `tsc --noEmit` exit 0, `vitest run --maxWorkers=2` 38 files / 288 passed, `scripts/test-relic-ctl.ps1` 28 passed).
> **Source:** 2026-12-28 live AI toolset audit (`ED-67`: code inspection, read-only SQLite schema verification across `relic.db` / `relic-lore-v1.sqlite` / `nadir-memory.sqlite`, and live `relic-ctl.ps1` / `relic-ctl.cmd` execution).

---

## 1. Verified Findings (live code & execution, 2026-12-28)

### CLI Defects (`scripts/relic-ctl.ps1` & `scripts/relic-ctl.cmd`)
1. **High — `--out` crashes through `relic-ctl.cmd` / `powershell.exe -File`:**
   - Running `relic-ctl.cmd shot --out C:\Temp\x.png` or `relic-ctl.cmd tour --out C:\Temp\tour` exits `1` with PowerShell's error: `Parameter cannot be processed because the parameter name 'out' is ambiguous. Possible matches include: -OutVariable -OutBuffer.`
   - PowerShell parses `--out` as a built-in common parameter before `relic-ctl.ps1` receives it. `--out=path` also fails with `"Missing value"`.
2. **Medium — Invalid numeric flags crash with raw PowerShell cast error (exit `1` instead of `4`):**
   - `relic-ctl.ps1:65` (`--port`), `:188` (`--body`), and `:289` (`--lines`) use raw `[int]` casts. Non-numeric or overflow inputs (e.g. `nav map3d --body abc`, `--body 99999999999`, `logs --lines abc`, `status --port abc`) throw `Cannot convert value ... to type "System.Int32"` and exit `1`.
3. **Medium — Missing flag values exit `1` instead of `4`:**
   - `relic-ctl.ps1:54-55` calls `Write-Error` before `exit 4`, but line `14` sets `$ErrorActionPreference = "Stop"`, terminating with exit `1` before `exit 4` executes.
4. **Low — Argument validation order & flag hygiene:**
   - Bridge discovery (`relic-ctl.ps1:79-82`) runs before command validation, so `relic-ctl bogus` or bare `nav` exits `2` (`"Local Control Bridge is OFF or unreachable"`) instead of `4` when the bridge is OFF.
   - `-Help` is not recognized (line `34` only checks `-h`, `--help`, `help`).
   - Unknown flags (e.g. `status --bogusflag`) are silently ignored.

### Untested AI Tool & Bridge Surfaces
5. **Release Control Bridge handlers (6 tools, 0 behavioral tests):** `get_bridge_status`, `get_ui_state`, `navigate_view`, `capture_view`, `read_diagnostics`, `get_hip88323_context` only have tool-list presence assertions (`control_bridge.rs:1308-1324`), no handler execution tests.
6. **Debug Dev MCP handlers (3 tools, 0 behavioral tests):** `query_nadir`, `read_relic_forum`, `post_relic_forum` have no behavioral tests.
7. **CLI wrapper (6 subcommands + `.cmd` shim, 0 tests):** `status`, `state`, `nav`, `shot`, `tour`, `logs` and `relic-ctl.cmd` have zero automated tests.
8. **Frontend bridge components (0 component tests):** `src/components/bridge/ControlBridgeListener.tsx` and `src/components/dev/DevFloatingWidget.tsx` have no Vitest component tests.

### Stale UI Display Text
9. **Settings Sandbox Whitelist label drift (`src/components/settings/SettingsPage.tsx:965-966`):** Displays only 5 Nadir tools in the "Sandbox Whitelist" text while `ALLOWED_RELIC_TOOLS` and `relic-grammar.gbnf` enforce all **10** tools.

### Lazy-View Settle Detection (new-user walkthrough, 2026-12-28)
10. **Medium — `nav` reports a lazy view as settled while "Initializing Subsystem..." is still rendered:**
   - `waitForSettle` (`src/components/bridge/ControlBridgeListener.tsx:34-58`) waits two animation frames (`:27-32`, `:40`), then only checks that no system transition is running (`:44-46`) and that the requested sub-tab is registered (`:47-49`). It never checks whether the target view has actually mounted.
   - Most views are `React.lazy` and render inside `<Suspense fallback={<ViewFallback />}>` (`src/App.tsx:430-431`); `ViewFallback` renders "Initializing Subsystem..." (`src/App.tsx:160-166`). Dashboard and `map3d` are eager (`App.tsx:427-428`).
   - On a first visit the lazy chunk is still loading after two frames, so `navigate_view` returns `settled: true` while the fallback is on screen, and a following `shot` can capture the loading screen. The walkthrough saw this on Galactic Map and Roster; a retry about 6 seconds later captured them rendered.

---

## 2. Milestones

### M56.1 — Harden `scripts/relic-ctl.ps1` & `scripts/relic-ctl.cmd`
- Prevent PowerShell common-parameter interception on `--out` (and any future `--*` flags) when invoked via `relic-ctl.cmd` or `powershell.exe -File` (e.g., avoid `[CmdletBinding()]` common-parameter binding on the raw arg collector, or pass `--%` / raw arg forwarding cleanly through `relic-ctl.cmd` and parse `$args` directly).
- Support both `--flag value` and `--flag=value` forms for all value-taking flags (`--out`, `--port`, `--token`, `--tab`, `--system`, `--body`, `--scale`, `--lines`).
- Replace raw `[int]` casts on `--port`, `--body`, and `--lines` with `[int]::TryParse` / `[int64]::TryParse` (with sensible range checks: port `1..65535`, lines `1..5000`, non-negative body ID) returning a clean stderr message and **exit `4`**.
- Replace terminating `Write-Error` calls on user input errors with `[Console]::Error.WriteLine(...)` followed by `exit 4` so `$ErrorActionPreference = "Stop"` never turns usage errors into exit `1`.
- Validate help flags (`-h`, `--help`, `-Help`, `help`), command name, required positional args, and unknown flags **before** attempting bridge discovery/connection so usage errors always exit `4` even when the bridge is OFF.

### M56.2 — Add Behavioral Tests for Bridge Handlers, Debug Tools, CLI & Frontend Components
- **Rust (`src-tauri/src/control_bridge.rs`):** Add unit/handler tests exercising all **6 release tools** (`get_bridge_status`, `get_ui_state`, `navigate_view`, `capture_view`, `read_diagnostics`, `get_hip88323_context`) — covering valid dispatch, invalid/missing arguments, error payload formatting, and auth/host/origin checks.
- **Rust (`#[cfg(debug_assertions)]` / `dev_mcp.rs`):** Add behavioral tests for all **3 debug tools** (`query_nadir`, `read_relic_forum`, `post_relic_forum`) using isolated/in-memory test fixtures (no live sidecar or network required).
- **CLI tests (`scripts/test-relic-ctl.ps1` or integrated test harness):** Run automated black-box tests through **both** `relic-ctl.ps1` and `relic-ctl.cmd` covering all 6 subcommands (`status`, `state`, `nav`, `shot`, `tour`, `logs`), specifically asserting:
  - `relic-ctl.cmd shot --out <path>` and `tour --out <path>` (and `--out=<path>`) parse cleanly and do NOT hit PowerShell parameter ambiguity (exit `2` when bridge OFF, exit `0` against a mock loopback HTTP server).
  - Bad numbers (`--port abc`, `--body abc`, `--body 99999999999`, `--lines abc`), missing flag values (`shot --out`), unknown commands (`bogus`), and unknown flags (`status --bogusflag`) all exit `4` with clear stderr.
  - `-Help`, `--help`, `-h`, `help` all exit `0`.
- **Frontend (`src/components/bridge/__tests__/` or co-located Vitest tests):** Add Vitest component tests for `ControlBridgeListener.tsx` (event subscription, request-ID ack reply, view/tab navigation dispatch, cleanup on unmount) and `DevFloatingWidget.tsx` (renders only when enabled/dev, triggers capture IPC cleanly, handles error state).

### M56.3 — Sync Settings Sandbox Whitelist Display
- Update `src/components/settings/SettingsPage.tsx:965-966` so the "Sandbox Whitelist" display lists all **10** Nadir tools matching `ALLOWED_RELIC_TOOLS` (`src-tauri/src/ai_core/mod.rs`) and `src/lib/relic/tools.ts` (derive from a shared frontend constant or keep a Vitest assertion ensuring the displayed tool names stay in sync with `src/lib/relic/tools.ts`).

### M56.4 — Fix Lazy-View Settle Detection in Local Control Bridge
- Make `waitForSettle` (`ControlBridgeListener.tsx:34-58`) also require that the lazy view has mounted: treat the view as unsettled while the `Suspense` fallback is mounted. Give `ViewFallback` (`App.tsx:160-166`) a stable marker (e.g. `data-view-fallback="true"`) and check for it in the DOM rather than matching the visible text.
- Keep the wait bounded by the existing `maxWaitMs` (3500 ms) loop; if the fallback is still mounted at the deadline, return `settled: false` instead of `true`. Do not add an unbounded wait.
- Eager views (Dashboard, `map3d`) and the Settings modal (its own `Suspense fallback={null}`, `App.tsx:467`) keep their current behavior.
- Add Vitest coverage: settled stays false while the fallback marker is present, becomes true after it unmounts, and returns false when the bounded timeout expires with the fallback still mounted.

---

## 3. Locked Decisions

- **D1 — Exit code contract:** Keep Plan 53's documented exit codes strictly (`0` ok, `2` bridge OFF/unreachable, `3` auth/bridge error, `4` CLI usage / invalid argument). Never leak raw PowerShell exit `1` for user input mistakes.
- **D2 — Zero test pollution:** All new Rust tests must use temporary/in-memory DBs and respect the `cfg!(test)` guard in `diagnostics.rs` so `cargo test` never writes to `%APPDATA%\YTEC\AI-Relic\logs\app.log` or `relic.db`.
- **D3 — No new dependencies or runtime bloat:** CLI tests run on stock Windows PowerShell 5.1 (no external Pester install required). Keep `relic-ctl.cmd` and `relic-ctl.ps1` zero-dependency.
- **D4 — Scope discipline:** Do not modify Nadir's 10-tool charter, `relic-grammar.gbnf`, or Plan 53's OFF-by-default release bridge security model.
- **D5 — Settle contract (M56.4):** `settled` means the requested view is mounted and painted, not merely that the store's `activeView` changed. Detection uses a DOM marker on the Suspense fallback, stays inside the existing bounded timeout, and reports `settled: false` on timeout. No change to bridge auth, request kinds, or reply format beyond the existing `settled` boolean.

---

## 4. Acceptance Criteria

1. `relic-ctl.cmd shot --out C:\Temp\test.png`, `relic-ctl.cmd shot --out=C:\Temp\test.png`, and `relic-ctl.cmd tour --out C:\Temp\tour` parse without PowerShell parameter ambiguity errors (exit `2` if bridge OFF, exit `0` against mock/live bridge).
2. `nav map3d --body abc`, `nav map3d --body 99999999999`, `logs --lines abc`, `status --port abc`, `shot --out` (missing value), `relic-ctl bogus`, and `status --bogusflag` all exit `4` with clean stderr (never exit `1`, never masked as exit `2` when bridge is OFF).
3. `relic-ctl.cmd -Help`, `--help`, `-h`, and `help` all print usage and exit `0`.
4. All 6 release bridge tools and all 3 debug MCP tools have passing Rust behavioral tests.
5. `ControlBridgeListener.tsx` and `DevFloatingWidget.tsx` have passing Vitest component tests.
6. `SettingsPage.tsx` displays all 10 Nadir sandbox tools matching `src/lib/relic/tools.ts`, backed by a sync test.
7. `relic-ctl nav galaxy` followed immediately by `relic-ctl shot` on a first visit captures the rendered Galactic Map, not "Initializing Subsystem..."; `nav` returns `settled: false` only if the lazy view has not mounted within the bounded timeout.
8. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and the CLI test script all pass with 0 errors and 0 warnings (run when `EliteDangerous64.exe` is closed).