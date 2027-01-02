//! Plan 100 — Routine Astrometric Ingest Pipeline & Self-Owned Galactic Anchor Catalog.
//!
//! Populates `galactic_systems` and unbounded `flight_history_jumps` from:
//!   Stage A (Instant Offline): Curated `data/galactic_anchors.json` (Superpower HQs,
//!     Permit-Locked landmarks, YTEC Home/Colonies, Colonia, Sagittarius A*, Beagle Point)
//!     + all `managed_systems`.
//!   Stage B (Resumable Offline Journal Sweep): Scans local `Journal.*.log` files for
//!     `FSDJump`, `Location`, and `CarrierJump` events with idempotent deduplication.

use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

const ANCHORS_JSON: &str = include_str!("../../../data/galactic_anchors.json");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalacticAnchorSeed {
    pub system_address: i64,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub allegiance: String,
    pub primary_role: String,
    pub roles: Vec<String>,
    pub star_class: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalacticSystemRow {
    pub system_address: i64,
    pub name: String,
    pub x_ly: f64,
    pub y_ly: f64,
    pub z_ly: f64,
    pub star_class: Option<String>,
    pub allegiance: Option<String>,
    pub controlling_faction: Option<String>,
    pub anchor_roles: Vec<String>,
    pub primary_role: Option<String>,
    pub visit_count: i64,
    pub first_visited_at: Option<String>,
    pub last_visited_at: Option<String>,
    pub source_provenance: String,
    pub hydrated_bodies: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AstrometricCatalogSummary {
    pub total_systems: i64,
    pub anchor_count: i64,
    pub visited_systems_count: i64,
    pub total_jumps: i64,
    pub last_ingest_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AstrometricIngestReport {
    pub anchors_seeded: usize,
    pub managed_reconciled: usize,
    pub journal_files_scanned: usize,
    pub systems_ingested: usize,
    pub jumps_ingested: usize,
    pub summary: AstrometricCatalogSummary,
}

pub fn ensure_astrometric_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS galactic_systems (
          system_address INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          x_ly REAL NOT NULL,
          y_ly REAL NOT NULL,
          z_ly REAL NOT NULL,
          star_class TEXT,
          allegiance TEXT,
          controlling_faction TEXT,
          primary_role TEXT,
          anchor_roles_json TEXT NOT NULL DEFAULT '[]',
          visit_count INTEGER NOT NULL DEFAULT 0,
          first_visited_at TEXT,
          last_visited_at TEXT,
          source_provenance TEXT NOT NULL DEFAULT 'local_journal',
          hydrated_bodies INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_galactic_systems_name
          ON galactic_systems (name COLLATE NOCASE);

        CREATE TABLE IF NOT EXISTS flight_history_jumps (
          timestamp_utc TEXT NOT NULL,
          to_address INTEGER NOT NULL,
          to_name TEXT NOT NULL,
          from_address INTEGER,
          jump_dist_ly REAL NOT NULL DEFAULT 0.0,
          ship_type TEXT,
          is_carrier_jump INTEGER NOT NULL DEFAULT 0,
          provenance TEXT NOT NULL DEFAULT 'local_journal',
          PRIMARY KEY (timestamp_utc, to_address)
        );

        CREATE INDEX IF NOT EXISTS idx_flight_history_jumps_ts
          ON flight_history_jumps (timestamp_utc DESC);
        "#,
    )
    .map_err(|e| format!("ensure_astrometric_schema: {e}"))
}

pub fn seed_canonical_anchors(conn: &Connection) -> Result<usize, String> {
    ensure_astrometric_schema(conn)?;
    let anchors: Vec<GalacticAnchorSeed> =
        serde_json::from_str(ANCHORS_JSON).map_err(|e| format!("parse galactic_anchors.json: {e}"))?;
    let now = Utc::now().to_rfc3339();
    for a in &anchors {
        let roles_json = serde_json::to_string(&a.roles).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "INSERT INTO galactic_systems (
                system_address, name, x_ly, y_ly, z_ly, star_class, allegiance,
                primary_role, anchor_roles_json, source_provenance, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'anchor', ?10)
             ON CONFLICT(system_address) DO UPDATE SET
                name = excluded.name,
                x_ly = CASE WHEN galactic_systems.source_provenance = 'anchor' THEN excluded.x_ly ELSE galactic_systems.x_ly END,
                y_ly = CASE WHEN galactic_systems.source_provenance = 'anchor' THEN excluded.y_ly ELSE galactic_systems.y_ly END,
                z_ly = CASE WHEN galactic_systems.source_provenance = 'anchor' THEN excluded.z_ly ELSE galactic_systems.z_ly END,
                star_class = COALESCE(excluded.star_class, galactic_systems.star_class),
                allegiance = COALESCE(excluded.allegiance, galactic_systems.allegiance),
                primary_role = excluded.primary_role,
                anchor_roles_json = excluded.anchor_roles_json,
                updated_at = excluded.updated_at",
            params![
                a.system_address,
                a.name,
                a.x,
                a.y,
                a.z,
                a.star_class,
                a.allegiance,
                a.primary_role,
                roles_json,
                now
            ],
        )
        .map_err(|e| format!("seed anchor {}: {e}", a.name))?;
    }
    Ok(anchors.len())
}

