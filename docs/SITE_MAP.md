# AI-Relic Site Map & User Flow Tree

Complete navigation architecture and entry flow for **AI-Relic** (`YKE Technologies — HIP 88323`), mapped from launch and authentication through the persistent shell into every workspace, sub-tab, and overlay.

Related: [UI_GLOSSARY.md](UI_GLOSSARY.md) (page layout archetypes) · [YTEC_CLOUD_SETUP.md](YTEC_CLOUD_SETUP.md) (Supabase auth & RLS) · [HOME.md](HOME.md) (docs index)

---

## 1. Entry & Authentication Flow (Launch → Dashboard, Closed Loops)

```mermaid
flowchart TD
    Launch["Launch AI-Relic.exe"] --> Boot["Hydrate Local SQLite + Check Keyring Session"]
    Boot --> SessionCheck{"Valid Approved YTEC Session?"}

    SessionCheck -- "Yes (Returning Member)" --> Refresh["Ensure Fresh JWT (refresh_token)"]
    Refresh --> SyncBoot["Pull Global HIP 88323 + Connect Realtime Comms"]
    SyncBoot --> Dashboard["Dashboard (Global / Local Layer)"]

    SessionCheck -- "No (First Run or Signed Out)" --> Welcome["WelcomeSignInModal"]

    Welcome --> Discord["Sign In with Discord (OAuth2 PKCE Loopback)"]
    Welcome --> EmailFlow["Email & Password Form"]
    Welcome --> Offline["Continue Offline (Local Only)"]

    EmailFlow --> EmailSignIn["Sign In (/auth/v1/token)"]
    EmailFlow --> EmailSignUp["Create Account (/auth/v1/signup)"]
    EmailFlow --> EmailReset["Password Recovery (Discord In-App or Reset Email)"]

    EmailReset -- "Discord Linked" --> Discord
    EmailReset -- "Reset Complete" --> EmailSignIn

    EmailSignUp --> ConfirmCheck{"Email Confirmation Enabled?"}
    ConfirmCheck -- "Yes" --> ConfirmLoop["Copy Approval user_id + Confirm Email + Return to Sign In"]
    ConfirmLoop --> EmailSignIn
    ConfirmCheck -- "No" --> AllowlistCheck

    Discord --> AllowlistCheck{"RLS Check: public.ytec_members (approved = true)?"}
    EmailSignIn --> AllowlistCheck

    AllowlistCheck -- "Approved (architect / hauler)" --> SaveKeyring["Save Session in Windows Credential Manager"]
    SaveKeyring --> SyncBoot

    AllowlistCheck -- "Pending / Not Listed" --> PendingBlock["Copy user_id for Architect Approval"]
    PendingBlock --> Welcome

    Offline --> LocalProfile["Local Architect Sandbox Profile"]
    LocalProfile --> Dashboard

    Dashboard -. "Account Pill -> Sign Out / Sign In" .-> Welcome
```

---

## 2. Application Site Tree (Shell + Unified Workspaces)

