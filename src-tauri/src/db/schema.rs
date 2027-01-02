//! SQLite schema initialization, idempotent column upgrades, and baseline seeds.

use super::*;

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

        CREATE TABLE IF NOT EXISTS comms_outbox (
            message_id TEXT PRIMARY KEY,
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS comms_reactions (
            message_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            cmdr_name TEXT NOT NULL DEFAULT 'Commander',
            reaction_key TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (message_id, user_id, reaction_key)
        );
        CREATE INDEX IF NOT EXISTS idx_comms_reactions_msg
            ON comms_reactions (message_id);

        CREATE TABLE IF NOT EXISTS squadron_activity_totals (
            user_id TEXT NOT NULL,
            window_key TEXT NOT NULL,
            cmdr_name TEXT NOT NULL,
            colony_tons INTEGER NOT NULL DEFAULT 0,
            colony_deliveries INTEGER NOT NULL DEFAULT 0,
            colony_built_slots INTEGER NOT NULL DEFAULT 0,
            mining_refined_tons INTEGER NOT NULL DEFAULT 0,
            mining_raw_collected INTEGER NOT NULL DEFAULT 0,
            mining_cores_cracked INTEGER NOT NULL DEFAULT 0,
            missions_active INTEGER NOT NULL DEFAULT 0,
            missions_completed INTEGER NOT NULL DEFAULT 0,
            missions_failed INTEGER NOT NULL DEFAULT 0,
            missions_abandoned INTEGER NOT NULL DEFAULT 0,
            missions_reward_credits INTEGER NOT NULL DEFAULT 0,
            missions_donated_credits INTEGER NOT NULL DEFAULT 0,
            trade_bought_tons INTEGER NOT NULL DEFAULT 0,
            trade_sold_tons INTEGER NOT NULL DEFAULT 0,
            trade_realized_pnl_credits INTEGER NOT NULL DEFAULT 0,
            last_activity_at TEXT,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (user_id, window_key)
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

        CREATE TABLE IF NOT EXISTS wiki_articles (
            slug TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            tier TEXT NOT NULL DEFAULT 'lore',
            summary TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL,
            tags_json TEXT NOT NULL DEFAULT '[]',
            contributors_json TEXT NOT NULL DEFAULT '[]',
            references_json TEXT NOT NULL DEFAULT '[]',
            source_url TEXT NOT NULL,
            license TEXT NOT NULL DEFAULT 'CC BY-SA 3.0',
            word_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_wiki_articles_cat
            ON wiki_articles (category, title);

        CREATE TABLE IF NOT EXISTS wiki_links (
            from_slug TEXT NOT NULL,
            to_slug TEXT NOT NULL,
            PRIMARY KEY (from_slug, to_slug)
        );
        CREATE INDEX IF NOT EXISTS idx_wiki_links_to
            ON wiki_links (to_slug);

        CREATE TABLE IF NOT EXISTS lore_media_cache (
            target_key TEXT PRIMARY KEY,
            media_url TEXT NOT NULL,
            storage_path TEXT NOT NULL DEFAULT '',
            caption TEXT NOT NULL DEFAULT '',
            credit TEXT NOT NULL DEFAULT '',
            uploaded_by TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS text_highlights (
            id TEXT PRIMARY KEY,
            scope TEXT NOT NULL DEFAULT 'local' CHECK (scope IN ('local', 'global')),
            owner_user_id TEXT NOT NULL DEFAULT 'local:default',
            owner_cmdr TEXT NOT NULL DEFAULT 'Commander',
            category TEXT NOT NULL DEFAULT 'lore',
            nav_view TEXT NOT NULL DEFAULT 'codex',
            doc_key TEXT NOT NULL,
            doc_title TEXT NOT NULL DEFAULT '',
            exact_text TEXT NOT NULL,
            prefix TEXT NOT NULL DEFAULT '',
            suffix TEXT NOT NULL DEFAULT '',
            block_index INTEGER,
            color_key TEXT NOT NULL DEFAULT 'amber' CHECK (color_key IN ('amber', 'blue', 'emerald', 'crimson')),
            note TEXT NOT NULL DEFAULT '',
            tags_json TEXT NOT NULL DEFAULT '[]',
            synced INTEGER NOT NULL DEFAULT 0,
            deleted_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_text_highlights_doc
            ON text_highlights (doc_key, scope, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_text_highlights_owner
            ON text_highlights (owner_user_id, scope, updated_at DESC);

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
