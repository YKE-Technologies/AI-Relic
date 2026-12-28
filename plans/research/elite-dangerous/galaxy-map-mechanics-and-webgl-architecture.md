---
title: "Elite Dangerous Galaxy Map Mechanics & WebGL Architecture Dossier: Coordinates, Boxels, Grid-Plane UX, and a Plan 39 Galactic Map Design"
identity: Grok
tags: [research, grok, galaxy-map, coordinates, boxels, id64, stellar-forge, webgl, threejs, plan-39, cartography]
related_plans:
  - "[[38-3d-map-system-switch-transition]]"
  - "[[22-ytec-empire-import-and-spatial-regions]]"
  - "[[21-dynamic-system-3d-barycentre-and-astrometry-hardening]]"
updated: 2026-12-28
---

# Elite Dangerous Galaxy Map Mechanics & WebGL Architecture Dossier

> **Identity:** Grok
> **Feeds:** Plan 39 (unified Galactic Map → 3D System Map → Planetary Map), building on [[38-3d-map-system-switch-transition]] (persistent WebGL canvas) and [[22-ytec-empire-import-and-spatial-regions]] (managed systems with galactic coordinates)
> **Question:** How does Elite Dangerous's Galaxy Map actually work — spatially and as an interface — and how should AI-Relic reproduce its best mechanics in Three.js on an RTX 3070 / 16 GB machine?
> **Verification:** Research and documentation only. Every external fact below was checked on 2026-12-28 against the cited page, API response, source file, or video transcript. Where a claim could not be verified, or where sources disagree, that is stated instead of guessed. AI-Relic source was inspected read-only; no source code, database, or git state was changed, and no builds or tests were run.

---

## 0. Executive Summary

