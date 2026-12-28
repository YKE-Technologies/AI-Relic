---
title: "Elite Dangerous BGS Credit Strategies & Wing Mining Missions: Missions, WMM Sharing, State-Driven Markets, and Dynamic Trade Routes"
project: AI-Relic
identity: Grok
tags: [research, bgs, credits, wing-mining-missions, economy, trade]
updated: 2026-12-28
---

# Elite Dangerous BGS Credit Strategies & Wing Mining Missions

> **Identity:** Grok
> **Scope:** Research only. No app source, plan file, or index was changed. The only file written on WS01 is this one.
> **Checked:** 2026-12-28 (ET). Every figure below is quoted from the cited source. Where sources disagree, or a source is old, that is stated instead of smoothed over.
> **Source-age warning:** The per-commodity state multipliers in Section 3 come from the SOTL community database, which was built from market observations around 2018. Treat them as direction and rough magnitude, not as guaranteed current prices. Check the live market before committing cargo.
> **Local context:** `docs/BGS_AND_TRAILBLAZERS.md` already covers HIP 88323's colony architecture vs. the daily BGS tick. This dossier adds the credit-earning side.

---

## Executive Summary — Credit Cheat Sheet

| Play | What drives it | Verified payout figures | Main prerequisite |
|---|---|---|---|
| **Wing Mining Missions (WMM) / "Expansion Mining"** | Faction in **Expansion**; missions ask for buyable minerals/metals | Ideal missions **30–50M Cr each**; 20 × 50M = **1B Cr** per stack; up to **~3.5B Cr per share** with 3 other CMDRs (PTN). SINC: **~1B/day** solo stacking, **up to 4B/day** in a team of four | **Allied** with the offering faction; ~**1B Cr** buy-in recommended (PTN); large cargo ship |
| **Pirate massacre stacking** | Several **different** mission-giver factions targeting the same pirate faction | 2021 guide: **1.4B Cr per active hour** expected with full wings (dated) | Allied rep with several factions; wing-share partners; combat ship |
| **Robigo passenger runs** | Robigo Mines → Sirius Atmospherics (Sothis) VIP sightseeing | Up to **~120M Cr/hr** once reputation is built (PTN) | ~30 ly jump range (engineered FSD); ~55M Cr ship |
| **Exobiology** | First-logged species bonus | Stratum Tectonicas ~**19M**; ~**95M** with first-logged bonus (Dec 2026 article). First-scanned bonus is **5× base value** | Artemis suit, long-range ship |
| **Trade loops** | Buy low / sell high across economy types and states | SINC (2024): **80–100M Cr/hr** on loops above **30,000 Cr/t** profit | Large cargo ship |
| **Rackham's Peak "Booze Cruise"** | Monthly **Public Holiday** at Rackham's Peak | Wine **~33k Cr/t** normally vs **>270k Cr/t** during the 48 h holiday (PTN) | Fleet carrier (system is ~5k ly above the plane); M/S pads only |

**BGS levers that matter for credits:**
1. **Expansion** is the WMM trigger. Missions are only offered by factions in Expansion, and the state applies to that faction in every system where it is present.
2. **Allied reputation** unlocks the top-paying missions. Reputation is your standing with a faction; influence is the faction's share of the system.
3. **Boom** raises mineral sell prices sharply in the historical data (Platinum demand price ×3.61, Osmium ×3.75), but it also cuts demand quantity for those metals (×0.14), so check demand depth.
4. **Infrastructure Failure** collapses prices to roughly ×0.10 for many goods, which makes it a cheap place to buy.
5. **Public Holiday** is commodity-specific: Wine demand price ×8.21 in the historical data, but Platinum ×1.00.
6. **Lockdown** closes the controlling faction's stations entirely (no market).
7. **War / Civil War / Election** between factions of similar influence cuts pirate massacre mission supply.

---

## Section 1: Mission Types & Credit Return Comparison

### 1.1 Rules that apply to every mission

