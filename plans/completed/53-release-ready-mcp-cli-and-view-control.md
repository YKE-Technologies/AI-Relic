---
id: "53"
title: "Release-Ready Local Control Bridge: MCP Server, CLI Wrapper, View Control & WebView2 Screenshots"
status: completed
target_version: "v1.6.2"
priority: p1
ai_connectivity: low
identity: Grok
depends_on:
  - "[[35-shell-nadir-ambient-weave-and-zero-ai-mode]]"
  - "[[39-galactic-map-and-multi-scale-navigation]]"
  - "[[52-deep-codebase-audit-startup-hang-and-diagnostics]]"
shipped_modules: []
tags: [plan, grok, mcp, cli, control-bridge, view-control, screenshots, webview2, settings, diagnostics]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/53-release-ready-mcp-cli-and-view-control.md in full, then implement Plan 53 (M53.1–M53.4) following the locked decisions in Section 5 (D1–D4) and the detailed handoff in Section 9. Follow the AI-Relic Plan -> Implement -> Review workflow: keep Nadir's 10-tool charter untouched, do not commit or apply Supabase migrations, run cargo test --jobs 4, cargo check --all-targets --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run (only when Elite Dangerous is closed), and leave Plan 53 in plans/backlog/ for Grok review in plans/review/53-review.md.
```

---

# Plan 53: Release-Ready Local Control Bridge — MCP Server, CLI Wrapper, View Control & WebView2 Screenshots

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source has been changed. Decisions D1–D4 locked; ready for implementation.
> **Source:** Dylan (voice call, 2026-12-28), after the rebuilt v1.2.1 release opened cleanly: give an external agent (Eve, Cursor, Antigravity) a way to hook into the running app, switch views, and take screenshots, with a per-user Settings toggle so each install can keep it off or turn it on.
> **Scope:** Promote the existing dev-only loopback MCP server (`src-tauri/src/ai_core/dev_mcp.rs`) into a release-capable, OFF-by-default, per-user control bridge with confirmed replies, UI state reads, WebView2 `CapturePreview` screenshots, and a small PowerShell CLI (`scripts/relic-ctl.ps1`).
> **Goal:** Let a local agent drive and inspect the release app (`nav`, `state`, `shot`, `tour`, `logs`) through an authenticated `127.0.0.1` endpoint that the user controls from Settings, while Nadir's 10-tool charter stays exactly as it is.

---

## 0. Request & Scope

**Dylan asked for** CLI or command tools that let an agent go into the app, change the view, take screenshots, and have control beyond what Nadir can do, toggleable per user in Settings.

**In scope:**
- Release-capable loopback bridge with bearer-token auth, OFF by default, persisted per account.
- A Settings toggle reachable in release builds and in Zero-AI Mode.
- Confirmed request/reply for `navigate_view` and `capture_view`, plus a new `get_ui_state` read.
- View, sub-tab, system, body, and map-scale targeting.
- Screenshots of the app's own rendered surface, including when another window covers it.
- A zero-dependency CLI wrapper for local agents.
- Reuse of Plan 52 diagnostics (`logs/app.log`, `get_diagnostics_summary`) for the `logs` command.

**Non-goals:**
- No remote or LAN access. The listener binds `127.0.0.1` only.
- No changes to Nadir's tool whitelist, prompt, grammar, or Plan 32 charter tests.
- No write tools that mutate colony, journal, or Supabase data. The bridge controls the UI and reads state.
- No input injection into Elite Dangerous, and no OS-level mouse or keyboard automation.
- No cloud relay, telemetry, or upload of captures.

---

## 1. Audit Findings & Problem Statement

Read-only inspection on WS01, 2026-12-28 ~8:20 AM ET, with the release `ai-relic.exe` (PID `33848`) running. Line numbers refer to the working tree after Plan 52.

| ID | Finding | Evidence |
|---|---|---|
| **A-01** | **No release CLI or external automation hook exists.** The running release process owns no listening TCP port (`Get-NetTCPConnection -State Listen` for PID `33848` returned nothing). There is no CLI binary, no command-line flag handling, no named pipe, and no WebView2 remote-debugging port. | Live process check; no `scripts/` folder in the repo |
| **A-02** | **Nadir's 10 tools are chat-only.** `ALLOWED_RELIC_TOOLS` (`ai_core/mod.rs:41`) and `src/lib/relic/tools.ts` define 10 tools. Only `focus_body` and `set_map_epoch` change the UI, and both jump to `map3d`. They execute only inside `RelicChatPage.tsx` (lines 24, 271) after `execute_relic_tool_check`. | `tools.ts:32-33, 53, 830-832` |
| **A-03** | **A dev-only loopback MCP server already exists.** `dev_mcp.rs` binds `127.0.0.1:47321`, serves `POST /mcp` (JSON-RPC) and `GET /health`, requires `Authorization: Bearer <token>` (32 random bytes, URL-safe base64, `pkce.rs`), and exposes 6 tools: `get_hip88323_context`, `query_nadir`, `read_relic_forum`, `post_relic_forum`, `navigate_view`, `capture_view`. | `dev_mcp.rs:16, 120, 311-385` |
| **A-04** | **The server is compiled out of release builds.** `ai_core/mod.rs:1-2` gates the module with `#[cfg(debug_assertions)]`; `lib.rs:24-25, 265-266, 608-609` gate the runtime state and shutdown the same way. `get_dev_mcp_status` returns `available: false` in release, and `set_dev_mcp_enabled` returns `"Dev MCP Server is disabled in release builds."` | `commands.rs:4495-4551` |
| **A-05** | **The Settings toggle is dev-only, unpersisted, and sits inside the AI section.** It renders only when `import.meta.env.DEV && devMcp?.available` (`SettingsPage.tsx:1004`), inside `settingsTab === "ai"` (line 720). `DevMcpRuntime::default()` always starts `enabled: false` in memory, so the choice is lost on restart. | `SettingsPage.tsx:1004-1055`, `dev_mcp.rs:52-60` |
| **A-06** | **The frontend listeners live only in the dev widget.** `dev-mcp-navigate` and `dev-mcp-capture` are handled in `DevFloatingWidget.tsx:88-127`, which `App.tsx:151-154, 407-409` loads only when `import.meta.env.DEV`. A release build has nothing listening even if the server ran. | as cited |
| **A-07** | **Calls are fire-and-forget.** `navigate_view` emits `dev-mcp-navigate` and replies `{ "navigated": view }` before the UI has changed (`dev_mcp.rs:516-520`). `capture_view` emits `dev-mcp-capture` and replies `{ "captureRequested": true }` with no path (`dev_mcp.rs:522-524`). The widget's capture handler swallows errors with an empty `catch`. | as cited |
| **A-08** | **`navigate_view` does not validate view IDs.** The widget casts the string to `NavSection` and calls `setActiveView`. An unknown ID is stored as `activeView` and can leave the page slot empty. `setActiveView` (`appStore.ts:887`) opens the Settings modal for `"settings"` and applies the Zero-AI redirect `relic -> map3d` (`zeroAiMode.ts`, `ZERO_AI_FALLBACK_VIEW`), which the caller never learns about. The tool description also lists 17 views and omits `galaxy`, `territory`, `galnet`, `beacons`, `codex`, `gallery`, and `squadron`. | `DevFloatingWidget.tsx:95-106`, `dev_mcp.rs:376` |
| **A-09** | **Screenshots capture whatever is on screen at the window's coordinates.** `capture_ui_review_snapshot` (`commands.rs:2360`) reads the window's outer position and size, then spawns `powershell.exe` to run `Graphics.CopyFromScreen` (line 2420). Anything covering the window is captured instead, and a minimized window yields off-screen coordinates. It is a synchronous command that waits on a child process. The capture folder resolves to the repo's `ui-captures/` when a `package.json` is found above the exe, otherwise `%APPDATA%\YTEC\AI-Relic\ui-captures`. | `commands.rs:2333-2357, 2410-2432` |
| **A-10** | **No `Origin` / `Host` checks.** `dev_mcp.rs` checks only the bearer token. A browser page cannot read the token, but a release surface should still reject browser-originated requests outright. | `dev_mcp.rs` header parsing, lines ~215-245 |

