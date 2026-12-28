---
title: "Elite Dangerous Journal Event Audit & Feature Ideas: What AI-Relic Parses vs. What Dylan's Journals Actually Contain"
identity: Grok
tags: [research, grok, journals, journal-events, companion-json, audit, feature-ideas, trailblazers, colonization, bgs, fleet-carrier, exploration, exobiology, mining, engineering, odyssey, squadron]
related_plans:
  - "[[41-global-npc-encounter-registry]]"
  - "[[39-galactic-map-and-multi-scale-navigation]]"
  - "[[19-hip-88536-multi-system-switching-and-journal-intake]]"
  - "[[26-nadir-live-flight-context]]"
updated: 2026-12-28
---

# Elite Dangerous Journal Event Audit & Feature Ideas

> **Identity:** Grok
> **Feeds:** Future backlog plans for journal-driven features, alongside [[41-global-npc-encounter-registry]] (which already covers `ShipTargeted`)
> **Question:** Which Elite Dangerous journal events and companion JSON files does AI-Relic parse today, which ones actually appear in Dylan's live journals, and which untapped ones carry enough signal to justify new features?
> **Verification:** Read-only audit on WS01, 2026-12-28. Journal code was copied off WS01 and inspected on the box. Two single-threaded Python passes streamed every `Journal.*.log` line by line (about 35 MB total) while Dylan was flying. Nothing in Saved Games, the app source, or git was modified. Temporary scripts and outputs went to `%LOCALAPPDATA%\Temp` on WS01.

---

## 1. Summary Counts

| Metric | Value |
|---|---|
| Journal files scanned (`Journal.*.log`) | **37** (35,328,493 bytes) |
| Journal lines / events parsed | **25,966** (0 malformed lines) |
| Journal time span | 2026-12-12 03:12 ET → 2026-12-28 02:23 ET |
| Game versions in `Fileheader` | 4.5.0.0 (10), 4.5.0.1 (5), 4.5.0.2 (22), all Odyssey |
| **Unique event types observed** | **134** |
| Event types AI-Relic's parser handles | 41 defined in `apply_journal_event`; **36 observed** in Dylan's journals |
| Handled types defined but not seen in these journals | 5: `CarrierBankTransfer`, `CarrierJump`, `CargoTransfer`, `AsteroidCracked`, `FSSBodySignals` |
| **Event types observed but ignored** (fall to `_ => {}`) | **98** |
| Event lines belonging to handled types / ignored types | 13,152 / 12,814 |
| Companion JSON files present in Saved Games | **9**: `Status`, `Cargo`, `Market`, `NavRoute`, `ModulesInfo`, `Outfitting`, `Shipyard`, `Backpack`, `ShipLocker` |
| Companion JSON files AI-Relic reads | **3**: `Status.json`, `Cargo.json`, `Market.json` |
| Companion JSON files ignored | **6**: `NavRoute.json`, `ModulesInfo.json`, `Outfitting.json`, `Shipyard.json`, `Backpack.json`, `ShipLocker.json` |
| `FCMaterials.json` | Not present in the folder at audit time |

### 1.1 What AI-Relic parses today

Source: `src-tauri/src/journal/` (`parser.rs`, `mod.rs`, `status.rs`, `docked_market.rs`, `ship_voice.rs`, `screenshots.rs`). No other Rust file under `src-tauri/src` reads journal events or companion JSON files.

