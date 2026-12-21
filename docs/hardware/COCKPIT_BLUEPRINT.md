# AI-Relic Cockpit Hardware Blueprint (Stage 1 & Stage 2)

Modular, ultra-low-budget plan to build an **Elite Dangerous Flight Control Chair & AI-Relic Telemetry Console** in real life. Every part is designed so **Stage 1 components carry directly into Stage 2** with zero wasted spend.

Related: [LORE_IDENTITY.md](../LORE_IDENTITY.md) (monochrome chassis & blackbody thermal spectrum) · [SITE_MAP.md](../SITE_MAP.md) (app workspaces & telemetry targets) · [HOME.md](../HOME.md) (docs index)

---

## Core Design Principles

1. **Geometry first, finish later:** What makes the Elite Dangerous cockpit chair feel real is hand placement (chair-mounted throttle left, stick right, angled inward ~10°–15°) and physical toggles beside your palms, not expensive racing seats.
2. **Zero throwaway parts:** Stage 1 uses the exact same microcontroller (`RP2040`), switches, and rotary encoders that drop into Stage 2's 3D-printed enclosure and custom PCB.
3. **CAD before cutting:** Measure your actual chair bolt holes and desk clearance first, model the brackets parametrically in 3D CAD ($0), and verify reach angles before spending a dollar.
4. **Dual-channel USB-C:** One cable carries both standard **USB HID Gamepad** inputs (direct Elite Dangerous keybinds, zero drivers) and a **USB CDC Serial** link to AI-Relic (4D map time-scrubbing, Local/Global layer switch, live telemetry LEDs/OLED).

---

## Stage 1: Chair-Mounted Deck & First USB-C Switch Pod (~$10–$25)

**Goal:** Turn an existing office chair into a functional chair-mounted flight cockpit with real physical toggles, rotary encoders, and optional $0 side MFDs.

### 1A. Mechanical: Chair-Mounted Armrest Pods
- **Under-Seat Anchor:** Most office chairs bolt their armrests into the underside of the seat pan with 2–4 `M6` or `M8` bolts. Reusing those existing bolt holes gives rock-solid mounting without buying a $150 sim frame.
- **Deck Plates:** Cut two compact side platforms from reclaimed `1/2"` (12 mm) plywood, MDF, or scrap `2×4` framing:
  - **Left Deck:** Throttle base + angled inner ledge for **Pod L (Ship Systems)**.
  - **Right Deck:** Flight stick base + angled inner ledge for **Pod R (AI-Relic & Navigation)**.
  - Toe both decks inward **10°–15°** so your wrists stay neutral when seated.
- **Entry & Desk Clearance:** Either mount the decks on simple steel L-brackets with wingnuts (quick remove) or a single-bolt pivot/latch so one armrest swings outward when getting in and out of the chair.

### 1B. Electronics: $4 RP2040 Dual-Mode Controller
A single **Raspberry Pi Pico** or **RP2040-Zero** (~$4) has 26 GPIO pins, native USB, and runs CircuitPython, Arduino-Pico, or Rust (`embassy-rp`).

**Starter Pod Layout (14–16 controls, direct-wired with no PCB needed yet):**
- **6 Toggle Switches (SPST / mini toggles):**
  1. Landing Gear
  2. Cargo Scoop
  3. Hardpoints
  4. Night Vision
  5. Silent Running (guarded toggle if available)
  6. AI-Relic Layer Switch (`Local Sandbox` ↔ `Global YTEC`)
- **4–6 Momentary Pushbuttons:**
  - Supercruise / Hyperspace jump
  - Orbit Lines / FSS toggle
  - AI-Relic Quick View Jumps (`Dashboard`, `3D Map`, `Construction`, `Comms`)
- **2 Rotary Encoders (`EC11` with push-click):**
  - Encoder 1: Rotate = 4D Map epoch scrub (`±1H` / `±1D`), Press = Snap to Live Now
  - Encoder 2: Rotate = Cycle workspace / UI scale / audio volume, Press = Mute SFX/Music

**Stage 1 Wiring & Faceplate (Zero-Cost Enclosure):**
- Cut a starter faceplate from rigid cardboard, foamboard, or thin `1/8"` hardboard using the exact Stage 2 cutout template.
- Wire each switch directly between a GPIO pin and `GND` (internal pull-ups enabled in firmware — zero external resistors needed for up to ~20 inputs).
- **Firmware USB Endpoints:**
  - `HID Gamepad`: 32 virtual buttons mapped directly inside Elite Dangerous Controls.
  - `CDC Serial (115200 baud, newline JSON)`: Lightweight local protocol for AI-Relic (e.g., `{"cmd":"set_layer","layer":"global"}`, `{"cmd":"scrub_epoch","delta_s":3600}`).

### 1C. $0 Side MFD (Optional Spare Phone / Tablet)
- Mount any old spare smartphone or tablet on a scrap-wood or bent-wire bracket angled beside your throttle or stick.
- Serves a read-only local AI-Relic companion HUD view over your home LAN (active depot progress, ship cargo bar, docked market, HIP 88323 status) for **$0**.

### Stage 1 Budget Estimate

| Item | Qty | Estimated Cost | Salvage / Zero-Cost Alternative |
| :--- | :---: | :---: | :--- |
| Raspberry Pi Pico / RP2040-Zero | 1 | ~$4–$6 | Any spare Arduino Pro Micro / ESP32-S3 |
| Mini SPST toggle switches | 6–10 | ~$5 | Salvaged appliance / electronics toggles |
| Momentary pushbuttons (12 mm) | 4–6 | ~$3 | Salvaged tactile switches / keyboard switches |
| EC11 rotary encoders w/ knobs | 2 | ~$3 | Start with 1 encoder, add 2nd later |
| Hookup wire & USB-C data cable | 1 set | ~$0–$3 | Salvaged Ethernet / Cat5 solid-core pairs |
| Armrest wood + M6/M8 bolts/brackets | 1 set | ~$0–$10 | Scrap plywood / reclaimed furniture bolts |
| **Stage 1 Total** | | **~$10–$25** | **Lower if salvaging wood & wire** |