1. **Coordinates.** Elite's data coordinates are Sol-centred light-years, \`[x, y, z]\`, with the galactic plane as the **x–z plane** and **+y above the plane**. +z points toward the galactic centre; +x points right when looking down from above the plane. This is a left-handed frame. Sagittarius A* is at **(25.21875, −20.90625, 25899.96875)**, confirmed by a live EDSM API call.
2. **Axis-name trap.** The Galaxy Map's own UI labels the vertical axis **Z**: the binding "Galaxy Cam Translate Z-Axis" is "up/down", and Frontier's grid-plane infobit calls the grid altitude "the Z axis". Journal \`StarPos\`, EDSM and Spansh call that same vertical axis **Y**. AI-Relic must store data order \`[x, y, z]\` (y = height) and never mix the two vocabularies.
3. **Boxels.** The naming grid is built from 1,280 ly sector cubes, subdivided into boxels ("subsectors") of mass code **a–h** with edges **10, 20, 40, 80, 160, 320, 640, 1,280 ly**. The 64-bit \`SystemAddress\` packs mass code, boxel indices and the in-boxel system number. This is a ready-made octree-style spatial key.
4. **Signature UX.** A horizontal, numbered **grid plane** parallel to the galactic plane; a **cursor circle** on that plane; **vertical lines** from nearby stars down or up to the plane, each ending in a small **footprint circle** on the grid; selection works on the star **or** its footprint. Lateral motion stays on the plane; a separate control raises or lowers the plane itself.
5. **Modes and routes.** Realistic mode shows spectral colours; Map modes colour systems by allegiance, government, economy, state, security, star class, services, cartographic/trade data, commodities, Powerplay, population, and (Trailblazers) System Colonisation status. Jump-reach lines link a star to neighbours within one jump; plotted routes are solid while fuel lasts and dashed/dotted beyond; Economical routes favour short hops, Fastest routes long ones.
6. **Community maps.** ED3D-Galaxy-Map (Three.js r75) uses additive point sprites, a Milky Way backdrop generated from an in-game screenshot, multi-scale grids and tweened fly-to. EDDiscovery's 3D map streams stars in **100 ly cubes** only when the view is closer than **400 ly**. EDAstro's interactive map is **2D Leaflet tiles**, not WebGL.
7. **Plan 39 fit.** AI-Relic already has the hard prerequisites: Three.js 0.176, a persistent renderer with \`logarithmicDepthBuffer\`, floating-origin helpers, a zoom-adaptive grid shader, and an Elite-style cursor ring in \`Cartographic3DView\`. With roughly 139+ managed systems, brute-force picking is cheap; the engineering value is in the grid-plane/stem depth cues, axis mapping, and seamless tier transitions.

---

## 1. Spatial & Coordinate Foundation

### 1.1 Sol-centred coordinates and axis directions

| Fact | Value | Source |
|---|---|---|
| Origin | Sol = (0, 0, 0) | EDSM API: \`{"name":"Sol",...,"coords":{"x":0,"y":0,"z":0}}\` — https://www.edsm.net/api-v1/system?systemName=Sol&showCoordinates=1 |
| Units / order | \`StarPos\`: "star position, as a Json array [x, y, z], in light years" | Frontier Player Journal Manual v37, FSDJump — https://hosting.zaonce.net/community/journal/v37/Journal_Manual_v37.pdf |
| Same frame across tools | "GalacticPosition is X, Y, Z in light-years, Sol at the origin. This is what the journal's StarPos, EDSM and Spansh give you." | Almanac-Core wiki, *Systems and regions* — https://github-wiki-see.page/m/Elite-Dangerous-Almanac/Almanac-Core/wiki/DotNet.Document.Systems-and-regions |
| Galactic plane | "the Galactic Plane is defined as the x-z plane" | r/EliteDangerous, *x,y,z coordinates in the galaxy map* (comment thread, archived via PullPush) — https://www.reddit.com/r/EliteDangerous/comments/18mpxss/xyz_coordinates_in_the_galaxy_map/ |
| +z | "positive z being toward the center of the galaxy" | same |
| +x | "positive x being right when looking down from above the plane" | same |
| +y | "positive y above the galactic plane" | same |
| Handedness | "This is a left-handed coordinated system." | same |
| Sagittarius A* | **(25.21875, −20.90625, 25899.96875)**; galactic (R: 25,899.989 ly, ℓ: 359.944°, b: −0.046°) | EDSM API live call 2026-12-28: \`{"name":"Sagittarius A*","id":25635,"id64":20578934,"coords":{"x":25.21875,"y":-20.90625,"z":25899.96875}}\`; same figures quoted in the Reddit thread above |
| Sag A* distance | "25,899.99 light-years away from Sol" | https://elite-dangerous.fandom.com/wiki/Sagittarius_A* |

Galactic-coordinate conversion used by community tools (from the same Reddit thread, attributed there to EDSM's method):

\`\`\`text
x = -R · cos(b) · sin(ℓ)
y =  R · sin(b)
z =  R · cos(b) · cos(ℓ)
ℓ = -atan2(x, z)      b = asin(y / R)
\`\`\`

The brief's phrasing "+X east/galactic right" matches the verified statement "+x right when looking down from above the plane". One commenter in that thread labels axes "X: East … Z: North", which is informal; the galactic-longitude formula above is the precise statement.

**Extent (community figures, not official):** one commenter gives roughly "+65000z, but only −15000z, and ±4000y … galaxy limit is −15000z, the camera can't center on this star". Treat as approximate. Frontier's infobit (below) states the mapped volume is "100,000 light-years along both the X and Y axes and 20,000 light-years along the Z axis" in the **map UI's** axis naming.

### 1.2 The axis-name trap: map UI "Z" vs data "Y"

| Context | Horizontal plane | Vertical (height) | Evidence |
|---|---|---|---|
| Journal \`StarPos\`, EDSM, Spansh, AI-Relic \`starPosLy\` | x, z | **y** | Journal manual; Almanac wiki; Reddit thread (all above) |
| Galaxy Map controls | Translate X (left/right), Translate Y (forward/backward) | **Translate Z (up/down)** | Binding list: "Galaxy Cam Translate Z-Axis — Galaxy Cam Translate Up — Galaxy Cam Translate Down" — https://steamsolo.com/guide/searchable-keybinding-list-elite-dangerous/ |
| Frontier infobit narration | "the grid plane … visually depicts the x and y axes" | "The altitude of the grid plane along the Z axis" … "The center number corresponds to the altitude of the grid plane" | *Elite: Dangerous Infobit [Galaxy Map – Grid Plane and Coordinate System]*, Space Hermit, 2021-09-23, auto transcript — https://www.youtube.com/watch?v=WiPr9PuxLEQ |
| On-screen grid readout | leftmost and rightmost numbers | **centre number** = height | Infobit: "The center number corresponds to the altitude"; Steam thread: "the center one is the 'height'" — https://steamcommunity.com/app/359320/discussions/0/523083364935234323/ |
| ED3D-Galaxy-Map | Three.js x, −z | Three.js **y** | \`system.class.js\`: \`z = -parseInt(val.coords.z); // Revert Z coord\`; HUD shows \`Math.round(-controls.target.z) // Reverse z coord\` — https://github.com/gbiobob/ED3D-Galaxy-Map |

**Rule for AI-Relic:** keep data in journal order \`starPosLy = [x, y, z]\`. Map to Three.js (Y-up, right-handed) as:

\`\`\`text
three.x =  ed.x
three.y =  ed.y      // height above galactic plane
three.z = -ed.z      // negate to preserve handedness (ED is left-handed)
\`\`\`

This is exactly ED3D's mapping. If a UI label ever shows the in-game "X : height : Z" readout, label the middle value as height explicitly (e.g. "Y↑") so commanders are not confused by the game's own Z-for-height naming.

AI-Relic's existing SVG galactic map already follows the data convention: \`GalacticRegionsPanel.tsx\` projects \`gx = starPosLy[0]\`, \`gy = plane === "xz" ? -starPosLy[2] : -starPosLy[1]\` (read-only inspection, lines ~151–154).

### 1.3 Sectors, boxels (subsectors) and mass codes

| Fact | Detail | Source |
|---|---|---|
| Sector size | "A sector is a 1,280 ly-sided cube in the galaxy, and boxels are smaller cubes inside the sector." | Marx, *Marx's guide to boxels / subsectors*, Frontier Forums — https://forums.frontier.co.uk/threads/marxs-guide-to-boxels-subsectors.618286/ |
| Terminology | "Frontier calls these subsectors, by the way: the boxel is just a fan term" | same; confirmed in https://forums.frontier.co.uk/threads/what-is-a-subsector.632078/ |
| Mass codes | "eight sizes … ranging from a to h. Mass code a boxels are the smallest, only 10 ly in sides … g has 640 ly, f has 320 ly, all the way down to mass code a having tiny 10 ly cubes." h "covers the entire sector" | Marx guide |
| Nesting | "Smaller boxels are all contained in larger boxels, they are hierarchical in nature" and "subsectors don't cross over into other sectors" | subsector thread |
| Name anatomy | In "Thraikoo PS-U e2-4": "Thraikoo" = sector, "PS-U e2" = subsector/boxel, "-4" = fifth system in that boxel; "e" = mass code | subsector thread |
| Density example | "inside the galactic core, even a mass code d boxel can have over ten thousand systems, all crammed into a 80 ly cube" | Marx guide |
| Grid origin | Galaxy-frame origin is 49,985 / 40,985 / 24,105 ly below Sol; sectors are 1280 ly | \`ed-stellarforge\` \`id64.rs\` — https://github.com/19h/ed-stellarforge/blob/master/edgalaxy/src/id64.rs ; klightspeed RegionMap \`x0 = -49985; y0 = -40985; z0 = -24105\` — https://github.com/klightspeed/EliteDangerousRegionMap/blob/master/RegionMap.py |
| Sector index bits | "7 bits in x and z, 6 bits in y" | \`id64.rs\` |

Boxel edge by mass code, from \`boxel edge = 10 << mc ly\` (\`id64.rs\`):

| Mass code | mc | Edge (ly) | Boxels per 1,280 ly sector edge | Boxels per sector |
|---|---|---|---|---|
| a | 0 | 10 | 128 | 128³ = 2,097,152 |
| b | 1 | 20 | 64 | 262,144 |
| c | 2 | 40 | 32 | 32,768 |
| d | 3 | 80 | 16 | 4,096 |
| e | 4 | 160 | 8 | 512 |
| f | 5 | 320 | 4 | 64 |
| g | 6 | 640 | 2 | 8 |
| h | 7 | 1,280 | 1 | 1 |

(The d = 4,096 and f = 64 counts match Marx's rendered examples "with mass code d … 4096 in total" and "mass code f … 64 in total".)

**Relation to spatial indexing / LOD.** Because each larger boxel contains exactly eight of the next smaller size along each axis pairing (edges double per mass code), the sector → h → g → … → a chain is an octree-like hierarchy keyed by position. It is a property of Stellar Forge's naming/generation grid, not a documented statement about the game's renderer. For AI-Relic it is still a natural, deterministic spatial key: a system can be bucketed at any level by shifting its galaxy-frame coordinates.

Mass code also correlates with stellar content (e.g. "99.9% of class F main stars are in mass code d"; "mass code b, 96.2% will have class M dwarfs"), per the Marx guide — useful as an optional colour/LOD hint for backdrop stars, not required for Plan 39.

### 1.4 \`SystemAddress\` (id64) bit layout

From \`ed-stellarforge/edgalaxy/src/id64.rs\`, which states it mirrors \`GalaxyNames_SystemAddressToName\` in EliteDangerous64.exe:

\`\`\`text
bits 0-2          mass code mc (0=a .. 7=h); boxel edge = 10 << mc ly
bits 3 ..         z boxel index (14-mc bits)
bit 17-mc ..      y boxel index (13-mc bits)
bit 30-2mc ..     x boxel index (14-mc bits)
bit 44-3mc ..     n2 = system number inside the boxel (3mc+11 bits)
\`\`\`

Decoding (same file):

\`\`\`text
mc = addr & 7
z  = (addr >> 3)          & ((1 << (14 - mc)) - 1)
y  = (addr >> (17 - mc))  & ((1 << (13 - mc)) - 1)
x  = (addr >> (30 - 2·mc))& ((1 << (14 - mc)) - 1)
n2 = (addr >> (44 - 3·mc))& ((1 << (3·mc + 11)) - 1)
\`\`\`

Worked checks included in that source: Sol \`SystemAddress(10477373803)\` → boxel origin (−65, −25, −25) ly; Colonia \`3238296097059\` → mc 3 (d), origin (−9585, −985, 19735), name body "RS-T d3-94". EDSM reports Sol \`id64\` 10477373803, matching.

Boxel minimum corner in game coordinates: \`origin = index · edge − (49985, 40985, 24105)\` (\`id64.rs\`, \`origin_ly\`). klightspeed's RegionMap decodes the same layout and notes the region of a boxel is evaluated at its 0/0/0 corner.

**Caveat:** hand-named systems (Sol, Shinrarta Dezhra, …) still have a \`SystemAddress\`, but name↔address conversion by procedural rules does not apply to them (Almanac wiki). Use the stored address and coordinates, not name parsing.

---

## 2. Signature UX & Visual Mechanics of the Galaxy Map

### 2.1 Reference grid plane, cursor, and vertical height stems

| Mechanic | Verified description | Source |
|---|---|---|
| Grid plane | "a coordinate plane called the grid plane … presented as a two-dimensional surface"; Sol is the origin | Frontier infobit — https://www.youtube.com/watch?v=WiPr9PuxLEQ |
| Plane orientation | "That grid lies in a plane parallel to the galactic plane." Visible "at most zoom levels except the most zoomed out." | Steam discussion, user "Brew", 2025-02-15 — https://steamcommunity.com/app/359320/discussions/0/523083364935234323/ |
| Scale markers | Zoomed fully in, smallest unnumbered squares = 1 ly; numbering every 10 ly; coarser levels 100, 1,000 and 10,000 ly. Numbers are repositioned as the map rotates so they are never upside down, and sit at the intersection right after the label. | Frontier infobit |
| Readout | Three numbers; centre = height; Sol = (0,0,0); positive height is above | Infobit; Steam "Brew" |
| Cursor reticle | "There is a blue circle in the middle where the camera is looking; that circle also lies on the grid plane." "a larger circle marking your cursor on the grid. When you move that circle, it sprouts arrows." | Steam "Brew"; r/EliteDangerous comment — https://www.reddit.com/r/EliteDangerous/comments/1fc2046/help_with_the_starmap/ |
| Vertical stems | "every star has a vertical line connecting the star to the grid. There is a small circle marking the spot on the grid underneath the star, where the line intersects the grid." | same Reddit comment |
| Stems are zoom/proximity dependent | "If zoomed in enough, systems near the plane have orthogonal lines drawn up or down to the plane. That helps you understand which side they're on and how far." | Steam "Brew" |
| Grid toggle | Display options (bottom of left column) → "Map Grid" | Reddit comment above |
| Footprint selection | "move your cursor-circle over a smaller star-circle. When you do, both the smaller circle and the star should light up." Also: selection "осуществляется наведением круглого маркера на карте на кружок-проекцию на плоскости карты, от которого идет прямая к звезде" (by moving the round marker onto the circle-projection on the map plane, from which a straight line goes to the star) | Reddit comment; Russian guide — https://www.elite-games.ru/elitedangerous/fly-g-map.shtml |

**Design reading:** the stems turn a flat screen into a readable 3D plot. The stem length encodes |height − plane height|, the stem direction encodes above vs below, and the footprint circle gives a second, larger, plane-aligned hit target that is easy to reach with a cursor constrained to the plane.

### 2.2 Camera rig and controls

In-game binding groups (https://steamsolo.com/guide/searchable-keybinding-list-elite-dangerous/):

- Galaxy Cam Pitch Up/Down, Yaw Left/Right
- Galaxy Cam Translate Y-Axis: Forward/Backward
- Galaxy Cam Translate X-Axis: Left/Right
- Galaxy Cam Translate Z-Axis: Up/Down
- Galaxy Cam Zoom In/Out
- Galaxy Cam Set Y-Axis To Z-Axis
- Galaxy Cam Select Current System

Mouse and keyboard model, as described by players:

| Action | Input | Source |
|---|---|---|
| Orbit (rotate around cursor circle) | Left-click drag: "Left click and drag rotates the camera around the blue circle on the grid plane where you are looking." | Steam "Brew" |
| Raise/lower the grid plane | Right-click drag: "moves the plane (and therefore the circle and your looking point) 'up' and 'down' (through the thickness of the galaxy)." Russian guide: holding right mouse shows "a vertical tunnel" and moving the mouse up/down moves vertically. | Steam "Brew"; https://www.elite-games.ru/elitedangerous/fly-g-map.shtml |
| Pan laterally on the plane | Left + right drag: "holds the grid plane at a fixed 'height' and moves the circle laterally through the grid." WASD does the same. | Steam "Brew" |
| Zoom | Mouse wheel; Z/X | Steam "Brew"; Steam "Sighman": "Roll middle mouse in and out to zoom. Hold right mouse and move around to rotate." |
| Keyboard equivalents | "WASD … move laterally; R/F … move the grid plane up and down, and T/G/Q/E … rotate your camera" | Steam "Brew" |
| Odyssey summary | "Hold right mouse and drag to turn and pan up and down; Hold mouse left click and drag to just to turn around; Scroll wheel to zoom in and out; Left click to select a body, then use the icons on the right to get more info and plot etc." | r/EliteDangerous, *Galaxy Map User Guide?* comments — https://www.reddit.com/r/EliteDangerous/comments/1cxmnu9/galaxy_map_user_guide/ |

Note the two right-drag descriptions differ (one says rotate, one says move the plane up/down). Both are player reports; the binding list and the majority of descriptions support right-drag = vertical plane shift and left-drag = orbit. Worth confirming in-game before copying bindings exactly.

**Search fly-to:** the Navigation/search field "will move the view to the most relevant result. The results can be cycled through by pressing enter again." Search checks star systems first, then other objects with the same name (e.g. stations). Sources: https://elite-dangerous.fandom.com/wiki/Galaxy_Map ; Russian guide above. EDAPGui's Odyssey automation notes the map can select a system "while the map is moving" to centre — https://github.com/SumZer0-git/EDAPGui/blob/main/EDGalaxyMap.py.

**Community analogue (EDDiscovery 3D map):** separates "Eye position" and "Lookat position"; left-drag rotates elevation/azimuth, right-drag translates on the XZ plane, left+right translates vertically, wheel zooms, left-click goes to the pointed object. It offers an "elite movement (Hold Y when translating X/Z)" mode. — https://github.com/EDDiscovery/EDDiscovery/wiki/4.-Map-3D-Panel

### 2.3 Map modes, filters and overlays

Horizons layout used Info / Navigation / View tabs; "By switching to the Map mode you can change each system to be color coded based upon their allegiance, population, economy type, etc. Trade routes can also be displayed in the Map mode" (Fandom Galaxy Map). Realistic is the default and "reflects the look of the stars (their color and size)"; it also shows one-jump connections (GamePressure — https://www.gamepressure.com/elitedangerous/galaxy-map/z7739d).

Odyssey layout: "Click an icon on the left to have different overviews of the galaxy" and right-side icons for info and plotting (Reddit *Galaxy Map User Guide?* comments). Odyssey moved the Horizons hover action bar: players note they "miss the hover function and the quick action small bar that was tied to the cursor … the rest of the functions are way to far on the right side", and that Odyssey split description and information into two panels — https://forums.frontier.co.uk/threads/revert-or-at-least-lessen-odysseys-changes-to-galaxy-map.605432/

Modes listed in the Feb 2025 guide *ELITE DANGEROUS – Exploration Guide – Part Five (Complete Galaxy Map Guide)* (Commander Exorcist, transcript) — https://www.youtube.com/watch?v=TrJMS-_03Eg :

| Mode | What it shows |
|---|---|
| Realistic | Default; stars "color accurate", brightness corresponding to size and intensity |
| Allegiance | Superpower allegiance |
| Government | Government category (Anarchy, etc.) |
| Economy | Prominent economy type |
| State | Current economic/social state (e.g. Civil War, Lockdown) |
| Security | Security level |
| Star class | Stellar class; explorers filter to scoopable O, B, A, F, G, K, M ("KGB FOAM"); "apply to current route" restricts plotted routes to selected classes |
| Services | Material traders, black markets, fleet carrier vendors, etc. |
| Cartographic data | Visited vs unvisited (formerly "visited and unvisited") |
| Trade data | Systems with trade data available |
| Commodity | Commodity availability and price trend vs galactic average |
| Powerplay | "current control areas for the various power play characters" |
| Thargoid War | War overlay (historical; Titans listed as destroyed) |
| Population | Population range |

Fandom's gallery lists current screenshots "GalaxyMap-Realistic_mode-2025", "GalaxyMap-Powerplay view-2026" and "GalaxyMap-Colonisation view icons" (Fandom Galaxy Map), confirming Realistic, Powerplay and Colonisation views.

**Powerplay scale (Powerplay 2.0):** Fortified systems "Project a 20 ly acquisition and support bubble"; Strongholds project "a 30 ly bubble" — https://newp.io/powerplay. (Legacy Powerplay used a 15 ly "Control Sphere" — https://powerplay.fandom.com/wiki/Control_Systems.) A Powerplay video transcript describes a "Strategic view" showing "the full area of influence" with lines between systems — https://www.youtube.com/watch?v=Cx7Pm-tJTtw (transcript excerpt from search index; video not downloaded).

**System Colonisation (Trailblazers) view:**

| Colour / icon | Meaning | Source |
|---|---|---|
| Grey | Unclaimed, worth scouting (not necessarily eligible) | https://newp.io/colonisation |
| Red, red X | Can't be colonised; many permit-locked | same |
| Yellow | Your colonies | same |
| Pink | Inhabited (another colony or pre-Trailblazers) | same |
| Icons | Invalid for colonisation; Unclaimed; Claimed (4-week primary-port timer); Inhabited; Inhabited with facility under construction; Your colony; Your colony with additional constructions possible; (from a base's colonisation UI) unclaimed but out of range; valid target | https://elite-dangerous.fandom.com/wiki/Icons_legend/Galaxy_map/System_Colonization |

Colonisation reach: unpopulated systems "within roughly 15 light-years of existing populated space" (range tuned up from 10 ly in beta) — https://edblackbox.com/guides/systems/galaxy-and-power-systems/system-colonization.html

**Spectral colours.** No official Frontier palette was found. ED3D-Galaxy-Map ships a community palette \`data/spectral-colors.json\`:

\`\`\`json
{"D":"9bb2fe","O":"98b4fe","B":"a0bfff","A":"d0dafe","F":"f5f3ff","G":"fef3ef",
 "K":"ffe4cf","M":"ffd1a3","R":"ffb36b","N":"ff8913","L":"f6392b","T":"aa2c51","Y":"5d347e",
 "HERBIG Ae/Be":"9fadb6","WR":"Ca594b,d3dceb","S":"cd6136","C":"cd6136"}
\`\`\`

Source: https://github.com/gbiobob/ED3D-Galaxy-Map/blob/master/data/spectral-colors.json — usable as a starting palette, labelled as community-derived.

**Map icons** (Fandom Galaxy Map legend): mission target, mission hand-in, stored ships, system bookmarked, bookmark inside system, starter-zone system. Short icon descriptions are available in-game under Display options.

### 2.4 Route plotting and jump-range lines

| Mechanic | Verified description | Source |
|---|---|---|
| One-jump reach lines | "The blue lines are the systems you can possibly jump to." They get dense near the core / with long jump range. | https://forums.frontier.co.uk/threads/blue-lines-connecting-systems-on-galaxy-map.433446/ |
| Hiding them | Unchecking the eco/fast route option clears the lines; the route type stays selected | same thread |
| Orange arcs | "the orange arcs show systems that you can reach in one jump from the star you have selected"; hovering a star (without centring) shows arcs around it. One participant disputed this. | https://forums.frontier.co.uk/threads/galaxy-map-orange-arches-above-stars.371529/ |
| Realistic mode connections | Shows connections "only if the ship is able to reach them via one jump" | GamePressure |
| Plotted route colour | Route "will be shown with an orange color"; start marked with a blue arrow, other points orange | GamePressure |
| Solid vs dashed | "The dashed lines mean that you don't have enough fuel to reach your destination." | Mobius PvE forum — https://elitepve.com/viewtopic.php?t=7636 |
| Solid / dotted + fuel marker | "The solid portion of the line is the distance you can travel with your current fuel … The dotted line represents the rest of your trip" | Commander Exorcist guide (above) |
| Fastest vs Economical | Economical uses less fuel; Navigation tab chooses Economical or Fastest and plans for cargo mass | Fandom Galaxy Map; GamePressure |
| Route limits | Economical: planner "will not exceed" 1,000 ly per plotted route, hops often 2–3 ly; Fastest: limit 20,000 ly, pushes FSD limits | Commander Exorcist guide (community figures) |
| FSD boost option | Projects a single boosted jump; white dwarf ×1.5, neutron ×4 | same |
| Plotting time | "route planning can take a while … may take a few minutes" for distant systems | Fandom Galaxy Map |
| Hold to plot (Odyssey) | Hold select / click to plot; EDAPGui sends \`UI_Select\` held 0.75 s to plot | Odyssey UI thread; EDAPGui |

**Fleet carriers.** "Fleet Carriers have a maximum jump range of 500LY per jump. Carriers can only plot one jump at a time" — https://pilotstradenetwork.com/guides/fleet-carrier-owner. Drake-Class Carrier: "500 ly (max)" — https://elite-dangerous.fandom.com/wiki/Jump_range. Plotting: Carrier Management → Navigation → Open Galaxy Map → search → "Set Carrier Destination" (PTN guide).

> **Not verified:** a drawn 500 ly radius sphere or ring around a fleet carrier on the Galaxy Map. A May 2024 Frontier Forums post instead *requests* "some kind of marker (like a ring around the FC) … showing the current maximum range of the Fleet Carrier", which suggests no such marker existed then — https://forums.frontier.co.uk/threads/fleet-carrier-navigation-there-must-be-an-easier-way.625766/ . Treat a carrier range ring as an AI-Relic design choice, not a reproduction of a confirmed game feature.

### 2.5 Bookmarks, search, and stepping Galaxy → System → Planet

- **Bookmarks** save a star system, astronomical body, station, surface port or megaship; visible on the Galaxy Map, and a bookmark inside a system shows above that location in the System Map. Limit 200 (raised from 100 in Odyssey Update 7); squadron bookmarks are green with a separate limit of 100. Sources: Fandom Galaxy Map.
- **Mission / bookmark routing:** a blue icon at top left plots to active missions, down to the station or body; routes can start from bookmarks. Source: Fandom Galaxy Map.
- **Galaxy → System Map:** "hovering over the desired system, and then selecting the System Map in the popup" (Horizons-era wording). If no data is available, "the System Map will fail to open"; data can be bought. Reddit: "When you are in gal map if you select a system there is a button to go to system map if you have the data". Sources: https://elite-dangerous.fandom.com/wiki/System_Map ; https://www.reddit.com/r/EliteDangerous/comments/ngy37q/how_do_you_go_into_a_systems_map_from_the_galaxy/
- **System Map modes:** default "Map" (simplified diagram) and "Orrery" (3D orbits, added in Beyond Chapter Four 3.3). Source: Fandom System Map.
- **System → Planetary Map:** "zoom in to landable planets and moons, and examine their surfaces"; "only available in the default 'Map' mode, and not the 'Orrery'"; "exited by zooming back out to the full System Map". Reddit: "select … and then zoom into the planet with your mouse wheel, or select the planet map icon". Sources: Fandom System Map; Reddit thread above.
- **Carrier → planet:** from the carrier galaxy map, select system → open System Map → click planet → "Set Carrier Destination". Source: https://forums.frontier.co.uk/threads/carrier-jumps-to-colonisation-system.634405/ (search excerpt).

So the game's tier chain is **Galaxy Map → System Map → Planetary Map**, with zoom-out stepping back up from the planetary level. Odyssey exposes the step-in as right-rail icons after selecting a system rather than the old cursor-attached hover bar.

---

## 3. Community Map Implementations & WebGL Techniques

### 3.1 What each community map actually is

| Project | Technology | Relevant techniques | Source |
|---|---|---|---|
| ED3D-Galaxy-Map (gbiobob) | Three.js r75 + jQuery, WebGL | Systems as one \`THREE.Points\` cloud with additive blending, \`depthWrite: false\`, sprite texture; per-point vertex colours by category; Milky Way backdrop as a volumetric particle cloud "Generated from a volumetric particle cloud from an ingame screenshot (a kind of heightmap)" plus a 104,000-unit additive textured plane; three grid scales (100, 1,000, 10,000); grid coordinate text; Tween.js camera fly-to; \`Raycaster\` picking of points; \`OrbitControls\` with damping; perspective camera near 1 / far 200,000; negates Z | https://github.com/gbiobob/ED3D-Galaxy-Map (README, \`js/ed3dmap.js\`, \`js/components/*.js\`) |
| EDDiscovery 3D Map | OpenGL desktop | Eye/look-at camera; loads DB stars only when look-at distance < 400 ly; "Stars are loaded on 100 ly cubes"; discards oldest loaded stars past a display limit; toggles for galaxy image, dynamic grid, background star field, nav route, bookmarks; perspective or orthographic | https://github.com/EDDiscovery/EDDiscovery/wiki/4.-Map-3D-Panel |
| EDAstro interactive map | **Leaflet 1.9.4** (2D tiled map) | Tile layers (heatmap, sectors, regions, galaxy+regions); custom markers API | https://edastro.com/galmap (page HTML loads \`leaflet@1.9.4\`); layers listed at https://forums.frontier.co.uk/threads/edastro-com-elite-dangerous-astrometrics.444898/page-2 |
| Spansh | Route plotters (galaxy, neutron, fleet carrier) | Not verified as a WebGL renderer; the "EP22 Spansh Database and 3D Map" video concerns loading Spansh data into EDDiscovery's 3D map | https://www.spansh.co.uk/fleet-carrier ; https://www.youtube.com/watch?v=ki8ECcmEkn4 |
| patrickrb/elite-dangerous-galaxy-map | Described as "Interactive 3D Webgl Galaxy Map … built with Nextjs and Three.js" | Repository tree also contains an older Angular client with a 31 MB \`systems.json\`; implementation not inspected in depth | https://github.com/patrickrb/elite-dangerous-galaxy-map |

### 3.2 Three.js facts relevant to a galaxy map (version 0.176, the version AI-Relic uses)

- **Points picking threshold.** \`Raycaster.params.Points.threshold\` defaults to **1** world unit; the bounding sphere is padded by the threshold and each point is tested against a local threshold. Source: three.js 0.176 \`src/core/Raycaster.js\`, \`src/objects/Points.js\` — https://unpkg.com/three@0.176.0/src/core/Raycaster.js . A Three.js forum answer notes point/line raycasts are proximity tests, and suggests instanced plane meshes when more precise picking is needed — https://discourse.threejs.org/t/how-raycaster-threshold-works/34961
- **Size attenuation.** The points shader scales \`gl_PointSize\` by \`scale / -mvPosition.z\` for perspective cameras — https://unpkg.com/three@0.176.0/src/renderers/shaders/ShaderLib/points.glsl.js
- **Depth precision at large scale.** GPU positions are 32-bit floats; "At 100 km from the origin a float has only about 1 cm of resolution". Remedies: floating origin, local tiles positioned relative to the camera, sensible units; for huge near/far ranges use \`logarithmicDepthBuffer\` or reversed depth. Log depth "writes depth in the fragment shader, which disables early depth testing". Source: https://threejsresources.com/guides/depth-precision
- **BVH acceleration.** three-mesh-bvh accelerates raycasting and spatial queries and lists point-cloud and line intersection examples — https://github.com/gkjohnson/three-mesh-bvh

### 3.3 AI-Relic today (read-only inspection, 2026-12-28)

| Item | Observation |
|---|---|
| Three.js | \`three\` ^0.176.0, \`@types/three\` ^0.176.0 (\`package.json\`) |
| Persistent renderer | \`Cartographic3DView.tsx\` has \`ensureRenderer\` ("Plan 38: create the persistent renderer lazily; reused by every scene rebuild"), created with \`antialias: true\`, \`logarithmicDepthBuffer: true\`, \`powerPreference: "high-performance"\`, pixel ratio capped at 2; \`SystemSwitchOverlay\` is mounted |
| Camera | Perspective + orthographic cameras, \`OrbitControls\` with damping 0.08 |
| Grid & cursor | Zoom-adaptive polar + cartesian grid shader (\`createAdaptiveGridMesh\`), \`showGrid\` / \`gridOpacity\` in the store; "Elite-style camera focus / pan cursor tied directly to OrbitControls target" (\`cameraCursorGroup\`) |
| Floating origin | \`floatingOriginFloat32\` helpers and anchor rebasing for true 1:1 scale |
| Coordinates | \`ManagedSystem.starPosLy\`, \`SystemSnapshot.starPosLy\`, \`DynamicSystemProbeResult.coordsLy\`, \`YtecTerritorySystem.{x,y,z}\` (\`src/lib/types.ts\`) |
| Existing galactic view | \`GalacticRegionsPanel.tsx\`: 2D SVG projection with XZ / XY plane toggle, zoom and pan |
| Planetary view | \`PlanetaryMapView.tsx\` imports Three.js and has a globe canvas; \`Orrery2DView.tsx\` is SVG |
| Not found | No \`InstancedMesh\`, \`three-mesh-bvh\`, or postprocessing imports in \`src\` |

---

## 4. Recommendations for Plan 39 (proposal, not implemented)

These are design recommendations derived from the verified mechanics above and the current code. None has been built or benchmarked.

### 4.1 Data and coordinates
1. Use \`starPosLy\` in journal order. Convert to scene space with \`(x, y, −z)\` as in §1.2. Keep all layout math in JS doubles; convert to Float32 only after subtracting a local origin (the existing floating-origin helpers).
2. Optionally compute each system's sector/boxel key from coordinates (origin offset 49,985 / 40,985 / 24,105; 1,280 ly sectors) for grouping, labels, or backdrop bucketing. Do not derive positions from names.

### 4.2 Scene tiers on the persistent canvas
| Tier | Content | Technique |
|---|---|---|
| Galaxy | All managed/colonised systems as prominent markers; optional faint backdrop | One \`THREE.Points\` (or instanced quads) with additive glow sprites and per-vertex colour; backdrop as a low-opacity additive Milky Way texture plane and/or sparse dust points, following ED3D's approach |
| System | Existing \`Cartographic3DView\` bodies, orbits, grid, cursor | Already built; keep |
| Planet | Existing \`PlanetaryMapView\` globe | Already built; keep |

Keep one renderer (Plan 38's persistent canvas) and swap tier content as scene graphs, so tier changes never recreate the WebGL context.

### 4.3 Grid plane and stems (the core Elite feel)
1. Reuse the adaptive grid shader as the galactic grid plane, lying in the galactic (x–z) plane, with decade scale steps (1 / 10 / 100 / 1,000 / 10,000 ly) and labels that stay upright.
2. Draw the cursor reticle on the plane at the controls target; show direction arrows while it moves.
3. Draw vertical stems as a single \`LineSegments\` buffer: for each visible system, from \`(x, planeY, −z)\` to \`(x, y, −z)\`. Add footprint circles as instanced quads/rings on the plane. Fade stems by camera distance and by |height − planeY| so they appear only when zoomed in, matching the game's "if zoomed in enough" behaviour.
4. Picking: test the pointer ray against stars **and** their footprint circles on the plane; highlight both when either is hit. With ~139 systems, a linear screen-space nearest-point test is sufficient; add a spatial index only if backdrop stars reach tens of thousands.

### 4.4 Camera rig
1. Orbit: rotate around the plane cursor (left-drag).
2. Lateral pan: move the target within the plane (WASD or both-button drag).
3. Vertical shift: move plane, cursor and target together along Y (right-drag or R/F), keeping lateral position.
4. Zoom: wheel with damping; scale pan speed with camera distance.
5. Fly-to: tween camera position and target together (ED3D tweens both), then settle; reuse Plan 38's overlay language for tier transitions.

### 4.5 Tier stepping
1. Breadcrumb: **Galaxy › System › Planet**, always visible.
2. Galaxy → System: click/select a managed system, then an explicit "Open System Map" action or double-click; animate the camera toward the system while cross-fading galaxy layers out and system bodies in.
3. System → Planet: select a landable body → "Open Planetary Map"; zoom-out or Escape steps back up one tier, mirroring the game's planetary-map exit.
4. Guard transitions with the existing monotonic switch sequence so stale loads cannot land on the wrong tier.

### 4.6 Overlays worth offering at galaxy scale
- Colour modes for AI-Relic's own data: colony completion, hauling deficits, carrier location, controlling faction/region — analogous to the game's Map modes.
- Colonisation-style status colouring (own colony / inhabited / unclaimed) using AI-Relic's managed-system status.
- Optional reach rings (e.g. 15 ly colonisation reach, 20/30 ly Powerplay bubbles, 500 ly carrier jump) drawn as circles on the grid plane. Label them as AI-Relic overlays; a carrier ring is not a confirmed in-game feature (§2.4).
- Route lines for planned hauling legs, with solid vs dashed meaning reserved for "reachable with current resources" vs "not", matching the game's fuel convention.

### 4.7 Performance guardrails (RTX 3070 / 16 GB)
- Prefer \`Points\`/instancing and one draw call per layer; avoid per-star meshes and per-star DOM labels (use a pooled label layer, as the 3D view already does).
- Keep \`logarithmicDepthBuffer\` (already on) but remember its fill-rate cost; the galaxy tier's depth range is modest (tens of thousands of ly), so test whether tuned near/far is enough.
- Stream backdrop stars by cube only when zoomed in, following EDDiscovery's 100 ly cubes / 400 ly threshold idea, and cap counts.
- Measure frame time on the target display before adding bloom; additive sprites already give glow cheaply.

---

## 5. Open Questions & Unverified Items

1. Exact right-mouse behaviour (rotate vs vertical shift) differs between player reports; confirm in-game.
2. Whether stems are drawn for all stars or only those near the plane, and the exact zoom threshold, is described only qualitatively ("if zoomed in enough", "systems near the plane").
3. A fleet carrier 500 ly range sphere/ring on the Galaxy Map is **not verified** and appears to have been a requested feature in 2024.
4. Official Frontier spectral colour values were not found; the ED3D palette is community-derived.
5. Frontier's ESS "Galaxy Map" infobit PDF (https://forums.frontier.co.uk/attachments/ess_ib_galaxy_map_v2-pdf.106449) could not be downloaded (empty response); its search excerpt agrees with the controls above ("WASD … stuck to the grid for now. In order to move up and dow[n]…").
6. Spansh's own 3D viewer technology was not verified.

---

## 6. Source List

**Coordinates & spatial hierarchy**
- EDSM API, Sol: https://www.edsm.net/api-v1/system?systemName=Sol&showCoordinates=1&showId=1
- EDSM API, Sagittarius A*: https://www.edsm.net/api-v1/system?systemName=Sagittarius%20A*&showCoordinates=1&showId=1
- EDSM API Systems v1 docs: https://www.edsm.net/api-v1
- Frontier Player Journal Manual v37: https://hosting.zaonce.net/community/journal/v37/Journal_Manual_v37.pdf
- Almanac-Core wiki, Systems and regions: https://github-wiki-see.page/m/Elite-Dangerous-Almanac/Almanac-Core/wiki/DotNet.Document.Systems-and-regions
- r/EliteDangerous, x,y,z coordinates in the galaxy map: https://www.reddit.com/r/EliteDangerous/comments/18mpxss/xyz_coordinates_in_the_galaxy_map/
- Fandom, Sagittarius A*: https://elite-dangerous.fandom.com/wiki/Sagittarius_A*
- Fandom, Stellar Forge: https://elite-dangerous.fandom.com/wiki/Stellar_Forge
- Marx's guide to boxels / subsectors: https://forums.frontier.co.uk/threads/marxs-guide-to-boxels-subsectors.618286/
- What is a subsector?: https://forums.frontier.co.uk/threads/what-is-a-subsector.632078/
- ed-stellarforge id64.rs: https://github.com/19h/ed-stellarforge/blob/master/edgalaxy/src/id64.rs
- klightspeed EliteDangerousRegionMap: https://github.com/klightspeed/EliteDangerousRegionMap/blob/master/RegionMap.py

**Galaxy Map UX**
- Fandom, Galaxy Map: https://elite-dangerous.fandom.com/wiki/Galaxy_Map
- Fandom, System Map: https://elite-dangerous.fandom.com/wiki/System_Map
- Fandom, Galaxy map icons: https://elite-dangerous.fandom.com/wiki/Icons_legend/Galaxy_map
- Fandom, System Colonisation icons: https://elite-dangerous.fandom.com/wiki/Icons_legend/Galaxy_map/System_Colonization
- Fandom, Jump range: https://elite-dangerous.fandom.com/wiki/Jump_range
- Frontier infobit, Grid Plane and Coordinate System: https://www.youtube.com/watch?v=WiPr9PuxLEQ
- Commander Exorcist, Complete Galaxy Map Guide: https://www.youtube.com/watch?v=TrJMS-_03Eg
- Steam discussion, Navigating the galaxy map: https://steamcommunity.com/app/359320/discussions/0/523083364935234323/
- r/EliteDangerous, Help with the starmap: https://www.reddit.com/r/EliteDangerous/comments/1fc2046/help_with_the_starmap/
- r/EliteDangerous, Galaxy Map User Guide?: https://www.reddit.com/r/EliteDangerous/comments/1cxmnu9/galaxy_map_user_guide/
- r/EliteDangerous, system map from galaxy map: https://www.reddit.com/r/EliteDangerous/comments/ngy37q/how_do_you_go_into_a_systems_map_from_the_galaxy/
- Russian Galaxy Map guide: https://www.elite-games.ru/elitedangerous/fly-g-map.shtml
- Keybinding list: https://steamsolo.com/guide/searchable-keybinding-list-elite-dangerous/
- GamePressure, Galaxy Map: https://www.gamepressure.com/elitedangerous/galaxy-map/z7739d
- IGN, Maps: https://www.ign.com/wikis/elite-dangerous/Maps
- Blue lines thread: https://forums.frontier.co.uk/threads/blue-lines-connecting-systems-on-galaxy-map.433446/
- Orange arches thread: https://forums.frontier.co.uk/threads/galaxy-map-orange-arches-above-stars.371529/
- Dashed lines (Mobius): https://elitepve.com/viewtopic.php?t=7636
- Odyssey galaxy map UI thread: https://forums.frontier.co.uk/threads/revert-or-at-least-lessen-odysseys-changes-to-galaxy-map.605432/
- EDAPGui EDGalaxyMap.py: https://github.com/SumZer0-git/EDAPGui/blob/main/EDGalaxyMap.py
- NEWP Colonisation: https://newp.io/colonisation
- E:D Black Box, System Colonisation: https://edblackbox.com/guides/systems/galaxy-and-power-systems/system-colonization.html
- Frontier, System Colonisation Guide: https://www.elitedangerous.com/en-US/news/system-colonisation-guide
- NEWP Powerplay: https://newp.io/powerplay
- Powerplay wiki, Control Systems: https://powerplay.fandom.com/wiki/Control_Systems
- PTN Fleet Carrier Owner's Guide: https://pilotstradenetwork.com/guides/fleet-carrier-owner
- Fleet carrier navigation thread: https://forums.frontier.co.uk/threads/fleet-carrier-navigation-there-must-be-an-easier-way.625766/

**Community maps & WebGL**
- ED3D-Galaxy-Map: https://github.com/gbiobob/ED3D-Galaxy-Map
- EDDiscovery 3D Map panel: https://github.com/EDDiscovery/EDDiscovery/wiki/4.-Map-3D-Panel
- EDAstro interactive map: https://edastro.com/galmap
- patrickrb elite-dangerous-galaxy-map: https://github.com/patrickrb/elite-dangerous-galaxy-map
- three.js 0.176 Raycaster: https://unpkg.com/three@0.176.0/src/core/Raycaster.js
- three.js 0.176 Points: https://unpkg.com/three@0.176.0/src/objects/Points.js
- three.js points shader: https://unpkg.com/three@0.176.0/src/renderers/shaders/ShaderLib/points.glsl.js
- three-mesh-bvh: https://github.com/gkjohnson/three-mesh-bvh
- Three.js depth precision guide: https://threejsresources.com/guides/depth-precision
- Three.js forum, raycaster threshold: https://discourse.threejs.org/t/how-raycaster-threshold-works/34961

**AI-Relic local files inspected (read-only)**
- \`plans/research/README.md\`, \`plans/research/elite-dangerous/elite-data-tendrils-and-research-gaps.md\` (style)
- \`plans/completed/38-3d-map-system-switch-transition.md\`
- \`src/components/map3d/Cartographic3DView.tsx\`, \`src/components/status/GalacticRegionsPanel.tsx\`, \`src/components/planetary/PlanetaryMapView.tsx\`, \`src/components/orrery2d/Orrery2DView.tsx\`, \`src/lib/types.ts\`, \`package.json\`
