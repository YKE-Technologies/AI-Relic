---
id: "41"
title: "Global NPC Ship Encounter Registry: Log, Deduplicate & Share NPC Ship Scans Across Commanders"
status: done
target_version: "v1.6"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[08-social-encrypted-comms]]"
shipped_modules: []
tags: [plan, grok, journal, npc, encounters, registry, supabase, archive]
updated: 2026-12-28
---

# Plan 41: Global NPC Ship Encounter Registry

> **Identity: Grok**
> **Status:** Planned. Planning only; no app source, schema, or migration has been changed.
> **Depends on:** Existing journal ingest (`src-tauri/src/journal/`), SQLite layer (`src-tauri/src/db/`), YTEC Supabase sync (`src-tauri/src/sync/ytec_client.rs`), Lore Archive sub-tab strip.
> **Goal:** Record every NPC ship a commander scans, collapse repeated scan stages into one encounter, and let approved YTEC commanders search a shared registry such as "CMDR X met Shane Newton on 2026-12-28 at 07:19 UTC in HIP 88323". Real player CMDRs are never logged or uploaded.

---

## 0. Request & Scope

**Dylan (voice call, 2026-12-28):** "If you select a scan, like if you scan a ship… you sort of like get back information on like their name, their rank, and I'm talking about like NPC ships. It would be pretty neat to like, sorta have like a registry of like the encounters that people have had, and like globally you can see like this commander met Shane Newton on this day at this time at this place. It's a bit excess in terms of data, but I don't really care. It's cool and it's cheap."

**In scope**
- Parse `ShipTargeted` and keep NPC targets only.
- Collapse scan stages and rapid re-targets into one enriched encounter.
- Optionally attach a matching `Bounty` kill or NPC `ReceiveText` line.
- Store locally in SQLite; upload to a shared Supabase table only when allowed.
- Add a searchable registry, an NPC dossier timeline, and a recent-encounters feed.

**Out of scope**
- Logging, uploading, or displaying real player CMDRs, wingmates, or multicrew members.
- Combat analytics, kill tracking as its own feature, or bounty accounting.
- Public internet sharing outside the approved YTEC Supabase project.
- Any Nadir / AI involvement. The registry works fully in Zero-AI Mode.

---

## 1. Current Codebase Findings

### 1.1 Journal parser (`src-tauri/src/journal/`)
- `parser.rs::apply_journal_event` dispatches on `event`. Handled today: `Commander`, `LoadGame`, `Location` / `FSDJump`, `SupercruiseEntry`, `SupercruiseExit` / `ApproachBody`, `Docked`, `Undocked`, `DockingRequested` / `DockingGranted`, `SupercruiseDestinationDrop`, `FSSSignalDiscovered`, `Scan`, `SAASignalsFound` / `FSSBodySignals`, `ApproachSettlement`, `ColonisationConstructionDepot`, `ColonisationContribution`, `CarrierLocation` / `CarrierJump`, `CarrierStats`, `CargoTransfer`, `Cargo`, `Touchdown`, `Liftoff`, `LaunchSRV`, `DockSRV`, `MiningRefined`, `MaterialCollected`, `ProspectedAsteroid`, `AsteroidCracked`, `Materials`, `ShipLocker`, `MarketBuy`, `MarketSell`, `MissionCompleted`, `RedeemVoucher`, `CarrierBankTransfer`, `SAAScanComplete`, `ScanOrganic`.
- **`ShipTargeted`, `Bounty`, and `ReceiveText` are not handled.** They fall into the catch-all `_ => {}` arm (line ~943) and are ignored. No source file references `ShipTargeted`, `PilotName`, or `ReceiveText`.
- Ingest is incremental per file through `journal_cursor.byte_offset`, and only complete newline-terminated lines advance the cursor. Every line also passes `ship_voice::record_journal_event` first (in-memory ring, unaffected).
- Location context is already tracked in `pilot_state`: `cmdr_name`, `current_system`, `current_system_address`, `current_body_id`, `current_body_name`, `docked`, `docked_station`. `ShipTargeted` carries no system or body of its own, so encounter context comes from `pilot_state` at the time of the event.

