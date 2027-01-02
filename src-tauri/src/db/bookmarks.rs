//! Plan 96 — Per-User & Squadron Multi-Scale Astrometric Bookmarks (Local SQLite).
//!
//! Supports `system`, `body`, `station`, and live `surface` (`lat/lon`) pins across
//! Galactic Map, 3D System Map, 2D Orrery, and Planetary Map.
//! Strictly separates private `local` bookmarks (never uploaded to Supabase) from
//! opt-in `global` Squadron bookmarks (`0023_squadron_bookmarks.sql`).

use chrono::{SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PilotBookmark {
    pub id: String,
    pub layer: String, // "local" | "global"
    pub owner_user_id: String,
    pub owner_cmdr: String,
    pub scope: String, // "system" | "body" | "station" | "surface"
    pub title: String,
    pub category: String, // "colony" | "mining" | "trade" | "exploration" | "scenic" | "hazard" | "personal"
    pub system_address: i64,
    pub system_name: String,
    pub star_pos_x: Option<f64>,
    pub star_pos_y: Option<f64>,
    pub star_pos_z: Option<f64>,
    pub body_id: Option<i64>,
    pub body_name: Option<String>,
    pub station_name: Option<String>,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub notes: Option<String>,
    pub pinned: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertBookmarkInput {
    pub id: Option<String>,
    pub layer: Option<String>,
    pub scope: String,
    pub title: String,
    pub category: Option<String>,
    pub system_address: i64,
    pub system_name: String,
    pub star_pos_x: Option<f64>,
    pub star_pos_y: Option<f64>,
    pub star_pos_z: Option<f64>,
    pub body_id: Option<i64>,
    pub body_name: Option<String>,
    pub station_name: Option<String>,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub notes: Option<String>,
    pub pinned: Option<bool>,
}

pub fn ensure_bookmarks_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS pilot_bookmarks (
          id TEXT PRIMARY KEY,
          layer TEXT NOT NULL DEFAULT 'local',
          owner_user_id TEXT NOT NULL,
          owner_cmdr TEXT NOT NULL DEFAULT 'Commander',
          scope TEXT NOT NULL,
          title TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'personal',
          system_address INTEGER NOT NULL,
          system_name TEXT NOT NULL,
          star_pos_x REAL,
          star_pos_y REAL,
          star_pos_z REAL,
          body_id INTEGER,
          body_name TEXT,
          station_name TEXT,
          latitude_deg REAL,
          longitude_deg REAL,
          notes TEXT,
          pinned INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_pilot_bookmarks_sys
          ON pilot_bookmarks (system_address, scope);
        CREATE INDEX IF NOT EXISTS idx_pilot_bookmarks_layer
          ON pilot_bookmarks (layer, owner_user_id);
        "#,
    )
    .map_err(|e| format!("ensure_bookmarks_schema: {e}"))
}

pub fn list_bookmarks(
    conn: &Connection,
    layer: Option<&str>,
    system_address: Option<i64>,
) -> Result<Vec<PilotBookmark>, String> {
    ensure_bookmarks_schema(conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, layer, owner_user_id, owner_cmdr, scope, title, category,
                    system_address, system_name, star_pos_x, star_pos_y, star_pos_z,
                    body_id, body_name, station_name, latitude_deg, longitude_deg,
                    notes, pinned, created_at, updated_at
             FROM pilot_bookmarks
             WHERE (?1 IS NULL OR layer = ?1)
               AND (?2 IS NULL OR system_address = ?2)
             ORDER BY pinned DESC, updated_at DESC",
        )
        .map_err(|e| format!("prepare list_bookmarks: {e}"))?;

    let rows = stmt
        .query_map(params![layer, system_address], |r| {
            Ok(PilotBookmark {
                id: r.get(0)?,
                layer: r.get(1)?,
                owner_user_id: r.get(2)?,
                owner_cmdr: r.get(3)?,
                scope: r.get(4)?,
                title: r.get(5)?,
                category: r.get(6)?,
                system_address: r.get(7)?,
                system_name: r.get(8)?,
                star_pos_x: r.get(9)?,
                star_pos_y: r.get(10)?,
                star_pos_z: r.get(11)?,
                body_id: r.get(12)?,
                body_name: r.get(13)?,
                station_name: r.get(14)?,
                latitude_deg: r.get(15)?,
                longitude_deg: r.get(16)?,
                notes: r.get(17)?,
                pinned: r.get::<_, i64>(18)? != 0,
                created_at: r.get(19)?,
                updated_at: r.get(20)?,
            })
        })
        .map_err(|e| format!("query list_bookmarks: {e}"))?
        .filter_map(Result::ok)
        .collect();
    Ok(rows)
}

pub fn upsert_bookmark(
    conn: &Connection,
    input: &UpsertBookmarkInput,
    owner_user_id: &str,
    owner_cmdr: &str,
) -> Result<PilotBookmark, String> {
    ensure_bookmarks_schema(conn)?;
    let title = input.title.trim();
    if title.is_empty() {
        return Err("Bookmark title cannot be empty.".to_string());
    }
    let layer = match input.layer.as_deref().unwrap_or("local") {
        "global" => "global",
        _ => "local",
    };
    let scope = match input.scope.trim() {
        "system" | "body" | "station" | "surface" => input.scope.trim(),
        _ => "system",
    };
    let category = match input.category.as_deref().unwrap_or("personal") {
        "colony" | "mining" | "trade" | "exploration" | "scenic" | "hazard" | "personal" => {
            input.category.as_deref().unwrap_or("personal")
        }
        _ => "personal",
    };
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("bmk-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0)));

    conn.execute(
        "INSERT INTO pilot_bookmarks (
            id, layer, owner_user_id, owner_cmdr, scope, title, category,
            system_address, system_name, star_pos_x, star_pos_y, star_pos_z,
            body_id, body_name, station_name, latitude_deg, longitude_deg,
            notes, pinned, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?20)
         ON CONFLICT(id) DO UPDATE SET
            layer = excluded.layer,
            scope = excluded.scope,
            title = excluded.title,
            category = excluded.category,
            system_address = excluded.system_address,
            system_name = excluded.system_name,
            star_pos_x = excluded.star_pos_x,
            star_pos_y = excluded.star_pos_y,
            star_pos_z = excluded.star_pos_z,
            body_id = excluded.body_id,
            body_name = excluded.body_name,
            station_name = excluded.station_name,
            latitude_deg = excluded.latitude_deg,
            longitude_deg = excluded.longitude_deg,
            notes = excluded.notes,
            pinned = excluded.pinned,
            updated_at = excluded.updated_at",
        params![
            id,
            layer,
            owner_user_id,
            owner_cmdr,
            scope,
            title,
            category,
            input.system_address,
            input.system_name.trim(),
            input.star_pos_x,
            input.star_pos_y,
            input.star_pos_z,
            input.body_id,
            input.body_name,
            input.station_name,
            input.latitude_deg,
            input.longitude_deg,
            input.notes,
            if input.pinned.unwrap_or(false) { 1 } else { 0 },
            now
        ],
    )
    .map_err(|e| format!("upsert_bookmark: {e}"))?;

    list_bookmarks(conn, None, None)?
        .into_iter()
        .find(|b| b.id == id)
        .ok_or_else(|| "Saved bookmark could not be reloaded.".to_string())
}

pub fn delete_bookmark(conn: &Connection, id: &str) -> Result<(), String> {
    ensure_bookmarks_schema(conn)?;
    conn.execute("DELETE FROM pilot_bookmarks WHERE id = ?1", params![id])
        .map_err(|e| format!("delete_bookmark: {e}"))?;
    Ok(())
}

/// Strictly selects ONLY `layer = 'global'` bookmarks owned by `user_id` for Supabase sync.
/// Personal `layer = 'local'` bookmarks NEVER leave the device.
pub fn collect_global_bookmarks_for_push(
    conn: &Connection,
    user_id: &str,
) -> Vec<PilotBookmark> {
    list_bookmarks(conn, Some("global"), None)
        .unwrap_or_default()
        .into_iter()
        .filter(|b| b.owner_user_id == user_id)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn isolates_local_bookmarks_from_global_push_and_preserves_surface_coords() {
        let conn = Connection::open_in_memory().unwrap();
        ensure_bookmarks_schema(&conn).unwrap();

        let local_pin = upsert_bookmark(
            &conn,
            &UpsertBookmarkInput {
                id: None,
                layer: Some("local".to_string()),
                scope: "surface".to_string(),
                title: "Pristine Ridge".to_string(),
                category: Some("mining".to_string()),
                system_address: 560182888811,
                system_name: "HIP 88323".to_string(),
                star_pos_x: Some(20.625),
                star_pos_y: Some(-64.125),
                star_pos_z: Some(161.34375),
                body_id: Some(7),
                body_name: Some("HIP 88323 2 a".to_string()),
                station_name: None,
                latitude_deg: Some(14.25),
                longitude_deg: Some(-112.75),
                notes: Some("Rich platinum ridge".to_string()),
                pinned: Some(true),
            },
            "uid-1",
            "CMDR Dylan",
        )
        .unwrap();
        assert_eq!(local_pin.latitude_deg, Some(14.25));
        assert_eq!(local_pin.longitude_deg, Some(-112.75));

        let _global_pin = upsert_bookmark(
            &conn,
            &UpsertBookmarkInput {
                id: None,
                layer: Some("global".to_string()),
                scope: "system".to_string(),
                title: "Squadron Staging".to_string(),
                category: Some("colony".to_string()),
                system_address: 560182888811,
                system_name: "HIP 88323".to_string(),
                star_pos_x: Some(20.625),
                star_pos_y: Some(-64.125),
                star_pos_z: Some(161.34375),
                body_id: None,
                body_name: None,
                station_name: None,
                latitude_deg: None,
                longitude_deg: None,
                notes: None,
                pinned: Some(false),
            },
            "uid-1",
            "CMDR Dylan",
        )
        .unwrap();

        let pushable = collect_global_bookmarks_for_push(&conn, "uid-1");
        assert_eq!(pushable.len(), 1);
        assert_eq!(pushable[0].title, "Squadron Staging");
        assert_eq!(pushable[0].layer, "global");
    }
}
