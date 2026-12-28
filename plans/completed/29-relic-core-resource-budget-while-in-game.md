---
id: "29"
title: "Relic Core Resource Budget While Elite Dangerous Is Running: Idle Unload, Thread Caps, Query Cancellation, VRAM Headroom & Voice/Background Teardown"
status: planned
target_version: "v1.6"
priority: p1
ai_connectivity: high
identity: Grok
depends_on:
  - "[[35-shell-nadir-ambient-weave-and-zero-ai-mode]]"
shipped_modules: []
tags: [plan, grok, nadir, ai-toolset, performance, in-game]
updated: 2026-12-27
---

# Plan 29: Relic Core Resource Budget While Elite Dangerous Is Running — Idle Unload, Thread Caps, Query Cancellation, VRAM Headroom & Voice/Background Teardown

> **Status:** Planned (`v1.6`, **P1**)
> **Sequencing:** Gate & Guardrails step, running directly after Plan 35 `M35.1` (`<AiGate>` + Zero-AI Mode) and before Plans 25–28 add inference load, so every later Nadir feature is built inside an established budget.
> **Identity:** Grok
> **Depends on:** [[35-shell-nadir-ambient-weave-and-zero-ai-mode]] (`M35.1` only: the Zero-AI gate must exist first; the former Plan 25 dependency is dropped because this budget now lands before Plan 25)
> **Goal:** Keep Nadir usable during active play without starving Elite Dangerous of CPU, RAM, or RTX 3070 VRAM on a 16 GB machine, and make sure voice and background AI work yield to the game and to Zero-AI Mode.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:** `verify_and_spawn_sidecar_unlocked` (`src-tauri/src/ai_core/mod.rs`) launches `llama-server` with only `--host`, `--port`, `--api-key`, `--n-gpu-layers` (`0` on CPU, `20` on Vulkan), and `--ctx-size 4096`.
  - No `--threads` cap, so CPU inference can take all cores away from the game.
  - No idle unload: once started, the ~2.6 GB Q4_K_M model stays resident until the user presses Stop or the app exits.
  - `query_running_sidecar` uses a 90 s HTTP timeout with no cancel control in the chat UI (`RelicChatPage.tsx` shows "Nadir is processing…" with no Stop).
  - Plan 25's optional second tool-result pass would add more CPU work per turn, so a budget matters more before that lands.
  - Nothing measures RTX 3070 8 GB VRAM headroom while the game runs, and there is no rule for tearing down Plan 35 Layer 2 voice processes (Kokoro TTS / Whisper STT) or deferring Plan 34 background sleep-time compute.
- **Non-Goals:** Changing the model, quantization, or the opt-in/OFF-by-default policy; GPU scheduling beyond the existing Vulkan toggle; implementing Plan 35 Layer 2 voice or Plan 34 sleep-time compute themselves (this plan only defines when they must stop or defer).

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (no regressions to existing data)
- [ ] Zero outbound public telemetry (one-way read-only Spansh / Ardent / GalNet only)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin (if touching maps/math)
- [ ] No secrets, tokens, or personal paths committed (Windows Credential Manager / `%APPDATA%` only)
- [ ] Local Nadir AI Core stays opt-in and OFF by default; tools stay reversible and read-only (no shell, filesystem writes, or unconfirmed external writes)
- [ ] **Zero-AI Mode ([[35-shell-nadir-ambient-weave-and-zero-ai-mode]], `M35.1`):** Any new AI UI element introduced by this plan renders inside `<AiGate>` (Plan 35 `M35.1`); when Nadir is OFF, zero AI DOM elements, zero `llama-server` / voice processes, and zero model downloads occur.
- [ ] Idle-unload auto-restart, Layer 2 voice processes, and background sleep-time work never start while Zero-AI Mode is OFF

---

## 3. Architecture, Schema & IPC Surface