- **Mission cap:** You can hold **20 missions** at once, and some types have their own sub-limits (for example, 3 skimmer-kill missions). [NEWP Missions]
- **Board refresh:** Mission boards update every **10 minutes**. [NEWP Missions; PTN WMM]
- **Reputation scales pay:** Better reputation gives access to more missions and raises the rewards offered. Getting each faction to **Allied** maximises mission rewards. [NEWP Missions]
- **Wing/team missions:** Each wing member receives the **full** payment for a shared mission. Wing missions are usually scaled-up versions of solo missions and often pay a little better. [NEWP Missions]
- **State-specific variants:** Missions change with faction states, e.g. "Boom Time Delivery" or "Famine Prevention Delivery". [NEWP Missions]
- **Massacre stacking rule:** If **two different factions** give you missions to kill pirates in the same system, each kill counts for both. If you take **two missions from a single faction**, each kill counts for only one. [NEWP Missions]

### 1.2 Comparison table

| Method | Verified payout | Prerequisites | BGS / state link | Source age |
|---|---|---|---|---|
| Wing Mining Missions | 30–50M per ideal mission; 20-mission stack = 1B; up to ~3.5B per 4-CMDR share (PTN). ~1B/day solo, up to 4B/day for a team of four (SINC) | Allied; ~1B buy-in; large cargo ship | Faction must be in **Expansion** | PTN guide (undated page); SINC 2024 |
| Expansion mining missions (solo/small team) | Usually 35–50M per mission; sharing spreads 400–500M to each teammate from 10–20 missions | Allied; large pad Agricultural station | **Expansion**, five-day window | Steam guide updated 8 Dec 2025 |
| Pirate massacre stacking | 1.4B per active hour expected with full wings; theoretical max 19.2B per full day incl. AFK, "extremely unlikely" | Rep with several factions; wing partners | Wars between similar-influence factions **greatly reduce** pirate massacre missions | July 2021 (dated) |
| Robigo passenger runs | Up to ~120M/hr once reputation is built; 12–15 min per run | Engineered FSD, ~30 ly range | None documented | PTN guide (undated page) |
| Exobiology | Stratum Tectonicas ~19M; ~95M first-logged | Artemis suit | **No BGS influence effect**, but 60–90M of biodata restores Allied reputation instantly (SINC) | Dec 2026 article; SINC 2024 |
| Trade loops | 80–100M/hr on loops above 30,000 Cr/t | Large cargo ship | Boom/Investment/Expansion/Infrastructure Failure shift supply and prices | SINC 2024 |
| Platinum laser mining | ~50M in about an hour in a laser-mining Python (SINC 2024). A good buyer "often" paid a few hundred thousand Cr/t (Dec 2026) | Mining kit | Sell price depends on buyer state (see Section 3) | 2024 / Dec 2026; mining rebalanced Sept 2026 |
| Colony hauling | Carrier buy orders paying e.g. 20,000 Cr/t over normal; temporary | Big cargo ship | Colonisation demand, not a BGS state | Dec 2026 |
| Thargoid hunting | Cyclops 8M, Basilisk 24M, Medusa 40M, Hydra 60M | AX weapons | None | Dec 2026 |

A December 2026 overview names exobiology, bulk trading and platinum mining as the three best current methods and deliberately gives no credits-per-hour figures. [GamersByNight]

---

## Section 2: Wing Mining Mission (WMM) Playbook

### 2.1 What a WMM is

- WMMs are wing/team mining missions, but **"there is no mining involved, only hauling and patience."** The commodities are bought (or taken from a carrier) and delivered to the mission depot. [PTN WMM]
- Mission names include "Mine xxx tons of xxx", "Mining rush for xxx tons of xxx", "Blast out xxx tons of xxx" (PTN) and "Mining Expansion Missions for X tons of ..." (Steam guide).
- **Trigger:** "Mining expansion missions are only offered by factions in EXPANSION mode." A faction enters Expansion at **75% influence or above**, and the state then affects that faction in **every system where it has a presence**. [Steam guide; DPSS; SINC]
- SINC: "industrial and refinery systems in expansion offer allied Commanders missions worth up to 50 million credits for delivering buyable minerals, such as bertrandite, indite, and gallite." [SINC]