| `apply_journal_event` arm | Count in journals | What is kept |
|---|---|---|
| `ColonisationConstructionDepot` | 3,753 | Depot progress and per-commodity required/provided amounts |
| `FSSSignalDiscovered` | 3,065 | Signals in managed systems only (stations, installations, carriers, etc.) |
| `ShipLocker` | 1,356 | Items, Components, Data (Consumables skipped) |
| `Cargo` | 652 | Cargo inventory snapshot |
| `SupercruiseExit` | 398 | Current body; binds pending destination drop |
| `DockingRequested` | 332 | Station rename sync by MarketID; ship voice |
| `DockingGranted` | 330 | Station rename sync by MarketID; ship voice |
| `Undocked` | 329 | Docked state cleared; station rename sync |
| `Docked` | 326 | Docked station, permanent stations and construction depots in managed systems |
| `Scan` | 322 | Body astrometry, rings, materials, atmosphere |
| `SupercruiseEntry` | 309 | Clears pending drop |
| `MarketBuy` | 254 | Finance ledger |
| `SupercruiseDestinationDrop` | 235 | Pending drop target |
| `ApproachBody` | 230 | Current body |
| `FSDJump` | 212 | Pilot location; BGS factions and conflicts for managed systems (Powerplay fields dropped) |
| `ColonisationContribution` | 138 | Contribution amounts per depot |
| `SAASignalsFound` | 124 | Body signals / genuses in managed systems |
| `MiningRefined` | 115 | Mining ledger |
| `ApproachSettlement` | 110 | Settlement metadata |
| `CarrierLocation` | 66 | Carrier location |
| `Materials` | 64 | Raw / manufactured / encoded inventory |
| `Commander` | 64 | Commander name |
| `LoadGame` | 64 | Commander, credits balance snapshot, current ship name/ident |
| `MaterialCollected` | 64 | Materials collected |
| `Location` | 63 | Pilot location and docked station; BGS for managed systems |
| `MissionCompleted` | 57 | Reward only, into finance ledger (FactionEffects dropped) |
| `SAAScanComplete` | 27 | Body mapped |
| `MarketSell` | 18 | Finance ledger |
| `ScanOrganic` | 16 | Species name as exploration event (variant, scan type dropped) |
| `Touchdown` | 15 | Surface position; ship voice |
| `Liftoff` | 15 | Surface state |
| `CarrierStats` | 13 | Carrier finance, space usage, stats |
| `ProspectedAsteroid` | 10 | Prospected asteroid materials |
| `DockSRV` | 3 | SRV state |
| `RedeemVoucher` | 2 | Finance ledger |
| `LaunchSRV` | 1 | SRV state |
| `CarrierJump` | 0 | Carrier location (none in these journals) |
| `CarrierBankTransfer` | 0 | Finance ledger and carrier balance (none in these journals) |
| `CargoTransfer` | 0 | Carrier cargo transfers (none in these journals) |
| `AsteroidCracked` | 0 | Mining ledger (none in these journals) |
| `FSSBodySignals` | 0 | Body signals in managed systems (none in these journals) |

| **Total handled types** | | 36 observed + 5 defined-but-unseen |

Companion and side paths:
- **`Status.json`**: `Flags`/`Flags2` (docked, landed, gear, scoop, supercruise, mass lock, FSD charging/cooldown, overheating, lat/long, on foot, glide), `Fuel.FuelMain`/`FuelReservoir` (SCO burn detection), `Latitude`/`Longitude`/`Altitude`/`Heading`/`BodyName`/`PlanetRadius`, and `Destination` (managed colonies only). **Not read:** `Pips`, `FireGroup`, `GuiFocus`, `LegalState`, `Balance`, `Cargo`, and most other flag bits (shields, hardpoints, lights, silent running, analysis mode, night vision, and so on).
- **`Cargo.json`** and **`Market.json`**: read and cached (Market snapshots per `MarketID`).
- **Watcher** (`mod.rs`): reacts to `Journal.*.log`, `Cargo.json`, `Market.json`, and `Status.json` only. Changes to the other six companion files do not trigger anything.
- **Ship voice** (`ship_voice.rs`): `DockingRequested`, `DockingGranted`, `Docked`, `Undocked`, `Touchdown`, `ColonisationContribution`, `CargoTransfer`.
- **Screenshots** (`screenshots.rs`): watches the Pictures folder for image files. It does not read the journal `Screenshot` event, which carries `System`, `Body`, `Latitude`, `Longitude`.

Partial handling worth knowing:
- `MissionCompleted` keeps only `Reward` for the finance ledger. Its `FactionEffects` (per-faction influence `+`/`++`/`+++` per `SystemAddress`, state and reputation trends) are dropped, and all 57 completions carry `FactionEffects`.
- `ShipLocker` (event) stores `Items`, `Components`, `Data` but not `Consumables`.
- `ScanOrganic` records the species name only; `Variant`, `ScanType` (Log/Sample/Analyse), `WasLogged`, and body are dropped.
- `FSDJump`/`Location` store BGS factions and `Conflicts` for managed systems, but the Powerplay fields (`Powers`, `PowerplayState`, `ControllingPower`, control/reinforcement/undermining progress) are dropped. 22 `FSDJump` and 2 `Location` lines carry `Powers`.
- `FSSSignalDiscovered`, `SAASignalsFound`, and `FSSBodySignals` are only applied inside managed systems.

### 1.2 Companion JSON files

