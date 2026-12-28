---
id: 50
title: "Galactic Map Expansion Ideas: Colony Reach & Faction Distinctions"
status: brainstorm
target_version: v1.7+
priority: P3
ai_connectivity: None
depends_on: [39]
shipped_modules: []
tags: [plan, maps, galaxy-map, colonization, factions, brainstorm, grok]
updated: 2026-12-28
---

# Plan 50 — Galactic Map Expansion Ideas: Colony Reach & Faction Distinctions

> **Identity:** `Grok`  
> **Status:** Living brainstorm / post-Phase-1 expansion backlog for [[39-galactic-map-and-multi-scale-navigation|Plan 39]]. Add ideas freely; do not implement until scoped into milestones and open decisions are locked.

---

## 1. Purpose

Capture post-Phase-1 Galactic Map ideas as they come up in-flight without bloating Plan 39's Phase 1 MVP (Sol + imported squadron systems). Every feature here plugs into Plan 39's `GalacticLayer` registry and preserves Plan 39's hard rule: **no hallucinated stars** — every plotted point must come from real local, Spansh, EDSM, or verified catalog data.

---

## 2. Idea 1 — Nearby Uncolonized System Reach (e.g., 15 LY Colony Expansion Bubble)

**Use case:** Once a colonized system (for example `HIP 88323`) is fully built out and the squadron wants to jump to a neighboring system to start the next colony, commanders should be able to toggle a local expansion radius around any selected or active system (default **15 LY**, matching Trailblazers colonization claim reach, with optional slider/presets) and immediately see nearby systems — specifically highlighting **uncolonized / claimable** candidates.

