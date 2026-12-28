---
id: "63"
title: "Unified Config & Settings Architecture"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[35-shell-nadir-ambient-weave-and-zero-ai-mode]]"
  - "[[52-deep-codebase-audit-startup-hang-and-diagnostics]]"
shipped_modules: []
tags: [plan, grok, settings, config, preferences]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/63-unified-config-settings-architecture.md in full, then implement Plan 63 (M63.1-M63.4) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 63 in plans/backlog/ for Grok review in plans/review/63-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 63: Unified Config & Settings Architecture

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source changed.
> **Source:** 2026-12-28 read-only inspection of live code and the local `relic.db` `app_settings` keys. Requested by Dylan: one coherent config layer so toggles such as auto-follow (Plan 62), bridge behavior and Nadir visibility are discoverable and under user control.

---

## 1. Verified Findings (live code & local DB, 2026-12-28)

### Backend `app_settings` (SQLite, `db/mod.rs:378`)
Accessors `get_setting_*` / `set_setting_*` (`db/mod.rs:2495-2526`). Keys present in the live DB, grouped by role:

- **User preferences:** `local_only_mode` (read in 22 places), `telemetry_privacy_mode`, `capi_poll_minutes`, `active_layer`, `active_system_address`, `mining_active_body`, `mining_active_srv`, NPC registry prefs `npc_registry_share`, `npc_registry_include_role_npcs`, `npc_registry_cooldown_min` (`db/npc_encounters.rs:10-12`).
- **Per-account AI Core (Zero-AI master switch):** `ai_core:{field}:{user_id}` (`db/mod.rs:2544-2545`), live keys `ai_core:enabled:<uid>`, `ai_core:compute_mode:<uid>`, `ai_core:bin_sha:<uid>`, `ai_core:model_sha:<uid>`; legacy global `ai_core_enabled`. `src/lib/ai/zeroAiMode.ts` states the master switch is `aiCoreStatus.enabled` and "There is deliberately no second flag."
- **Per-account Control Bridge:** `control_bridge:{field}:{user_id}` (`db/mod.rs:2615-2616`), e.g. `control_bridge:enabled:<user_id>`; OFF by default.
- **Internal state / caches (not preferences):** `*_backfill_v1` flags (`bgs_missions`, `career`, `colonization_timeline`, `engineering`, `hangar`, `cockpit_incidents`, `nav_route`, `npc_registry_backfill_done`), `*_ctx` (`bgs_missions_location_ctx`, `hangar_context_v1`, `colonization_timeline_backfill_ctx`), `npc_registry_capture_state`, `nav_route_current`, `station_market_cache:<market_id>`, `station_outfitting:<market_id>`, `station_shipyard:<market_id>`, `carrier_finance_balance`, `carrier_finance_reserve`, `pilot_credits_balance`, `journal_parser_version`, `last_global_sync_at`, `hip_88323_public_assets_synced_at`, `last_sc_drop_json`, `arx_rename_legacy_migrated_v1`, `trailblazer_slot_survey_v1`, `career_observations_v1`, `ed_journal_path`, `mining_session_started_at`, and connection config `frontier_capi_client_id`, `ytec_supabase_url`, `ytec_supabase_anon_key`.

### Frontend `localStorage`
- Per-account UI prefs: `ai-relic:ui-prefs:v1:<userId>` (`uiPrefs.ts:142-143`: palette, hidden workspaces).
- Per-device display profiles: `ai-relic:display-profiles:v1` (`uiPrefs.ts:197`).
- Keybinds: `ai-relic:tab-keybinds:v1` (`keybinds.ts:3`).
- Audio: `airelic.audio.shipVoice.v1` (`shipVoice.ts:175`), `airelic.audio.soundPackPrefs.v1` (`soundEngine.ts:5`), toast mutes `airelic.toasts.mutedCategories.v1`.
- Shell: `relic.ui.scale`, `relic.ui.navCollapsed`, `relic.ui.inspectorOpen` (`appStore.ts`), `relic.ui.statusStrip` (`flightStatus.ts:259`), collapsed sets `airelic.collapsed.<key>` (`useCollapsible.ts:3`).
- Maps: `relic.maps.preferredSystemMap`, `relic.maps.zoomOutStepUp` (`mapNav.ts:15-16`).
- Page data: planetary pins `airelic.planetary.pins.v1[:<system>]`, carrier roles/PAR targets, hauling sort, planning bank offsets, comms pins/acks/poll votes, mic consent, CZ victories, economy retro overrides, planned names legacy keys, welcome dismissed, dev widget position, Nadir chat entries, browser preview comms keys.

### Typography (`src/styles/tokens.css`)
- Base UI and `.font-display` (`tokens.css:99, 108, 479`) hardcode `"Segoe UI", "Inter", system-ui, -apple-system, sans-serif`; `.font-mono-tabular` (`tokens.css:103`) hardcodes `"JetBrains Mono", "Cascadia Mono", "Consolas", monospace`. `index.html` loads zero external CDN fonts, keeping Local-Only Mode completely offline.

