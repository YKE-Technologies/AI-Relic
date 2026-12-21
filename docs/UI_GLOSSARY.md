# AI-Relic Shared UI Terminology & Component Glossary

Standard names for every shell region, page container, overlay, control, and data-visualization element in **AI-Relic**. Using the same vocabulary makes UI reviews, annotated captures (`ui-captures/`), and future chart/widget requests unambiguous.

---

## 1. App Shell (Persistent Frame)

| Term | Where It Lives | What It Does |
| :--- | :--- | :--- |
| **TitleBar** | Top strip (`h-11`, `TitleBar.tsx`) | Window drag bar, Fusion Core badge, system tag (`HIP 88323`), Galactic Standard UTC clock, Account Pill, Notification Bell, Settings cogwheel, Dev Camera button, UI Scale (`75%–125%`), Global/Local Layer Switch, and window controls. |
| **NavRail** | Left sidebar (`NavRail.tsx`) | Collapsible workspace navigation grouped into `Maps`, `Colony`, `System`, optional `Relic Core` (hidden when opted out), and bottom-pinned `Social`. |
| **StatusBar / Footer** | Bottom strip (`App.tsx`) | Compact single-line telemetry bar showing active CMDR, ship, system, cargo load, and Journal Watcher health. |
| **Workspace** | Main center canvas | The active top-level view selected in `NavRail` (e.g., `System Map`, `Construction`, `Carriers`, `Comms`). |
| **Inspector** | Right docked panel (`BodyInspector.tsx`) | Context-sensitive detail panel on `System Map` and `2D Orrery` that slides open when a body is clicked. |

---

## 2. Page Layout & Containers

| Term | Description | Example in AI-Relic |
| :--- | :--- | :--- |
| **Page Header** | Top banner inside a Workspace with title, 1-line subtitle, and summary pills. | `HIP 88323 Colony Construction` header |
| **Sub-Tab Bar** | Horizontal tab strip inside a Workspace switching sub-views. | `Hauling` / `Planning` / `Field Manual` inside `Construction` |
| **KPI Card** | Compact metric tile with a label, large tabular number, and 1-line context note. | `Tier 2 Construction Points`, `Blueprint Queue & Haulage` |
| **Panel (`.relic-panel`)** | Primary bordered card holding a list, form, or table. | `HIP 88323 Bodies (38)`, `Loadout Manifest` |
| **Inset Panel** | Darker recessed sub-card (`bg-[#090A0D]`) nested inside a Panel to group secondary data or controls. | Per-depot commodity breakdown, keybind rows |
| **Banner / Strip** | Full-width thin horizontal bar for live status, warnings, or context shortcuts. | `DockedStationBanner`, Depot Telemetry Banner in Comms |
| **Two-Pane Board** | Split layout with a narrower roster/list on the left and a detail editor on the right. | `PlanningTab` (`310px` body roster + architect workspace) |
| **Accordion / Collapsible Section** | Panel or group with a chevron header that folds closed and remembers state. | `NavRail` groups, `Star A / B / C` body groups, `4D Supercruise Transit Window` |

---

## 3. Overlays & Transient UI

| Term | Description | Example in AI-Relic |
| :--- | :--- | :--- |
| **Drawer** | Panel that slides in from the right edge over a Workspace without leaving the page. | `SourcingDrawer` (Spansh commodity lookup) |
| **Modal** | Full-screen or centered blocking overlay with a dark backdrop (`Esc` to close). | Dev `UiCaptureAnnotatorModal` |
| **Popover / Context Menu** | Small anchored floating menu attached to a specific button. | `NotificationBell` history dropdown, right-click Dev Capture Tools menu |
| **Toast** | Non-blocking temporary alert stacked in the bottom-right corner (`ToastViewport.tsx`), or native Windows toast when Alt-Tabbed. | `Construction Completed`, `Carrier Moved`, `UI Snapshot Saved` |

---

## 4. Controls & Micro-Elements

- **Pill / Badge / Chip:** Small bordered tag showing state, role, count, or filter (`GLOBAL`, `E2EE`, `2 BUILT`, `T2 NET +0`).
- **Segmented Control:** Joined horizontal toggle buttons where exactly one option is active (`GLOBAL | LOCAL`, `Orbital | Surface`).
- **Icon Button:** Square compact button with an icon and hover tooltip (Settings cogwheel, Notification Bell, Camera).
- **Progress Bar:** Horizontal fill bar showing completion ratio (`depot.progress`, `Predicted Port Economy` split).

---

## 5. Data Visualizations & Charts (Current & Future)

| Chart Type | Best Used For | Example Use Cases in AI-Relic |
| :--- | :--- | :--- |
| **Sparkline** | Compact inline trend inside a table row or KPI card (no axes). | 7-day commodity supply or BGS influence mini-trend |
| **Line Chart** | Continuous values over time (ticks, hours, days). | BGS Faction Influence history (`FactionsPage`), hauled tonnage per week |
| **Bar Chart (Vertical / Horizontal)** | Comparing discrete quantities across categories. | Tonnage remaining per commodity, CMDR haulage totals, slot counts per star cluster |
| **Stacked Bar** | Showing part-to-whole composition across categories. | `Predicted Port Economy` shares, carrier cargo mix by category |
| **Donut / Pie Chart** | Single part-to-whole breakdown (best with <= 6 slices). | Carrier hold fill (`Used / Reserved / Free`), colony facility tier mix (`T1 / T2 / T3`) |
| **Scatter / 2D Plot** | Spatial coordinates or two-variable comparisons. | `Planetary` equirectangular lat/lon chart, orbital distance vs gravity |
| **3D Scene / Mesh** | True spatial or physical fields (`Three.js`). | `System Map` 4D orbits, warped spacetime gravity fabric, 3D planetary globe |

---

## 6. Page Layout Archetypes (Choosing the Right Screen Shape)

Every workspace picks one of six intentional archetypes so each screen fits its job while sharing the exact same YTEC containment visual DNA (chassis surfaces, borders, tabular numbers, accent palette):

| Archetype | Best Used For | AI-Relic Examples |
| :--- | :--- | :--- |
| **Spatial Canvas + HUD + Inspector** | Full-screen 3D/2D exploration with floating controls and a slide-out detail panel. | `System Map`, `Planetary`, future `Territory Starmap` |
| **Master-Detail Split** | Scanning a list on the left and reading or editing one focused item on the right. | `GalNet`, `Comms`, `Construction -> Planning` |
| **Dense Data Table / Ledger** | Sorting, filtering, and comparing dozens or hundreds of aligned rows (no card bloat). | `Commodities`, `Carrier Loadout`, `HIP 88323 Baseline` |
| **Telemetry Dashboard** | High-level KPI strip paired with gauges, bars, or trend charts. | `System Overview`, `Factions`, `Mining -> Active Run` |
| **Preference List Modal** | Left category rail + single-column rows floating over your active workspace (`Esc` to close). | `Settings` |
| **Chronological Feed / Timeline** | Time-ordered stream of dispatches, chat turns, or historical events. | `Nadir Chat`, future `Mission Log` / `BGS Tick History` |

### Diegetic Elite Subsystem Visual Cues
- Crisp 1px hairlines, recessed inset surfaces, subtle background HUD grid, tabular monospace telemetry readouts, and restrained accent highlights (never glowing neon slop).
- Optional reference screenshots (e.g., Elite cockpit panels, Squadron/Vanguards screens, Station Services) can be dropped into gitignored `docs/reference_images/` whenever we want to match a specific in-game panel feel.
