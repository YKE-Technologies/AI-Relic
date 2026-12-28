//! Plan 60: Journal event capture for hired NPC crew wages, crew status
//! (`NpcCrewPaidWage`, `CrewAssign`, `CrewFire`), Odyssey on-foot suit loadouts
//! (`SuitLoadout`, `SwitchSuitLoadout`), and `Backpack` snapshots.

use crate::db::{self, BackpackItemRow, SuitLoadoutModule};
use rusqlite::Connection;
use serde_json::Value;

pub fn is_on_foot_crew_event(event_name: &str) -> bool {
    matches!(
        event_name,
        "NpcCrewPaidWage"
            | "CrewAssign"
            | "CrewFire"
            | "SuitLoadout"
            | "SwitchSuitLoadout"
            | "Backpack"
    )
}

pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    if !is_on_foot_crew_event(event_name) {
        return Ok(false);
    }
    db::ensure_on_foot_crew_schema(conn)?;

    let event_ts = ev
        .get("timestamp")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(ts);

    match event_name {
        "NpcCrewPaidWage" => handle_npc_crew_paid_wage(conn, ev, event_ts),
        "CrewAssign" => handle_crew_assign(conn, ev, event_ts),
        "CrewFire" => handle_crew_fire(conn, ev, event_ts),
        "SuitLoadout" | "SwitchSuitLoadout" => handle_suit_loadout(conn, event_name, ev, event_ts),
        "Backpack" => handle_backpack(conn, ev, event_ts),
        _ => Ok(false),
    }
}

fn handle_npc_crew_paid_wage(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(crew_id) = ev.get("NpcCrewId").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let name = ev
        .get("NpcCrewName")
        .and_then(Value::as_str)
        .unwrap_or("");
    let amount = ev.get("Amount").and_then(Value::as_i64).unwrap_or(0);
    db::record_npc_crew_wage(conn, crew_id, name, amount, ts)
}

