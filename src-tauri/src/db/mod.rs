mod bgs;
mod social;
mod types;
mod planned_names;
mod npc_encounters;
mod hangar;
mod bgs_missions;
mod colonization_timeline;
mod career;
mod engineering;
mod incidents;
mod on_foot_crew;
mod cost_ledger;
mod depot_plan_links;
mod contribution;
mod journal_query;
mod galaxy_journal;
mod trade_market;
mod chronicle;

pub use bgs::*;
pub use social::*;
pub use types::*;
pub use planned_names::*;
pub use npc_encounters::*;
pub use hangar::*;
pub use bgs_missions::*;
pub use colonization_timeline::*;
pub use career::*;
pub use engineering::*;
pub use incidents::*;
pub use on_foot_crew::*;
pub use cost_ledger::*;
pub use depot_plan_links::*;
pub use contribution::*;
pub use journal_query::*;
pub use galaxy_journal::*;
pub use trade_market::*;
pub use chronicle::*;

use crate::journal::models::{
    ActiveDepot, CargoItem, CarrierCargoItem, DepotResource, FleetCarrier, PilotState, SystemSignal,
};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension, Result as SqlResult};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

const BASELINE_JSON: &str = include_str!("../../../data/hip_88323_baseline.json");
const CATALOG_JSON: &str = include_str!("../../../data/trailblazers_catalog.json");

/// Plan 52 F-05: canonical Local-Only Mode check shared by all outbound network commands.
pub fn is_local_only_mode(conn: &Connection) -> bool {
    get_setting_bool(conn, "local_only_mode").unwrap_or(false)
}

/// Plan 52 F-05: rejects outbound network actions when Hard Local-Only Mode is active.
pub fn require_online_mode(conn: &Connection) -> Result<(), String> {
    if is_local_only_mode(conn) {
        return Err(
            "Local-Only Mode is enabled. Disable Local-Only Mode in Settings to use online sync or squadron features."
                .to_string(),
        );
    }
    Ok(())
}

pub fn resolve_db_path(fallback_dir: Option<PathBuf>) -> PathBuf {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let dir = PathBuf::from(appdata).join("YTEC").join("AI-Relic");
        if std::fs::create_dir_all(&dir).is_ok() {
            return dir.join("relic.db");
        }
    }
    let dir = fallback_dir.unwrap_or_else(|| PathBuf::from("."));
    let _ = std::fs::create_dir_all(&dir);
    dir.join("relic.db")
}

pub fn open_and_initialize(fallback_dir: Option<PathBuf>) -> Result<Connection, String> {
    let db_path = resolve_db_path(fallback_dir);
    let conn = Connection::open(&db_path).map_err(|e| format!("open db: {e}"))?;
    conn.pragma_update(None, "journal_mode", "WAL")
        .map_err(|e| format!("wal pragma: {e}"))?;
    // Plan 52 F-02: WAL + NORMAL synchronous is crash-safe and avoids per-statement NTFS fsync stalls.
    let _ = conn.pragma_update(None, "synchronous", "NORMAL");
    let _ = conn.pragma_update(None, "busy_timeout", 5000);
    let _ = conn.pragma_update(None, "temp_store", "MEMORY");
    let _ = conn.pragma_update(None, "cache_size", -16000);
    initialize_schema_and_seed(&conn)?;
    hydrate_lore_seed_if_empty(&conn);
    prune_bounded_tables(&conn);
    Ok(conn)
}

/// Plan 54 (D7): opens a short-lived worker SQLite connection to the same WAL database
/// so full-history journal replays never stall `AppState::db` for concurrent UI commands.
pub fn open_worker_connection(db_path: &std::path::Path) -> Result<Connection, String> {
    let conn = Connection::open(db_path).map_err(|e| format!("open worker db: {e}"))?;
    let _ = conn.pragma_update(None, "journal_mode", "WAL");
    let _ = conn.pragma_update(None, "synchronous", "NORMAL");
    let _ = conn.pragma_update(None, "busy_timeout", 5000);
    let _ = conn.pragma_update(None, "temp_store", "MEMORY");
    let _ = conn.pragma_update(None, "cache_size", -16000);
    Ok(conn)
}

fn locate_lore_seed_path() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("resources").join("lore_seed.sqlite"));
            candidates.push(dir.join("lore_seed.sqlite"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("src-tauri").join("resources").join("lore_seed.sqlite"));
        candidates.push(cwd.join("resources").join("lore_seed.sqlite"));
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Hydrates fresh installs with the bundled offline lore seed (`lore_seed.sqlite`)
/// whenever Codex, Beacons, or Timeline tables are empty, then rebuilds `lore_fts`.
pub fn hydrate_lore_seed_if_empty(conn: &Connection) {
    let codex_cnt: i64 = conn
        .query_row("SELECT COUNT(*) FROM codex_entries", [], |r| r.get(0))
        .unwrap_or(0);
    let beacon_cnt: i64 = conn
        .query_row("SELECT COUNT(*) FROM tourist_beacons", [], |r| r.get(0))
        .unwrap_or(0);
    let timeline_cnt: i64 = conn
        .query_row("SELECT COUNT(*) FROM timeline_events", [], |r| r.get(0))
        .unwrap_or(0);
    if codex_cnt > 0 && beacon_cnt > 0 && timeline_cnt > 0 {
        return;
    }

    let Some(seed_path) = locate_lore_seed_path() else {
        return;
    };
    let escaped = seed_path.to_string_lossy().replace('\'', "''");
    if conn
        .execute_batch(&format!("ATTACH DATABASE '{escaped}' AS lore_seed;"))
        .is_err()
    {
        return;
    }

    let copy_sql = "
        INSERT OR IGNORE INTO galnet_articles SELECT * FROM lore_seed.galnet_articles;
        INSERT OR IGNORE INTO tourist_beacons SELECT * FROM lore_seed.tourist_beacons;
        INSERT OR IGNORE INTO codex_entries SELECT * FROM lore_seed.codex_entries;
        INSERT OR IGNORE INTO lore_registry SELECT * FROM lore_seed.lore_registry;
        INSERT OR IGNORE INTO timeline_events SELECT * FROM lore_seed.timeline_events;
        INSERT OR IGNORE INTO field_logs SELECT * FROM lore_seed.field_logs;
        INSERT OR IGNORE INTO community_goals SELECT * FROM lore_seed.community_goals;
        INSERT OR IGNORE INTO entity_aliases SELECT * FROM lore_seed.entity_aliases;
        DROP TABLE IF EXISTS lore_fts;
        CREATE VIRTUAL TABLE lore_fts USING fts5(
            ref_id UNINDEXED,
            source UNINDEXED,
            title,
            subtitle,
            date_or_meta,
            body,
            tokenize='porter unicode61'
        );
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'codex:' || entry_id, 'codex', title,
               CASE WHEN subcategory = '' THEN category ELSE category || ' // ' || subcategory END,
               category, body FROM codex_entries;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'beacon:' || beacon_id, 'beacon', '#' || beacon_id || ' · ' || name,
               CASE WHEN distance_ls = '' THEN system_name ELSE system_name || ' (' || distance_ls || ')' END,
               CASE WHEN beacon_set = '' THEN 'Tourist Beacon' ELSE beacon_set END, body FROM tourist_beacons;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'galnet:' || uid, 'galnet', title, 'GalNet Dispatch // ' || galnet_date, galnet_date, body FROM galnet_articles;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'registry:' || entry_id, 'registry', title, 'Galactic Registry // ' || kind,
               COALESCE(CAST(year_galactic AS TEXT), kind), body FROM lore_registry;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'field_log:' || log_id, 'field_log', series_title || ' — ' || title,
               CASE WHEN system_name = '' THEN kind ELSE system_name || ' // ' || kind END,
               CASE WHEN date_label = '' THEN 'Part ' || part_num ELSE date_label END, body FROM field_logs;
        INSERT INTO lore_fts (ref_id, source, title, subtitle, date_or_meta, body)
        SELECT 'cg:' || cg_id, 'cg', title, 'Community Goal // ' || date_label, outcome, body FROM community_goals;
    ";
    let _ = conn.execute_batch(copy_sql);
    let _ = conn.execute_batch("DETACH DATABASE lore_seed;");
}

/// Keeps high-frequency log tables and the SQLite WAL bounded over months of operation.
fn prune_bounded_tables(conn: &Connection) {
    let _ = conn.execute(
        "DELETE FROM mining_prospector_log
         WHERE id NOT IN (
           SELECT id FROM mining_prospector_log
           ORDER BY timestamp DESC, id DESC
           LIMIT 200
         )",
        [],
    );
    let _ = conn.execute(
        "DELETE FROM mining_yield_events
         WHERE id NOT IN (
           SELECT id FROM mining_yield_events
           ORDER BY timestamp DESC, id DESC
           LIMIT 5000
         )",
        [],
    );
    let _ = conn.execute(
        "DELETE FROM pilot_finance_events
         WHERE id NOT IN (
           SELECT id FROM pilot_finance_events
           ORDER BY timestamp DESC, id DESC
           LIMIT 5000
         )",
        [],
    );
    let _ = conn.execute(
        "DELETE FROM system_bgs_snapshots
         WHERE rowid NOT IN (
           SELECT rowid FROM system_bgs_snapshots
           ORDER BY recorded_at DESC, rowid DESC
           LIMIT 1000
         )",
        [],
    );
    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA optimize;");
}

pub(crate) fn ensure_column(conn: &Connection, table: &str, col: &str, col_def: &str) -> Result<(), String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| format!("pragma table_info({table}): {e}"))?;
    let existing: Vec<String> = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| format!("query table_info({table}): {e}"))?
        .filter_map(|r| r.ok())
        .collect();
    if !existing.iter().any(|c| c == col) {
        conn.execute(
            &format!("ALTER TABLE {table} ADD COLUMN {col} {col_def}"),
            [],
        )
        .map_err(|e| format!("alter {table} add {col}: {e}"))?;
    }
    Ok(())
}