- **Local SQLite (`src-tauri/src/db/`):** Optional per-account AI prefs for thread cap and idle timeout (reuse existing account AI core prefs storage if suitable).
- **Supabase Migration (`supabase/migrations/`):** None.
- **Tauri Commands (`commands.rs` / `ipc.ts`):**
  - Pass `--threads` (default: leave at least half the logical cores, minimum 2, for the game) when spawning the sidecar.
  - Track `last_query_at`; a lightweight timer stops the sidecar after an idle period (default e.g. 10 min) while keeping `enabled = true`, and the next query transparently restarts it through the existing verified autostart path.
  - Add `cancel_ai_core_query` (drop the in-flight request) .
  - **VRAM headroom (RTX 3070 8 GB):** alongside CPU/RAM, sample free VRAM (e.g. `nvidia-smi`, as `relic-lab/tools/vram_checklist.py` does) before starting or restarting the sidecar in `vulkan` mode; if headroom is below a configurable floor while Elite Dangerous is running, stay on CPU (`--n-gpu-layers 0`) rather than competing with the game.
  - **Layer 2 voice teardown:** stop Plan 35 Layer 2 voice processes (Kokoro TTS / Whisper STT) when Nadir is disabled or when memory pressure is detected, and do not restart them until Nadir is enabled again and memory is available.
  - **Background compute deferral:** defer Plan 34 background sleep-time compute while Elite Dangerous is active or in combat; resume only when idle/docked/AFK or the game is closed.
  - **Zero-AI guard:** the idle-unload auto-restart path checks the opt-in flag and never fires while Zero-AI Mode is OFF (Nadir disabled).
- **UI Surfaces (`src/components/settings/SettingsPage.tsx`, `src/components/relic/RelicChatPage.tsx`):** Settings for thread cap and idle unload; a Cancel button while a reply is pending; status text showing "unloaded (idle)" vs "stopped".

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M29.1** | Thread cap on sidecar spawn | Rust unit test for the default thread calculation from core count; sidecar args include `--threads`. |
| **M29.2** | Idle unload + transparent restart | Manual dev check: after the idle period the sidecar process exits, and the next prompt restarts it with checksum verification. |
| **M29.3** | Query cancellation | Manual dev check: Cancel ends the pending reply cleanly and leaves the chat usable. |
| **M29.4** | RTX 3070 8 GB VRAM headroom check alongside CPU/RAM | Manual dev check with the game running: free VRAM is sampled before a `vulkan` start/restart, and below the floor the sidecar stays on CPU; CPU/RAM usage stays within the thread-cap budget. |
| **M29.5** | Layer 2 voice teardown + sleep-time deferral + Zero-AI restart guard | Disabling Nadir, or simulated memory pressure, stops Kokoro TTS / Whisper STT processes; Plan 34 sleep-time compute does not run while Elite Dangerous is active or in combat; with Zero-AI Mode OFF, waiting past the idle period and issuing prompts never restarts `llama-server` or any voice process. `cargo test`, `npm.cmd run test`, `npm.cmd run build` green. |

---

## 5. Risks & Edge Cases

- **Restart latency:** Reloading ~2.6 GB weights takes several seconds; show the existing "verifying/loading" message on the first query after idle unload.
- **Checksum cost:** Each restart re-hashes the model file; consider caching verification per file size/mtime within a session only if it does not weaken the pinned-checksum guardrail.
- **Idle timer vs manual stop:** An idle unload must not clear `manually_stopped`, or autostart could fight the user's Stop.
- **Idle timer vs Zero-AI Mode:** An idle unload keeps `enabled = true` only while Nadir is opted in; if the commander turns Nadir off, the next query or timer tick must not restart the sidecar.
- **VRAM sampling cost:** Keep VRAM checks event-driven (start/restart/pressure), not a polling loop, while the game runs.
- **Forward references:** Layer 2 voice (Plan 35 `M35.3b`) and sleep-time compute (Plan 34) land later; define the teardown/deferral hooks here so those plans plug into them.
