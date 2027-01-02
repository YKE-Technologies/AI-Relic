//! Plan 115 — Thargoid Barnacle Xenobiological Survey & Meta-Alloy Depletion Ledger (SQLite).

use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BarnacleSiteRecord {
    pub site_id: String,
    pub system_name: String,
    pub body_name: String,
    pub nebula_region: String,
    pub morphology: String, // "classic_barnacle" | "barnacle_matrix"
    pub body_type: String,
    pub surface_temp_k: Option<f64>,
    pub gravity_g: Option<f64>,
    pub atmosphere_type: Option<String>,
    pub volcanism_type: Option<String>,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub spikes_7d: i64,
    pub meta_alloys_7d: i64,
    pub last_status: String,
    pub last_reported_at: Option<String>,
    pub report_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BarnacleHarvestReport {
    pub id: String,
    pub site_id: String,
    pub cmdr_name: String,
    pub spikes_harvested: i64,
    pub meta_alloys_yielded: i64,
    pub reported_status: String,
    pub notes: String,
    pub reported_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogBarnacleReportInput {
    pub site_id: String,
    pub spikes_harvested: i64,
    pub meta_alloys_yielded: i64,
    pub reported_status: String,
    pub notes: Option<String>,
}

pub fn ensure_barnacles_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS barnacle_sites (
          site_id TEXT PRIMARY KEY,
          system_name TEXT NOT NULL,
          body_name TEXT NOT NULL,
          nebula_region TEXT NOT NULL,
          morphology TEXT NOT NULL DEFAULT 'classic_barnacle',
          body_type TEXT NOT NULL DEFAULT 'Rocky body',
          surface_temp_k REAL,
          gravity_g REAL,
          atmosphere_type TEXT,
          volcanism_type TEXT,
          latitude_deg REAL,
          longitude_deg REAL
        );

        CREATE TABLE IF NOT EXISTS barnacle_harvest_reports (
          id TEXT PRIMARY KEY,
          site_id TEXT NOT NULL,
          cmdr_name TEXT NOT NULL,
          spikes_harvested INTEGER NOT NULL DEFAULT 0,
          meta_alloys_yielded INTEGER NOT NULL DEFAULT 0,
          reported_status TEXT NOT NULL DEFAULT 'active',
          notes TEXT NOT NULL DEFAULT '',
          reported_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_barnacle_reports_site_time
          ON barnacle_harvest_reports (site_id, reported_at DESC);
        "#,
    )
    .map_err(|e| format!("ensure_barnacles_schema: {e}"))?;

    seed_canonical_barnacle_sites(conn)?;
    Ok(())
}

fn seed_canonical_barnacle_sites(conn: &Connection) -> Result<(), String> {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM barnacle_sites", [], |r| r.get(0))
        .unwrap_or(0);
    if count > 0 {
        return Ok(());
    }

    let seeds: &[(&str, &str, &str, &str, &str, &str, f64, f64, Option<&str>, Option<&str>, f64, f64)] = &[
        ("merope-5c-1", "Merope", "Merope 5 c", "Pleiades Nebula", "classic_barnacle", "Rocky body", 210.0, 0.24, None, Some("Major Silicate Vapour Geysers"), -26.35, -156.40),
        ("pleiades-jcu-1", "Pleiades Sector JC-U b3-2", "Pleiades Sector JC-U b3-2 1", "Pleiades Nebula", "classic_barnacle", "High metal content world", 338.0, 0.36, None, Some("Minor Silicate Vapour Geysers"), 20.87, 91.70),
        ("hyades-forest-1", "Hyades Sector AQ-Y d81", "Hyades Sector AQ-Y d81 C 2", "Hyades / Pleiades Fringe", "classic_barnacle", "High metal content world", 295.0, 0.41, None, Some("Major Rocky Magma"), 9.29, -153.98),
        ("california-dly-1", "California Sector DL-Y d4", "California Sector DL-Y d4 C 6", "California Nebula", "classic_barnacle", "Rocky body", 264.0, 0.19, None, Some("Minor Silicate Vapour Geysers"), -34.46, -44.44),
        ("california-baa-1", "California Sector BA-A e6", "California Sector BA-A e6 4", "California Nebula", "classic_barnacle", "High metal content world", 222.0, 0.51, None, None, 12.10, -78.30),
        ("witchhead-lcv-1", "Witch Head Sector LC-V c2-10", "Witch Head Sector LC-V c2-10 A 2", "Witch Head Nebula", "classic_barnacle", "Rocky body", 240.0, 0.28, None, Some("Silicate Vapour Geysers"), -14.20, 62.15),
        ("coalsack-pjp-1", "Musca Dark Region PJ-P b6-1", "Musca Dark Region PJ-P b6-1 3", "Coalsack Nebula", "classic_barnacle", "High metal content world", 312.0, 0.44, None, Some("Major Metallic Magma"), 41.05, -29.80),
        ("matrix-hip22460-1", "HIP 22460", "HIP 22460 10 b", "Pleiades Theatre", "barnacle_matrix", "Icy body", 148.0, 0.18, Some("Thin Argon"), None, -11.40, 102.50),
    ];

    for s in seeds {
        let _ = conn.execute(
            "INSERT OR IGNORE INTO barnacle_sites (
                site_id, system_name, body_name, nebula_region, morphology, body_type,
                surface_temp_k, gravity_g, atmosphere_type, volcanism_type, latitude_deg, longitude_deg
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![s.0, s.1, s.2, s.3, s.4, s.5, s.6, s.7, s.8, s.9, s.10, s.11],
        );
    }
    Ok(())
}

pub fn list_barnacle_sites(conn: &Connection) -> Result<Vec<BarnacleSiteRecord>, String> {
    ensure_barnacles_schema(conn)?;
    let cutoff_7d = (Utc::now() - Duration::days(7)).to_rfc3339_opts(SecondsFormat::Secs, true);
    let mut stmt = conn
        .prepare(
            "SELECT site_id, system_name, body_name, nebula_region, morphology, body_type,
                    surface_temp_k, gravity_g, atmosphere_type, volcanism_type, latitude_deg, longitude_deg
             FROM barnacle_sites
             ORDER BY nebula_region ASC, system_name ASC",
        )
        .map_err(|e| format!("prepare list_barnacle_sites: {e}"))?;

    let raw = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, Option<f64>>(6)?,
                r.get::<_, Option<f64>>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, Option<String>>(9)?,
                r.get::<_, Option<f64>>(10)?,
                r.get::<_, Option<f64>>(11)?,
            ))
        })
        .map_err(|e| format!("query list_barnacle_sites: {e}"))?
        .filter_map(Result::ok)
        .collect::<Vec<_>>();

    let mut out = Vec::with_capacity(raw.len());
    for row in raw {
        let (spikes_7d, meta_alloys_7d): (i64, i64) = conn
            .query_row(
                "SELECT COALESCE(SUM(spikes_harvested), 0), COALESCE(SUM(meta_alloys_yielded), 0)
                 FROM barnacle_harvest_reports
                 WHERE site_id = ?1 AND reported_at >= ?2",
                params![&row.0, &cutoff_7d],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or((0, 0));

        let report_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM barnacle_harvest_reports WHERE site_id = ?1",
                params![&row.0],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let (last_status, last_reported_at): (String, Option<String>) = conn
            .query_row(
                "SELECT reported_status, reported_at
                 FROM barnacle_harvest_reports
                 WHERE site_id = ?1
                 ORDER BY reported_at DESC
                 LIMIT 1",
                params![&row.0],
                |r| Ok((r.get(0)?, Some(r.get(1)?))),
            )
            .unwrap_or_else(|_| ("active".to_string(), None));

        out.push(BarnacleSiteRecord {
            site_id: row.0,
            system_name: row.1,
            body_name: row.2,
            nebula_region: row.3,
            morphology: row.4,
            body_type: row.5,
            surface_temp_k: row.6,
            gravity_g: row.7,
            atmosphere_type: row.8,
            volcanism_type: row.9,
            latitude_deg: row.10,
            longitude_deg: row.11,
            spikes_7d,
            meta_alloys_7d,
            last_status,
            last_reported_at,
            report_count,
        });
    }
    Ok(out)
}