```mermaid
flowchart LR
    App["AI-Relic Shell"] --> TitleBar["TitleBar (Persistent Top Chrome)"]
    App --> NavRail["NavRail (Collapsible Workspace Rail)"]
    App --> Footer["Footer Status Bar (Live CMDR / Ship / System / Cargo)"]

    %% TitleBar owns Personal Account, Layer Switch & Settings
    TitleBar --> AccountMenu["Account Pill Dropdown (Always Visible)"]
    AccountMenu --> AccProfile["Profile: Dossier Rail | Loadout & Telemetry | Account & Security (Set Password, E2EE)"]
    AccountMenu --> AccCloud["YTEC Cloud & Sync Settings"]
    AccountMenu --> AccSignOut["Sign Out / Sign In to YTEC"]
    TitleBar --> LayerSwitch["Layer Toggle (Local Sandbox / Global YTEC)"]
    TitleBar --> Bell["Notification Bell & Toast Viewport"]
    TitleBar --> SettingsBtn["Settings Modal Overlay (Esc)"]

    SettingsBtn --> SetPref["Preferences: Appearance | Audio & Packs | Keybinds"]
    SettingsBtn --> SetSys["System: Journals & Status | YTEC Cloud | AI Core (Dev) | HIP 88323 Data"]

    %% NavRail: Top Anchor + 4 Balanced Domain Groups + Bottom Squadron
    NavRail --> Dashboard["Dashboard (Top Anchor)"]

    NavRail --> GrpMaps["Maps"]
    GrpMaps --> Map3D["3D Map (Body Inspector + Time Controller)"]
    GrpMaps --> Orrery2D["2D Orrery (Cluster Lanes + Body Inspector)"]
    GrpMaps --> Planetary["Planetary (2D/3D Surface + Terrain Unwrap Modal)"]

    NavRail --> GrpColony["Colony Ops"]
    GrpColony --> Construction["Construction: Hauling (+ Sourcing Drawer) | Planning | Field Manual"]
    GrpColony --> Commodities["Commodities (Dense Ledger + Pinned Wishlist)"]
    GrpColony --> Carriers["Carriers: Fleet & Manifests (+ cAPI) | Loadout & Backfill | 4D Transit Windows"]
    GrpColony --> Mining["Mining: Active Run | Sites | Materials & Rhino"]

    NavRail --> GrpSystem["System & BGS"]
    GrpSystem --> Overview["Overview: Colony Sliders | Economy Matrix | Station Markets | Finance & Bank"]
    GrpSystem --> Factions["Factions (HIP 88323): Influence | Conflicts | BGS States"]
    GrpSystem --> Territory["Territory (387-System Watchlist + Dist LY)"]

    NavRail --> GrpArchive["Archive"]
    GrpArchive --> Lore["Lore Archive: Cross-Ref | Timeline | Field Logs | GalNet | Beacons | Codex"]
    GrpArchive --> Nadir["Nadir (NDR-11 Local AI Chat, Opt-In)"]

    NavRail --> GrpSquadron["Comms (Bottom Docked)"]
    GrpSquadron --> Comms["Forums: Channels | Polls & Beacons | Voice Wing | Depot Threads | E2EE DMs"]
    GrpSquadron --> Gallery["Gallery (Squadron F10 Screenshots + Live Telemetry)"]
    GrpSquadron --> Roster["Roster (Squadron Directory + Multi-Discipline Stats)"]
```

---

## 3. Structural Tree & Layout Archetype Reference