pub fn initialize_schema_and_seed(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS system_bodies (
            body_id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            body_type TEXT NOT NULL,
            sub_type TEXT,
            parent_id INTEGER NOT NULL,
            parent_type TEXT NOT NULL,
            distance_to_arrival_ls REAL,
            radius_m REAL,
            mass REAL,
            mass_unit TEXT,
            surface_temp_k REAL,
            gravity_g REAL,
            landable INTEGER NOT NULL DEFAULT 0,
            atmosphere_type TEXT,
            volcanism_type TEXT,
            semi_major_axis_m REAL,
            eccentricity REAL NOT NULL DEFAULT 0.0,
            inclination_rad REAL NOT NULL DEFAULT 0.0,
            periapsis_rad REAL NOT NULL DEFAULT 0.0,
            ascending_node_rad REAL NOT NULL DEFAULT 0.0,
            mean_anomaly_rad REAL NOT NULL DEFAULT 0.0,
            orbital_period_s REAL,
            rotation_period_s REAL,
            axial_tilt_rad REAL,
            epoch_utc INTEGER NOT NULL,
            rings_json TEXT NOT NULL DEFAULT '[]',
            composition_json TEXT NOT NULL DEFAULT '[]',
            materials_json TEXT NOT NULL DEFAULT '[]',
            surface_signals_json TEXT NOT NULL DEFAULT '[]',
            orbital_slots INTEGER,
            surface_slots INTEGER,
            source TEXT NOT NULL DEFAULT 'baseline',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS system_stations (
            market_id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            station_type TEXT NOT NULL,
            controlling_faction TEXT,
            primary_economy TEXT,
            distance_to_arrival_ls REAL,
            landing_pads_json TEXT,
            state TEXT,
            source TEXT NOT NULL DEFAULT 'baseline',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS system_signals (
            signal_key TEXT PRIMARY KEY,
            signal_name TEXT NOT NULL,
            signal_type TEXT,
            is_station INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS construction_plans (
            id TEXT PRIMARY KEY,
            layer TEXT NOT NULL,
            body_id INTEGER NOT NULL,
            slot_kind TEXT NOT NULL,
            slot_index INTEGER NOT NULL,
            facility_key TEXT NOT NULL,
            custom_name TEXT,
            status TEXT NOT NULL DEFAULT 'planned',
            priority INTEGER NOT NULL DEFAULT 0,
            notes TEXT,
            updated_by TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS active_depots (
            market_id INTEGER PRIMARY KEY,
            body_id INTEGER,
            plan_id TEXT,
            build_type TEXT,
            station_name TEXT NOT NULL,
            progress REAL NOT NULL DEFAULT 0.0,
            complete INTEGER NOT NULL DEFAULT 0,
            failed INTEGER NOT NULL DEFAULT 0,
            resources_json TEXT NOT NULL DEFAULT '[]',
            source_cmdr TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS depot_contributions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            market_id INTEGER NOT NULL,
            cmdr_name TEXT,
            commodity_symbol TEXT NOT NULL,
            commodity_name TEXT NOT NULL,
            amount INTEGER NOT NULL,
            timestamp TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_depot_contributions_dedup
            ON depot_contributions(market_id, commodity_symbol, amount, timestamp);

        CREATE TABLE IF NOT EXISTS hauler_claims (
            claim_id TEXT PRIMARY KEY,
            depot_market_id INTEGER NOT NULL,
            commodity_symbol TEXT NOT NULL,
            cmdr_name TEXT NOT NULL,
            claimed_tons INTEGER NOT NULL,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS fleet_carriers (
            market_id INTEGER PRIMARY KEY,
            callsign TEXT NOT NULL,
            name TEXT,
            carrier_type TEXT NOT NULL DEFAULT 'FleetCarrier',
            owner_cmdr TEXT,
            current_system TEXT,
            parked_body_id INTEGER,
            tritium INTEGER,
            total_capacity INTEGER,
            cargo_used INTEGER,
            free_space INTEGER,
            cargo_json TEXT NOT NULL DEFAULT '[]',
            source TEXT NOT NULL DEFAULT 'journal_delta',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS pilot_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            cmdr_name TEXT,
            ship_type TEXT,
            ship_name TEXT,
            ship_ident TEXT,
            current_system TEXT,
            current_system_address INTEGER,
            current_body_id INTEGER,
            current_body_name TEXT,
            docked INTEGER NOT NULL DEFAULT 0,
            docked_station TEXT,
            docked_market_id INTEGER,
            cargo_count INTEGER NOT NULL DEFAULT 0,
            cargo_json TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT
        );

        CREATE TABLE IF NOT EXISTS journal_cursor (
            file_name TEXT PRIMARY KEY,
            byte_offset INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_profiles (
            user_id TEXT PRIMARY KEY,
            auth_provider TEXT NOT NULL DEFAULT 'local',
            cmdr_name TEXT NOT NULL DEFAULT 'YTEC Pilot',
            handle TEXT,
            squadron_title TEXT,
            timezone TEXT,
            bio TEXT NOT NULL DEFAULT '',
            avatar_data_url TEXT,
            encryption_pubkey TEXT,
            discord_handle TEXT,
            role TEXT NOT NULL DEFAULT 'architect',
            approved INTEGER NOT NULL DEFAULT 1,
            ship_cargo_capacity INTEGER NOT NULL DEFAULT 720,
            default_pad_size TEXT NOT NULL DEFAULT 'L',
            default_sourcing_ly INTEGER NOT NULL DEFAULT 50,
            home_carrier_market_id INTEGER,
            pinned_commodities_json TEXT NOT NULL DEFAULT '[]',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS comms_messages (
            id TEXT PRIMARY KEY,
            room_id TEXT NOT NULL,
            room_kind TEXT NOT NULL,
            sender_id TEXT NOT NULL,
            sender_cmdr TEXT NOT NULL,
            sender_handle TEXT,
            recipient_id TEXT,
            body_text TEXT,
            ciphertext_b64 TEXT,
            nonce_b64 TEXT,
            sender_pubkey_b64 TEXT,
            recipient_pubkey_b64 TEXT,
            key_epoch INTEGER,
            attachment_json TEXT,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_comms_room_created
            ON comms_messages (room_id, created_at ASC);

        CREATE TABLE IF NOT EXISTS squadron_channel_keys (
            epoch INTEGER NOT NULL,
            recipient_user_id TEXT NOT NULL,
            wrapped_key_b64 TEXT NOT NULL,
            nonce_b64 TEXT NOT NULL,
            sender_pubkey_b64 TEXT NOT NULL,
            created_by TEXT,
            created_at TEXT NOT NULL,
            PRIMARY KEY (epoch, recipient_user_id)
        );

        CREATE TABLE IF NOT EXISTS planet_captures (
            file_path TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            system_address INTEGER,
            body_id INTEGER,
            body_name TEXT,
            latitude_deg REAL,
            longitude_deg REAL,
            altitude_m REAL,
            heading_deg REAL,
            planet_radius_m REAL,
            captured_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_planet_captures_body
            ON planet_captures (body_id, captured_at DESC);

        CREATE TABLE IF NOT EXISTS surface_pois (
            poi_key TEXT PRIMARY KEY,
            body_id INTEGER NOT NULL,
            poi_name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'human_poi',
            latitude_deg REAL,
            longitude_deg REAL,
            first_seen_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL,
            last_seen_day TEXT NOT NULL,
            sightings_count INTEGER NOT NULL DEFAULT 1,
            distinct_days INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS system_bgs_snapshots (
            day_key TEXT PRIMARY KEY,
            recorded_at TEXT NOT NULL,
            population INTEGER NOT NULL DEFAULT 0,
            allegiance TEXT NOT NULL DEFAULT 'Independent',
            government TEXT NOT NULL DEFAULT 'None',
            security TEXT NOT NULL DEFAULT 'Low Security',
            economy TEXT NOT NULL DEFAULT 'Colony',
            second_economy TEXT,
            controlling_faction TEXT,
            factions_json TEXT NOT NULL DEFAULT '[]',
            conflicts_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE IF NOT EXISTS mining_yield_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            yield_kind TEXT NOT NULL,
            symbol TEXT NOT NULL,
            display_name TEXT NOT NULL,
            qty INTEGER NOT NULL DEFAULT 1,
            body_name TEXT,
            srv_type TEXT
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_mining_yield_dedup
            ON mining_yield_events(timestamp, yield_kind, symbol, qty);

        CREATE TABLE IF NOT EXISTS mining_prospector_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            body_name TEXT,
            motherlode TEXT,
            content TEXT,
            materials_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_mining_prospector_dedup
            ON mining_prospector_log(timestamp, COALESCE(motherlode, ''), COALESCE(content, ''));

        CREATE TABLE IF NOT EXISTS pilot_materials_cache (
            category TEXT NOT NULL,
            symbol TEXT NOT NULL,
            display_name TEXT NOT NULL,
            count INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (category, symbol)
        );

        CREATE TABLE IF NOT EXISTS galnet_articles (
            uid TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            galnet_date TEXT NOT NULL,
            body TEXT NOT NULL,
            fetched_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tourist_beacons (
            beacon_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            system_name TEXT NOT NULL,
            distance_ls TEXT NOT NULL DEFAULT '',
            beacon_set TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS codex_entries (
            entry_id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            subcategory TEXT NOT NULL DEFAULT '',
            canonical_ref TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            year_galactic INTEGER,
            body TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS lore_registry (
            entry_id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            canonical_ref TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            year_galactic INTEGER,
            body TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS timeline_events (
            event_id TEXT PRIMARY KEY,
            year_start INTEGER NOT NULL,
            month_num INTEGER NOT NULL DEFAULT 0,
            day_num INTEGER NOT NULL DEFAULT 0,
            date_label TEXT NOT NULL,
            era TEXT NOT NULL,
            significance TEXT NOT NULL,
            title TEXT NOT NULL,
            summary TEXT NOT NULL,
            entities_json TEXT NOT NULL DEFAULT '{}',
            sources_json TEXT NOT NULL DEFAULT '[]'
        );

        CREATE TABLE IF NOT EXISTS field_logs (
            log_id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            series_id TEXT NOT NULL,
            series_title TEXT NOT NULL,
            part_num INTEGER NOT NULL DEFAULT 1,
            system_name TEXT NOT NULL DEFAULT '',
            date_label TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            body TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS community_goals (
            cg_id TEXT PRIMARY KEY,
            year_galactic INTEGER NOT NULL DEFAULT 0,
            date_label TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            system_name TEXT NOT NULL DEFAULT '',
            outcome TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS entity_aliases (
            alias TEXT PRIMARY KEY,
            canonical TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ytec_systems (
            system_address INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            x REAL NOT NULL DEFAULT 0.0,
            y REAL NOT NULL DEFAULT 0.0,
            z REAL NOT NULL DEFAULT 0.0,
            population INTEGER NOT NULL DEFAULT 0,
            controlling_faction TEXT NOT NULL DEFAULT '',
            ytec_controlling INTEGER NOT NULL DEFAULT 0,
            ytec_influence REAL NOT NULL DEFAULT 0.0,
            active_state TEXT NOT NULL DEFAULT 'None',
            conflict_state TEXT NOT NULL DEFAULT '',
            overseen_faction TEXT NOT NULL DEFAULT 'YKE Technologies',
            overseen_role TEXT NOT NULL DEFAULT 'primary',
            updated_at TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS squadrons (
            id TEXT PRIMARY KEY,
            tag TEXT NOT NULL,
            name TEXT NOT NULL,
            home_system_address INTEGER NOT NULL DEFAULT 560182888811,
            home_system_name TEXT NOT NULL DEFAULT 'HIP 88323',
            allegiance TEXT NOT NULL DEFAULT 'Independent',
            description TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS squadron_factions (
            id TEXT PRIMARY KEY,
            squadron_id TEXT NOT NULL,
            faction_name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'secondary',
            accent_hex TEXT NOT NULL DEFAULT '#4FB39A',
            notes TEXT NOT NULL DEFAULT '',
            is_active INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 10,
            updated_at TEXT NOT NULL DEFAULT '',
            UNIQUE(squadron_id, faction_name)
        );

        CREATE TABLE IF NOT EXISTS managed_systems (
            system_address INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            x REAL NOT NULL DEFAULT 0.0,
            y REAL NOT NULL DEFAULT 0.0,
            z REAL NOT NULL DEFAULT 0.0,
            overseen_faction TEXT NOT NULL DEFAULT '',
            is_home INTEGER NOT NULL DEFAULT 0,
            body_count INTEGER NOT NULL DEFAULT 0,
            adopted_at TEXT NOT NULL DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS pilot_finance_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            event_kind TEXT NOT NULL,
            credits_delta INTEGER NOT NULL DEFAULT 0,
            balance_after INTEGER,
            detail TEXT
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_pilot_finance_dedup
            ON pilot_finance_events(timestamp, event_kind, credits_delta, COALESCE(detail, ''));

        CREATE TABLE IF NOT EXISTS pilot_exploration_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            kind TEXT NOT NULL,
            target_name TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_pilot_exploration_dedup
            ON pilot_exploration_log(timestamp, kind, target_name);
        "#,
    )
    .map_err(|e| format!("schema init: {e}"))?;

    // Upgrade older Phase 0/3/Account tables seamlessly
    ensure_column(conn, "construction_plans", "owner_user_id", "TEXT")?;
    ensure_column(conn, "hauler_claims", "owner_user_id", "TEXT")?;
    ensure_column(conn, "user_profiles", "handle", "TEXT")?;
    ensure_column(conn, "user_profiles", "squadron_title", "TEXT")?;
    ensure_column(conn, "user_profiles", "timezone", "TEXT")?;
    ensure_column(conn, "user_profiles", "bio", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "user_profiles", "avatar_data_url", "TEXT")?;
    ensure_column(conn, "user_profiles", "encryption_pubkey", "TEXT")?;
    ensure_column(conn, "active_depots", "build_type", "TEXT")?;
    ensure_column(conn, "active_depots", "plan_link_cleared", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(
        conn,
        "system_bodies",
        "composition_json",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;
    ensure_column(
        conn,
        "system_bodies",
        "materials_json",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;
    ensure_column(
        conn,
        "system_bodies",
        "surface_signals_json",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;
    ensure_column(
        conn,
        "system_bodies",
        "surface_genuses_json",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;
    ensure_column(
        conn,
        "system_bodies",
        "ring_hotspots_json",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;
    ensure_column(
        conn,
        "fleet_carriers",
        "carrier_type",
        "TEXT NOT NULL DEFAULT 'FleetCarrier'",
    )?;
    ensure_column(conn, "fleet_carriers", "total_capacity", "INTEGER")?;
    ensure_column(conn, "fleet_carriers", "cargo_used", "INTEGER")?;
    ensure_column(conn, "fleet_carriers", "free_space", "INTEGER")?;
    ensure_column(
        conn,
        "system_stations",
        "economies_json",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;
    ensure_column(
        conn,
        "system_stations",
        "services_json",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;
    ensure_column(conn, "system_stations", "body_id", "INTEGER")?;
    ensure_column(conn, "system_stations", "latitude_deg", "REAL")?;
    ensure_column(conn, "system_stations", "longitude_deg", "REAL")?;
    ensure_column(conn, "system_signals", "body_id", "INTEGER")?;
    ensure_column(
        conn,
        "ytec_systems",
        "overseen_faction",
        "TEXT NOT NULL DEFAULT 'YKE Technologies'",
    )?;
    ensure_column(
        conn,
        "ytec_systems",
        "overseen_role",
        "TEXT NOT NULL DEFAULT 'primary'",
    )?;

    ensure_column(conn, "comms_messages", "key_epoch", "INTEGER")?;
    ensure_multi_system_schema(conn)?;

    planned_names::ensure_planned_names_schema(conn)?;
    npc_encounters::ensure_npc_encounters_schema(conn)?;
    hangar::ensure_hangar_schema(conn)?;
    bgs_missions::ensure_bgs_missions_schema(conn)?;
    contribution::ensure_contribution_schema(conn)?;
    chronicle::ensure_chronicle_schema(conn)?;
    galaxy_journal::ensure_galaxy_journal_schema(conn)?;
    colonization_timeline::ensure_colonization_timeline_schema(conn)?;
    career::ensure_career_schema(conn)?;
    engineering::ensure_engineering_schema(conn)?;
    incidents::ensure_incidents_schema(conn)?;
    crate::journal::carrier_jumps::ensure_carrier_jump_schedule_schema(conn)?;
    on_foot_crew::ensure_on_foot_crew_schema(conn)?;
    cost_ledger::ensure_cost_ledger_schema(conn)?;

    conn.execute(
        "INSERT OR IGNORE INTO pilot_state (id) VALUES (1)",
        [],
    )
    .map_err(|e| format!("init pilot_state: {e}"))?;

    seed_default_managed_system(conn)?;
    seed_baseline(conn)?;
    apply_trailblazer_slot_survey(conn)?;
    seed_default_settings(conn)?;
    seed_default_squadron(conn)?;
    seed_public_distribution_config(conn);

    // One-time cursor reset when parser capabilities upgrade (v5 adds HIP 88323 BGS Factions/Population history & StationEconomies)
    const CURRENT_PARSER_VERSION: &str = "5";
    let stored_ver = get_setting_str(conn, "journal_parser_version");
    if stored_ver.as_deref() != Some(CURRENT_PARSER_VERSION) {
        let _ = reset_journal_replay_state(conn);
        let _ = set_setting_str(conn, "journal_parser_version", CURRENT_PARSER_VERSION);
    }
    Ok(())
}

fn has_column(conn: &Connection, table: &str, col: &str) -> Result<bool, String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| format!("pragma table_info({table}): {e}"))?;
    let existing: Vec<String> = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| format!("query table_info({table}): {e}"))?
        .filter_map(|r| r.ok())
        .collect();
    Ok(existing.iter().any(|c| c == col))
}

/// Non-destructive, idempotent SQLite migration upgrading single-system HIP 88323 tables
/// to multi-system composite-key tables (defaulting all existing rows to `560182888811`).
fn ensure_multi_system_schema(conn: &Connection) -> Result<(), String> {
    if !has_column(conn, "system_bodies", "system_address")? {
        conn.execute_batch(
            r#"
            BEGIN IMMEDIATE;
            ALTER TABLE system_bodies RENAME TO system_bodies_legacy;
            CREATE TABLE system_bodies (
                system_address INTEGER NOT NULL DEFAULT 560182888811,
                body_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                body_type TEXT NOT NULL,
                sub_type TEXT,
                parent_id INTEGER NOT NULL,
                parent_type TEXT NOT NULL,
                distance_to_arrival_ls REAL,
                radius_m REAL,
                mass REAL,
                mass_unit TEXT,
                surface_temp_k REAL,
                gravity_g REAL,
                landable INTEGER NOT NULL DEFAULT 0,
                atmosphere_type TEXT,
                volcanism_type TEXT,
                semi_major_axis_m REAL,
                eccentricity REAL NOT NULL DEFAULT 0.0,
                inclination_rad REAL NOT NULL DEFAULT 0.0,
                periapsis_rad REAL NOT NULL DEFAULT 0.0,
                ascending_node_rad REAL NOT NULL DEFAULT 0.0,
                mean_anomaly_rad REAL NOT NULL DEFAULT 0.0,
                orbital_period_s REAL,
                rotation_period_s REAL,
                axial_tilt_rad REAL,
                epoch_utc INTEGER NOT NULL,
                rings_json TEXT NOT NULL DEFAULT '[]',
                composition_json TEXT NOT NULL DEFAULT '[]',
                materials_json TEXT NOT NULL DEFAULT '[]',
                surface_signals_json TEXT NOT NULL DEFAULT '[]',
                surface_genuses_json TEXT NOT NULL DEFAULT '[]',
                ring_hotspots_json TEXT NOT NULL DEFAULT '[]',
                orbital_slots INTEGER,
                surface_slots INTEGER,
                source TEXT NOT NULL DEFAULT 'baseline',
                updated_at TEXT NOT NULL,
                PRIMARY KEY (system_address, body_id)
            );
            INSERT INTO system_bodies (
                system_address, body_id, name, body_type, sub_type, parent_id, parent_type,
                distance_to_arrival_ls, radius_m, mass, mass_unit, surface_temp_k,
                gravity_g, landable, atmosphere_type, volcanism_type,
                semi_major_axis_m, eccentricity, inclination_rad, periapsis_rad,
                ascending_node_rad, mean_anomaly_rad, orbital_period_s,
                rotation_period_s, axial_tilt_rad, epoch_utc, rings_json,
                composition_json, materials_json, surface_signals_json,
                surface_genuses_json, ring_hotspots_json,
                orbital_slots, surface_slots, source, updated_at
            )
            SELECT
                560182888811, body_id, name, body_type, sub_type, parent_id, parent_type,
                distance_to_arrival_ls, radius_m, mass, mass_unit, surface_temp_k,
                gravity_g, landable, atmosphere_type, volcanism_type,
                semi_major_axis_m, eccentricity, inclination_rad, periapsis_rad,
                ascending_node_rad, mean_anomaly_rad, orbital_period_s,
                rotation_period_s, axial_tilt_rad, epoch_utc, rings_json,
                composition_json, materials_json, surface_signals_json,
                surface_genuses_json, ring_hotspots_json,
                orbital_slots, surface_slots, source, updated_at
            FROM system_bodies_legacy;
            DROP TABLE system_bodies_legacy;
            COMMIT;
            "#,
        )
        .map_err(|e| format!("migrate system_bodies multi-system: {e}"))?;
    }

    if !has_column(conn, "system_signals", "system_address")? {
        conn.execute_batch(
            r#"
            BEGIN IMMEDIATE;
            ALTER TABLE system_signals RENAME TO system_signals_legacy;
            CREATE TABLE system_signals (
                system_address INTEGER NOT NULL DEFAULT 560182888811,
                signal_key TEXT NOT NULL,
                body_id INTEGER,
                signal_name TEXT NOT NULL,
                signal_type TEXT,
                is_station INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (system_address, signal_key)
            );
            INSERT INTO system_signals (system_address, signal_key, body_id, signal_name, signal_type, is_station, updated_at)
            SELECT 560182888811, signal_key, body_id, signal_name, signal_type, is_station, updated_at
            FROM system_signals_legacy;
            DROP TABLE system_signals_legacy;
            COMMIT;
            "#,
        )
        .map_err(|e| format!("migrate system_signals multi-system: {e}"))?;
    }

    if !has_column(conn, "surface_pois", "system_address")? {
        conn.execute_batch(
            r#"
            BEGIN IMMEDIATE;
            ALTER TABLE surface_pois RENAME TO surface_pois_legacy;
            CREATE TABLE surface_pois (
                system_address INTEGER NOT NULL DEFAULT 560182888811,
                poi_key TEXT NOT NULL,
                body_id INTEGER NOT NULL,
                poi_name TEXT NOT NULL,
                category TEXT NOT NULL,
                latitude_deg REAL,
                longitude_deg REAL,
                first_seen_at TEXT NOT NULL,
                last_seen_at TEXT NOT NULL,
                last_seen_day TEXT NOT NULL,
                sightings_count INTEGER NOT NULL DEFAULT 1,
                distinct_days INTEGER NOT NULL DEFAULT 1,
                PRIMARY KEY (system_address, poi_key)
            );
            INSERT INTO surface_pois (
                system_address, poi_key, body_id, poi_name, category, latitude_deg, longitude_deg,
                first_seen_at, last_seen_at, last_seen_day, sightings_count, distinct_days
            )
            SELECT
                560182888811, poi_key, body_id, poi_name, category, latitude_deg, longitude_deg,
                first_seen_at, last_seen_at, last_seen_day, sightings_count, distinct_days
            FROM surface_pois_legacy;
            DROP TABLE surface_pois_legacy;
            COMMIT;
            "#,
        )
        .map_err(|e| format!("migrate surface_pois multi-system: {e}"))?;
    }

    if !has_column(conn, "system_bgs_snapshots", "system_address")? {
        conn.execute_batch(
            r#"
            BEGIN IMMEDIATE;
            ALTER TABLE system_bgs_snapshots RENAME TO system_bgs_snapshots_legacy;
            CREATE TABLE system_bgs_snapshots (
                system_address INTEGER NOT NULL DEFAULT 560182888811,
                day_key TEXT NOT NULL,
                recorded_at TEXT NOT NULL,
                population INTEGER NOT NULL DEFAULT 0,
                allegiance TEXT NOT NULL DEFAULT 'Independent',
                government TEXT NOT NULL DEFAULT 'Corporate',
                security TEXT NOT NULL DEFAULT '',
                economy TEXT NOT NULL DEFAULT '',
                second_economy TEXT,
                controlling_faction TEXT,
                factions_json TEXT NOT NULL DEFAULT '[]',
                conflicts_json TEXT NOT NULL DEFAULT '[]',
                PRIMARY KEY (system_address, day_key)
            );
            INSERT INTO system_bgs_snapshots (
                system_address, day_key, recorded_at, population, allegiance, government, security,
                economy, second_economy, controlling_faction, factions_json, conflicts_json
            )
            SELECT
                560182888811, day_key, recorded_at, population, allegiance, government, security,
                economy, second_economy, controlling_faction, factions_json, conflicts_json
            FROM system_bgs_snapshots_legacy;
            DROP TABLE system_bgs_snapshots_legacy;
            COMMIT;
            "#,
        )
        .map_err(|e| format!("migrate system_bgs_snapshots multi-system: {e}"))?;
    }

    ensure_column(
        conn,
        "system_stations",
        "system_address",
        "INTEGER NOT NULL DEFAULT 560182888811",
    )?;
    ensure_column(
        conn,
        "active_depots",
        "system_address",
        "INTEGER NOT NULL DEFAULT 560182888811",
    )?;
    ensure_column(
        conn,
        "construction_plans",
        "system_address",
        "INTEGER NOT NULL DEFAULT 560182888811",
    )?;
    let _ = conn.execute_batch(
        r#"
        CREATE INDEX IF NOT EXISTS idx_stations_sys ON system_stations(system_address);
        CREATE INDEX IF NOT EXISTS idx_depots_sys ON active_depots(system_address);
        CREATE INDEX IF NOT EXISTS idx_plans_sys_layer ON construction_plans(system_address, layer);
        "#,
    );
    ensure_column(conn, "managed_systems", "region_id", "TEXT")?;
    ensure_column(conn, "managed_systems", "control_status", "TEXT NOT NULL DEFAULT 'controlled'")?;
    ensure_column(conn, "managed_systems", "population", "INTEGER NOT NULL DEFAULT 0")?;
    ensure_column(conn, "managed_systems", "primary_economy", "TEXT NOT NULL DEFAULT ''")?;
    ensure_column(conn, "managed_systems", "hydrated", "INTEGER NOT NULL DEFAULT 0")?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS colony_regions (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            color_hex TEXT NOT NULL DEFAULT '#3B9EFF',
            anchor_system_name TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            is_custom INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 10,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_managed_systems_region ON managed_systems(region_id);
        UPDATE managed_systems
        SET hydrated = 1
        WHERE hydrated = 0 AND EXISTS (
            SELECT 1 FROM system_bodies sb
            WHERE sb.system_address = managed_systems.system_address
              AND sb.source IN ('baseline', 'spansh_dynamic')
        );
        "#,
    )
    .map_err(|e| format!("ensure colony_regions schema: {e}"))?;
    ensure_column(conn, "planet_captures", "system_address", "INTEGER")?;
    ensure_planet_captures_system_address_nullable(conn)?;
    let _ = conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_planet_captures_sys_body ON planet_captures (system_address, body_id, captured_at DESC)",
        [],
    );
    // Plan 52 F-08: targeted secondary indexes for hot time-ordered & system-scoped queries.
    let _ = conn.execute_batch(
        r#"
        CREATE INDEX IF NOT EXISTS idx_system_bgs_snapshots_recorded ON system_bgs_snapshots (recorded_at DESC);
        CREATE INDEX IF NOT EXISTS idx_system_bodies_sys_body ON system_bodies (system_address, body_id);
        CREATE INDEX IF NOT EXISTS idx_galnet_articles_date ON galnet_articles (galnet_date DESC, fetched_at DESC);
        CREATE INDEX IF NOT EXISTS idx_ytec_systems_name ON ytec_systems (name);
        CREATE INDEX IF NOT EXISTS idx_ytec_systems_controlling ON ytec_systems (ytec_controlling, ytec_influence DESC);
        CREATE INDEX IF NOT EXISTS idx_active_depots_plan_id ON active_depots (plan_id);
        "#,
    );
    let _ = run_depot_plan_link_backfill_once(conn);
    Ok(())
}

fn seed_default_managed_system(conn: &Connection) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO colony_regions
         (id, name, color_hex, anchor_system_name, description, is_custom, sort_order, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, ?6)",
        params![
            "hip-88323-frontier",
            "HIP 88323 Frontier",
            "#3B9EFF",
            "HIP 88323",
            "Primary YKE Technologies Trailblazers colony theatre anchored on HIP 88323.",
            &now,
        ],
    )
    .map_err(|e| format!("seed default colony region: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO managed_systems
         (system_address, name, x, y, z, overseen_faction, is_home, body_count, region_id, control_status, population, primary_economy, hydrated, adopted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, 38, 'hip-88323-frontier', 'controlled', 105705662, 'Refinery', 1, ?7)",
        params![
            560182888811_i64,
            "HIP 88323",
            -253.4375_f64,
            138.15625_f64,
            47.375_f64,
            "YKE Technologies",
            &now,
        ],
    )
    .map_err(|e| format!("seed default managed system: {e}"))?;
    let _ = conn.execute(
        "UPDATE managed_systems SET region_id = COALESCE(region_id, 'hip-88323-frontier'), hydrated = 1 WHERE system_address = 560182888811",
        [],
    );
    Ok(())
}

pub fn get_active_system_address(conn: &Connection) -> i64 {
    let stored = get_setting_str(conn, "active_system_address")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(560182888811);
    if is_managed_system(conn, stored) {
        stored
    } else {
        560182888811
    }
}

pub fn set_active_system_address(conn: &Connection, system_address: i64) -> Result<(), String> {
    if !is_managed_system(conn, system_address) {
        return Err(format!(
            "SystemAddress {system_address} is not registered in managed_systems."
        ));
    }
    set_setting_str(conn, "active_system_address", &system_address.to_string())
}

pub fn is_managed_system(conn: &Connection, system_address: i64) -> bool {
    conn.query_row(
        "SELECT 1 FROM managed_systems WHERE system_address = ?1 LIMIT 1",
        params![system_address],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
    .is_some()
}

pub fn has_hydrated_system_bodies(conn: &Connection, system_address: i64) -> bool {
    conn.query_row(
        "SELECT 1 FROM system_bodies
         WHERE system_address = ?1
           AND source IN ('baseline', 'spansh_dynamic')
         LIMIT 1",
        params![system_address],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
    .is_some()
}

pub fn find_managed_system_by_name(conn: &Connection, name: &str) -> Option<i64> {
    conn.query_row(
        "SELECT system_address FROM managed_systems WHERE LOWER(name) = LOWER(?1) LIMIT 1",
        params![name.trim()],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
}

pub fn list_managed_systems(conn: &Connection) -> Result<Vec<ManagedSystem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT system_address, name, x, y, z, overseen_faction, is_home, body_count,
                    region_id, control_status, population, primary_economy, hydrated, adopted_at
             FROM managed_systems
             ORDER BY is_home DESC, population DESC, name ASC",
        )
        .map_err(|e| format!("prepare managed_systems: {e}"))?;
    let rows: SqlResult<Vec<ManagedSystem>> = stmt
        .query_map([], |r| {
            Ok(ManagedSystem {
                system_address: r.get(0)?,
                name: r.get(1)?,
                star_pos_ly: [r.get(2)?, r.get(3)?, r.get(4)?],
                overseen_faction: r.get(5)?,
                is_home: r.get::<_, i64>(6)? != 0,
                body_count: r.get(7)?,
                region_id: r.get(8)?,
                control_status: r.get(9)?,
                population: r.get(10)?,
                primary_economy: r.get(11)?,
                hydrated: r.get::<_, i64>(12)? != 0,
                adopted_at: r.get(13)?,
            })
        })
        .map_err(|e| format!("query managed_systems: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect managed_systems: {e}"))
}

pub fn upsert_managed_system(conn: &Connection, sys: &ManagedSystem) -> Result<(), String> {
    conn.execute(
        "INSERT INTO managed_systems
         (system_address, name, x, y, z, overseen_faction, is_home, body_count,
          region_id, control_status, population, primary_economy, hydrated, adopted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
         ON CONFLICT(system_address) DO UPDATE SET
            name = excluded.name,
            x = excluded.x,
            y = excluded.y,
            z = excluded.z,
            overseen_faction = CASE WHEN excluded.overseen_faction != '' THEN excluded.overseen_faction ELSE managed_systems.overseen_faction END,
            body_count = CASE WHEN excluded.body_count > 0 THEN excluded.body_count ELSE managed_systems.body_count END,
            region_id = COALESCE(excluded.region_id, managed_systems.region_id),
            control_status = CASE WHEN excluded.control_status != '' THEN excluded.control_status ELSE managed_systems.control_status END,
            population = CASE WHEN excluded.population > 0 THEN excluded.population ELSE managed_systems.population END,
            primary_economy = CASE WHEN excluded.primary_economy != '' THEN excluded.primary_economy ELSE managed_systems.primary_economy END,
            hydrated = CASE WHEN excluded.hydrated != 0 THEN 1 ELSE managed_systems.hydrated END",
        params![
            sys.system_address,
            &sys.name,
            sys.star_pos_ly[0],
            sys.star_pos_ly[1],
            sys.star_pos_ly[2],
            &sys.overseen_faction,
            if sys.is_home { 1i64 } else { 0i64 },
            sys.body_count,
            &sys.region_id,
            &sys.control_status,
            sys.population,
            &sys.primary_economy,
            if sys.hydrated { 1i64 } else { 0i64 },
            &sys.adopted_at,
        ],
    )
    .map_err(|e| format!("upsert managed system {}: {e}", sys.name))?;
    Ok(())
}

pub fn get_managed_system(
    conn: &Connection,
    system_address: i64,
) -> Result<Option<ManagedSystem>, String> {
    conn.query_row(
        "SELECT system_address, name, x, y, z, overseen_faction, is_home, body_count,
                region_id, control_status, population, primary_economy, hydrated, adopted_at
         FROM managed_systems WHERE system_address = ?1 LIMIT 1",
        params![system_address],
        |r| {
            Ok(ManagedSystem {
                system_address: r.get(0)?,
                name: r.get(1)?,
                star_pos_ly: [r.get(2)?, r.get(3)?, r.get(4)?],
                overseen_faction: r.get(5)?,
                is_home: r.get::<_, i64>(6)? != 0,
                body_count: r.get(7)?,
                region_id: r.get(8)?,
                control_status: r.get(9)?,
                population: r.get(10)?,
                primary_economy: r.get(11)?,
                hydrated: r.get::<_, i64>(12)? != 0,
                adopted_at: r.get(13)?,
            })
        },
    )
    .optional()
    .map_err(|e| format!("get managed system {system_address}: {e}"))
}

pub fn assign_managed_system_region(
    conn: &Connection,
    system_address: i64,
    region_id: &str,
) -> Result<(), String> {
    conn.execute(
        "UPDATE managed_systems SET region_id = ?1 WHERE system_address = ?2",
        params![region_id, system_address],
    )
    .map_err(|e| format!("assign region {region_id} to {system_address}: {e}"))?;
    Ok(())
}

pub fn upsert_colony_region(conn: &Connection, reg: &ColonyRegion) -> Result<(), String> {
    conn.execute(
        "INSERT INTO colony_regions
         (id, name, color_hex, anchor_system_name, description, is_custom, sort_order, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
            name = CASE WHEN colony_regions.is_custom = 1 AND excluded.is_custom = 0 THEN colony_regions.name ELSE excluded.name END,
            color_hex = CASE WHEN colony_regions.is_custom = 1 AND excluded.is_custom = 0 THEN colony_regions.color_hex ELSE excluded.color_hex END,
            anchor_system_name = CASE WHEN excluded.anchor_system_name != '' THEN excluded.anchor_system_name ELSE colony_regions.anchor_system_name END,
            description = CASE WHEN colony_regions.is_custom = 1 AND excluded.is_custom = 0 THEN colony_regions.description ELSE excluded.description END,
            is_custom = CASE WHEN excluded.is_custom = 1 THEN 1 ELSE colony_regions.is_custom END,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at",
        params![
            &reg.id,
            &reg.name,
            &reg.color_hex,
            &reg.anchor_system_name,
            &reg.description,
            if reg.is_custom { 1i64 } else { 0i64 },
            reg.sort_order,
            &reg.updated_at,
        ],
    )
    .map_err(|e| format!("upsert colony region {}: {e}", reg.id))?;
    Ok(())
}

pub fn update_colony_region_meta(
    conn: &Connection,
    id: &str,
    name: &str,
    color_hex: &str,
    description: &str,
) -> Result<(), String> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        return Err("Region name cannot be empty.".to_string());
    }
    let clean_hex = if color_hex.trim().starts_with('#') {
        color_hex.trim()
    } else {
        "#3B9EFF"
    };
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE colony_regions SET name = ?1, color_hex = ?2, description = ?3, is_custom = 1, updated_at = ?4 WHERE id = ?5",
        params![clean_name, clean_hex, description.trim(), &now, id],
    )
    .map_err(|e| format!("update colony region {id}: {e}"))?;
    Ok(())
}

pub fn delete_unused_colony_region(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM colony_regions WHERE id = ?1 AND is_custom = 0",
        params![id],
    )
    .map_err(|e| format!("delete colony region {id}: {e}"))?;
    Ok(())
}

pub fn list_colony_regions(conn: &Connection) -> Result<Vec<ColonyRegion>, String> {
    let systems = list_managed_systems(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, name, color_hex, anchor_system_name, description, is_custom, sort_order, updated_at
             FROM colony_regions
             ORDER BY sort_order ASC, name ASC",
        )
        .map_err(|e| format!("prepare colony_regions: {e}"))?;
    type ColonyRegionRow = (String, String, String, String, String, bool, i64, String);
    let base_rows: SqlResult<Vec<ColonyRegionRow>> =
        stmt.query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get::<_, i64>(5)? != 0,
                r.get(6)?,
                r.get(7)?,
            ))
        })
        .map_err(|e| format!("query colony_regions: {e}"))?
        .collect();
    let base_rows = base_rows.map_err(|e| format!("collect colony_regions: {e}"))?;

    let home_pos = [-253.4375_f64, 138.15625_f64, 47.375_f64];
    let mut out = Vec::with_capacity(base_rows.len());
    for (id, name, color_hex, anchor_system_name, description, is_custom, sort_order, updated_at) in
        base_rows
    {
        let members: Vec<&ManagedSystem> = systems
            .iter()
            .filter(|s| s.region_id.as_deref() == Some(id.as_str()))
            .collect();
        let cnt = members.len() as i64;
        let hyd = members.iter().filter(|s| s.hydrated).count() as i64;
        let pop: i64 = members.iter().map(|s| s.population).sum();
        let center_ly = if cnt > 0 {
            let f = cnt as f64;
            [
                members.iter().map(|s| s.star_pos_ly[0]).sum::<f64>() / f,
                members.iter().map(|s| s.star_pos_ly[1]).sum::<f64>() / f,
                members.iter().map(|s| s.star_pos_ly[2]).sum::<f64>() / f,
            ]
        } else {
            home_pos
        };
        let dx = center_ly[0] - home_pos[0];
        let dy = center_ly[1] - home_pos[1];
        let dz = center_ly[2] - home_pos[2];
        let dist_from_home_ly = (dx * dx + dy * dy + dz * dz).sqrt();
        out.push(ColonyRegion {
            id,
            name,
            color_hex,
            anchor_system_name,
            description,
            is_custom,
            sort_order,
            system_count: cnt,
            hydrated_count: hyd,
            total_population: pop,
            center_ly,
            dist_from_home_ly,
            updated_at,
        });
    }
    Ok(out)
}

pub fn delete_managed_system(conn: &Connection, system_address: i64) -> Result<(), String> {
    if system_address == 560182888811 {
        return Err("HIP 88323 is YKE Technologies' Primary Home and cannot be removed.".to_string());
    }
    conn.execute(
        "DELETE FROM managed_systems WHERE system_address = ?1 AND is_home = 0",
        params![system_address],
    )
    .map_err(|e| format!("delete managed system {system_address}: {e}"))?;
    if get_active_system_address(conn) == system_address {
        let _ = set_setting_str(conn, "active_system_address", "560182888811");
    }
    Ok(())
}

pub fn upsert_system_body(
    conn: &Connection,
    system_address: i64,
    b: &SystemBody,
    source_tag: &str,
) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    let rings_json = serde_json::to_string(&b.rings).unwrap_or_else(|_| "[]".to_string());
    let comp_json = serde_json::to_string(&b.composition).unwrap_or_else(|_| "[]".to_string());
    let mats_json = serde_json::to_string(&b.materials).unwrap_or_else(|_| "[]".to_string());
    let sigs_json = serde_json::to_string(&b.surface_signals).unwrap_or_else(|_| "[]".to_string());
    let genuses_json =
        serde_json::to_string(&b.surface_genuses).unwrap_or_else(|_| "[]".to_string());
    let hotspots_json =
        serde_json::to_string(&b.ring_hotspots).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        r#"
        INSERT INTO system_bodies (
            system_address, body_id, name, body_type, sub_type, parent_id, parent_type,
            distance_to_arrival_ls, radius_m, mass, mass_unit, surface_temp_k,
            gravity_g, landable, atmosphere_type, volcanism_type,
            semi_major_axis_m, eccentricity, inclination_rad, periapsis_rad,
            ascending_node_rad, mean_anomaly_rad, orbital_period_s,
            rotation_period_s, axial_tilt_rad, epoch_utc, rings_json,
            composition_json, materials_json, surface_signals_json,
            surface_genuses_json, ring_hotspots_json,
            orbital_slots, surface_slots, source, updated_at
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7,
            ?8, ?9, ?10, ?11, ?12,
            ?13, ?14, ?15, ?16,
            ?17, ?18, ?19, ?20,
            ?21, ?22, ?23,
            ?24, ?25, ?26, ?27,
            ?28, ?29, ?30,
            ?31, ?32,
            ?33, ?34, ?35, ?36
        )
        ON CONFLICT(system_address, body_id) DO UPDATE SET
            name = excluded.name,
            body_type = excluded.body_type,
            sub_type = COALESCE(excluded.sub_type, system_bodies.sub_type),
            parent_id = excluded.parent_id,
            parent_type = excluded.parent_type,
            distance_to_arrival_ls = COALESCE(excluded.distance_to_arrival_ls, system_bodies.distance_to_arrival_ls),
            radius_m = COALESCE(excluded.radius_m, system_bodies.radius_m),
            mass = COALESCE(excluded.mass, system_bodies.mass),
            mass_unit = COALESCE(excluded.mass_unit, system_bodies.mass_unit),
            surface_temp_k = COALESCE(excluded.surface_temp_k, system_bodies.surface_temp_k),
            gravity_g = COALESCE(excluded.gravity_g, system_bodies.gravity_g),
            landable = excluded.landable,
            atmosphere_type = COALESCE(excluded.atmosphere_type, system_bodies.atmosphere_type),
            volcanism_type = COALESCE(excluded.volcanism_type, system_bodies.volcanism_type),
            semi_major_axis_m = COALESCE(excluded.semi_major_axis_m, system_bodies.semi_major_axis_m),
            eccentricity = excluded.eccentricity,
            inclination_rad = excluded.inclination_rad,
            periapsis_rad = excluded.periapsis_rad,
            ascending_node_rad = excluded.ascending_node_rad,
            mean_anomaly_rad = excluded.mean_anomaly_rad,
            orbital_period_s = COALESCE(excluded.orbital_period_s, system_bodies.orbital_period_s),
            rotation_period_s = COALESCE(excluded.rotation_period_s, system_bodies.rotation_period_s),
            axial_tilt_rad = COALESCE(excluded.axial_tilt_rad, system_bodies.axial_tilt_rad),
            epoch_utc = excluded.epoch_utc,
            rings_json = CASE WHEN excluded.rings_json != '[]' THEN excluded.rings_json ELSE system_bodies.rings_json END,
            composition_json = CASE WHEN system_bodies.composition_json = '[]' THEN excluded.composition_json ELSE system_bodies.composition_json END,
            materials_json = CASE WHEN system_bodies.materials_json = '[]' THEN excluded.materials_json ELSE system_bodies.materials_json END,
            surface_signals_json = CASE WHEN system_bodies.surface_signals_json = '[]' THEN excluded.surface_signals_json ELSE system_bodies.surface_signals_json END,
            surface_genuses_json = CASE WHEN system_bodies.surface_genuses_json = '[]' THEN excluded.surface_genuses_json ELSE system_bodies.surface_genuses_json END,
            ring_hotspots_json = CASE WHEN system_bodies.ring_hotspots_json = '[]' THEN excluded.ring_hotspots_json ELSE system_bodies.ring_hotspots_json END,
            orbital_slots = CASE WHEN system_bodies.orbital_slots IS NULL THEN excluded.orbital_slots ELSE system_bodies.orbital_slots END,
            surface_slots = CASE WHEN system_bodies.surface_slots IS NULL THEN excluded.surface_slots ELSE system_bodies.surface_slots END,
            updated_at = excluded.updated_at
        "#,
        params![
            system_address,
            b.body_id,
            b.name,
            b.body_type,
            b.sub_type,
            b.parent_id,
            b.parent_type,
            b.distance_to_arrival_ls,
            b.radius_m,
            b.mass,
            b.mass_unit,
            b.surface_temp_k,
            b.gravity_g,
            if b.landable { 1i64 } else { 0i64 },
            b.atmosphere_type,
            b.volcanism_type,
            b.semi_major_axis_m,
            b.eccentricity,
            b.inclination_rad,
            b.periapsis_rad,
            b.ascending_node_rad,
            b.mean_anomaly_rad,
            b.orbital_period_s,
            b.rotation_period_s,
            b.axial_tilt_rad,
            b.epoch_utc,
            rings_json,
            comp_json,
            mats_json,
            sigs_json,
            genuses_json,
            hotspots_json,
            b.orbital_slots,
            b.surface_slots,
            source_tag,
            now
        ],
    )
    .map_err(|e| format!("upsert body {} ({}): {e}", b.body_id, system_address))?;
    Ok(())
}

/// Resets journal cursors and journal-derived delta state before a full replay from byte 0
/// so `CargoTransfer` deltas and `depot_contributions` are reconstructed without double-counting.
pub fn reset_journal_replay_state(conn: &Connection) -> Result<(), String> {
    conn.execute("DELETE FROM journal_cursor", [])
        .map_err(|e| format!("reset journal_cursor: {e}"))?;
    conn.execute("DELETE FROM depot_contributions", [])
        .map_err(|e| format!("reset depot_contributions: {e}"))?;
    conn.execute(
        "UPDATE fleet_carriers SET cargo_json = '[]' WHERE source != 'capi'",
        [],
    )
    .map_err(|e| format!("reset non-capi carrier cargo: {e}"))?;
    conn.execute(
        "DELETE FROM system_stations WHERE station_type IN ('SpaceConstructionDepot', 'PlanetaryConstructionDepot')",
        [],
    )
    .map_err(|e| format!("prune temp depots from system_stations: {e}"))?;
    Ok(())
}

/// Loads optional public-only config (`supabaseUrl`, `supabaseAnonKey`, `frontierClientId`)
/// from a sibling `ytec-config.json` next to `ai-relic.exe` or inside `%APPDATA%/YTEC/AI-Relic/`
/// so YTEC colleagues can sign in immediately without manually pasting endpoint settings.
fn seed_public_distribution_config(conn: &Connection) {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct PublicYtecConfig {
        supabase_url: Option<String>,
        supabase_anon_key: Option<String>,
        frontier_client_id: Option<String>,
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("ytec-config.json"));
        }
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        candidates.push(
            PathBuf::from(appdata)
                .join("YTEC")
                .join("AI-Relic")
                .join("ytec-config.json"),
        );
    }

    for path in candidates {
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Ok(cfg) = serde_json::from_str::<PublicYtecConfig>(&raw) else {
            continue;
        };
        let apply_if_missing = |key: &str, val: Option<String>| {
            if let Some(v) = val {
                let trimmed = v.trim();
                if !trimmed.is_empty() && !trimmed.contains("YOUR-") {
                    let exists = get_setting_str(conn, key)
                        .map(|s| !s.trim().is_empty())
                        .unwrap_or(false);
                    if !exists {
                        let _ = set_setting_str(conn, key, trimmed);
                    }
                }
            }
        };
        apply_if_missing("ytec_supabase_url", cfg.supabase_url);
        apply_if_missing("ytec_supabase_anon_key", cfg.supabase_anon_key);
        apply_if_missing("frontier_capi_client_id", cfg.frontier_client_id);
        break;
    }
}

fn seed_default_settings(conn: &Connection) -> Result<(), String> {
    let defaults = [
        ("active_layer", "\"local\""),
        ("ai_core_enabled", "false"),
        ("local_only_mode", "false"),
        ("capi_poll_minutes", "15"),
    ];
    for (k, v) in defaults {
        conn.execute(
            "INSERT OR IGNORE INTO app_settings (key, value_json) VALUES (?1, ?2)",
            params![k, v],
        )
        .map_err(|e| format!("seed setting {k}: {e}"))?;
    }
    Ok(())
}

/// One-time backfill of the CMDR's HIP 88323 Trailblazer building slot survey into
/// existing local databases. Only fills capacities that are still unknown (NULL), or the
/// placeholder 0 seeded for the three stars, so architect edits are never overwritten.
fn apply_trailblazer_slot_survey(conn: &Connection) -> Result<(), String> {
    const KEY: &str = "trailblazer_slot_survey_v1";
    if get_setting_str(conn, KEY).as_deref() == Some("1") {
        return Ok(());
    }
    // (body_id, orbital_slots, surface_slots); None = not recorded in the survey.
    const SURVEY: &[(i64, Option<i64>, Option<i64>)] = &[
        (1, Some(3), Some(0)),
        (3, Some(3), Some(0)),
        (4, Some(2), Some(0)),
        (5, Some(2), Some(0)),
        (6, Some(1), Some(4)),
        (7, Some(1), Some(2)),
        (8, Some(1), Some(0)),
        (10, Some(1), Some(0)),
        (11, Some(2), Some(0)),
        (12, Some(1), Some(0)),
        (13, Some(1), Some(2)),
        (14, Some(1), Some(0)),
        (15, Some(1), Some(0)),
        (21, Some(2), Some(0)),
        (22, Some(2), Some(0)),
        (23, Some(2), Some(3)),
        (36, Some(2), Some(0)),
        (37, Some(3), Some(2)),
        (38, Some(1), Some(2)),
        (39, Some(2), Some(3)),
        (40, Some(2), Some(2)),
        (42, Some(1), Some(3)),
        (43, Some(1), Some(3)),
        (44, Some(1), Some(2)),
        (45, Some(2), Some(2)),
        (46, Some(1), Some(0)),
        (48, Some(0), Some(1)),
        (49, Some(2), Some(3)),
        (50, Some(2), Some(3)),
        (51, Some(1), Some(3)),
        (52, Some(2), Some(4)),
        (53, Some(1), Some(3)),
        (54, Some(1), Some(0)),
        (57, Some(2), Some(1)),
        (59, Some(1), Some(3)),
        (60, Some(0), Some(3)),
        (61, Some(1), Some(2)),
        (62, Some(1), Some(2)),
    ];
    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("begin trailblazer slot survey tx: {e}"))?;
    for (body_id, orbital, surface) in SURVEY {
        if let Some(v) = orbital {
            tx.execute(
                "UPDATE system_bodies SET orbital_slots = ?1 WHERE system_address = 560182888811 AND body_id = ?2 \
                 AND (orbital_slots IS NULL OR (body_type = 'Star' AND orbital_slots = 0))",
                params![v, body_id],
            )
            .map_err(|e| format!("survey orbital slots {body_id}: {e}"))?;
        }
        if let Some(v) = surface {
            tx.execute(
                "UPDATE system_bodies SET surface_slots = ?1 WHERE system_address = 560182888811 AND body_id = ?2 \
                 AND (surface_slots IS NULL OR (body_type = 'Star' AND surface_slots = 0))",
                params![v, body_id],
            )
            .map_err(|e| format!("survey surface slots {body_id}: {e}"))?;
        }
    }
    let encoded = serde_json::to_string("1").map_err(|e| format!("encode {KEY}: {e}"))?;
    tx.execute(
        "INSERT OR REPLACE INTO app_settings (key, value_json) VALUES (?1, ?2)",
        params![KEY, encoded],
    )
    .map_err(|e| format!("mark trailblazer slot survey: {e}"))?;
    tx.commit()
        .map_err(|e| format!("commit trailblazer slot survey: {e}"))?;
    Ok(())
}

fn seed_baseline(conn: &Connection) -> Result<(), String> {
    let payload: BaselinePayload =
        serde_json::from_str(BASELINE_JSON).map_err(|e| format!("parse baseline json: {e}"))?;
    let now = Utc::now().to_rfc3339();

    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("begin tx: {e}"))?;

    for b in &payload.bodies {
        let rings_json =
            serde_json::to_string(&b.rings).map_err(|e| format!("rings json: {e}"))?;
        let comp_json =
            serde_json::to_string(&b.composition).map_err(|e| format!("comp json: {e}"))?;
        let mats_json =
            serde_json::to_string(&b.materials).map_err(|e| format!("mats json: {e}"))?;
        let sigs_json =
            serde_json::to_string(&b.surface_signals).map_err(|e| format!("sigs json: {e}"))?;
        tx.execute(
            r#"
            INSERT INTO system_bodies (
                system_address, body_id, name, body_type, sub_type, parent_id, parent_type,
                distance_to_arrival_ls, radius_m, mass, mass_unit, surface_temp_k,
                gravity_g, landable, atmosphere_type, volcanism_type,
                semi_major_axis_m, eccentricity, inclination_rad, periapsis_rad,
                ascending_node_rad, mean_anomaly_rad, orbital_period_s,
                rotation_period_s, axial_tilt_rad, epoch_utc, rings_json,
                composition_json, materials_json, surface_signals_json,
                orbital_slots, surface_slots, source, updated_at
            ) VALUES (
                560182888811, ?1, ?2, ?3, ?4, ?5, ?6,
                ?7, ?8, ?9, ?10, ?11,
                ?12, ?13, ?14, ?15,
                ?16, ?17, ?18, ?19,
                ?20, ?21, ?22,
                ?23, ?24, ?25, ?26,
                ?27, ?28, ?29,
                ?30, ?31, 'baseline', ?32
            )
            ON CONFLICT(system_address, body_id) DO UPDATE SET
                composition_json = CASE WHEN system_bodies.composition_json = '[]' THEN excluded.composition_json ELSE system_bodies.composition_json END,
                materials_json = CASE WHEN system_bodies.materials_json = '[]' THEN excluded.materials_json ELSE system_bodies.materials_json END,
                surface_signals_json = CASE WHEN system_bodies.surface_signals_json = '[]' THEN excluded.surface_signals_json ELSE system_bodies.surface_signals_json END,
                -- Surveyed slot counts only fill unknown (NULL) rows; any value
                -- explicitly saved in the app (including 0) is preserved across restarts.
                orbital_slots = CASE WHEN system_bodies.orbital_slots IS NULL THEN excluded.orbital_slots ELSE system_bodies.orbital_slots END,
                surface_slots = CASE WHEN system_bodies.surface_slots IS NULL THEN excluded.surface_slots ELSE system_bodies.surface_slots END
            "#,
            params![
                b.body_id,
                b.name,
                b.body_type,
                b.sub_type,
                b.parent_id,
                b.parent_type,
                b.distance_to_arrival_ls,
                b.radius_m,
                b.mass,
                b.mass_unit,
                b.surface_temp_k,
                b.gravity_g,
                if b.landable { 1 } else { 0 },
                b.atmosphere_type,
                b.volcanism_type,
                b.semi_major_axis_m,
                b.eccentricity,
                b.inclination_rad,
                b.periapsis_rad,
                b.ascending_node_rad,
                b.mean_anomaly_rad,
                b.orbital_period_s,
                b.rotation_period_s,
                b.axial_tilt_rad,
                b.epoch_utc,
                rings_json,
                comp_json,
                mats_json,
                sigs_json,
                b.orbital_slots,
                b.surface_slots,
                now
            ],
        )
        .map_err(|e| format!("seed body {}: {e}", b.body_id))?;
    }

    for s in &payload.stations {
        let pads_json = s
            .landing_pads
            .as_ref()
            .and_then(|p| serde_json::to_string(p).ok());
        tx.execute(
            r#"
            INSERT OR IGNORE INTO system_stations (
                market_id, name, station_type, controlling_faction, primary_economy,
                distance_to_arrival_ls, landing_pads_json, state, source, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'baseline', ?9)
            "#,
            params![
                s.market_id,
                s.name,
                s.station_type,
                s.controlling_faction,
                s.primary_economy,
                s.distance_to_arrival_ls,
                pads_json,
                s.state,
                now
            ],
        )
        .map_err(|e| format!("seed station {}: {e}", s.market_id))?;
    }

    tx.commit().map_err(|e| format!("commit baseline: {e}"))?;
    Ok(())
}

pub fn load_pilot_state(conn: &Connection) -> Result<PilotState, String> {
    let row = conn
        .query_row(
            r#"
            SELECT cmdr_name, ship_type, ship_name, ship_ident,
                   current_system, current_system_address, current_body_id, current_body_name,
                   docked, docked_station, docked_market_id, cargo_count, cargo_json, updated_at
            FROM pilot_state WHERE id = 1
            "#,
            [],
            |r| {
                let cargo_raw: String = r.get(12)?;
                let cargo: Vec<CargoItem> = serde_json::from_str(&cargo_raw).unwrap_or_default();
                Ok(PilotState {
                    cmdr_name: r.get(0)?,
                    ship_type: r.get(1)?,
                    ship_name: r.get(2)?,
                    ship_ident: r.get(3)?,
                    current_system: r.get(4)?,
                    current_system_address: r.get(5)?,
                    current_body_id: r.get(6)?,
                    current_body_name: r.get(7)?,
                    docked: r.get::<_, i64>(8)? != 0,
                    docked_station: r.get(9)?,
                    docked_market_id: r.get(10)?,
                    cargo_count: r.get(11)?,
                    cargo,
                    updated_at: r.get(13)?,
                })
            },
        )
        .optional()
        .map_err(|e| format!("load pilot_state: {e}"))?;

    Ok(row.unwrap_or_default())
}

pub fn save_pilot_state(conn: &Connection, pilot: &PilotState) -> Result<(), String> {
    let cargo_json =
        serde_json::to_string(&pilot.cargo).map_err(|e| format!("encode cargo: {e}"))?;
    conn.execute(
        r#"
        UPDATE pilot_state SET
            cmdr_name = ?1, ship_type = ?2, ship_name = ?3, ship_ident = ?4,
            current_system = ?5, current_system_address = ?6,
            current_body_id = ?7, current_body_name = ?8,
            docked = ?9, docked_station = ?10, docked_market_id = ?11,
            cargo_count = ?12, cargo_json = ?13, updated_at = ?14
        WHERE id = 1
        "#,
        params![
            pilot.cmdr_name,
            pilot.ship_type,
            pilot.ship_name,
            pilot.ship_ident,
            pilot.current_system,
            pilot.current_system_address,
            pilot.current_body_id,
            pilot.current_body_name,
            if pilot.docked { 1 } else { 0 },
            pilot.docked_station,
            pilot.docked_market_id,
            pilot.cargo_count,
            cargo_json,
            pilot.updated_at,
        ],
    )
    .map_err(|e| format!("save pilot_state: {e}"))?;
    Ok(())
}

pub fn load_active_depots(conn: &Connection) -> Result<Vec<ActiveDepot>, String> {
    let active_sys = get_active_system_address(conn);
    load_active_depots_for_system(conn, active_sys)
}

pub fn load_active_depots_for_system(
    conn: &Connection,
    system_address: i64,
) -> Result<Vec<ActiveDepot>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT market_id, body_id, plan_id, build_type, station_name, progress, complete, failed,
                   resources_json, source_cmdr, updated_at
            FROM active_depots
            WHERE system_address = ?1
            ORDER BY complete ASC, updated_at DESC
            "#,
        )
        .map_err(|e| format!("prepare depots: {e}"))?;

    let rows: SqlResult<Vec<ActiveDepot>> = stmt
        .query_map(params![system_address], |r| {
            let res_raw: String = r.get(8)?;
            let resources: Vec<DepotResource> = serde_json::from_str(&res_raw).unwrap_or_default();
            Ok(ActiveDepot {
                market_id: r.get(0)?,
                body_id: r.get(1)?,
                plan_id: r.get(2)?,
                build_type: r.get(3)?,
                station_name: r.get(4)?,
                progress: r.get(5)?,
                complete: r.get::<_, i64>(6)? != 0,
                failed: r.get::<_, i64>(7)? != 0,
                resources,
                source_cmdr: r.get(9)?,
                updated_at: r.get(10)?,
            })
        })
        .map_err(|e| format!("query depots: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect depots: {e}"))
}

pub fn load_all_active_depots_with_system(
    conn: &Connection,
) -> Result<Vec<(i64, ActiveDepot)>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT system_address, market_id, body_id, plan_id, build_type, station_name,
                   progress, complete, failed, resources_json, source_cmdr, updated_at
            FROM active_depots
            ORDER BY complete ASC, updated_at DESC
            "#,
        )
        .map_err(|e| format!("prepare all depots: {e}"))?;

    let rows: SqlResult<Vec<(i64, ActiveDepot)>> = stmt
        .query_map([], |r| {
            let res_raw: String = r.get(9)?;
            let resources: Vec<DepotResource> = serde_json::from_str(&res_raw).unwrap_or_default();
            Ok((
                r.get(0)?,
                ActiveDepot {
                    market_id: r.get(1)?,
                    body_id: r.get(2)?,
                    plan_id: r.get(3)?,
                    build_type: r.get(4)?,
                    station_name: r.get(5)?,
                    progress: r.get(6)?,
                    complete: r.get::<_, i64>(7)? != 0,
                    failed: r.get::<_, i64>(8)? != 0,
                    resources,
                    source_cmdr: r.get(10)?,
                    updated_at: r.get(11)?,
                },
            ))
        })
        .map_err(|e| format!("query all depots: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect all depots: {e}"))
}

pub fn load_fleet_carriers(conn: &Connection) -> Result<Vec<FleetCarrier>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT market_id, callsign, name, carrier_type, owner_cmdr, current_system,
                   parked_body_id, tritium, total_capacity, cargo_used, free_space,
                   cargo_json, source, updated_at
            FROM fleet_carriers
            ORDER BY updated_at DESC
            "#,
        )
        .map_err(|e| format!("prepare carriers: {e}"))?;

    let rows: SqlResult<Vec<FleetCarrier>> = stmt
        .query_map([], |r| {
            let cargo_raw: String = r.get(11)?;
            let cargo: Vec<CarrierCargoItem> = serde_json::from_str(&cargo_raw).unwrap_or_default();
            Ok(FleetCarrier {
                market_id: r.get(0)?,
                callsign: r.get(1)?,
                name: r.get(2)?,
                carrier_type: r.get(3)?,
                owner_cmdr: r.get(4)?,
                current_system: r.get(5)?,
                parked_body_id: r.get(6)?,
                tritium: r.get(7)?,
                total_capacity: r.get(8)?,
                cargo_used: r.get(9)?,
                free_space: r.get(10)?,
                cargo,
                source: r.get(12)?,
                updated_at: r.get(13)?,
            })
        })
        .map_err(|e| format!("query carriers: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect carriers: {e}"))
}

pub fn load_system_signals(conn: &Connection) -> Result<Vec<SystemSignal>, String> {
    let active_sys = get_active_system_address(conn);
    load_system_signals_for_system(conn, active_sys)
}

pub fn load_system_signals_for_system(
    conn: &Connection,
    system_address: i64,
) -> Result<Vec<SystemSignal>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT signal_key, body_id, signal_name, signal_type, is_station, updated_at
            FROM system_signals
            WHERE system_address = ?1
            ORDER BY is_station DESC, signal_name ASC
            "#,
        )
        .map_err(|e| format!("prepare signals: {e}"))?;

    let rows: SqlResult<Vec<SystemSignal>> = stmt
        .query_map(params![system_address], |r| {
            Ok(SystemSignal {
                signal_key: r.get(0)?,
                body_id: r.get(1)?,
                signal_name: r.get(2)?,
                signal_type: r.get(3)?,
                is_station: r.get::<_, i64>(4)? != 0,
                updated_at: r.get(5)?,
            })
        })
        .map_err(|e| format!("query signals: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect signals: {e}"))
}

pub fn load_system_snapshot(
    conn: &Connection,
    requested_layer: Option<String>,
) -> Result<SystemSnapshot, String> {
    let payload: BaselinePayload =
        serde_json::from_str(BASELINE_JSON).map_err(|e| format!("parse baseline meta: {e}"))?;

    let active_sys_addr = get_active_system_address(conn);
    let managed_systems = list_managed_systems(conn)?;
    let colony_regions = list_colony_regions(conn)?;
    let active_sys_meta = managed_systems
        .iter()
        .find(|m| m.system_address == active_sys_addr)
        .cloned();

    let stored_layer =
        get_setting_str(conn, "active_layer").unwrap_or_else(|| "local".to_string());
    let active_layer = requested_layer.unwrap_or(stored_layer);
    let local_only_mode = get_setting_bool(conn, "local_only_mode").unwrap_or(false);

    let mut stmt = conn
        .prepare(
            r#"
            SELECT
                body_id, name, body_type, sub_type, parent_id, parent_type,
                distance_to_arrival_ls, radius_m, mass, mass_unit, surface_temp_k,
                gravity_g, landable, atmosphere_type, volcanism_type,
                semi_major_axis_m, eccentricity, inclination_rad, periapsis_rad,
                ascending_node_rad, mean_anomaly_rad, orbital_period_s,
                rotation_period_s, axial_tilt_rad, epoch_utc, rings_json,
                composition_json, materials_json, surface_signals_json,
                surface_genuses_json, ring_hotspots_json,
                orbital_slots, surface_slots, source
            FROM system_bodies
            WHERE system_address = ?1
            ORDER BY body_id ASC
            "#,
        )
        .map_err(|e| format!("prepare bodies: {e}"))?;

    let bodies: SqlResult<Vec<SystemBody>> = stmt
        .query_map(params![active_sys_addr], |row| {
            let rings_raw: String = row.get(25)?;
            let comp_raw: String = row.get(26)?;
            let mats_raw: String = row.get(27)?;
            let sigs_raw: String = row.get(28)?;
            let genuses_raw: String = row.get(29)?;
            let hotspots_raw: String = row.get(30)?;
            let rings: Vec<RingInfo> = serde_json::from_str(&rings_raw).unwrap_or_default();
            let composition: Vec<CompositionEntry> =
                serde_json::from_str(&comp_raw).unwrap_or_default();
            let materials: Vec<MaterialEntry> =
                serde_json::from_str(&mats_raw).unwrap_or_default();
            let surface_signals: Vec<SurfaceSignalEntry> =
                serde_json::from_str(&sigs_raw).unwrap_or_default();
            let surface_genuses: Vec<String> =
                serde_json::from_str(&genuses_raw).unwrap_or_default();
            let ring_hotspots: Vec<RingHotspotEntry> =
                serde_json::from_str(&hotspots_raw).unwrap_or_default();
            Ok(SystemBody {
                body_id: row.get(0)?,
                name: row.get(1)?,
                body_type: row.get(2)?,
                sub_type: row.get(3)?,
                parent_id: row.get(4)?,
                parent_type: row.get(5)?,
                distance_to_arrival_ls: row.get(6)?,
                radius_m: row.get(7)?,
                mass: row.get(8)?,
                mass_unit: row.get(9)?,
                surface_temp_k: row.get(10)?,
                gravity_g: row.get(11)?,
                landable: row.get::<_, i64>(12)? != 0,
                atmosphere_type: row.get(13)?,
                volcanism_type: row.get(14)?,
                semi_major_axis_m: row.get(15)?,
                eccentricity: row.get(16)?,
                inclination_rad: row.get(17)?,
                periapsis_rad: row.get(18)?,
                ascending_node_rad: row.get(19)?,
                mean_anomaly_rad: row.get(20)?,
                orbital_period_s: row.get(21)?,
                rotation_period_s: row.get(22)?,
                axial_tilt_rad: row.get(23)?,
                epoch_utc: row.get(24)?,
                rings,
                composition,
                materials,
                surface_signals,
                surface_genuses,
                ring_hotspots,
                orbital_slots: row.get(31)?,
                surface_slots: row.get(32)?,
                source: row.get(33)?,
            })
        })
        .map_err(|e| format!("query bodies: {e}"))?
        .collect();

    let bodies = bodies.map_err(|e| format!("collect bodies: {e}"))?;

    let mut st_stmt = conn
        .prepare(
            r#"
            SELECT market_id, body_id, name, station_type, controlling_faction, primary_economy,
                   economies_json, services_json, distance_to_arrival_ls, landing_pads_json, state,
                   latitude_deg, longitude_deg, source, updated_at
            FROM system_stations
            WHERE system_address = ?1
            ORDER BY name ASC
            "#,
        )
        .map_err(|e| format!("prepare stations: {e}"))?;

    let stations: SqlResult<Vec<StationInfo>> = st_stmt
        .query_map(params![active_sys_addr], |row| {
            let econ_raw: String = row.get(6)?;
            let svc_raw: String = row.get(7)?;
            let pads_raw: Option<String> = row.get(9)?;
            let economies: Vec<StationEconomyShare> =
                serde_json::from_str(&econ_raw).unwrap_or_default();
            let services: Vec<String> = serde_json::from_str(&svc_raw).unwrap_or_default();
            let landing_pads = pads_raw.and_then(|s| serde_json::from_str(&s).ok());
            Ok(StationInfo {
                market_id: row.get(0)?,
                body_id: row.get(1)?,
                name: row.get(2)?,
                station_type: row.get(3)?,
                controlling_faction: row.get(4)?,
                primary_economy: row.get(5)?,
                economies,
                services,
                distance_to_arrival_ls: row.get(8)?,
                landing_pads,
                state: row.get(10)?,
                latitude_deg: row.get(11)?,
                longitude_deg: row.get(12)?,
                source: row.get(13)?,
                updated_at: row.get(14)?,
            })
        })
        .map_err(|e| format!("query stations: {e}"))?
        .collect();

    let stations = stations.map_err(|e| format!("collect stations: {e}"))?;
    let signals = load_system_signals_for_system(conn, active_sys_addr)?;
    let surface_pois = load_surface_pois_for_system(conn, active_sys_addr)?;
    let depots = load_active_depots_for_system(conn, active_sys_addr)?;
    let carriers = load_fleet_carriers(conn)?;
    let plans = load_construction_plans_for_system(conn, active_sys_addr, &active_layer)?;
    let claims = load_hauler_claims(conn)?;
    let pilot = load_pilot_state(conn)?;
    #[cfg(not(test))]
    let session = crate::auth::discord_ytec::load_session();
    #[cfg(test)]
    let session: Option<crate::auth::discord_ytec::YtecSession> = None;
    let active_profile = resolve_active_profile(conn, session.as_ref(), &pilot)?;
    let ai_core_enabled = load_account_ai_core_prefs(conn, &active_profile.user_id).enabled;
    let roster = load_roster_profiles(conn)?;
    let bgs_history = load_system_bgs_history_for_system(conn, active_sys_addr, 30)?;
    let system_bgs = bgs_history.last().cloned();
    let public_assets_synced_at = get_setting_str(conn, "hip_88323_public_assets_synced_at");

    let physical_body_count = bodies
        .iter()
        .filter(|b| !b.body_type.eq_ignore_ascii_case("Barycentre"))
        .count() as i64;
    let (system_name, star_pos_ly, meta_body_count) = match active_sys_meta {
        Some(m) => (m.name, m.star_pos_ly, m.body_count),
        None => (payload.system_name, payload.star_pos_ly, payload.body_count),
    };

    Ok(SystemSnapshot {
        system_name,
        system_address: active_sys_addr,
        star_pos_ly,
        physical_body_count: if physical_body_count > 0 {
            physical_body_count
        } else {
            meta_body_count
        },
        active_layer,
        ai_core_enabled,
        local_only_mode,
        db_location_label: "%APPDATA%/YTEC/AI-Relic/relic.db".to_string(),
        managed_systems,
        colony_regions,
        bodies,
        stations,
        signals,
        surface_pois,
        depots,
        carriers,
        plans,
        claims,
        pilot,
        active_profile,
        roster,
        system_bgs,
        bgs_history,
        public_assets_synced_at,
        import_warning: None,
        nav_route: crate::journal::nav_route::load_nav_route_snapshot(conn),
    })
}

pub fn set_depot_build_type(
    conn: &Connection,
    market_id: i64,
    build_type: Option<&str>,
) -> Result<(), String> {
    let clean = build_type
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>());
    conn.execute(
        "UPDATE active_depots SET build_type = ?1 WHERE market_id = ?2",
        params![clean, market_id],
    )
    .map_err(|e| format!("set depot build_type {market_id}: {e}"))?;
    Ok(())
}

pub fn bind_station_to_body(
    conn: &Connection,
    market_id: i64,
    body_id: Option<i64>,
) -> Result<(), String> {
    conn.execute(
        "UPDATE system_stations SET body_id = ?1 WHERE market_id = ?2",
        params![body_id, market_id],
    )
    .map_err(|e| format!("bind station {market_id} to body: {e}"))?;
    Ok(())
}

pub fn bind_signal_to_body(
    conn: &Connection,
    signal_key: &str,
    body_id: Option<i64>,
) -> Result<(), String> {
    let active_sys = get_active_system_address(conn);
    conn.execute(
        "UPDATE system_signals SET body_id = ?1 WHERE system_address = ?2 AND signal_key = ?3",
        params![body_id, active_sys, signal_key],
    )
    .map_err(|e| format!("bind signal {signal_key} to body: {e}"))?;
    Ok(())
}

pub fn load_hauler_claims(conn: &Connection) -> Result<Vec<HaulerClaimItem>, String> {
    let now = Utc::now().to_rfc3339();
    let _ = conn.execute(
        "DELETE FROM hauler_claims WHERE expires_at <= ?1",
        params![now],
    );
    let mut stmt = conn
        .prepare(
            r#"
            SELECT claim_id, depot_market_id, commodity_symbol, cmdr_name,
                   owner_user_id, claimed_tons, expires_at, created_at
            FROM hauler_claims
            ORDER BY created_at DESC
            "#,
        )
        .map_err(|e| format!("prepare claims: {e}"))?;

    let rows: SqlResult<Vec<HaulerClaimItem>> = stmt
        .query_map([], |r| {
            Ok(HaulerClaimItem {
                claim_id: r.get(0)?,
                depot_market_id: r.get(1)?,
                commodity_symbol: r.get(2)?,
                cmdr_name: r.get(3)?,
                owner_user_id: r.get(4)?,
                claimed_tons: r.get(5)?,
                expires_at: r.get(6)?,
                created_at: r.get(7)?,
            })
        })
        .map_err(|e| format!("query claims: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect claims: {e}"))
}

pub fn insert_hauler_claim(conn: &Connection, claim: &HaulerClaimItem) -> Result<(), String> {
    conn.execute(
        r#"
        INSERT INTO hauler_claims (
            claim_id, depot_market_id, commodity_symbol, cmdr_name,
            owner_user_id, claimed_tons, expires_at, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        ON CONFLICT(claim_id) DO UPDATE SET
            claimed_tons = excluded.claimed_tons,
            expires_at = excluded.expires_at
        "#,
        params![
            claim.claim_id,
            claim.depot_market_id,
            claim.commodity_symbol,
            claim.cmdr_name,
            claim.owner_user_id,
            claim.claimed_tons,
            claim.expires_at,
            claim.created_at,
        ],
    )
    .map_err(|e| format!("insert claim: {e}"))?;
    Ok(())
}

pub fn delete_hauler_claim(conn: &Connection, claim_id: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM hauler_claims WHERE claim_id = ?1",
        params![claim_id],
    )
    .map_err(|e| format!("delete claim {claim_id}: {e}"))?;
    Ok(())
}

pub fn load_trailblazers_catalog_json() -> String {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let override_path = PathBuf::from(appdata)
            .join("YTEC")
            .join("AI-Relic")
            .join("trailblazers_catalog.json");
        if let Ok(raw) = std::fs::read_to_string(&override_path) {
            if !raw.trim().is_empty() {
                return raw;
            }
        }
    }
    CATALOG_JSON.to_string()
}

pub fn load_construction_plans(
    conn: &Connection,
    layer: &str,
) -> Result<Vec<ConstructionPlanItem>, String> {
    let active_sys = get_active_system_address(conn);
    load_construction_plans_for_system(conn, active_sys, layer)
}

pub fn load_construction_plans_for_system(
    conn: &Connection,
    system_address: i64,
    layer: &str,
) -> Result<Vec<ConstructionPlanItem>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, layer, body_id, slot_kind, slot_index, facility_key,
                   custom_name, status, priority, notes, owner_user_id, updated_by, updated_at
            FROM construction_plans
            WHERE system_address = ?1 AND layer = ?2
            ORDER BY priority ASC, updated_at ASC
            "#,
        )
        .map_err(|e| format!("prepare plans: {e}"))?;

    let rows: SqlResult<Vec<ConstructionPlanItem>> = stmt
        .query_map(params![system_address, layer], |r| {
            Ok(ConstructionPlanItem {
                id: r.get(0)?,
                layer: r.get(1)?,
                body_id: r.get(2)?,
                slot_kind: r.get(3)?,
                slot_index: r.get(4)?,
                facility_key: r.get(5)?,
                custom_name: r.get(6)?,
                status: r.get(7)?,
                priority: r.get(8)?,
                notes: r.get(9)?,
                owner_user_id: r.get(10)?,
                updated_by: r.get(11)?,
                updated_at: r.get(12)?,
            })
        })
        .map_err(|e| format!("query plans: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect plans: {e}"))
}

pub fn upsert_construction_plan(
    conn: &Connection,
    item: &ConstructionPlanItem,
) -> Result<(), String> {
    let active_sys = get_active_system_address(conn);
    upsert_construction_plan_for_system(conn, active_sys, item)
}

pub fn upsert_construction_plan_for_system(
    conn: &Connection,
    system_address: i64,
    item: &ConstructionPlanItem,
) -> Result<(), String> {
    conn.execute(
        r#"
        INSERT INTO construction_plans (
            id, system_address, layer, body_id, slot_kind, slot_index, facility_key,
            custom_name, status, priority, notes, owner_user_id, updated_by, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
        ON CONFLICT(id) DO UPDATE SET
            layer = excluded.layer,
            body_id = excluded.body_id,
            slot_kind = excluded.slot_kind,
            slot_index = excluded.slot_index,
            facility_key = excluded.facility_key,
            custom_name = excluded.custom_name,
            status = excluded.status,
            priority = excluded.priority,
            notes = excluded.notes,
            owner_user_id = COALESCE(excluded.owner_user_id, construction_plans.owner_user_id),
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at
        "#,
        params![
            item.id,
            system_address,
            item.layer,
            item.body_id,
            item.slot_kind,
            item.slot_index,
            item.facility_key,
            item.custom_name,
            item.status,
            item.priority,
            item.notes,
            item.owner_user_id,
            item.updated_by,
            item.updated_at,
        ],
    )
    .map_err(|e| format!("upsert plan {}: {e}", item.id))?;
    Ok(())
}

pub fn delete_construction_plan(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM construction_plans WHERE id = ?1", params![id])
        .map_err(|e| format!("delete plan {id}: {e}"))?;
    Ok(())
}

pub fn update_body_slot_counts(
    conn: &Connection,
    body_id: i64,
    orbital_slots: Option<i64>,
    surface_slots: Option<i64>,
) -> Result<(), String> {
    let active_sys = get_active_system_address(conn);
    conn.execute(
        "UPDATE system_bodies SET orbital_slots = ?1, surface_slots = ?2 WHERE system_address = ?3 AND body_id = ?4",
        params![orbital_slots, surface_slots, active_sys, body_id],
    )
    .map_err(|e| format!("update body slots {body_id}: {e}"))?;
    Ok(())
}

pub fn set_setting_bool(conn: &Connection, key: &str, value: bool) -> Result<(), String> {
    let encoded = if value { "true" } else { "false" };
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![key, encoded],
    )
    .map_err(|e| format!("set bool setting {key}: {e}"))?;
    Ok(())
}

pub fn set_setting_str(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    let encoded = serde_json::to_string(value).map_err(|e| format!("encode {key}: {e}"))?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![key, encoded],
    )
    .map_err(|e| format!("set setting {key}: {e}"))?;
    Ok(())
}