### 2.2 Setup

1. **Find a faction in Expansion.** Inara has a search for mining expansion missions; the galaxy map can also be filtered by factions in Expansion. [Steam guide]
2. **Pick the station.** The Steam guide (Dec 2025) says the missions appear at **Agricultural** stations, preferably large ones for a Type-9 or Cutter. SINC (2024) says to look for a faction in expansion, a large population, and a **large industrial and agricultural** large-pad station. Neither source names Extraction or Refinery stations as the mission source.
3. **Get Allied** with every offering faction. Take courier or donation missions and pick the reputation reward; 5-bar reputation rewards build it faster. [PTN WMM; Steam guide]
4. **Stack up to 20** WMMs. Spawns are random; a full stack can take hours to several days. Missions appear in the "All" and "Transportation" categories. [PTN WMM]
5. Missions give **6–7 days** to complete (PTN). Low rewards or short deadlines mean you are not fully Allied, or your trade rank is very low. [PTN WMM]

### 2.3 Buyable vs. mined commodities

| Commodity | Typical tonnage per mission (PTN) | Buyable? | Notes |
|---|---|---|---|
| Gold | ~150–250 t | Yes (Extraction supplies Gold) | PTN supported |
| Silver | ~300–450 t | Yes (Extraction supplies Silver) | PTN and SINC supported |
| Bertrandite | ~600–1000 t | Yes (Extraction supplies Bertrandite) | PTN, SINC, Steam guide |
| Indite | ~650–1100 t | Yes (Extraction supplies Indite) | PTN, SINC, Steam guide |
| Gallite | ~650–1100 t | Yes (Extraction supplies Gallite) | PTN, SINC, Steam guide |
| Rutile, Coltan | "quantities involved are huge" (Steam guide) | Yes (Extraction supplies both) | SINC lists rutile and coltan in its stackable set |
| Bromellite | — | **Mined only**; not on the commodity supply table | PTN: do not take. Steam guide: avoid |
| Indium | — | Buyable (Refinery supplies Indium) | PTN: do not take; easy to confuse with supported goods |
| Osmium, Samarium | — | Mined; SINC calls them "non-buyable" mission commodities | Stored on carriers for later mission use (SINC) |

Supply economies are from the Fandom supply/demand table. [Fandom Supply and Demand]

**Avoid "Source and Return" missions** (box icon; "Bring us..", "We need…", "Industry Needs.."). They expire within 24 hours, spawn pirates immediately, and typically demand amounts that leave a net loss. [PTN WMM]

### 2.4 Carrier staging and supply loop

- PTN carrier owners supply the supported commodities; buyers check the WMM stock channel for which carrier to visit, preferring the closest carrier with the lowest stock so it can empty and reload faster. [PTN WMM]
- **Do not park personal fleet carriers** in PTN's curated WMM systems; park in a nearby system instead. [PTN WMM]
- Solo/small-team alternative: park a carrier next to the station selling the goods, load it, then jump it to the mission station. [Steam guide]
- SINC's fast-loading method uses two cargo ships and Odyssey escape pods to roughly double loads per hour. It needs a large station with a shipyard and Inter Astra. [SINC]
- Goods cost runs to **about 20% of the mission total**. [Steam guide]

### 2.5 Fulfil, then share

1. Buy the goods, deposit them in the mission depot, and **do not pick a reward yet**. [PTN WMM]
2. Once all 20 are hauled, form a wing of up to 4 CMDRs. Only **wing/team** missions can be shared. [Massacre guide]
3. The sharer must be **docked at the station where the missions were gathered**. Receivers can be anywhere. Only one mission can be shared at a time. [PTN WMM]
4. After everyone accepts, turn in the mission and choose a reward. Then share the next one. [PTN WMM]
5. Receivers have **30 days** to cash in shared missions, and they are not lost on death. [PTN WMM]