| File | Size at audit | AI-Relic | Contents observed |
|---|---|---|---|
| `Status.json` | 486 B | **Read** | Flags, Flags2, Pips `[2,8,2]`, FireGroup, GuiFocus, Fuel, Cargo, LegalState `Clean`, Lat/Lon/Heading/Altitude, BodyName, PlanetRadius, Balance `145,988,673`, Destination (`Gutsalo Habitat`) |
| `Cargo.json` | 104 B | **Read** | Vessel, Count, Inventory |
| `Market.json` | 130,519 B | **Read** | 368 items: BuyPrice, SellPrice, Demand, Stock, brackets, MeanPrice, Producer/Consumer, Rare, IllegalElsewhere |
| `NavRoute.json` | 80 B | Ignored | `Route[]` of plotted hops (StarSystem, SystemAddress, StarPos, StarClass). Empty at audit time (`NavRouteClear`) |
| `ModulesInfo.json` | 3,159 B | Ignored | 33 modules: Slot, Item, Power, Priority |
| `Outfitting.json` | 47,920 B | Ignored | 585 items for sale at the last outfitting station: Name, BuyPrice, id; MarketID, StationName, StarSystem |
| `Shipyard.json` | 1,804 B | Ignored | 18 ships for sale: ShipType, ShipPrice; MarketID, StationName, StarSystem, AllowCobraMkIV |
| `Backpack.json` | 142 B | Ignored | Items, Components, Consumables, Data (on-foot backpack) |
| `ShipLocker.json` | 2,456 B | Ignored | Items 4, Components 11, Consumables 6, Data 6 (ship locker, incl. consumables) |
| `FCMaterials.json` | — | Ignored | Not present |

---

## 2. Untapped Events & Companion JSONs

All 98 observed event types that AI-Relic ignores, sorted by count, plus the 6 ignored companion files.

### 2.1 Ignored companion JSON files

| File | Present | Key fields available | Why it matters |
|---|---|---|---|
| `NavRoute.json` | Yes | `Route[]`: StarSystem, SystemAddress, StarPos, StarClass | Full plotted route with 3D coordinates, which suits the Plan 39 galactic map |
| `ModulesInfo.json` | Yes | `Modules[]`: Slot, Item, Power, Priority | Power draw and priority per slot, updated when modules are toggled |
| `Outfitting.json` | Yes | `Items[]`: Name, BuyPrice; station + system | What each visited station sells, for outfitting lookups |
| `Shipyard.json` | Yes | `PriceList[]`: ShipType, ShipPrice; station + system | Which stations sell which hulls |
| `Backpack.json` | Yes | Items, Components, Consumables, Data | On-foot inventory |
| `ShipLocker.json` | Yes | Items, Components, Consumables, Data | Locker snapshot including consumables the `ShipLocker` event handler skips |
| `FCMaterials.json` | No | — | Carrier commodity inventory; would appear if written by the game |

### 2.2 Ignored journal events (98)