**Useful existing pieces to build on:**
- `getAppContextSnapshot()` (`src/lib/telemetry/appContext.ts`) already returns `activeView`, `activeSubTab`, `selectedBodyId`, `selectedBodyName`, `activeLayer`, projection/camera mode, `uiScale`, viewport size, and `devicePixelRatio`.
- `reportActiveSubTab(view, subTab)` is already called by `ConstructionPage`, `MiningPage`, `EconomyPage`, and `FactionsPage`. `CommoditiesPage`, `ProfileRosterPage`, and `LoreArchivePage` keep sub-tabs in local `useState` and do not report them.
- Plan 52 added `diagnostics::build_diagnostics_summary` / `get_diagnostics_summary` (boot stages, `appLogTail`, `crashLogTail`, DB sizes) and `diagnostics::sanitize_text`.
- `webview2-com 0.39.1` and `webview2-com-sys 0.39.1` are already in the dependency tree, and `lib.rs:353` already uses `with_webview` for WebView2 settings. `ICoreWebView2::CapturePreview` and `CapturePreviewCompletedHandler` are present in those crates.
- The window uses `"decorations": false` (`tauri.conf.json:21`), so the custom TitleBar is part of the web content and appears in a WebView2 capture.
- Per-account settings already follow the `ai_core:<field>:<user_id>` key pattern (`db/mod.rs:2544`).