pub fn get_setting_str(conn: &Connection, key: &str) -> Option<String> {
    let raw: String = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            params![key],
            |r| r.get(0),
        )
        .ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn get_setting_bool(conn: &Connection, key: &str) -> Option<bool> {
    let raw: String = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            params![key],
            |r| r.get(0),
        )
        .ok()?;
    serde_json::from_str(&raw).ok()
}

/// Local-only, account-scoped AI Relic Core preferences persisted in `app_settings`.
/// Always defaults to `enabled = false` for any new account (Phase 7 guardrail).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountAiCorePrefs {
    pub enabled: bool,
    pub compute_mode: String,
    pub pinned_binary_sha256: Option<String>,
    pub pinned_model_sha256: Option<String>,
}

fn ai_core_key(field: &str, user_id: &str) -> String {
    format!("ai_core:{field}:{user_id}")
}

pub fn load_account_ai_core_prefs(conn: &Connection, user_id: &str) -> AccountAiCorePrefs {
    let enabled = get_setting_bool(conn, &ai_core_key("enabled", user_id)).unwrap_or_else(|| {
        // One-way legacy fallback strictly for `local:default` upgrades; new Discord accounts start OFF.
        if user_id == "local:default" {
            get_setting_bool(conn, "ai_core_enabled").unwrap_or(false)
        } else {
            false
        }
    });
    let compute_mode = get_setting_str(conn, &ai_core_key("compute_mode", user_id))
        .filter(|m| m == "cpu" || m == "vulkan")
        .unwrap_or_else(|| "cpu".to_string());
    let pinned_binary_sha256 = get_setting_str(conn, &ai_core_key("bin_sha", user_id))
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| s.len() == 64);
    let pinned_model_sha256 = get_setting_str(conn, &ai_core_key("model_sha", user_id))
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| s.len() == 64);

    AccountAiCorePrefs {
        enabled,
        compute_mode,
        pinned_binary_sha256,
        pinned_model_sha256,
    }
}

