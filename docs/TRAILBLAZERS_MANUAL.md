# Elite Dangerous Trailblazers Field Manual (HIP 88323 Reference)

Concise reference for **YKE Technologies (YTEC)** architects and haulers developing **HIP 88323** (`560182888811`). All formulas and facility mechanics are consolidated from verified community research and synchronized with [data/trailblazers_catalog.json](../data/trailblazers_catalog.json) and [src/lib/trailblazers/planner.ts](../src/lib/trailblazers/planner.ts).

## Community Sources & Attribution

- **CMDR DaftMav** — *Colonisation Construction Sheet (v3+)*: facility archetypes, tier point costs/rewards, prerequisite chains, tonnage bands, and system stat deltas.
- **CMDRs Mechan, Nowski, Ian Doncaster & Contributors** — *Elite Dangerous Colonisation Mega Guide (v2+)*: Update 3+ Market Links math (`1.0` planetary base override, `0.4` Strong Link baseline, `±0.4` body trait modifiers, `0.05` Weak Link cross-body bleed), Top-Two economy protection, and cannibalization rules.
- **njthomson (CMDR Grinning2001)** — *SrvSurvey & Raven Colonial*: journal-to-depot telemetry schemas, per-body orbital/surface slot accounting, and active depot synchronization patterns.

## 1. Construction Points & Port Escalation

- **Primary Port (Initial Claim):** Costs `0` T2/T3 points and is permanently exempt from the escalation counter (carries ~16% to 33% extra commodity tonnage on initial claim).
- **Tier 1 (T1) Facilities:** Outposts, basic orbital installations, and surface settlements cost `0` points and award `+1` **Tier 2 Point** upon completion.
- **Tier 2 (T2) Facilities:** Advanced installations, planetary hubs, Coriolis starports, and Asteroid Bases spend **Tier 2 Points** and award `+1` **Tier 3 Point** upon completion.
- **Tier 3 (T3) Facilities:** Orbis/Ocellus starports and Large Planetary Ports spend **Tier 3 Points**.
- **Port Escalation Rule (Shared T2 + T3 Pool):** After your exempt Primary Port, your **1st and 2nd additional T2/T3 ports** pay base cost (`3` T2 or `6` T3). Starting on the **3rd additional T2/T3 port**, every new major port increments a shared counter:
  - Tier 2 ports: `3 -> 3 -> 5 -> 7 -> 9 ...` (`+2` per step)
  - Tier 3 ports: `6 -> 6 -> 12 -> 18 -> 24 ...` (`+6` per step)
- **Architect Tip:** Sequence your desired **Tier 3** starport or planetary port within your first two post-claim ports to lock in the `6` T3 cost before the `+6` multiplier kicks in.

## 2. Market Links: Strong vs. Weak

- **Planetary Base Override (`1.0`):** Any port with a generic `Colony` economy inherits its host body's natural economy:
  - Rocky body -> `Refinery`
  - High Metal Content / Metal-Rich -> `Extraction`
  - Icy body -> `Industrial`
  - Rocky Ice -> `Refinery` + `Industrial`
  - Water / Earth-like -> `Agriculture` + `Tourism`
  - Gas Giant -> `Industrial` / `High Tech`
- **Strong Links (`0.4` baseline, same body):** Every supporting facility (settlement, hub, installation) on or orbiting the **same planetary body** feeds Strong Links into that body's Main Surface Port and Main Orbital Port (highest-tier port, or oldest if tied). Surface facilities feed the Main Surface Port first, which cascades a portion upward to the Main Orbital Port.
- **Weak Links (`0.05` fixed, cross-body):** Every supporting facility in HIP 88323 projects a flat `0.05` Weak Link onto ports on **all other bodies** in the system. Weak links do not receive planetary trait modifiers, but large clusters of mismatched facilities still create system-wide bleed.

## 3. Planetary Trait Modifiers (`±0.4` on Strong Links)

| Body Trait | Affected Economy | Modifier |
| :--- | :--- | :--- |
| Rings / Asteroid Belt | Extraction | `+0.4` |
| Volcanism | Extraction | `+0.4` |
| Pristine Reserves | Extraction | `+0.4` |
| Geological Surface Signals | Extraction / Industrial | `+0.4` |
| Biological / Organic Signals | Agriculture | `+0.4` |
| Tidally Locked | Agriculture | `-0.4` |

## 4. Economy Cannibalization & Top-Two Protection

- Frontier protects a port's **top two dominant economies** from cannibalizing each other's primary exports.
- However, consuming economies ranked 3rd or lower (or strong/weak cross-body bleed) can still consume key commodities off your market:
  - **Industrial & Military** heavily consume **Refinery** outputs (Steel, Titanium, Aluminium, CMM Composites).
  - **High Tech** consumes **Industrial** machinery and **Refinery** metals.
- **Clean Refinery Rule for HIP 88323:** To keep a high-yield local Refinery market stocked with construction metals and CMM Composites, anchor Refinery Hubs on a **pure Rocky body** and avoid stacking Industrial or Military facilities on that same body.

## 5. Key Station Service Unlocks

- **Universal Cartographics:** Strong link to a Satellite, Communication Station, or Exploration Hub.
- **Vista Genomics:** Strong link to a Relay Station, Research Bio / Medical Installation, or Scientific Hub.
- **Shipyard & High-Tier Outfitting:** Large landing pad port (Coriolis, Orbis, Ocellus, Large Planetary Port) plus elevated system **Tech Level** (`35+` recommended for full stock).
- **Black Market:** Criminal Outpost or Pirate Base installation (reduces system Security).