---

## 2. History-Aware Context

- The dev MCP server and 3-way Relic Forum arrived with Nadir v2.0 (commit `8661795`) as a developer aid for Antigravity. Keeping it debug-only was intentional at that time. Plan 53 promotes the transport and the two UI tools; the forum stays a dev feature.
- Plan 35 `M35.1` made Zero-AI Mode the default and routes every AI UI element through `<AiGate>`. The control bridge is an automation surface for external agents and does not depend on Nadir, so its toggle must be reachable while Nadir is off. Today the dev toggle is inside the AI Core tab, which is the wrong home for it.
- Plan 39 added the `galaxy` view and `mapNav` state; Plan 51 added the NavRail map ladder. `navigate_view` must accept the full current `NavSection` union (23 IDs in `src/lib/types.ts`).
- Plan 52 moved startup work off the main thread and added diagnostics. Bridge startup must follow the same rule: bind on a background task, never block `.setup()`.

---

## 3. Design & Architecture

```text
relic-ctl.ps1  ──┐                                   ┌── control-bridge://request {requestId, kind, args}
local MCP      ──┼─► 127.0.0.1:<port>/mcp ─► control_bridge.rs ─┤        │
client         ──┘   Bearer token, Origin/Host guard │  (pending map)    ▼
                                                     │          <ControlBridgeListener /> (App.tsx, dev + release)
                                                     │                  │ validates, applies, reads state
                                                     ◄── control_bridge_reply(requestId, result) ──┘
                                                     │
                                                     └── CapturePreview (webview2-com) ─► ui-captures/<view>_<stamp>.png
```

Release tool surface (advertised by `tools/list`):

| Tool | Purpose | Notes |
|---|---|---|
| `get_bridge_status` | Bridge version, app version, build mode, uptime | Replaces reliance on unauthenticated `/health` for details |
| `get_ui_state` | Current view, sub-tab, settings tab/open, system, body, map scale, display zoom, Zero-AI and Local-Only flags, window state, diagnostics summary | Read-only |
| `navigate_view` | Switch view with optional `subTab`, `settingsTab`, `systemName` / `systemAddress`, `bodyId`, `mapScale` | Returns the actual resulting state |
| `capture_view` | Save a PNG of the app surface, optional metadata sidecar | Returns the saved path |
| `read_diagnostics` | Tail of `app.log`, `boot.log`, `crash.log` (sanitized) | Backs `relic-ctl logs` |
| `get_hip88323_context` | Existing read-only colony summary | Kept |
| `query_nadir` | Existing Nadir prompt | Only listed and callable when Nadir is enabled for the active account (D3) |

`read_relic_forum` and `post_relic_forum` stay in debug builds only.

---

## 4. Phased Milestones

### Milestone M53.1 — Release-Capable Loopback Control Bridge & Persisted Per-User Toggle

