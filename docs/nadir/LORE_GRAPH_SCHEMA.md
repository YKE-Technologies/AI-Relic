# Nadir Temporal Lore Graph & Corporation Taxonomy Schema (Design Spec)

Design blueprint for upgrading `relic_lore_v1.sqlite` from a flat `mentions` graph into a **Temporal Entity-Relationship Knowledge Graph** over GalNet, Codex, Tourist Beacons, Generation Ships, and YTEC Chronicles.

Status: **Planned (Design Only — Do Not Edit Live Vault While Training Runs)**

---

## 1. Separating Event Time From Publication Time

Right now `lore_records.date_iso` records only when a GalNet article was **published** (e.g., `3312-12-17`). When a `3312` dispatch references an earlier event (*"Following the August 3308 Proteus Wave backfire in HIP 22460..."*), that historical timestamp is lost inside raw prose.

### Proposed `lore_events` Table
| Column | Type | Purpose |
| :--- | :--- | :--- |
| `event_id` | `TEXT PRIMARY KEY` | Stable slug (e.g., `evt_3308_08_proteus_wave`) |
| `title` | `TEXT NOT NULL` | Short canonical event name |
| `event_date_iso` | `TEXT` | Exact or partial Galactic date (`3308-08-09`, `3308-08`, or `3308`) |
| `date_precision` | `TEXT` | `'day' \| 'month' \| 'year' \| 'era'` |
| `location_entity_id` | `TEXT` | FK to `lore_entities` (star system / station / nebula) |
| `event_category` | `TEXT` | `'battle' \| 'assassination' \| 'treaty' \| 'discovery' \| 'colonisation' \| 'corporate_merger' \| 'catastrophe' \| 'election'` |
| `arc_id` | `TEXT` | FK to `lore_arcs` |
| `summary` | `TEXT NOT NULL` | Concise factual summary |

### Temporal & Causal Edges (in `lore_edges`)
- `reported_in`: `event_id -> record_id` (first/primary GalNet or beacon reporting the event)
- `references_event`: `record_id -> event_id` (later GalNet article citing an earlier event)
- `precedes` / `caused`: `event_a -> event_b` (chronological & causal chain across arcs)
- `year_start` / `year_end` on every edge (already present in `schema.sql`), capturing allegiance shifts, leadership tenures, wars, and corporate takeovers over time.

---

## 2. Fine-Grained Corporation & Institution Taxonomy

Currently `151` organizations sit under a single generic `entity_kind = 'institution'`. Adding an **`entity_subtype`** column on `lore_entities` separates fundamentally different actors in Elite Dangerous:

| `entity_subtype` | Role in the Galaxy | Examples |
| :--- | :--- | :--- |
| `ship_manufacturer` | Hull, module, and FSD aerospace builders | Faulcon DeLacy, Lakon Spaceways, Gutamaya, Core Dynamics, Zorgon Peterson, Saud Kruger, Achilles Aerospace |
| `megacorp_conglomerate` | Multi-sector supranational powers | Sirius Corporation, Wreaken Construction, Supratech, Brewer Corporation |
| `research_science` | Scientific, biotech, xenological, and AX research orgs | Azimuth Biotech, Aegis, Turner Research Group, Holloway Bioscience, Canonn Interstellar, YKE Technologies |
| `colonisation_infrastructure` | Trailblazers ports, megaships, and logistics | Brewer Corporation (Trailblazers), Orbital Construction Authorities, YKE Technologies |
| `media_news` | Galactic journalism and broadcast networks | Vox Galactica, GalNet, The Federal Times, Imperial Herald |
| `military_intel_agency` | Navies, intelligence, and joint taskforces | Federal Navy, Imperial Navy, Alliance Defence Force, ACT (Affiliated Counter-Terrorism), FIA |
| `clandestine_cabal` | Secret, unacknowledged, or historical black-ops | INRA, The Club, The Dark Wheel, Black Flight, Project Dynasty |
| `political_movement` | Ideological, separatist, or religious blocs | Marlinists, Neo-Marlinist Liberation Army (NMLA), Order of the Far God |
| `pilots_guild` | Independent pilot & trade authorities | Pilots' Federation, Universal Cartographics, Vista Genomics |

---

## 3. GalNet Dispatch Sub-Type Schema (`dispatch_category`)

Adding `dispatch_category` to `lore_records` (for `source_kind = 'galnet'`) allows instant filtering in both Nadir's RAG and a future in-app Galactic Archive:

- `politics` — Superpower elections, Senate/Congress decrees, Powerplay shifts
- `xeno_war` — Thargoid invasions, Titan assaults, AX offensives, Spire sites
- `corporate_economy` — Ship launches, mergers, trade wars, megacorp initiatives
- `trailblazers_colonisation` — Brewer Trailblazers expansion, new colonies, infrastructure
- `science_mystery` — Guardian ruins, anomalies, disappearances, Raxxla/Dynasty clues
- `crime_security` — Piracy, NMLA bombings, lockdowns, law enforcement crackdowns
- `community_goal` — Galaxy-wide hauling, mining, or combat initiatives

---

## 4. Typed Entity-to-Entity Relationship Vocabulary

Moving beyond flat `mentions` links so Nadir and the UI graph understand *how* actors relate:

- **Governance & Command:** `led_by`, `founded_by`, `allegiance_to`, `power_of`, `defected_to`
- **Corporate & Material:** `subsidiary_of`, `acquired_by`, `manufactured_by`, `funded_by`, `affiliated_with`
- **Conflict & Diplomacy:** `allied_with`, `opposed`, `sanctioned`, `investigated_by`
- **Spatial & Temporal:** `headquartered_at`, `occurred_at`, `precedes`, `caused`, `references_event`

---

## 5. Offline Extraction Pipeline (Post-Training)

1. Run a local structured-JSON extractor (using `Qwen3.5-4B` or `Granite 4 Tiny-H` once training finishes) across all `905` full-text GalNet articles in `relic_lore_v1.sqlite`.
2. Validate every extracted entity, subtype, event date (`YYYY-MM-DD` / `YYYY-MM` / `YYYY`), and edge against a strict schema before upserting into SQLite.
3. Re-embed new event summaries with `bge-small-en-v1.5` so Nadir can traverse `character -> corporation (subtype) -> event (3308) -> causal follow-up (3312)` in `< 100 ms` on CPU.
4. Expose the same SQLite graph later inside an in-app **Galactic Archive & Entity-Relationship Map** tab.
