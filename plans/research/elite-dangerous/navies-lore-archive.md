---
title: "Navies Lore Archive (Federal, Imperial, Alliance and others)"
identity: Grok
status: research
created: 2026-12-28
tags: [research, grok, elite-dangerous, lore, navy, federal-navy, imperial-navy, alliance, lore-archive]
---

# Navies Lore Archive

**Goal (Dylan, 2026-12-28):** slowly comb through the lore and assemble how the Federal Navy, the Imperial Navy and the other navies work, for the lore archive. Research collection only; no app feature planned yet.

## Sightings log

| Date | What Dylan saw | Notes |
| --- | --- | --- |
| 2026-12-28 | An **O'Brien Class Battlecruiser**, seen in-game | Dylan doesn't know which battlecruiser this refers to. He notes that capital ships carry class names. |

## Hypotheses

- **Dylan's hypothesis (2026-12-28, unconfirmed):** the O'Brien Class Battlecruiser is a Federal Navy battlecruiser class. Not yet checked against the lore or in-game data.
- The local wiki cache's only O'Brien mention is a Federal admiral, which fits the hypothesis but doesn't confirm the ship class or its navy.

## Leads to check (not conclusions)

- The local Fandom cache (`relic-lab/work/wiki_cache/pages.json`) has one mention: a list of Federal figures that includes "[[O'Brien]] - Admiral (deceased)". Whether the O'Brien class is named after this admiral is **not verified**.
- No other plan, doc or research file mentions O'Brien, battlecruisers, the Federal Navy or the Imperial Navy as navy lore. The only nearby file is `docs/nadir/LORE_GRAPH_SCHEMA.md:44`.
- Sources to comb: the runtime lore vault (`relic-lore-v1.sqlite`: GalNet, Fandom CC BY-SA dossiers, Codex), the Fandom wiki cache above, and the GalNet archive (`relic-lab/work/galnet_archive/`).

## Questions to answer over time

- Structure of each navy: Federal Navy, Imperial Navy, Alliance Defence Force, Independent and system navies.
- Ranks and how pilots earn them.
- Capital ship classes and how their names are chosen, such as the O'Brien class and the Farragut and Majestic classes.
- Command, fleets and notable admirals, and how each navy shows up in-game (capital ships in conflict zones, Navy ranks, GalNet events).

## Related

- `plans/research/elite-dangerous/mission-board-categories.md` (missions and the BGS hypothesis under test)
- `plans/research/elite-dangerous/elite-data-tendrils-and-research-gaps.md` (lore data sources)

## Fandom wiki pull: navy and battlecruiser assessment (2026-12-28)

Read-only research. Wiki text was fetched from the public MediaWiki API (`https://elite-dangerous.fandom.com/api.php`) on 2026-12-28, with a small number of sequential requests. No wiki content was ingested into any database, and no code was changed. Wiki text is licensed **CC BY-SA 3.0** (the API `rightsinfo` reports "CC-BY-SA", linking `https://www.fandom.com/licensing`). Revision ids are recorded below for attribution. Revision timestamps are UTC as the API returns them.

### 1. O'Brien Class Battlecruiser

**No page exists for an "O'Brien Class Battlecruiser".** These titles were checked and all are missing: `O'Brien Class Battlecruiser`, `O'Brien-Class Battlecruiser`, `O'Brien class Battlecruiser`, `O'Brien-class Battlecruiser`, `O'Brien Class`, `O'Brien-Class`. A prefix listing of all titles starting with "O" has only `O'Brien`.

**Closest match: "O'Brien" is the name of an individual Federal ship, not a class.** The "Known ships" table on the **Farragut-Class Battle Cruiser** page lists 91 capital ships. One row reads:

> FNS O'Brien | HIP 46903 3 | Oct. 31, 3303 | "Named for Admiral O'Brien, who led the Federation's forces in the war against the Empire over control of Emerald in Tau Ceti in 3101." (cites Tourist Spot 0148, "Governor Santorini's Assassination")