pub fn reconcile_managed_systems_into_catalog(conn: &Connection) -> Result<usize, String> {
    ensure_astrometric_schema(conn)?;
    let managed = crate::db::list_managed_systems(conn).unwrap_or_default();
    let now = Utc::now().to_rfc3339();
    let mut count = 0usize;
    for m in managed {
        let [x, y, z] = m.star_pos_ly;
        let _ = conn.execute(
            "INSERT INTO galactic_systems (
                system_address, name, x_ly, y_ly, z_ly, source_provenance, hydrated_bodies, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, 'managed', ?6, ?7)
             ON CONFLICT(system_address) DO UPDATE SET
                hydrated_bodies = MAX(galactic_systems.hydrated_bodies, excluded.hydrated_bodies),
                updated_at = excluded.updated_at",
            params![
                m.system_address,
                m.name,
                x,
                y,
                z,
                if m.hydrated { 1 } else { 0 },
                now
            ],
        );
        count += 1;
    }
    Ok(count)
}

/// Scans local `Journal.*.log` files idempotently into `galactic_systems` and `flight_history_jumps`.
pub fn sweep_journals_into_astrometric_catalog(
    conn: &Connection,
    journal_dir: &Path,
) -> Result<(usize, usize, usize), String> {
    ensure_astrometric_schema(conn)?;
    if !journal_dir.is_dir() {
        return Ok((0, 0, 0));
    }

    let mut files: Vec<std::path::PathBuf> = std::fs::read_dir(journal_dir)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with("Journal.") && n.ends_with(".log"))
                    .unwrap_or(false)
        })
        .collect();
    files.sort();

    let mut files_scanned = 0usize;
    let mut systems_touched = 0usize;
    let mut jumps_added = 0usize;
    let now = Utc::now().to_rfc3339();

    let tx = conn
        .unchecked_transaction()
        .map_err(|e| format!("begin astrometric tx: {e}"))?;

    let mut prev_addr: Option<i64> = None;
    for path in files {
        let Ok(content) = std::fs::read_to_string(&path) else {
            continue;
        };
        files_scanned += 1;
        let mut current_ship: Option<String> = None;
        for line in content.lines() {
            if !line.contains("\"FSDJump\"")
                && !line.contains("\"Location\"")
                && !line.contains("\"CarrierJump\"")
                && !line.contains("\"LoadGame\"")
            {
                continue;
            }
            let Ok(ev) = serde_json::from_str::<Value>(line) else {
                continue;
            };
            let Some(kind) = ev.get("event").and_then(Value::as_str) else {
                continue;
            };
            if kind == "LoadGame" {
                if let Some(ship) = ev.get("Ship").and_then(Value::as_str) {
                    current_ship = Some(ship.to_string());
                }
                continue;
            }
            let Some(addr) = ev.get("SystemAddress").and_then(Value::as_i64) else {
                continue;
            };
            let Some(name) = ev.get("StarSystem").and_then(Value::as_str) else {
                continue;
            };
            let Some(pos) = ev.get("StarPos").and_then(Value::as_array) else {
                continue;
            };
            if pos.len() < 3 {
                continue;
            }
            let (Some(x), Some(y), Some(z)) = (
                pos[0].as_f64(),
                pos[1].as_f64(),
                pos[2].as_f64(),
            ) else {
                continue;
            };
            let ts = ev
                .get("timestamp")
                .and_then(Value::as_str)
                .unwrap_or(&now);
            let allegiance = ev.get("SystemAllegiance").and_then(Value::as_str);
            let faction = ev
                .get("SystemFaction")
                .and_then(|v| v.get("Name").and_then(Value::as_str).or_else(|| v.as_str()));

            let _ = tx.execute(
                "INSERT INTO galactic_systems (
                    system_address, name, x_ly, y_ly, z_ly, allegiance, controlling_faction,
                    visit_count, first_visited_at, last_visited_at, source_provenance, updated_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8, 'local_journal', ?9)
                 ON CONFLICT(system_address) DO UPDATE SET
                    allegiance = COALESCE(excluded.allegiance, galactic_systems.allegiance),
                    controlling_faction = COALESCE(excluded.controlling_faction, galactic_systems.controlling_faction),
                    first_visited_at = CASE
                      WHEN galactic_systems.first_visited_at IS NULL OR excluded.first_visited_at < galactic_systems.first_visited_at
                      THEN excluded.first_visited_at ELSE galactic_systems.first_visited_at END,
                    last_visited_at = CASE
                      WHEN galactic_systems.last_visited_at IS NULL OR excluded.last_visited_at > galactic_systems.last_visited_at
                      THEN excluded.last_visited_at ELSE galactic_systems.last_visited_at END,
                    updated_at = excluded.updated_at",
                params![addr, name, x, y, z, allegiance, faction, ts, now],
            );
            systems_touched += 1;

            if kind == "FSDJump" || kind == "CarrierJump" {
                let dist = ev.get("JumpDist").and_then(Value::as_f64).unwrap_or(0.0);
                let inserted = tx
                    .execute(
                        "INSERT OR IGNORE INTO flight_history_jumps (
                            timestamp_utc, to_address, to_name, from_address,
                            jump_dist_ly, ship_type, is_carrier_jump, provenance
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'local_journal')",
                        params![
                            ts,
                            addr,
                            name,
                            prev_addr,
                            dist,
                            current_ship.as_deref(),
                            if kind == "CarrierJump" { 1 } else { 0 }
                        ],
                    )
                    .unwrap_or(0);
                jumps_added += inserted;
            }
            prev_addr = Some(addr);
        }
    }

    // Recompute exact visit_count from flight_history_jumps so repeated runs are 100% idempotent
    let _ = tx.execute(
        "UPDATE galactic_systems
         SET visit_count = MAX(
           visit_count,
           COALESCE((SELECT COUNT(*) FROM flight_history_jumps j WHERE j.to_address = galactic_systems.system_address), 0)
         )",
        [],
    );

    tx.commit()
        .map_err(|e| format!("commit astrometric tx: {e}"))?;

    Ok((files_scanned, systems_touched, jumps_added))
}

