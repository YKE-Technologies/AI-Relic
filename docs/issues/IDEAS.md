- [x] Gravitational Influence View on 3D Map to see where Gravity influences Supercruise travel times. Also curious about whether or not the mass of the system could contribute to anomalies in where gravitational fields cross (think LaGrange points)
- [x] 2D Map & 3D Map should both show constructions as well. Orbitals & Planetary. 
- [x] Planetary Map which displays where the player is located in the view would be amazing for planning construction locations. This is feasible due to journal files containing specific coordinate information when near a planetary body.

- [x] Cost Calculator for Names. 5000 ARX per Rename. The rename opportunity becomes permanent, per construction, so it's a one-time charge of 5k ARX per site rename. Not sure where exactly this should live.

- Nadir should have a Voice. ElevenLabs or locally hosted equivalent.
- Nadir should have their own account within the user-profile system which enables customization of their own profile and interactions within forums. 
- Admin & Moderator system, or some form of tiered hierarchy for administration privileges, specifically as it pertains to customizing Nadir's profile (where the idea emerged from.)
- Further work on Nadir; Specifically examining it's RAG system, and gaining an intimate understanding of our goals prior to execution, such that once training begins we aren't bottlenecked by lack of direction or focus.  Requires discussion. Chats should feed into training as we've sorta already got the ball rolling in this direction with the flagging system.

- [x] Awareness of BGS States, the types of states, and visualization of these states within the app, specifically the system map & faction tab. When conflicts occur, it's important to coordinate with others, keeping track of the number of conflict zones where victories occurred. 

- Awareness of the Mission Tab, tracking missions over time. Helps gauge where the BGS is going, and what mission opportunities exist in system.

- [x] The Commodities registry doesn't need favorites necessarily, but I suppose that's neat to keep separated; per-user commodity favorites. Sorta establishes the possibility of delivering gifts for people as it would be known amongst the social tab. 

- [x] Color Coded planets & stars within the 3D View based on their type. This mainly applies to planets.
- [x] Visual Improvements for zoomed in views within the 3D map. Currently the player icon, when selected, has a strange ring around it which clips into other neighboring planets. It also appears to be low resolution, where the vertices of the selection ring are visible. Quality of Life.

- [x] Dedicated Materials / Mining tab for intimate study of planetary materials, mining planning in-system, history of collected materials, etc. Requires discussion.

- [x] Full Audit of Journal Files to ensure we're fully utilizing them within the app; checking to see if there is a variable or unknown statistic that would benefit the app.

- Galnet View in App. Automatically Ingests as new Galnets are created. 
- Community Goals in App. Distances from HIP 88323 and the associated CG System.
- Tourist Beacons in app. Automatically ingests as new Tourist Beacons are discovered in-game.
- Display Other POIs (Persistent versus Dynamic) and collect totals for Dynamic, so that a chart over time could be created, gaining better understanding of Dynamic POIs. Further distinction between Planetary POI and Signal Sources (Orbital POI, unofficial term)
- Expanding Economy tracking; Costs over time, specifically with Markets. A Market-view where Bought & Sold commodities are displayed as it exists in-game, relative to the specific station the player is visiting or checking out within the app.

- [x] In-game, systems sometimes have descriptions associated with them. For the sake of roleplay it would be neat to have this somewhere in the app. There isnt a good place for it from what I can tell. How could the systems identity be developed? 

- [x] Refactoring the Planning Tab. Right now, it's extremely difficult to use, due to how it's structured visually. For starters, active ship hold doesn't really need to be in the planning tab at all, this being one of multiple examples. Whether or not the user is docked anywhere is also irrelevant for planning.  

- [x] Wider range of supported resolutions, and consideration of zoom-level (%) within Windows. The app is noticeably difficult to view on my second monitor, which is significantly smaller since it's a drawing tablet. 
- [x] Removal of the Thermal Gradient in the navbar as it doesn't really serve a purpose. 

- [x] Carrier Category Roles & Trailblazers Backfill Reserve (Par-Level Warehouse): Assign Fleet/Squadron Carriers to specific ED commodity categories (Metals, Industrial Materials, Chemicals, Technology, Machinery, etc., with economy presets like Refinery), set editable per-commodity Par reserve targets (25k/60k presets) even when 0 depots are active, and track live backfill restock deficits + active depot rotation.
- Unified F10 Screenshot -> Comms Sharing: Extend the existing read-only ED screenshot watcher to attach live HIP 88323 telemetry (body, ship, Galactic UTC 3312) to recent F10 captures for one-click WebP sharing in Comms (keeping video recording in OBS Replay Buffer rather than inside AI-Relic).
- Ambient Background Music System: Optional local soundtrack/playlist player integrated with the soundpacks directory (`music/` folder for `.ogg`/`.mp3`/`.wav` tracks), smooth crossfades, independent music volume/mute controls, and optional auto-duck or auto-pause when Elite Dangerous is focused.
- Per-User Credits Tracking & Squadron Bank Ledger (Economy Tab): Track personal credits balance and cashflow over time from ED journals (`LoadGame.Credits`, `MarketBuy`/`MarketSell`, `MissionCompleted`, `CarrierBankTransfer`), Carrier bank balance from `CarrierStats.Finance`, plus a manual ledger fallback for Squadron Bank where Frontier journal events are sparse.