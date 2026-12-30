//! Plan 75 — Real Construction-to-Plan Linking via `active_depots.plan_id`.
//!
//! Keeps the link strictly on the depot row (`active_depots.plan_id`, matching
//! `hip88323_depots.plan_id` in Supabase), enforces 1-to-1 links, auto-matches
//! only when unambiguous, marks linked plans `built` on depot completion, and
//! queues global status pushes for the next architect sync.

use crate::db::{get_setting_bool, get_setting_str, set_setting_bool, set_setting_str};
use crate::db::types::ConstructionPlanItem;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;

pub const DEPOT_PLAN_LINK_BACKFILL_KEY: &str = "depot_plan_link_backfill_v1";
pub const PENDING_PLAN_STATUS_PUSHES_KEY: &str = "pending_plan_status_pushes";

#[derive(Debug, Clone, Default)]
pub struct DepotLinkSyncMeta {
    pub plan_link_cleared: bool,
    pub linked_plan_is_local: bool,
}

/// Mirrors `stripConstructionPrefix` (`planner.ts:973-976`) + trim + lowercase (D4).
pub fn normalize_link_name(name: &str) -> String {
    let mut s = name.trim();
    loop {
        let lower = s.to_ascii_lowercase();
        if lower.starts_with("orbital construction site:") {
            s = s["orbital construction site:".len()..].trim();
        } else if lower.starts_with("planetary construction site:") {
            s = s["planetary construction site:".len()..].trim();
        } else {
            break;
        }
    }
    s.trim().to_ascii_lowercase()
}

/// Mirrors `planner.ts:1145-1146`: "planetary" in depot name -> `surface`, else `orbital`.
pub fn depot_slot_kind(station_name: &str) -> &'static str {
    if station_name.to_ascii_lowercase().contains("planetary") {
        "surface"
    } else {
        "orbital"
    }
}

struct PlanCandidate {
    id: String,
    layer: String,
    facility_key: String,
    custom_name: Option<String>,
}

/// Resolves an unambiguous plan match for `market_id` per Plan 75 M75.1 & D3:
/// same system + body + slot kind, not linked to another depot; normalized-name
/// tier first, then `build_type = facility_key` tier only when name tier is empty.
pub fn match_depot_to_plan(conn: &Connection, market_id: i64) -> Result<Option<String>, String> {
    let depot: Option<(i64, Option<i64>, String, Option<String>)> = conn
        .query_row(
            "SELECT system_address, body_id, station_name, build_type
             FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .map_err(|e| format!("query depot {market_id}: {e}"))?;

    let Some((system_address, Some(body_id), station_name, build_type)) = depot else {
        return Ok(None);
    };

    let trimmed_station = station_name.trim();
    if trimmed_station.is_empty() || trimmed_station.starts_with("$EXT_PANEL_") {
        return Ok(None);
    }

    let slot_kind = depot_slot_kind(trimmed_station);
    let norm_depot = normalize_link_name(trimmed_station);

    let mut stmt = conn
        .prepare(
            "SELECT cp.id, cp.layer, cp.facility_key, cp.custom_name
             FROM construction_plans cp
             WHERE cp.system_address = ?1
               AND cp.body_id = ?2
               AND cp.slot_kind = ?3
               AND NOT EXISTS (
                   SELECT 1 FROM active_depots ad
                   WHERE ad.plan_id = cp.id AND ad.market_id != ?4
               )",
        )
        .map_err(|e| format!("prepare plan candidates: {e}"))?;

    let candidates: Vec<PlanCandidate> = stmt
        .query_map(params![system_address, body_id, slot_kind, market_id], |r| {
            Ok(PlanCandidate {
                id: r.get(0)?,
                layer: r.get(1)?,
                facility_key: r.get(2)?,
                custom_name: r.get(3)?,
            })
        })
        .map_err(|e| format!("query plan candidates: {e}"))?
        .filter_map(Result::ok)
        .collect();

    if candidates.is_empty() {
        return Ok(None);
    }

    // Helper: pick single match; if multiple, prefer single global match (M75.1).
    let pick_unambiguous = |matched: &[&PlanCandidate]| -> Option<String> {
        if matched.len() == 1 {
            return Some(matched[0].id.clone());
        }
        if matched.len() > 1 {
            let globals: Vec<&&PlanCandidate> =
                matched.iter().filter(|c| c.layer == "global").collect();
            if globals.len() == 1 {
                return Some(globals[0].id.clone());
            }
        }
        None
    };

    // Tier 1: normalized name match
    if !norm_depot.is_empty() {
        let name_matches: Vec<&PlanCandidate> = candidates
            .iter()
            .filter(|c| {
                c.custom_name
                    .as_deref()
                    .map(normalize_link_name)
                    .map(|n| !n.is_empty() && n == norm_depot)
                    .unwrap_or(false)
            })
            .collect();
        if !name_matches.is_empty() {
            return Ok(pick_unambiguous(&name_matches));
        }
    }

    // Tier 2: facility/build_type match (only when name tier found none and build_type is known)
    if let Some(bt) = build_type.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let fac_matches: Vec<&PlanCandidate> = candidates
            .iter()
            .filter(|c| c.facility_key.eq_ignore_ascii_case(bt))
            .collect();
        if !fac_matches.is_empty() {
            return Ok(pick_unambiguous(&fac_matches));
        }
    }

    Ok(None)
}

