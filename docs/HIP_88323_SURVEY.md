# HIP 88323 Astronomical & Orbital Bounds Survey

Baseline physical measurements for **HIP 88323** used to calibrate the 2D Orrery and 3D/4D Cartographic Map math engine.

- **System Name:** `HIP 88323`
- **SystemAddress (`id64`):** `560182888811`
- **Galactic Coordinates (`StarPos`):** `[-253.4375, 138.15625, 47.375]` LY
- **Body Counts:** 38 physical bodies (3 stars, 35 planets/moons; 27 landable) + 4 explicit barycentres + implicit root (`Null: 0`) = 43 orbital tree nodes.
- **Data Provenance:** `SystemAddress` and `StarPos` verified against local Elite Dangerous journals (which contained 3 recent log files and 0 `Scan` events for HIP 88323, confirming the need for a bundled/server baseline). Full Keplerian body elements pulled read-only from the public Spansh dump for `560182888811`.

---

## 1. Unit Normalization Rules

The internal orbital engine (`f64`) normalizes **all** inputs to SI meters (`m`), seconds (`s`), and radians (`rad`):

| Quantity | ED `Scan` Journal | Spansh Dump JSON | Internal Engine (`f64`) |
| :--- | :--- | :--- | :--- |
| `SemiMajorAxis` | meters (`m`) | astronomical units (`AU`) | meters (`m`), `1 AU = 149_597_870_700.0 m` |
| `OrbitalPeriod` | seconds (`s`) | Earth days (`d`) | seconds (`s`), `1 d = 86_400.0 s` |
| Planet `Radius` | meters (`m`) | kilometers (`km`) | meters (`m`), `× 1_000.0` |
| Star `Radius` | meters (`m`) | `solarRadius` ($R_\odot$) | meters (`m`), `1 R_sun = 695_700_000.0 m` |
| Ring `InnerRad` / `OuterRad` | meters (`m`) | meters (`m`) | meters (`m`) |
| `AxialTilt` | radians (`rad`) | radians (`rad`) | radians (`rad`) |
| Orbital Angles (`i`, `ω`, `Ω`, `M₀`) | degrees (`°`) | degrees (`°`) | radians (`rad`) |

### Calibrated Elite Dangerous Orbital Sign Convention
Empirical calibration against HIP 88323's simultaneous multi-moon scan groups (`BC 1 a..f` and `BC 2 a, d, e`, cosine residual `< 0.005`) confirms that in Elite Dangerous's Y-up reference frame, true anomaly $\nu$ progresses clockwise relative to `AscendingNode` ($\Omega$) and `Periapsis` ($\omega$), giving argument of latitude $u = \omega - \nu$ (with $M(t) = M_0 + \frac{2\pi}{T}(t - t_0)$). Note that ED `Scan` events log scalar `AxialTilt` in radians (e.g., `BC 2` is tilted `-1.516 rad` / `-86.86°`) without a 3D pole azimuth angle.

---

## 2. Measured Extremes & Dynamic Range

These are the real spatial and temporal edges that broke naive 3D renderers and dictate our math design:

- **Smallest body radius:** `HIP 88323 C 4 a` (Rocky moon) = **`637.84 km`** (`6.378 × 10^5 m`)
- **Largest planet radius:** `HIP 88323 BC 1` (Class III gas giant) = **`77,147.95 km`** (`7.715 × 10^7 m`)
- **Largest star radius:** `HIP 88323 A` (F White Star) = **`2.2834 R_sun`** (`~1,588,552 km` = `1.589 × 10^9 m`)
- **Largest ring outer radius:** `HIP 88323 BC 2 B Ring` = **`368,810 km`** (`3.688 × 10^8 m`)
- **Tightest semi-major axis (single hop):** `HIP 88323 C 5` around `barycentre 41` = **`0.00002952 AU`** (`4,415.6 km` = `4.416 × 10^6 m`, only ~3× its own `1,485 km` radius)
- **Tightest moon orbit around a planet:** `HIP 88323 C 4 a` around `C 4` = **`0.00003221 AU`** (`4,819.3 km` = `4.819 × 10^6 m`)
- **Widest semi-major axis (single hop):** `barycentre 2 (BC)` around root `Null: 0` = **`33.2079 AU`** (`4.968 × 10^12 m` = `16,571 LS`)
- **Primary star to BC separation (`A` ↔ `BC`):** mean **`53.0503 AU`** (`26,472 LS`), periapsis `49.007 AU` (`24,455 LS`), apoapsis `57.093 AU` (`28,490 LS`), `e = 0.076209`
- **Farthest measured body from Star A (`distanceToArrival`):** `HIP 88323 BC 2 d` = **`28,678.76 LS`** (`~57.47 AU` = `8.598 × 10^12 m`)
- **Theoretical maximum system span (apoapsis reach of `BC 2 e` from Star A):** **`~60.1 AU`** (`~30,000 LS` ≈ `9.0 × 10^12 m`)
- **Steepest orbital inclinations:**
  - `HIP 88323 C 4 a`: **`+74.95°`** (near-polar moon)
  - `HIP 88323 A 6 a`: **`-55.53°`**
  - `HIP 88323 B` & `C` around `barycentre 2`: **`+43.71°`** (heavily tilted binary red dwarfs)
  - `HIP 88323 A` & `barycentre 2` around root: **`+11.06°`**