- **Targets:** new `src-tauri/src/control_bridge.rs`, `src-tauri/src/ai_core/dev_mcp.rs`, `src-tauri/src/ai_core/mod.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/db/mod.rs`, `src/lib/ipc.ts`, `src/lib/types.ts`, `src/components/settings/SettingsPage.tsx`.
- **Work:**
  1. Create `src-tauri/src/control_bridge.rs` (compiled in all builds) holding the HTTP/JSON-RPC transport, bearer check, runtime state, and pending-reply map. Move the shared transport out of `dev_mcp.rs`; keep `dev_mcp.rs` as a debug-only wrapper that registers the forum tools.
  2. Bind strictly to `127.0.0.1`. Default port `47321`; if busy, report `lastError` in Settings and stay OFF.
  3. Auth: `Authorization: Bearer <token>`, compared in constant time. Reject `POST /mcp` when an `Origin` header is present, and reject when `Host` is anything other than `127.0.0.1:<port>` or `localhost:<port>` (A-10). `GET /health` returns only `{ "status": "ok" }`.
  4. Persist per account in `app_settings` as `control_bridge:enabled:<user_id>` (and optional `control_bridge:port:<user_id>`), following the `ai_core:<field>:<user_id>` pattern. Default OFF for every account. On launch, and whenever the active account changes (login, `sign_out_ytec`, profile switch), start or stop the bridge to match that account's saved value, on a background task.
  5. New commands: `get_control_bridge_status`, `set_control_bridge_enabled`, `regenerate_control_bridge_token`, `control_bridge_reply`. Keep the old `*_dev_mcp_*` commands as debug-only aliases so the dev widget keeps working.
  6. Settings: add a **Local Control Bridge (Agents & CLI)** section on the **Diagnostics** tab (`settingsTab === "diagnostics"`), outside `<AiGate>` and outside the AI Core tab. Show the toggle, port, listening state, endpoint, **Copy Token**, **Regenerate Token**, and the discovery-file path. The copy explains that it lets local tools switch views and take screenshots, and that it is OFF by default.
  7. Local-Only Mode does not gate the bridge, because it never leaves `127.0.0.1`. `get_ui_state` reports the Local-Only flag so agents can see it.
  8. Discovery file (D1 default): while running, write `%APPDATA%\YTEC\AI-Relic\control-bridge.json` with `{ port, token, pid, startedAt }`. Delete it on toggle OFF, account switch to a disabled account, and app exit (`RunEvent::Exit`). On launch, delete a stale file whose `pid` is not a live `ai-relic.exe`. `%APPDATA%` is already per-user; also trim inherited ACLs to the current user with `icacls` semantics if practical.
  9. Log bridge start, stop, auth failures (count only, never the token), and each tool call name to `logs/app.log` through Plan 52 diagnostics. Add the token and discovery path to `sanitize_text` patterns.
  10. Tool gating (D3 locked): release `tools/list` is strictly UI, state, capture, and diagnostics tools; `query_nadir` and the forum tools stay debug-only in `dev_mcp.rs`.
- **Exit gate:** Release build starts with no listening port when the toggle is OFF. Toggle ON opens `127.0.0.1:47321`; toggle OFF closes it and removes the discovery file. Restarting the app restores the saved choice for that account.

### Milestone M53.2 — Release Frontend Listener, Confirmed Replies, UI State Reads & Sub-Tab Control