pub fn log_barnacle_harvest_report(
    conn: &Connection,
    input: &LogBarnacleReportInput,
    cmdr_name: &str,
) -> Result<BarnacleHarvestReport, String> {
    ensure_barnacles_schema(conn)?;
    let status = match input.reported_status.trim() {
        "active" | "stressed" | "depleted" | "recovering" => input.reported_status.trim(),
        _ => "active",
    };
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = format!("brn-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    let notes = input.notes.as_deref().unwrap_or("").trim().to_string();

    conn.execute(
        "INSERT INTO barnacle_harvest_reports (
            id, site_id, cmdr_name, spikes_harvested, meta_alloys_yielded,
            reported_status, notes, reported_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            &id,
            input.site_id.trim(),
            cmdr_name,
            input.spikes_harvested.max(0),
            input.meta_alloys_yielded.max(0),
            status,
            &notes,
            &now
        ],
    )
    .map_err(|e| format!("log_barnacle_harvest_report: {e}"))?;

    Ok(BarnacleHarvestReport {
        id,
        site_id: input.site_id.trim().to_string(),
        cmdr_name: cmdr_name.to_string(),
        spikes_harvested: input.spikes_harvested.max(0),
        meta_alloys_yielded: input.meta_alloys_yielded.max(0),
        reported_status: status.to_string(),
        notes,
        reported_at: now,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeds_canonical_sites_and_rolls_up_harvest_depletion_reports() {
        let conn = Connection::open_in_memory().unwrap();
        ensure_barnacles_schema(&conn).unwrap();

        let sites = list_barnacle_sites(&conn).unwrap();
        assert!(sites.len() >= 8);
        assert!(sites.iter().any(|s| s.site_id == "merope-5c-1"));

        log_barnacle_harvest_report(
            &conn,
            &LogBarnacleReportInput {
                site_id: "merope-5c-1".to_string(),
                spikes_harvested: 12,
                meta_alloys_yielded: 6,
                reported_status: "depleted".to_string(),
                notes: Some("All ripe spikes harvested".to_string()),
            },
            "CMDR Dylan",
        )
        .unwrap();

        let updated = list_barnacle_sites(&conn).unwrap();
        let merope = updated.iter().find(|s| s.site_id == "merope-5c-1").unwrap();
        assert_eq!(merope.spikes_7d, 12);
        assert_eq!(merope.meta_alloys_7d, 6);
        assert_eq!(merope.last_status, "depleted");
        assert_eq!(merope.report_count, 1);
    }
}