| Event | Count | Domain | Key fields available | Notes |
|---|---|---|---|---|
| `Music` | 3,536 | Ambient / UI | `MusicTrack` | Low signal; UI-state proxy only (e.g. `GalaxyMap` 165, `SystemAndSurfaceScanner` 96). |
| `ReceiveText` | 2,820 | Comms / social | `Channel`, `From`, `From_Localised`, `Message`, `Message_Localised` | 2,812 on `npc` channel (station, police, authority scans); 7 wing, 3 player, 1 starsystem. NPC lines are optional enrichment in Plan 41. |
| `NpcCrewPaidWage` | 1,102 | Crew | `Amount`, `NpcCrewId`, `NpcCrewName` |  |
| `ReservoirReplenished` | 793 | Flight / fuel / cockpit | `FuelMain`, `FuelReservoir` |  |
| `Friends` | 566 | Comms / social | `Name`, `Status` | 37 distinct commander names with Online/Offline/etc. |
| `StartJump` | 523 | Flight / route | `JumpType`, `StarClass`, `StarSystem`, `SystemAddress`, `Taxi` |  |
| `RefuelAll` | 324 | Flight / fuel / cockpit | `Amount`, `Cost` |  |
| `FSDTarget` | 263 | Flight / route | `Name`, `RemainingJumpsInRoute`, `StarClass`, `SystemAddress` |  |
| `Market` | 202 | Trade / markets | `MarketID`, `StarSystem`, `StationName`, `StationType` |  |
| `Scanned` | 154 | Combat / crime / legal | `ScanType` | 138 Cargo scans, 16 Unknown. |
| `DockingDenied` | 143 | Docking | `MarketID`, `Reason`, `StationName`, `StationType` | 133 Distance, 7 Offences, 2 NoSpace, 1 Hostile. |
| `ShipTargeted` | 140 | Combat / NPC (Plan 41) | `Faction`, `GlobalBounty`, `GlobalFine`, `HullHealth`, `LegalStatus`, `LocalUnconfirmedFactionBounty`, `LocalUnconfirmedFactionFine`, `LocalUnconfirmedPowerBounty`, `LocalUnconfirmedPowerFine`, `PilotName`, `PilotName_Localised`, `PilotRank`, `ScanStage`, `ShieldHealth`, `Ship`, `Ship_Localised`, `SquadronID`, `TargetLocked` | Covered by Plan 41 (Global NPC Encounter Registry). |
| `FuelScoop` | 139 | Flight / fuel / cockpit | `Scooped`, `Total` |  |
| `LeaveBody` | 133 | Flight / fuel / cockpit | `Body`, `BodyID`, `StarSystem`, `SystemAddress` |  |
| `StoredModules` | 118 | Shipyard / outfitting / storage | `Items`, `MarketID`, `StarSystem`, `StationName` | Each item carries its own `StarSystem`/`MarketID`, so storage location is known. |
| `NavRoute` | 110 | Flight / route | — |  |
| `Loadout` | 105 | Ship loadout | `CargoCapacity`, `FuelCapacity`, `HullHealth`, `HullValue`, `MaxJumpRange`, `Modules`, `ModulesValue`, `Rebuy`, `Ship`, `ShipID`, `ShipIdent`, `ShipName`, `UnladenMass` | 10 distinct ShipIDs seen; full module list with `Engineering` blocks. |
| `FSSDiscoveryScan` | 102 | Exploration | `BodyCount`, `NonBodyCount`, `Progress`, `SystemAddress`, `SystemName` |  |
| `NavRouteClear` | 98 | Flight / route | — |  |
| `ModuleInfo` | 83 | Ship loadout | — |  |
| `Rank` | 64 | Commander profile | `CQC`, `Combat`, `Empire`, `Exobiologist`, `Explore`, `Federation`, `Soldier`, `Trade` |  |
| `Progress` | 64 | Commander profile | `CQC`, `Combat`, `Empire`, `Exobiologist`, `Explore`, `Federation`, `Soldier`, `Trade` |  |
| `Reputation` | 64 | Commander profile | `Alliance`, `Empire`, `Federation`, `Independent` |  |
| `GameModeChange` | 64 | Session | `GameMode` |  |
| `SquadronStartup` | 64 | Squadron | `CurrentRank`, `CurrentRankName`, `SquadronID`, `SquadronName` |  |
| `Statistics` | 64 | Commander profile | `Bank_Account`, `CQC`, `Combat`, `Crafting`, `Crew`, `Crime`, `Exobiology`, `Exploration`, `FLEETCARRIER`, `Material_Trader_Stats`, `Mining`, `Multicrew`, `Passengers`, `Search_And_Rescue`, `Smuggling`, `Squadron`, `TG_ENCOUNTERS`, `Trading` | 18 categories incl. `Squadron` bank totals, `FLEETCARRIER`, `Exobiology`, `Crafting`. |
| `EngineerProgress` | 63 | Engineering | `Engineers` |  |
| `Missions` | 63 | Missions / BGS | `Active`, `Complete`, `Failed` |  |
| `MissionAccepted` | 56 | Missions / BGS | `Commodity`, `Commodity_Localised`, `Count`, `DestinationStation`, `DestinationSystem`, `Donation`, `Expiry`, `Faction`, `Influence`, `LocalisedName`, `MissionID`, `Name`, `Reputation`, `Reward`, `TargetFaction`, `Wing` | 36 altruism donations, 17 expansion couriers; `Influence`, `Reputation`, `TargetFaction`. |
| `LaunchDrone` | 55 | Mining / SRV | `Type` |  |
| `FetchRemoteModule` | 55 | Shipyard / outfitting / storage | `ServerId`, `Ship`, `ShipID`, `StorageSlot`, `StoredItem`, `StoredItem_Localised`, `TransferCost`, `TransferTime` |  |
| `HeatWarning` | 46 | Flight / fuel / cockpit | — |  |
| `StoredShips` | 46 | Shipyard / outfitting / storage | `MarketID`, `ShipsHere`, `ShipsRemote`, `StarSystem`, `StationName` |  |
| `RepairAll` | 45 | Expenses | `Cost` |  |
| `Shipyard` | 45 | Shipyard / outfitting / storage | `MarketID`, `StarSystem`, `StationName` |  |
| `Fileheader` | 37 | Session | `Odyssey`, `build`, `gameversion`, `language`, `part` |  |
| `ScanBaryCentre` | 35 | Exploration | `AscendingNode`, `BodyID`, `Eccentricity`, `MeanAnomaly`, `OrbitalInclination`, `OrbitalPeriod`, `Periapsis`, `SemiMajorAxis`, `StarSystem`, `SystemAddress` |  |
| `Shutdown` | 28 | Session | — |  |
| `ShipyardSwap` | 25 | Shipyard / outfitting / storage | `MarketID`, `ShipID`, `ShipType`, `ShipType_Localised`, `StoreOldShip`, `StoreShipID` |  |
| `Screenshot` | 23 | Exploration / gallery | `Altitude`, `Body`, `Filename`, `Heading`, `Height`, `Latitude`, `Longitude`, `System`, `Width` |  |
| `SendText` | 23 | Comms / social | `Message`, `Sent`, `To` |  |
| `EjectCargo` | 20 | Trade / markets | `Abandoned`, `Count`, `Type`, `Type_Localised` |  |
| `ModuleStore` | 20 | Shipyard / outfitting / storage | `EngineerModifications`, `Level`, `MarketID`, `Quality`, `Ship`, `ShipID`, `Slot`, `StoredItem`, `StoredItem_Localised` |  |
| `ShipyardTransfer` | 20 | Shipyard / outfitting / storage | `Distance`, `MarketID`, `ShipID`, `ShipMarketID`, `ShipType`, `ShipType_Localised`, `System`, `TransferPrice`, `TransferTime` |  |
| `UnderAttack` | 20 | Combat / damage | `Target` |  |
| `FSSAllBodiesFound` | 19 | Exploration | `Count`, `SystemAddress`, `SystemName` |  |
| `Outfitting` | 18 | Shipyard / outfitting / storage | `MarketID`, `StarSystem`, `StationName` |  |
| `Disembark` | 15 | Odyssey on foot | `Body`, `BodyID`, `ID`, `MarketID`, `Multicrew`, `OnPlanet`, `OnStation`, `SRV`, `StarSystem`, `StationName`, `StationType`, `SystemAddress`, `Taxi` |  |
| `SuitLoadout` | 15 | Odyssey on foot | `LoadoutID`, `LoadoutName`, `Modules`, `SuitID`, `SuitMods`, `SuitName`, `SuitName_Localised` |  |
| `Backpack` | 15 | Odyssey on foot | `Components`, `Consumables`, `Data`, `Items` |  |
| `Embark` | 15 | Odyssey on foot | `Body`, `BodyID`, `ID`, `MarketID`, `Multicrew`, `OnPlanet`, `OnStation`, `SRV`, `StarSystem`, `StationName`, `StationType`, `SystemAddress`, `Taxi` |  |
| `ModuleRetrieve` | 15 | Shipyard / outfitting / storage | `EngineerModifications`, `Level`, `MarketID`, `Quality`, `RetrievedItem`, `RetrievedItem_Localised`, `Ship`, `ShipID`, `Slot`, `SwapOutItem`, `SwapOutItem_Localised` |  |
| `ShieldState` | 13 | Combat / damage | `ShieldsUp` |  |
| `ModuleBuy` | 10 | Shipyard / outfitting / storage | `BuyItem`, `BuyItem_Localised`, `BuyPrice`, `MarketID`, `Ship`, `ShipID`, `Slot`, `StoredItem`, `StoredItem_Localised` |  |
| `ModuleSellRemote` | 10 | Shipyard / outfitting / storage | `SellItem`, `SellItem_Localised`, `SellPrice`, `ServerId`, `Ship`, `ShipID`, `StorageSlot` |  |
| `HullDamage` | 9 | Combat / damage | `Fighter`, `Health`, `PlayerPilot` |  |
| `SwitchSuitLoadout` | 8 | Odyssey on foot | `LoadoutID`, `LoadoutName`, `Modules`, `SuitID`, `SuitMods`, `SuitName`, `SuitName_Localised` |  |
| `CargoDepot` | 8 | Missions / BGS | `CargoType`, `CargoType_Localised`, `Count`, `EndMarketID`, `ItemsCollected`, `ItemsDelivered`, `MissionID`, `Progress`, `StartMarketID`, `TotalItemsToDeliver`, `UpdateType` |  |
| `RestockVehicle` | 6 | Mining / SRV | `Cost`, `Count`, `ID`, `Loadout`, `Type`, `Type_Localised` |  |
| `CrimeBountyPayoff` | 5 | Combat / crime / legal | `Jurisdictions`, `MaxTierPaidOff`, `WasGlobalPayoff` |  |
| `Powerplay` | 5 | Powerplay | `Merits`, `Power`, `Rank`, `TimePledged` |  |
| `BuyMicroResources` | 5 | Odyssey on foot | `Category`, `Count`, `MarketID`, `Name`, `Name_Localised`, `Price` |  |
| `CommitCrime` | 4 | Combat / crime / legal | `CrimeType`, `Jurisdictions`, `Victim` |  |
| `BuyAmmo` | 4 | Trade / markets | `Cost` |  |
| `MultiSellExplorationData` | 3 | Exploration | `BaseValue`, `Bonus`, `Discovered`, `TotalEarnings` |  |
| `DockingCancelled` | 3 | Docking | `MarketID`, `StationName`, `StationType` |  |
| `CodexEntry` | 3 | Exploration / exobiology | `BodyID`, `Category`, `Category_Localised`, `EntryID`, `IsNewEntry`, `Latitude`, `Longitude`, `Name`, `Name_Localised`, `NearestDestination`, `Region`, `Region_Localised`, `SubCategory`, `SubCategory_Localised`, `System`, `SystemAddress` |  |
| `EngineerCraft` | 3 | Engineering | `BlueprintID`, `BlueprintName`, `Engineer`, `EngineerID`, `Ingredients`, `Level`, `Modifiers`, `Module`, `Quality`, `Slot` |  |
| `WingJoin` | 2 | Wing / multicrew | `Others` |  |
| `WingAdd` | 2 | Wing / multicrew | `Name` |  |
| `WingLeave` | 2 | Wing / multicrew | — |  |
| `EscapeInterdiction` | 2 | Combat / damage | `Interdictor`, `IsPlayer` |  |
| `HeatDamage` | 2 | Flight / fuel / cockpit | — |  |
| `CrewAssign` | 2 | Crew | `CrewID`, `Name`, `Role` |  |
| `NavBeaconScan` | 2 | Exploration | `NumBodies`, `SystemAddress` |  |
| `LaunchVessel` | 2 | Mining / SRV | `ID`, `Loadout`, `PlayerControlled`, `VesselType`, `VesselType_Localised` |  |
| `CarrierJumpRequest` | 2 | Fleet / squadron carrier | `Body`, `BodyID`, `CarrierID`, `CarrierType`, `DepartureTime`, `SystemAddress`, `SystemName` |  |
| `WingInvite` | 2 | Wing / multicrew | `Name` |  |
| `SystemsShutdown` | 1 | Combat / damage | — |  |
| `Died` | 1 | Combat / damage | `KillerShip` | KillerShip `outpost_weaponsplatform_depot`. |
| `Resurrect` | 1 | Combat / damage | `Bankrupt`, `Cost`, `Option` |  |
| `Synthesis` | 1 | Engineering | `Materials`, `Name` |  |
| `Repair` | 1 | Expenses | `Cost`, `Items` |  |
| `BuyDrones` | 1 | Trade / markets | `BuyPrice`, `Count`, `TotalCost`, `Type` |  |
| `RebootRepair` | 1 | Combat / damage | `Modules` |  |
| `USSDrop` | 1 | Combat / damage | `USSThreat`, `USSType`, `USSType_Localised` |  |
| `PowerplayRank` | 1 | Powerplay | `Power`, `Rank` |  |
| `PowerplayJoin` | 1 | Powerplay | `Power` |  |
| `ColonisationSystemClaim` | 1 | Trailblazers / colonization | `StarSystem`, `SystemAddress` | HIP 88536. |
| `ColonisationBeaconDeployed` | 1 | Trailblazers / colonization | — |  |
| `ShipyardBuy` | 1 | Shipyard / outfitting / storage | `MarketID`, `ShipPrice`, `ShipType`, `ShipType_Localised`, `StoreOldShip`, `StoreShipID` |  |
| `ShipyardNew` | 1 | Shipyard / outfitting / storage | `NewShipID`, `ShipType`, `ShipType_Localised` |  |
| `ModuleSell` | 1 | Shipyard / outfitting / storage | `MarketID`, `SellItem`, `SellItem_Localised`, `SellPrice`, `Ship`, `ShipID`, `Slot` |  |
| `ShipyardSell` | 1 | Shipyard / outfitting / storage | `MarketID`, `SellShipID`, `ShipPrice`, `ShipType` |  |
| `SetUserShipName` | 1 | Shipyard / outfitting / storage | `Ship`, `ShipID`, `UserShipId`, `UserShipName` |  |
| `BuyWeapon` | 1 | Odyssey on foot | `Class`, `Name`, `Name_Localised`, `Price`, `SuitModuleID`, `WeaponMods` |  |
| `CrewFire` | 1 | Crew | `CrewID`, `Name` |  |
| `PowerplayLeave` | 1 | Powerplay | `Power` |  |