### Settings UI
- `SettingsPage.tsx` tabs: `appearance`, `audio`, `keybinds`, `general` ("Journals & Status"), `cloud`, `ai` ("AI Core (Nadir)", listed via `shouldListAiCoreSettingsTab()`), `baseline`, `diagnostics` (lines 216-256).
- Hard Local-Only Mode toggle is in `general` (lines 363-375).

---

## 2. Milestones

### M63.1 — Typed config registry (frontend)
- Add `src/lib/config/registry.ts`: a static list of preference descriptors `{ id, label, description, type, defaultValue, scope: "device" | "account", storage: "localStorage" | "app_settings", key | keyFor(userId), settingsTab, aiGated }`.
- Register only real user preferences from Section 1 (Local-Only Mode, telemetry privacy, cAPI poll minutes, NPC registry prefs, Control Bridge enabled/port, AI Core enabled/compute mode as read-through entries, UI palette/hidden workspaces, display profiles, keybinds, ship voice, sound packs, toast mutes, shell scale/collapse, status strip, map preferences) plus Plan 62's `auto_follow_ingame_system` if present.
- Internal flags, caches, cursors and secrets are **not** registered and never shown.
- The registry reads and writes through the existing storage functions and IPC commands; it does not rename or move existing keys. Missing keys resolve to the current defaults.

### M63.2 — Backend read/write bridge for registered `app_settings` prefs
- Add `get_config_values` / `set_config_value` commands that accept only registry ids mapped to known preference keys (allowlist), resolve per-account keys with the active user id exactly as `ai_core_key` / `control_bridge_key` do, and reject unknown ids.
- Existing commands (`setLocalOnlyMode`, AI Core and bridge setters) remain the write path where they enforce side effects; the registry calls those rather than writing raw keys when side effects exist.

### M63.3 — Settings discoverability & tests
- Add a Settings search/overview that lists registered preferences grouped by Settings tab, each linking to its existing control. Do not relocate existing controls in this plan.
- Show scope labels ("This device" / "This account").
- Tests: registry ids unique; every registered key exists in code; defaults match current behavior; unknown ids rejected; per-account keys resolve per user; Zero-AI master switch remains the single `ai_core:enabled:<uid>` flag; Control Bridge stays OFF by default.

### M63.4 — Typeface Selector (Offline-Safe Font Presets)
- Replace the hardcoded `font-family` values in `src/styles/tokens.css` (lines 99, 103, 108, and 479) with CSS custom properties `--relic-font-sans` and `--relic-font-mono`, preserving `font-variant-numeric: tabular-nums` on `.font-mono-tabular`.
- Register `ui_typeface` as a per-device preference in `src/lib/config/registry.ts` (persisted in `localStorage` under `airelic.appearance.typeface.v1`) with an offline-safe shortlist of local Windows/system font stacks (zero external CDN requests so Local-Only Mode stays air-gapped):
  1. `default` — **System Default** (`Segoe UI` / `JetBrains Mono`, current app look)
  2. `terminal-mono` — **Terminal Mono** (`Cascadia Mono` / `Consolas` across UI & telemetry)
  3. `hud-geometric` — **HUD Geometric** (`Bahnschrift` / `Cascadia Mono`, condensed cockpit HUD feel)
  4. `clean-humanist` — **Clean Humanist** (`Segoe UI Variable` / `Calibri` / `Consolas`, high legibility at 150% tablet scaling)
  5. `classic-crisp` — **Classic Crisp** (`Consolas` / `Lucida Console`)
- Surface a live-preview **Typeface** selector in `SettingsPage.tsx` under **Appearance** (and discoverable in the M63.3 Settings overview), applying immediately to `:root` without reload and persisting across restarts.
- Vitest: preset lookup returns valid font stacks, unknown stored values fall back cleanly to `default`, and `:root` CSS variables update on selection.

---

## 3. Locked Decisions

- **D1 — No key migration that rewrites stored values.** Existing keys keep their names, formats and defaults; the registry is an index over them.
- **D2 — Scope explicit:** every entry declares device vs account scope, matching where it is stored today.
- **D3 — Guardrails:** Zero-AI Mode keeps its single master flag; `<AiGate>` behavior unchanged; Local-Only Mode unchanged; Control Bridge OFF by default and per account.
- **D4 — No churn:** do not move files or rewrite unrelated components; Plan 62 can ship before or after this plan.
- **D5 — Secrets excluded:** Supabase/cAPI credentials and tokens are never exposed through the registry.
- **D6 — Scope discipline:** Nadir's 10-tool charter unchanged. Do not split `commands.rs`, `db/mod.rs` or `parser.rs`.

---

## 4. Acceptance Criteria

1. Every registered preference reads the same value the existing control shows, for existing stored data.
2. Unknown config ids are rejected by the backend.
3. Per-account preferences stay isolated per user id.
4. Zero-AI Mode, Local-Only Mode and Control Bridge defaults behave exactly as before.
5. Changing the **Typeface** selector in Settings -> Appearance updates `--relic-font-sans` / `--relic-font-mono` live with zero network calls and persists across restarts.
6. `cargo check --all-targets --jobs 4`, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` pass (run when Elite Dangerous is closed).
