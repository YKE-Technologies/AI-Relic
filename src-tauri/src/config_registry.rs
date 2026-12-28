//! Plan 63 M63.2: Allowlisted backend config registry bridge over `app_settings`.
//!
//! Only explicitly registered user preferences are readable/writable through this module.
//! Internal backfill flags, caches, cursors, and credentials/secrets are never exposed.

use std::collections::HashMap;

use rusqlite::{params, Connection};
use serde_json::{json, Value};

use crate::db;

/// Allowlisted preference IDs backed by SQLite `app_settings`.
pub const ALLOWED_CONFIG_IDS: &[&str] = &[
    "local_only_mode",
    "telemetry_privacy_mode",
    "capi_poll_minutes",
    "npc_registry_share",
    "npc_registry_include_role_npcs",
    "npc_registry_cooldown_min",
    "control_bridge_enabled",
    "control_bridge_port",
    "ai_core_enabled",
    "ai_core_compute_mode",
];

pub fn is_allowed_config_id(id: &str) -> bool {
    ALLOWED_CONFIG_IDS.contains(&id)
}

/// Resolves the exact `app_settings` key for an allowlisted preference ID.
/// Per-account preferences use the exact `ai_core:{field}:{user_id}` and
/// `control_bridge:{field}:{user_id}` key schemes without renaming or migration.
pub fn resolve_key_for_id(id: &str, user_id: &str) -> Result<String, String> {
    let uid = if user_id.trim().is_empty() {
        "local:default"
    } else {
        user_id
    };
    match id {
        "local_only_mode" => Ok("local_only_mode".to_string()),
        "telemetry_privacy_mode" => Ok("telemetry_privacy_mode".to_string()),
        "capi_poll_minutes" => Ok("capi_poll_minutes".to_string()),
        "npc_registry_share" => Ok(db::NPC_SHARE_KEY.to_string()),
        "npc_registry_include_role_npcs" => Ok(db::NPC_ROLE_KEY.to_string()),
        "npc_registry_cooldown_min" => Ok(db::NPC_COOLDOWN_KEY.to_string()),
        "control_bridge_enabled" => Ok(format!("control_bridge:enabled:{uid}")),
        "control_bridge_port" => Ok(format!("control_bridge:port:{uid}")),
        "ai_core_enabled" => Ok(format!("ai_core:enabled:{uid}")),
        "ai_core_compute_mode" => Ok(format!("ai_core:compute_mode:{uid}")),
        _ => Err(format!("Unknown config id: {id}")),
    }
}

fn read_capi_poll_minutes(conn: &Connection) -> i64 {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = 'capi_poll_minutes'",
            [],
            |r| r.get(0),
        )
        .ok();
    raw.and_then(|s| s.trim().trim_matches('"').parse::<i64>().ok())
        .unwrap_or(15)
        .clamp(1, 1440)
}

fn write_capi_poll_minutes(conn: &Connection, minutes: i64) -> Result<i64, String> {
    let clamped = minutes.clamp(1, 1440);
    let encoded = clamped.to_string();
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES ('capi_poll_minutes', ?1) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![encoded],
    )
    .map_err(|e| format!("set capi_poll_minutes: {e}"))?;
    Ok(clamped)
}

/// Reads a single allowlisted preference value using the exact same loaders and defaults
/// that the existing controls use.
pub fn read_config_value(conn: &Connection, user_id: &str, id: &str) -> Result<Value, String> {
    if !is_allowed_config_id(id) {
        return Err(format!("Unknown config id: {id}"));
    }
    let uid = if user_id.trim().is_empty() {
        "local:default"
    } else {
        user_id
    };
    let val = match id {
        "local_only_mode" => json!(db::get_setting_bool(conn, "local_only_mode").unwrap_or(false)),
        "telemetry_privacy_mode" => {
            let mode = db::get_setting_str(conn, "telemetry_privacy_mode")
                .filter(|m| m == "off" || m == "docked_only" || m == "live_telemetry")
                .unwrap_or_else(|| "live_telemetry".to_string());
            json!(mode)
        }
        "capi_poll_minutes" => json!(read_capi_poll_minutes(conn)),
        "npc_registry_share" => json!(db::load_npc_registry_prefs(conn).share),
        "npc_registry_include_role_npcs" => {
            json!(db::load_npc_registry_prefs(conn).include_role_npcs)
        }
        "npc_registry_cooldown_min" => json!(db::load_npc_registry_prefs(conn).cooldown_min),
        "control_bridge_enabled" => json!(db::load_account_control_bridge_prefs(conn, uid).enabled),
        "control_bridge_port" => json!(db::load_account_control_bridge_prefs(conn, uid).port),
        "ai_core_enabled" => json!(db::load_account_ai_core_prefs(conn, uid).enabled),
        "ai_core_compute_mode" => json!(db::load_account_ai_core_prefs(conn, uid).compute_mode),
        _ => return Err(format!("Unknown config id: {id}")),
    };
    Ok(val)
}