pub fn load_pending_plan_status_pushes(conn: &Connection) -> Vec<String> {
    let Some(raw) = get_setting_str(conn, PENDING_PLAN_STATUS_PUSHES_KEY) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<String>>(&raw).unwrap_or_default()
}

pub fn queue_pending_plan_status_push(conn: &Connection, plan_id: &str) -> Result<(), String> {
    let mut ids = load_pending_plan_status_pushes(conn);
    if !ids.iter().any(|id| id == plan_id) {
        ids.push(plan_id.to_string());
        let encoded =
            serde_json::to_string(&ids).map_err(|e| format!("encode pending plan pushes: {e}"))?;
        set_setting_str(conn, PENDING_PLAN_STATUS_PUSHES_KEY, &encoded)?;
    }
    Ok(())
}

pub fn remove_pending_plan_status_push(conn: &Connection, plan_id: &str) -> Result<(), String> {
    let mut ids = load_pending_plan_status_pushes(conn);
    let before = ids.len();
    ids.retain(|id| id != plan_id);
    if ids.len() != before {
        let encoded =
            serde_json::to_string(&ids).map_err(|e| format!("encode pending plan pushes: {e}"))?;
        set_setting_str(conn, PENDING_PLAN_STATUS_PUSHES_KEY, &encoded)?;
    }
    Ok(())
}

pub fn load_construction_plan_row_with_system(
    conn: &Connection,
    plan_id: &str,
) -> Result<Option<(i64, ConstructionPlanItem)>, String> {
    conn.query_row(
        "SELECT system_address, id, layer, body_id, slot_kind, slot_index, facility_key,
                custom_name, status, priority, notes, owner_user_id, updated_by, updated_at
         FROM construction_plans WHERE id = ?1",
        params![plan_id],
        |r| {
            Ok((
                r.get(0)?,
                ConstructionPlanItem {
                    id: r.get(1)?,
                    layer: r.get(2)?,
                    body_id: r.get(3)?,
                    slot_kind: r.get(4)?,
                    slot_index: r.get(5)?,
                    facility_key: r.get(6)?,
                    custom_name: r.get(7)?,
                    status: r.get(8)?,
                    priority: r.get(9)?,
                    notes: r.get(10)?,
                    owner_user_id: r.get(11)?,
                    updated_by: r.get(12)?,
                    updated_at: r.get(13)?,
                },
            ))
        },
    )
    .optional()
    .map_err(|e| format!("load plan {plan_id}: {e}"))
}

