# AI-Relic Data Sources, Attribution & Access Matrix

Reference ledger of every external Elite Dangerous data source used by **AI-Relic** and **relic-lab**, plus a clear matrix of which community endpoints are open APIs versus search-indexed or anti-bot/login-gated.

All external lookups in AI-Relic are strictly **one-way read-only** (zero outbound public telemetry to EDDN, EDSM, Inara, or Raven Colonial).

---

## 1. Direct Open APIs & Verified Sources Used

| Source | Usage | Endpoint / Link | Access Status | What It Powers | License / Attribution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Frontier GalNet CMS** | **USED** | `https://cms.zaonce.net/en-GB/jsonapi/node/galnet_article` | **Open JSON:API** (starts Dec 7, 3306) | Live `3312+` GalNet startup sync in `relic.db` | Frontier Developments plc (official GalNet feed) |
| **ed-galnet-scraper Archive** | **USED** | `https://github.com/leodutra/ed-galnet-scraper` | **Open GitHub Archive** (`3,558` articles, `3301`–`3312`) | Historical `3301–3312` GalNet backfill in `relic.db` and `relic-lore-v1.sqlite` | Community archive by `leodutra`; article text © Frontier Developments |
| **Canonn Community Tourist Beacon Sheet** | **USED** | `https://docs.google.com/spreadsheets/d/1eu30UyjpQrWexAglwD1Ax_GaDz4d7l8KD76kSzX4DEk/export?format=csv&gid=0` | **Open CSV Export** (`803` rows) | `729` Tourist Beacons (`657` with full lore text) + `139` `Elite History` Timeline events | Community-maintained Canonn / CMDR Tourist Beacon Project |
| **Elite Dangerous Utilities (Tourist Beacons)** | **USED** | Local HTML capture (`Tourist Beacons - Elite Dangerous Utilities.htm`) | **Local File Merge** (`250` rows, `0001`–`0293`) | Supplemental verbatim beacon descriptions merged with Canonn master CSV | Community Tourist Beacon registry |
| **Elite Dangerous Fandom Wiki (MediaWiki API)** | **USED** | `https://elite-dangerous.fandom.com/api.php` | **Open MediaWiki JSON API** | `82` canonical in-game **Codex -> Knowledge Base** articles (`codex_entries`) + `419` `lore_registry` dossiers | CC BY-SA 3.0 (Fandom Wiki contributors; in-game Codex text © Frontier Developments) |
| **Spansh Public API** | **USED** | `https://spansh.co.uk/api/...` | **Open Read-Only JSON API** | Nearby commodity sourcing & system asset lookups (`sourcing/`) | Spansh (read-only) |
| **Ardent Industry API** | **USED** | `https://api.ardent-industry.com/...` | **Open Read-Only JSON API** | Nearby station commodity supply fallback (`sourcing/`) | Ardent Industry (read-only) |
| **Frontier cAPI** | **USED (Opt-In)** | `https://companion.orerve.net/fleetcarrier` | **User OAuth2 PKCE Only** | Authoritative Fleet Carrier manifest (strictly user-authenticated, >=15 min cooldown) | Frontier Developments plc |
| **EDSM Public API** | **NOT YET USED** | `https://www.edsm.net/api-v1/...` | **Open Read-Only JSON API** | Optional read-only star coordinates, body lookups, and galactic POI catalog | EDSM (read-only; never written to) |
| **Canonn Science (`canonn.science` / API)** | **NOT YET USED** | `https://canonn.science/codex/...` | **Open Public Guides / API** | Structured Xenology, Thargoid, Guardian, Generation Ship, and Surface Site logs | Canonn Interstellar Research Group |
| **Community Goals Archive (GitHub / Wiki)** | **NOT YET USED** | Fandom `api.php` (`Community_Goals`) | **Open MediaWiki JSON API** | Historical Community Goal outcomes tied directly to `3301–3312` Timeline arcs | CC BY-SA 3.0 / Frontier Developments |

