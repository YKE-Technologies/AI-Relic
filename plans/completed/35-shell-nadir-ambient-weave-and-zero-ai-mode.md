---
id: "35"
title: "Shell–Nadir Ambient Weave & Zero-AI Mode: Hard Off Switch, Shell-Wide Context Bridge, Co-pilot Drawer, Quiet Briefs, Inline Handoffs & Two-Layer Ship Voice"
status: completed
target_version: "v1.6"
priority: p1
ai_connectivity: core
identity: Grok
depends_on:
  - "[[30-per-display-viewport-and-compact-profiles]]"
  - "[[31-ingame-glanceable-flight-hauling-status-strip]]"
shipped_modules: []
tags: [plan, grok, shell, nadir, zero-ai, ambient, copilot, voice, covas]
updated: 2026-12-27
---

# Plan 35: Shell–Nadir Ambient Weave & Zero-AI Mode — Hard Off Switch, Shell-Wide Context Bridge, Co-pilot Drawer, Quiet Briefs, Inline Handoffs & Two-Layer Ship Voice

> **Status:** Planned (`v1.6`; bridge between Stage 11 App Shell and Stage 12 Nadir — `<AiGate>` + Zero-AI Mode land early, before any weave surface)
> **M35.1 Status:** **M35.1 Done** (2026-12-27) — `<AiGate>` / `useAiEnabled()` in `src/components/ai/AiGate.tsx`, pure contract helpers in `src/lib/ai/zeroAiMode.ts`, NavRail / App / Dashboard / Keybinds / store checks migrated, Settings > AI Core listed in release builds with the master toggle relabeled "Enable Nadir (AI Co-pilot) — This Account", Nadir-tab redirect while off, and a Rust autostart race guard in `src-tauri/src/lib.rs`. `npx tsc --noEmit` 0 errors; Vitest `aiGate.test.ts` 12/12 plus regressions green. Rust awaits the single rebuild after Elite closes. **M35.2, M35.3a and M35.3b remain open**, so this plan stays in `plans/backlog/`.
> **Sequencing:** `M35.1` (`<AiGate>` + Zero-AI Mode) runs immediately after Plans 30 and 31, before Plan 29 and before any Stage 12 Nadir feature plan (25–28, 32–34). `M35.2` and `M35.3b` resume later in Stage 12, after Plan 32; `M35.3a` (Layer 1 deterministic ship voice) has no AI dependency and can ship any time after `M35.1`.
> **M35.2–M35.3b Status:** **Done** (2026-12-27) — read-only ShellContext bridge, co-pilot drawer (Ctrl+K / TitleBar toggle, compact docked strip), verified brief pill in the Plan 31 strip, Discuss with Nadir handoffs (all behind <AiGate>); Layer 1 deterministic ship voice (gear/scoop flags decoded, journal event ring, clip player, mute/volume in Settings > Audio & Packs, works in Zero-AI Mode); shared voice arbiter priority queue; Layer 2 Nadir voice gated by <AiGate> and Plan 29 teardown hooks. `npx tsc --noEmit` 0 errors; Vitest shipVoiceAndWeave 21/21 plus regressions green. Rust awaits the single rebuild after Elite closes.

> **Identity:** Grok
> **Depends on:** [[30-per-display-viewport-and-compact-profiles]] (compact profiles and per-display density decide whether the co-pilot drawer is a slide-over or a compact docked strip on `DISPLAY2`), [[31-ingame-glanceable-flight-hauling-status-strip]] (the glanceable strip is where the quiet ambient brief pill lives). Plan 32 is intentionally not a dependency: `M35.1` must land before the Stage 12 Nadir feature plans, and the later weave milestones follow Plan 32's co-pilot charter stance
> **Goal:** Pin down the contract between the App Shell and Nadir: the shell is the cockpit and the source of truth, Nadir is an optional co-pilot woven into it. When Nadir is enabled, it is present across Hauling, Map, Colony and the status strip without pulling Dylan out of his place. When it is off, AI-Relic shows **no trace of AI at all**, and still stands on its own as a pure Elite Dangerous colony, hauling and astrometry tool with a deterministic ship voice.

---

## 1. Current Codebase Gap & Non-Goals

