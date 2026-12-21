Top Bar could use work. 
- [x] For starters, system name does not need to contain the internal numerical (560...) 

- [x] Carriers are assigned to store commodities specific to the economic type. So Commodities / Trailblazers / Categories (Metals, Industrial Mats, Chemicals, etc)

- [x] User Functionality where the user is able to control how the UI looks more. Location of elements, color palette choices. Specific to the user-account, so that each person who uses it can customize the style to their own liking.

- [x] Sound Effects would be neat, some form of sound engine or something that played MP3 & WAV & Ogg files. Just trying to think of Quality of life stuff.

- [x] Toast notification system for events. New Constructions, Completed Constructions, Detected Combat Opportunities & War, Trade Notifications, Carriers Moving, etc. Many events, might take time to fully outline them all. This is a schema scenario (idk if this makes sense)

- [x] Keybinds for the app. Lets take it slow to avoid keybind bloat. For now, add keybinds for each tab. I'm thinking function keys, or numpad keys. Should be configurable per-user. Configuration settings need to be universalized or streamlined.

- [ ] 3D Map View Improvements. Ability to see External stars, in their correct placement. Essentially recreating the Milky Way & nearby stars in the skybox relative to their legitimate luminosities, astronomical calculation. I have a suspicion the in-game skybox is NOT accurate to this, and is something more specific, like an easter egg or something in the stars. First we map how it is supposed to be, then compare with in-game.  

- [x] For the social aspect, expansion of the social network within the app, specifically incentives or competition. Some form of ranking system, passive and polite, based on the total number of construction commodities hauled, constructions built, etc. Statistics for Users essentially. 

- [ ] The direction of the app is heading towards a multi-colony tool as opposed to being specific for HIP 88323. However, for the immediate future, I merely want to brainstorm how it would become dynamic, as opposed to making fast and dirty changes that would drift the project too far away from original intention. 

- [x] Gravitational View in 3D needs total rework. Curious to what NASA has done in this regard. A way of seeing the fabric of space time's ripple as opposed to the spheres you drew. I want to get an idea of where my ship is slowing down versus speeding up. Some gravitational anomalies in the system trying to pin down.

- [x] At a certain point we could develop forever and never have a stopping point. Itemizing ideas onto some form of goal list, with version control, such that we can work towards a specific point then stop for a while, would be good for my mental health, the app, and completionism as a whole. That doesn't mean the project ends forever, but that we are more conscious about the changes we make. I've got a billion skeleton projects that never got off the ground.

- [x] Hover-to-scroll selector/list navigation (QoL): Hovering over a dropdown or body selector (e.g., Planetary Map planet picker) and rolling the mouse wheel cycles/navigates through the list naturally without having to click open the dropdown first.

- [x] Collapsible / minimizable nav groups in `NavRail` (e.g., collapse/expand `Maps`, `Colony`, `System`, `Social` sections individually to keep the sidebar clean as more tabs/categories arrive).
- [x] Shared UI Terminology & Component Glossary (`docs/UI_GLOSSARY.md`): Pin down exact names for every shell and page element (TitleBar, NavRail, Workspace, Sub-Tab, KPI Card, Inset Panel, Drawer, Modal, Popover, Toast, Sparkline, Bar/Line/Donut Charts) so future UI and data-viz discussions stay crisp and unambiguous.
- [x] Dev-only UI Capture Viewer & Annotator (`import.meta.env.DEV` only, stripped from live builds): Right-clicking the TitleBar camera icon opens a discrete dev modal listing `ui-captures/` screenshots + paired JSON telemetry sidecars, with canvas annotation tools (pen, circle, arrow, box, text, undo, save back to `ui-captures/`, delete) so visual bugs can be circled directly for review.