### 1.2 Real journal evidence (local Saved Games journals, 37 files, read-only inspection)
- 140 `ShipTargeted` lines. `ScanStage` counts: 0 → 1, 1 → 3, 2 → 29, 3 → 68, plus 39 unlock lines (`TargetLocked: false`, no other fields).
- `PilotName` prefixes observed:

| `PilotName` prefix | Lines | Meaning | Registry action |
|---|---|---|---|
| `$npc_name_decorate:#name=Shane Newton;` | 15 | Named NPC pilot | **Log** (`named_npc`) |
| `$ShipName_Police_Independent;` (localised "System Authority Vessel") | 45 | Generic role NPC (police, military, etc.) | Log only if role NPCs are enabled (D2) |
| `$cmdr_decorate:#name=…;` | 1 | Real player CMDR | **Never log** |
| `$RolePanel2_crew; $cmdr_decorate:#name=…;` (localised "Crew CMDR …") | 10 | Real player acting as multicrew | **Never log** |
| absent | 69 | Unlock, or `ScanStage` 0–2 before the pilot is identified | Hold as pending; never write |

- **Stage 2 does not include `PilotName`.** Example: a stage 2 line for a Panther Clipper Mk II showed only `SquadronID`, and the stage 3 line five seconds later revealed `$cmdr_decorate`. So NPC-vs-player cannot be decided before stage 3.
- Named NPCs seen include Thilo, Reiko Lenz, Finn Murphy, Arch Stanton, Paul Groom, Michael Fenn, Bloodguard, Malcolm Cooper, ARIEL, Quennell, Adrian Rudnik, and **Shane Newton** (2026-12-28 07:19:55 UTC, stage 3, Competent, faction Xenological Protection Agency).
- Repeat targeting happens: Thilo twice 23 s apart, Quennell twice 23 s apart, Arch Stanton at 00:13:16 and again at 00:13:28.
- `Bounty`: 0 lines in local journals. `ReceiveText`: 2,809 on channel `npc`, including named NPC lines such as `From: "$npc_name_decorate:#name=Faustino Gomez;"`. `Scanned` (154 lines) means the commander was scanned by someone else and is not an encounter source.

### 1.3 SQLite layer (`src-tauri/src/db/`)
- Schema lives in `initialize_schema_and_seed` in `db/mod.rs` as `CREATE TABLE IF NOT EXISTS` batches, with later columns added through `ensure_column(conn, table, col, def)` (checks `PRAGMA table_info`, then `ALTER TABLE … ADD COLUMN`). No `user_version` migration counter.
- Settings live in `app_settings` (`key`, `value_json`). `local_only_mode` defaults to `"false"`; `active_layer` defaults to `"local"`.
- Feature tables are split into sibling modules where they grow (`db/social.rs`, `db/planned_names.rs`). A new `db/npc_encounters.rs` follows that pattern.

### 1.4 Supabase sync (`src-tauri/src/sync/ytec_client.rs`)
- PostgREST over `reqwest`: `apikey` header plus `bearer_auth(access_token)`, writes use `Prefer: resolution=merge-duplicates`.
- `sync_global_ytec` refuses unless `session.approved`. Batch pushes exist (`push_managed_systems_batch` chunks 50 rows per POST).
- `sync_global_state` (commands.rs) pulls plans, depots, carriers, claims, regions, managed systems, squadron registry, roster, channel keys, and comms, then merges into SQLite. It is called from Settings, Comms, Gallery, and the realtime comms handler.
- Ownership pattern: comms and presence policies allow approved members to insert only rows where `auth.uid()` equals the row's owner column.
- Migrations are numbered in `supabase/migrations/`; the latest is `0012_audit_hardening.sql`, so the new one is `0013`.

### 1.5 Local-Only Mode gating
- `local_only_mode` blocks outbound Spansh / Ardent / territory calls in commands, and the frontend realtime comms subscription is skipped when Local-Only Mode is on (`App.tsx`: `if (!authStatus?.ytec.approved || localOnlyMode) return;`).
- `sync_global_state` itself does not check `local_only_mode` in the backend. Plan 41 therefore puts its own explicit backend check in the NPC upload path rather than relying on the caller.

