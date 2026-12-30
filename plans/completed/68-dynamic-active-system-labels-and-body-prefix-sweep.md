---
id: "68"
title: "Dynamic Active-System Labels & Body-Name Prefix Sweep"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: low
identity: Grok
depends_on:
  - "[[62-auto-follow-in-game-system-selection]]"
  - "[[64-new-user-onboarding-account-screen-and-approval-ux]]"
shipped_modules: []
tags: [plan, grok, multi-system, labels, hip-88323, ui]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/68-dynamic-active-system-labels-and-body-prefix-sweep.md in full, then implement Plan 68 (M68.1-M68.3) following the locked decisions in Section 3. Leave the intentional HIP 88323 home-colony and lore references listed in Section 1.3 untouched, and do not redo the Settings labels owned by Plan 62 or the welcome text owned by Plan 64. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 68 in plans/backlog/ for Grok review in plans/review/68-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 68: Dynamic Active-System Labels & Body-Name Prefix Sweep

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source changed.
> **Source:** Dylan (2026-12-28 voice) asked for a scan of leftover hardcoded `HIP 88323` references. Grounded in a 2026-12-28 read-only re-scan of `src/`, `index.html`, and `src-tauri/tauri.conf.json`. Complements Plan 62 (auto-follow + the 6 `SettingsPage.tsx` labels at `:255, 346, 413, 650, 685, 1015`) and Plan 64 (`WelcomeSignInModal.tsx:98`).

---

## 1. Verified Findings

### 1.1 Body-name prefix stripping (16 sites)
These shorten body names by removing only the literal `"HIP 88323 "` prefix, so bodies in any other system (e.g. HIP 88536) keep their full long names:
- `src/components/carriers/CarrierStagingPage.tsx:690, 707`
- `src/components/construction/MasterBlueprintPanel.tsx:46`
- `src/components/construction/PlanningVisualsStrip.tsx:305`
- `src/components/planetary/PlanetaryMapView.tsx:1372, 1715` (uses non-regex `replace("HIP 88323 ", "")`)
- `src/components/planetary/TerrainUnwrapModal.tsx:564` (non-regex)
- `src/components/social/CommsPage.tsx:383, 1973, 2021`
- `src/components/status/EconomyPage.tsx:420, 569`
- `src/lib/orbital/kinematics.ts:305, 330, 374, 404`

Two identical local helpers already do this correctly with the active system name:
- `PlanningTab.tsx:98-102` and `ObservedAssetsPanels.tsx:17-20`: escape the system name, strip `^<system>\s*` case-insensitively, and fall back to the original name if stripping empties it.
- `BodyInspector.tsx:170` uses the same dynamic-prefix idea.

### 1.2 Hardcoded user-facing labels (38 sites + native window title)
| File | Lines | Current text (short) |
|---|---|---|
| `index.html` | 6 | `<title>AI-RELIC // YTEC HIP 88323</title>` |
| `src-tauri/tauri.conf.json` | 16 | `"title": "AI-Relic — YTEC HIP 88323"` (native window) |
| `src/components/shell/FlightStatusStrip.tsx` | 100 | `"YTEC HIP 88323 // TELEMETRY NOMINAL"` fallback |
| `src/store/appStore.ts` | 327 | Nadir greeting "All 5 HIP 88323 sandbox tools are ready." (stale count: Nadir has 10 tools) |
| `src/components/carriers/CarrierBackfillPanel.tsx` | 175 | "standing backfill warehouse in HIP 88323" |
| `src/components/carriers/CarrierStagingPage.tsx` | 676, 834 | "two orbiting HIP 88323 bodies", "two distinct HIP 88323 bodies" |
| `src/components/commodities/CommoditiesPage.tsx` | 87 | "cross-referenced with HIP 88323 depot demand" |
| `src/components/construction/FieldManualTab.tsx` | 204, 391, 405 | manual prose naming HIP 88323 |
| `src/components/construction/PlanningVisualsStrip.tsx` | 196 | "HIP 88323 Slot Saturation" |
| `src/components/planetary/PlanetaryMapView.tsx` | 1192 | `aria-label="Select landable HIP 88323 body"` |
| `src/components/relic/RelicChatPage.tsx` | 1129 | prompt chip "Inspect staged HIP 88323 carriers" |
| `src/components/social/CommsPage.tsx` | 58, 813, 1171, 1476, 1917 | channel topic, "No active HIP 88323 depots", depot thread text, pin hint, poll placeholder |
| `src/components/social/GalleryPage.tsx` | 299, 449, 489 | gallery intro, caption placeholder, publish hint |
| `src/components/social/ProfileRosterPage.tsx` | 883, 980, 1050, 1327, 1587 | profile placeholder, telemetry sharing label, sign-in hint, empty roster text, ledger heading |
| `src/components/status/ColonySlidersPanel.tsx` | 94 | "HIP 88323 ports/installations" |
| `src/components/status/ConflictZoneTrackerPanel.tsx` | 165 | "HIP 88323 is currently at peace" |
| `src/components/status/EconomyPage.tsx` | 336, 382, 536 | station services hint, empty asset ledger, cannibalization text |
| `src/components/status/FactionsPage.tsx` | 37, 315-316 | note text, empty faction state |
| `src/components/status/MinorFactionsPanel.tsx` | 493 | "HIP 88323 jumps or logins" |
| `src/components/status/StationEconomiesPanel.tsx` | 143 | "No permanent stations recorded in HIP 88323 yet" |
| `src/lib/comms/shareCard.ts` | 22 | `factions: "HIP 88323 Factions"` |
| `src/lib/notifications/events.ts` | 59 | "Carrier jumps into/out of HIP 88323 and body relocations" |