---

## 2. Community Sites: Open vs. Search-Only vs. Anti-Bot / Auth-Gated

| Site / Platform | Direct Script Fetch (`curl` / Python) | Web Search (`search_web`) | Notes |
| :--- | :--- | :--- | :--- |
| **Fandom Wiki (`api.php`)** | **Open** | **Open** | MediaWiki JSON API returns clean wikitext without HTML scraping or anti-bot walls. |
| **GitHub (`api.github.com` / raw / zips)** | **Open** | **Open** | Unauthenticated public repos work cleanly (60 req/hr API limit; raw/zip downloads unblocked). |
| **Google Sheets (`export?format=csv`)** | **Open** (public sheets) | **Indexed** | Public Canonn / community sheets export directly as CSV. |
| **Frontier GalNet CMS (`cms.zaonce.net`)** | **Open** | **Indexed** | JSON:API works cleanly, but only retains articles from `07 DEC 3306` onward. |
| **Canonn Science (`canonn.science`)** | **Mostly Open** (WP REST / HTML) | **Open** | Public guides and linked spreadsheets are accessible; some pages use standard rate limits. |
| **Spansh / Ardent / EDSM** | **Open** (JSON APIs) | **Open** | Built specifically for read-only third-party tool queries. |
| **Reddit (`r/EliteDangerous`)** | **Blocked / Rate-Limited** (`403` / `429` on unauthenticated scripts) | **Indexed** (summaries & snippets) | Good for discovering threads and public community history via search; not a bulk direct fetch source. |
| **Inara (`inara.cz`)** | **Anti-Bot / Cloudflare** on HTML; API requires user key | **Indexed** (public profiles & squadrons) | Never scraped directly; public squadron/faction summaries are visible via web search only. |
| **Frontier Forums (`forums.frontier.co.uk`)** | **Rate-Limited / Anti-Bot** on bulk crawls | **Indexed** | Useful via web search for dev posts, patch notes, and lore threads. |
| **YouTube** | **Transcripts / metadata limited** | **Indexed** (titles & descriptions) | Useful for identifying community lore events and faction history references. |
| **Discord Servers / Private Inara Boards** | **Hard Blocked** (Login Wall) | **Hard Blocked** | Strictly inaccessible without private credentials; never queried. |

---

## 3. How Unused Open Sources Could Complement `Lore Archive`

Without adding any new sidebar tabs, three unused open sources would directly enrich `Lore Archive > Timeline` and `Cross-Reference` when prioritized later:

1. **Canonn Science + Fandom MediaWiki (`Field & Surface Logs`):** Verbatim **Generation Ship audio logs**, **INRA Base logs** (the Mycoid / John Jameson trail), **Guardian Obelisk / Ram Tah logs**, and **Listening Post / Abandoned Settlement logs**. These turn high-level Timeline events (like `2097 Generation Ships` or `3125 First Thargoid War`) into first-person primary-source story threads, and fit YKE Technologies' xenological research identity directly.
2. **EDSM Galactic POI Catalog:** Adds real 3D coordinates `(x, y, z)` to every star system mentioned in Tourist Beacons and Timeline events, allowing future distance-from-HIP-88323 calculations ("How far is Jameson's Cobra or the nearest Guardian site from HIP 88323?").
3. **Community Goals Archive:** Links player-driven galactic outcomes (`3301–3312`) directly onto the Timeline spine alongside GalNet dispatches so you can see *why* major narrative arcs swung the way they did.

---

## 4. Local-Only Attribution Rule

Per `AGENTS.md` and `docs/nadir/persona/`, out-of-universe source names (Fandom, Inara, EDSM, Frontier Developments) are tracked strictly here in `docs/DATA_SOURCES.md` and inside offline `relic-lab` metadata. They are never leaked into Nadir's Zone 1 in-universe dialogue.