/// M75.3: If `market_id` is complete (not failed) and linked to a plan whose status
/// is not yet `built`, marks that plan `built` and queues a global push when `layer = 'global'`.
pub fn mark_linked_plan_built(conn: &Connection, market_id: i64) -> Result<bool, String> {
    let depot: Option<(i64, i64, Option<String>)> = conn
        .query_row(
            "SELECT complete, failed, plan_id FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|e| format!("query depot completion {market_id}: {e}"))?;

    let Some((complete, failed, Some(plan_id))) = depot else {
        return Ok(false);
    };
    if complete == 0 || failed != 0 {
        return Ok(false);
    }

    let plan_meta: Option<(String, String)> = conn
        .query_row(
            "SELECT layer, status FROM construction_plans WHERE id = ?1",
            params![plan_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| format!("query linked plan {plan_id}: {e}"))?;

    let Some((layer, status)) = plan_meta else {
        return Ok(false);
    };
    if status == "built" {
        return Ok(false);
    }

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE construction_plans SET status = 'built', updated_at = ?1 WHERE id = ?2",
        params![now, plan_id],
    )
    .map_err(|e| format!("mark plan {plan_id} built: {e}"))?;

    if layer == "global" {
        queue_pending_plan_status_push(conn, &plan_id)?;
    }
    Ok(true)
}

/// M75.1: Links `market_id` to `plan_id` after validating same system and 1-to-1 uniqueness.
pub fn link_depot_to_plan(conn: &Connection, market_id: i64, plan_id: &str) -> Result<(), String> {
    let depot_sys: Option<i64> = conn
        .query_row(
            "SELECT system_address FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("query depot {market_id}: {e}"))?;
    let Some(depot_sys) = depot_sys else {
        return Err(format!("Depot {market_id} not found."));
    };

    let plan_sys: Option<i64> = conn
        .query_row(
            "SELECT system_address FROM construction_plans WHERE id = ?1",
            params![plan_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("query plan {plan_id}: {e}"))?;
    let Some(plan_sys) = plan_sys else {
        return Err(format!("Plan '{plan_id}' not found."));
    };

    if depot_sys != plan_sys {
        return Err("Cannot link a depot to a plan in a different star system.".to_string());
    }

    let other_depot: Option<i64> = conn
        .query_row(
            "SELECT market_id FROM active_depots WHERE plan_id = ?1 AND market_id != ?2",
            params![plan_id, market_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("check plan link uniqueness: {e}"))?;
    if let Some(other_mid) = other_depot {
        return Err(format!(
            "Plan '{plan_id}' is already linked to depot #{other_mid}."
        ));
    }

    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE active_depots
         SET plan_id = ?1, plan_link_cleared = 0, updated_at = ?2
         WHERE market_id = ?3",
        params![plan_id, now, market_id],
    )
    .map_err(|e| format!("link depot {market_id} to plan {plan_id}: {e}"))?;

    let _ = mark_linked_plan_built(conn, market_id)?;
    Ok(())
}

/// M75.1: Explicitly unlinks `market_id` and marks `plan_link_cleared = 1` (D5).
pub fn unlink_depot_plan(conn: &Connection, market_id: i64) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    let updated = conn
        .execute(
            "UPDATE active_depots
             SET plan_id = NULL, plan_link_cleared = 1, updated_at = ?1
             WHERE market_id = ?2",
            params![now, market_id],
        )
        .map_err(|e| format!("unlink depot {market_id}: {e}"))?;
    if updated == 0 {
        return Err(format!("Depot {market_id} not found."));
    }
    Ok(())
}

/// Links `market_id` to `plan_id` only if `market_id` currently has `plan_id IS NULL`.
pub fn link_depot_to_plan_if_unlinked(
    conn: &Connection,
    market_id: i64,
    plan_id: &str,
) -> Result<bool, String> {
    let current: Option<Option<String>> = conn
        .query_row(
            "SELECT plan_id FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("check depot link {market_id}: {e}"))?;
    match current {
        Some(None) => {
            link_depot_to_plan(conn, market_id, plan_id)?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// M75.1: Auto-links `market_id` only if `plan_id IS NULL` and `plan_link_cleared = 0`.
pub fn auto_link_depot(conn: &Connection, market_id: i64) -> Result<Option<String>, String> {
    let state: Option<(Option<String>, i64)> = conn
        .query_row(
            "SELECT plan_id, COALESCE(plan_link_cleared, 0) FROM active_depots WHERE market_id = ?1",
            params![market_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| format!("check auto_link state {market_id}: {e}"))?;

    let Some((None, 0)) = state else {
        return Ok(None);
    };

    if let Some(plan_id) = match_depot_to_plan(conn, market_id)? {
        link_depot_to_plan(conn, market_id, &plan_id)?;
        return Ok(Some(plan_id));
    }
    Ok(None)
}

/// M75.2: Runs `auto_link_depot` for every unlinked, non-cleared depot on `(system_address, body_id)`.
pub fn auto_link_unlinked_depots_on_body(
    conn: &Connection,
    system_address: i64,
    body_id: i64,
) -> Result<usize, String> {
    let mut stmt = conn
        .prepare(
            "SELECT market_id FROM active_depots
             WHERE system_address = ?1
               AND body_id = ?2
               AND plan_id IS NULL
               AND COALESCE(plan_link_cleared, 0) = 0",
        )
        .map_err(|e| format!("prepare unlinked body depots: {e}"))?;
    let mids: Vec<i64> = stmt
        .query_map(params![system_address, body_id], |r| r.get(0))
        .map_err(|e| format!("query unlinked body depots: {e}"))?
        .filter_map(Result::ok)
        .collect();
    let mut linked = 0usize;
    for mid in mids {
        if auto_link_depot(conn, mid)?.is_some() {
            linked += 1;
        }
    }
    Ok(linked)
}

/// M75.6 / D10: Clears `active_depots.plan_id` when a local plan is deleted.
pub fn clear_depot_links_for_plan(conn: &Connection, plan_id: &str) -> Result<usize, String> {
    conn.execute(
        "UPDATE active_depots SET plan_id = NULL WHERE plan_id = ?1",
        params![plan_id],
    )
    .map_err(|e| format!("clear depot links for plan {plan_id}: {e}"))
}

/// M75.6 / D9: Clears dangling `active_depots.plan_id` rows after global plans pull.
pub fn clear_dangling_depot_plan_links(conn: &Connection) -> Result<usize, String> {
    conn.execute(
        "UPDATE active_depots
         SET plan_id = NULL
         WHERE plan_id IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM construction_plans cp WHERE cp.id = active_depots.plan_id
           )",
        [],
    )
    .map_err(|e| format!("clear dangling depot plan links: {e}"))
}

/// Loads per-depot link sync metadata (`plan_link_cleared`, `linked_plan_is_local`)
/// for `sync_global_ytec` push merge rules (M75.6, D9, D11).
pub fn load_depot_link_sync_meta(
    conn: &Connection,
) -> Result<HashMap<i64, DepotLinkSyncMeta>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT ad.market_id,
                    COALESCE(ad.plan_link_cleared, 0),
                    cp.layer
             FROM active_depots ad
             LEFT JOIN construction_plans cp ON cp.id = ad.plan_id",
        )
        .map_err(|e| format!("prepare depot link sync meta: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            let mid: i64 = r.get(0)?;
            let cleared: i64 = r.get(1)?;
            let layer: Option<String> = r.get(2)?;
            Ok((
                mid,
                DepotLinkSyncMeta {
                    plan_link_cleared: cleared != 0,
                    linked_plan_is_local: layer.as_deref() == Some("local"),
                },
            ))
        })
        .map_err(|e| format!("query depot link sync meta: {e}"))?;
    let mut out = HashMap::new();
    for row in rows.flatten() {
        out.insert(row.0, row.1);
    }
    Ok(out)
}

/// M75.7: One-time backfill guarded by `depot_plan_link_backfill_v1`.
pub fn run_depot_plan_link_backfill_once(conn: &Connection) -> Result<usize, String> {
    if get_setting_bool(conn, DEPOT_PLAN_LINK_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    let mut stmt = conn
        .prepare(
            "SELECT market_id FROM active_depots
             WHERE plan_id IS NULL AND COALESCE(plan_link_cleared, 0) = 0",
        )
        .map_err(|e| format!("prepare depot backfill: {e}"))?;
    let mids: Vec<i64> = stmt
        .query_map([], |r| r.get(0))
        .map_err(|e| format!("query depot backfill: {e}"))?
        .filter_map(Result::ok)
        .collect();
    let mut linked = 0usize;
    for mid in mids {
        if auto_link_depot(conn, mid)?.is_some() {
            linked += 1;
        }
    }
    set_setting_bool(conn, DEPOT_PLAN_LINK_BACKFILL_KEY, true)?;
    Ok(linked)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup_mem_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            CREATE TABLE construction_plans (
                id TEXT PRIMARY KEY,
                system_address INTEGER NOT NULL DEFAULT 560182888811,
                layer TEXT NOT NULL,
                body_id INTEGER NOT NULL,
                slot_kind TEXT NOT NULL,
                slot_index INTEGER NOT NULL,
                facility_key TEXT NOT NULL,
                custom_name TEXT,
                status TEXT NOT NULL DEFAULT 'planned',
                priority INTEGER NOT NULL DEFAULT 0,
                notes TEXT,
                owner_user_id TEXT,
                updated_by TEXT,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE active_depots (
                market_id INTEGER PRIMARY KEY,
                system_address INTEGER NOT NULL DEFAULT 560182888811,
                body_id INTEGER,
                plan_id TEXT,
                plan_link_cleared INTEGER NOT NULL DEFAULT 0,
                build_type TEXT,
                station_name TEXT NOT NULL,
                progress REAL NOT NULL DEFAULT 0.0,
                complete INTEGER NOT NULL DEFAULT 0,
                failed INTEGER NOT NULL DEFAULT 0,
                resources_json TEXT NOT NULL DEFAULT '[]',
                source_cmdr TEXT,
                updated_at TEXT NOT NULL
            );
            "#,
        )
        .unwrap();
        conn
    }

    fn insert_plan(
        conn: &Connection,
        id: &str,
        sys: i64,
        layer: &str,
        body_id: i64,
        slot_kind: &str,
        facility_key: &str,
        custom_name: Option<&str>,
        status: &str,
    ) {
        conn.execute(
            "INSERT INTO construction_plans
             (id, system_address, layer, body_id, slot_kind, slot_index, facility_key, custom_name, status, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, ?8, '2026-12-28T00:00:00Z')",
            params![id, sys, layer, body_id, slot_kind, facility_key, custom_name, status],
        )
        .unwrap();
    }

    fn insert_depot(
        conn: &Connection,
        market_id: i64,
        sys: i64,
        body_id: Option<i64>,
        station_name: &str,
        build_type: Option<&str>,
        complete: i64,
        failed: i64,
    ) {
        conn.execute(
            "INSERT INTO active_depots
             (market_id, system_address, body_id, build_type, station_name, complete, failed, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, '2026-12-28T00:00:00Z')",
            params![market_id, sys, body_id, build_type, station_name, complete, failed],
        )
        .unwrap();
    }

    #[test]
    fn normalize_and_slot_kind_match_frontend_badge_rules() {
        assert_eq!(
            normalize_link_name("Orbital Construction Site: Chaviano Relay"),
            "chaviano relay"
        );
        assert_eq!(
            normalize_link_name("  PLANETARY CONSTRUCTION SITE:  Dhillon Mineralogic Territory "),
            "dhillon mineralogic territory"
        );
        assert_eq!(depot_slot_kind("Planetary Construction Site: Foo"), "surface");
        assert_eq!(depot_slot_kind("Orbital Construction Site: Foo"), "orbital");
        assert_eq!(depot_slot_kind("Chaviano Relay"), "orbital");
    }

    #[test]
    fn matching_covers_name_facility_ambiguity_guards_and_uniqueness() {
        let conn = setup_mem_db();
        let hip = 560182888811i64;

        // Unique name match
        insert_plan(&conn, "p1", hip, "global", 1, "orbital", "outpost_commercial", Some("Chaviano Relay"), "active");
        insert_depot(&conn, 1001, hip, Some(1), "Orbital Construction Site: Chaviano Relay", None, 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1001).unwrap().as_deref(), Some("p1"));

        // Ambiguous same-name candidates (two global plans) -> None
        insert_plan(&conn, "p2a", hip, "global", 2, "orbital", "outpost_commercial", Some("Twin Hub"), "planned");
        insert_plan(&conn, "p2b", hip, "global", 2, "orbital", "outpost_industrial", Some("Twin Hub"), "planned");
        insert_depot(&conn, 1002, hip, Some(2), "Orbital Construction Site: Twin Hub", None, 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1002).unwrap(), None);

        // No name match + unique build_type match -> links
        insert_plan(&conn, "p3", hip, "global", 3, "orbital", "coriolis_truss", Some("Planned Name"), "planned");
        insert_depot(&conn, 1003, hip, Some(3), "Orbital Construction Site: Random Name", Some("coriolis_truss"), 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1003).unwrap().as_deref(), Some("p3"));

        // No name match + NULL build_type -> None
        insert_depot(&conn, 1004, hip, Some(3), "Orbital Construction Site: Other Random", None, 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1004).unwrap(), None);

        // Different body or different system -> None
        insert_depot(&conn, 1005, hip, Some(99), "Orbital Construction Site: Chaviano Relay", None, 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1005).unwrap(), None);
        insert_depot(&conn, 1006, 999999, Some(1), "Orbital Construction Site: Chaviano Relay", None, 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1006).unwrap(), None);

        // body_id NULL or $EXT_PANEL_ -> None
        insert_depot(&conn, 1007, hip, None, "Orbital Construction Site: Chaviano Relay", None, 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1007).unwrap(), None);
        insert_depot(&conn, 1008, hip, Some(1), "$EXT_PANEL_ColonisationShip;", Some("outpost_commercial"), 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1008).unwrap(), None);

        // Plan already linked elsewhere -> not reused
        link_depot_to_plan(&conn, 1001, "p1").unwrap();
        insert_depot(&conn, 1009, hip, Some(1), "Orbital Construction Site: Chaviano Relay", None, 0, 0);
        assert_eq!(match_depot_to_plan(&conn, 1009).unwrap(), None);
        assert!(link_depot_to_plan(&conn, 1009, "p1").is_err());
    }

    #[test]
    fn explicit_unlink_blocks_auto_relink_and_delete_clears_link() {
        let conn = setup_mem_db();
        let hip = 560182888811i64;
        insert_plan(&conn, "p1", hip, "global", 1, "orbital", "outpost_commercial", Some("Chaviano Relay"), "active");
        insert_depot(&conn, 2001, hip, Some(1), "Orbital Construction Site: Chaviano Relay", None, 0, 0);

        assert_eq!(auto_link_depot(&conn, 2001).unwrap().as_deref(), Some("p1"));
        unlink_depot_plan(&conn, 2001).unwrap();
        assert_eq!(auto_link_depot(&conn, 2001).unwrap(), None);

        // Manual link re-enables and clears plan_link_cleared
        link_depot_to_plan(&conn, 2001, "p1").unwrap();
        let cleared = clear_depot_links_for_plan(&conn, "p1").unwrap();
        assert_eq!(cleared, 1);
        let pid: Option<String> = conn
            .query_row("SELECT plan_id FROM active_depots WHERE market_id = 2001", [], |r| r.get(0))
            .unwrap();
        assert_eq!(pid, None);
    }

    #[test]
    fn completion_marks_linked_plan_built_queues_global_push_and_failed_does_not() {
        let conn = setup_mem_db();
        let hip = 560182888811i64;
        insert_plan(&conn, "pg", hip, "global", 1, "orbital", "outpost_commercial", Some("Gate"), "active");
        insert_depot(&conn, 3001, hip, Some(1), "Orbital Construction Site: Gate", None, 1, 0);

        link_depot_to_plan(&conn, 3001, "pg").unwrap();
        let status: String = conn
            .query_row("SELECT status FROM construction_plans WHERE id = 'pg'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(status, "built");
        assert_eq!(load_pending_plan_status_pushes(&conn), vec!["pg".to_string()]);

        // Failed depot leaves status unchanged
        insert_plan(&conn, "pf", hip, "global", 2, "orbital", "outpost_commercial", Some("Doomed"), "active");
        insert_depot(&conn, 3002, hip, Some(2), "Orbital Construction Site: Doomed", None, 1, 1);
        link_depot_to_plan(&conn, 3002, "pf").unwrap();
        let f_status: String = conn
            .query_row("SELECT status FROM construction_plans WHERE id = 'pf'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(f_status, "active");
    }

    #[test]
    fn backfill_links_only_unambiguous_and_runs_once() {
        let conn = setup_mem_db();
        let hip = 560182888811i64;
        insert_plan(&conn, "p1", hip, "global", 1, "orbital", "outpost_commercial", Some("Chaviano Relay"), "built");
        insert_depot(&conn, 4001, hip, Some(1), "Orbital Construction Site: Chaviano Relay", None, 1, 0);
        insert_depot(&conn, 4002, hip, Some(5), "Orbital Construction Site: Fibonacci City", None, 1, 0);

        let first = run_depot_plan_link_backfill_once(&conn).unwrap();
        assert_eq!(first, 1);

        // Adding another matching depot later does not re-run backfill
        insert_plan(&conn, "p2", hip, "global", 5, "orbital", "outpost_commercial", Some("Fibonacci City"), "built");
        let second = run_depot_plan_link_backfill_once(&conn).unwrap();
        assert_eq!(second, 0);
    }
}
