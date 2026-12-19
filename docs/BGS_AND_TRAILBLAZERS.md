# Elite Dangerous: BGS vs. Trailblazers Colonisation (HIP 88323 Architecture Guide)

Reference guide for **YKE Technologies (YTEC)** architects and commanders explaining the exact boundary and feedback loops between **Trailblazers Colonisation** (static system architecture you build) and the **Background Simulation / BGS** (dynamic daily tick simulation).

---

## 1. Core Distinction: Architecture vs. Daily Simulation

| Dimension | Trailblazers Colonisation (Permanent Architecture) | Background Simulation / BGS (Daily Tick) |
| :--- | :--- | :--- |
| **What it governs** | What economies, services, pads, population ceiling, and stat sliders exist in HIP 88323. | Which Minor Faction owns each port/settlement, faction Influence (`%`), and active system states. |
| **How it changes** | Completing orbital & surface construction slots (`Space/PlanetaryConstructionDepot`). | Daily BGS tick driven by player activity buckets (Trade, Missions, Bounties, Exploration, Combat). |
| **Market impact** | Sets **which commodities** exist (Base Override `1.0` + Strong Links `0.4+` + Weak Links `0.05`) and baseline stock volume (`Development Level` & `Population`). | Multiplies or throttles **current supply, demand, and prices** via Economic States (`Boom`, `Investment`, `Bust`, `Famine`). |
| **Security impact** | Sets the permanent **Security slider** baseline (Security Stations / Military Installations vs industrial/anarchy drain). | Shifts active security states (`Civil Liberty`, `Civil Unrest`, `Lockdown`, `Pirate Attack`) based on bounties vs crime. |
| **Can one rewrite the other?** | BGS **cannot** rewrite Strong/Weak economy links or delete built facilities. | Trailblazers **does not** directly win a BGS War/Election or lock Influence to 100%, though Population & sliders change how fast Influence moves. |

---

## 2. How Trailblazers Sliders Interface With BGS

Every facility in `data/trailblazers_catalog.json` shifts six system-wide sliders that directly shape HIP 88323's BGS behavior:

1. **Population & Max Population (BGS Inertia / Bucket Resistance):**
   - Newly colonised systems start in a **micro-population bucket** where a few commanders can swing faction Influence dramatically in a single tick.
   - Building population-raising ports/settlements pushes HIP 88323 into higher population buckets. Higher population increases market scale **and** adds BGS inertia, making HIP 88323 far harder for outside pilots or random pass-through traffic to accidentally flip.
2. **Development Level (Market Throughput & Outfitting Depth):**
   - Newly built ports start throttled. Raising Development Level (target `10-20+`) scales commodity supply/demand volumes and unlocks fuller shipyard/outfitting stock.
   - Combined low Development + low Security leaves the system vulnerable to BGS `Lockdown` and weak market recovery.
3. **Security (Law Enforcement & Anti-Lockdown Buffer):**
   - Heavy industrial and some military/pirate builds subtract Security. Letting Security go deeply negative invites Anarchy/criminal pressure, `Civil Unrest`, and `Lockdown` (which freezes markets and mission boards).
   - Dedicated Security Stations and Relay/Comms support keep Security positive and make `Civil Liberty` easier to sustain.
4. **Wealth & Standard of Living (Happiness, Boom/Investment Fuel, Weekly Architect Rewards):**
   - Higher Wealth and Standard of Living buffer against `Bust`, `Famine`, and `Outbreak`, boost baseline commodity margins, and improve system happiness.
   - Reciprocal feedback: active negative BGS states (`Famine`, `Outbreak`, `War`, `Lockdown`) temporarily drag down effective Standard of Living, Security, and market output until resolved.
5. **Tech Level (Service & Shipyard Unlocks):**
   - Controls high-tech module availability and shipyard stock depth (`Tech Level 35+` on a Large Pad port unlocks full shipyard tiers).

---

## 3. How BGS Directly Helps (or Hurts) HIP 88323 Construction

- **Self-Supplying Construction Goods (`Boom` / `Investment`):** Once HIP 88323 has clean **Refinery** ports (e.g., anchored on Rocky worlds with Strong Links and protected inside the Top-2 economy rule), keeping the controlling YTEC faction in **`Boom`** or **`Investment`** significantly multiplies local stock of Steel, Titanium, Aluminium, and CMM Composites, cutting Carrier jump trips for future builds.
- **Avoid `Lockdown` & `Bust` During Major Hauling Waves:** `Lockdown` disables Commodity Markets and Mission Boards until bounty hunters clear the state. Keep Security positive in your Trailblazers build plan and turn in local RES bounties (`HIP 88323` already has Standard and Low Resource Extraction Sites!).
- **Avoid Unintended `War` / `Election` Locks:** When two factions equalize Influence in HIP 88323, a 4-to-7-day Conflict locks their Influence and shifts mission boards to combat/election work. Watch the controlling faction's margin while turning in large volumes of cartographic data (e.g., newly mapped `BC 1 b/c/d` bio worlds!) or trade profits.
- **BGS Activity Buckets & Diminishing Returns:** Pushing Influence or Economic bars works best across **multiple distinct buckets** in the same tick rather than dumping into one:
  1. **Profitable Trade** (high-demand sales at your faction's controlled station),
  2. **`INF+` Missions** (courier, trade, donation),
  3. **Bounty Vouchers** (from HIP 88323 RES sites / Nav Beacon),
  4. **Universal Cartographics & Vista Genomics** (high-value exploration/exobiology sales once unlocked via Strong Link to Comms/Satellite/Relay/Medical/Research facilities).

---

## 4. HIP 88323 Strategic Notes From Live Scans

- **Exobiology / Vista Genomics Synergy:** Your scans confirmed `BC 1 b` (5 bio), `BC 1 c` (5 bio), and `BC 1 d` (4 bio) with `Stratum`, `Tubus`, `Frutexa`, `Tussock`, and `Bacterium`. Biological signals grant **`+0.4` Agriculture Strong Link** modifiers AND high-value Vista Genomics data for BGS Influence pushes once Vista Genomics is unlocked.
- **Geological / Refinery Synergy:** `B 1` (2 geo), `C 5` (3 geo), and `C 6` (3 geo) carry Geological signals (`+0.4` Extraction/Industrial Strong Link modifiers), while `BC 1 A Ring` carries `Serendibite` and `Musgravite` core hotspots.
- **Security Maintenance Anchor:** HIP 88323 already has active `Resource Extraction Site` and `Resource Extraction Site [Low]` signals plus a `Nav Beacon`, giving YTEC pilots an instant in-system bounty bucket to maintain Security and trigger `Civil Liberty`.