- **Highest eccentricities:** `C 5`/`C 6` (`e = 0.1829`), `BC 2 b`/`BC 2 c` (`e = 0.1780`), `A`/`barycentre 2` (`e = 0.0762`)
- **Fastest orbital period:** `HIP 88323 C 4 a` = **`0.3155 days`** (`7.57 hours`)
- **Slowest orbital period:** `A` & `barycentre 2` = **`98,484.40 days`** (`269.64 years`)

### Resulting Ratios
- **Max system span / smallest body radius:** `~1.41 × 10^7 : 1` (exceeds GPU `float32` 7-digit precision)
- **Max system span / Commander height (`1.8 m`):** **`~5.0 × 10^12 : 1`** (~12.7 orders of magnitude)
- **Widest single orbit / tightest single orbit:** `1.125 × 10^6 : 1`
- **Slowest orbital period / fastest orbital period:** `3.12 × 10^5 : 1`

---

## 2B. Full Lower-Bound Scale Ladder (Commander to System Edge)

| Entity Class | Reference Example | Typical Scale (meters) |
| :--- | :--- | :--- |
| Commander (on foot) | Pilot in suit | `~1.8 m` |
| SRV | Scarab / Scorpion | `~5–6 m` (fits 6×6 m bay) |
| Small Ship | Sidewinder Mk I | `14.9 m` L × `21.3 m` W × `5.4 m` H |
| Large Hauler | Type-9 Heavy / Panther Clipper Mk II | `117.4 m` / `146.9 m` L |
| Largest Pilotable Ship | Beluga Liner | `209.1 m` L × `131.6 m` W × `38.6 m` H |
| Orbital Outpost / Surface Settlement | Odyssey settlements, Outposts | `~300 m – 1,200 m` |
| Starport / Planetary Port | Coriolis (~2 km), Planetary Port (~2–4 km) | `~2,000 m – 4,000 m` |
| Fleet Carrier | Drake-Class Carrier | `~3,200 m` L × `~729 m` W |
| Large Ringed Starport | Orbis Starport | `~4,000 m – 8,000 m` |
| Smallest System Body | `HIP 88323 C 4 a` (radius) | `6.378 × 10^5 m` (`638 km`) |
| Farthest System Edge | `HIP 88323 BC 2 e` apoapsis from `Star A` | `~9.0 × 10^12 m` (`~30,000 LS`) |

### `f64` Precision Proof at System Edge
- IEEE 754 `f64` provides 53 bits of significand (~15–17 decimal digits).
- At `9.0 × 10^12 m` from origin, one `f64` step (ULP) is `2^(43 - 52) ≈ 0.00195 m` (**~2 millimeters**).
- Therefore, a single `f64` hierarchical tree handles the entire `5 × 10^12 : 1` ladder (Commander to outer gas giant) with millimeter accuracy without 128-bit math. Precision loss occurs **only** when casting to GPU `float32` (whose ULP at `9.0 × 10^12 m` is ~1,048 km), which is completely eliminated by subtracting the camera's `f64` world position (Floating Origin) before casting to `float32`, and attaching surface/orbital entities in local parent coordinates (body lat/lon/alt or station/carrier offset).

---

## 3. Architectural Hierarchy (Two Distant Sub-Systems)

HIP 88323 splits physically into **two compact clusters separated by ~26,000+ LS**, which directly drives our camera focus presets (`System Overview`, `Cluster A`, `Cluster BC`):