pub fn save_account_ai_core_enabled(
    conn: &Connection,
    user_id: &str,
    enabled: bool,
    compute_mode: Option<&str>,
) -> Result<AccountAiCorePrefs, String> {
    set_setting_bool(conn, &ai_core_key("enabled", user_id), enabled)?;
    if let Some(mode) = compute_mode {
        if mode == "cpu" || mode == "vulkan" {
            set_setting_str(conn, &ai_core_key("compute_mode", user_id), mode)?;
        }
    }
    Ok(load_account_ai_core_prefs(conn, user_id))
}

pub fn save_account_ai_core_shas(
    conn: &Connection,
    user_id: &str,
    binary_sha256: &str,
    model_sha256: &str,
) -> Result<(), String> {
    let bin_clean = binary_sha256.trim().to_ascii_lowercase();
    let mod_clean = model_sha256.trim().to_ascii_lowercase();
    if bin_clean.len() == 64 {
        set_setting_str(conn, &ai_core_key("bin_sha", user_id), &bin_clean)?;
    }
    if mod_clean.len() == 64 {
        set_setting_str(conn, &ai_core_key("model_sha", user_id), &mod_clean)?;
    }
    Ok(())
}

/// Plan 53 M53.1 — Local-only, account-scoped Local Control Bridge preferences persisted in
/// `app_settings`. Strictly OFF by default for every account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountControlBridgePrefs {
    pub enabled: bool,
    pub port: u16,
}