**Initial design thoughts:**
- **Anchor & radius:** Select any plotted system on the Galactic Map and toggle **"Colony Reach (15 LY)"** (reusing/extending Plan 39's 15 LY sphere toggle).
- **Data source (real data only):**
  - Query Spansh's system search endpoint within a spherical radius (`reference_coords` + `distance: { min: 0, max: 15 }`) — verified in [[research/elite-dangerous/external-apis-and-plan-expansion-review|external-apis-and-plan-expansion-review.md]] to carry `system_is_colonised`, `system_is_being_colonised`, population, body count, and real `x/y/z` coordinates.
  - Cache results locally in SQLite (or ephemeral session cache) so repeated toggles don't re-hit Spansh; in **Local-Only Mode**, show only locally known/cached systems within radius and label the online lookup as paused.
- **Visual distinction:**
  - Uncolonized / zero-population systems rendered with a distinct hollow/candidate marker so they never blend into already-owned squadron systems.
  - Already-colonized or in-progress systems (`system_is_being_colonised`) visually dimmed or badged separately.
  - Clicking a candidate shows quick colony-planning metadata (distance in LY from anchor, body count, star class, whether already colonized) plus a one-click **"Inspect / Adopt via Spansh"** action through Plan 39's shared `import_system_enriched` pipeline.

---

## 3. Idea 2 — Stronger Visual Distinctions Between Factions

**Use case:** Right now `managed_systems` already holds multiple factions (e.g., `YKE Technologies` vs. `Xenological Protection Agency` vs. unattributed systems like `HIP 88536`), and future layers will add neighboring or superpower factions. Commanders should be able to tell factions apart at a glance on the Galactic Map without clicking every star.

**Initial design thoughts:**
- **Color & glyph encoding:** Assign deterministic, high-contrast faction palette colors (or user-editable faction colors stored locally) + distinct marker shapes/rings for:
  - Squadron primary faction (`YKE Technologies`)
  - Allied / partner factions (`Xenological Protection Agency`, etc.)
  - Unaffiliated / neutral / rival controlling factions
  - Home / Origin system vs. Designated HQ (`Mech`) still preserved as distinct ring/icon overlays rather than overwritten by faction color.
- **Legend & filter chips:** Collapsible faction legend in the Galactic Map HUD showing system count per faction, with click-to-solo / click-to-mute filtering.
- **Optional BGS overlay tie-in:** Could later pair with Plan 44's optional EDSM faction influence/state data (active conflicts, expansion, retreat) as subtle status halos.

---

## 4. Eve's Expansion Pass (5 Concrete Ideas Grounded in AI-Relic's Data)

All five plug into Plan 39's `GalacticLayer` registry, use real local/Spansh/cAPI/EDSM data only (zero hallucinated stars), and degrade cleanly in Local-Only Mode.

### 4.1 Colony Bridge / Multi-Hop Chain Planner (<= 15 LY Hops)
- **Why:** Trailblazers expansion often requires stepping through 2–4 intermediate systems to reach a specific target (a high-body system, pristine rings, or a strategic pocket).
- **How:** Pick an origin system and a target system beyond 15 LY; compute and render the shortest real-star chain where every hop is `<= 15 LY`, flagging any hop that only has already-colonized systems or dead-ends.

### 4.2 Candidate Readiness Scoring (Inside the 15 LY Reach Bubble)
- **Why:** Opening a 15 LY bubble around a dense pocket can surface 20–40 systems; clicking each one by hand to check if it's worth claiming is slow.
- **How:** Rank and subtly tint/badge uncolonized Spansh candidates by practical colony metrics already in Spansh responses: body count, landable body count (surface build slots), ringed bodies, primary star class, and distance from HQ / nearest Fleet Carrier.

### 4.3 Live Hauling & Logistics Corridors (Supply -> Depot Arcs)
- **Why:** During active construction pushes, it helps to see where tonnage is actually moving across the cluster.
- **How:** Render toggleable directional arcs from active supply stations and parked Fleet Carriers (`cAPI`) to active Construction Depots, with subtle thickness/badges for remaining tonnage.

### 4.4 Fleet Carrier & Parked Ship Pins (Plan 43 + cAPI Overlay)
- **Why:** Across 140 systems, remembering which system holds your haulers, miners, combat ships, or squadron carriers takes mental overhead.
- **How:** Toggleable pin layer showing Fleet Carriers (from cAPI) and your parked ships from Plan 43 (`StoredShips`) right on their star nodes, with a quick filter in the HUD.

### 4.5 BGS Health & Conflict Halos (Plan 44 + Local/EDSM Snapshots)
- **Why:** Scanning 140 squadron systems in a table hides spatial patterns (like a rival pushing a cluster border).
- **How:** Optional subtle rings around managed systems showing BGS urgency — active War/Civil War/Election, thin influence buffer, Retreat risk, or Expansion pending — backed by local BGS snapshots and optional EDSM faction state.

---

## 5. Parking Lot

- *(From [[research/elite-dangerous/external-apis-and-plan-expansion-review|API research]]):* Optional cached **EDAstro** real-discovery top-down spiral-arm tiles (with author permission if bundled) and **EDAstro** POI / galactic region-line layers.
- *(From Plan 42):* Plotted `NavRoute.json` jump-line overlay (`plotted-route` layer).
- *(Open slot — add new in-flight ideas below as they come up.)*

---

## 6. Open Decisions (To Lock Before Scoping Implementation)

- **D1 (Colony reach default & cap):** Lock default radius at `15 LY` (Trailblazers claim range), and allow expanding up to `20–30 LY` for multi-hop chain planning, or keep strictly `15 LY`?
- **D2 (Candidate filtering):** Filter out systems with `population > 0` / `system_is_colonised = true` by default, or show all nearby systems with a toggle for "Uncolonized only"?
- **D3 (Faction color ownership):** Deterministic auto-colors per faction name, or explicit squadron-configurable colors (with sensible defaults for YKE Technologies & allies)?
- **D4 (Cache lifetime):** Persist 15 LY Spansh candidate queries in a lightweight SQLite cache table (with TTL), or keep them session-only in memory?