```text
Null 0 (System Barycentre, root)
├── Star 1: HIP 88323 A [F White, 2.28 R_sun, a=19.84 AU, i=11.06°, T=269.6 yr]
│   ├── 5:  A 1   (HMC, Landable, 157 LS, a=0.315 AU)
│   ├── 6:  A 2   (HMC, Landable, 283 LS, a=0.567 AU)
│   │   └── 7: A 2 a (Rocky, Landable, a=0.000463 AU, i=9.39°, T=3.00 d)
│   ├── 8:  A 3   (HMC, 378 LS, a=0.757 AU)
│   ├── Null 9: barycentre 9 (a=1.353 AU, T=506.9 d)
│   │   ├── 10: A 4 (HMC, 676 LS, a=0.00148 AU, T=31.48 d)
│   │   └── 11: A 5 (HMC, 674 LS, a=0.00187 AU, T=31.48 d)
│   ├── 12: A 6   (HMC, 1,103 LS, a=2.209 AU)
│   │   └── 13: A 6 a (Rocky, Landable, a=0.00386 AU, i=-55.53°, T=38.74 d)
│   ├── 14: A 7   (Water world, 2,074 LS, a=4.166 AU)
│   └── 15: A 8   (HMC, 1 Rocky ring [12,097–40,900 km], 3,496 LS, a=7.100 AU)
│
└── Null 2: barycentre 2 [a=33.21 AU, i=11.06°, T=269.6 yr, ~26,200+ LS from A]
    ├── Star 3: HIP 88323 B [M Red Dwarf, 0.64 R_sun, a=0.336 AU, i=43.71°, T=355.1 d]
    │   ├── 21: B 1 (Metal-rich, Landable, a=0.0171 AU, T=1.19 d)
    │   ├── 22: B 2 (HMC, Landable, a=0.0418 AU, T=4.51 d)
    │   └── 23: B 3 (HMC, Landable, a=0.1298 AU, T=24.73 d) [~26,164 LS; Kuleshov Mines nearby]
    │
    ├── Star 4: HIP 88323 C [M Red Dwarf, 0.42 R_sun, a=0.561 AU, i=43.71°, T=355.1 d]
    │   ├── 36: C 1 (HMC, Landable, a=0.0176 AU, T=1.60 d)
    │   ├── 37: C 2 (HMC, Landable, a=0.0251 AU, T=2.72 d)
    │   ├── 38: C 3 (HMC, Landable, a=0.0331 AU, T=4.11 d)
    │   ├── 39: C 4 (HMC, Landable, a=0.0457 AU, T=6.68 d)
    │   │   └── 40: C 4 a (Rocky, Landable, r=638 km, a=0.0000322 AU, i=74.95°, T=7.57 hr)
    │   ├── Null 41: barycentre 41 (a=0.0653 AU, T=11.41 d)
    │   │   ├── 42: C 5 (HMC, Landable, a=0.0000295 AU, e=0.183, T=17.71 hr)
    │   │   └── 43: C 6 (HMC, Landable, a=0.0000346 AU, e=0.183, T=17.71 hr)
    │   ├── 44: C 7 (HMC, Landable, a=0.0825 AU, T=16.20 d)
    │   └── 45: C 8 (HMC, Landable, a=0.1179 AU, T=27.68 d)
    │
    ├── 46: BC 1 [Class III Gas Giant, r=77,148 km, 1 Rocky ring [127,290–349,950 km], a=3.168 AU, T=6.43 yr]
    │   └── 48..53: BC 1 a..f (6 Landable Rocky moons, a=0.00623..0.04439 AU, T=3.50..66.67 d)
    │
    └── 54: BC 2 [Class III Gas Giant, r=74,938 km, 2 rings [116,070–368,810 km], a=6.013 AU, T=16.82 yr]
        ├── 57: BC 2 a (Rocky, Landable, a=0.0281 AU, T=28.78 d)
        ├── Null 58: barycentre 58 (a=0.0381 AU, T=45.51 d)
        │   ├── 59: BC 2 b (Icy, Landable, a=0.0000722 AU, e=0.178, i=5.47°, T=2.02 d)
        │   └── 60: BC 2 c (Icy, Landable, a=0.0000728 AU, e=0.178, i=5.47°, T=2.02 d)
        ├── 61: BC 2 d (Icy, Landable, a=0.0478 AU, T=63.78 d)
        └── 62: BC 2 e (Icy, Landable, a=0.0714 AU, T=116.59 d)
```

### Barycentre Parent Reconstruction Rule
Spansh dumps store explicit `Barycentre` nodes with `parents: []`. When importing Spansh data, reconstruct each barycentre's parent by reading the next entry after `{"Null": baryId}` in any of its children's `parents` array:
- `Null 2` → parent `Null 0` (from `B`, `C`, `BC 1`, `BC 2`)
- `Null 9` → parent `Star 1` (from `A 4`, `A 5`)
- `Null 41` → parent `Star 4` (from `C 5`, `C 6`)
- `Null 58` → parent `Planet 54` (from `BC 2 b`, `BC 2 c`)

---

## 4. Direct Engineering Implications for the 3D/4D Map