---

## 3. Feature Ideas (grounded in observed events)

Plan 41 already covers the Global NPC Encounter Registry (`ShipTargeted`, with `Bounty` and NPC `ReceiveText` as enrichment), so it is left out here. Storage figures are rough order-of-magnitude estimates.

### 3.1 Ship hangar and loadout registry
- **Uses:** `Loadout` (105; ShipID, Ship, ShipName, ShipIdent, MaxJumpRange, CargoCapacity, UnladenMass, HullValue, ModulesValue, Rebuy, FuelCapacity, full `Modules[]` with `Engineering` blueprint, level, quality and modifiers), `StoredShips` (46; ShipsHere/ShipsRemote with location, TransferPrice, Value), `StoredModules` (118; each item's own StarSystem/MarketID, EngineerModifications, Level), `ShipyardSwap` (25), `ShipyardTransfer` (20), `FetchRemoteModule` (55), `ModuleStore`/`ModuleRetrieve`/`ModuleBuy`/`ModuleSell`/`ModuleSellRemote`, `SetUserShipName`, `ModulesInfo.json` (Power, Priority).
- **Observed:** 10 distinct ships flown, e.g. Panther Clipper Mk II "The Harbinger" (1,040 t cargo, 39.1 ly), "Argent's Conviction" (`explorer_nx`, ~60.9 ly), Type-8 "Innuitu's Hope", Kestrel Mk II "STARSHIELD SECURITY". Stored ships are split between HIP 88323 and Mech.
- **Gives:** One "where is every ship and stored module, and what is fitted" view, with jump range, cargo capacity and rebuy per ship. Useful for picking a hauler for colonization runs.
- **Cost:** Small. One row per ship plus its latest module list (tens of KB).
- **Fit:** New "Fleet / Hangar" panel, or a section on the existing Profile "Loadout & Telemetry" pane.

### 3.2 Plotted route and jump progress
- **Uses:** `NavRoute` event (110) + `NavRoute.json` `Route[]` (StarPos per hop), `FSDTarget` (263; Name, StarClass, RemainingJumpsInRoute), `NavRouteClear` (98), `StartJump` (523; 213 Hyperspace, 310 Supercruise), `FSDJump.JumpDist`/`FuelUsed`.
- **Gives:** Remaining hops, next scoopable star class, and the route drawn on the galactic map. One sample `FSDTarget` showed `RemainingJumpsInRoute: 77`.
- **Cost:** Tiny; current route only, optionally a route history.
- **Fit:** Existing status strip / flight telemetry, and the Plan 39 galactic map as a route overlay.

### 3.3 BGS mission influence ledger
- **Uses:** `MissionAccepted` (56; Faction, TargetFaction, Influence, Reputation, DestinationSystem, Expiry), `MissionCompleted.FactionEffects` (57 of 57; per-faction `Influence` like `+++` with `SystemAddress`, state effects, reputation trend), `Missions` (63; Active/Complete/Failed), `CargoDepot` (8; source-and-return delivery progress).
- **Observed:** Accepts were 36 altruism donations, 17 expansion data couriers, 2 delivery, 1 collect, issued by HIP 69738 Crimson Gang (21), YKE Technologies (18), HIP 69738 Independent Union (12) and XPA (5).
- **Gives:** A per-system, per-faction tally of influence pushes from missions, which the BGS view currently cannot see because completions only feed the finance ledger.
- **Cost:** Small; one row per mission (~300 B).
- **Fit:** Existing Squadron / BGS views.

### 3.4 Colonization claim and contribution attribution
- **Uses:** `ColonisationSystemClaim` (1; HIP 88536, SystemAddress 628902365547), `ColonisationBeaconDeployed` (1), plus the already-parsed `ColonisationContribution` (138) and `ColonisationConstructionDepot` (3,753; 8 distinct depot MarketIDs, 36 distinct commodities contributed). `Statistics.Squadron` shows squadron-bank commodity deposits rising from 368 to 1,453 and the colonization-contribution leaderboard high rising from 43,670 to 117,647 over the journal span.
- **Gives:** A claim → beacon → depot → completion timeline per colony, and per-commodity contribution history. Squadron-bank totals are cumulative lifetime counters, so they show activity but not who deposited what.
- **Cost:** Tiny.
- **Fit:** Existing Construction tab. Also feeds Plan 39's faction origin vs HQ markers (HIP 88536 claim).

### 3.5 Commander career and lifetime statistics
- **Uses:** `Statistics` (64; 18 categories), `Rank` (64), `Progress` (64), `Reputation` (64), `SquadronStartup` (64; YKE TECHNOLOGIES, rank Director).
- **Observed (latest):** 15,031 systems visited, 776,016 ly hyperspace travelled, 54,388 planets scanned to level 2 and 54,385 to level 3, exploration profit 885.2 M, exobiology 43 species / 66 variants, mining profit 1.706 B, squadron bank credits deposited 27.04 B, carrier lifetime 1,419 jumps / 303,875 ly, Thargoid encounters 294.
- **Gives:** A career dashboard and deltas between sessions, with no manual entry.
- **Cost:** Tiny; one snapshot per session or per change.
- **Fit:** Dashboard or Profile page.

### 3.6 Engineering bench and stored engineered modules
- **Uses:** `EngineerProgress` (63; per-engineer Unlocked/Invited/Known and rank), `EngineerCraft` (3; Engineer, BlueprintName, Level, Quality, Ingredients, Modifiers with OriginalValue), `Synthesis` (1), `Loadout.Modules[].Engineering`, `StoredModules.EngineerModifications`.
- **Observed:** Lei Cheung reinforced shield generator rolls on 2026-12-27; stored AX Missile Rack with High Capacity G5.
- **Gives:** Engineer unlock tracker and a history of rolls with before/after modifiers, plus where engineered modules are stored.
- **Cost:** Small.
- **Fit:** Existing Mining / Materials area, or the hangar panel from 3.1.

### 3.7 Market, outfitting and shipyard catalogue from visits
- **Uses:** `Market` event (202; marks a Market.json snapshot for a station), `Outfitting` event (18) + `Outfitting.json` (585 items), `Shipyard` event (45) + `Shipyard.json` (18 hulls with prices).
- **Gives:** "Which station sells this module or hull, and at what price", built from stations Dylan actually visited. Market.json is already cached per MarketID; outfitting and shipyard are not cached at all.
- **Cost:** Moderate; Outfitting.json is ~48 KB per station snapshot, so cache per MarketID like Market.
- **Fit:** Existing Commodities tab, extended to modules and hulls.

### 3.8 Cockpit telemetry: pips, legal state, balance, heat and damage
- **Uses:** `Status.json` fields not read today (`Pips`, `FireGroup`, `GuiFocus`, `LegalState`, `Balance`, `Cargo`), `HeatWarning` (46), `HeatDamage` (2), `ShieldState` (13), `HullDamage` (9), `UnderAttack` (20), `SystemsShutdown` (1), `FuelScoop` (139), `ReservoirReplenished` (793), `DockingDenied` (143; 133 Distance, 7 Offences).
- **Gives:** A fuller live cockpit readout (pip distribution, legal state, live credit balance) and a small incident log of heat, shield drops, hull hits and denied dockings.
- **Cost:** Live values are in-memory only; incident log is small.
- **Fit:** Existing live telemetry / glanceable status strip (Plan 31).

### 3.9 Exploration completeness, codex and geotagged screenshots
- **Uses:** `FSSDiscoveryScan` (102; BodyCount, NonBodyCount, Progress), `FSSAllBodiesFound` (19), `NavBeaconScan` (2), `ScanBaryCentre` (35; barycentre orbits), `CodexEntry` (3; variant, region, BodyID, Latitude/Longitude, IsNewEntry), `MultiSellExplorationData` (3; systems and body counts sold, earnings), `ScanOrganic` Variant/ScanType/WasLogged, `Screenshot` (23; System, Body, Latitude, Longitude).
- **Gives:** "Honked: 11 bodies, 8 signals" progress per system, codex finds pinned to surface coordinates, and screenshots tagged with the system, body and lat/long where they were taken.
- **Cost:** Small.
- **Fit:** Existing system / planetary map and Gallery.

### 3.10 Odyssey on-foot kit and crew roster
- **Uses:** `Disembark`/`Embark` (15 each; Body, OnPlanet, OnStation, SRV), `SuitLoadout` (15) and `SwitchSuitLoadout` (8; suit, suit mods, weapons, weapon mods), `Backpack` event (15) + `Backpack.json`, `ShipLocker.json` Consumables, `BuyWeapon` (1; Manticore Executioner, 13.1 M), `BuyMicroResources` (5), `LaunchVessel` (2; Nomad), `NpcCrewPaidWage` (1,102; Carly Holloway, Gregory Green, Judith Mayer), `CrewAssign` (2), `CrewFire` (1).
- **Gives:** Current suit and weapon loadout, on-foot consumables, where the commander is on foot, and an NPC crew roster with wages.
- **Cost:** Small.
- **Fit:** Profile or a small on-foot section; crew fits Profile.

### Also observed, lower priority
- **Powerplay:** `Powerplay` (5), `PowerplayJoin`/`PowerplayRank`/`PowerplayLeave` (Edmund Mahon, later left), plus `Powers`/`PowerplayState` on 22 `FSDJump` lines. Enough for a pledge history and Powerplay colouring on the Plan 39 map, but the sample is thin.
- **Carrier scheduling:** `CarrierJumpRequest` (2; SquadronCarrier YTEC, destination body, DepartureTime). Useful for a carrier jump countdown on the Carriers page.
- **Social presence:** `Friends` (566 lines, 37 distinct names), wing events (2 each), `SendText` (23). Mostly presence noise; privacy-sensitive if synced.
- **Legal and death log:** `CommitCrime` (4), `CrimeBountyPayoff` (5), `Died` (1, killed by `outpost_weaponsplatform_depot`), `Resurrect` (1, rebuy 2,902,999).
- **Expenses:** `RefuelAll` (324), `RepairAll` (45), `Repair`, `BuyAmmo`, `BuyDrones`, `RestockVehicle`, `EjectCargo` (20). Could extend the finance ledger.
- **Music** (3,536) is the second most common event and carries little beyond a UI-state hint.

---

## 4. Appendix: Handled Types Not Seen

`CarrierBankTransfer`, `CarrierJump`, `CargoTransfer`, `AsteroidCracked`, `FSSBodySignals` are handled by the parser but did not appear in the 37 journals scanned.