fn control_bridge_key(field: &str, user_id: &str) -> String {
    format!("control_bridge:{field}:{user_id}")
}

pub fn load_account_control_bridge_prefs(
    conn: &Connection,
    user_id: &str,
) -> AccountControlBridgePrefs {
    let enabled = get_setting_bool(conn, &control_bridge_key("enabled", user_id)).unwrap_or(false);
    let port = get_setting_str(conn, &control_bridge_key("port", user_id))
        .and_then(|s| s.trim().parse::<u16>().ok())
        .filter(|p| *p >= 1024)
        .unwrap_or(47321);
    AccountControlBridgePrefs { enabled, port }
}

pub fn save_account_control_bridge_prefs(
    conn: &Connection,
    user_id: &str,
    enabled: bool,
    port: Option<u16>,
) -> Result<AccountControlBridgePrefs, String> {
    set_setting_bool(conn, &control_bridge_key("enabled", user_id), enabled)?;
    if let Some(p) = port {
        let clamped = p.max(1024);
        set_setting_str(conn, &control_bridge_key("port", user_id), &clamped.to_string())?;
    }
    Ok(load_account_control_bridge_prefs(conn, user_id))
}

/// Plan 29 — per-account Relic Core resource budget prefs (thread cap, idle unload, VRAM floor),
/// stored beside the AI Core opt-in prefs in local `app_settings`. Never changes the opt-in flag.
#[cfg(feature = "ai-core")]
pub fn load_account_ai_budget_prefs(
    conn: &Connection,
    user_id: &str,
) -> crate::ai_core::resource_budget::BudgetPrefs {
    use crate::ai_core::resource_budget as rb;
    let thread_cap_override = get_setting_str(conn, &ai_core_key("thread_cap", user_id))
        .and_then(|v| v.trim().parse::<u32>().ok());
    let idle_unload_minutes = get_setting_str(conn, &ai_core_key("idle_unload_min", user_id))
        .and_then(|v| v.trim().parse::<u32>().ok())
        .map(rb::sanitize_idle_minutes)
        .unwrap_or(rb::DEFAULT_IDLE_UNLOAD_MINUTES);
    let vram_floor_mib = get_setting_str(conn, &ai_core_key("vram_floor_mib", user_id))
        .and_then(|v| v.trim().parse::<u32>().ok())
        .map(rb::sanitize_vram_floor_mib)
        .unwrap_or(rb::DEFAULT_VRAM_FLOOR_MIB);
    rb::BudgetPrefs {
        thread_cap_override: rb::sanitize_thread_override(thread_cap_override),
        idle_unload_minutes,
        vram_floor_mib,
    }
}

/// Saves budget prefs. `thread_cap_override = None` (or 0) restores the automatic thread cap.
#[cfg(feature = "ai-core")]
pub fn save_account_ai_budget_prefs(
    conn: &Connection,
    user_id: &str,
    thread_cap_override: Option<u32>,
    idle_unload_minutes: u32,
    vram_floor_mib: u32,
) -> Result<crate::ai_core::resource_budget::BudgetPrefs, String> {
    use crate::ai_core::resource_budget as rb;
    let over = rb::sanitize_thread_override(thread_cap_override);
    set_setting_str(
        conn,
        &ai_core_key("thread_cap", user_id),
        &over.map(|n| n.to_string()).unwrap_or_else(|| "0".to_string()),
    )?;
    set_setting_str(
        conn,
        &ai_core_key("idle_unload_min", user_id),
        &rb::sanitize_idle_minutes(idle_unload_minutes).to_string(),
    )?;
    set_setting_str(
        conn,
        &ai_core_key("vram_floor_mib", user_id),
        &rb::sanitize_vram_floor_mib(vram_floor_mib).to_string(),
    )?;
    Ok(load_account_ai_budget_prefs(conn, user_id))
}

/// Copies local-only AI Core opt-in prefs when `local:default` merges into a newly approved
/// Discord YTEC account for the first time, without overwriting existing account-specific prefs.
pub fn migrate_account_ai_core_prefs(conn: &Connection, from_user_id: &str, to_user_id: &str) {
    if from_user_id == to_user_id {
        return;
    }
    if get_setting_bool(conn, &ai_core_key("enabled", to_user_id)).is_some() {
        return;
    }
    let from_prefs = load_account_ai_core_prefs(conn, from_user_id);
    if !from_prefs.enabled
        && from_prefs.compute_mode == "cpu"
        && from_prefs.pinned_binary_sha256.is_none()
        && from_prefs.pinned_model_sha256.is_none()
    {
        return;
    }
    let _ = save_account_ai_core_enabled(
        conn,
        to_user_id,
        from_prefs.enabled,
        Some(&from_prefs.compute_mode),
    );
    if let (Some(bin), Some(model)) = (
        from_prefs.pinned_binary_sha256.as_deref(),
        from_prefs.pinned_model_sha256.as_deref(),
    ) {
        let _ = save_account_ai_core_shas(conn, to_user_id, bin, model);
    }
}

pub fn count_tracked_journal_files(conn: &Connection) -> usize {
    conn.query_row("SELECT COUNT(*) FROM journal_cursor", [], |r| {
        r.get::<_, i64>(0)
    })
    .unwrap_or(0) as usize
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanetCaptureRecord {
    pub file_path: String,
    pub file_name: String,
    #[serde(default)]
    pub system_address: Option<i64>,
    pub body_id: Option<i64>,
    pub body_name: Option<String>,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub altitude_m: Option<f64>,
    pub heading_deg: Option<f64>,
    pub planet_radius_m: Option<f64>,
    pub captured_at: String,
}

pub fn upsert_planet_capture(conn: &Connection, rec: &PlanetCaptureRecord) -> Result<(), String> {
    let sys_addr = rec
        .system_address
        .unwrap_or_else(|| get_active_system_address(conn));
    conn.execute(
        r#"
        INSERT INTO planet_captures (
            file_path, file_name, system_address, body_id, body_name,
            latitude_deg, longitude_deg, altitude_m,
            heading_deg, planet_radius_m, captured_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        ON CONFLICT(file_path) DO UPDATE SET
            system_address = excluded.system_address,
            body_id = COALESCE(excluded.body_id, planet_captures.body_id),
            body_name = COALESCE(excluded.body_name, planet_captures.body_name),
            latitude_deg = COALESCE(excluded.latitude_deg, planet_captures.latitude_deg),
            longitude_deg = COALESCE(excluded.longitude_deg, planet_captures.longitude_deg),
            altitude_m = COALESCE(excluded.altitude_m, planet_captures.altitude_m),
            heading_deg = COALESCE(excluded.heading_deg, planet_captures.heading_deg),
            planet_radius_m = COALESCE(excluded.planet_radius_m, planet_captures.planet_radius_m),
            captured_at = excluded.captured_at
        "#,
        params![
            rec.file_path,
            rec.file_name,
            sys_addr,
            rec.body_id,
            rec.body_name,
            rec.latitude_deg,
            rec.longitude_deg,
            rec.altitude_m,
            rec.heading_deg,
            rec.planet_radius_m,
            rec.captured_at,
        ],
    )
    .map_err(|e| format!("upsert planet_capture: {e}"))?;
    Ok(())
}

pub fn list_planet_captures(
    conn: &Connection,
    body_id: Option<i64>,
    limit: i64,
) -> Result<Vec<PlanetCaptureRecord>, String> {
    let active_sys = get_active_system_address(conn);
    let mut out = Vec::new();
    if let Some(bid) = body_id {
        let mut stmt = conn
            .prepare(
                "SELECT file_path, file_name, system_address, body_id, body_name, latitude_deg, longitude_deg, \
                        altitude_m, heading_deg, planet_radius_m, captured_at \
                 FROM planet_captures WHERE system_address = ?1 AND body_id = ?2 ORDER BY captured_at DESC LIMIT ?3",
            )
            .map_err(|e| format!("prepare list_planet_captures by body: {e}"))?;
        let rows = stmt
            .query_map(params![active_sys, bid, limit], |r| {
                Ok(PlanetCaptureRecord {
                    file_path: r.get(0)?,
                    file_name: r.get(1)?,
                    system_address: r.get(2)?,
                    body_id: r.get(3)?,
                    body_name: r.get(4)?,
                    latitude_deg: r.get(5)?,
                    longitude_deg: r.get(6)?,
                    altitude_m: r.get(7)?,
                    heading_deg: r.get(8)?,
                    planet_radius_m: r.get(9)?,
                    captured_at: r.get(10)?,
                })
            })
            .map_err(|e| format!("query list_planet_captures: {e}"))?;
        for row in rows.flatten() {
            out.push(row);
        }
    } else {
        let mut stmt = conn
            .prepare(
                "SELECT file_path, file_name, system_address, body_id, body_name, latitude_deg, longitude_deg, \
                        altitude_m, heading_deg, planet_radius_m, captured_at \
                 FROM planet_captures ORDER BY captured_at DESC LIMIT ?1",
            )
            .map_err(|e| format!("prepare list_planet_captures all: {e}"))?;
        let rows = stmt
            .query_map(params![limit], |r| {
                Ok(PlanetCaptureRecord {
                    file_path: r.get(0)?,
                    file_name: r.get(1)?,
                    system_address: r.get(2)?,
                    body_id: r.get(3)?,
                    body_name: r.get(4)?,
                    latitude_deg: r.get(5)?,
                    longitude_deg: r.get(6)?,
                    altitude_m: r.get(7)?,
                    heading_deg: r.get(8)?,
                    planet_radius_m: r.get(9)?,
                    captured_at: r.get(10)?,
                })
            })
            .map_err(|e| format!("query list_planet_captures: {e}"))?;
        for row in rows.flatten() {
            out.push(row);
        }
    }
    Ok(out)
}

pub fn delete_planet_capture(conn: &Connection, file_path: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM planet_captures WHERE file_path = ?1",
        params![file_path],
    )
    .map_err(|e| format!("delete planet_capture: {e}"))?;
    Ok(())
}

fn ensure_planet_captures_system_address_nullable(conn: &Connection) -> Result<(), String> {
    let mut is_not_null = false;
    {
        let mut stmt = conn
            .prepare("PRAGMA table_info(planet_captures)")
            .map_err(|e| format!("pragma planet_captures: {e}"))?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, i64>(3)?)))
            .map_err(|e| format!("query pragma planet_captures: {e}"))?;
        for row in rows.flatten() {
            if row.0.eq_ignore_ascii_case("system_address") && row.1 != 0 {
                is_not_null = true;
            }
        }
    }
    if !is_not_null {
        return Ok(());
    }
    conn.execute_batch(
        r#"
        BEGIN IMMEDIATE;
        CREATE TABLE planet_captures_new (
            file_path TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            system_address INTEGER,
            body_id INTEGER,
            body_name TEXT,
            latitude_deg REAL,
            longitude_deg REAL,
            altitude_m REAL,
            heading_deg REAL,
            planet_radius_m REAL,
            captured_at TEXT NOT NULL
        );
        INSERT INTO planet_captures_new (
            file_path, file_name, system_address, body_id, body_name,
            latitude_deg, longitude_deg, altitude_m, heading_deg, planet_radius_m, captured_at
        )
        SELECT
            file_path, file_name, system_address, body_id, body_name,
            latitude_deg, longitude_deg, altitude_m, heading_deg, planet_radius_m, captured_at
        FROM planet_captures;
        DROP TABLE planet_captures;
        ALTER TABLE planet_captures_new RENAME TO planet_captures;
        CREATE INDEX IF NOT EXISTS idx_planet_captures_body
            ON planet_captures (body_id, captured_at DESC);
        CREATE INDEX IF NOT EXISTS idx_planet_captures_sys_body
            ON planet_captures (system_address, body_id, captured_at DESC);
        COMMIT;
        "#,
    )
    .map_err(|e| format!("migrate planet_captures nullable system_address: {e}"))?;
    Ok(())
}

pub fn resolve_system_address_by_name(conn: &Connection, name: &str) -> Option<i64> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(Some(addr)) = conn
        .query_row(
            "SELECT system_address FROM managed_systems WHERE name = ?1 COLLATE NOCASE LIMIT 1",
            params![trimmed],
            |r| r.get::<_, i64>(0),
        )
        .optional()
    {
        return Some(addr);
    }
    conn.query_row(
        "SELECT system_address FROM ytec_systems WHERE name = ?1 COLLATE NOCASE LIMIT 1",
        params![trimmed],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
}