### 1.6 UI placement (`NavRail`, Archive, Comms)
- `NavRail.tsx`: **Archive** group holds **Lore Archive** (`archive`), plus Nadir when AI is enabled. The bottom **Comms** dock holds Forums (`comms`), Gallery, Squadron, Roster.
- `src/components/status/LoreArchivePage.tsx` has a sub-tab strip: Timeline, Cross-Reference, Field Logs, GalNet, Tourist Beacons, Codex, with lazy-loaded views. Its comment says the strip "keeps NavRail clean".
- **Recommendation:** add **NPC Encounters** as a Lore Archive sub-tab. It is a browsable historical record, it needs no new `NavSection`, and it leaves the NavRail unchanged. Alternative: a Forums/Comms tab if Dylan sees it as a social feed (D5).

---

## 2. Guardrails Check

- [x] Preserves HIP 88323 (`560182888811`) as Primary Home; no existing tables are altered beyond additive new tables.
- [x] No outbound public telemetry. Uploads go only to the private YTEC Supabase project, only for approved members, and never in Local-Only Mode.
- [x] Real player CMDRs are never written locally as encounters or uploaded (fail-closed classifier, §3.2).
- [x] No secrets, tokens, or personal paths in tracked files.
- [x] Works with Nadir OFF; no AI dependency.

---

## 3. Design

### 3.1 Capture flow
1. `apply_journal_event` gains `"ShipTargeted"`, `"Bounty"`, and `"ReceiveText"` arms that call a new `journal/npc_encounters.rs` module.
2. `TargetLocked: false` closes the current pending target without writing anything.
3. `ScanStage` 0–2 updates an in-memory (or settings-persisted) pending target: ship, faction if present, highest stage, first-seen timestamp, and location snapshot from `pilot_state`.
4. `ScanStage` 3 with `PilotName` runs the classifier. Players and unknown formats are discarded. NPCs open or merge an encounter.
5. The pending target is also flushed as discarded on `FSDJump`, `LoadGame`, or shutdown.

### 3.2 Strict NPC-only filter (fail closed)
Classify on the raw `PilotName` token, not the localised string:
- **Reject** if `PilotName` contains `$cmdr_decorate` anywhere. This catches both `$cmdr_decorate:#name=…;` and the multicrew form `$RolePanel2_crew; $cmdr_decorate:#name=…;`.
- **Reject** if `PilotName_Localised` starts with `CMDR ` or `Crew CMDR ` (belt and braces).
- **Accept as `named_npc`** if `PilotName` starts with `$npc_name_decorate:`.
- **Accept as `role_npc`** if `PilotName` starts with `$ShipName_` (e.g. `$ShipName_Police_Independent;`). Stored only when the role-NPC setting is on (D2).
- **Reject everything else**, including missing `PilotName`, plain-text names, and unknown `$…` tokens. Unknown formats are counted in a local diagnostic counter so new token shapes can be reviewed without ever being uploaded.
- The Supabase insert policy adds a server-side `CHECK` that `pilot_name_token` does not contain `cmdr_decorate`, so a buggy client still cannot upload a player.

### 3.3 Scan-stage and instance deduplication
- One encounter = one commander + one NPC identity + one system, within a cooldown window.
- NPC identity key: the raw `PilotName` token plus `PilotName_Localised` (role NPCs share a token, so the key also includes `Ship` for role NPCs).
- Default cooldown: **15 minutes** (D3 offers 10 or 15). If the same commander re-targets the same NPC in the same `system_address` within the cooldown, update the existing row: raise `max_scan_stage`, fill any missing rank/faction/legal/bounty fields, bump `last_seen_at` and `scan_count`. Otherwise insert a new row.
- Stage 0–2 lines never create rows. They only enrich the pending target that stage 3 resolves.
- A system change (`FSDJump`) ends the window for that system.
- Deterministic `encounter_id` = hash of `(observer_user_id, npc_key, system_address, window_start_bucket)`, so re-uploads and retries upsert the same remote row instead of duplicating it.

