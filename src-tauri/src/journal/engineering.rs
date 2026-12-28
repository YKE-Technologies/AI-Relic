//! Plan 47: Engineering Bench (journal side).
//!
//! Parses 'EngineerProgress' (full list or single-engineer form), 'EngineerCraft' and
//! 'Synthesis' into the engineering tables.
//!
//! The backfill replays every journal on disk and writes engineering tables and the
//! engineering backfill flag only. It never touches journal_cursor, pilot_state, finance,
//! materials, or Plan 43's hangar tables (which the bench only reads).

use crate::db;
use rusqlite::Connection;
use serde_json::Value;
use std::fs;
use std::path::Path;

pub fn is_engineering_event(name: &str) -> bool {
    matches!(name, "EngineerProgress" | "EngineerCraft" | "Synthesis")
}

/// Live ingest hook. Returns true when a row was inserted or changed.
pub fn handle_event(conn: &Connection, event_name: &str, ev: &Value, ts: &str) -> Result<bool, String> {
    if !is_engineering_event(event_name) {
        return Ok(false);
    }
    db::ensure_engineering_schema(conn)?;
    match event_name {
        "EngineerProgress" => db::record_engineer_progress(conn, ev, ts),
        "EngineerCraft" => db::record_engineering_craft(conn, ev, ts),
        "Synthesis" => db::record_synthesis(conn, ev, ts),
        _ => Ok(false),
    }
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Rebuilds engineering history from every journal on disk.
/// Returns the number of craft rolls plus synthesis rows stored.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    db::ensure_engineering_schema(conn)?;
    if dir.exists() {
        db::reset_engineering_history(conn)?;
        let mut files: Vec<String> = fs::read_dir(dir)
            .map_err(|e| format!("read journal dir: {e}"))?
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| is_journal_log(n))
            .collect();
        files.sort();
        for name in files {
            let Ok(file) = fs::File::open(dir.join(&name)) else {
                continue;
            };
            let tx = conn
                .unchecked_transaction()
                .map_err(|e| format!("begin engineering backfill tx: {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_engineering_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                                if !ts.is_empty() {
                                    handle_event(&tx, ev_name, &ev, ts)?;
                                }
                            }
                        }
                    }
                }
                line.clear();
            }
            tx.commit().map_err(|e| format!("commit engineering backfill tx: {e}"))?;
        }
    }
    db::set_setting_bool(conn, db::ENGINEERING_BACKFILL_KEY, true)?;
    let count: i64 = conn
        .query_row(
            "SELECT (SELECT COUNT(*) FROM engineering_crafts) + (SELECT COUNT(*) FROM synthesis_log)",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    Ok(count.max(0) as usize)
}

pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, db::ENGINEERING_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    if !dir.exists() {
        return Ok(0);
    }
    backfill_history(conn, dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;
    use crate::journal::parser::ingest_directory;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        db::ensure_engineering_schema(&conn).unwrap();
        db::set_setting_bool(&conn, db::ENGINEERING_BACKFILL_KEY, true).unwrap();
        conn
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("relic_engineering_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn feed(conn: &Connection, line: &str) {
        let ev: Value = serde_json::from_str(line).unwrap();
        let name = ev.get("event").and_then(Value::as_str).unwrap().to_string();
        let ts = ev.get("timestamp").and_then(Value::as_str).unwrap().to_string();
        handle_event(conn, &name, &ev, &ts).unwrap();
    }

    const PROGRESS_LIST: &str = r#"{ "timestamp":"2026-12-12T08:19:19Z", "event":"EngineerProgress", "Engineers":[ { "Engineer":"Lei Cheung", "EngineerID":300120, "Progress":"Unlocked", "RankProgress":0, "Rank":5 }, { "Engineer":"Elvira Martuuk", "EngineerID":300160, "Progress":"Unlocked", "RankProgress":41, "Rank":3 }, { "Engineer":"The Sarge", "EngineerID":300040, "Progress":"Invited" }, { "Engineer":"Kit Fowler", "EngineerID":400004, "Progress":"Known" } ] }"#;
    const PROGRESS_SINGLE: &str = r#"{ "timestamp":"2026-12-20T08:19:19Z", "event":"EngineerProgress", "Engineer":"Elvira Martuuk", "EngineerID":300160, "Progress":"Unlocked", "RankProgress":10, "Rank":4 }"#;
    const CRAFT_G1: &str = r#"{ "timestamp":"2026-12-27T18:49:06Z", "event":"EngineerCraft", "Slot":"Slot02_Size7", "Module":"int_shieldgenerator_size7_class3_fast", "Ingredients":[ { "Name":"phosphorus", "Count":1 } ], "Engineer":"Lei Cheung", "EngineerID":300120, "BlueprintID":128673835, "BlueprintName":"ShieldGenerator_Reinforced", "Level":1, "Quality":1.000000, "Modifiers":[ { "Label":"ShieldGenStrength", "Value":102.599991, "OriginalValue":90.000000, "LessIsGood":0 }, { "Label":"EnergyPerRegen", "Value":0.624000, "OriginalValue":0.600000, "LessIsGood":1 } ] }"#;
    const CRAFT_G2: &str = r#"{ "timestamp":"2026-12-27T18:49:15Z", "event":"EngineerCraft", "Slot":"Slot02_Size7", "Module":"int_shieldgenerator_size7_class3_fast", "Ingredients":[ { "Name":"phosphorus", "Count":1 }, { "Name":"conductivecomponents", "Name_Localised":"Conductive Components", "Count":1 } ], "Engineer":"Lei Cheung", "EngineerID":300120, "BlueprintID":128673836, "BlueprintName":"ShieldGenerator_Reinforced", "Level":2, "Quality":1.000000, "Modifiers":[ { "Label":"ShieldGenStrength", "Value":108.000008, "OriginalValue":90.000000, "LessIsGood":0 }, { "Label":"WeaponMode", "ValueStr":"Burst", "LessIsGood":0 } ] }"#;
    const SYNTH: &str = r#"{ "timestamp":"2026-12-21T16:34:41Z", "event":"Synthesis", "Name":"Limpet Basic", "Materials":[ { "Name":"iron", "Count":10 }, { "Name":"nickel", "Count":10 } ] }"#;

    #[test]
    fn engineer_progress_handles_list_and_single_forms() {
        let conn = test_conn();
        feed(&conn, PROGRESS_LIST);
        let rows = db::list_engineer_progress(&conn).unwrap();
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[0].engineer, "Lei Cheung");
        assert_eq!(rows[0].rank, Some(5));
        assert_eq!(rows[3].progress.as_deref(), Some("Known"));

        // Single-engineer update raises Martuuk to rank 4.
        feed(&conn, PROGRESS_SINGLE);
        feed(&conn, PROGRESS_SINGLE);
        let rows = db::list_engineer_progress(&conn).unwrap();
        assert_eq!(rows.len(), 4);
        let martuuk = rows.iter().find(|r| r.engineer_id == 300160).unwrap();
        assert_eq!(martuuk.rank, Some(4));
        assert_eq!(martuuk.rank_progress, Some(10));

        // An older list replayed later does not roll the newer single update back.
        feed(&conn, PROGRESS_LIST);
        let rows = db::list_engineer_progress(&conn).unwrap();
        let martuuk = rows.iter().find(|r| r.engineer_id == 300160).unwrap();
        assert_eq!(martuuk.rank, Some(4));
    }

    #[test]
    fn crafts_keep_before_after_modifiers_and_replays_do_not_duplicate() {
        let conn = test_conn();
        for l in [CRAFT_G1, CRAFT_G2, SYNTH, CRAFT_G1, CRAFT_G2, SYNTH] {
            feed(&conn, l);
        }
        let h = db::engineering_history(&conn).unwrap();
        assert_eq!(h.crafts.len(), 2);
        assert_eq!(h.synthesis.len(), 1);

        // Newest first.
        let g2 = &h.crafts[0];
        assert_eq!(g2.engineer.as_deref(), Some("Lei Cheung"));
        assert_eq!(g2.blueprint_name, "ShieldGenerator_Reinforced");
        assert_eq!(g2.level, Some(2));
        assert_eq!(g2.ingredients.len(), 2);
        assert_eq!(g2.ingredients[1].name_localised.as_deref(), Some("Conductive Components"));
        let strength = g2.modifiers.iter().find(|m| m.label == "ShieldGenStrength").unwrap();
        assert_eq!(strength.original_value.as_ref().and_then(Value::as_f64), Some(90.0));
        assert_eq!(strength.value.as_ref().and_then(Value::as_f64), Some(108.000008));
        let mode = g2.modifiers.iter().find(|m| m.label == "WeaponMode").unwrap();
        assert_eq!(mode.value_str.as_deref(), Some("Burst"));

        let g1 = &h.crafts[1];
        let energy = g1.modifiers.iter().find(|m| m.label == "EnergyPerRegen").unwrap();
        assert_eq!(energy.less_is_good, Some(true));

        let s = &h.synthesis[0];
        assert_eq!(s.name, "Limpet Basic");
        assert_eq!(s.materials.len(), 2);
        assert_eq!(s.materials[0].count, Some(10));
    }

    #[test]
    fn engineered_modules_are_read_from_hangar_tables() {
        let conn = test_conn();
        conn.execute(
            "INSERT INTO hangar_ships (ship_id, ship_type, ship_name, location_system, location_station, state, modules_json, updated_at)
             VALUES (167, 'panthermkii', 'The Harbinger', 'HIP 88323', 'YTEC', 'current', ?1, '2026-12-27T12:01:00Z')",
            [r#"[ { "Slot":"PowerPlant", "Item":"int_powerplant_size8_class5", "Engineering":{ "Engineer":"Hera Tani", "BlueprintName":"PowerPlant_Armoured", "Level":4, "Quality":0.5, "ExperimentalEffect":"special_powerplant_cooled", "ExperimentalEffect_Localised":"Thermal Spread", "Modifiers":[ { "Label":"Mass", "Value":80.0, "OriginalValue":64.0, "LessIsGood":1 } ] } }, { "Slot":"MainEngines", "Item":"int_engine_size8_class5" } ]"#],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO hangar_stored_modules (storage_key, storage_slot, item, item_localised, star_system, station_name, market_id, engineering_json, level, quality, updated_at)
             VALUES ('slot:134', 134, 'hpt_atdumbfiremissile_fixed_medium', 'AX Missile Rack', 'HIP 88323', 'YTEC', 3715220224, ?1, 5, 0.8, '2026-12-28T07:53:07Z')",
            [r#"{ "blueprintName":"Weapon_HighCapacity", "level":5, "quality":0.8 }"#],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO hangar_stored_modules (storage_key, storage_slot, item, item_localised, star_system, updated_at)
             VALUES ('slot:61', 61, 'int_cargorack_size3_class1', 'Cargo Rack', 'Mech', '2026-12-28T07:53:07Z')",
            [],
        )
        .unwrap();

        let e = db::engineered_modules(&conn).unwrap();
        assert_eq!(e.fitted_count, 1);
        assert_eq!(e.stored_count, 1);
        let pp = &e.modules[0];
        assert_eq!(pp.source, "fitted");
        assert_eq!(pp.experimental_effect.as_deref(), Some("Thermal Spread"));
        assert_eq!(pp.modifiers.len(), 1);
        assert!(pp.location_label.contains("The Harbinger"));
        let ax = &e.modules[1];
        assert_eq!(ax.item_localised.as_deref(), Some("AX Missile Rack"));
        assert_eq!(ax.blueprint_name.as_deref(), Some("Weapon_HighCapacity"));
        assert_eq!(ax.level, Some(5));
        assert_eq!(ax.location_station.as_deref(), Some("YTEC"));
        assert_eq!(ax.location_system.as_deref(), Some("HIP 88323"));
    }

    #[test]
    fn backfill_reproduces_live_rows_and_leaves_cursor_untouched() {
        let dir = temp_dir("backfill");
        let lines = [PROGRESS_LIST, SYNTH, PROGRESS_SINGLE, CRAFT_G1, CRAFT_G2];
        fs::write(
            dir.join("Journal.2026-12-12T081919.01.log"),
            lines.join("\n") + "\n",
        )
        .unwrap();

        let live = test_conn();
        ingest_directory(&live, &dir).unwrap();
        assert_eq!(count(&live, "SELECT COUNT(*) FROM engineering_crafts"), 2);
        assert_eq!(count(&live, "SELECT COUNT(*) FROM synthesis_log"), 1);
        assert_eq!(count(&live, "SELECT COUNT(*) FROM engineer_progress"), 4);
        let cursor_before = count(&live, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor");
        let hangar_before = count(&live, "SELECT COUNT(*) FROM hangar_ships");

        let rebuilt = backfill_history(&live, &dir).unwrap();
        assert_eq!(rebuilt, 3);
        backfill_history(&live, &dir).unwrap();
        assert_eq!(count(&live, "SELECT COUNT(*) FROM engineering_crafts"), 2);
        assert_eq!(count(&live, "SELECT COUNT(*) FROM synthesis_log"), 1);
        assert_eq!(count(&live, "SELECT COUNT(*) FROM engineer_progress"), 4);
        assert_eq!(
            count(&live, "SELECT COALESCE(SUM(byte_offset), 0) FROM journal_cursor"),
            cursor_before
        );
        assert_eq!(count(&live, "SELECT COUNT(*) FROM hangar_ships"), hangar_before);

        // Cursor reset replay through live ingest stays idempotent.
        live.execute("DELETE FROM journal_cursor", []).unwrap();
        ingest_directory(&live, &dir).unwrap();
        assert_eq!(count(&live, "SELECT COUNT(*) FROM engineering_crafts"), 2);
        assert_eq!(count(&live, "SELECT COUNT(*) FROM synthesis_log"), 1);
        let rows = db::list_engineer_progress(&live).unwrap();
        let martuuk = rows.iter().find(|r| r.engineer_id == 300160).unwrap();
        assert_eq!(martuuk.rank, Some(4));
        let _ = fs::remove_dir_all(&dir);
    }
}