No code currently sets `document.title` or calls a Tauri `set_title`.

### 1.3 Intentional home-colony / lore references (leave untouched)
`SquadronPage.tsx:626, 632` (Primary Home card), `GalacticMapView.tsx:1534`, `DynamicSystemProbeDrawer.tsx:115`, `GalacticRegionsPanel.tsx:646`, `YtecTerritoryPanel.tsx:446`, `BodyInspector.tsx:283` (gated to HIP 88323), `ObservedAssetsPanels.tsx:99` (HIP-only public sync notice), `LoreArchivePage.tsx:78`, `TimelineView.tsx:183`, `masterPlan.ts:43` (Two-Light Accord subtitle).

Also out of scope: `snapshot?.systemName ?? "HIP 88323"` loading fallbacks, `HIP_88323_ADDRESS` constants, comments/JSDoc, and tests.

## 2. Goal
Every label that describes the currently selected system names that system, and body names shorten correctly in every system.

## 3. Locked Decisions
1. One shared helper `shortBodyLabel(bodyName, systemName)` in a neutral module (e.g. `src/lib/orbital/bodyLabel.ts`), with the same behavior as `PlanningTab.tsx:98-102`. `PlanningTab` and `ObservedAssetsPanels` switch to it too, removing the duplicates. If `systemName` is empty, return the name unchanged.
2. Labels use `snapshot?.systemName ?? "HIP 88323"` (the existing fallback convention) from the app store. Components without store access receive the name as a parameter.
3. Window titles: `index.html` title becomes `AI-Relic`; a small effect sets `document.title` to `AI-Relic // <active system>` when a snapshot system name exists. `tauri.conf.json:16` becomes `"AI-Relic"`. Do not change `productName`.
4. Nadir greeting (`appStore.ts:327`): use the active system name if known, otherwise drop the system name; correct "5" to the actual tool count only if it is still stale at implementation time (Plan 56 M-item also covers the Settings whitelist count; do not conflict).
5. `ProfileRosterPage.tsx:1587` moves to Hauling under Plan 67; whichever lands second makes sure the ledger heading is dynamic.
6. Non-UI library strings (`shareCard.ts:22`, `events.ts:59`) take the system name from their caller when available; otherwise use neutral wording ("system factions", "the active system").

## 4. Milestones

### M68.1 - Shared `shortBodyLabel` & 16 Prefix-Stripping Sites
- Create the helper (Decision 1) and replace all 16 sites in Section 1.1, passing the active system name.
- For `kinematics.ts`, thread the system name through the label builders; keep the `"HIP 88323"` / `"Star A Sector"` fallbacks at `:331` and `:404` only as last-resort fallbacks when no body is known, or replace with the active system name if available there.

### M68.2 - Dynamic Active-System Sweep (38 labels + window titles)
- Update every site in Section 1.2 per Decisions 2-6.
- Leave Section 1.3 untouched.

### M68.3 - Tests (Vitest)
- `shortBodyLabel`: `"HIP 88323 B 3"` in HIP 88323 -> `"B 3"`; `"HIP 88536 A 2"` in HIP 88536 -> `"A 2"`; `"Col 285 Sector XX-X d1-2 3 a"` style names strip only the system prefix; case-insensitive match; regex special characters in system names are escaped; name equal to the system name returns unchanged; empty system name returns unchanged.
- Source-level checks (the `readFileSync` pattern used by existing tests) that none of the 16 sites still contain a literal `HIP 88323` prefix replace, and that `index.html` and `tauri.conf.json` titles no longer contain `HIP 88323`.

## 5. Out of Scope
- Plan 62 Settings labels and Plan 64 welcome text.
- Hardcoded default body ids (`PlanningTab.tsx:147`, `appStore.ts:350`).