- **Targets:** new `src/components/bridge/ControlBridgeListener.tsx`, new `src/lib/bridge/controlBridge.ts`, `src/App.tsx`, `src/store/appStore.ts`, `src/lib/telemetry/appContext.ts`, `src/components/commodities/CommoditiesPage.tsx`, `src/components/social/ProfileRosterPage.tsx`, `src/components/status/LoreArchivePage.tsx`, `src/components/dev/DevFloatingWidget.tsx`.
- **Work:**
  1. Mount a headless `<ControlBridgeListener />` in `App.tsx` in dev and release builds. It subscribes to `control-bridge://request` only while the bridge is enabled, and cleans up with the cancelled-guard pattern from Plan 52 F-15.
  2. Request/reply: the bridge assigns a `requestId`, emits the request, and awaits `control_bridge_reply` with a timeout (default 5 s for navigation and state, 10 s for capture). On timeout it returns an MCP error naming the request kind. Pending entries are dropped after reply or timeout.
  3. `navigate_view`: validate `view` against the full `NavSection` list; unknown IDs return an error listing valid IDs and leave the UI unchanged. Apply through `setActiveView` / `openSettingsTab`, wait two animation frames (and for `systemTransition` to settle when a system switch is requested), then reply with the actual state. A Zero-AI `relic` request replies `{ requested: "relic", activeView: "map3d", redirected: true, reason: "Zero-AI Mode" }`.
  4. Optional targets: `systemName` / `systemAddress` goes through the existing `switchManagedSystem` path, so Plan 24 stale-switch guards and the Plan 39 Local-Only "Not cached" rule still apply and their errors are returned. `bodyId` sets `selectedBodyId`. `mapScale` (`galaxy` / `system` / `planetary`) uses the existing Plan 39/51 navigation actions.
  5. Sub-tabs (D2 default): add a small sub-tab registry in `src/lib/bridge/` where a page registers its current sub-tab and a setter. Add `reportActiveSubTab` plus registration to `CommoditiesPage`, `ProfileRosterPage`, and `LoreArchivePage`. Pages covered: Construction, Mining, Economy, Factions, Commodities, Profile/Roster, Lore Archive, plus Settings tabs (already in `appStore.settingsTab`). Invalid sub-tab IDs return an error listing that page's valid IDs.
  6. `get_ui_state`: build from `getAppContextSnapshot()` plus `settingsOpen`, `settingsTab`, `mapNav`, active system name/address, Zero-AI and Local-Only flags, window minimized/visible state, and a short diagnostics summary from `get_diagnostics_summary`.
  7. Dev widget: keep its manual capture and annotator features; route its `dev-mcp-*` listeners through the shared listener so dev and release behave the same, and avoid double handling.
- **Exit gate:** From a release build, `navigate_view` to each of the 23 view IDs returns the view actually shown; an unknown ID returns an error; `relic` under Zero-AI Mode reports the redirect; sub-tab requests land on the requested tab for all 8 tabbed surfaces.

### Milestone M53.3 — WebView2 `CapturePreview` Screenshots (Replacing `CopyFromScreen`)

- **Targets:** new `src-tauri/src/capture.rs`, `src-tauri/src/commands.rs` (`capture_ui_review_snapshot`), `src-tauri/src/control_bridge.rs`.
- **Work:**
  1. Implement `capture_webview_png(window, out_path)`: call `window.with_webview`, get `CoreWebView2()`, create a file-backed `IStream`, and call `CapturePreview(PNG, stream, handler)` with `CapturePreviewCompletedHandler`. Signal completion to the async caller through a channel with a timeout (default 8 s).
  2. Use it for `capture_view` and for the existing `capture_ui_review_snapshot` command, so the dev widget and annotator also get true window captures. Make the command `async` so waiting on capture never blocks the UI thread.
  3. Before capture, the frontend listener hides transient dev overlays if present and waits two frames so the latest WebGL frame is composited. Verify the Galaxy, 3D Map, and Planetary canvases are non-blank in the PNG; if a canvas comes out blank, request a redraw before capture.
  4. If the window is minimized, reply with an error stating that, unless `restore: true` is passed, in which case unminimize, capture, and re-minimize.
  5. Reply with `{ path, width, height, view, subTab, capturedAt, method: "webview2" }` and write the optional metadata JSON sidecar (existing `AppContextSnapshot` format) next to the PNG.
  6. Keep `CopyFromScreen` only as a fallback when WebView2 capture errors; mark the reply `method: "copy_from_screen_fallback"` and log a warning.
  7. Retention (D4 default): after each capture, prune `ui-captures/` bridge captures to the newest 50 PNG + sidecar pairs. Never delete annotated files (`*_annotated.png`) or `DEV_NOTES.md`.
- **Exit gate:** With another window (for example File Explorer) covering AI-Relic, `capture_view` saves a PNG showing AI-Relic's own UI, including the TitleBar and any visible Three.js canvas. No `powershell.exe` process is spawned on the normal path.

### Milestone M53.4 — Lightweight External CLI Wrapper (`scripts/relic-ctl.ps1`)