pub fn get_astrometric_catalog_summary(conn: &Connection) -> Result<AstrometricCatalogSummary, String> {
    ensure_astrometric_schema(conn)?;
    let existing_anchors: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM galactic_systems WHERE anchor_roles_json != '[]'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if existing_anchors == 0 {
        let _ = seed_canonical_anchors(conn);
        let _ = reconcile_managed_systems_into_catalog(conn);
    }
    let total_systems: i64 = conn
        .query_row("SELECT COUNT(*) FROM galactic_systems", [], |r| r.get(0))
        .unwrap_or(0);
    let anchor_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM galactic_systems WHERE anchor_roles_json != '[]'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let visited_systems_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM galactic_systems WHERE visit_count > 0",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let total_jumps: i64 = conn
        .query_row("SELECT COUNT(*) FROM flight_history_jumps", [], |r| r.get(0))
        .unwrap_or(0);
    let last_ingest_at = crate::db::get_setting_str(conn, "astrometric_last_ingest_at");

    Ok(AstrometricCatalogSummary {
        total_systems,
        anchor_count,
        visited_systems_count,
        total_jumps,
        last_ingest_at,
    })
}

pub fn list_galactic_anchors_catalog(
    conn: &Connection,
    anchors_only: bool,
    limit: usize,
) -> Result<Vec<GalacticSystemRow>, String> {
    ensure_astrometric_schema(conn)?;
    // Ensure canonical anchors are always present on first query
    let anchor_cnt: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM galactic_systems WHERE anchor_roles_json != '[]'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if anchor_cnt == 0 {
        let _ = seed_canonical_anchors(conn);
    }

    let sql = if anchors_only {
        "SELECT system_address, name, x_ly, y_ly, z_ly, star_class, allegiance, controlling_faction,
                primary_role, anchor_roles_json, visit_count, first_visited_at, last_visited_at,
                source_provenance, hydrated_bodies
         FROM galactic_systems
         WHERE anchor_roles_json != '[]'
         ORDER BY name ASC
         LIMIT ?1"
    } else {
        "SELECT system_address, name, x_ly, y_ly, z_ly, star_class, allegiance, controlling_faction,
                primary_role, anchor_roles_json, visit_count, first_visited_at, last_visited_at,
                source_provenance, hydrated_bodies
         FROM galactic_systems
         ORDER BY (anchor_roles_json != '[]') DESC, visit_count DESC, name ASC
         LIMIT ?1"
    };
    let mut stmt = conn
        .prepare(sql)
        .map_err(|e| format!("prepare list_galactic_anchors_catalog: {e}"))?;
    let rows = stmt
        .query_map(params![limit.min(5000) as i64], |r| {
            let roles_raw: String = r.get(9)?;
            let anchor_roles: Vec<String> = serde_json::from_str(&roles_raw).unwrap_or_default();
            Ok(GalacticSystemRow {
                system_address: r.get(0)?,
                name: r.get(1)?,
                x_ly: r.get(2)?,
                y_ly: r.get(3)?,
                z_ly: r.get(4)?,
                star_class: r.get(5)?,
                allegiance: r.get(6)?,
                controlling_faction: r.get(7)?,
                primary_role: r.get(8)?,
                anchor_roles,
                visit_count: r.get(10)?,
                first_visited_at: r.get(11)?,
                last_visited_at: r.get(12)?,
                source_provenance: r.get(13)?,
                hydrated_bodies: r.get::<_, i64>(14)? != 0,
            })
        })
        .map_err(|e| format!("query list_galactic_anchors_catalog: {e}"))?
        .filter_map(Result::ok)
        .collect();
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeds_canonical_anchors_and_sweeps_journals_idempotently() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::initialize_schema_and_seed(&conn).unwrap();

        let seeded = seed_canonical_anchors(&conn).unwrap();
        assert!(seeded >= 14);

        let anchors = list_galactic_anchors_catalog(&conn, true, 100).unwrap();
        let sol = anchors.iter().find(|a| a.name == "Sol").expect("Sol anchor");
        assert!(sol.anchor_roles.contains(&"superpower_hq".to_string()));
        assert!(sol.anchor_roles.contains(&"galactic_origin".to_string()));
        let polaris = anchors.iter().find(|a| a.name == "Polaris").expect("Polaris anchor");
        assert!(polaris.anchor_roles.contains(&"permit_locked".to_string()));

        // Sweep synthetic journal twice and prove zero duplicate jumps
        let tmp = std::env::temp_dir().join(format!(
            "yke_astro_test_{}",
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(
            tmp.join("Journal.20270102T000000.01.log"),
            concat!(
                r#"{"timestamp":"2027-01-02T00:01:00Z","event":"FSDJump","StarSystem":"HIP 88323","SystemAddress":560182888811,"StarPos":[20.625,-64.125,161.34375],"JumpDist":14.2}"#,
                "\n",
                r#"{"timestamp":"2027-01-02T00:05:00Z","event":"FSDJump","StarSystem":"Colonia","SystemAddress":3238296097059,"StarPos":[-9530.5,-910.28125,19808.125],"JumpDist":42.5}"#,
                "\n"
            ),
        )
        .unwrap();

        let (_, _, added1) = sweep_journals_into_astrometric_catalog(&conn, &tmp).unwrap();
        let (_, _, added2) = sweep_journals_into_astrometric_catalog(&conn, &tmp).unwrap();
        assert_eq!(added1, 2);
        assert_eq!(added2, 0);

        let sum = get_astrometric_catalog_summary(&conn).unwrap();
        assert_eq!(sum.total_jumps, 2);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
