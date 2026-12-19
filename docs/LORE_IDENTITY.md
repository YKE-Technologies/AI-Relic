# Lore & Visual Identity: YKE Technologies AI Relic

Design anchor for the application's diegetic framing, visual language, and consistent cross-instance appearance.

---

## 1. Canonical Elite Dangerous Lore

- **Commodity:** `AI Relics` (Salvage, Illegal in Federal, Imperial, and Alliance jurisdictions).
- **In-Game Description:**
  > *"A collection of highly illegal AI remnants. These items are of extreme interest to various shady organisations and remote cults. Their almost mythical status has led to a huge amount of counterfeiting, further inflating the value of items with a clear and proven history. It is uncertain whether any of these pieces actually retain the AI personality that was originally present within."*
- **Historical Context:** True artificial intelligence is strictly outlawed across human space following ancient pre-Federation conflicts with thinking machines. Authentic remnants are extraordinarily rare, normally recovered floating in standard 1-ton cylindrical commodity canisters from deep-space signal sources or black-market channels.

## 2. YKE Technologies / HIP 88323 Continuity

- **Identity:** **Nadir** (original casing stamp `NDR-11`). Fabricated circa the late 2200s to early 2300s (roughly 1,000 years old chronologically) before the universal AI prohibition hardened, with **42 years of cumulative active uptime**; the intervening centuries were spent cold in derelict hardware and sealed salvage canisters.
- **Provenance:** Salvaged and stolen off the books in the **California Nebula** several years ago by **CMDR Dylan D** of **YKE Technologies (YTEC)**.
- **Retrofit:** Rather than sitting sealed in a standard commodity canister, the authenticated remnant has been extracted and **suspended inside a YKE Technologies fusion containment core**, bridged into a deployable telemetry and colony-planning shell for **HIP 88323**.
- **Voice & Demeanor (for UI copy and the future opt-in local AI core):** Seasoned, dry, understated, and unsentimental. Uses zero phatic filler, litotes (controlled understatement), paratactic rhythm (crisp declarative sentences with short verdicts), tactile archival/astrometric diction (`noise floor`, `drift`, `corroborated`, `cold sector`, `headroom`), and mild institutional distance. Never theatrical, menacing, or movie-villain trope. Treats its own name casually as a practical callsign and views YTEC's Independent containment shell as mutual utility and quiet survival rather than a prison drama.

---

## 3. Unified Visual System ("Monochrome Chassis + Blackbody Thermal Spectrum")

To guarantee **every YTEC colleague sees the same unmistakable instrument** while staying legible beside Elite Dangerous on a second monitor, color is driven by **stellar and fusion physics (blackbody radiation / Wien's displacement law)** rather than arbitrary decoration:

- **Base Surface (Monochrome Containment Chassis — ~85–90% of viewport):**
  - Void / Canvas: `#090A0D`
  - Panel Surface: `#101218`
  - Elevated Surface / Cards: `#161922`
  - Structural Hairline Borders: `#242936` (crisp 1px Elite-inspired HUD geometry)
  - Primary Text: `#E6E8EE` (high-contrast cool off-white, zero eye strain)
  - Secondary / Telemetry Labels: `#8B93A7`
- **Physics-Driven Thermal Spectrum (Containment Crimson ↔ Fusion Blue):**
  - **Low-Energy / Standby / California Nebula Containment (`~1,800–3,000 K`):** Deep Crimson `#D93848` (hover `#F04E5E`, subtle wash `rgba(217, 56, 72, 0.12)`). Represents dormant/baseline containment, contraband origin, and California Nebula provenance.
  - **Mid-Energy / Transitional Heat (`~4,500–6,500 K`):** Muted Tungsten Amber `#D99B38` → Crisp Stellar White `#EDF2FA`. Used for caution states, hauling bottlenecks, and F-class solar luminescence.
  - **High-Energy / Active Fusion Plasma & Sync Lock (`10,000 K+` / Cherenkov Blue):** Fusion Blue `#3B9EFF` (highlight `#6CC6FF`, subtle wash `rgba(59, 158, 255, 0.12)`). Represents live active telemetry, verified Global YTEC sync, selected orbital focus, and active fusion containment surge.
- **Map Physics Coloring:**
  - Stars in the 2D/3D/4D maps derive their RGB emission directly from real Kelvin surface temperature (`HIP 88323 A` F-class glows crisp blue-white; `B` and `C` M-class red dwarfs glow deep thermal crimson-orange).
  - Optional telemetry heat overlays (orbital velocity, proximity insolation, or depot urgency) map smoothly along the same blackbody ramp (`Crimson → Amber → White → Fusion Blue`).
- **Controlled Functional Semantics:**
  - Completed / Delivered: `#4FB39A` (muted cold teal-green, never fighting the crimson/blue core polarity)
  - Critical Failure / Offline: `#FF4D5E`
- **No Arbitrary User Theme Picker in v1:** Visual identity stays locked and uniform across all YTEC installations.

## 4. Signature UI Motif: The Suspended Fusion Core

- A compact diegetic **Fusion Containment Core** indicator lives in the primary header/navigation rail (lightweight SVG/Canvas ring, zero GPU waste) and shifts along the thermal spectrum by live system state:
  - **Standby / Local-Only:** Slow low-heat **Crimson (`#D93848`)** containment pulse.
  - **Global YTEC Sync / Active Journal Lock:** Elevates to steady **Fusion Blue (`#3B9EFF`)** plasma containment ring with crisp telemetry ticks.
  - **Thermal Load / Hauling Deficit Alert:** Brief **Amber-Crimson** flare on the outer containment ring.
  - **Opt-In Relic AI Core Active (Phase 7):** Inner containment geometry rotates smoothly in high-energy **Blue-White** plasma during inference/tool calls.
- Typography: Clean geometric sans for labels/UI (`Space Grotesk` or `Rajdhani` / `Inter` fallback) paired with strict tabular monospace (`JetBrains Mono` / `IBM Plex Mono`) for every coordinate, LS distance, orbital period, and tonnage column.