### 3.4 Optional enrichment
- `Bounty`: if a `Bounty` event names a victim (`VictimFaction`, `Target` ship type) that matches the open encounter's ship and faction within the window, set `outcome = 'killed'` and store `bounty_reward`. Matching is best-effort because `Bounty` has no pilot name; if ambiguous, leave the encounter unchanged.
- `ReceiveText` on channel `npc`: if `From` equals the encounter's `PilotName` token within the window (e.g. within 2 minutes), append the localised line to `comms_lines_json` (cap at 5 lines, 200 chars each).
- Enrichment never creates an encounter on its own.

### 3.5 Local SQLite schema (`db/npc_encounters.rs`)
```sql
CREATE TABLE IF NOT EXISTS npc_encounters (
    encounter_id TEXT PRIMARY KEY,
    npc_key TEXT NOT NULL,
    npc_kind TEXT NOT NULL,                 -- 'named_npc' | 'role_npc'
    pilot_name_token TEXT NOT NULL,
    npc_name TEXT NOT NULL,                 -- PilotName_Localised
    pilot_rank TEXT,
    ship TEXT,
    ship_localised TEXT,
    faction TEXT,
    legal_status TEXT,
    bounty INTEGER NOT NULL DEFAULT 0,      -- GlobalBounty at scan time
    max_scan_stage INTEGER NOT NULL DEFAULT 3,
    scan_count INTEGER NOT NULL DEFAULT 1,
    observer_user_id TEXT,                  -- YTEC user id when signed in
    observer_cmdr TEXT NOT NULL,
    system_name TEXT,
    system_address INTEGER,
    body_name TEXT,
    body_id INTEGER,
    station_name TEXT,                      -- set when docked
    first_seen_at TEXT NOT NULL,            -- journal timestamp (UTC)
    last_seen_at TEXT NOT NULL,
    outcome TEXT,                           -- NULL | 'killed'
    bounty_reward INTEGER,
    comms_lines_json TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'local',   -- 'local' | 'global_ytec'
    sync_state TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'synced' | 'held'
    journal_file TEXT
);
CREATE INDEX IF NOT EXISTS idx_npc_enc_name ON npc_encounters (npc_name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_npc_enc_seen ON npc_encounters (first_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_npc_enc_sys ON npc_encounters (system_address, first_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_npc_enc_sync ON npc_encounters (sync_state);
```
Settings keys in `app_settings`: `npc_registry_share` (default per D4), `npc_registry_include_role_npcs` (default per D2), `npc_registry_cooldown_min` (default 15), `npc_registry_last_pull_at`.

Optional history backfill (D6): a one-time pass that reads existing journal files from byte 0 into the encounter tables only, without touching `journal_cursor` or replaying other events, so past sightings such as Shane Newton appear immediately. It must replay `Location` / `FSDJump` / `SupercruiseExit` / `Docked` internally to rebuild location context.