fn handle_crew_assign(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(crew_id) = ev.get("CrewID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let name = ev.get("Name").and_then(Value::as_str).unwrap_or("");
    let role = ev.get("Role").and_then(Value::as_str);
    db::record_npc_crew_assign(conn, crew_id, name, role, ts)
}

fn handle_crew_fire(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(crew_id) = ev.get("CrewID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let name = ev.get("Name").and_then(Value::as_str).unwrap_or("");
    db::record_npc_crew_fire(conn, crew_id, name, ts)
}

fn handle_suit_loadout(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    let Some(loadout_id) = ev.get("LoadoutID").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let loadout_name = ev
        .get("LoadoutName")
        .and_then(Value::as_str)
        .unwrap_or("");
    let suit_id = ev.get("SuitID").and_then(Value::as_i64).unwrap_or(0);
    let suit_name = ev.get("SuitName").and_then(Value::as_str).unwrap_or("");
    let suit_name_localised = ev.get("SuitName_Localised").and_then(Value::as_str);

    let suit_mods: Vec<String> = ev
        .get("SuitMods")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();

    let modules: Vec<SuitLoadoutModule> = ev
        .get("Modules")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|m| {
                    let slot_name = m.get("SlotName").and_then(Value::as_str)?.trim().to_string();
                    let module_name = m
                        .get("ModuleName")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    let module_name_localised = m
                        .get("ModuleName_Localised")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    let display_name = db::resolve_localised_display_name(
                        &module_name,
                        module_name_localised.as_deref(),
                    );
                    let weapon_mods = m
                        .get("WeaponMods")
                        .and_then(Value::as_array)
                        .map(|mods| {
                            mods.iter()
                                .filter_map(Value::as_str)
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .map(String::from)
                                .collect()
                        })
                        .unwrap_or_default();
                    Some(SuitLoadoutModule {
                        slot_name,
                        suit_module_id: m.get("SuitModuleID").and_then(Value::as_i64),
                        module_name,
                        module_name_localised,
                        display_name,
                        class: m.get("Class").and_then(Value::as_i64),
                        weapon_mods,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    db::upsert_suit_loadout(
        conn,
        loadout_id,
        loadout_name,
        suit_id,
        suit_name,
        suit_name_localised,
        &suit_mods,
        &modules,
        event_name,
        ts,
    )
}

fn parse_backpack_list(ev: &Value, key: &str) -> Vec<BackpackItemRow> {
    ev.get(key)
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let name = item.get("Name").and_then(Value::as_str)?.trim().to_string();
                    let name_localised = item
                        .get("Name_Localised")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    let display_name =
                        db::resolve_localised_display_name(&name, name_localised.as_deref());
                    let owner_id = item.get("OwnerID").and_then(Value::as_i64);
                    let count = item.get("Count").and_then(Value::as_i64).unwrap_or(0);
                    Some(BackpackItemRow {
                        name,
                        name_localised,
                        display_name,
                        owner_id,
                        count,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn handle_backpack(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let items = parse_backpack_list(ev, "Items");
    let components = parse_backpack_list(ev, "Components");
    let consumables = parse_backpack_list(ev, "Consumables");
    let data = parse_backpack_list(ev, "Data");
    db::upsert_backpack_snapshot(conn, ts, &items, &components, &consumables, &data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use serde_json::json;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );",
        )
        .expect("app_settings");
        db::ensure_on_foot_crew_schema(&conn).expect("schema");
        conn
    }

    #[test]
    fn zero_amount_wages_are_counted_separately_and_not_added_to_paid_totals() {
        let conn = test_conn();
        let zero_ev = json!({
            "timestamp": "2026-12-13T07:08:58Z",
            "event": "NpcCrewPaidWage",
            "NpcCrewName": "Carly Holloway",
            "NpcCrewId": 167647169_i64,
            "Amount": 0
        });
        let paid_ev = json!({
            "timestamp": "2026-12-14T14:02:10Z",
            "event": "NpcCrewPaidWage",
            "NpcCrewName": "Carly Holloway",
            "NpcCrewId": 167647169_i64,
            "Amount": 148285
        });

        assert!(handle_event(&conn, "NpcCrewPaidWage", &zero_ev, "2026-12-13T07:08:58Z").unwrap());
        assert!(handle_event(&conn, "NpcCrewPaidWage", &paid_ev, "2026-12-14T14:02:10Z").unwrap());

        let ledger = db::load_on_foot_crew_ledger(&conn).unwrap();
        assert_eq!(ledger.crew.len(), 1);
        let carly = &ledger.crew[0];
        assert_eq!(carly.crew_id, 167647169);
        assert_eq!(carly.name, "Carly Holloway");
        assert_eq!(carly.wages_paid_total, 148_285);
        assert_eq!(carly.wage_payment_count, 1);
        assert_eq!(carly.wage_event_count, 2);
        assert_eq!(carly.last_wage_at.as_deref(), Some("2026-12-14T14:02:10Z"));
        assert_eq!(ledger.total_wages_paid, 148_285);
    }

    #[test]
    fn crew_assign_and_crew_fire_update_role_and_fired_status() {
        let conn = test_conn();
        let assign_ev = json!({
            "timestamp": "2026-12-15T10:00:00Z",
            "event": "CrewAssign",
            "Name": "Carly Holloway",
            "CrewID": 167647169_i64,
            "Role": "Active"
        });
        let wage_ev = json!({
            "timestamp": "2026-12-20T12:00:00Z",
            "event": "NpcCrewPaidWage",
            "NpcCrewName": "Judith Mayer",
            "NpcCrewId": 171937664_i64,
            "Amount": 50000
        });
        let fire_ev = json!({
            "timestamp": "2026-12-27T14:21:13Z",
            "event": "CrewFire",
            "Name": "Judith Mayer",
            "CrewID": 171937664_i64
        });

        handle_event(&conn, "CrewAssign", &assign_ev, "2026-12-15T10:00:00Z").unwrap();
        handle_event(&conn, "NpcCrewPaidWage", &wage_ev, "2026-12-20T12:00:00Z").unwrap();
        handle_event(&conn, "CrewFire", &fire_ev, "2026-12-27T14:21:13Z").unwrap();

        let ledger = db::load_on_foot_crew_ledger(&conn).unwrap();
        let carly = ledger.crew.iter().find(|c| c.crew_id == 167647169).unwrap();
        assert_eq!(carly.status, "active");
        assert_eq!(carly.role.as_deref(), Some("Active"));
        assert!(carly.fired_at.is_none());

        let judith = ledger.crew.iter().find(|c| c.crew_id == 171937664).unwrap();
        assert_eq!(judith.status, "fired");
        assert_eq!(judith.fired_at.as_deref(), Some("2026-12-27T14:21:13Z"));
        assert_eq!(judith.wages_paid_total, 50_000);
    }

    #[test]
    fn suit_loadouts_resolve_unresolved_dollar_tokens_and_track_current() {
        let conn = test_conn();
        let suit_ev = json!({
            "timestamp": "2026-12-18T10:00:00Z",
            "event": "SuitLoadout",
            "SuitID": 1728315100075429_i64,
            "SuitName": "explorationsuit_class1",
            "SuitName_Localised": "$ExplorationSuit_Class1_Name;",
            "SuitMods": ["suit_improvedjumpassist"],
            "LoadoutID": 4293000001_i64,
            "LoadoutName": "Imhotep",
            "Modules": [
                {
                    "SlotName": "SecondaryWeapon",
                    "SuitModuleID": 1755433095258949_i64,
                    "ModuleName": "wpn_s_pistol_laser_sauto",
                    "ModuleName_Localised": "TK Zenith",
                    "Class": 3,
                    "WeaponMods": []
                }
            ]
        });
        let switch_ev = json!({
            "timestamp": "2026-12-19T12:00:00Z",
            "event": "SwitchSuitLoadout",
            "SuitID": 1728315100075430_i64,
            "SuitName": "tacticalsuit_class3",
            "SuitName_Localised": "Dominator Suit",
            "SuitMods": [],
            "LoadoutID": 4293000002_i64,
            "LoadoutName": "PACIS LATOR",
            "Modules": [
                {
                    "SlotName": "PrimaryWeapon1",
                    "SuitModuleID": 1755433095258950_i64,
                    "ModuleName": "wpn_m_assaultrifle_laser_fauto",
                    "ModuleName_Localised": "TK Aphelion",
                    "Class": 3,
                    "WeaponMods": ["weapon_suppression_pressurised", "weapon_backpackreloading"]
                }
            ]
        });

        handle_event(&conn, "SuitLoadout", &suit_ev, "2026-12-18T10:00:00Z").unwrap();
        handle_event(&conn, "SwitchSuitLoadout", &switch_ev, "2026-12-19T12:00:00Z").unwrap();

        let ledger = db::load_on_foot_crew_ledger(&conn).unwrap();
        assert_eq!(ledger.current_suit_loadout_id, Some(4293000002));
        assert_eq!(ledger.suit_loadouts.len(), 2);

        let imhotep = ledger.suit_loadouts.iter().find(|s| s.loadout_name == "Imhotep").unwrap();
        assert_eq!(imhotep.suit_display_name, "explorationsuit_class1");
        assert!(!imhotep.is_current);
        assert_eq!(imhotep.suit_mods, vec!["suit_improvedjumpassist"]);

        let pacis = ledger.suit_loadouts.iter().find(|s| s.loadout_name == "PACIS LATOR").unwrap();
        assert_eq!(pacis.suit_display_name, "Dominator Suit");
        assert!(pacis.is_current);
        assert_eq!(pacis.modules.len(), 1);
        assert_eq!(pacis.modules[0].display_name, "TK Aphelion");
        assert_eq!(pacis.modules[0].class, Some(3));
        assert_eq!(
            pacis.modules[0].weapon_mods,
            vec!["weapon_suppression_pressurised", "weapon_backpackreloading"]
        );
    }

    #[test]
    fn backpack_and_idempotent_replay_do_not_double_wages() {
        let conn = test_conn();
        let wage_ev = json!({
            "timestamp": "2026-12-14T14:02:10Z",
            "event": "NpcCrewPaidWage",
            "NpcCrewName": "Gregory Green",
            "NpcCrewId": 168139520_i64,
            "Amount": 100000
        });
        let backpack_ev = json!({
            "timestamp": "2026-12-20T09:15:00Z",
            "event": "Backpack",
            "Items": [],
            "Components": [],
            "Consumables": [
                { "Name": "healthpack", "Name_Localised": "Medkit", "OwnerID": 0, "Count": 1 },
                { "Name": "energycell", "Name_Localised": "Energy Cell", "OwnerID": 0, "Count": 3 }
            ],
            "Data": []
        });

        assert!(handle_event(&conn, "NpcCrewPaidWage", &wage_ev, "2026-12-14T14:02:10Z").unwrap());
        // Second replay of identical event must be a no-op and not double totals.
        assert!(!handle_event(&conn, "NpcCrewPaidWage", &wage_ev, "2026-12-14T14:02:10Z").unwrap());
        assert!(handle_event(&conn, "Backpack", &backpack_ev, "2026-12-20T09:15:00Z").unwrap());

        let ledger = db::load_on_foot_crew_ledger(&conn).unwrap();
        assert_eq!(ledger.crew.len(), 1);
        assert_eq!(ledger.crew[0].wages_paid_total, 100_000);
        assert_eq!(ledger.crew[0].wage_payment_count, 1);
        assert_eq!(ledger.crew[0].wage_event_count, 1);

        let bp = ledger.backpack.expect("backpack snapshot");
        assert_eq!(bp.timestamp, "2026-12-20T09:15:00Z");
        assert!(bp.items.is_empty());
        assert!(bp.components.is_empty());
        assert!(bp.data.is_empty());
        assert_eq!(bp.consumables.len(), 2);
        assert_eq!(bp.consumables[0].display_name, "Medkit");
        assert_eq!(bp.consumables[0].count, 1);
        assert_eq!(bp.consumables[1].display_name, "Energy Cell");
        assert_eq!(bp.consumables[1].count, 3);
    }

    #[test]
    fn unified_backfill_populates_ledger_and_is_idempotent_without_touching_cursor() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        db::initialize_schema_and_seed(&conn).expect("init schema");

        let dir = std::env::temp_dir().join(format!(
            "ai_relic_plan60_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).expect("mkdir");
        let log_path = dir.join("Journal.2026-12-28T120000.01.log");
        let lines = [
            r#"{"timestamp":"2026-12-13T07:08:58Z","event":"NpcCrewPaidWage","NpcCrewName":"Carly Holloway","NpcCrewId":167647169,"Amount":0}"#,
            r#"{"timestamp":"2026-12-14T14:02:10Z","event":"NpcCrewPaidWage","NpcCrewName":"Carly Holloway","NpcCrewId":167647169,"Amount":148285}"#,
            r#"{"timestamp":"2026-12-15T10:00:00Z","event":"CrewAssign","Name":"Carly Holloway","CrewID":167647169,"Role":"Active"}"#,
            r#"{"timestamp":"2026-12-27T14:21:13Z","event":"CrewFire","Name":"Judith Mayer","CrewID":171937664}"#,
            r#"{"timestamp":"2026-12-18T10:00:00Z","event":"SuitLoadout","SuitID":1728315100075429,"SuitName":"explorationsuit_class1","SuitName_Localised":"$ExplorationSuit_Class1_Name;","SuitMods":["suit_improvedjumpassist"],"LoadoutID":4293000001,"LoadoutName":"Imhotep","Modules":[]}"#,
            r#"{"timestamp":"2026-12-18T10:00:00Z","event":"Backpack","Items":[],"Components":[],"Consumables":[{"Name":"healthpack","Name_Localised":"Medkit","OwnerID":0,"Count":2}],"Data":[]}"#,
        ]
        .join("\n");
        std::fs::write(&log_path, lines).expect("write log");

        let before_cursor: i64 = conn
            .query_row("SELECT COUNT(*) FROM journal_cursor", [], |r| r.get(0))
            .unwrap();

        crate::journal::parser::run_pending_backfills(&conn, &dir).expect("first backfill");
        assert!(db::get_setting_bool(&conn, db::ON_FOOT_CREW_BACKFILL_KEY).unwrap_or(false));

        // Reset flag and replay to verify idempotency (no doubled wages).
        db::set_setting_bool(&conn, db::ON_FOOT_CREW_BACKFILL_KEY, false).expect("reset flag");
        crate::journal::parser::run_pending_backfills(&conn, &dir).expect("second backfill");

        let after_cursor: i64 = conn
            .query_row("SELECT COUNT(*) FROM journal_cursor", [], |r| r.get(0))
            .unwrap();
        assert_eq!(before_cursor, after_cursor);

        let ledger = db::load_on_foot_crew_ledger(&conn).expect("load ledger");
        assert_eq!(ledger.total_wages_paid, 148_285);
        assert_eq!(ledger.crew.len(), 2);
        assert_eq!(ledger.suit_loadouts.len(), 1);
        assert_eq!(ledger.suit_loadouts[0].suit_display_name, "explorationsuit_class1");
        assert_eq!(ledger.backpack.unwrap().consumables[0].count, 2);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
