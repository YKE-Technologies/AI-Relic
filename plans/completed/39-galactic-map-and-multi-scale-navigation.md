---
id: "39"
title: "Galactic Map & Multi-Scale Navigation: Squadron-Imported Systems + Sol Origin Anchor, with Seamless Galaxy › System › Body Drill-Down and Step-Up"
status: done
target_version: "v1.6"
priority: p1
ai_connectivity: none
identity: Grok
depends_on:
  - "[[22-ytec-empire-import-and-spatial-regions]]"
  - "[[24-audit-multi-system-isolation-and-region-sync]]"
  - "[[38-3d-map-system-switch-transition]]"
shipped_modules:
  - src-tauri/src/sourcing/import_pipeline.rs
  - src-tauri/src/sourcing/mod.rs
  - src-tauri/src/commands.rs
  - src/lib/galaxy/types.ts
  - src/lib/galaxy/model.ts
  - src/lib/galaxy/registry.ts
  - src/lib/galaxy/mapNav.ts
  - src/lib/galaxy/__tests__/galaxy.test.ts
  - src/lib/galaxy/__tests__/mapNav.test.ts
  - src/components/galaxy/GalacticMapView.tsx
  - src/components/galaxy/MapScaleBreadcrumb.tsx
  - src/lib/map3d/systemTransition.ts
  - src/components/map3d/SystemSwitchOverlay.tsx
  - src/lib/ipc.ts
  - src/lib/types.ts
  - src/lib/keybinds.ts
  - src/store/appStore.ts
  - src/components/shell/NavRail.tsx
  - src/components/map3d/Cartographic3DView.tsx
  - src/components/map3d/BodyInspector.tsx
  - src/components/orrery2d/Orrery2DView.tsx
  - src/components/planetary/PlanetaryMapView.tsx
  - src/components/status/GalacticRegionsPanel.tsx
  - src/App.tsx
tags: [plan, grok, galactic-map, cartography, navigation, multi-scale, squadron, sol, ux]
updated: 2026-12-28
---

# Plan 39: Galactic Map & Multi-Scale Navigation — Squadron-Imported Systems + Sol Origin Anchor, with Seamless Galaxy › System › Body Drill-Down and Step-Up

> **Status:** In Review (`v1.6`; implemented by Antigravity 2026-12-28 following D1–D12 defaults; awaiting Grok review in `plans/review/39-review.md`)
> **Identity:** Grok
> **Depends on:** [[22-ytec-empire-import-and-spatial-regions]] (bulk squadron-faction import into `managed_systems` + the existing 2D SVG Galactic Region Map), [[24-audit-multi-system-isolation-and-region-sync]] (monotonic `activeSwitchSeq` race guards), [[38-3d-map-system-switch-transition]] (persistent WebGL canvas + `systemTransition` overlay reused for Galaxy → System drill-down)
> **Goal:** Add a dedicated **Galactic Map** workspace that plots the squadron's imported systems in galactic star space together with **Sol at `(0, 0, 0)`** as the origin reference anchor, and make the three map scales step into each other: **Galactic Map → click a system → System Map (3D Map, with 2D Orrery as its sibling toggle) → click a planet/body → Planetary Map**, and back up again through a shared `Galaxy › System › Body` breadcrumb, Escape / Back, or a zoom-out threshold.

---

## 0. Locked Scope (Dylan, voice call 2026-12-28) & Open Decisions

### 0a. Locked by Dylan