- Source: [Farragut-Class Battle Cruiser](https://elite-dangerous.fandom.com/wiki/Farragut-Class_Battle_Cruiser), rev `173497` (2026-10-13).
- The "FNS" prefix means Federal Navy Ship, per the Federal Navy page.
- The wiki's trivia says "The majority of Farragut-Class Battle Cruisers are named after past and present warships of the British Royal Navy." FNS O'Brien is one of the exceptions, named after a person.
- The same table marks "FNS Farragut" as "Class leader".
- No Majestic-Class Interdictor in that page's known-ships table (64 entries) is named O'Brien.

**The admiral:** [O'Brien](https://elite-dangerous.fandom.com/wiki/O%27Brien), rev `168059` (2025-10-15). Categories: Characters, Federal citizens, Federal key people. "Admiral O'Brien" is a redirect to this page. The infobox gives status Deceased, allegiance Federation, occupation Federal Navy Admiral. The lead says:

> "O'Brien was an Admiral of the Federal Navy. In 3101, O'Brien led a fleet into the Cemiess system and invaded the planet Emerald after the Empire began colonising it."

It adds that O'Brien's forces and the Imperial XV Fleet fought over Cemiess for thirty years, the Empire prevailed, and the events were popularised in the holo-vid drama "O'Brien's War" (Tourist Beacon 0195). Pages linking to O'Brien: Cemiess, Emerald, Federal Navy, Elite Dangerous Timeline, Atticus Obellan Duval, Raul Santorini, and the redirect.

**Small inconsistency on the wiki:** the Farragut table says "Emerald in Tau Ceti", while the O'Brien page and Tourist Beacon 0195 place Emerald in the Cemiess system. This is noted, not resolved.

**Status of Dylan's hypothesis (still his hypothesis, not confirmed fact):** the wiki evidence **supports the Federal part**. The only O'Brien tied to a battlecruiser is **FNS O'Brien**, a Federal Navy Ship listed as a Farragut-Class Battle Cruiser and named for a Federal Navy admiral. The evidence **does not support "O'Brien" being a class**. On the wiki, the class is Farragut and O'Brien is one ship's name. *Inferred, not verified:* Dylan may have seen the ship's name "O'Brien" together with its type "Battlecruiser" (for example on a contact or target panel) and read the combination as a class name. Checking the exact in-game label, or a screenshot, would settle this.

**Related capital-ship pages found** (facts from the fetched text only):

| Page | rev | Key facts |
| --- | --- | --- |
| [Battlecruiser](https://elite-dangerous.fandom.com/wiki/Battlecruiser) | `157616` (2024-05-02) | Battlecruisers sit "between cruisers and battleships in terms of speed, firepower, and armour". "In the 34th century, battlecruisers in active service include the Farragut-Class Battle Cruiser and Majestic-Class Interdictor." They can also "carry out ambassadorial missions". |
| [Capital Ship](https://elite-dangerous.fandom.com/wiki/Capital_Ship) | `173582` (2026-10-14) | Capital ships are "not directly piloted" and dock only at Capital Ship Docks. Types: Battlecruiser (Farragut, Majestic), Battleship ("currently not in-game"), Colonisation Ship, Fleet Carrier (Drake, Javelin; all made by Brewer Corporation), Megaship, Operation Runner ("smallest capital ship"), Thargoid Titan (~13,000 m). |
| [Farragut-Class Battle Cruiser](https://elite-dangerous.fandom.com/wiki/Farragut-Class_Battle_Cruiser) | `173497` (2026-10-13) | Made by Core Dynamics "exclusively for the Federation"; "backbone of the Federal Navy and the core of each of its fleets". Infobox: faction Federation, 2040m x 806m x 300m, crew 7,000, 36 hardpoints, complement of smaller Federal ships and F63 Condor squadrons. Armament: 20 Federal Laser Turrets, 8 Federal Broadside Cannons, 8 Capital Torpedo Launchers (inoperable). Used by the Federal Navy's Intervention Fleets. |
| [Majestic-Class Interdictor](https://elite-dangerous.fandom.com/wiki/Majestic-Class_Interdictor) | `173498` (2026-10-13) | Made by Gutamaya "exclusively for the Empire"; "backbone of the Imperial Navy". Infobox: faction Empire, 1904m x 477m x 469m, 17 hardpoints. "The latest of the Imperial Navy's long-running line of Interdictors", introduced in the late 3200s. Some were upgraded with prototype AX weaponry. |
| Battleship | not fetched | Appears in Category:Capital Ships. The Capital Ship page says battleships are "currently not in-game". |

Both battlecruiser pages say capital-ship construction was restricted by the London Treaty from 3278 to 3302. Both also say several of these ships were destroyed by Thargoids because of shutdown fields. The wiki lists **no Alliance battlecruiser class**. The Alliance Defence Force page says the ADF long had no dedicated ship supplier and used civilian-available ships, then got the Type-10 Defender (3303) and the Chieftain, Challenger and Crusader (3304).

### 2. Navy pages

| Page | rev | Summary from fetched text |
| --- | --- | --- |
| [Federal Navy](https://elite-dangerous.fandom.com/wiki/Federal_Navy) | `173737` (2026-10-18) | "The naval warfare service branch of the Federation". HQ Eta Cassiopeiae (formerly Anlave). Modern form established 2702 during the Birthright Wars. Ships use the "FNS" prefix. The President is Commander-in-Chief; the head is Fleet Admiral Tayo Maikori (appointed January 3308). Core Dynamics is the primary supplier. Branches: Federal Navy Auxiliary, Federal Marine Corps, Federal Navy Engineering Corps, Federal Navy Criminal Court. Has active and former personnel lists; the former list includes "O'Brien - Admiral (deceased)". |
| [Imperial Navy](https://elite-dangerous.fandom.com/wiki/Imperial_Navy) | `173736` (2026-10-18) | "The naval warfare service branch of the Empire". HQ Cubeo, established 2296. Ships use the "INV" prefix. Unlike the centralised Federal Navy, it "consists of multiple semi-private fleets funded and maintained by various Senators". Head: Admiral of the Fleet Denton Patreus (appointed February 3302). Gutamaya is the primary supplier. Branches: Imperial Navy Auxiliary, Imperial Naval Infantry. |
| [Alliance Defence Force](https://elite-dangerous.fandom.com/wiki/Alliance_Defence_Force) | `167419` (2025-08-24) | "A small, rapid-deployment force assembled from the defence forces of Alliance member systems", the Alliance's equivalent of the other navies. Established 3230, HQ Donaldson, Alioth. Commanded by the Council of Admirals. Each member contributes in proportion to its GDP. Supported by the Sirius Navy since 10 January 3308. "It is not possible to obtain any rank as with the Federal Navy and Imperial Navy." |
| [Sirius Navy](https://elite-dangerous.fandom.com/wiki/Sirius_Navy) | `155701` (2023-10-12) | "The private military fleet of Sirius Corporation", tasked with protecting Sirius interests. HQ Sirius. Uses Gutamaya ships in a royal blue livery, largely Imperial Cutters. |
| [Imperial Guard](https://elite-dangerous.fandom.com/wiki/Imperial_Guard) | `152428` (2022-06-19) | Elite Imperial security force defending Achenar, the Emperor, the Imperial Palace and the Imperial Family. "The only force under the Emperor's direct command." |
| [Council of Admirals](https://elite-dangerous.fandom.com/wiki/Council_of_Admirals) | `155728` (2023-10-17) | Seven admirals commanding the largest Alliance naval forces. It acts independently of the Assembly's councillors. A seventh, Sirius Navy seat was added on 10 January 3308. |
| [Admiral of the Fleet](https://elite-dangerous.fandom.com/wiki/Admiral_of_the_Fleet) | `151138` (2022-01-27) | "The highest rank in a navy". Lists known holders for the ADF, Federal Navy and Imperial Navy. |

**Ranks pages:**
- [Federation/Ranks](https://elite-dangerous.fandom.com/wiki/Federation/Ranks), rev `169647` (2026-04-25): 14 Federal Navy Auxiliary ranks, from Recruit to Admiral, with unlocks. For example, Midshipman unlocks the Federal Dropship, Petty Officer unlocks Sol, and Rear Admiral unlocks the Federal Corvette. Promotion comes through promotion missions.
- [Empire/Ranks](https://elite-dangerous.fandom.com/wiki/Empire/Ranks), rev `169649` (2026-04-25): 14 Imperial Navy Auxiliary ranks, from Outsider to King. For example, Master unlocks the Imperial Courier, Baron the Imperial Clipper, and Duke the Imperial Cutter.
- [Ranks](https://elite-dangerous.fandom.com/wiki/Ranks), rev `172602` (2026-09-21): overview of the 6 Pilots Federation rank categories, with a "Navy Ranks" section.

**Capital ship lists:** there is no separate list page. The known-ships tables sit inside the Farragut page (91 rows) and the Majestic page (64 rows).

**Categories and member counts** (from `list=allcategories` / `categorymembers`; counts include subcategories where noted):

| Category | Members |
| --- | --- |
| Category:Security forces | 22 pages: Advanced Tactical Response, Alliance Defence Force, Alliance Interpol, Allied Police Forces, Blue Epaulettes, Federal Criminal Investigations, Federal Intelligence Agency, Federal Navy, Federal Security Service, Imperial Guard, Imperial Intelligence, Imperial Internal Security Service, Imperial Navy, Marlinist Constabulary, Omega Company, Omnipol, Presidential Protection Detail, Sirius Navy, SOC, System Authority Vessel, The Emperor's Own, Void Rangers |
| Category:Capital Ships | 13 pages: Battlecruiser, Battleship, Capital Ship, Capital Ship Dock, Carrier, Carrier Construction Dock, Colonisation Ship, Drake-Class Carrier, Farragut-Class Battle Cruiser, Javelin-Class Carrier, Majestic-Class Interdictor, Operation Runner, Thargoid Titan |
| Category:NPC Units | 19 (17 pages, 2 subcats) |
| Category:Federation | 66 (64 pages, 2 subcats) |
| Category:Empire | 67 (65 pages, 2 subcats) |
| Category:Alliance | 35 (33 pages, 2 subcats) |
| Category:Titles | 18 |
| Category:Documents | 10 (treaties, including the London Treaty) |
| Category:Lists | 19 (includes Federation/Ranks, Empire/Ranks) |
| Category:Government agencies | 26 |
| Category:Conflicts | 11 |
| Category:Vessels | 31 |
| Category:Megaships | 39 |

### 3. Wiki scale

`meta=siteinfo` statistics on 2026-12-28: **2,801 content articles**, 66,309 pages, 171,704 edits, 7,662 images. The wiki has 269 categories. Lore-relevant ones include Lore (280; 261 pages, 19 subcats), Characters (375; 366 pages), Organizations (85; 75 pages, 10 subcats), Corporations (96), Key people (75), Star systems (160), Ships (114; 99 pages, 14 subcats), GalNet (2), Fiction (26), Mysteries (31), Thargoids (90) and Guardian (35).

### 4. Already ingested vs missing

**Local wiki cache** `relic-lab/work/wiki_cache/pages.json`: 422 pages, fetched 2026-12-15, about 7.0 MB of wikitext. It was built by `relic-lab/tools/fetch_fandom_lore.py` from 13 categories (Galactic Superpower, Power, Key people, Corporations, Organizations, Mysteries, Conflicts, Events, Timelines, Thargoids, Guardian, Megaships, Engineers) plus 49 anchor titles. It quarantines Category:GalNet and excludes Category:Ships, among others.

**Runtime vault** `relic-lore-v1.sqlite` (opened read-only): 3,815 `lore_records`. Of these, 276 are dossiers and 143 are codex entries; 415 records in total are Fandom-derived.

| Topic | Cache (full wikitext) | Vault / seed registry |
| --- | --- | --- |
| Federal Navy, Imperial Navy, Alliance Defence Force, Sirius Navy | Cached, same revids as live today | Present as **lead-only dossiers** of 138–511 characters |
| Federation, Empire, Alliance | Cached | Present |
| Core Dynamics, Gutamaya, INRA | Cached | Core Dynamics and Gutamaya present |
| O'Brien (admiral) | **Absent** | **Absent**. The only O'Brien lore is Tourist Beacon 0195 "O'Brien's War" (plus an unrelated "General Hunter O'Brien" in one GalNet article) |
| Farragut-Class Battle Cruiser, Majestic-Class Interdictor, Battlecruiser, Capital Ship, Battleship | **Absent** (12 of 13 Category:Capital Ships pages missing; only Thargoid Titan is cached) | **Absent**. Farragut appears only in passing, in 2 GalNet articles and 2 dossiers/codex entries |
| Federation/Ranks, Empire/Ranks, Ranks | **Absent** | Absent |
| Council of Admirals, Admiral of the Fleet, Imperial Guard | **Absent** | Council members appear as individual admiral dossiers |
| Other Category:Security forces pages | 11 of 22 cached; missing Imperial Guard, Imperial Intelligence, Imperial Internal Security Service, Federal Security Service, Federal Intelligence Agency, Allied Police Forces, System Authority Vessel, The Emperor's Own, and others | — |
| Category:Federation / Empire / Alliance page members | Federation 22 of 64 cached; Empire 26 of 65; Alliance 14 of 33 | — |

**Why the navy dossiers are thin:** `relic-lab/tools/extract_outer_graph.py` builds each dossier from `extract_lead_summary`, which stops at the first `== Heading ==` and caps the text at 560 characters. So the cached Federal Navy page (10.5 KB, with Overview, Ships, Services and Personnel sections) becomes a 324-character lead in the vault. The section text is on disk in the cache but is not reaching Nadir.

### 5. Proposed structured pull (plan-level only, nothing built)

**Order of categories and pages:**
1. **Navy core:** Category:Security forces (22 pages), plus Council of Admirals, Admiral of the Fleet, Federation/Ranks, Empire/Ranks and Ranks.
2. **Capital ships:** Category:Capital Ships (13 pages), including the Farragut and Majestic known-ships tables.
3. **Namesakes and people:** O'Brien and the Federal, Imperial and Alliance key-people categories (50, 41 and 25 members).
4. **Superpower context:** the missing members of Category:Federation, Category:Empire and Category:Alliance (treaties, government bodies, the London Treaty).
5. **Wider lore:** Category:Lore and its subcategories (Conflicts, Documents, Events, Timelines), only if the first four prove useful.

**Record shape** (one record per page, plus one per section):
- `title`, `pageid`, `url` (`fullurl`), `revid`, `revision_timestamp`
- `redirects_from`, `categories`
- `infobox_template` and `infobox_fields` (key/value, e.g. `CapInfobox` faction, dimensions, crew, hardpoints; `Organizationinfobox` leader, headquarters, established)
- `lead_text` and `sections[]` of `{heading, level, text}`, with references stripped but reference targets kept as citations
- `tables[]` for wikitables such as known ships and ranks (header plus rows)
- `links[]` (wikilink targets, for graph edges)
- `license`: "CC BY-SA 3.0", with `attribution` (page URL plus revid)
- `source_kind`: `fandom_cc_by_sa`

**Reuse and incremental strategy:**
- Reuse `fetch_fandom_lore.py`'s API client, category walker, batch fetch (20 titles, revisions + categories + info) and attribution writer.
- Change the category list through a parameter rather than editing defaults. Today the script has no category or title arguments, and it excludes Category:Ships, which would drop the capital-ship pages.
- Make it incremental: keep the existing `pages.json`, compare stored `revid` with the live `revid`, and refetch only changed or new pages. The current script rewrites the whole cache on every run, despite "resumable" in its docstring.
- Dedupe by `pageid` after resolving redirects, as the current code already does through `redirects_from`.
- Extend `extract_outer_graph.py` so navy and ship pages emit section-level records instead of only the 560-character lead. Keep the diegetic firewall: attribution stays out of Nadir's in-character prompt.
- Keep GalNet quarantine as is.

**Size estimate (inferred from page lengths):** the navy core plus ranks is about 22 + 5 pages, roughly 0.2 MB of wikitext. Capital Ships adds 13 pages, roughly 0.15 MB. The missing Federation, Empire and Alliance members add about 100 pages, roughly 1–2 MB. All 2,801 articles would be on the order of the current cache's average (about 16.7 KB per page), so roughly 45 MB. That is an extrapolation, and the earlier tendrils research advises against bulk-pulling the wiki.

**Politeness:** the delay defaults to 0.25 s between requests, with batches of 20 titles. The tendrils note says a datacenter fetch once got HTTP 402 while Dylan's PC got 200, so pulls should run from Dylan's PC.

**Attribution requirements (CC BY-SA 3.0):** credit the source, link the license, and note changes. Keep derivative data under the same license. Record title, URL and revid for every page, as `relic-lab/work/SOURCES_ATTRIBUTION.md` already does for the 422 cached pages. Frontier owns the underlying lore. Verbatim GalNet text stays quarantined.

### 6. Ingest first (ranked)

1. **Farragut-Class Battle Cruiser and Majestic-Class Interdictor pages, including their known-ships tables.** These are the only structured lists of named capital ships, and they answer the O'Brien sighting directly (FNS O'Brien). They are missing from both the cache and the vault.
2. **Section-level re-extraction of the four navy pages already cached** (Federal Navy, Imperial Navy, Alliance Defence Force, Sirius Navy). No download is needed. The full Overview, Ships, Services and Personnel sections are on disk, but Nadir only sees 138–511 character leads.
3. **O'Brien (admiral), Council of Admirals, Admiral of the Fleet.** Small pages that tie named ships to named commanders, which suits the lore archive's "notable admirals" question.
4. **Federation/Ranks, Empire/Ranks, Ranks.** These explain how pilots earn Navy ranks and what each rank unlocks, which connects to the missions thread (`mission-board-categories.md`).
5. **Battlecruiser, Capital Ship, and the remaining Category:Security forces pages** (Imperial Guard, intelligence and security services). These give Nadir the classification and command structure around the navies.

### Sources fetched (attribution)

| Page | URL | revid | timestamp (UTC) |
| --- | --- | --- | --- |
| O'Brien | https://elite-dangerous.fandom.com/wiki/O%27Brien | 168059 | 2025-10-15T03:30:30Z |
| Farragut-Class Battle Cruiser | https://elite-dangerous.fandom.com/wiki/Farragut-Class_Battle_Cruiser | 173497 | 2026-10-13T10:21:17Z |
| Majestic-Class Interdictor | https://elite-dangerous.fandom.com/wiki/Majestic-Class_Interdictor | 173498 | 2026-10-13T10:24:39Z |
| Battlecruiser | https://elite-dangerous.fandom.com/wiki/Battlecruiser | 157616 | 2024-05-02T12:36:21Z |
| Capital Ship | https://elite-dangerous.fandom.com/wiki/Capital_Ship | 173582 | 2026-10-14T13:32:39Z |
| Federal Navy | https://elite-dangerous.fandom.com/wiki/Federal_Navy | 173737 | 2026-10-18T00:51:54Z |
| Imperial Navy | https://elite-dangerous.fandom.com/wiki/Imperial_Navy | 173736 | 2026-10-18T00:49:54Z |
| Alliance Defence Force | https://elite-dangerous.fandom.com/wiki/Alliance_Defence_Force | 167419 | 2025-08-24T23:18:48Z |
| Sirius Navy | https://elite-dangerous.fandom.com/wiki/Sirius_Navy | 155701 | 2023-10-12T21:57:00Z |
| Imperial Guard | https://elite-dangerous.fandom.com/wiki/Imperial_Guard | 152428 | 2022-06-19T16:58:17Z |
| Council of Admirals | https://elite-dangerous.fandom.com/wiki/Council_of_Admirals | 155728 | 2023-10-17T13:17:23Z |
| Admiral of the Fleet | https://elite-dangerous.fandom.com/wiki/Admiral_of_the_Fleet | 151138 | 2022-01-27T02:40:44Z |
| Federation/Ranks | https://elite-dangerous.fandom.com/wiki/Federation/Ranks | 169647 | 2026-04-25T10:20:44Z |
| Empire/Ranks | https://elite-dangerous.fandom.com/wiki/Empire/Ranks | 169649 | 2026-04-25T10:22:39Z |
| Ranks | https://elite-dangerous.fandom.com/wiki/Ranks | 172602 | 2026-09-21T20:45:45Z |

Elite Dangerous Wiki contributors, CC BY-SA 3.0 (https://creativecommons.org/licenses/by-sa/3.0/). Elite Dangerous is copyright Frontier Developments plc.