1. **Cluster-first camera presets are mandatory:** Because Star A (`0–3,500 LS`) and Cluster BC (`26,148–28,679 LS`) are separated by a ~22,600 LS empty gap, the 3D view needs instant camera focus presets (`Whole System`, `Star A`, `Cluster BC`, `BC 1 / BC 2 Gas Giants`, plus click-to-focus any body).
2. **Hierarchical non-clipping compression:** Simple global `log(r)` around root `Null 0` would still crush `C 5`/`C 6` (4,416 km apart) and `C 4 a` (4,819 km from `C 4`) inside their parent visual meshes. Compression must be applied **per parent frame** with a guaranteed minimum clearance radius `r_visual >= parent_visual_radius + ring_outer_visual + clearance` so binary pairs (`A 4/A 5`, `C 5/C 6`, `BC 2 b/c`) and tight moons never clip.
3. **Multi-scale time playback:** With periods spanning `7.57 hours` (`C 4 a`) to `269.6 years` (`A` ↔ `BC`), the 4D time scrubber needs stepped speed presets (`Live 1×`, `1 hr/s`, `1 day/s`, `10 days/s`, `1 yr/s`) plus direct date/time jump rather than a single linear slider.
4. **Precision rule:** All Keplerian propagation, parent-chain composition, and body-to-body LS distance queries run in `f64`. Conversion to GPU `f32` occurs only after either hierarchical display compression or camera-relative Floating Origin subtraction (`pos_f64 - camera_f64`).

---

## 5. Colonisation Slot Survey (In-Game System Architect View, 2026-12-18)

Hand-read from the in-game colonisation view and seeded into `orbitalSlots` / `surfaceSlots` in [data/hip_88323_baseline.json](../data/hip_88323_baseline.json). Bodies not listed (barycentres) have no slots.

**System total: 56 orbital + 58 surface = 114 slots.**

| Group | Body (id) | Orbital | Surface | In use (per survey) |
| :--- | :--- | ---: | ---: | :--- |
| A | A star (1) | 3 | 0 | |
| A | A 1 (5) | 2 | 0 | |
| A | A 2 (6) | 1 | 4 | |
| A | A 2 a (7) | 1 | 2 | 2 surface |
| A | A 3 (8) | 1 | 0 | |
| A | A 4 (10) | 1 | 0 | |
| A | A 5 (11) | 2 | 0 | |
| A | A 6 (12) | 1 | 0 | |
| A | A 6 a (13) | 1 | 2 | 2 surface |
| A | A 7 (14) | 1 | 0 | |
| A | A 8 (15) | 1 | 0 | |
| B | B star (3) | 3 | 0 | |
| B | B 1 (21) | 2 | 0 | |
| B | B 2 (22) | 2 | 0 | |
| B | B 3 (23) | 2 | 3 | 2 orbital |
| BC 1 | BC 1 (46) | 1 | 0 | |
| BC 1 | BC 1 a (48) | 0 | 1 | |
| BC 1 | BC 1 b (49) | 2 | 3 | |
| BC 1 | BC 1 c (50) | 2 | 3 | |
| BC 1 | BC 1 d (51) | 1 | 3 | |
| BC 1 | BC 1 e (52) | 2 | 4 | |
| BC 1 | BC 1 f (53) | 1 | 3 | |
| BC 2 | BC 2 (54) | 1 | 0 | |
| BC 2 | BC 2 a (57) | 2 | 1 | |
| BC 2 | BC 2 b (59) | 1 | 3 | |
| BC 2 | BC 2 c (60) | 0 | 3 | |
| BC 2 | BC 2 d (61) | 1 | 2 | |
| BC 2 | BC 2 e (62) | 1 | 2 | |
| C | C star (4) | 2 | 0 | 1 orbital |
| C | C 1 (36) | 2 | 0 | |
| C | C 2 (37) | 3 | 2 | |
| C | C 3 (38) | 1 | 2 | 1 orbital + 1 surface |
| C | C 4 (39) | 2 | 3 | |
| C | C 4 a (40) | 2 | 2 | 1 orbital |
| C | C 5 (42) | 1 | 3 | |
| C | C 6 (43) | 1 | 3 | |
| C | C 7 (44) | 1 | 2 | |
| C | C 8 (45) | 2 | 2 | |

**Occupancy:** 9 of 114 slots in use per the survey (5 orbital, 4 surface; 105 free). Occupancy is derived live from stations and depots rather than stored here. Two survey vs. telemetry mismatches are open:

- **B 3:** survey reports both orbital slots filled; local telemetry only knows one (`Friend Enterprise` construction site).
- **C 4 a vs C 5:** survey reports one C 4 a orbital in use and nothing on C 5, but the `Lee's Inheritance` construction depot is attributed to body 42 (`C 5`). Either the depot's body attribution or the survey line needs correcting.