### 2.6 Wing-share math (from sourced figures only)

- One full stack of twenty 50M missions = **1B Cr** in rewards. [PTN WMM]
- Every shared mission pays the **full reward to each wing member**. [PTN WMM; NEWP Missions]
- With four CMDRs each bringing a 1B stack, each CMDR collects their own 1B plus 1B from each of the other three, i.e. **4B Cr gross** before commodity costs. This is arithmetic from PTN's own figures, not a separate quoted number.
- PTN's stated expectation is "**up to roughly 3.5 billion credits per share**" with 3 other CMDRs. SINC says a team of four "can earn up to four billion credits a day". [PTN WMM; SINC]
- Without sharing you still profit, but "significantly less". [PTN WMM]

### 2.7 Pitfalls

- **Pirates:** Leaving the system while holding missions can spawn up to **9 very aggressive pirates per mission** that follow you until the missions are completed or abandoned, or the pirates are killed. [PTN WMM] The Steam guide describes "a string of nine deadly anacondas" on jumps to other systems.
- **Wrong missions:** Bromellite, Indium, and Source and Return missions (see 2.3).
- **Partial stacks:** Sharing fewer than 20 is sometimes acceptable, e.g. while building reputation. [PTN WMM]
- **Multiple stations:** If missions came from several stations, you must dock at each one to share them. [PTN WMM]
- **PTN rules:** Missions may only be exchanged for other missions or shared free; selling WMM missions risks a ban. For Azimuth Biotech missions in Col 285 Sector VF-E c12-5, PTN asks members to pick the Influence reward. [PTN WMM]
- **Platform:** PTN supports WMMs only in Live PC. [PTN WMM]

---

## Section 3: BGS States & Credit-Earning Matrix

### 3.1 State-by-state effects

Qualitative effects are from SINC (2024) and DPSS. Multipliers are SOTL historical ratios relative to None = 1.00: **DemP** = price the station pays you (sell price), **DemQ** = demand quantity, **SupP** = price you pay to buy (supply price).