/// Reads either all allowlisted config values (`ids = None`) or a validated subset (`ids = Some(...)`).
/// Rejects the entire request if any requested ID is not in the allowlist.
pub fn read_config_values(
    conn: &Connection,
    user_id: &str,
    ids: Option<&[String]>,
) -> Result<HashMap<String, Value>, String> {
    let mut out = HashMap::new();
    match ids {
        None => {
            for &id in ALLOWED_CONFIG_IDS {
                out.insert(id.to_string(), read_config_value(conn, user_id, id)?);
            }
        }
        Some(list) => {
            for id in list {
                let v = read_config_value(conn, user_id, id)?;
                out.insert(id.clone(), v);
            }
        }
    }
    Ok(out)
}

/// Writes an allowlisted preference that has no Tauri runtime side effects outside SQLite.
/// Preferences with runtime side effects (`telemetry_privacy_mode`, `control_bridge_*`,
/// `ai_core_*`) are routed through their existing commands in `commands::set_config_value`.
pub fn write_direct_config_value(
    conn: &Connection,
    id: &str,
    value: &Value,
) -> Result<Value, String> {
    match id {
        "local_only_mode" => {
            let b = value
                .as_bool()
                .ok_or_else(|| "local_only_mode must be a boolean".to_string())?;
            db::set_setting_bool(conn, "local_only_mode", b)?;
            Ok(json!(b))
        }
        "capi_poll_minutes" => {
            let n = value
                .as_i64()
                .ok_or_else(|| "capi_poll_minutes must be an integer".to_string())?;
            let saved = write_capi_poll_minutes(conn, n)?;
            Ok(json!(saved))
        }
        "npc_registry_share" => {
            let b = value
                .as_bool()
                .ok_or_else(|| "npc_registry_share must be a boolean".to_string())?;
            let prefs = db::save_npc_registry_prefs(conn, Some(b), None, None)?;
            Ok(json!(prefs.share))
        }
        "npc_registry_include_role_npcs" => {
            let b = value
                .as_bool()
                .ok_or_else(|| "npc_registry_include_role_npcs must be a boolean".to_string())?;
            let prefs = db::save_npc_registry_prefs(conn, None, Some(b), None)?;
            Ok(json!(prefs.include_role_npcs))
        }
        "npc_registry_cooldown_min" => {
            let n = value
                .as_i64()
                .ok_or_else(|| "npc_registry_cooldown_min must be an integer".to_string())?;
            let prefs = db::save_npc_registry_prefs(conn, None, None, Some(n))?;
            Ok(json!(prefs.cooldown_min))
        }
        _ => Err(format!("Unknown config id: {id}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        db::initialize_schema_and_seed(&conn).unwrap();
        conn
    }

    #[test]
    fn plan63_unknown_and_secret_ids_rejected() {
        let conn = fresh_db();
        for bad in [
            "unknown_pref",
            "ytec_supabase_anon_key",
            "ytec_supabase_url",
            "frontier_capi_client_id",
            "career_backfill_v1",
            "journal_cursor",
            "ai_core:enabled:local:default",
        ] {
            assert!(
                !is_allowed_config_id(bad),
                "unexpectedly allowed config id: {bad}"
            );
            assert!(resolve_key_for_id(bad, "local:default").is_err());
            assert!(read_config_value(&conn, "local:default", bad).is_err());
            assert!(write_direct_config_value(&conn, bad, &json!(true)).is_err());
        }
        let batch_err = read_config_values(
            &conn,
            "local:default",
            Some(&["local_only_mode".to_string(), "ytec_supabase_anon_key".to_string()]),
        );
        assert!(batch_err.is_err());
    }

    #[test]
    fn plan63_defaults_match_current_behavior() {
        let conn = fresh_db();
        let all = read_config_values(&conn, "discord:new_user", None).unwrap();
        assert_eq!(all.len(), ALLOWED_CONFIG_IDS.len());
        assert_eq!(all.get("local_only_mode"), Some(&json!(false)));
        assert_eq!(all.get("telemetry_privacy_mode"), Some(&json!("live_telemetry")));
        assert_eq!(all.get("capi_poll_minutes"), Some(&json!(15)));
        assert_eq!(all.get("npc_registry_share"), Some(&json!(false)));
        assert_eq!(all.get("npc_registry_include_role_npcs"), Some(&json!(false)));
        assert_eq!(all.get("npc_registry_cooldown_min"), Some(&json!(15)));
        assert_eq!(all.get("control_bridge_enabled"), Some(&json!(false)));
        assert_eq!(all.get("control_bridge_port"), Some(&json!(47321)));
        assert_eq!(all.get("ai_core_enabled"), Some(&json!(false)));
        assert_eq!(all.get("ai_core_compute_mode"), Some(&json!("cpu")));
    }

    #[test]
    fn plan63_per_account_isolation_and_single_zero_ai_flag() {
        let conn = fresh_db();
        assert_eq!(
            resolve_key_for_id("ai_core_enabled", "discord:alice").unwrap(),
            "ai_core:enabled:discord:alice"
        );
        assert_eq!(
            resolve_key_for_id("control_bridge_enabled", "discord:alice").unwrap(),
            "control_bridge:enabled:discord:alice"
        );

        // Enable AI Core & Control Bridge for Alice only via existing DB accessors.
        db::save_account_ai_core_enabled(&conn, "discord:alice", true, Some("vulkan")).unwrap();
        db::save_account_control_bridge_prefs(&conn, "discord:alice", true, Some(48111)).unwrap();

        // Alice sees her values.
        assert_eq!(
            read_config_value(&conn, "discord:alice", "ai_core_enabled").unwrap(),
            json!(true)
        );
        assert_eq!(
            read_config_value(&conn, "discord:alice", "ai_core_compute_mode").unwrap(),
            json!("vulkan")
        );
        assert_eq!(
            read_config_value(&conn, "discord:alice", "control_bridge_enabled").unwrap(),
            json!(true)
        );
        assert_eq!(
            read_config_value(&conn, "discord:alice", "control_bridge_port").unwrap(),
            json!(48111)
        );

        // Bob remains strictly OFF by default (Zero-AI + Control Bridge guardrails).
        assert_eq!(
            read_config_value(&conn, "discord:bob", "ai_core_enabled").unwrap(),
            json!(false)
        );
        assert_eq!(
            read_config_value(&conn, "discord:bob", "ai_core_compute_mode").unwrap(),
            json!("cpu")
        );
        assert_eq!(
            read_config_value(&conn, "discord:bob", "control_bridge_enabled").unwrap(),
            json!(false)
        );
        assert_eq!(
            read_config_value(&conn, "discord:bob", "control_bridge_port").unwrap(),
            json!(47321)
        );
    }

    #[test]
    fn plan63_direct_writes_preserve_validation_and_keys() {
        let conn = fresh_db();
        assert_eq!(
            write_direct_config_value(&conn, "local_only_mode", &json!(true)).unwrap(),
            json!(true)
        );
        assert_eq!(db::get_setting_bool(&conn, "local_only_mode"), Some(true));

        assert_eq!(
            write_direct_config_value(&conn, "capi_poll_minutes", &json!(30)).unwrap(),
            json!(30)
        );
        assert_eq!(
            read_config_value(&conn, "local:default", "capi_poll_minutes").unwrap(),
            json!(30)
        );

        assert_eq!(
            write_direct_config_value(&conn, "npc_registry_cooldown_min", &json!(999)).unwrap(),
            json!(240)
        );
        assert_eq!(
            write_direct_config_value(&conn, "npc_registry_share", &json!(true)).unwrap(),
            json!(true)
        );
        assert_eq!(
            write_direct_config_value(&conn, "npc_registry_include_role_npcs", &json!(true))
                .unwrap(),
            json!(true)
        );
        let prefs = db::load_npc_registry_prefs(&conn);
        assert!(prefs.share);
        assert!(prefs.include_role_npcs);
        assert_eq!(prefs.cooldown_min, 240);
    }
}