- **Targets:** new `scripts/relic-ctl.ps1`, optional `scripts/relic-ctl.cmd` shim, `docs/` usage note.
- **Work:**
  1. PowerShell 5.1-compatible script using `Invoke-RestMethod` only. Reads `%APPDATA%\YTEC\AI-Relic\control-bridge.json` unless `--port` / `--token` are given. Never prints the token.
  2. Commands:
     - `status` — bridge reachable, app version, build mode, port.
     - `state` — `get_ui_state` output as JSON (`--json`) or a short summary.
     - `nav <view> [--tab <id>] [--system <name|address>] [--body <id>] [--scale <galaxy|system|planetary>]` — prints the resulting state.
     - `shot [--out <path>] [--restore]` — prints the saved PNG path; `--out` copies the file to the requested location.
     - `tour [--views a,b,c] [--out <dir>]` — navigates and captures each view (default: all top-level views except `relic` when Zero-AI Mode is on), writes a `tour.json` index.
     - `logs [--lines N] [--file app|boot|crash]` — sanitized diagnostics tail.
  3. Exit codes: `0` success, `2` bridge off or unreachable (prints "Enable Settings → Diagnostics → Local Control Bridge"), `3` unauthorized, `4` invalid view/sub-tab or tool error, `5` timeout.
  4. Works from PowerShell, the Eve/Cursor shell on WS01, and any local MCP client pointed at `http://127.0.0.1:<port>/mcp` with the bearer token.
- **Exit gate:** Each command runs against the release build and returns the documented output and exit codes.

---

## 5. Decisions (Locked)

| # | Decision | Chosen Option | Rationale |
|---|---|---|---|
| **D1** | Token handoff to local agents | **Decided — (a):** Write user-only `control-bridge.json` while running and delete on stop (plus Copy / Regenerate Token in Settings). | Lets external agents and `relic-ctl` connect without manual token copying each session while staying OFF by default and cleaning up on stop/exit. |
| **D2** | Sub-tab control scope | **Decided — (a):** Sub-tab registry across all 8 tabbed surfaces (Construction, Mining, Economy, Factions, Commodities, Profile/Roster, Lore Archive, Settings tabs). | Four pages already report via `reportActiveSubTab`, and jumping straight into sub-tabs like Engineering, Hangar, and Diagnostics is the main value of automated UI checks. |
| **D3** | `query_nadir` exposure in release | **Decided — (b):** Keep the release bridge limited to UI, state, capture, and diagnostics tools; keep `query_nadir` debug-only. | Keeps external agent control cleanly decoupled from Nadir's chat and 4 GB local sidecar, matching the goal of lightweight UI control beyond Nadir. |
| **D4** | Capture retention | **Decided — (a):** Auto-prune bridge captures in `ui-captures/` to the newest 50, never pruning `*_annotated.png` or `DEV_NOTES.md`. | Prevents `relic-ctl tour` runs from accumulating clutter on disk while keeping manually annotated review files intact. |

---

## 6. Risks & Edge Cases

- **Token on disk (D1):** Any process running as the same Windows user can read the discovery file. That matches the existing trust level of the local account; the file exists only while the bridge is ON.
- **Port conflict:** Another process on `47321` leaves the bridge OFF with a visible `lastError`; the user can pick another port in Settings.
- **Account switching:** A shared PC with two accounts must not inherit the other account's ON state. Re-evaluate on every active-account change.
- **Slow views:** 3D Map and Galaxy build scenes asynchronously. Replies wait for settle with a timeout and report `settled: false` if the timeout hits, so agents can retry `state`.
- **WebGL capture:** `preserveDrawingBuffer` is unset on all three Three.js renderers. Composited `CapturePreview` normally includes the presented frame; verify and redraw if blank.
- **Minimized or hidden window:** Return a clear error when the window is minimized, so no blank or stale PNG is saved.
- **Capture folder location:** `resolve_ui_captures_dir` picks the repo folder in dev and `%APPDATA%` in an installed release. The reply always returns the absolute path, so agents do not need to guess.
- **Dev parity:** Existing dev workflows (forum, widget capture, annotator) must keep working in debug builds.

---

## 7. Acceptance Criteria & Verification