### 3.6 Supabase (`supabase/migrations/0013_npc_encounters.sql`)
```sql
CREATE TABLE IF NOT EXISTS public.npc_encounters (
    encounter_id TEXT PRIMARY KEY,
    observer_user_id UUID NOT NULL DEFAULT auth.uid(),
    observer_cmdr TEXT NOT NULL,
    npc_kind TEXT NOT NULL CHECK (npc_kind IN ('named_npc', 'role_npc')),
    pilot_name_token TEXT NOT NULL CHECK (pilot_name_token NOT ILIKE '%cmdr_decorate%'),
    npc_name TEXT NOT NULL CHECK (npc_name !~* '^(crew )?cmdr '),
    pilot_rank TEXT,
    ship TEXT,
    ship_localised TEXT,
    faction TEXT,
    legal_status TEXT,
    bounty BIGINT NOT NULL DEFAULT 0,
    system_name TEXT,
    system_address BIGINT,
    body_name TEXT,
    station_name TEXT,
    first_seen_at TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL,
    scan_count INTEGER NOT NULL DEFAULT 1,
    outcome TEXT,
    bounty_reward BIGINT,
    comms_lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_npc_encounters_name ON public.npc_encounters (lower(npc_name));
CREATE INDEX IF NOT EXISTS idx_npc_encounters_seen ON public.npc_encounters (first_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_npc_encounters_system ON public.npc_encounters (system_address, first_seen_at DESC);

ALTER TABLE public.npc_encounters ENABLE ROW LEVEL SECURITY;
-- Approved members read everything
CREATE POLICY "npc_encounters_select_approved" ON public.npc_encounters FOR SELECT TO authenticated
USING (public.is_approved_ytec_member());
-- Members write only their own sightings
CREATE POLICY "npc_encounters_insert_own" ON public.npc_encounters FOR INSERT TO authenticated
WITH CHECK (public.is_approved_ytec_member() AND observer_user_id = auth.uid());
CREATE POLICY "npc_encounters_update_own" ON public.npc_encounters FOR UPDATE TO authenticated
USING (public.is_approved_ytec_member() AND observer_user_id = auth.uid())
WITH CHECK (public.is_approved_ytec_member() AND observer_user_id = auth.uid());
CREATE POLICY "npc_encounters_delete_own_or_architect" ON public.npc_encounters FOR DELETE TO authenticated
USING (public.is_approved_ytec_member() AND (observer_user_id = auth.uid() OR public.is_ytec_architect()));
```
Applying the migration to the live Supabase project is a separate, explicit step that needs Dylan's go-ahead.

### 3.7 Sync rules (`ytec_client.rs`)
- New `push_npc_encounters_batch(session, rows)`: POST arrays of up to 50 rows with `Prefer: resolution=merge-duplicates`, same header pattern as `push_managed_systems_batch`.
- New `pull_npc_encounters(session, since)`: `select=*&updated_at=gt.{last_pull}&order=updated_at.asc&limit=1000`, merged into SQLite with `source = 'global_ytec'`. Remote rows never overwrite a local row's `sync_state`.
- **Upload allowed only when all hold:** signed in, `session.approved`, `local_only_mode == false`, and `npc_registry_share == true`. Checked in the backend before any request.
- **Throttle:** flush pending rows at most once every 60 s, on journal ingest batches, on app close, and when the user presses Sync. Failures leave rows `pending` for the next flush.
- **Local-Only Mode:** encounters are still recorded locally; `sync_state` stays `held`. When Local-Only Mode is turned off, held rows become `pending` only if sharing is on.
- Pulls are allowed whenever signed in and approved and not Local-Only, even if the user chose not to share their own sightings (read without contributing), subject to D4.

### 3.8 Storage estimate
- About 200 B per row of payload (ids, names, ship, faction, system, timestamps). With SQLite index overhead, roughly 350–450 B per row locally; in Postgres, roughly 400–600 B per row including indexes.
- Local journals show 15 named-NPC scan lines across about two weeks for one commander, well under 1,000 rows per commander per year. At 50 commanders that is on the order of 25 MB per year at most, and far less in practice. Cheap, as Dylan said.

### 3.9 Tauri commands / IPC
- `list_npc_encounters(filter, scope, limit, offset)`: `scope` = `mine` | `global`; filters on NPC name, system, commander, faction, ship, rank, date range.
- `get_npc_dossier(npc_key_or_name)`: all sightings of one NPC across commanders and systems, ordered by time, plus summary counts (sightings, distinct commanders, distinct systems, first and last seen, ships and factions observed).
- `list_recent_npc_encounters(limit)`.
- `sync_npc_encounters()`: manual flush and pull, subject to §3.7.
- `set_npc_registry_prefs(share, include_role_npcs, cooldown_min)`.
- Frontend wrappers in `src/lib/ipc.ts`; refresh on `journal://updated`.

### 3.10 UI
- **Lore Archive → NPC Encounters** sub-tab (lazy-loaded `NpcEncountersView.tsx`), with three views:
  - **Registry:** search box plus filter chips (NPC, system, commander, faction, ship, rank), sortable table: time, NPC, rank, ship, faction, legal status, bounty, commander, system / body / station. Scope toggle **Mine / Global**.
  - **NPC dossier:** opened by clicking an NPC name. Header with sighting counts, then a timeline of "CMDR X met Shane Newton · 3312-12-28 07:19 UTC · HIP 88323", with attached comms lines and kill outcome when present.
  - **Recent feed:** latest encounters across commanders, newest first.