- **Origin:** Dylan's 2026-12-27 voice-call direction. He wants Nadir "woven deeper" into the shell, but with a toggle, because squadron members who are still wary of AI "do not want to associate with it at all." He then added a two-layer ship voice modeled on Elite Dangerous's in-game COVAS: a baseline voice player driven by journal/status lines ("landing gear deployed, landing gear retracted"), and a second layer that is "simulating consciousness" and "more interactive beyond what the game provides."
- **What exists today (read-only inspection, 2026-12-27):**
  - **Opt-in flag:** `aiCoreStatus.enabled` (fallback `snapshot.aiCoreEnabled`), persisted per account, default `false` (`ai_core/mod.rs:75`: "STRICT GUARDRAIL: Always OFF by default").
  - **NavRail (`src/components/shell/NavRail.tsx`):** the `Nadir (NDR-11)` item is appended to the Archive group only when enabled (`:225`), and the bottom "AI Core Status Strip" (`Nadir · ONLINE/READY`) renders only when enabled (`:296-335`). Already hidden when off.
  - **App (`src/App.tsx`):** `RelicChatPage` mounts only when `activeView === "relic" && aiCoreEnabled` (`:324`); `Ctrl+K` returns early when disabled (`:225-228`); tab keybinds go through `matchTabKeybind(..., enabled)`, and `KeybindsPanel.tsx:60` hides `requiresAiCore` rows. `appStore.ts` (`:275`, `:340`) redirects a persisted `relic` view to `map3d` when disabled. The Dashboard shortcut `Nadir (Online/Standby)` is gated (`DashboardPage.tsx:505`).
  - **TitleBar (`src/components/shell/TitleBar.tsx`):** no Nadir or AI references.
  - **Settings (`src/components/settings/SettingsPage.tsx`):** the `AI Core (Nadir)` settings tab is listed **only when `import.meta.env.DEV`** (`:220-222`). The toggle is labeled "Enable Nadir Tab (This Account)" (`:702`) and sits beside compute mode, pinned SHA-256 fields, and Verify & Start / Stop.
  - **Runtime (`src-tauri/src/ai_core/mod.rs`):** `start_verified_sidecar` refuses when `!enabled` (`:207`); `try_autostart_if_ready` requires `enabled` (`:157`); `download_verified_asset` refuses when `!enabled` (`:533`) and never downloads otherwise. Rust test `default_off_spawns_nothing_and_refuses_unopted_start` (`:713`).
  - **Existing shell context for Nadir:** `src/lib/telemetry/appContext.ts` builds an `AppContextSnapshot` (active view, sub-tab, layer, selected body, viewport) and `formatAppContextForNadir` turns it into a prompt block. It is a Dev-tooling snapshot, not a typed shell-wide bridge, and carries no selected depot or hauling row.
  - **Audio:** `src/lib/notifications/soundEngine.ts` plays sound-pack cues (`.mp3`/`.ogg`/`.wav` under `%APPDATA%\YTEC\AI-Relic\soundpacks\<pack>\`, managed in Settings > Audio & Packs) for app events and UI sounds, plus ambient music. There is no ship-voice callout layer. `status.rs` decodes `Flags` bits for Docked, Landed, Supercruise, FSD Mass Locked / Charging / Cooldown, Overheating and Lat/Long, and `Flags2` On Foot / Glide. **Landing Gear Down (bit 2) and Cargo Scoop Deployed (bit 9) are not decoded yet.** The parser already handles `DockingRequested` / `DockingGranted`, `Docked`, `Undocked`, `Touchdown`, `FSDJump`, `ColonisationContribution`, `CargoTransfer` and `MarketSell`.
  - **Voice stack (docs only):** `docs/nadir/HARDWARE_TIERS.md` and `VOICE_AND_VISION_PIPELINE.md` plan local CPU `Kokoro-82M` TTS + `whisper.cpp` push-to-talk for Nadir. Not wired into the shell.
- **Current Gap:**
  1. Opt-in hiding is spread across individual `aiCoreEnabled &&` checks. Nothing structurally prevents a future inline "Ask Nadir" hook from leaking into Zero-AI Mode.
  2. In release builds the Settings > AI Core tab is not listed, so squadron members and Dylan have no visible master switch outside dev builds.
  3. Nadir lives in its own `relic` tab. Talking to it means leaving Hauling, Map or Colony and losing place.
  4. There is no typed, read-only shell context shared with Nadir, and no ambient brief surface.
  5. There is no ship voice at all, deterministic or interactive.
- **Non-Goals:** Changing Nadir's model, prompt, persona or tool whitelist (Plans 25–28, 32); sleep-time/LoRA/memory research internals (Plans 33–34), which this plan only surfaces; cloud TTS/STT; replacing Elite Dangerous's own COVAS audio; any AI feature that is required for a shell feature to work.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default
- [ ] **Zero-AI Mode is total:** with the master toggle off, zero Nadir DOM nodes, zero `llama-server` process, zero model/voice-model downloads, zero extra RAM/VRAM, and no AI upsell anywhere
- [ ] Every AI-only UI element renders through one `<AiGate>` wrapper; domain views never import Nadir internals
- [ ] The Shell → Nadir context bridge is read-only; Nadir acts back only through existing whitelisted, reversible tools and commander confirmation (Plan 32)
- [ ] Layer 1 ship voice is deterministic shell audio with no LLM, and works fully in Zero-AI Mode
- [ ] Layer 2 voice never talks over urgent Layer 1 flight callouts

---

## 3. Architecture, Schema & IPC Surface

**Contract in one line:** the shell owns truth, execution and the baseline ship voice; Nadir owns memory, foresight, initiative and interactive conversation; the commander always decides. Nadir is a guest inside the cockpit, never a dependency of it.

### Part A — Hard Off Switch ("Zero-AI Mode")

- **One master toggle** in **Settings > AI Core**, relabeled from "Enable Nadir Tab" to **"Enable Nadir (AI Co-pilot) — This Account"**, still OFF by default and persisted per account through the existing `setAiCoreEnabled`.
- **Make the switch reachable:** list the `AI Core (Nadir)` settings tab in release builds too (today it is `import.meta.env.DEV` only). This tab is the single place AI is mentioned while off: a plain opt-in control, not an upsell. The dev-only MCP block inside it stays dev-only.
- **When OFF — total UI & runtime erasure:**
  - Hide the Nadir nav item, the NavRail Nadir status strip, the Dashboard Nadir shortcut, `Ctrl+K`, Nadir keybind rows, the co-pilot drawer and its header toggle, ambient brief pills in the Plan 31 strip, and every inline "Discuss with Nadir" action.
  - Zero "Enable AI" banners, badges, empty states or prompts anywhere outside the Settings > AI Core tab.
  - Zero `llama-server` process (already enforced in Rust); turning the toggle off while running stops the sidecar and any Layer 2 TTS/STT process.
  - Zero model or voice-model downloads; zero extra memory or VRAM.
  - Layer 1 deterministic ship voice keeps working (Part C).
- **Structural guarantee — `<AiGate>`:** a single component (`src/components/ai/AiGate.tsx`) that reads the opt-in flag once and renders `children` only when enabled, otherwise `null` (or an optional non-AI `fallback`). A matching `useAiEnabled()` hook serves non-JSX checks (hotkeys, audio routing). All existing scattered checks migrate to it, and every new weave surface must use it. AI-only modules (drawer, brief pill, handoff actions, Layer 2 voice) are `lazy()`-loaded behind the gate so their code is not even evaluated when off.

### Part B — Ambient Co-pilot Weave (When Enabled)

- **Shell-Wide Context Bridge (`src/lib/shell/shellContext.ts`):** a typed, read-only `ShellContext` published by the shell: `activeView`, `activeSubTab`, `activeLayer`, `selectedSystem`, `selectedBody`, `selectedDepot` / construction site, `selectedHaulingRow`, and live flight/dock/cargo state from `snapshot.pilot` + `liveTelemetry.selfAnchor`, read through `src/lib/telemetry/flightStatus.ts` (`deriveFlightStatus` + hold-to-depot match helper, [[31-ingame-glanceable-flight-hauling-status-strip]]) as the single source of truth for flight status and hold-versus-depot overlap (no duplicate derivation logic). Nadir subscribes; domain views only write their selection into the shell store as they already do. Build on `appContext.ts` rather than duplicating it. The bridge never exposes setters to Nadir.
- **Collapsible Co-pilot Drawer / Quick-Invoke (`NadirCopilotDrawer.tsx`):** a slide-over Nadir panel mounted at shell level, sharing the conversation state of `RelicChatPage`. On compact `DISPLAY2` profiles (Plan 30) it becomes a compact docked strip. Opened by `Ctrl+K` (repurposed from "switch to relic tab" to "toggle drawer"; the full Nadir tab stays reachable from NavRail) or a header toggle in the TitleBar. Dylan talks to Nadir while staying on Hauling, Map or Colony. `Esc` closes it and returns focus to the underlying view.
- **Quiet Ambient Briefs (`NadirBriefPill.tsx`):** a small, non-intrusive pill in the Plan 31 status strip when Nadir has a **verified** insight (cargo-match alert, depot bottleneck, or a Plan 34 sleep-time brief). One click opens the drawer on that brief; one click dismisses it. Never a modal, never a sound by default, never shown for unverified claims.
- **Inline Entity Handoffs:** a subtle "Discuss with Nadir" action in the context menu or as a hover icon on a body, depot or hauling row. It opens the drawer pre-seeded with that exact record (type + id + display name) plus the current `ShellContext`. Always wrapped in `<AiGate>`.

### Part C — Two-Layer Ship Voice Architecture (COVAS-style)

| | **Layer 1 — Shell Deterministic Ship Voice** | **Layer 2 — Opt-In Nadir Interactive Voice** |
|---|---|---|
| Owner | App Shell | Nadir (rides on top of Layer 1) |
| Available in Zero-AI Mode | **Yes** | No (erased with Nadir) |
| Driver | `Status.json` `Flags`/`Flags2` bit transitions + journal events | Nadir replies, verified ambient briefs, commander speech |
| Audio source | Pre-recorded / pre-baked clips in the active sound pack (e.g. `voice/gear_deployed.ogg`) | Local CPU TTS (`Kokoro-82M`) using the **same voice identity** as the Layer 1 clips; commander input via `whisper.cpp` push-to-talk |
| Latency / cost | Zero-latency playback, no model, no VRAM | Inference on CPU, only when enabled |
| Controls | Own **Ship Voice** mute + volume in Settings > Audio & Packs, independent of AI | Follows the Nadir master toggle; separate Layer 2 chatter level (off / brief / conversational) |

- **Layer 1 callouts (initial set):** landing gear deployed / retracted, cargo scoop deployed / retracted, FSD charging, supercruise entered / exited, glide, touchdown, docked, undocked, docking requested / granted, delivery logged (`ColonisationContribution`), cargo transferred to carrier. Requires decoding `Flags` bit 2 (Landing Gear Down) and bit 9 (Cargo Scoop Deployed) in `status.rs` and exposing them on the live telemetry snapshot; edge-detect transitions so each change speaks once.
- **Shared voice identity:** Layer 1 clips and Layer 2 TTS use one ship voice, so enabling Nadir sounds like the same ship becoming conversational, not a second speaker.
- **Unified audio arbiter (`src/lib/audio/voiceArbiter.ts`, shell-owned):** one priority queue for both layers. Priority order: urgent Layer 1 flight callouts (FSD, docking, gear, scoop) > Layer 1 routine confirmations (delivery logged) > Layer 2 replies to the commander > Layer 2 unsolicited remarks. An urgent Layer 1 callout ducks or pauses Layer 2 speech and Layer 2 resumes or drops afterwards; stale queued lines expire. Layer 2 unsolicited remarks are rate-limited and suppressed during critical flight phases.
- **Layer 2 behavior:** contextual commentary grounded in colony/hauling state and Nadir memory (Plans 27, 33), spoken answers to drawer questions, and two-way conversation beyond the base game. Layer 2 output follows Plan 32: initiative is commentary or a proposal, never an unconfirmed action.
- **Zero-AI guarantee for voice:** in Zero-AI Mode the arbiter only ever receives Layer 1 clips; no TTS/STT process starts and no voice model is downloaded.

### Storage & IPC (proposed, local only)

- **Local SQLite / Supabase:** no schema or migration changes. The AI opt-in stays in existing per-account prefs; ship voice mute/volume and Layer 2 chatter level live in local audio prefs alongside `airelic.audio.soundPackPrefs.v1`.
- **Tauri (`status.rs`, `commands.rs`):** expose landing-gear and cargo-scoop booleans on the live telemetry snapshot; reuse existing sound-pack reading for voice clips. No new AI commands required for the gate.
- **UI surfaces:** `src/components/ai/AiGate.tsx`, `NadirCopilotDrawer.tsx`, `NadirBriefPill.tsx`, `DiscussWithNadirAction.tsx`; edits to `App.tsx`, `NavRail.tsx`, `TitleBar.tsx`, `SettingsPage.tsx`, `DashboardPage.tsx`, `KeybindsPanel.tsx`, Plan 31 strip, `SoundPacksPanel.tsx`; `src/lib/shell/shellContext.ts`; `src/lib/audio/shipVoice.ts` + `voiceArbiter.ts`.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M35.1 — `<AiGate>` + Zero-AI Mode (lands early)** | Add `<AiGate>` / `useAiEnabled()`; migrate NavRail, App, Dashboard, keybinds and store checks; show Settings > AI Core in release with the master toggle; lazy-load AI modules behind the gate | With the toggle OFF in a release build: DOM query finds **zero** elements matching Nadir/AI hooks outside the Settings > AI Core tab (nav item, status strip, dashboard shortcut, drawer, pills, handoffs); pressing `Ctrl+K` does nothing; Task Manager / process list shows **zero** `llama-server` (and zero TTS/STT) processes after launch and after toggling off while running; no download is attempted; RAM/VRAM match a build with AI absent. Turning it on restores the Nadir tab exactly as today. Vitest covers `<AiGate>` on/off and the release settings tab. |
| **M35.2 — Context Bridge + Co-pilot Drawer + Briefs + Handoffs** | `ShellContext` read-only bridge; `NadirCopilotDrawer` (slide-over, compact docked strip on `DISPLAY2`); `Ctrl+K` / TitleBar toggle; `NadirBriefPill` in the Plan 31 strip; "Discuss with Nadir" handoffs | With AI ON: opening the drawer from Hauling, Map and Colony keeps the underlying view and its scroll/selection; the drawer shows the current `ShellContext` (view, selected body/depot, flight/cargo state) and updates as selection changes; a handoff on a depot row opens the drawer seeded with that depot; a verified brief appears as one pill and dismisses in one click; drawer respects Plan 30 compact profile and Plan 31 strip layout. With AI OFF: none of these nodes exist (M35.1 checks re-run). |
| **M35.3a — Layer 1 Deterministic Shell COVAS Ship Voice (works in Zero-AI Mode, shippable independently)** | Decode gear/scoop flags (bit 2, bit 9); Layer 1 `shipVoice` clip player with mute/volume; shell-owned `voiceArbiter` queue accepting Layer 1 clips | Replaying a recorded journal/`Status.json` sequence plays "landing gear deployed/retracted", "cargo scoop", "FSD charging", "docking granted" and "delivery logged" clips once per transition, including with Nadir OFF (Zero-AI Mode); mute and volume work; zero model processes, zero TTS. `cargo test`, `npm.cmd run test`, `npm.cmd run build` green (run by Antigravity). |
| **M35.3b — Layer 2 Opt-In Nadir Interactive Voice + shared audio priority queue** | Layer 2 Nadir voice (Kokoro TTS / Whisper STT) on the same voice identity behind `<AiGate>`; extend `voiceArbiter` to the shared priority queue across both layers | With AI ON: Layer 2 speaks in the same voice; an urgent Layer 1 callout during Layer 2 speech ducks/pauses Layer 2 and is never overlapped (arbiter unit test on a scripted overlap); Layer 2 remarks are rate-limited. With AI OFF: no Layer 2 nodes, no TTS/STT processes, no voice-model downloads (M35.1 checks re-run), and Layer 1 keeps working. Full gate: `cargo test`, `npm.cmd run test`, `npm.cmd run build` green (run by Antigravity). |

Sequencing: M35.1 first and early, immediately after Plans 30 and 31 and before Plan 29 and every Stage 12 Nadir feature plan (it is the contract every later surface depends on) → Plan 29 → Stage 12 core (25 → 26 → 27 → 28 → 32) → M35.2 → M35.3b. M35.3a (Layer 1 deterministic ship voice) has no AI dependency and may ship independently any time after M35.1.

---

## 5. Risks & Edge Cases

- **Gate bypass:** a future component checks `aiCoreStatus` directly and forgets the gate. Add a lint/Vitest check that AI-only components are only rendered inside `<AiGate>`, and re-run the Zero-AI DOM audit in every Stage 12 milestone.
- **Release settings exposure:** showing the AI Core tab in release must not become an upsell; keep it a neutral opt-in control with no badges elsewhere.
- **`Ctrl+K` change:** repurposing `Ctrl+K` from switching to the Nadir tab to toggling the drawer changes muscle memory; keep the NavRail Nadir tab as the full-page route.
- **Compact `DISPLAY2`:** the drawer must not cover the Plan 31 strip or squeeze Hauling tables; use the compact docked strip profile.
- **Stale context:** selection can change mid-answer; snapshot `ShellContext` per request and label the answer with the record it was about.
- **Brief noise:** ambient pills could nag; show only verified insights, dedupe, and remember dismissals for the session.
- **Missing voice clips:** if a sound pack lacks a Layer 1 clip, stay silent for that callout rather than falling back to TTS (TTS would break Zero-AI Mode).
- **Voice identity mismatch:** Layer 2 TTS may not match pre-recorded Layer 1 clips; pick or bake Layer 1 clips from the same voice used for Layer 2.
- **Audio contention:** ship voice must mix politely with Elite Dangerous audio and existing sound-pack cues; respect master volume.
- **Resource budget:** Layer 2 TTS/STT on CPU shares the 16 GB machine with Elite Dangerous; respect Plan 29's budget and stop both when Nadir is disabled.