| State | Market effect | Mission / influence effect | Historical multipliers (SOTL) |
|---|---|---|---|
| **Boom** | Trade more efficient; supply increase "between 1.7 and 2.4x normal"; "dramatic increase in (sell) prices for minerals" (SINC) | Better mission rewards; increased influence rewards for missions; lasts ~3 weeks or until accrued value is spent (DPSS) | Platinum DemP **3.61**, DemQ 0.14; Osmium DemP **3.75**; Musgravite DemP 2.00; Painite DemP 1.80; Bertrandite SupQ 1.71 |
| **Investment** | "Boom 2.0"; huge supply of agronomic treatment and insulating membranes; demand and prices for painite and other goods "dramatically increased" (SINC) | High mission rewards and influence gains (DPSS) | Platinum DemP 1.11, DemQ 2.10; Osmium DemP 1.62; Bromellite DemP **2.50**; Monazite DemP **3.12**; Musgravite DemP 1.39 |
| **Expansion** | "High demand and soaring prices"; profitable loop between expansion and infrastructure failure systems (SINC) | **Source of WMMs**; expansion missions in the new system (DPSS) | Platinum DemQ 2.33, DemP 1.00; Monazite DemP 1.97; Samarium DemP 1.40; Food Cartridges SupP 2.76 |
| **Public Holiday** | Influence boost at a small cost to Security and Economy (DPSS); lasts 2 days (SINC duration table) | Rackham's Peak monthly holiday (DPSS) | Wine DemP **8.21**, DemQ 47.00; Liquor DemP 2.62; Painite DemP 2.50; Platinum DemP 1.00; Musgravite DemP 1.49 |
| **Civil Liberty** | Security level raised; fewer NPC criminals (DPSS) | Combat bounties and bonds "thought to double" in effect (SINC) | Platinum DemP 1.17; Osmium DemP 1.25; Musgravite DemP 1.38; Serendibite DemP 1.67 |
| **Pirate Attack** | More pirate USS and interdictions; larger-than-normal bounties (DPSS); demand for weapons and narcotics up; "prices for some goods skyrockets" (SINC) | Kill-pirate missions help clear it | Painite DemP 2.00; Musgravite DemP 1.89; Void Opals DemP 1.90; Platinum DemP 1.02 |
| **Infrastructure Failure** | Security and Economy hit (DPSS); security and influence lose a little each day (SINC) | Many Odyssey power-on/restore missions (SINC) | Supply prices ~**0.10** for many goods (Bertrandite SupP 0.10, Gold SupP 0.10); Platinum DemP 0.09 |
| **Outbreak** | Standard of living drops (DPSS) | Combat missions stop benefiting the faction; medicine trade missions gain benefit (DPSS) | Basic Medicines DemQ **55.04**, DemP **5.49**; Osmium DemP 2.07 |
| **Famine** | Severe shortage of vital commodities (DPSS) | Profitable support missions in nearby systems (SINC) | Grain DemQ **97.89**, DemP **6.15**; Water DemP 4.71 |
| **Blight** | Food shortages; precursor to Famine (DPSS) | Agronomic Treatment counters it | Agronomic Treatment DemQ 18.88, DemP 1.59 |
| **Drought** | Food availability cut; can lead to Infrastructure Failure (SINC) | Deliver water | Most mineral prices unchanged (Platinum DemP 1.00) |
| **Bust** | Early warning of Famine; demand for narcotics, food cartridges, liquor rises (SINC) | Bust-to-Boom trade loops can be profitable | Food Cartridges SupP 6.53; Platinum DemP 0.95 |
| **Civil Unrest** | More piracy; demand for narcotics, liquor, weapons up, prices not significantly changed (SINC) | Combat missions for the faction have increased effect (DPSS) | Platinum DemP 1.00 |
| **Lockdown** | **Closes the controlling faction's stations completely** (SINC) | Only dropping combat bounties helps exit | Listed as "(no market)" on SOTL |
| **War / Civil War** | — | Decided by combat; trade, donations and exploration do not count (SINC) | Mineral prices ~1.00 |
| **Election** | — | Decided by missions, trade, donations; combat does not count (SINC, DPSS) | Mineral prices ~1.00 |
| **Terrorist Attack** | Buy prices for minerals "go through the floor" (SINC) | — | Musgravite DemP 0.10; Monazite DemP 0.10 |

### 3.2 High-value state combinations and routes

- **Selling mined metals:** Boom gives the highest historical sell-price multiplier for Platinum (3.61) and Osmium (3.75), but demand quantity drops to 0.14, so a large load can exhaust demand. Investment raises demand quantity (2.10) with smaller price gains. [SOTL]
- **The "Boom + Investment + Public Holiday + Civil Liberty" stack is not supported as a price stack.** These are separate states, and in the SOTL data Public Holiday does not raise Platinum's sell price (1.00) and Civil Liberty raises it only to 1.17. Public Holiday's big effect is on alcohol (Wine 8.21). No source found documents these states multiplying together on one station.
- **Expansion ↔ Infrastructure Failure loop:** SINC explicitly names this as a highly profitable trade loop. Infrastructure Failure supply prices near 0.10 make it the buy side. [SINC; SOTL]
- **Bust ↔ Boom loops:** "Trade loops between bust and boom systems can be highly profitable if there's sufficient supply." [SINC]
- **Rackham's Peak:** During its 48 h Public Holiday, wine pays more than 270k Cr/t vs ~33k normally. A 280 t Python makes +72M per trade; a Type-8 +102M. [PTN Booze Cruise]
- **Relief goods:** Famine (Grain, Water), Outbreak (Basic Medicines) and Blight (Agronomic Treatment) create demand spikes for relief commodities. [SOTL; SINC]

---

## Section 4: Influence, Station Economies & Dynamic Trade Routes

### 4.1 Who controls what