---

## Stage 2: Backlit Containment Faceplates, Fusion Core Ring & Custom PCB

**Goal:** Upgrade the exact same Stage 1 switches and microcontroller into a permanent, diegetic **YKE Technologies Containment Chassis** with live blackbody thermal feedback and clean single-board internals.

### 2A. Parametric Containment Enclosure (3D CAD -> 3D Print or Laser Cut)
- Modeled parametrically in **Build123d** (using the CAD and Simulation plugin) to bolt straight onto Stage 1's armrest mount pattern.
- **Visual DNA ([LORE_IDENTITY.md](../LORE_IDENTITY.md)):**
  - Matte charcoal body (`#101218`) with crisp 45° chamfered edges and recessed switch wells (prevents accidental bumps).
  - Ergonomic **20°–30° wedge angle** toward your seated line of sight.
  - Rear recessed **USB-C pass-through** with internal cable strain relief.
  - **Modular Faceplate:** Swappable top plate secured with 4× `M3` screws so you can change button layouts later without reprinting the whole housing.
- **Backlit Legends on a Budget:** Print white-on-black switch labels on transparency film or thin vellum paper sandwiched under a clear scrap-acrylic sheet (or 3D-print a thin 0.4 mm diffuser layer) lit from underneath by 2–3 low-current LEDs.

### 2B. Live Suspended Fusion Core Ring & Telemetry OLED
Driven over the same Stage 1 USB-C cable via AI-Relic's serial link (Rust reads `Status.json`, `Cargo.json`, and active layer, then pushes compact state frames to the RP2040):

- **Fusion Core Thermal LED Ring (`WS2812B`, 8 or 12 LEDs, ~$2–$3):**
  - Mounted behind a smoked/frosted circular diffuser inset on the pod face, using just **1 GPIO pin**.
  - Maps live AI-Relic & ship state onto the canonical blackbody thermal spectrum:
    - **Standby / Local Sandbox:** Deep Crimson (`#D93848`) slow pulse
    - **Thermal Alert / Ship Overheat / Under Attack:** Amber (`#D99B38`) / Crimson fast pulse
    - **Sync Lock / Global YTEC Connected:** Fusion Blue (`#3B9EFF`) steady containment ring
    - **Docked / Landing Gear Down:** Survey Emerald (`#4FB39A`) accent segment
- **Mini Telemetry OLED (`0.96"` SSD1306 or `1.3"` SH1106 I2C, ~$3–$4):**
  - Uses just **2 GPIO pins** (`SDA`, `SCL`).
  - Displays crisp monospace HUD lines: current system (`HIP 88323`), cargo fill (`512 / 720 t`), active depot progress (`74%`), and live Galactic Standard Time (`GST`).

### 2C. Custom 2-Layer Switch Matrix PCB (KiCad)
Replaces the Stage 1 hand-wired bundle with a clean, repeatable board:
- **Footprint:** Under `100 mm × 100 mm` to qualify for the cheapest 2-layer fabrication tier (~$2 + shipping for 5 boards, enough for both Left and Right pods plus spares).
- **Circuit:**
  - `4 × 5` key/toggle switch matrix (up to 20 inputs using 9 GPIO pins) with `1N4148` anti-ghosting diodes so latched toggle switches never ghost momentary buttons.
  - Dedicated footprints for 2× `EC11` rotary encoders (with optional `100 nF` hardware debounce caps).
  - 4-pin header for I2C OLED (`3V3`, `GND`, `SCL`, `SDA`).
  - 3-pin header for `WS2812B` Fusion Core LED ring (`5V`, `GND`, `DIN` + `330 Ω` series resistor).
  - Socketed female pin headers for the **RP2040-Zero / Pico** so you can unplug and reuse the exact Stage 1 board without desoldering.

### Stage 2 Upgrade Budget Estimate

| Item | Qty | Estimated Cost | Notes |
| :--- | :---: | :---: | :--- |
| WS2812B 8-LED or 12-LED ring | 1 | ~$2–$3 | 1 GPIO pin; Fusion Core status ring |
| 0.96" or 1.3" I2C OLED display | 1 | ~$3–$4 | 2 GPIO pins; live cargo / depot / GST |
| 1N4148 diodes + headers (matrix) | 1 pack | ~$2 | Prevents toggle-switch ghosting |
| Custom 2-layer PCB (≤100×100 mm) | 5 pcs | ~$2–$8 (+ship) | Covers Pod L, Pod R, and spares |
| 3D-printed enclosure (PLA / PETG) | 1 pod | ~$3–$6 filament | Local printer, library, or maker space |
| M3 screws & optional brass inserts | 1 set | ~$2–$4 | Modular faceplate attachment |
| **Stage 2 Upgrade Total** | | **~$15–$30** | **Reuses 100% of Stage 1 electronics** |

---

## Next Step (Before Spending Anything)

1. Measure your current chair's under-seat armrest bolt spacing, armrest height, and desk underside clearance.
2. Inventory any existing gear (HOTAS/joystick, spare phone/tablet, hand tools, 3D printer access).
3. Model the Stage 1 armrest deck and pod wedge in 3D CAD first, inspect it in the live 3D viewport, and lock dimensions before cutting wood or ordering parts.
