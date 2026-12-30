# AI-Relic — YKE Technologies Squadron Release Guide

Standalone Windows operations shell for **YKE Technologies [YTEC]** and the **Xenological Protection Agency [XPA]**, anchored on **HIP 88323** and YTEC's allied Trailblazers colonies under the *Peace is Paramount* charter.

## 1. Installation (Windows 10 / 11)

1. Download the official YTEC installer (`AI-Relic_<version>_x64-setup.exe`) from the squadron release channel.
2. Because this is an unsigned private squadron build, Windows SmartScreen may display *"Windows protected your PC"*. Click **More info** -> **Run anyway**.
3. Launch **AI-Relic**. Your Elite Dangerous journal folder (`%USERPROFILE%\Saved Games\Frontier Developments\Elite Dangerous`) is detected automatically on boot. If your journals live on a custom drive, set the folder once under **Settings -> Journals & Status**.

## 2. Signing In with YKE Technologies Cloud (Zero Configuration)

The YTEC release build ships pre-configured for the private squadron backend—you do **not** need to enter any server URL or API key:

1. On first launch, click **Sign In with Discord** (or create an Email & Password login).
2. New accounts are queued automatically in-app for a YTEC Architect to review (your **Approval ID** is shown as an optional reference if you want to ping an Architect on Discord).
3. An Architect approves your account directly inside **Squadron -> Charter -> Architect Member Approvals** (with an automatic pending badge on the Squadron nav item) and clicks **Wrap E2EE Keys** once you sign in so you can decrypt `#colony-ops`, `#hauling-dispatch`, `#carrier-traffic`, and encrypted 1:1 DMs.
4. Click **Sign In** again (or **Sync Cloud** on the Squadron page) to pull active Squadron Initiatives, shared Chronicles, Events, Depots, Carriers, and Roster.

## 3. Privacy & Local-Only Guarantee

- **Zero Public Telemetry:** AI-Relic never uploads your journals, build plans, carrier cargo, missions, or flight logs to EDDN, EDSM, Inara, or Raven Colonial. Market/astrometry lookups (Spansh / Ardent) are strictly one-way read-only.
- **Zero-AI Main Release:** Experimental local AI tooling (Nadir) and developer bridges are completely compiled out of the public squadron release.
- **Private by Default:** Personal Flight Logs stay private in local SQLite unless you explicitly mark an entry **Shared with Squadron Chronicle**. Personal contribution metrics and mission visibility flags default to private.
- **Hard Local-Only Mode:** Toggle **Local-Only Mode** anytime in **Settings -> YTEC Cloud** to run 100% offline with zero outbound network requests.

## 4. Day-1 Quick Tour

- **Dashboard:** Live active vessel status, active construction bottlenecks, Active YKE Technologies Mandates, and GalNet dispatches.
- **Trailblazers (`Planning`, `Hauling`, `Carriers`):** Stage colony builds from Planning straight into Hauling, track depot shortages, and view carrier reserves and jump countdowns.
- **Pilot Ops (`Missions`, `Passengers`, `Trade`, `Mining`, `Engineering`):** Active contracts with 1-click commodity sourcing, two-sided local Trade Desk (populates automatically as you dock at stations), mining yields, and engineering roll history.
- **Squadron (`Comms`, `Gallery`, `Squadron`, `Roster`):** End-to-end encrypted channels and Voice Wing, geotagged F10 gallery, 4-tier Squadron Initiatives with automatic journal attribution, Flight Logs & Chronicle, Events, and live Roster.

## 5. Reporting a Bug

Open **Settings -> Diagnostics** and click **Open Logs Folder** to locate `app.log` and `crash.log`. Logs automatically redact Windows usernames and tokens before saving.