- Influence across a system's factions totals 100%. [DPSS; NEWP Faction]
- DPSS: the system is controlled by the faction holding the **controlling station**, the starport (or else outpost/settlement) closest to the main star, so the highest-influence faction is not necessarily the controller. NEWP's overview says the highest-influence faction is the controlling faction. The two sources differ; DPSS gives the more specific rule.
- The faction controlling a station affects its facilities, e.g. ships for sale and **the presence of black markets**. [NEWP Faction]
- Conflicts (War, Civil War, Election) move **one** station/outpost/settlement from loser to winner. [DPSS]

### 4.2 Daily tick and influence buckets

- The daily tick has three phases: conflict resolution, state resolution (including the ~15% expansion tax at the end of Expansion), and effort distribution. Tick times differ by system. [SINC]
- Low-population systems shift faster: a ~1,000-population system requires factions to "bet" about 1/5 of their influence per tick, vs about 1/40 at 10 billion population. No faction drops below 1%. [NEWP Faction]
- **Four-bucket model:** trade, exploration, combat, missions. Filling all buckets beats filling one, because each bucket has diminishing (soft-capped) returns. [SINC; NEWP Faction]
- **Missions:** max 5 influence bars in ship missions; on-foot missions max 4. [SINC]
- **Trade:** Since the trade update, trade is bi-directional, must be profitable for positive influence, and high supply/demand (three green bars) matters more than profit alone. Over-supplying demand can hurt the controlling faction. [SINC]
- **Bulk sales tax ("Cutter tax"):** If demand is less than **four times** the cargo hold, the sell price is reduced, lowering the BGS benefit. Many smaller trades of green-bar goods beat one huge sale. [SINC]
- **Fleet carriers:** Selling to a carrier market has no BGS effect; buying from a carrier market has a diminished effect. Transfers through the carrier hold keep the original buy price. [SINC]
- **Mined goods:** Sales of mined commodities do not affect trade influence or the economy slider unless used as mission commodities. [SINC]
- **Transaction count vs bulk profit:** A 2025 Frontier forum reply recalls older testing of an optimal tonnage with tapering for larger ships, but says the model later shifted to be "more strongly based on demand size than raw profit". No exact transaction-count curve was verified. [Frontier Forums Trading + BGS]
- A forum reply estimates the difference between three and two demand bars at about 10%, and says most goods are green-bar when a station is in Boom and/or Civil Liberty. [Frontier Forums Trading + BGS]

### 4.3 How states open and close trade routes

- Markets drift back to an equilibrium after trading; demand recovers about 2.5× slower than supply. When the BGS state changes, supply and demand jump immediately to the level implied by the new state multiplier. [Frontier Forums Commodity Markets]
- Supply and demand levels influence trade-mission generation. [Frontier Forums Commodity Markets]
- Only Boom generally increases production over None; most goods see roughly 80% more supply in Boom, often with discounted purchase prices. [Frontier Forums Commodity Markets]
- Economy types set the baseline: Extraction exports minerals and some metals; Refinery exports metals; Industrial exports machinery; Agriculture exports food. Higher population usually means higher supply and demand, so routes last longer. [Fandom Market Economy]
- Lockdown removes a station's market entirely while it lasts. [SINC]

### 4.4 Trailblazers / colonisation notes

- A newly completed colony is an **Uncontrolled Populated** system, eligible to be expanded into. [Frontier Colonisation Guide]
- Faction placement at founding: the faction owning the station where the colonisation contract was bought becomes the **1st-placed** faction; the faction the Squadron is aligned to becomes the **3rd-placed** faction. Factions are allocated when construction of the first port completes. Afterwards, a faction can only be brought in through BGS expansion. [Frontier Forums Colony Factions]
- NEWP: new colonies get their own factions, creating new systems to contest. [NEWP Faction]
- System Architects receive weekly tax based on facilities built; a galactic tax applies to credits earned over 5,000,000 as the architect's network grows. [Frontier Colonisation Guide]
- Colony hauling: player carrier buy orders for steel, titanium and aluminium can pay over normal prices (e.g. 20,000 Cr/t) until filled. [GamersByNight]

### 4.5 Practical hooks AI-Relic could surface later (ideas, not verified features)