**Automated:**
- `cargo test --jobs 4` passes, including new tests for:
  - Bearer check accepts the right token and rejects missing/wrong tokens; `Origin` present or foreign `Host` is rejected.
  - Per-account persistence: default OFF, saved ON survives reload, account B does not inherit account A's value.
  - Discovery file is written on start and removed on stop; stale file cleanup.
  - Pending-reply map resolves by `requestId` and times out cleanly.
  - Release `tools/list` exposes only UI, state, capture, and diagnostics tools (excluding forum tools and `query_nadir`).
  - `ALLOWED_RELIC_TOOLS` still has exactly 10 entries and the Plan 28/32 lockstep tests still pass.
  - Capture pruning keeps 50 newest bridge captures and leaves annotated files alone.
- `cargo check --all-targets --jobs 4` reports 0 errors and 0 warnings.
- `npx.cmd tsc --noEmit` and `npx.cmd vitest run` pass, including tests for view ID validation, Zero-AI redirect reporting, sub-tab registry validation, and listener cleanup.

**Live release smoke test on WS01 (after `tauri build`, with Elite Dangerous closed if a rebuild is needed):**
1. Launch release `ai-relic.exe`. `Get-NetTCPConnection -State Listen` shows no port for the app, and `control-bridge.json` does not exist.
2. Settings → Diagnostics → Local Control Bridge → ON. Port `47321` listens on `127.0.0.1` only, and `control-bridge.json` exists.
3. `relic-ctl status` and `relic-ctl state` return current state.
4. `relic-ctl nav mining --tab engineering` switches view and tab, and prints the resulting state.
5. `relic-ctl nav relic` with Zero-AI Mode on reports `activeView: "map3d"` and `redirected: true`.
6. `relic-ctl nav nope` exits `4` and the UI stays where it was.
7. Cover AI-Relic with another window, then `relic-ctl shot`. The PNG shows AI-Relic, and the path is printed.
8. `relic-ctl tour` writes one PNG per view plus `tour.json`.
9. `relic-ctl logs` prints sanitized lines from `app.log`.
10. Turn Nadir off and on: the bridge toggle stays visible and keeps its state.
11. Turn Local-Only Mode on: the bridge still answers.
12. Toggle OFF. The port closes, `control-bridge.json` is deleted, and `relic-ctl status` exits `2`.
13. Restart with the toggle ON: the bridge starts automatically for that account.

---

## 8. Guardrails Check

- [ ] Binds `127.0.0.1` only; no outbound network from the bridge.
- [ ] OFF by default for every account; per-user persisted choice.
- [ ] Toggle reachable in release builds and in Zero-AI Mode, outside `<AiGate>`.
- [ ] Nadir's 10-tool charter, prompt, grammar, and tests unchanged.
- [ ] No tokens written to logs, plan files, or CLI output.
- [ ] Bridge startup never blocks `.setup()` or the UI thread.
- [ ] HIP 88323 (`560182888811`) stays the Primary Home; system switches go through existing guarded paths.

---

## 9. Antigravity Follow-Up Prompt