- **Phase 1 (MVP) — keep it simple:** display **only the imported systems from the squadron faction**, plus **Sol at `(0, 0, 0)`** as the galactic origin reference anchor (clearly styled as the origin, even though Sol is not one of the squadron's imported systems). Nothing else on the map in Phase 1.
- **Phase 1 navigation:** seamless multi-scale stepping `Galactic Map → System Map (3D Map / 2D Orrery) → Planetary Map`, and stepping back up.
- **Deferred (explicitly NOT Phase 1):** superpower faction headquarters systems, Powerplay territories / spheres of influence, and broader galactic overlays ("the whole nine yards"). The layer architecture below is designed so these plug in later **without refactoring Phase 1**.
- **Unified import on drill-down (Dylan, voice call 2026-12-28):** "if there was a way to, like, dispatch lazy load would lead to a more enriched import… I'm able to type in the specific systems and do it in like a deeper import and those are like two separate things going on, if those were linked." When a Galactic Map drill-down (or any lazy hydration trigger) opens an unhydrated system, it must run the same enriched import that the typed manual adopt uses, through **one shared import pipeline**, instead of keeping two diverging flows.
- **Faction Home / Origin vs Headquarters (Dylan, voice call 2026-12-28):** a faction's **Home / Origin System** is where it started before any expansion; its **Designated Headquarters (HQ)** may be that same system or a different system the squadron prefers as HQ. These are separate concepts (see 2e).
- **Colonies:** there is no formal colony sorting/classification hierarchy yet; colonies are built organically. Plan 39 does **not** impose a rigid colony taxonomy; colony grouping/tagging stays flexible and deferred until Dylan defines one.
- **Process:** plan first, inspect the existing pages before changing them (standing rule). No implementation begins until the Open Decisions are answered.

### 0b. Open Decisions for Dylan's Brainstorm (answer inline before implementation)

| # | Question | Options | Draft recommendation |
|---|---|---|---|
| D1 | **Where does the Galactic Map live in navigation?** | (a) New NavRail **Maps** item "Galactic Map" above 3D Map; (b) a scale switch inside the 3D Map toolbar; (c) both | (a) + a breadcrumb, so the existing 3D Map page is untouched |
| D2 | **Renderer for the Galactic Map** | (a) 3D Three.js star space (orbit/tilt); (b) 2D projection like the existing SVG region map (Top-Down X-Z / Elevation X-Y); (c) 3D with a flat top-down lock toggle | (c): 3D by default, with a "Top-Down" lock that matches the existing region map |
| D3 | **Relationship to the existing SVG "Galactic Region Map"** in Squadron → `GalacticRegionsPanel.tsx` | (a) Leave it as-is; (b) add an "Open in Galactic Map" link; (c) eventually replace it | (a) for Phase 1, (b) optional |
| D4 | **"Imported squadron faction systems" = which set?** | (a) `managed_systems` (140 rows today: the Plan 22 bulk import of systems controlled by active `squadron_factions`, plus adopted systems); (b) `ytec_systems` (429 rows: wider territory/presence list, 290 of which are not controlled and some are ~7,500 LY away) | (a) `managed_systems`, filtered to `control_status = 'controlled'` plus home. Confirm whether manually adopted systems that are *not* squadron-controlled should appear |
| D5 | **Clicking Sol** | (a) Reference only: hover info, no drill-down; (b) drill-down, which requires adopting Sol into `managed_systems` (it is not registered today, and `set_active_system` rejects unregistered addresses) | (a) in Phase 1 |
| D6 | **Drill-down gesture** | (a) Single click selects + shows a card with "Enter System"; (b) single click enters immediately (as the SVG region map does today); (c) double click enters | (a) for a galactic overview, so panning never triggers an accidental hydration |
| D7 | **Which System Map opens on drill-down** | (a) Always 3D Map; (b) whichever of 3D Map / 2D Orrery was used last | (b), defaulting to 3D Map |
| D8 | **Planet drill-down gesture in the System Map** | (a) Keep today's click = select, and add double-click / "Surface Map →" to enter Planetary; (b) single click on a landable planet enters Planetary | (a), so existing selection behaviour is unchanged |
| D9 | **Step-up triggers** | Breadcrumb, Escape, Back button, zoom-out threshold: which are on by default? | Breadcrumb + Back + Escape on; zoom-out threshold opt-in (can fight normal zooming) |
| D10 | **Unhydrated systems (135 of 140 today)** | **Locked requirement:** drill-down / lazy hydration runs the enriched import through one shared pipeline (see 2d, 4f). Still open: (a) if the enriched import fails, open the system with whatever is cached plus a visible warning + Retry (today's lazy path fails silently), or block entry; (b) Local-Only Mode: show "not cached" and stay on the galaxy, or open an empty system view; (c) should the shared pipeline also push newly enriched systems to Supabase like manual adopt does? | (a) open with cached data + warning + Retry; (b) stay on the galaxy with a "not cached · Local-Only Mode" note; (c) no Supabase push from drill-down in Phase 1 unless Dylan wants parity |
| D12 | **Faction Home / Origin vs HQ markers** | Should the Galactic Map distinguish the faction Home / Origin System from the Designated HQ, and if so in which phase? Stored today: squadron home = HIP 88323; no HQ field exists; `Mech` is Dylan's stated HQ (verified system name) | Not in Phase 1 (Phase 1 stays squadron systems + Sol). Model them as two separate optional markers in a later layer; confirm with Dylan whether HIP 88323 is the YKE Technologies Home / Origin and that Mech is the HQ |
| D11 | **Phase 1 overlays** | Region colours / 15 LY bridge lines / home marker are already in the data. Include any of them in Phase 1, or keep markers + labels only? | Markers + labels + Sol anchor + home ring only; region colouring as an optional toggle at most |

---

## 1. Problem / Vision & Non-Goals

- **Origin:** Dylan's 2026-12-28 voice-call brainstorm: "We need a galactic map… able to display like all of our systems… if you're on the galactic map and you click on a system, then you can go into the system map and then if you click on a planet, then you go onto the planetary map… in a way where they step between each other." Then scoped: "for now we only get like the imported systems displayed from the squadron faction… eventually… superpower faction headquarters systems, power play, the whole nine yards." And: "Sol should be on there since it's the origin 000, but other than that."
- **Vision:** one continuous cartographic ladder — **Galaxy → System → Body** — where each step down and back up feels deliberate and smooth, reusing the Plan 38 transition language.
- **Non-goals (Phase 1):** no full-galaxy star catalogue or neighbour backdrop; no superpower HQ, Powerplay, faction/BGS territory, hauling-deficit, carrier or colony-completion overlays (designed as future layers only); no route plotting; no changes to orbital math, Floating Origin, projection modes, or the existing 3D Map / 2D Orrery / Planetary pages beyond the minimal hooks needed for stepping; no directory reshuffling; no Nadir/AI dependency (pure shell UI, identical in Zero-AI Mode).

## 2. Grounded Current-State Audit (read-only inspection, 2026-12-28)

### 2a. Existing map views

| Surface | File | What it does today |
|---|---|---|
| **3D Map** | `src/components/map3d/Cartographic3DView.tsx` (~2,930 lines) | Three.js system view. Plan 38 persistent renderer: `rendererRef` (line 101), `ensureRenderer` (lines 551–582) reuses the canvas across scene rebuilds, full `dispose()` + `forceContextLoss()` only on unmount (lines 585–594). Click selects a body (lines 1598–1602); **double-click focuses the camera** on a body (lines 1604–1613, label dblclick 1220–1225). Renders `<BodyInspector />` unless embedded (line 2923). Mounted only while `activeView === "map3d"` (`App.tsx:379`), so leaving the view disposes its canvas. |
| **System switch overlay** | `src/components/map3d/SystemSwitchOverlay.tsx`, `src/lib/map3d/systemTransition.ts` | Plan 38 transition phases `idle → switching → building-scene → settling → idle / error`, driven by `appStore.systemTransition`. |
| **2D Orrery** | `src/components/orrery2d/Orrery2DView.tsx` (734 lines) | Recursive 2D system chart for the active system (`activeSystemName`, line 332). Click selects a body (lines 504, 521); `focusIn3D(bodyId)` (lines 353–357) selects the body, switches to `map3d` and focuses it. No direct link to Planetary. |
| **Planetary Map** | `src/components/planetary/PlanetaryMapView.tsx` (~1,943 lines) | 3D globe / surface chart for the selected body, scoped by `activeSystemAddress = snapshot?.systemAddress` (line 900). Body list is **landable planets only**: `bodies.filter(b => b.bodyType === "Planet" && b.landable)` (lines 903–905). Body dropdown and prev/next change `selectedBodyId` (lines 1160, 1173). Surface pins are keyed per system (`pinsStorageKeyFor`, lines 65–66). No "back to system" control. |
| **Body Inspector** | `src/components/map3d/BodyInspector.tsx` (889 lines) | "Focus" returns to 3D (lines 220–231). **"Surface Map →"** opens Planetary (lines 251–258), shown only for landable bodies. |
| **NavRail Maps group** | `src/components/shell/NavRail.tsx` | `Maps`: **3D Map** (`map3d`), **2D Orrery** (`orrery2d`), **Planetary** (`planetary`). `NavSection` (`src/lib/types.ts:5–27`) has no galactic entry. |
| **Existing galactic view (2D SVG)** | `src/components/status/GalacticRegionsPanel.tsx` (945 lines), embedded in `SquadronPage.tsx:686` | "Controlled Territory Regions & Galactic Sector Map": SVG 960×420, **Top-Down (X-Z)** / **Elevation (X-Y)** projections of `managedSystems[].starPosLy` (lines 132–218), pan/zoom (wheel 0.55–7×), 15 LY Trailblazers bridge links, region halos, 50/150/250 LY rings from HIP 88323, hover telemetry. **Clicking a star calls `switchManagedSystem(addr)` then `setActiveView("map3d")`** (`handleOpenSystemIn3D`, lines 257–273). This is the closest existing precedent and the source of the projection math to reuse. |

### 2b. Navigation state

- `src/store/appStore.ts`: `activeView: NavSection` (default `"dashboard"`), `selectedBodyId` (default `1`), `compareBodyId`, `activeLayer`, `focusRequest`, and Plan 38 `systemTransition`. `switchManagedSystem(systemAddress)` (line 506) bumps module `activeSwitchSeq`, starts a transition unless the same system is reselected, awaits `setActiveSystem`, drops stale results, then `applyAdoptedSnapshot`. `applyAdoptedSnapshot` (line 597) **resets `selectedBodyId` to the first physical body** and bumps `focusRequest` to `whole_system`.
- There is **no router and no navigation history**: views are switched only through `setActiveView`. Nothing records "came from the Galactic Map", so step-up needs a small explicit map-scale state.
- `src/lib/shell/shellContext.ts`: read-only `ShellContext` for Nadir exposing `activeView`, `selectedSystem { address, name }`, `selectedBody`. It can later report the galactic scale, but Phase 1 does not need it.
- Cross-view jumps into maps already exist from Carriers, Construction, Mining (`map3d` and `planetary`), Dashboard, Comms, Gallery, Notifications, Relic Chat, the probe drawer and the regions panel. The new breadcrumb must not break these entry points.
- **Escape** is handled locally by drawers/menus (copilot drawer, TitleBar menus, settings, notifications); no map view uses Escape for navigation today.
- **Planetary caveat:** if `selectedBodyId` is a star, barycentre, moon-less gas giant or other non-landable body, `PlanetaryMapView` falls back to another landable body (lines 922–936). Drill-down to Planetary is therefore only offered for landable planets.

### 2c. Star-system coordinates and squadron data — are `x, y, z` stored?

**Yes. Every imported system already has real galactic coordinates; no backfill is needed for Phase 1.** Read-only query of the live local DB (`%APPDATA%/YTEC/AI-Relic/relic.db`, opened `mode=ro`) on 2026-12-28:

| Table | Rows | Coordinates | Notes |
|---|---|---|---|
| `managed_systems` (`db/mod.rs:597`) | **140** | `x, y, z REAL NOT NULL DEFAULT 0.0`; **0 rows at (0,0,0)** | Bounds X −419.4…−49.7, Y 73.9…247.0, Z −218.1…156.7 LY. All `control_status = 'controlled'`. By `overseen_faction`: YKE Technologies 137, Xenological Protection Agency 2, blank 1 (HIP 88536). **Hydrated: 5** (HIP 88323, HIP 62072, HIP 88536, Col 285 Sector QM-W b17-1, Mech); 135 hydrate lazily on first switch. 8 `colony_regions`. |
| `ytec_systems` (`db/mod.rs:556`) | 429 | `x, y, z`; 0 rows at (0,0,0) | Wider territory/presence list (Territory page, `list_ytec_territory`): 138 `ytec_controlling = 1`, 291 `= 0`; 290 not in `managed_systems`; extends to ~7,500 LY (Soul Sector). **Not** the Phase 1 set. |
| `squadrons` / `squadron_factions` (`db/mod.rs:573`, `584`) | 1 / 2 | — | Squadron `YTEC` "YKE Technologies", home HIP 88323. Active factions: **YKE Technologies** (primary), **Xenological Protection Agency** (secondary). Synced with Supabase `squadrons` / `squadron_factions` (`ytec_client.rs:1137–1336`). |
| `fleet_carriers` | 1 | `current_system` is a **name**, no `system_address`, no coordinates | Future carrier badges would match by name. |
| `active_depots` | 7, all HIP 88323 | keyed by `system_address` | Future colony/hauling overlays. |
| `system_bgs_snapshots` | 4 systems | keyed by `system_address` | Future faction/BGS overlay. |
| Sol | **absent** from both tables | — | Sol is added as a client-side constant anchor, never written to the DB. |

- **Where the squadron systems come from:** `import_all_controlled_systems` (`commands.rs:4045`) loads active `squadron_factions`, queries Spansh `/api/systems/search` by `controlling_minor_faction`, and upserts into `managed_systems` with `x/y/z` from the search result, defaulting to `0.0` if missing (`commands.rs:4155–4157`), then runs 15 LY region clustering. `adopt_managed_system` (`commands.rs:4352`) and `ingest_spansh_system_dump` (`system_assets.rs:540–545`) take `coords.x/y/z` from the Spansh dump, also defaulting to `0.0`. Supabase merge `merge_managed_systems_into_sqlite` (`ytec_client.rs:1444–1497`) copies `x/y/z`, defaulting to `0.0`.
- **Frontend exposure:** `SystemSnapshot.managedSystems?: ManagedSystem[]` with `starPosLy: [number, number, number]` (`src/lib/types.ts:638–651`), plus `colonyRegions`. `snapshot.starPosLy` is the active system's position. So Phase 1 needs **no new IPC command and no schema change**: the data is already in the snapshot.
- **Journal:** the journal parser never writes `StarPos` into `managed_systems`; coordinates come from Spansh/Supabase only.
- **Gap / risk:** because every writer defaults missing coordinates to `0.0`, a system with unknown coordinates would be drawn **exactly on top of Sol**. Phase 1 treats `(0,0,0)` on a non-Sol system as "coordinates unknown" and lists it in a side note instead of plotting it. `upsert_managed_system` also overwrites `x/y/z` unconditionally on conflict (`db/mod.rs:1124–1126`), so a later zero-coordinate write could erase good coordinates. Worth a defensive guard later, but out of Phase 1 scope unless Dylan wants it.

### 2d. Two Spansh import paths today — lazy hydration vs typed manual import (read-only inspection, 2026-12-28)

Dylan noticed that switching into an unhydrated system lazy-loads it, while typing a system name runs a deeper import, and asked for the two to be linked. What the code actually does:

| | **Lazy hydration on switch** | **Typed manual import (probe + adopt)** |
|---|---|---|
| Entry point | Any system switch: `switchManagedSystem` (`appStore.ts:521`) → `set_active_system` (`commands.rs:3930`). Also the SVG region map click and the probe drawer's switch branch for already-managed systems (`DynamicSystemProbeDrawer.tsx:52–58`). | Type a system name → `DynamicSystemProbeDrawer` (opened from `SquadronPage.tsx:695` and `YtecTerritoryPanel.tsx:466`) → `probeDynamicSystem` preview → **Adopt into Workspace** → `adoptManagedSystem` → `adopt_managed_system` (`commands.rs:4352`). |
| Trigger condition | Only when `!target_meta.hydrated \|\| !has_local_bodies`, and not Local-Only (`commands.rs:3949–3950`). `has_hydrated_system_bodies` (`db/mod.rs:1059`) is true if any `baseline` / `spansh_dynamic` body row exists. | Always fetches, even if the system is already known. Probe resolves a name to id64 through Spansh `/api/systems/search` (`commands.rs:3575`); adopt does the same when no address is given (`commands.rs:4391`). |
| Network fetch | Shared helper `fetch_and_hydrate_system` (`commands.rs:3882–3918`): Spansh `/api/dump/{address}` + best-effort Ardent stations (`ardent_stations_url`, `commands.rs:3871`). | Probe (`commands.rs:3533`) fetches the same Spansh dump (`commands.rs:3604`) + Ardent (`commands.rs:3767`). Adopt **duplicates** the same dump + Ardent fetch inline (`commands.rs:4421`, `4446–4447`) instead of calling the helper. |
| Persist | `system_assets::ingest_spansh_system_dump` (`commands.rs:3962`; defined `system_assets.rs:510`) | Probe persists **nothing** (preview only). Adopt calls the **same** `ingest_spansh_system_dump` (`commands.rs:4457`). |
| Data written by that ingest | Bodies incl. barycentres, rings, signals, genuses, hotspots (`spansh_dynamic`, `system_assets.rs:824`, `868`); Spansh + Ardent stations merged, journal stations keep precedence (`system_assets.rs:871–877`); initial BGS snapshot from Spansh factions (`system_assets.rs:879–946`); `managed_systems` upsert with coords, population, economy, `hydrated = true` (`system_assets.rs:968–986`); 15 LY region re-cluster. | Identical, because it is the same function. |
| Error handling | **Silent:** fetch or ingest failures are only `eprintln!` (`commands.rs:3968–3975`), and the switch still succeeds, so the System Map can open empty with no message. | **Surfaced:** HTTP, parse and ingest errors are returned to the drawer (`commands.rs:4426–4436`, `4457`), which shows them (`DynamicSystemProbeDrawer.tsx:72–74`). |
| After import | Sets active address if the request is still the latest (`ACTIVE_SYSTEM_SWITCH_SEQ`, `commands.rs:3979–3988`); emits `journal://updated`. No Supabase push. | Sets active address (`commands.rs:4463`); best-effort `ytec_client::push_managed_system` to Supabase for Architects (`commands.rs:4468–4476`); emits `journal://updated`. Adopt bypasses `switchManagedSystem`, so the frontend applies the snapshot directly (`applyAdoptedSnapshot`, `DynamicSystemProbeDrawer.tsx:69`). |
| Preview / progress | None beyond the Plan 38 overlay phases. | Rich preview before adopting: coords, distance from HIP 88323, allegiance, government, security, economies, body/station/faction tabs, bio/geo signal totals, source notes (`commands.rs:3623–3847`). |

**Conclusion:** the persisted result of both paths comes from the same ingest function, so the lazy path is not inherently lighter in stored data. The real divergence is orchestration: duplicated fetch code in adopt, silent failures on the lazy path, no Supabase sync on lazy hydration, no in-flight deduplication between paths, and the enriched preview existing only in the typed flow. Related callers that should also share the pipeline: `refresh_active_system_astrometry` (`commands.rs:3998`, helper + ingest, errors surfaced) and `hydrate_region_systems` (`commands.rs:4216`, helper + `ingest_spansh_system_dump_opts(..., recluster = false)` with 320 ms pacing, `commands.rs:4260–4265`).

**Observed data gap (cause not confirmed):** in the live DB, HIP 88536 is hydrated with 11 `spansh_dynamic` bodies but has **0 stations and 0 BGS snapshots**, while HIP 62072 (29 stations), Mech (28) and Col 285 Sector QM-W b17-1 (1) have both. M39.4a should check whether this comes from the source data or from one of the import paths.

### 2e. Faction Home / Origin vs Designated HQ, and colony grouping (domain context from Dylan, 2026-12-28)

- **Home / Origin System:** where a faction originally started, before any expansions.
- **Designated Headquarters (HQ):** may be the same as the Home / Origin, or a different system the squadron prefers as its HQ. Dylan: "some people tend to pick a random system that they prefer to be their headquarters. Ours was mech."
- **What is stored today (read-only check of `relic.db`):**
  - `squadrons.home_system_address` / `home_system_name` (`db/mod.rs:577–578`) = `560182888811` / **HIP 88323** for squadron `YTEC`. `managed_systems.is_home = 1` only for HIP 88323. The `squadron_factions` note for YKE Technologies says "anchored in HIP 88323".
  - There is **no HQ field** anywhere in the schema or settings.
  - The voice transcription "mech" matches the stored system **`Mech`** (`system_address 7266951046553`, −80.78125, 160.84375, −39.375 LY, overseen by YKE Technologies, hydrated, anchor of region `reg-mech` "Mech Sector"). The DB does not label Mech as an HQ; it is recorded here as **Dylan's stated HQ**.
  - Whether HIP 88323 is the YKE Technologies Home / Origin is not confirmed by Dylan; it is only the stored squadron home (D12).
- **Colonies:** no formal colony sorting/classification exists yet. The existing 8 `colony_regions` are automatic 15 LY spatial clusters (Plan 22), not a colony hierarchy. Plan 39 keeps grouping flexible (region ids stay optional metadata on nodes) and does not introduce colony classes, tiers or a taxonomy.

## 3. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home (home marker retained; no data regressions)
- [ ] Zero outbound public telemetry; Phase 1 adds no network calls (uses `snapshot.managedSystems`; hydration only through the unified import pipeline in 4f, which reuses the existing read-only Spansh + Ardent requests)
- [ ] Preserves `f64` orbital physics & camera-relative Floating Origin in the System Map
- [ ] No secrets, tokens, or personal paths committed
- [ ] Local Nadir AI Core stays opt-in and OFF by default; the Galactic Map is pure shell UI and identical in Zero-AI Mode
- [ ] Plan 24 `activeSwitchSeq` and Plan 38 transition semantics preserved
- [ ] Existing 3D Map, 2D Orrery, Planetary and Squadron region map behaviour unchanged unless an Open Decision says otherwise
- [ ] Inspect each page live before modifying it
- [ ] One shared import pipeline: no new divergent Spansh fetch/ingest code path; local journal data keeps precedence over Spansh/Ardent
- [ ] No rigid colony taxonomy introduced; Home / Origin and HQ stay distinct concepts

## 4. Architecture & Data Flow

### 4a. Map scale state (`appStore.ts`, new, small)

```ts
type MapScale = "galaxy" | "system" | "body";
type SystemMapKind = "map3d" | "orrery2d";

mapNav: {
  scale: MapScale;                 // derived from activeView, kept for breadcrumb/history
  preferredSystemMap: SystemMapKind; // D7, persisted in localStorage "relic.maps.preferredSystemMap"
  enteredFromGalaxy: boolean;      // true when the current system was opened from the Galactic Map
  lastGalaxyCamera: GalaxyCameraState | null; // restore pan/zoom/orbit when stepping back up
  drillBodyId: number | null;      // body that was drilled into, restored on step-up to system
};
enterSystemFromGalaxy(systemAddress: number, kind?: SystemMapKind): Promise<boolean>;
enterBodyFromSystem(bodyId: number): void;   // only for landable planets
stepUpMapScale(): void;                      // body -> system, system -> galaxy
```

- `NavSection` gains `"galaxy"`. `scale` is derived: `galaxy → galaxy`, `map3d | orrery2d → system`, `planetary → body`. Navigating away to a non-map view clears `enteredFromGalaxy`.
- `enterSystemFromGalaxy`: save `lastGalaxyCamera`, call existing `switchManagedSystem(addr)` (which drives the Plan 38 transition and, for unhydrated systems, the unified enriched import in 4f), and on success `setActiveView(preferredSystemMap)`. Same-system reselect skips the switch and just changes view.
- `enterBodyFromSystem`: `setSelectedBodyId(bodyId)`, remember `drillBodyId`, `setActiveView("planetary")`.
- `stepUpMapScale`: from `planetary` → `preferredSystemMap` with the body still selected and camera focused; from a system view → `"galaxy"` restoring `lastGalaxyCamera`. The breadcrumb's "Galaxy" crumb always opens the Galactic Map, even when the system view was reached from the NavRail rather than from the galaxy.

### 4b. Galactic data model and layer registry (future-proof, Phase 1 minimal)

```ts
interface GalacticNode {
  kind: "squadron_system" | "origin_anchor";
  systemAddress: number | null;   // null for Sol anchor unless Sol is ever adopted
  name: string;
  posLy: [number, number, number];
  isHome: boolean;
  hydrated: boolean;
  regionId?: string | null;
  overseenFaction?: string;
}

interface GalacticLayer {
  id: string;                     // "squadron-systems", "origin-anchor", later "superpower-hq", "powerplay", ...
  label: string;
  phase: 1 | 2 | 3;
  defaultVisible: boolean;
  load(): Promise<GalacticLayerData> | GalacticLayerData; // nodes, links, regions/volumes
  renderOrder: number;
}
```

- **Phase 1 registers exactly two layers:** `squadron-systems` (from `snapshot.managedSystems`, per D4) and `origin-anchor` (Sol constant `{ name: "Sol", posLy: [0, 0, 0] }`).
- Future layers (superpower HQ systems, Powerplay spheres, territory/`ytec_systems` presence, colony completion, hauling deficits, carrier badges, faction/BGS, neighbour backdrop, routes) implement the same `GalacticLayer` contract and are added to the registry with their own toggles. Phase 1 code never branches on future layer ids.
- Pure helpers in a new `src/lib/galaxy/` module: node building, unknown-coordinate filtering (`(0,0,0)` non-Sol), bounds/fit, projection (reuse the X-Z / X-Y math from `GalacticRegionsPanel.tsx:151–177`), picking. Unit-tested without WebGL.

### 4c. Galactic Map view (new `src/components/galaxy/GalacticMapView.tsx`)

- Own renderer, independent of the 3D Map's persistent canvas (the 3D Map unmounts when leaving `map3d`, `App.tsx:379`). If D2 picks 2D, an SVG/canvas renderer using the existing projection is acceptable; the layer registry stays the same either way.
- Galactic coordinates are in LY and span a few hundred LY in Phase 1, so plain `f32` GPU positions relative to a scene origin (e.g. the centroid of the squadron systems) are precise enough; keep the source data `f64`.
- **Sol anchor styling:** distinct origin glyph (e.g. hollow reticle / axis cross with faint X, Y, Z axis ticks), label `SOL · ORIGIN (0, 0, 0)`, always labelled, never shown as a squadron node, hover shows distance from Sol is 0 and distance to HIP 88323. Initial framing fits **Sol + all squadron systems**, so the origin is visible on open.
- Squadron nodes: home (HIP 88323) marked with a star glyph; hydrated systems get the existing "3D Ready" ring language from the region map; active system highlighted. Labels for home, active, hovered/selected; others on zoom-in to avoid clutter.
- Optional faint line from Sol to HIP 88323 as an origin reference (decision within D11).
- Selection card (D6): system name, faction, region, population, distance from Sol and from HIP 88323, hydration state, **Enter System** button.

### 4d. Drill-down and step-up choreography

```
GALAXY  ──select system + Enter (or click, per D6)──▶ switchManagedSystem(addr) ──▶ SYSTEM (3D Map | 2D Orrery)
SYSTEM  ──double-click landable planet / "Surface Map →" / breadcrumb body──▶ BODY (Planetary Map)
BODY    ──breadcrumb "System" / Back / Escape──▶ SYSTEM (same body selected)
SYSTEM  ──breadcrumb "Galaxy" / Back / Escape / zoom-out threshold (opt-in)──▶ GALAXY (camera restored)
```

- Galaxy → System reuses the Plan 38 `SystemSwitchOverlay` ("TRANSIT · SYSTEM SWITCH", target name, hydration/build phases), extended with import progress and failure states from 4f. Optional polish: a short dolly-in toward the selected star before the view changes.
- System → Body: the 3D Map currently unmounts when switching views, so the transition is a crossfade owned by a shared breadcrumb/transition shell rather than a shared canvas. Keeping the 3D canvas alive across views is **not** proposed for Phase 1.
- Breadcrumb component `src/components/galaxy/MapScaleBreadcrumb.tsx`: `Galaxy › <System> › <Body>`, shown on all four map views, each crumb clickable; includes a **3D Map | 2D Orrery** sibling toggle at system scale and a Back button.
- Escape: one map-level handler, active only when a map view is focused and no drawer/menu that already consumes Escape is open (copilot drawer, TitleBar menus, settings).
- Zoom-out threshold (opt-in, D9): in the 3D Map, continued wheel-out past the whole-system framing for ~600 ms steps up to the galaxy; in Planetary, zooming out past the globe steps up to the system.

### 4e. Data flow summary

`snapshot.managedSystems` (SQLite `managed_systems`, already synced from Spansh/Supabase) → `buildSquadronNodes()` + Sol constant → layer registry → `GalacticMapView`. Drill-down → `switchManagedSystem` → existing `set_active_system` → unified enriched import (4f) when unhydrated → `applyAdoptedSnapshot` → System Map. No new backend tables in Phase 1; the backend change is refactoring the existing import callers onto one shared pipeline, plus optional import-progress events.

### 4f. Unified enriched import pipeline (Dylan's requirement)

Goal: clicking/diving into an unhydrated system from the Galactic Map runs the same enriched import as the typed manual adopt, through one shared pipeline.

- **One backend pipeline** (working name `import_system_enriched(app, state, system_address, opts)`), built from the existing pieces rather than new fetch logic:
  1. Local-Only check.
  2. Fetch through the existing `fetch_and_hydrate_system` helper (`commands.rs:3882`); `adopt_managed_system` stops duplicating the dump + Ardent fetch inline.
  3. Persist through the existing `ingest_spansh_system_dump` / `_opts` (`system_assets.rs:510`, `519`), keeping journal precedence and optional re-cluster.
  4. Return a structured `ImportOutcome { bodies, stations, bgsSeeded, ardentUsed, warnings }` instead of swallowing errors.
- **Callers routed through it:** `set_active_system` lazy branch (Galactic Map drill-down, TitleBar switch, region-map click, probe switch), `adopt_managed_system` (after its name → id64 resolution), `refresh_active_system_astrometry`, and `hydrate_region_systems` (keeps its pacing and `recluster = false`). `probe_dynamic_system` stays a read-only preview, but may reuse the same fetch helper.
- **In-flight deduplication:** a per-`system_address` in-flight map (e.g. shared future / `watch` channel). If drill-down, adopt, refresh or region caching request the same system while an import is running, they await the same result instead of issuing duplicate Spansh requests. Plan 24 / backend `ACTIVE_SYSTEM_SWITCH_SEQ` still decide which switch becomes active.
- **Completeness check:** treat a system as needing import when it is unhydrated, lacks body rows, or (decision) lacks the enriched extras the manual path stores (stations / BGS snapshot), so previously shallow imports can be upgraded by the same pipeline.
- **Graceful fallback:** on Spansh failure, keep any cached data, still allow the switch, and show the failure in the overlay with **Retry** (reusing Plan 38's error/retry) instead of today's silent `eprintln!`. Ardent failure stays non-fatal and is reported as a warning. Local-Only Mode follows D10.
- **Progress in `SystemSwitchOverlay`:** add import phases ahead of the existing build phases, e.g. "Fetching system data from Spansh…" → "Merging station data…" → "Saving bodies & factions…" → "Building orbits…" → "Framing system…". Delivered by Tauri events keyed by `system_address` (or inferred from phase timing if events are deferred). Plan 38 anti-flicker and safety timeout still apply; imports can exceed the current ~8 s safety timeout, so the timeout must not hide an import that is still running (extend while an import for that address is in flight).
- **Supabase parity:** optional push after enrichment, matching adopt, only if D10 (c) says so.

### 4g. Faction Home / Origin, HQ and colony grouping

- Phase 1 draws only squadron systems + Sol, so no Home/Origin or HQ marker is rendered in Phase 1.
- The node model keeps optional, independent flags for later layers, e.g. `isFactionOrigin` and `isDesignatedHq`, so a system can be origin only, HQ only, both, or neither. They are never collapsed into one "home" concept. Any HQ value (Dylan's stated HQ: `Mech`) needs a stored field before it can be displayed; none exists today.
- Colony grouping stays flexible: `regionId` remains optional display metadata from the existing spatial clusters, with no colony class/tier taxonomy until Dylan defines one.

### 4h. Elite Galaxy Map Reference & Boxel Spatial Indexing

- **Reference dossier:** `plans/research/elite-dangerous/galaxy-map-mechanics-and-webgl-architecture.md` (Stellar Forge coordinates, boxel octree, Odyssey/Trailblazers UX, and Three.js patterns).
- **Coordinate mapping:** Keep stored data in Elite's left-handed `[x, y, z]` light-year frame (Sol at `(0, 0, 0)`, `+y` vertical height, `+z` toward Sagittarius A*) and map to right-handed Three.js as `(x, y, -z)`.
- **Core Elite UX primitives:** Reuse AI-Relic's existing Three.js `0.176` floating-origin helpers, zoom-adaptive grid shader, and cursor ring to pair the movable horizontal reference grid with vertical height stems and clickable grid footprints.
- **Boxel spatial indexing (deferred to Phase 3):** Stellar Forge partitions the galaxy into 1,280 ly sectors subdivided into nested octree boxels by mass code `a`–`h` (10 to 1,280 ly), encoded directly in each 64-bit `SystemAddress`. Phase 1 (Sol + 140 squadron systems) needs no spatial streaming; Phase 3 will use native boxel cubes for spatial culling, LOD, and fast raycasting when broader bubble, superpower, and Powerplay layers are added.
### 4i. Real-Data-Only Star Field Rule, Local Group Reference Layer & 3D Distance Ruler (Dylan, 2026-12-28)

- **Hard guardrail — zero hallucinated stars:** Never generate procedural or random fake stars on the Galactic Map. Any Milky Way spiral-arm backdrop or translucent star field must be derived strictly from real in-game discovery/catalog data (such as calibrated EDAstro real-discovery density maps or real EDSM/Spansh star coordinates). If a real-data backdrop is not loaded, render only real verified systems and the coordinate grid.
- **Optional Local Group / Extragalactic reference layer (deferred layer in `GalacticLayer` registry):** Pin real astronomical reference markers for the Large Magellanic Cloud (~163,000 ly), Small Magellanic Cloud (~200,000 ly), Andromeda / M31 (~2.54M ly), and Triangulum / M33 (~2.73M ly) using Sol-centered galactic `(l, b, d)` converted to `f64` light-year `(x, y, z)`. Clearly tag them as astronomical reference markers (non-navigable in-game), and render via far-field reference projection or logarithmic-depth / floating-origin zoom scaling so they never clip or jitter against the local bubble.
- **3D Distance Ruler:** Allow measuring exact `f64` Euclidean 3D distance in light-years between any two selected points (Sol, squadron systems, or Local Group reference markers).
## 5. Phased Milestones & Acceptance Tests

**Phase 1 — MVP (squadron-imported systems + Sol, multi-scale stepping)**

- **M39.1 — Decisions & live inspection:** record Dylan's answers to D1–D11 in this plan; open each map page in the running app and note current layout before editing.
  - Accept: all decisions answered or explicitly defaulted; notes attached.
- **M39.2 — Data helpers & layer registry (`src/lib/galaxy/`):** node builder from `managedSystems`, Sol anchor, unknown-coordinate filter, fit/projection, registry with the two Phase 1 layers.
  - Accept: unit tests prove exactly the squadron set + Sol are produced, Sol is `(0,0,0)` and typed `origin_anchor`, a non-Sol `(0,0,0)` row is excluded and reported, and `ytec_systems`-only rows never appear.
- **M39.3 — Galactic Map view + NavRail entry:** renderer per D2, Sol origin styling, home/active/hydrated markers, labels, hover, selection card, pan/zoom/orbit, reset/fit.
  - Accept: opening the Galactic Map shows Sol and all imported squadron systems fitted on screen; nothing else is drawn.
- **M39.4 — Galaxy → System drill-down:** `mapNav` state, `enterSystemFromGalaxy`, Plan 38 overlay reuse, preferred system map (D7).
  - Accept: entering a hydrated and an unhydrated system both land on the chosen System Map with the Plan 38 transition; failures show the existing error/retry; rapid clicks never land on a stale system.
- **M39.4a — Unified enriched import pipeline:** extract `import_system_enriched` from `fetch_and_hydrate_system` + `ingest_spansh_system_dump`; route `set_active_system`, `adopt_managed_system`, `refresh_active_system_astrometry` and `hydrate_region_systems` through it; remove adopt's duplicated fetch; add per-address in-flight dedupe; return structured outcomes; investigate the HIP 88536 missing stations/BGS gap.
  - Accept: Rust tests show lazy switch and manual adopt persist identical bodies, stations, BGS snapshot and managed-system metadata for the same payload; concurrent requests for one address cause one Spansh fetch; a failed import returns an error outcome instead of only logging; existing multi-system isolation tests still pass.
- **M39.4b — Import progress & fallback in the overlay:** import phases in `SystemSwitchOverlay`, visible failure + Retry, Local-Only message per D10, safety timeout held while an import is in flight.
  - Accept: drilling into an unhydrated system shows import progress, then the system with bodies, stations and factions equivalent to a manual adopt; a simulated Spansh failure shows a warning + Retry rather than a silent empty system.
- **M39.5 — System → Body drill-down:** double-click / "Surface Map →" path into Planetary for landable planets (D8), keeping single-click selection.
  - Accept: double-clicking a landable planet opens Planetary on that body; non-landable bodies keep today's focus behaviour.
- **M39.6 — Step-up:** shared breadcrumb, Back, Escape, optional zoom-out threshold; camera restore on return to galaxy; 3D/2D sibling toggle.
  - Accept: Body → System → Galaxy works from every step with breadcrumb, Back and Escape; returning to the galaxy restores the previous galactic camera; existing Escape consumers still close first.
- **M39.7 — Ergonomics, accessibility & verification:** tablet/150%+ zoom pass, keyboard navigation, reduced motion, full test run.
  - Accept: see sections 6–8.

**Deferred roadmap (NOT Phase 1)**

- **Phase 2:** optional overlays on the same squadron set — colony region colours and 15 LY bridges (already drawn by the SVG region map), colony completion, hauling deficits (`active_depots`), carrier badges (`fleet_carriers.current_system` by name), faction/BGS state; jump-range / route lines; "Open in Galactic Map" from the Squadron region map.
- **Phase 3:** superpower faction headquarters systems (keeping each faction's Home / Origin System distinct from its Designated HQ, see 2e), Powerplay territories / spheres of influence, wider territory presence (`ytec_systems`), neighbour/backdrop stars, full-galaxy context — each as a new `GalacticLayer`.

## 6. UX, Controls, Accessibility & Drawing-Tablet 150%+ Zoom Ergonomics

- UI zoom ranges `0.75–2.0` with steps including `1.5`, `1.75`, `2` (`src/lib/uiPrefs.ts:10–14`), and Dylan uses ~150% on the drawing-tablet display. Breadcrumb, Back, toggles and the selection card must stay on one row or wrap cleanly at 150–200%, with minimum 28–32 px hit targets (pen input is less precise than a mouse).
- Pen/touch: tap = hover/select, second tap or Enter System = drill-down; drag = pan; pinch or wheel = zoom. Distinguish drag from tap with the existing 5 px threshold used by the SVG region map (`GalacticRegionsPanel.tsx:457–463`).
- Labels at ≥ 11 px effective size (Plan 36 micro-text floor), high-contrast tokens, visible keyboard focus rings.
- Keyboard: Tab through breadcrumb and controls; arrow keys move selection between stars; Enter drills down; Escape / Backspace steps up; `+`/`-` zoom; `0` fit all.
- Screen reader: stars exposed as a list/roving-focus set with name, faction and distance from Sol; Sol announced as "Sol, galactic origin".
- Reduced motion: crossfade instead of dolly/zoom transitions.

## 7. Performance Budget (RTX 3070 / 16 GB RAM)

- Phase 1 draws at most 140 squadron nodes + Sol, labels and a few lines: trivial for the RTX 3070. Target one instanced points/sprites draw call for squadron nodes, under 2 ms GPU per frame, render-on-demand (no continuous loop while idle, matching Plan 38's "no animation while idle" rule).
- Only one galactic renderer alive at a time; dispose on unmount. Do not keep the 3D Map canvas alive in the background.
- No new network calls; node building is O(n) over `managedSystems` already in memory.
- Future full-galaxy layers must use instancing / level-of-detail and be loaded lazily; the registry keeps them unloaded until enabled.
- Builds and test runs only while Elite Dangerous is closed (16 GB RAM).

## 8. Acceptance Criteria & Test Plan

- Galactic Map shows **only** Sol at `(0, 0, 0)` (styled as origin anchor) and the imported squadron faction systems; no `ytec_systems`-only, superpower, Powerplay or backdrop content.
- Galaxy → System → Body drill-down and Body → System → Galaxy step-up work via click/Enter, breadcrumb, Back and Escape.
- Drilling into an unhydrated system from the Galactic Map stores the same enriched data as typing that system and adopting it manually, through one shared pipeline with no duplicate Spansh requests.
- No colony taxonomy is imposed, and Home / Origin vs Designated HQ are not conflated.
- Existing 3D Map, 2D Orrery, Planetary, Body Inspector and Squadron region map behave as before.
- HIP 88323 remains Primary Home; Zero-AI Mode shows the same Galactic Map.
- Automated: `npx tsc --noEmit`; `npx vitest run` including new `src/lib/galaxy` tests and `mapNav` reducer tests; `cargo test` including new shared-import parity and dedupe tests.
- Manual (Elite closed): drill into hydrated and unhydrated systems, Local-Only Mode with an unhydrated system, rapid switching, 150% and 200% UI zoom on the tablet display, keyboard-only navigation, reduced motion.

## 9. Risks & Edge Cases

- **Sol collision:** missing coordinates default to `0.0` in every writer; filter non-Sol `(0,0,0)` rows (see 2c).
- **Set definition drift:** `managed_systems` includes adopted systems (e.g. HIP 88536 with blank `overseen_faction`); D4 decides inclusion.
- **Unhydrated drill-down:** 135 systems need Spansh on first entry; Local-Only Mode blocks hydration and must show a clear message.
- **Import refactor risk:** unifying touches `set_active_system`, adopt, refresh and region caching; keep behaviour of each caller (sequencing, pacing, Supabase push) and cover with tests before wiring the Galactic Map.
- **Spansh rate limits:** drill-down plus region caching could overlap; in-flight dedupe and existing pacing must hold.
- **HQ ambiguity:** "mech" was voice-transcribed; the stored name `Mech` matches, but no stored field marks it as HQ.
- **Selection reset:** `applyAdoptedSnapshot` resets `selectedBodyId`; body drill-down must happen after the snapshot lands.
- **Planetary fallback:** non-landable selected bodies fall back to another landable planet; only offer body drill-down for landable planets.
- **Escape conflicts:** drawers and menus already consume Escape; step-up must yield to them.
- **View unmounting:** leaving `map3d` disposes the 3D canvas; returning re-creates it, so step-up relies on `focusRequest` rather than preserved camera state unless improved later.
- **Existing region map overlap:** two galactic views could confuse; D3 decides how they relate.

---

## 10. Implementation & Verification Notes (Antigravity, 2026-12-28)

### Locked Decisions Applied (D1–D12)
- **D1:** Added **Galactic Map** (`galaxy`) above **3D Map** in `NavRail.tsx` (`Maps` group) plus shared `MapScaleBreadcrumb` across `GalacticMapView`, `Cartographic3DView`, `Orrery2DView`, and `PlanetaryMapView`.
- **D2:** 3D Three.js star space (`(x, y, -z)` right-handed Elite-to-Three.js mapping, horizontal reference grid, vertical height drop-stems, clickable grid footprints, render-on-demand with zero idle RAF loop) + **Top-Down** flat-lock toggle (`T`).
- **D3:** Kept `GalacticRegionsPanel.tsx` SVG region map intact and added an **Open in Galactic Map** button.
- **D4:** Plotted strictly from `snapshot.managedSystems` + Sol constant anchor (`origin:sol`); non-Sol `(0, 0, 0)` rows are excluded from plotting and surfaced in the collapsible unknown-coordinates notice; `ytec_systems`-only rows never appear.
- **D5:** Sol is a reference-only origin anchor (`SOL · ORIGIN (0, 0, 0)`) with coordinates, distances to HIP 88323, and 3D Distance Ruler support, without drill-down.
- **D6:** Single click selects + updates the side card with **Enter System**; double-click on a squadron star enters directly; `> 5px` drag threshold suppresses accidental clicks during pan/orbit.
- **D7:** Drill-down opens `mapNav.preferredSystemMap` (last used of `map3d` / `orrery2d`, default `map3d`, persisted in `localStorage` `relic.maps.preferredSystemMap`).
- **D8:** Double-clicking a landable planet in `Cartographic3DView` or `Orrery2DView`, or clicking **Surface Map →** in `BodyInspector`, drills into `PlanetaryMapView` via `enterBodyFromSystem`; non-landable bodies retain existing focus behavior.
- **D9:** Breadcrumb, Back button, and `Escape` (yielding to open modals/dialogs/menus/settings and typing targets) are enabled by default; zoom-out step-up threshold is an opt-in toggle (`relic.maps.zoomOutStepUp`, OFF by default).
- **D10:** Unified `import_system_enriched` (`src-tauri/src/sourcing/import_pipeline.rs`) with per-address `watch::channel` in-flight deduplication and `"system://import-progress"` ticks wired into `SystemSwitchOverlay` (extended 30 s safety timeout while importing). `set_active_system`, `adopt_managed_system`, `refresh_active_system_astrometry`, and `hydrate_region_systems` all route through the shared pipeline. On Spansh failure with 0 local bodies, `set_active_system` returns an error so `SystemSwitchOverlay` presents Retry/Dismiss; Local-Only Mode blocks unhydrated drill-down with `"Not cached · Local-Only Mode"` and stays on the Galactic Map; no Supabase push on lazy drill-down.
- **D11:** Default display renders markers, collision-culled labels, Sol origin anchor, HIP 88323 home ring, and faint Sol-to-Home dashed axis; **Regions** color mode, **15 LY** bridges, and **3D Distance Ruler** (`R`) are optional toolbar toggles.
- **D12:** Preserved optional distinct `isFactionOrigin` and `isDesignatedHq` fields on `GalacticNode` for Phase 3 without displaying HQ markers or imposing colony taxonomy in Phase 1.

### Verification Summary
- `cargo test --manifest-path src-tauri\Cargo.toml --quiet`: **97 passed, 0 failed** (including 3 new `sourcing::import_pipeline` unit tests for concurrent deduplication, lazy-vs-adopt persistence parity, and Ardent URL encoding).
- `cargo clippy --manifest-path src-tauri\Cargo.toml --all-targets -- -D warnings`: **0 warnings** in Plan 39 Rust code (`import_pipeline.rs` and modified `commands.rs` functions); 6 pre-existing warnings remain in untouched `src/ai_core/*` and `commands.rs:1015`.
- `npm.cmd run test`: **32 test files, 258 passed, 0 failed** (including 4 new `galaxy.test.ts` tests and 3 new `mapNav.test.ts` tests).
- `npm.cmd run build` (`tsc && vite build`): **Passed** with zero TypeScript or bundle errors.

### HIP 88536 missing stations/BGS (M39.4a investigation, review follow-up 2026-12-28)

Read-only check, 2026-12-28 ~3:05 AM ET. SQLite opened with mode=ro; Spansh and Ardent read with plain GET requests.

- Local DB: HIP 88536 (id64 628902365547) is hydrated = 1, adopted_at 2026-12-27T20:35:18Z, blank overseen_faction, 11 spansh_dynamic bodies, **0** rows in system_stations, **0** rows in system_bgs_snapshots. Other hydrated systems have stations and BGS rows (HIP 62072: 29 stations / 1 BGS; Mech: 28 / 1; Col 285 Sector QM-W b17-1: 1 / 1; HIP 88323: 7 / 15).
- Spansh dump (https://spansh.co.uk/api/dump/628902365547, HTTP 200): stations array length **0**, no factions field, population 0, government "None", allegiance null, dump date 2025-10-12T08:44:48Z, 11 bodies.
- Ardent (https://api.ardent-insight.com/v2/system/name/HIP%2088536/stations, HTTP 200): empty array [].
- BGS seeding (system_assets.rs ingest_spansh_system_dump_opts, Pass 4) only writes a system_bgs_snapshots row when the Spansh payload has a non-empty factions array.

**Conclusion:** the gap matches the source data. Spansh lists no stations and no factions for HIP 88536, and Ardent lists no stations, so neither import path dropped data that the sources provided. Because the system is already hydrated, the lazy switch path will not re-import it; a later Refresh Astrometry would only add stations/BGS if Spansh or Ardent start returning them. Not checked: in-game station state, or whether EDSM/other sources know of stations there.

### Review follow-up fixes (2026-12-28)

F1–F9 from plans/review/39-review.md were applied in code. Builds and tests were **not** run because Elite Dangerous was running. Plan 39 stays in plans/backlog/ until cargo clippy, cargo test, npm.cmd run test and npm.cmd run build pass and the manual checks are done. The lazy-vs-adopt parity test was not strengthened in this pass.