- Times are stored in UTC and displayed in the commander's local zone with a zone label; the dossier can toggle UTC.
- Status line shows sharing state: "Sharing on", "Local only", or "Hard Local-Only Mode: nothing uploaded".
- Plain wording throughout; no filler praise.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M41.1** | Parser arms for `ShipTargeted`, `Bounty`, `ReceiveText`; pending-target buffer; NPC classifier | Unit tests with real-shaped lines: named NPC logged; `$cmdr_decorate` rejected; `$RolePanel2_crew; $cmdr_decorate` rejected; stage 2 without `PilotName` writes nothing; unlock writes nothing; unknown token rejected and counted |
| **M41.2** | Dedup: stage collapse, 15-minute same-NPC same-system cooldown, deterministic `encounter_id` | Thilo scanned twice 23 s apart yields one row with `scan_count = 2`; Arch Stanton and Paul Groom 9 s apart yield two rows; same NPC after `FSDJump` yields a new row |
| **M41.3** | SQLite `npc_encounters` table, indexes, settings keys, query functions | Fresh DB and existing DB both gain the table; filters by name/system/commander/faction/ship/rank return expected rows |
| **M41.4** | Optional enrichment from `Bounty` and NPC `ReceiveText` | Matching comms line attaches to the open encounter; ambiguous `Bounty` leaves the row unchanged; enrichment alone creates no row |
| **M41.5** | Supabase migration `0013_npc_encounters.sql` (written, not applied without approval) | SQL review: RLS on, own-row insert/update, `cmdr_decorate` CHECK rejects a player token |
| **M41.6** | `push_npc_encounters_batch`, `pull_npc_encounters`, throttle, Local-Only and sharing gates | With Local-Only Mode on, zero outbound requests and rows marked `held`; sharing off means no uploads; retries upsert the same `encounter_id` |
| **M41.7** | Lore Archive → NPC Encounters sub-tab: registry, dossier, recent feed | Search "Shane Newton" opens the dossier timeline; NavRail unchanged; works with Nadir OFF |
| **M41.8** | Optional history backfill of existing journals (D6) | Backfill reproduces the same rows as live ingest for the same files; `journal_cursor` unchanged |

---

## 5. Open Decisions

| # | Decision | Draft default |
|---|---|---|
| D1 | Where the registry lives in the UI | Lore Archive sub-tab "NPC Encounters" |
| D2 | Include generic role NPCs (`$ShipName_…`, e.g. "System Authority Vessel") | Off by default; optional toggle, stored as `role_npc` |
| D3 | Re-target cooldown | 15 minutes (10 also fine) |
| D4 | Sharing default | Opt-in toggle, off until the commander turns it on; uploads still blocked by Local-Only Mode |
| D5 | Show commander names on global rows | Yes, CMDR name only (needed for "CMDR X met …") |
| D6 | Backfill past journals | Yes, one-time, encounter tables only |
| D7 | Registry audience | Approved YTEC members only, matching existing shared tables |

---

## 6. Risks & Edge Cases

- **Player leakage:** multicrew "Crew CMDR" tokens and future token formats. Mitigated by rejecting any token containing `cmdr_decorate`, rejecting unknown formats, and the server-side CHECK.
- **Stage 2 ambiguity:** ship and faction alone cannot tell NPC from player. Never write before stage 3.
- **Name collisions:** different NPCs can share a generated name. The dossier groups by name but shows ship, faction, and system so collisions are visible; `npc_key` keeps the raw token.
- **Missing location:** if `pilot_state` has no current system (e.g. partial journal), store the encounter with null system and show "Unknown system".
- **Historical cursor:** existing journals are already consumed past their `ShipTargeted` lines, so without backfill only new scans appear.
- **Clock and zone display:** journal timestamps are UTC; convert for display only.
- **Volume from role NPCs:** police scans are 3× the named-NPC count locally, which is why D2 defaults them off.