- Flag factions in **Expansion** near the active system and show whether the pilot is Allied with them (WMM opportunity).
- Show station **states** next to market prices, with a note that Lockdown closes markets.
- Warn when a held mission stack includes Source and Return missions or unsupported commodities (Bromellite, Indium).
- Track the 20-mission cap and which missions are wing-shareable.
- For massacre stacks, group missions by **mission-giver faction** and warn when giver factions enter War/Election.
- Show demand depth against cargo size to flag the bulk-sales threshold (demand < 4× hold) for BGS-sensitive selling.

---

## Section 5: Cited Sources

- [PTN WMM] Pilots Trade Network — Wing Mining Missions Guide: https://pilotstradenetwork.com/wmms/
- [PTN Booze Cruise] Pilots Trade Network — Booze Cruise Guide: https://pilotstradenetwork.com/guides/booze-cruise/
- [PTN Robigo] Pilots Trade Network — Robigo Tourist Mission Guide: https://pilotstradenetwork.com/guides/robigo-tourist-missions/
- [SINC] Cmdr Purrfect, *The Complete Elite Dangerous Background Simulation Guide*, 2024 Edition v2.0: https://sinc.science/guides/sinc/The%20Complete%20BGS%20Guide%202024.pdf
- [DPSS] Deep Space Syndicate — BGS Guide: https://www.dpss.space/bgs
- [NEWP Faction] New Pilots Initiative — BGS & Faction Guide (updated 05 Nov 2026): https://newp.io/faction
- [NEWP Missions] New Pilots Initiative — Mission Types Guide (updated 10 Nov 2026): https://newp.io/missions
- [Steam guide] Sighman — Make a fortune doing 'Expansion Mining' (cargo hauling) missions (updated 8 Dec 2025): https://steamsolo.com/guide/make-a-fortune-doing-expansion-mining-cargo-hauling-missions-elite-dangerous/
- [Massacre guide] CMDR Stagflation & CMDR Qonsol — Massacre Stacking and AFK Guide (updated 2 July 2021): https://docs.google.com/document/d/e/2PACX-1vQM30ZpSVpb8_q9kkmRy1bhUBnmMknjgG8HuL1paclcbFv6GztWlC-DVGYAey6JO8rw4IHyLRcTKN1i/pub
- [GamersByNight] Gary (Flanker) — How to Make a Lot of Money in Elite Dangerous (updated 27 Dec 2026): https://www.gamersbynight.com/elite-dangerous-make-money/
- [SOTL] SOTL community database — State Effects: https://cdb.sotl.org.uk/effects (per-state pages, e.g. Boom: https://cdb.sotl.org.uk/effects/s/2)
- [Fandom Market Economy] https://elite-dangerous.fandom.com/wiki/Market_Economy
- [Fandom Supply and Demand] https://elite-dangerous.fandom.com/wiki/Commodities/Supply_and_Demand
- [Fandom First Footfall] https://elite-dangerous.fandom.com/wiki/First_Footfall
- [Frontier Forums Commodity Markets] Ian Doncaster — Commodity markets, supply, demand, and relationship to the BGS (2018): https://forums.frontier.co.uk/threads/commodity-markets-supply-demand-and-relationship-to-the-bgs.441646/
- [Frontier Forums Trading + BGS] Trading + BGS (Oct 2025): https://forums.frontier.co.uk/threads/trading-bgs.642326/
- [Frontier Forums Colony Factions] A Question About Controlling Factions in Colony (Oct 2025): https://forums.frontier.co.uk/threads/a-question-about-controlling-factions-in-colony.642485/
- [Frontier Colonisation Guide] System Colonisation Guide (28 Feb 2025): https://www.elitedangerous.com/news/system-colonisation-guide
- [MassivelyOP] Elite Dangerous launches mining updates, surface mining, and the Rhino mining vehicle (3 Sept 2026): https://massivelyop.com/2026/09/03/elite-dangerous-launches-mining-updates-surface-mining-and-the-rhino-mining-vehicle/