```text
Implement Plan 53 (plans/backlog/53-release-ready-mcp-cli-and-view-control.md): Release-Ready Local Control Bridge.

Before editing, read plans/README.md, the full Plan 53, and these files: src-tauri/src/ai_core/dev_mcp.rs, src-tauri/src/ai_core/mod.rs (lines 1-2 and ALLOWED_RELIC_TOOLS), src-tauri/src/lib.rs (dev_mcp state, setup, exit handler, with_webview at ~353), src-tauri/src/commands.rs (capture_ui_review_snapshot ~2360, dev MCP commands ~4495-4551, get_diagnostics_summary ~5575), src-tauri/src/db/mod.rs (ai_core:<field>:<user_id> key pattern ~2544), src/components/dev/DevFloatingWidget.tsx (dev-mcp listeners ~88-127), src/components/settings/SettingsPage.tsx (dev MCP toggle ~1004, tabs ~262-269), src/App.tsx (dev widget mount ~151, ~407), src/store/appStore.ts (setActiveView ~887), src/lib/ai/zeroAiMode.ts, src/lib/telemetry/appContext.ts.

Locked decisions (D1-D4): D1 (a) user-only control-bridge.json discovery file deleted on stop, D2 (a) all 8 tabbed surfaces in the sub-tab registry, D3 (b) release bridge is strictly UI, state, capture, and diagnostics only (keep query_nadir and forum tools debug-only), D4 (a) auto-prune bridge captures to the newest 50 without deleting annotated files.

1. M53.1: Add src-tauri/src/control_bridge.rs compiled in all builds. Move the loopback HTTP/JSON-RPC transport and bearer check there; keep dev_mcp.rs as a debug-only wrapper for the forum tools. Bind 127.0.0.1 only, default port 47321. Constant-time bearer comparison; reject requests with an Origin header or a Host other than 127.0.0.1:<port> / localhost:<port>. Persist control_bridge:enabled:<user_id> (default OFF) and re-apply it on launch and on active-account change, on a background task. Add get_control_bridge_status, set_control_bridge_enabled, regenerate_control_bridge_token, control_bridge_reply. Add a "Local Control Bridge (Agents & CLI)" section on Settings > Diagnostics, outside <AiGate>, with toggle, port, state, Copy Token, Regenerate Token. Write %APPDATA%\YTEC\AI-Relic\control-bridge.json while running and delete it on stop, account change to disabled, exit, and stale pid on launch. Log bridge events to logs/app.log without the token.
2. M53.2: Add a headless <ControlBridgeListener /> mounted in App.tsx in dev and release, active only while the bridge is enabled, with cancelled-guard cleanup. Implement requestId confirmed replies with timeouts. Validate navigate_view against the full NavSection union; return the actual activeView, including Zero-AI relic -> map3d redirects. Support subTab, settingsTab, systemName/systemAddress (through switchManagedSystem and its Local-Only guards), bodyId, and mapScale. Add a sub-tab registry; make CommoditiesPage, ProfileRosterPage and LoreArchivePage report and accept sub-tabs. Add get_ui_state built on getAppContextSnapshot plus settings, mapNav, system, Zero-AI/Local-Only flags, window state and diagnostics summary. Keep dev widget features working without double handling.
3. M53.3: Add src-tauri/src/capture.rs using WebView2 ICoreWebView2::CapturePreview (webview2-com) to write PNG. Use it for capture_view and capture_ui_review_snapshot, make the command async, return the saved path and method, handle minimized windows, and keep CopyFromScreen only as a labelled fallback. Apply D4 retention without deleting *_annotated.png or DEV_NOTES.md.
4. M53.4: Add scripts/relic-ctl.ps1 (PowerShell 5.1, no dependencies) with status, state, nav, shot, tour, logs; read the discovery file or --port/--token; never print the token; use exit codes 0/2/3/4/5 as specified.
5. Do not change ALLOWED_RELIC_TOOLS, the Nadir prompt, grammar, or Plan 32 charter tests. Do not add data-mutating bridge tools. Do not commit. Do not apply Supabase migrations.
6. Run cargo test --jobs 4, cargo check --all-targets --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run. Do not run builds while Elite Dangerous is running. Then do the release smoke test in Plan 53 section 7 and report exact results. Leave Plan 53 in plans/backlog/ for Grok review in plans/review/53-review.md.
```

---

## 10. Dev Tooling Suggestions (Planner & Review Workflow)

Low-churn, zero-dependency aids that would speed up planning, visual inspection, and Grok reviews without adding directory clutter (ideas only; not in Plan 53 implementation scope):

- **`scripts/plan-sync.ps1`:** One small PowerShell 5.1 script that checks every `plans/backlog/*.md` for the top copy-pastable Antigravity prompt and bottom follow-up prompt, and auto-updates `plans/README.md` counts and tables when a plan moves to `plans/completed/`.
- **`scripts/verify-all.ps1`:** Single-command verification runner (`cargo test --jobs 4`, `cargo check --all-targets --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`) that aborts cleanly if `EliteDangerous64.exe` is running and prints a compact summary ready to paste into `plans/review/<NN>-review.md`.
- **`relic-ctl preflight` (future subcommand):** Reports whether Elite Dangerous is running, free RAM, and whether `llama-server.exe` is loaded so external agents know immediately if builds or Nadir queries are safe.
- **`plans/TEMPLATE.md`:** A single flat skeleton file with YAML frontmatter, top Antigravity prompt, history-aware context, decisions table, and follow-up prompt so new plans stay consistent without manual boilerplate.