pub fn resolve_system_name_by_address(conn: &Connection, system_address: i64) -> Option<String> {
    if let Ok(Some(name)) = conn
        .query_row(
            "SELECT name FROM managed_systems WHERE system_address = ?1 LIMIT 1",
            params![system_address],
            |r| r.get::<_, String>(0),
        )
        .optional()
    {
        return Some(name);
    }
    conn.query_row(
        "SELECT name FROM ytec_systems WHERE system_address = ?1 LIMIT 1",
        params![system_address],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

pub fn resolve_body_id_by_name(
    conn: &Connection,
    system_address: i64,
    body_name: &str,
) -> Option<i64> {
    let trimmed = body_name.trim();
    if trimmed.is_empty() {
        return None;
    }
    conn.query_row(
        "SELECT body_id FROM system_bodies WHERE system_address = ?1 AND name = ?2 COLLATE NOCASE LIMIT 1",
        params![system_address, trimmed],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .ok()
    .flatten()
}

pub fn resolve_body_name_by_id(
    conn: &Connection,
    system_address: i64,
    body_id: i64,
) -> Option<String> {
    conn.query_row(
        "SELECT name FROM system_bodies WHERE system_address = ?1 AND body_id = ?2 LIMIT 1",
        params![system_address, body_id],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

#[derive(Debug, Clone)]
pub struct JournalScreenshotGeotag {
    pub file_name: String,
    pub fallback_file_path: String,
    pub system_name: Option<String>,
    pub system_address: Option<i64>,
    pub body_id: Option<i64>,
    pub body_name: Option<String>,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub altitude_m: Option<f64>,
    pub heading_deg: Option<f64>,
    pub captured_at: String,
}

/// Plan 57 M57.1: Upserts authoritative journal `Screenshot` geotag into `planet_captures`.
/// Never overwrites non-NULL watcher coordinates/body with NULL, while correcting a fallback
/// `system_address` when the journal specifies a different `System`.
pub fn upsert_journal_screenshot_geotag(
    conn: &Connection,
    tag: &JournalScreenshotGeotag,
) -> Result<(), String> {
    let existing: Option<(String, Option<i64>)> = conn
        .query_row(
            "SELECT file_path, system_address FROM planet_captures WHERE file_name = ?1 COLLATE NOCASE ORDER BY captured_at DESC LIMIT 1",
            params![tag.file_name],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| format!("lookup planet_capture by file_name: {e}"))?;

    if let Some((existing_path, existing_sys_addr)) = existing {
        let next_sys_addr = if let Some(resolved) = tag.system_address {
            Some(resolved)
        } else if let Some(ref journal_sys_name) = tag.system_name {
            // Journal named a system we couldn't resolve: clear existing system_address if it
            // points to a different known system (e.g. active-system HIP 88323 fallback).
            match existing_sys_addr.and_then(|addr| resolve_system_name_by_address(conn, addr)) {
                Some(existing_name) if !existing_name.eq_ignore_ascii_case(journal_sys_name) => {
                    None
                }
                _ => existing_sys_addr,
            }
        } else {
            existing_sys_addr
        };

        conn.execute(
            r#"
            UPDATE planet_captures SET
                system_address = ?1,
                body_id = COALESCE(?2, body_id),
                body_name = COALESCE(?3, body_name),
                latitude_deg = COALESCE(?4, latitude_deg),
                longitude_deg = COALESCE(?5, longitude_deg),
                altitude_m = COALESCE(?6, altitude_m),
                heading_deg = COALESCE(?7, heading_deg),
                captured_at = CASE WHEN captured_at = '' THEN ?8 ELSE captured_at END
            WHERE file_path = ?9
            "#,
            params![
                next_sys_addr,
                tag.body_id,
                tag.body_name,
                tag.latitude_deg,
                tag.longitude_deg,
                tag.altitude_m,
                tag.heading_deg,
                tag.captured_at,
                existing_path,
            ],
        )
        .map_err(|e| format!("update planet_capture from journal Screenshot: {e}"))?;
    } else {
        conn.execute(
            r#"
            INSERT INTO planet_captures (
                file_path, file_name, system_address, body_id, body_name,
                latitude_deg, longitude_deg, altitude_m,
                heading_deg, planet_radius_m, captured_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL, ?10)
            "#,
            params![
                tag.fallback_file_path,
                tag.file_name,
                tag.system_address,
                tag.body_id,
                tag.body_name,
                tag.latitude_deg,
                tag.longitude_deg,
                tag.altitude_m,
                tag.heading_deg,
                tag.captured_at,
            ],
        )
        .map_err(|e| format!("insert planet_capture from journal Screenshot: {e}"))?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryPhotoPin {
    pub message_id: String,
    pub file_name: String,
    pub caption: String,
    pub author_cmdr: String,
    pub author_handle: Option<String>,
    pub system_address: Option<i64>,
    pub system_name: Option<String>,
    pub body_id: Option<i64>,
    pub body_name: Option<String>,
    pub latitude_deg: f64,
    pub longitude_deg: f64,
    pub altitude_m: Option<f64>,
    pub heading_deg: Option<f64>,
    pub ship_type: Option<String>,
    pub captured_at: Option<String>,
    pub created_at: String,
    pub data_url: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

/// Plan 57 M57.2: Reads local `comms_messages` in `channel:gallery` with screenshot attachments,
/// joins `planet_captures` by `fileName`, and returns geotagged pins for the requested system + body.
pub fn build_gallery_photo_pins_for_body(
    conn: &Connection,
    system_address: i64,
    body_id: i64,
    decrypted_captions: &std::collections::HashMap<String, String>,
) -> Result<Vec<GalleryPhotoPin>, String> {
    let requested_system_name = resolve_system_name_by_address(conn, system_address);
    let requested_body_name = resolve_body_name_by_id(conn, system_address, body_id);

    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, sender_cmdr, sender_handle, body_text, attachment_json, created_at
            FROM comms_messages
            WHERE room_id = 'channel:gallery'
              AND attachment_json IS NOT NULL
            ORDER BY created_at DESC, rowid DESC
            LIMIT 200
            "#,
        )
        .map_err(|e| format!("prepare list_gallery_photo_pins: {e}"))?;

    let rows: Vec<(
        String,
        String,
        Option<String>,
        Option<String>,
        String,
        String,
    )> = stmt
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
            ))
        })
        .map_err(|e| format!("query list_gallery_photo_pins: {e}"))?
        .flatten()
        .collect();

    let mut out = Vec::new();
    for (msg_id, sender_cmdr, sender_handle, body_text, att_raw, created_at) in rows {
        let Ok(att) = serde_json::from_str::<serde_json::Value>(&att_raw) else {
            continue;
        };
        if att.get("kind").and_then(|v| v.as_str()) != Some("screenshot") {
            continue;
        }
        let Some(file_name) = att
            .get("fileName")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
        else {
            continue;
        };

        let capture: Option<(
            Option<i64>,
            Option<i64>,
            Option<String>,
            Option<f64>,
            Option<f64>,
            Option<f64>,
            Option<f64>,
            String,
        )> = conn
            .query_row(
                "SELECT system_address, body_id, body_name, latitude_deg, longitude_deg, altitude_m, heading_deg, captured_at
                 FROM planet_captures WHERE file_name = ?1 COLLATE NOCASE ORDER BY captured_at DESC LIMIT 1",
                params![file_name],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| format!("join planet_captures for gallery pin: {e}"))?;

        let att_lat = att
            .get("latitudeDeg")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite());
        let att_lon = att
            .get("longitudeDeg")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite());
        let att_alt = att
            .get("altitudeM")
            .and_then(|v| v.as_f64())
            .filter(|v| v.is_finite());
        let att_body_id = att.get("bodyId").and_then(|v| v.as_i64());
        let att_body_name = att
            .get("bodyName")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let att_sys_name = att
            .get("systemName")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let (cap_sys, cap_body_id, cap_body_name, cap_lat, cap_lon, cap_alt, cap_hdg, cap_at) =
            match capture {
                Some((s, bid, bn, la, lo, al, hd, ca)) => (
                    s,
                    bid,
                    bn,
                    la.filter(|v| v.is_finite()),
                    lo.filter(|v| v.is_finite()),
                    al.filter(|v| v.is_finite()),
                    hd.filter(|v| v.is_finite()),
                    Some(ca).filter(|s| !s.is_empty()),
                ),
                None => (None, None, None, None, None, None, None, None),
            };

        let (Some(latitude_deg), Some(longitude_deg)) = (att_lat.or(cap_lat), att_lon.or(cap_lon))
        else {
            continue;
        };

        // System match: prefer planet_captures.system_address when available, otherwise attachment systemName.
        let system_matches = if let Some(cs) = cap_sys {
            cs == system_address
        } else if let (Some(req_sys), Some(a_sys)) =
            (requested_system_name.as_deref(), att_sys_name.as_deref())
        {
            req_sys.eq_ignore_ascii_case(a_sys)
        } else {
            false
        };
        if !system_matches {
            continue;
        }

        // Body match: match bodyId (prefer capture's journal-resolved body_id, else attachment bodyId) or bodyName.
        let eff_body_id = cap_body_id.or(att_body_id);
        let eff_body_name = cap_body_name.or(att_body_name);
        let body_matches = eff_body_id == Some(body_id)
            || match (requested_body_name.as_deref(), eff_body_name.as_deref()) {
                (Some(req_bn), Some(eff_bn)) => req_bn.eq_ignore_ascii_case(eff_bn),
                _ => false,
            };
        if !body_matches {
            continue;
        }

        let caption = decrypted_captions
            .get(&msg_id)
            .cloned()
            .or(body_text)
            .unwrap_or_default();

        out.push(GalleryPhotoPin {
            message_id: msg_id,
            file_name,
            caption,
            author_cmdr: sender_cmdr,
            author_handle: sender_handle,
            system_address: cap_sys.or(Some(system_address)),
            system_name: att_sys_name.or_else(|| requested_system_name.clone()),
            body_id: eff_body_id,
            body_name: eff_body_name,
            latitude_deg,
            longitude_deg,
            altitude_m: att_alt.or(cap_alt),
            heading_deg: cap_hdg,
            ship_type: att
                .get("shipType")
                .and_then(|v| v.as_str())
                .map(str::to_string),
            captured_at: att
                .get("capturedAt")
                .and_then(|v| v.as_str())
                .map(str::to_string)
                .or(cap_at),
            created_at,
            data_url: att
                .get("dataUrl")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
            width: att.get("width").and_then(|v| v.as_u64()).map(|n| n as u32),
            height: att.get("height").and_then(|v| v.as_u64()).map(|n| n as u32),
        });
    }

    Ok(out)
}


// ---------------------------------------------------------------------------
// Phase 14: Rhino Planetary Mining, Ring Extraction & Passive Hauler Stats
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MiningYieldSummary {
    pub symbol: String,
    pub display_name: String,
    pub qty: i64,
    pub last_timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProspectorMaterial {
    pub name: String,
    pub proportion: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProspectedAsteroidEntry {
    pub id: i64,
    pub timestamp: String,
    pub body_name: Option<String>,
    pub motherlode: Option<String>,
    pub content: Option<String>,
    pub materials: Vec<ProspectorMaterial>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PilotMaterialEntry {
    pub category: String,
    pub symbol: String,
    pub display_name: String,
    pub count: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MiningSnapshot {
    pub session_started_at: Option<String>,
    pub active_srv: Option<String>,
    pub active_body: Option<String>,
    pub session_refined: Vec<MiningYieldSummary>,
    pub session_raw: Vec<MiningYieldSummary>,
    pub total_refined_tons: i64,
    pub total_raw_collected: i64,
    pub cores_cracked: i64,
    pub tons_per_hour: f64,
    pub recent_prospects: Vec<ProspectedAsteroidEntry>,
    pub materials: Vec<PilotMaterialEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HaulerCommodityTotal {
    pub symbol: String,
    pub display_name: String,
    pub tons: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommanderHaulerStat {
    pub cmdr_name: String,
    pub total_tons: i64,
    pub deliveries: i64,
    pub built_count: i64,
    pub last_delivery_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HaulerStatsSummary {
    pub total_colony_tons: i64,
    pub total_deliveries: i64,
    pub total_built_slots: i64,
    pub commanders: Vec<CommanderHaulerStat>,
    pub top_commodities: Vec<HaulerCommodityTotal>,
}

#[allow(clippy::too_many_arguments)]
pub fn record_mining_yield(
    conn: &Connection,
    timestamp: &str,
    yield_kind: &str,
    symbol: &str,
    display_name: &str,
    qty: i64,
    body_name: Option<&str>,
    srv_type: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "INSERT OR IGNORE INTO mining_yield_events
         (timestamp, yield_kind, symbol, display_name, qty, body_name, srv_type)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![timestamp, yield_kind, symbol, display_name, qty, body_name, srv_type],
    )
    .map_err(|e| format!("insert mining_yield_events: {e}"))?;
    Ok(())
}

pub fn record_prospected_asteroid(
    conn: &Connection,
    timestamp: &str,
    body_name: Option<&str>,
    motherlode: Option<&str>,
    content: Option<&str>,
    materials_json: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT OR IGNORE INTO mining_prospector_log
         (timestamp, body_name, motherlode, content, materials_json)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![timestamp, body_name, motherlode, content, materials_json],
    )
    .map_err(|e| format!("insert mining_prospector_log: {e}"))?;
    Ok(())
}

pub fn upsert_pilot_material(
    conn: &Connection,
    category: &str,
    symbol: &str,
    display_name: &str,
    count: i64,
    updated_at: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO pilot_materials_cache (category, symbol, display_name, count, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(category, symbol) DO UPDATE SET
           display_name = excluded.display_name,
           count = excluded.count,
           updated_at = excluded.updated_at",
        params![category, symbol, display_name, count, updated_at],
    )
    .map_err(|e| format!("upsert pilot_materials_cache: {e}"))?;
    Ok(())
}

pub fn increment_pilot_material(
    conn: &Connection,
    category: &str,
    symbol: &str,
    display_name: &str,
    delta: i64,
    updated_at: &str,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO pilot_materials_cache (category, symbol, display_name, count, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(category, symbol) DO UPDATE SET
           display_name = excluded.display_name,
           count = pilot_materials_cache.count + excluded.count,
           updated_at = excluded.updated_at",
        params![category, symbol, display_name, delta, updated_at],
    )
    .map_err(|e| format!("increment pilot_materials_cache: {e}"))?;
    Ok(())
}

pub fn reset_mining_session_now(conn: &Connection) -> Result<String, String> {
    let now = Utc::now().to_rfc3339();
    set_setting_str(conn, "mining_session_started_at", &now)?;
    Ok(now)
}

pub fn load_mining_snapshot(conn: &Connection) -> Result<MiningSnapshot, String> {
    let session_started_at = get_setting_str(conn, "mining_session_started_at");
    let active_srv = get_setting_str(conn, "mining_active_srv").filter(|s| !s.is_empty());
    let active_body = get_setting_str(conn, "mining_active_body").filter(|s| !s.is_empty());
    let since = session_started_at.as_deref().unwrap_or("");

    let load_kind = |kind: &str| -> Result<Vec<MiningYieldSummary>, String> {
        let mut stmt = conn
            .prepare(
                "SELECT symbol, MAX(display_name), SUM(qty), MAX(timestamp)
                 FROM mining_yield_events
                 WHERE yield_kind = ?1 AND (?2 = '' OR timestamp >= ?2)
                 GROUP BY symbol
                 ORDER BY SUM(qty) DESC, symbol ASC",
            )
            .map_err(|e| format!("query mining_yield_events: {e}"))?;
        let rows = stmt
            .query_map(params![kind, since], |r| {
                Ok(MiningYieldSummary {
                    symbol: r.get(0)?,
                    display_name: r.get(1)?,
                    qty: r.get(2)?,
                    last_timestamp: r.get(3)?,
                })
            })
            .map_err(|e| format!("map mining_yield_events: {e}"))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("row mining_yield_events: {e}"))?);
        }
        Ok(out)
    };

    let session_refined = load_kind("refined")?;
    let session_raw = load_kind("raw_material")?;
    let total_refined_tons: i64 = session_refined.iter().map(|i| i.qty).sum();
    let total_raw_collected: i64 = session_raw.iter().map(|i| i.qty).sum();

    let cores_cracked: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
             WHERE yield_kind = 'core_cracked' AND (?1 = '' OR timestamp >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // Compute tons/hr from earliest -> latest refined event in the active session
    let mut tons_per_hour = 0.0_f64;
    if total_refined_tons > 0 {
        let span: Option<(Option<String>, Option<String>)> = conn
            .query_row(
                "SELECT MIN(timestamp), MAX(timestamp) FROM mining_yield_events
                 WHERE yield_kind = 'refined' AND (?1 = '' OR timestamp >= ?1)",
                params![since],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok();
        if let Some((Some(first_ts), Some(last_ts))) = span {
            if let (Ok(t0), Ok(t1)) = (
                chrono::DateTime::parse_from_rfc3339(&first_ts),
                chrono::DateTime::parse_from_rfc3339(&last_ts),
            ) {
                let secs = (t1.timestamp() - t0.timestamp()).max(60) as f64;
                tons_per_hour = ((total_refined_tons as f64) / (secs / 3600.0) * 10.0).round() / 10.0;
            }
        }
    }

    let mut p_stmt = conn
        .prepare(
            "SELECT id, timestamp, body_name, motherlode, content, materials_json
             FROM mining_prospector_log
             ORDER BY timestamp DESC, id DESC
             LIMIT 25",
        )
        .map_err(|e| format!("query mining_prospector_log: {e}"))?;
    let p_rows = p_stmt
        .query_map([], |r| {
            let mat_raw: String = r.get(5)?;
            let materials: Vec<ProspectorMaterial> =
                serde_json::from_str(&mat_raw).unwrap_or_default();
            Ok(ProspectedAsteroidEntry {
                id: r.get(0)?,
                timestamp: r.get(1)?,
                body_name: r.get(2)?,
                motherlode: r.get(3)?,
                content: r.get(4)?,
                materials,
            })
        })
        .map_err(|e| format!("map mining_prospector_log: {e}"))?;
    let mut recent_prospects = Vec::new();
    for r in p_rows {
        recent_prospects.push(r.map_err(|e| format!("row prospector: {e}"))?);
    }

    let mut m_stmt = conn
        .prepare(
            "SELECT category, symbol, display_name, count, updated_at
             FROM pilot_materials_cache
             WHERE count > 0
             ORDER BY category ASC, count DESC, display_name ASC",
        )
        .map_err(|e| format!("query pilot_materials_cache: {e}"))?;
    let m_rows = m_stmt
        .query_map([], |r| {
            Ok(PilotMaterialEntry {
                category: r.get(0)?,
                symbol: r.get(1)?,
                display_name: r.get(2)?,
                count: r.get(3)?,
                updated_at: r.get(4)?,
            })
        })
        .map_err(|e| format!("map pilot_materials_cache: {e}"))?;
    let mut materials = Vec::new();
    for r in m_rows {
        materials.push(r.map_err(|e| format!("row material: {e}"))?);
    }

    Ok(MiningSnapshot {
        session_started_at,
        active_srv,
        active_body,
        session_refined,
        session_raw,
        total_refined_tons,
        total_raw_collected,
        cores_cracked,
        tons_per_hour,
        recent_prospects,
        materials,
    })
}

pub fn load_hauler_stats(conn: &Connection) -> Result<HaulerStatsSummary, String> {
    let mut c_stmt = conn
        .prepare(
            "SELECT COALESCE(NULLIF(TRIM(cmdr_name), ''), 'Local CMDR') AS cmdr,
                    SUM(amount),
                    COUNT(*),
                    MAX(timestamp)
             FROM depot_contributions
             GROUP BY cmdr
             ORDER BY SUM(amount) DESC",
        )
        .map_err(|e| format!("query depot_contributions: {e}"))?;
    let c_rows = c_stmt
        .query_map([], |r| {
            Ok(CommanderHaulerStat {
                cmdr_name: r.get(0)?,
                total_tons: r.get(1)?,
                deliveries: r.get(2)?,
                built_count: 0,
                last_delivery_at: r.get(3)?,
            })
        })
        .map_err(|e| format!("map hauler stats: {e}"))?;
    let mut commanders = Vec::new();
    for r in c_rows {
        commanders.push(r.map_err(|e| format!("row hauler stats: {e}"))?);
    }

    // Count completed planned slots per commander (deduplicated across local/global layers)
    let mut b_stmt = conn
        .prepare(
            "SELECT COALESCE(NULLIF(TRIM(updated_by), ''), 'Local CMDR'),
                    COUNT(DISTINCT system_address || ':' || body_id || ':' || slot_kind || ':' || slot_index)
             FROM construction_plans
             WHERE status = 'built'
             GROUP BY 1",
        )
        .map_err(|e| format!("query built slots: {e}"))?;
    let mut total_built_slots: i64 = 0;
    if let Ok(b_rows) = b_stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))) {
        for pair in b_rows.flatten() {
            total_built_slots += pair.1;
            if let Some(existing) = commanders
                .iter_mut()
                .find(|c| c.cmdr_name.eq_ignore_ascii_case(&pair.0))
            {
                existing.built_count = pair.1;
            } else {
                commanders.push(CommanderHaulerStat {
                    cmdr_name: pair.0,
                    total_tons: 0,
                    deliveries: 0,
                    built_count: pair.1,
                    last_delivery_at: None,
                });
            }
        }
    }

    let mut t_stmt = conn
        .prepare(
            "SELECT commodity_symbol, MAX(commodity_name), SUM(amount)
             FROM depot_contributions
             GROUP BY commodity_symbol
             ORDER BY SUM(amount) DESC
             LIMIT 10",
        )
        .map_err(|e| format!("query top commodities: {e}"))?;
    let t_rows = t_stmt
        .query_map([], |r| {
            Ok(HaulerCommodityTotal {
                symbol: r.get(0)?,
                display_name: r.get(1)?,
                tons: r.get(2)?,
            })
        })
        .map_err(|e| format!("map top commodities: {e}"))?;
    let mut top_commodities = Vec::new();
    for r in t_rows {
        top_commodities.push(r.map_err(|e| format!("row top commodity: {e}"))?);
    }

    let total_colony_tons: i64 = commanders.iter().map(|c| c.total_tons).sum();
    let total_deliveries: i64 = commanders.iter().map(|c| c.deliveries).sum();

    Ok(HaulerStatsSummary {
        total_colony_tons,
        total_deliveries,
        total_built_slots,
        commanders,
        top_commodities,
    })
}

// ---------------------------------------------------------------------------
// v1.1.1: Live GalNet Cache, Personal Credits / Squadron Bank & Multi-Discipline Stats
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalnetArticle {
    pub uid: String,
    pub title: String,
    pub galnet_date: String,
    pub body: String,
    pub fetched_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GalnetSyncResult {
    pub fetched: usize,
    pub newly_added: usize,
    pub total_cached: usize,
    pub skipped_local_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinanceEventRow {
    pub id: i64,
    pub timestamp: String,
    pub event_kind: String,
    pub credits_delta: i64,
    pub balance_after: Option<i64>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SquadronBankState {
    pub bank_credits: i64,
    pub weekly_upkeep: i64,
    pub active_perks: String,
    pub ship_stash: String,
    pub notes: String,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinanceSnapshot {
    pub pilot_credits: Option<i64>,
    pub net_trade_profit: i64,
    pub trade_count: i64,
    pub mission_income: i64,
    pub voucher_income: i64,
    pub carrier_balance: Option<i64>,
    pub carrier_reserve: Option<i64>,
    pub recent_events: Vec<FinanceEventRow>,
    pub squadron_bank: SquadronBankState,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiDisciplineStats {
    pub colony_tons: i64,
    pub colony_deliveries: i64,
    pub colony_built_slots: i64,
    pub mining_refined_tons: i64,
    pub mining_raw_collected: i64,
    pub mining_cores_cracked: i64,
    pub trade_net_credits: i64,
    pub trade_transactions: i64,
    pub exploration_scans: i64,
    pub exploration_mappings: i64,
    pub exploration_exobiology: i64,
}

pub fn upsert_galnet_article(
    conn: &Connection,
    uid: &str,
    title: &str,
    galnet_date: &str,
    body: &str,
    fetched_at: &str,
) -> Result<bool, String> {
    let exists: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM galnet_articles WHERE uid = ?1)",
            params![uid],
            |r| r.get(0),
        )
        .unwrap_or(false);
    conn.execute(
        "INSERT INTO galnet_articles (uid, title, galnet_date, body, fetched_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(uid) DO UPDATE SET
           title = excluded.title,
           galnet_date = excluded.galnet_date,
           body = excluded.body,
           fetched_at = excluded.fetched_at",
        params![uid, title, galnet_date, body, fetched_at],
    )
    .map_err(|e| format!("upsert galnet_articles: {e}"))?;
    Ok(!exists)
}

fn parse_galnet_sort_key(date_str: &str) -> (i32, u8, u8) {
    let mut parts = date_str.split_whitespace();
    let day = parts
        .next()
        .and_then(|s| s.parse::<u8>().ok())
        .unwrap_or(0);
    let mon = match parts
        .next()
        .unwrap_or("")
        .to_ascii_uppercase()
        .as_str()
    {
        "JAN" => 1,
        "FEB" => 2,
        "MAR" => 3,
        "APR" => 4,
        "MAY" => 5,
        "JUN" => 6,
        "JUL" => 7,
        "AUG" => 8,
        "SEP" => 9,
        "OCT" => 10,
        "NOV" => 11,
        "DEC" => 12,
        _ => 0,
    };
    let year = parts
        .next()
        .and_then(|s| s.parse::<i32>().ok())
        .unwrap_or(0);
    (year, mon, day)
}

pub fn load_galnet_articles(conn: &Connection, limit: usize) -> Result<Vec<GalnetArticle>, String> {
    let cap = limit.clamp(1, 10_000);
    let mut stmt = conn
        .prepare(
            "SELECT uid, title, galnet_date, body, fetched_at
             FROM galnet_articles",
        )
        .map_err(|e| format!("query galnet_articles: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(GalnetArticle {
                uid: r.get(0)?,
                title: r.get(1)?,
                galnet_date: r.get(2)?,
                body: r.get(3)?,
                fetched_at: r.get(4)?,
            })
        })
        .map_err(|e| format!("map galnet_articles: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("row galnet_articles: {e}"))?);
    }
    out.sort_by(|a, b| {
        parse_galnet_sort_key(&b.galnet_date)
            .cmp(&parse_galnet_sort_key(&a.galnet_date))
            .then_with(|| b.uid.cmp(&a.uid))
    });
    out.truncate(cap);
    Ok(out)
}

pub fn count_galnet_articles(conn: &Connection) -> usize {
    conn.query_row("SELECT COUNT(*) FROM galnet_articles", [], |r| {
        r.get::<_, i64>(0)
    })
    .unwrap_or(0) as usize
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TouristBeacon {
    pub beacon_id: String,
    pub name: String,
    pub system_name: String,
    pub distance_ls: String,
    pub beacon_set: String,
    pub body: String,
}

pub fn load_tourist_beacons(conn: &Connection, limit: usize) -> Result<Vec<TouristBeacon>, String> {
    let cap = limit.clamp(1, 5000) as i64;
    let mut stmt = conn
        .prepare(
            "SELECT beacon_id, name, system_name, distance_ls, beacon_set, body
             FROM tourist_beacons
             ORDER BY beacon_id ASC
             LIMIT ?1",
        )
        .map_err(|e| format!("query tourist_beacons: {e}"))?;
    let rows = stmt
        .query_map(params![cap], |r| {
            Ok(TouristBeacon {
                beacon_id: r.get(0)?,
                name: r.get(1)?,
                system_name: r.get(2)?,
                distance_ls: r.get(3)?,
                beacon_set: r.get(4)?,
                body: r.get(5)?,
            })
        })
        .map_err(|e| format!("map tourist_beacons: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("row tourist_beacons: {e}"))?);
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexEntry {
    pub entry_id: String,
    pub category: String,
    pub subcategory: String,
    pub canonical_ref: String,
    pub title: String,
    pub year_galactic: Option<i32>,
    pub body: String,
}

pub fn load_codex_entries(conn: &Connection, limit: usize) -> Result<Vec<CodexEntry>, String> {
    let _ = ensure_column(conn, "codex_entries", "subcategory", "TEXT NOT NULL DEFAULT ''");
    let _ = ensure_column(conn, "codex_entries", "sort_order", "INTEGER NOT NULL DEFAULT 0");
    let cap = limit.clamp(1, 5000) as i64;
    let mut stmt = conn
        .prepare(
            "SELECT entry_id, category, subcategory, canonical_ref, title, year_galactic, body
             FROM codex_entries
             ORDER BY sort_order ASC, category ASC, subcategory ASC, title COLLATE NOCASE ASC
             LIMIT ?1",
        )
        .map_err(|e| format!("query codex_entries: {e}"))?;
    let rows = stmt
        .query_map(params![cap], |r| {
            Ok(CodexEntry {
                entry_id: r.get(0)?,
                category: r.get(1)?,
                subcategory: r.get(2)?,
                canonical_ref: r.get(3)?,
                title: r.get(4)?,
                year_galactic: r.get(5)?,
                body: r.get(6)?,
            })
        })
        .map_err(|e| format!("map codex_entries: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("row codex_entries: {e}"))?);
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossRefHit {
    pub id: String,
    pub source: String, // "codex" | "galnet" | "beacon" | "registry"
    pub title: String,
    pub subtitle: String,
    pub date_or_meta: String,
    pub body: String,
    pub title_match: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossRefSearchResult {
    pub query: String,
    pub codex_count: usize,
    pub galnet_count: usize,
    pub beacon_count: usize,
    pub field_log_count: usize,
    pub cg_count: usize,
    pub registry_count: usize,
    pub resolved_alias: Option<String>,
    pub hits: Vec<CrossRefHit>,
}

pub fn search_lore_crossref(
    conn: &Connection,
    query: &str,
    per_source_limit: usize,
) -> Result<CrossRefSearchResult, String> {
    let raw_q = query.trim();
    let q_low = raw_q.to_lowercase();
    let cap = per_source_limit.clamp(5, 250) as i64;

    // Resolve alias if present (e.g. "salvation" -> "Caleb Wycherley")
    let resolved_alias: Option<String> = if !q_low.is_empty() {
        conn.query_row(
            "SELECT canonical FROM entity_aliases WHERE alias = ?1",
            params![&q_low],
            |r| r.get::<_, String>(0),
        )
        .ok()
    } else {
        None
    };

    let has_fts: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='lore_fts')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(false);

    let mut hits: Vec<CrossRefHit> = Vec::new();
    let mut codex_count = 0usize;
    let mut galnet_count = 0usize;
    let mut beacon_count = 0usize;
    let mut field_log_count = 0usize;
    let mut cg_count = 0usize;
    let mut registry_count = 0usize;

    if has_fts && !q_low.is_empty() {
        // Safe FTS5 phrase match (+ OR alias phrase if resolved)
        let esc = |s: &str| format!("\"{}\"", s.replace('"', ""));
        let match_expr = match &resolved_alias {
            Some(al) if !al.eq_ignore_ascii_case(raw_q) => format!("{} OR {}", esc(raw_q), esc(al)),
            _ => esc(raw_q),
        };
        let total_cap = (cap * 6).min(450);
        if let Ok(mut stmt) = conn.prepare(
            "SELECT ref_id, source, title, subtitle, date_or_meta, body
             FROM lore_fts
             WHERE lore_fts MATCH ?1
             ORDER BY bm25(lore_fts, 4.0, 2.0, 1.0, 1.0)
             LIMIT ?2",
        ) {
            if let Ok(rows) = stmt.query_map(params![&match_expr, total_cap], |r| {
                let id: String = r.get(0)?;
                let source: String = r.get(1)?;
                let title: String = r.get(2)?;
                let subtitle: String = r.get(3)?;
                let date_or_meta: String = r.get(4)?;
                let body: String = r.get(5)?;
                let tm = title.to_lowercase().contains(&q_low);
                Ok(CrossRefHit {
                    id,
                    source,
                    title,
                    subtitle,
                    date_or_meta,
                    body,
                    title_match: tm,
                })
            }) {
                for h in rows.flatten() {
                    match h.source.as_str() {
                        "codex" => codex_count += 1,
                        "galnet" => galnet_count += 1,
                        "beacon" => beacon_count += 1,
                        "field_log" => field_log_count += 1,
                        "cg" => cg_count += 1,
                        "registry" => registry_count += 1,
                        _ => {}
                    }
                    hits.push(h);
                }
            }
        }
        return Ok(CrossRefSearchResult {
            query: raw_q.to_string(),
            codex_count,
            galnet_count,
            beacon_count,
            field_log_count,
            cg_count,
            registry_count,
            resolved_alias,
            hits,
        });
    }

    // Fallback (empty query or no FTS): return recent/top sample across modalities
    let like = format!("%{q_low}%");
    if let Ok(mut stmt) = conn.prepare(
        "SELECT entry_id, category, subcategory, title, body
         FROM codex_entries
         WHERE ?1 = '' OR LOWER(title) LIKE ?2 OR LOWER(body) LIKE ?2
         ORDER BY sort_order ASC LIMIT ?3",
    ) {
        if let Ok(rows) = stmt.query_map(params![&q_low, &like, cap], |r| {
            let id: String = r.get(0)?;
            let cat: String = r.get(1)?;
            let sub: String = r.get(2)?;
            let title: String = r.get(3)?;
            let body: String = r.get(4)?;
            Ok(CrossRefHit {
                id: format!("codex:{id}"),
                source: "codex".to_string(),
                title,
                subtitle: if sub.is_empty() { cat.clone() } else { format!("{cat} // {sub}") },
                date_or_meta: cat,
                body,
                title_match: false,
            })
        }) {
            for r in rows.flatten() {
                codex_count += 1;
                hits.push(r);
            }
        }
    }

    Ok(CrossRefSearchResult {
        query: raw_q.to_string(),
        codex_count,
        galnet_count,
        beacon_count,
        field_log_count,
        cg_count,
        registry_count,
        resolved_alias,
        hits,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldLogEntry {
    pub log_id: String,
    pub kind: String,
    pub series_id: String,
    pub series_title: String,
    pub part_num: i32,
    pub system_name: String,
    pub date_label: String,
    pub title: String,
    pub body: String,
}

pub fn load_field_logs(conn: &Connection) -> Result<Vec<FieldLogEntry>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT log_id, kind, series_id, series_title, part_num, system_name, date_label, title, body
             FROM field_logs
             ORDER BY kind ASC, series_title COLLATE NOCASE ASC, part_num ASC",
        )
        .map_err(|e| format!("query field_logs: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(FieldLogEntry {
                log_id: r.get(0)?,
                kind: r.get(1)?,
                series_id: r.get(2)?,
                series_title: r.get(3)?,
                part_num: r.get(4)?,
                system_name: r.get(5)?,
                date_label: r.get(6)?,
                title: r.get(7)?,
                body: r.get(8)?,
            })
        })
        .map_err(|e| format!("map field_logs: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("row field_logs: {e}"))?);
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YtecTerritorySystem {
    pub system_address: i64,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub population: i64,
    pub controlling_faction: String,
    pub ytec_controlling: bool,
    pub ytec_influence: f64,
    pub active_state: String,
    pub conflict_state: String,
    pub overseen_faction: String,
    pub overseen_role: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SquadronProfile {
    pub id: String,
    pub tag: String,
    pub name: String,
    pub home_system_address: i64,
    pub home_system_name: String,
    pub allegiance: String,
    pub description: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SquadronFaction {
    pub id: String,
    pub squadron_id: String,
    pub faction_name: String,
    pub role: String,
    pub accent_hex: String,
    pub notes: String,
    pub is_active: bool,
    pub sort_order: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SquadronOverview {
    pub squadron: SquadronProfile,
    pub factions: Vec<SquadronFaction>,
    pub can_edit: bool,
    pub member_role: String,
}

fn seed_default_squadron(conn: &Connection) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO squadrons
         (id, tag, name, home_system_address, home_system_name, allegiance, description, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            "ytec",
            "YTEC",
            "YKE Technologies",
            560182888811_i64,
            "HIP 88323",
            "Independent",
            "Independent, Alliance-leaning Cooperative Corporate squadron stewarding HIP 88323 and allied Trailblazers colonies.",
            &now,
        ],
    )
    .map_err(|e| format!("seed default squadron: {e}"))?;

    let default_factions = [
        (
            "ytec-primary",
            "ytec",
            "YKE Technologies",
            "primary",
            "#3B9EFF",
            "Primary squadron-affiliated minor faction anchored in HIP 88323.",
            1i64,
            0i64,
        ),
        (
            "ytec-xpa",
            "ytec",
            "Xenological Protection Agency",
            "secondary",
            "#4FB39A",
            "Secondary overseen corporate faction; colonized neighboring HIP 88536 for xenological operations and regional roleplay.",
            1i64,
            1i64,
        ),
    ];
    for (id, sq_id, name, role, color, notes, active, sort_order) in default_factions {
        conn.execute(
            "INSERT OR IGNORE INTO squadron_factions
             (id, squadron_id, faction_name, role, accent_hex, notes, is_active, sort_order, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![id, sq_id, name, role, color, notes, active, sort_order, &now],
        )
        .map_err(|e| format!("seed squadron faction {name}: {e}"))?;
    }
    Ok(())
}

pub fn load_squadron_profile(conn: &Connection) -> Result<SquadronProfile, String> {
    conn.query_row(
        "SELECT id, tag, name, home_system_address, home_system_name, allegiance, description, updated_at
         FROM squadrons
         ORDER BY CASE WHEN id = 'ytec' THEN 0 ELSE 1 END, id ASC
         LIMIT 1",
        [],
        |r| {
            Ok(SquadronProfile {
                id: r.get(0)?,
                tag: r.get(1)?,
                name: r.get(2)?,
                home_system_address: r.get(3)?,
                home_system_name: r.get(4)?,
                allegiance: r.get(5)?,
                description: r.get(6)?,
                updated_at: r.get(7)?,
            })
        },
    )
    .optional()
    .map_err(|e| format!("load squadron profile: {e}"))?
    .ok_or_else(|| "No squadron profile registered".to_string())
}

pub fn save_squadron_profile(conn: &Connection, sq: &SquadronProfile) -> Result<(), String> {
    conn.execute(
        "INSERT INTO squadrons
         (id, tag, name, home_system_address, home_system_name, allegiance, description, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
            tag = excluded.tag,
            name = excluded.name,
            home_system_address = excluded.home_system_address,
            home_system_name = excluded.home_system_name,
            allegiance = excluded.allegiance,
            description = excluded.description,
            updated_at = excluded.updated_at",
        params![
            &sq.id,
            &sq.tag,
            &sq.name,
            sq.home_system_address,
            &sq.home_system_name,
            &sq.allegiance,
            &sq.description,
            &sq.updated_at,
        ],
    )
    .map_err(|e| format!("save squadron profile: {e}"))?;
    Ok(())
}

pub fn load_squadron_factions(
    conn: &Connection,
    squadron_id: &str,
) -> Result<Vec<SquadronFaction>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, squadron_id, faction_name, role, accent_hex, notes, is_active, sort_order, updated_at
             FROM squadron_factions
             WHERE squadron_id = ?1
             ORDER BY CASE role
                 WHEN 'primary' THEN 0
                 WHEN 'secondary' THEN 1
                 WHEN 'allied' THEN 2
                 ELSE 3
             END, sort_order ASC, faction_name ASC",
        )
        .map_err(|e| format!("prepare squadron_factions: {e}"))?;
    let rows = stmt
        .query_map(params![squadron_id], |r| {
            Ok(SquadronFaction {
                id: r.get(0)?,
                squadron_id: r.get(1)?,
                faction_name: r.get(2)?,
                role: r.get(3)?,
                accent_hex: r.get(4)?,
                notes: r.get(5)?,
                is_active: r.get::<_, i64>(6)? != 0,
                sort_order: r.get(7)?,
                updated_at: r.get(8)?,
            })
        })
        .map_err(|e| format!("query squadron_factions: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("row squadron_factions: {e}"))?);
    }
    Ok(out)
}

pub fn upsert_squadron_faction(conn: &Connection, fac: &SquadronFaction) -> Result<(), String> {
    let role = match fac.role.as_str() {
        "primary" | "secondary" | "allied" | "watch" => fac.role.as_str(),
        _ => "secondary",
    };
    conn.execute(
        "INSERT INTO squadron_factions
         (id, squadron_id, faction_name, role, accent_hex, notes, is_active, sort_order, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(id) DO UPDATE SET
            faction_name = excluded.faction_name,
            role = excluded.role,
            accent_hex = excluded.accent_hex,
            notes = excluded.notes,
            is_active = excluded.is_active,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at",
        params![
            &fac.id,
            &fac.squadron_id,
            &fac.faction_name,
            role,
            &fac.accent_hex,
            &fac.notes,
            if fac.is_active { 1i64 } else { 0i64 },
            fac.sort_order,
            &fac.updated_at,
        ],
    )
    .map_err(|e| format!("upsert squadron faction {}: {e}", fac.faction_name))?;
    Ok(())
}

pub fn delete_squadron_faction(conn: &Connection, id: &str) -> Result<(), String> {
    let role: Option<String> = conn
        .query_row(
            "SELECT role FROM squadron_factions WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("check faction role: {e}"))?;
    if role.as_deref() == Some("primary") {
        return Err("Cannot remove the Squadron's primary minor faction.".to_string());
    }
    conn.execute("DELETE FROM squadron_factions WHERE id = ?1", params![id])
        .map_err(|e| format!("delete squadron faction: {e}"))?;
    Ok(())
}

pub fn load_ytec_territory(conn: &Connection) -> Result<Vec<YtecTerritorySystem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT system_address, name, x, y, z, population, controlling_faction, ytec_controlling, ytec_influence, active_state, conflict_state, overseen_faction, overseen_role, updated_at
             FROM ytec_systems
             ORDER BY ytec_controlling DESC, ytec_influence DESC, population DESC",
        )
        .map_err(|e| format!("query ytec_systems: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(YtecTerritorySystem {
                system_address: r.get(0)?,
                name: r.get(1)?,
                x: r.get(2)?,
                y: r.get(3)?,
                z: r.get(4)?,
                population: r.get(5)?,
                controlling_faction: r.get(6)?,
                ytec_controlling: r.get::<_, i64>(7)? != 0,
                ytec_influence: r.get(8)?,
                active_state: r.get(9)?,
                conflict_state: r.get(10)?,
                overseen_faction: r.get(11)?,
                overseen_role: r.get(12)?,
                updated_at: r.get(13)?,
            })
        })
        .map_err(|e| format!("map ytec_systems: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("row ytec_systems: {e}"))?);
    }
    Ok(out)
}

pub fn replace_ytec_territory(
    conn: &Connection,
    systems: &[YtecTerritorySystem],
) -> Result<usize, String> {
    conn.execute("DELETE FROM ytec_systems", [])
        .map_err(|e| format!("clear ytec_systems: {e}"))?;
    let mut stmt = conn
        .prepare(
            "INSERT OR REPLACE INTO ytec_systems
             (system_address, name, x, y, z, population, controlling_faction, ytec_controlling, ytec_influence, active_state, conflict_state, overseen_faction, overseen_role, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        )
        .map_err(|e| format!("prepare ytec_systems: {e}"))?;
    for s in systems {
        stmt.execute(params![
            s.system_address,
            &s.name,
            s.x,
            s.y,
            s.z,
            s.population,
            &s.controlling_faction,
            if s.ytec_controlling { 1i64 } else { 0i64 },
            s.ytec_influence,
            &s.active_state,
            &s.conflict_state,
            &s.overseen_faction,
            &s.overseen_role,
            &s.updated_at,
        ])
        .map_err(|e| format!("insert ytec_system: {e}"))?;
    }
    Ok(systems.len())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineEntities {
    pub persons: Vec<String>,
    pub orgs: Vec<String>,
    pub systems: Vec<String>,
    pub artifacts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineEvent {
    pub event_id: String,
    pub year_start: i32,
    pub month_num: i32,
    pub day_num: i32,
    pub date_label: String,
    pub era: String,
    pub significance: String,
    pub title: String,
    pub summary: String,
    pub entities: TimelineEntities,
    pub sources: Vec<String>,
}

pub fn load_timeline_events(conn: &Connection) -> Result<Vec<TimelineEvent>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT event_id, year_start, month_num, day_num, date_label, era, significance, title, summary, entities_json, sources_json
             FROM timeline_events
             ORDER BY year_start ASC, month_num ASC, day_num ASC, event_id ASC",
        )
        .map_err(|e| format!("query timeline_events: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            let ej: String = r.get(9)?;
            let sj: String = r.get(10)?;
            let entities: TimelineEntities = serde_json::from_str(&ej).unwrap_or(TimelineEntities {
                persons: Vec::new(),
                orgs: Vec::new(),
                systems: Vec::new(),
                artifacts: Vec::new(),
            });
            let sources: Vec<String> = serde_json::from_str(&sj).unwrap_or_default();
            Ok(TimelineEvent {
                event_id: r.get(0)?,
                year_start: r.get(1)?,
                month_num: r.get(2)?,
                day_num: r.get(3)?,
                date_label: r.get(4)?,
                era: r.get(5)?,
                significance: r.get(6)?,
                title: r.get(7)?,
                summary: r.get(8)?,
                entities,
                sources,
            })
        })
        .map_err(|e| format!("map timeline_events: {e}"))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("row timeline_events: {e}"))?);
    }
    Ok(out)
}

pub fn load_lore_source_by_ref(conn: &Connection, source_ref: &str) -> Result<Option<CrossRefHit>, String> {
    let Some((kind, raw_id)) = source_ref.split_once(':') else {
        return Ok(None);
    };
    match kind {
        "codex" => {
            let res = conn.query_row(
                "SELECT entry_id, category, subcategory, title, body FROM codex_entries WHERE entry_id = ?1",
                params![raw_id],
                |r| {
                    let id: String = r.get(0)?;
                    let cat: String = r.get(1)?;
                    let sub: String = r.get(2)?;
                    let title: String = r.get(3)?;
                    let body: String = r.get(4)?;
                    Ok(CrossRefHit {
                        id: format!("codex:{id}"),
                        source: "codex".to_string(),
                        title,
                        subtitle: if sub.is_empty() { cat.clone() } else { format!("{cat} // {sub}") },
                        date_or_meta: cat,
                        body,
                        title_match: true,
                    })
                },
            );
            Ok(res.ok())
        }
        "beacon" => {
            let res = conn.query_row(
                "SELECT beacon_id, name, system_name, distance_ls, beacon_set, body FROM tourist_beacons WHERE beacon_id = ?1",
                params![raw_id],
                |r| {
                    let bid: String = r.get(0)?;
                    let name: String = r.get(1)?;
                    let sys: String = r.get(2)?;
                    let dist: String = r.get(3)?;
                    let bset: String = r.get(4)?;
                    let body: String = r.get(5)?;
                    Ok(CrossRefHit {
                        id: format!("beacon:{bid}"),
                        source: "beacon".to_string(),
                        title: format!("#{bid} · {name}"),
                        subtitle: if dist.is_empty() { sys.clone() } else { format!("{sys} ({dist})") },
                        date_or_meta: if bset.is_empty() { "Tourist Beacon".to_string() } else { bset },
                        body,
                        title_match: true,
                    })
                },
            );
            Ok(res.ok())
        }
        "galnet" => {
            let res = conn.query_row(
                "SELECT uid, title, galnet_date, body FROM galnet_articles WHERE uid = ?1",
                params![raw_id],
                |r| {
                    let uid: String = r.get(0)?;
                    let title: String = r.get(1)?;
                    let gdate: String = r.get(2)?;
                    let body: String = r.get(3)?;
                    Ok(CrossRefHit {
                        id: format!("galnet:{uid}"),
                        source: "galnet".to_string(),
                        title,
                        subtitle: format!("GalNet Dispatch // {gdate}"),
                        date_or_meta: gdate,
                        body,
                        title_match: true,
                    })
                },
            );
            Ok(res.ok())
        }
        _ => Ok(None),
    }
}

pub fn record_finance_event(
    conn: &Connection,
    timestamp: &str,
    event_kind: &str,
    credits_delta: i64,
    balance_after: Option<i64>,
    detail: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "INSERT OR IGNORE INTO pilot_finance_events
         (timestamp, event_kind, credits_delta, balance_after, detail)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![timestamp, event_kind, credits_delta, balance_after, detail],
    )
    .map_err(|e| format!("insert pilot_finance_events: {e}"))?;
    if let Some(bal) = balance_after {
        let _ = set_setting_str(conn, "pilot_credits_balance", &bal.to_string());
    }
    Ok(())
}

pub fn record_exploration_event(
    conn: &Connection,
    timestamp: &str,
    kind: &str,
    target_name: &str,
) -> Result<(), String> {
    if target_name.is_empty() {
        return Ok(());
    }
    conn.execute(
        "INSERT OR IGNORE INTO pilot_exploration_log (timestamp, kind, target_name)
         VALUES (?1, ?2, ?3)",
        params![timestamp, kind, target_name],
    )
    .map_err(|e| format!("insert pilot_exploration_log: {e}"))?;
    Ok(())
}

pub fn save_squadron_bank(
    conn: &Connection,
    mut state: SquadronBankState,
) -> Result<SquadronBankState, String> {
    state.updated_at = Some(Utc::now().to_rfc3339());
    let json = serde_json::to_string(&state)
        .map_err(|e| format!("serialize squadron_bank: {e}"))?;
    set_setting_str(conn, "squadron_bank_json", &json)?;
    Ok(state)
}

pub fn load_finance_snapshot(conn: &Connection) -> Result<FinanceSnapshot, String> {
    let pilot_credits = get_setting_str(conn, "pilot_credits_balance")
        .and_then(|s| s.parse::<i64>().ok());

    let net_trade_profit: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(credits_delta), 0) FROM pilot_finance_events
             WHERE event_kind IN ('market_buy', 'market_sell')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let trade_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_finance_events
             WHERE event_kind IN ('market_buy', 'market_sell')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let mission_income: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(credits_delta), 0) FROM pilot_finance_events
             WHERE event_kind = 'mission_completed'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let voucher_income: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(credits_delta), 0) FROM pilot_finance_events
             WHERE event_kind = 'redeem_voucher'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let carrier_balance = get_setting_str(conn, "carrier_finance_balance")
        .and_then(|s| s.parse::<i64>().ok());
    let carrier_reserve = get_setting_str(conn, "carrier_finance_reserve")
        .and_then(|s| s.parse::<i64>().ok());

    let mut stmt = conn
        .prepare(
            "SELECT id, timestamp, event_kind, credits_delta, balance_after, detail
             FROM pilot_finance_events
             WHERE event_kind != 'balance_snapshot'
             ORDER BY timestamp DESC, id DESC
             LIMIT 30",
        )
        .map_err(|e| format!("query pilot_finance_events: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(FinanceEventRow {
                id: r.get(0)?,
                timestamp: r.get(1)?,
                event_kind: r.get(2)?,
                credits_delta: r.get(3)?,
                balance_after: r.get(4)?,
                detail: r.get(5)?,
            })
        })
        .map_err(|e| format!("map pilot_finance_events: {e}"))?;
    let mut recent_events = Vec::new();
    for r in rows {
        recent_events.push(r.map_err(|e| format!("row finance: {e}"))?);
    }

    let squadron_bank: SquadronBankState = get_setting_str(conn, "squadron_bank_json")
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    Ok(FinanceSnapshot {
        pilot_credits,
        net_trade_profit,
        trade_count,
        mission_income,
        voucher_income,
        carrier_balance,
        carrier_reserve,
        recent_events,
        squadron_bank,
    })
}

pub fn load_multi_discipline_stats(conn: &Connection) -> Result<MultiDisciplineStats, String> {
    let hauler = load_hauler_stats(conn)?;
    let mining_refined_tons: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events WHERE yield_kind = 'refined'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let mining_raw_collected: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events WHERE yield_kind = 'raw_material'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let mining_cores_cracked: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events WHERE yield_kind = 'core_cracked'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let trade_net_credits: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(credits_delta), 0) FROM pilot_finance_events
             WHERE event_kind IN ('market_buy', 'market_sell')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let trade_transactions: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_finance_events
             WHERE event_kind IN ('market_buy', 'market_sell')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let exploration_scans: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_exploration_log WHERE kind = 'scan'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let exploration_mappings: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_exploration_log WHERE kind = 'saa_map'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let exploration_exobiology: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pilot_exploration_log WHERE kind = 'exobiology'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Ok(MultiDisciplineStats {
        colony_tons: hauler.total_colony_tons,
        colony_deliveries: hauler.total_deliveries,
        colony_built_slots: hauler.total_built_slots,
        mining_refined_tons,
        mining_raw_collected,
        mining_cores_cracked,
        trade_net_credits,
        trade_transactions,
        exploration_scans,
        exploration_mappings,
        exploration_exobiology,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeds_all_42_hip_88323_nodes_and_barycentre_links() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        initialize_schema_and_seed(&conn).expect("schema and seed");
        initialize_schema_and_seed(&conn).expect("idempotent re-seed");

        let snap = load_system_snapshot(&conn, None).expect("snapshot");
        assert_eq!(snap.system_name, "HIP 88323");
        assert_eq!(snap.system_address, 560182888811);
        assert_eq!(snap.bodies.len(), 42);
        assert_eq!(snap.stations.len(), 1);
        assert!(!snap.ai_core_enabled);

        let bary2 = snap.bodies.iter().find(|b| b.body_id == 2).expect("bary 2");
        assert_eq!(bary2.parent_type, "Null");
        assert_eq!(bary2.parent_id, 0);

        let bary9 = snap.bodies.iter().find(|b| b.body_id == 9).expect("bary 9");
        assert_eq!(bary9.parent_type, "Star");
        assert_eq!(bary9.parent_id, 1);

        let bary41 = snap.bodies.iter().find(|b| b.body_id == 41).expect("bary 41");
        assert_eq!(bary41.parent_type, "Star");
        assert_eq!(bary41.parent_id, 4);

        let bary58 = snap.bodies.iter().find(|b| b.body_id == 58).expect("bary 58");
        assert_eq!(bary58.parent_type, "Planet");
        assert_eq!(bary58.parent_id, 54);
    }

    #[test]
    fn persists_user_profile_preferences_and_pinned_commodities() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        initialize_schema_and_seed(&conn).expect("schema and seed");

        let snap0 = load_system_snapshot(&conn, None).expect("initial snapshot");
        assert_eq!(snap0.active_profile.user_id, "local:default");
        assert_eq!(snap0.active_profile.ship_cargo_capacity, 720);

        let updated = update_user_profile(
            &conn,
            None,
            UserProfilePatch {
                cmdr_name: Some("Dylan Duval".to_string()),
                handle: Some(Some("@Dylan_D".to_string())),
                squadron_title: Some(Some("Director // YKE Technologies".to_string())),
                timezone: Some(Some("EST".to_string())),
                bio: Some("California Nebula salvage lead & HIP 88323 architect.".to_string()),
                avatar_data_url: Some(Some("data:image/png;base64,iVBORw0KGgo=".to_string())),
                ship_cargo_capacity: Some(1232),
                default_pad_size: Some("L".to_string()),
                default_sourcing_ly: Some(80),
                home_carrier_market_id: Some(Some(3715220224)),
                pinned_commodities: Some(vec![
                    "$CMMComposite_name;".to_string(),
                    "Steel".to_string(),
                    "steel".to_string(),
                ]),
            },
        )
        .expect("update profile");

        assert_eq!(updated.cmdr_name, "Dylan Duval");
        assert_eq!(updated.handle.as_deref(), Some("dylan_d"));
        assert_eq!(
            updated.squadron_title.as_deref(),
            Some("Director // YKE Technologies")
        );
        assert!(updated.bio.contains("HIP 88323"));
        assert!(updated.avatar_data_url.is_some());
        assert_eq!(updated.ship_cargo_capacity, 1232);
        assert_eq!(updated.default_sourcing_ly, 80);
        assert_eq!(updated.home_carrier_market_id, Some(3715220224));
        assert_eq!(
            updated.pinned_commodities,
            vec!["cmmcomposite".to_string(), "steel".to_string()]
        );
    }

    #[test]
    fn tracks_surface_poi_sightings_and_multi_day_persistence() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        initialize_schema_and_seed(&conn).expect("schema and seed");

        record_surface_poi(
            &conn,
            23,
            "Irregular Markers [Threat 1]",
            "human_poi",
            Some(12.5),
            Some(-45.25),
            "2026-12-13T22:00:00Z",
        )
        .unwrap();
        // Same day second sighting increments sightings_count but keeps distinct_days = 1
        record_surface_poi(
            &conn,
            23,
            "Irregular Markers [Threat 1]",
            "human_poi",
            None,
            None,
            "2026-12-13T23:30:00Z",
        )
        .unwrap();
        // Next calendar day sighting proves persistence across days -> distinct_days = 2
        record_surface_poi(
            &conn,
            23,
            "Irregular Markers [Threat 1]",
            "human_poi",
            None,
            None,
            "2026-12-14T11:00:00Z",
        )
        .unwrap();

        let pois = load_surface_pois(&conn).unwrap();
        assert_eq!(pois.len(), 1);
        assert_eq!(pois[0].body_id, 23);
        assert_eq!(pois[0].sightings_count, 3);
        assert_eq!(pois[0].distinct_days, 2);
        assert_eq!(pois[0].latitude_deg, Some(12.5));
        assert_eq!(pois[0].longitude_deg, Some(-45.25));
    }

    #[test]
    fn merges_local_profile_into_approved_discord_without_duplicates() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        initialize_schema_and_seed(&conn).expect("schema and seed");
        let pilot = load_pilot_state(&conn).unwrap();

        // Establish local architect profile customizations
        update_user_profile(
            &conn,
            None,
            UserProfilePatch {
                cmdr_name: Some("Dylan Duval".to_string()),
                handle: Some(Some("@dylan_duval".to_string())),
                squadron_title: Some(Some("Director // YKE Technologies".to_string())),
                timezone: Some(Some("EST".to_string())),
                bio: Some("HIP 88323 System Architect".to_string()),
                avatar_data_url: None,
                ship_cargo_capacity: Some(1232),
                default_pad_size: Some("L".to_string()),
                default_sourcing_ly: Some(75),
                home_carrier_market_id: None,
                pinned_commodities: Some(vec!["steel".to_string()]),
            },
        )
        .unwrap();

        // Unapproved pending Discord session must NOT hijack the local Architect profile
        let pending = crate::auth::discord_ytec::YtecSession {
            supabase_url: "https://example.supabase.co".to_string(),
            anon_key: "anon".to_string(),
            access_token: "tok".to_string(),
            refresh_token: None,
            user_id: "3102323f-3246-474a-a44c-a0c45e704f80".to_string(),
            discord_handle: Some("Dylan".to_string()),
            cmdr_name: Some("Dylan Duval".to_string()),
            role: "pending".to_string(),
            approved: false,
        };
        let still_local = resolve_active_profile(&conn, Some(&pending), &pilot).unwrap();
        assert_eq!(still_local.user_id, "local:default");
        assert_eq!(still_local.role, "architect");
        assert_eq!(load_roster_profiles(&conn).unwrap().len(), 1);

        // Once approved on Supabase as Architect, local:default merges cleanly into Discord UUID
        let approved_sess = crate::auth::discord_ytec::YtecSession {
            role: "architect".to_string(),
            approved: true,
            ..pending
        };
        let merged = resolve_active_profile(&conn, Some(&approved_sess), &pilot).unwrap();
        assert_eq!(merged.user_id, "3102323f-3246-474a-a44c-a0c45e704f80");
        assert_eq!(merged.role, "architect");
        assert!(merged.approved);
        assert_eq!(merged.ship_cargo_capacity, 1232);
        assert_eq!(merged.timezone.as_deref(), Some("EST"));
        assert_eq!(merged.bio, "HIP 88323 System Architect");
        assert_eq!(merged.pinned_commodities, vec!["steel".to_string()]);

        // Exactly ONE Dylan Duval remains in the Roster
        let roster = load_roster_profiles(&conn).unwrap();
        assert_eq!(roster.len(), 1);
        assert_eq!(roster[0].user_id, "3102323f-3246-474a-a44c-a0c45e704f80");
    }

    #[test]
    fn ai_core_prefs_are_account_scoped_default_off_and_migrate_from_local() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        initialize_schema_and_seed(&conn).expect("schema and seed");

        // Fresh accounts always default OFF
        let p_local = load_account_ai_core_prefs(&conn, "local:default");
        let p_other = load_account_ai_core_prefs(&conn, "discord-user-2");
        assert!(!p_local.enabled);
        assert_eq!(p_local.compute_mode, "cpu");
        assert!(!p_other.enabled);

        // Enabling for account A does NOT enable for account B
        let saved_a =
            save_account_ai_core_enabled(&conn, "discord-user-1", true, Some("vulkan")).unwrap();
        assert!(saved_a.enabled);
        assert_eq!(saved_a.compute_mode, "vulkan");

        let check_b = load_account_ai_core_prefs(&conn, "discord-user-2");
        assert!(!check_b.enabled);
        assert_eq!(check_b.compute_mode, "cpu");

        // Enabling locally and migrating to first-time Discord account preserves settings
        save_account_ai_core_enabled(&conn, "local:default", true, Some("cpu")).unwrap();
        let sha = "a".repeat(64);
        save_account_ai_core_shas(&conn, "local:default", &sha, &sha).unwrap();
        migrate_account_ai_core_prefs(&conn, "local:default", "discord-user-new");

        let migrated = load_account_ai_core_prefs(&conn, "discord-user-new");
        assert!(migrated.enabled);
        assert_eq!(migrated.pinned_model_sha256.as_deref(), Some(sha.as_str()));

        // Existing account preferences are never overwritten by migration
        migrate_account_ai_core_prefs(&conn, "local:default", "discord-user-1");
        assert_eq!(
            load_account_ai_core_prefs(&conn, "discord-user-1").compute_mode,
            "vulkan"
        );
    }

    #[test]
    fn seeds_ytec_squadron_and_overseen_factions_with_primary_guard_and_territory_tags() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        initialize_schema_and_seed(&conn).expect("schema and seed");

        let sq = load_squadron_profile(&conn).expect("default squadron");
        assert_eq!(sq.id, "ytec");
        assert_eq!(sq.tag, "YTEC");
        assert_eq!(sq.home_system_name, "HIP 88323");

        let facs = load_squadron_factions(&conn, &sq.id).expect("default factions");
        assert_eq!(facs.len(), 2);
        assert_eq!(facs[0].faction_name, "YKE Technologies");
        assert_eq!(facs[0].role, "primary");
        assert_eq!(facs[1].faction_name, "Xenological Protection Agency");
        assert_eq!(facs[1].role, "secondary");

        // Primary minor faction cannot be deleted
        assert!(delete_squadron_faction(&conn, "ytec-primary").is_err());

        // Adding a 3rd allied minor faction works and orders cleanly after primary/secondary
        upsert_squadron_faction(
            &conn,
            &SquadronFaction {
                id: "ytec-ally-1".to_string(),
                squadron_id: "ytec".to_string(),
                faction_name: "HIP 69738 Independent Union".to_string(),
                role: "allied".to_string(),
                accent_hex: "#D99B38".to_string(),
                notes: "Neighboring patronage buffer".to_string(),
                is_active: true,
                sort_order: 2,
                updated_at: "2026-12-27T00:00:00Z".to_string(),
            },
        )
        .expect("insert allied faction");
        let updated = load_squadron_factions(&conn, "ytec").expect("reload factions");
        assert_eq!(updated.len(), 3);
        assert_eq!(updated[2].role, "allied");

        // Multi-faction territory persistence retains overseen_faction & overseen_role
        replace_ytec_territory(
            &conn,
            &[YtecTerritorySystem {
                system_address: 99988536,
                name: "HIP 88536".to_string(),
                x: -250.0,
                y: 140.0,
                z: 48.0,
                population: 50000,
                controlling_faction: "Xenological Protection Agency".to_string(),
                ytec_controlling: true,
                ytec_influence: 0.72,
                active_state: "Expansion".to_string(),
                conflict_state: String::new(),
                overseen_faction: "Xenological Protection Agency".to_string(),
                overseen_role: "secondary".to_string(),
                updated_at: "2026-12-27T00:00:00Z".to_string(),
            }],
        )
        .expect("save multi-faction territory");
        let loaded = load_ytec_territory(&conn).expect("load territory");
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].overseen_faction, "Xenological Protection Agency");
        assert_eq!(loaded[0].overseen_role, "secondary");

        // Deleting non-primary faction succeeds
        delete_squadron_faction(&conn, "ytec-ally-1").expect("delete allied");
        assert_eq!(load_squadron_factions(&conn, "ytec").unwrap().len(), 2);
    }
}