Each workspace maps to one of the six intentional screen archetypes defined in [UI_GLOSSARY.md](UI_GLOSSARY.md#6-page-layout-archetypes-choosing-the-right-screen-shape).

```text
AI-Relic Desktop Shell
├── Entry Gate (when unauthenticated)
│   └── WelcomeSignInModal [Modal]
│       ├── Sign In with Discord (OAuth2 PKCE)
│       ├── Email & Password (Sign In | Create Account w/ Copyable user_id | Desktop Password Recovery)
│       └── Continue Offline (Local Sandbox)
│
├── Persistent Chrome
│   ├── TitleBar
│   │   ├── Fusion Core Status Badge & System / Galactic Standard Time (GST)
│   │   ├── Account Pill Dropdown (Single Owner of Personal Account)
│   │   │   ├── Profile & Account Security ──▶ Profile Workspace [Dossier Rail + Tabbed Workspace]
│   │   │   │   ├── Left Dossier Rail (Avatar, Identity, Live Ship/System, 2x2 Telemetry, Edit Profile, Sign Out)
│   │   │   │   └── Right Workspace
│   │   │   │       ├── Loadout & Telemetry (Key-Value Ledger / Inline Edit, Pinned Wishlist, Map Privacy)
│   │   │   │       └── Account & Security (Set/Update Password via PUT /auth/v1/user, Cloud Sync, X25519 E2EE Key)
│   │   │   ├── YTEC Cloud & Sync Settings ──▶ Settings Modal (Cloud Tab)
│   │   │   └── Sign Out / Sign In to YTEC ──▶ WelcomeSignInModal
│   │   ├── Local Sandbox / Global YTEC Layer Switch
│   │   ├── Music & SFX Mute Toggles + Notification Bell
│   │   └── Settings Gear ──▶ Settings Modal [Preference List Modal]
│   │       ├── Preferences: Appearance | Audio & Packs | Keybinds
│   │       └── System & Sync: Journals & Status | YTEC Cloud | AI Core (Dev) | HIP 88323 Data
│   └── Footer Status Bar (Live CMDR, Ship, System, Cargo, Sync State)
│
└── NavRail Workspaces
    ├── Dashboard (Top Anchor) [Telemetry Dashboard]
    │   ├── Colony Progress, Active Depots & Quick Jumps
    │   ├── Squadron Territory Pulse (387-System Alerts ──▶ Territory)
    │   └── Pinned Commodity Wishlist Chips
    │
    ├── Maps
    │   ├── 3D Map [Spatial Canvas + HUD + Inspector]
    │   ├── 2D Orrery [Spatial Canvas + Inspector]
    │   └── Planetary [Spatial Canvas + Inspector + Terrain Unwrap Modal]
    │
    ├── Colony Ops
    │   ├── Construction [Master-Detail + Ledger] (Hauling + Sourcing Drawer | Planning | Field Manual)
    │   ├── Commodities [Dense Data Table / Ledger] (Trailblazers Catalog + Pin-to-Wishlist)
    │   ├── Carriers [Tabbed HUD Workspace] (Fleet & Manifests | Loadout & Backfill | 4D Transit Windows)
    │   └── Mining [Telemetry Dashboard + Ledger] (Active Run | Ring & Surface Sites | Materials & Rhino)
    │
    ├── System & BGS
    │   ├── Overview [Telemetry Dashboard] (Colony Sliders | Economy Matrix | Station Markets | Finance & Bank)
    │   ├── Factions [Telemetry Dashboard] (HIP 88323 Influence | Conflicts | BGS States)
    │   └── Territory [Dense Data Table / Ledger] (387-System Squadron BGS Watchlist + Dist LY)
    │
    ├── Archive
    │   ├── Lore Archive [Master-Detail + Timeline] (Cross-Ref | Timeline | Field Logs | GalNet | Beacons | Codex)
    │   └── Nadir (NDR-11) [Chronological Feed] (Opt-In Local AI Core)
    │
    └── Comms (Bottom Docked)
        ├── Forums [Operations Forum + Master-Detail] (Channels, Interactive Polls, Live Wing Beacons, Voice Wing P2P, Depot Threads, X25519 E2EE DMs)
        ├── Gallery [Media Grid + F10 Picker] (Shared WebP F10 Screenshots + Live HIP 88323 Telemetry + Lightbox)
        └── Roster [Dense Directory] (Approved YTEC Members + Timezones + Multi-Discipline Stats + Direct DM)
```

---

## 4. Cross-Workspace Bridges

Workspaces link directly into one another so operational context does not dead-end:

- **Share to Comms (`[JUMP:view:id]`):** `Territory`, `Lore Archive`, `Construction`, and `Mining` post structured ops cards into `Comms`; clicking the card jumps straight back to the source view.
- **Map Focus:** Clicking a body or station in `2D Orrery`, `Construction`, `Carriers`, or `System Overview` focuses the camera directly on that body in `3D Map`.
- **Wishlist & Loadout Propagation:** `Commodities` pins surface on `Dashboard` and `Profile`; `Profile` ship cargo capacity, landing pad size, and sourcing radius drive `Construction -> Hauling` claim buttons and the `Sourcing Drawer`.
- **Direct Messaging:** Clicking a commander in `Roster` or **Personal Log** in `Profile -> Account & Security` opens their encrypted DM room in `Comms`.
