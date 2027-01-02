//! Plan 84: Unbounded Lifetime Flight History, Binary RTE Packers, Auto-Expeditions,
//! Personal System Dossier, Omnibox Search, and Strictly-Inbound Multi-Source Importers.
//!
//! Builds directly atop `galactic_systems` and `flight_history_jumps` (Plan 100) with:
//! - Provenance-ranked idempotent deduplication (`local_journal` > `archived_journal` >
//!   `eddiscovery` > `edsm` > `inara` > `visited_stars_cache`)
//! - Raw binary IPC packers (`YKEC` 48-byte star stride + `YKEJ` 20-byte jump stride)
//!   with exact `f64 -> (f32 hi, f32 lo)` Double-Single RTE splits for 65,000 LY precision
//! - Auto-segmented `flight_expeditions` + monthly jump cadence histogram + career milestones
//! - Personal System Dossier joining local visits, ships, F10 screenshots, missions,
//!   incidents, and private markdown `system_field_notes`
//! - Strictly inbound multi-source file/folder importers (zero outbound telemetry).

use crate::sourcing::astrometric_ingest;
use chrono::{DateTime, Datelike, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

pub const STAR_CLOUD_MAGIC: &[u8; 4] = b"YKEC";
pub const JUMP_TRACK_MAGIC: &[u8; 4] = b"YKEJ";
pub const STAR_CLOUD_STRIDE: usize = 48;
pub const JUMP_TRACK_STRIDE: usize = 20;

// Star flags bitmask (packed into u16)
pub const FLAG_LOCAL_JOURNAL: u16 = 0x0001;
pub const FLAG_ARCHIVED_JOURNAL: u16 = 0x0002;
pub const FLAG_EDSM: u16 = 0x0004;
pub const FLAG_INARA: u16 = 0x0008;
pub const FLAG_VISITED_CACHE: u16 = 0x0010;
pub const FLAG_ANCHOR: u16 = 0x0020;
pub const FLAG_MANAGED_SQUADRON: u16 = 0x0040;
pub const FLAG_HAS_NOTE: u16 = 0x0080;
pub const FLAG_HAS_SCREENSHOT: u16 = 0x0100;
pub const FLAG_FIRST_DISCOVERED: u16 = 0x0200;

// Jump flags bitmask (packed into u16)
pub const JUMP_FLAG_CARRIER: u16 = 0x0001;
pub const JUMP_FLAG_NEUTRON: u16 = 0x0002;

pub fn provenance_rank(source: &str) -> u8 {
    match source.trim().to_ascii_lowercase().as_str() {
        "local_journal" => 6,
        "archived_journal" => 5,
        "eddiscovery" => 4,
        "edsm" => 3,
        "inara" => 2,
        "visited_stars_cache" | "visited_stars_txt" => 1,
        "managed" => 5,
        "anchor" => 1,
        _ => 1,
    }
}

pub fn provenance_flag(source: &str) -> u16 {
    match source.trim().to_ascii_lowercase().as_str() {
        "local_journal" => FLAG_LOCAL_JOURNAL,
        "archived_journal" => FLAG_ARCHIVED_JOURNAL,
        "edsm" => FLAG_EDSM,
        "inara" => FLAG_INARA,
        "visited_stars_cache" | "visited_stars_txt" => FLAG_VISITED_CACHE,
        "anchor" => FLAG_ANCHOR,
        "managed" => FLAG_MANAGED_SQUADRON,
        _ => FLAG_LOCAL_JOURNAL,
    }
}

pub fn split_double_single(v: f64) -> (f32, f32) {
    let hi = v as f32;
    let lo = (v - (hi as f64)) as f32;
    (hi, lo)
}

fn parse_epoch_secs(ts: Option<&str>) -> u32 {
    let Some(raw) = ts else {
        return 0;
    };
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.timestamp().max(0) as u32)
        .unwrap_or(0)
}

fn encode_star_class(sc: Option<&str>) -> u8 {
    let Some(raw) = sc else {
        return 0;
    };
    let s = raw.trim().to_ascii_uppercase();
    if s.starts_with('O') {
        1
    } else if s.starts_with('B') {
        2
    } else if s.starts_with('A') {
        3
    } else if s.starts_with('F') {
        4
    } else if s.starts_with('G') {
        5
    } else if s.starts_with('K') {
        6
    } else if s.starts_with('M') {
        7
    } else if s.starts_with('N') || s.contains("NEUTRON") {
        8
    } else if s.starts_with('H') || s.contains("BLACK") {
        9
    } else if s.starts_with('D') {
        10
    } else {
        0
    }
}

/// Approximate Elite Dangerous Galactic Region ID (1..=42) from `(x, y, z)` relative to Sag A* `(25.2, -20.9, 25899.9)`.
pub fn classify_region_id(x: f64, _y: f64, z: f64) -> u8 {
    let dx = x - 25.2;
    let dz = z - 25899.9;
    let r = (dx * dx + dz * dz).sqrt();
    if r < 4500.0 {
        return 1; // Galactic Centre
    }
    if x.abs() < 4000.0 && z.abs() < 4000.0 {
        return 18; // Inner Orion Spur (Sol / Bubble / HIP 88323)
    }
    let angle = dz.atan2(dx); // -PI..PI
    let norm = (angle + std::f64::consts::PI) / (2.0 * std::f64::consts::PI); // 0..1
    let ring = if r < 14000.0 {
        0
    } else if r < 26000.0 {
        1
    } else {
        2
    };
    let sector = ((norm * 13.0).floor() as u8).min(12);
    (2 + ring * 13 + sector).min(42)
}

pub fn ensure_flight_history_schema(conn: &Connection) -> Result<(), String> {
    astrometric_ingest::ensure_astrometric_schema(conn)?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS flight_expeditions (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          start_ts TEXT NOT NULL,
          end_ts TEXT NOT NULL,
          jump_count INTEGER NOT NULL DEFAULT 0,
          total_dist_ly REAL NOT NULL DEFAULT 0.0,
          max_dist_from_sol_ly REAL NOT NULL DEFAULT 0.0,
          farthest_system_name TEXT,
          farthest_system_address INTEGER,
          notes TEXT NOT NULL DEFAULT '',
          user_renamed INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS system_field_notes (
          system_address INTEGER PRIMARY KEY,
          system_name TEXT NOT NULL,
          note_md TEXT NOT NULL DEFAULT '',
          tags_json TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS coord_hydration_queue (
          system_name TEXT PRIMARY KEY,
          system_address INTEGER,
          source TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_galactic_systems_xyz
          ON galactic_systems (x_ly, y_ly, z_ly);
        "#,
    )
    .map_err(|e| format!("ensure_flight_history_schema: {e}"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EpochHistogramBin {
    pub month: String,
    pub epoch_start: u32,
    pub epoch_end: u32,
    pub jump_count: u32,
    pub dist_ly: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlightExpeditionSummary {
    pub id: String,
    pub title: String,
    pub start_ts: String,
    pub end_ts: String,
    pub start_epoch: u32,
    pub end_epoch: u32,
    pub jump_count: u32,
    pub total_dist_ly: f64,
    pub max_dist_from_sol_ly: f64,
    pub farthest_system_name: Option<String>,
    pub farthest_system_address: Option<i64>,
    pub notes: String,
    pub user_renamed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CareerMilestone {
    pub id: String,
    pub label: String,
    pub detail: String,
    pub system_address: i64,
    pub system_name: String,
    pub pos_ly: [f64; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalaxyEpochSummary {
    pub min_epoch: u32,
    pub max_epoch: u32,
    pub total_stars: usize,
    pub total_jumps: usize,
    pub total_distance_ly: f64,
    pub pending_hydration: usize,
    pub histogram: Vec<EpochHistogramBin>,
    pub expeditions: Vec<FlightExpeditionSummary>,
    pub milestones: Vec<CareerMilestone>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DossierScreenshot {
    pub id: i64,
    pub file_path: String,
    pub body_name: Option<String>,
    pub captured_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DossierMission {
    pub mission_id: i64,
    pub title: String,
    pub faction: Option<String>,
    pub status: String,
    pub reward: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DossierIncident {
    pub id: i64,
    pub event_type: String,
    pub summary: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalaxySystemDossier {
    pub system_address: i64,
    pub name: String,
    pub pos_ly: [f64; 3],
    pub region_id: u8,
    pub star_class: Option<String>,
    pub allegiance: Option<String>,
    pub controlling_faction: Option<String>,
    pub economy: Option<String>,
    pub security: Option<String>,
    pub population: i64,
    pub visit_count: i64,
    pub first_visited_at: Option<String>,
    pub last_visited_at: Option<String>,
    pub source_provenance: String,
    pub survey_depth: String,
    pub anchor_roles: Vec<String>,
    pub ships_flown: Vec<String>,
    pub screenshots: Vec<DossierScreenshot>,
    pub missions: Vec<DossierMission>,
    pub incidents: Vec<DossierIncident>,
    pub field_note_md: String,
    pub field_note_tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalaxySearchHit {
    pub system_address: i64,
    pub name: String,
    pub pos_ly: [f64; 3],
    pub region_id: u8,
    pub visit_count: i64,
    pub is_anchor: bool,
    pub is_managed: bool,
    pub source_provenance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlightHistoryImportReport {
    pub source_kind: String,
    pub systems_added_or_updated: usize,
    pub jumps_added: usize,
    pub queued_for_hydration: usize,
    pub skipped_lower_provenance: usize,
    pub summary: astrometric_ingest::AstrometricCatalogSummary,
}

/// Packs all `galactic_systems` (seeded with canonical anchors & managed systems) into
/// a compact `YKEC` binary buffer (`16B header + 48B * N`) for zero-JSON WebGL2 RTE upload.
pub fn pack_galaxy_star_cloud_binary(conn: &Connection) -> Result<Vec<u8>, String> {
    ensure_flight_history_schema(conn)?;
    let _ = astrometric_ingest::get_astrometric_catalog_summary(conn)?;

    let mut managed_set: HashSet<i64> = HashSet::new();
    if let Ok(mut stmt) = conn.prepare("SELECT system_address FROM managed_systems") {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, i64>(0)) {
            for addr in rows.flatten() {
                managed_set.insert(addr);
            }
        }
    }

    let mut note_set: HashSet<i64> = HashSet::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT system_address FROM system_field_notes WHERE length(trim(note_md)) > 0")
    {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, i64>(0)) {
            for addr in rows.flatten() {
                note_set.insert(addr);
            }
        }
    }

    let mut shot_set: HashSet<i64> = HashSet::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT DISTINCT system_address FROM planet_captures WHERE system_address IS NOT NULL")
    {
        if let Ok(rows) = stmt.query_map([], |r| r.get::<_, i64>(0)) {
            for addr in rows.flatten() {
                shot_set.insert(addr);
            }
        }
    }

    let mut stmt = conn
        .prepare(
            "SELECT system_address, x_ly, y_ly, z_ly, star_class, anchor_roles_json,
                    visit_count, first_visited_at, last_visited_at, source_provenance, hydrated_bodies
             FROM galactic_systems
             ORDER BY system_address ASC",
        )
        .map_err(|e| format!("prepare pack_galaxy_star_cloud_binary: {e}"))?;

    let rows: Vec<(
        i64,
        f64,
        f64,
        f64,
        Option<String>,
        String,
        i64,
        Option<String>,
        Option<String>,
        String,
        i64,
    )> = stmt
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
                r.get(9)?,
                r.get(10)?,
            ))
        })
        .map_err(|e| format!("query pack_galaxy_star_cloud_binary: {e}"))?
        .filter_map(Result::ok)
        .collect();

    let count = rows.len();
    let mut out = Vec::with_capacity(16 + count * STAR_CLOUD_STRIDE);
    out.extend_from_slice(STAR_CLOUD_MAGIC);
    out.extend_from_slice(&1u32.to_le_bytes()); // version
    out.extend_from_slice(&(count as u32).to_le_bytes());
    out.extend_from_slice(&(STAR_CLOUD_STRIDE as u32).to_le_bytes());

    for (
        addr,
        x,
        y,
        z,
        star_class,
        roles_json,
        visit_count,
        first_ts,
        last_ts,
        prov,
        hydrated,
    ) in rows
    {
        let (x_hi, x_lo) = split_double_single(x);
        let (y_hi, y_lo) = split_double_single(y);
        let (z_hi, z_lo) = split_double_single(z);

        let mut flags = provenance_flag(&prov);
        if roles_json != "[]" && !roles_json.is_empty() {
            flags |= FLAG_ANCHOR;
        }
        if managed_set.contains(&addr) {
            flags |= FLAG_MANAGED_SQUADRON;
        }
        if note_set.contains(&addr) {
            flags |= FLAG_HAS_NOTE;
        }
        if shot_set.contains(&addr) {
            flags |= FLAG_HAS_SCREENSHOT;
        }

        let first_epoch = parse_epoch_secs(first_ts.as_deref());
        let last_epoch = parse_epoch_secs(last_ts.as_deref());
        let visits_u16 = visit_count.clamp(0, u16::MAX as i64) as u16;
        let region_id = classify_region_id(x, y, z);
        let sc_code = encode_star_class(star_class.as_deref());
        // Survey depth: 0=Anchor/Unvisited, 1=Transit, 2=FSS/Hydrated, 3=DSS/Screenshot, 4=Sovereign
        let survey_depth: u8 = if managed_set.contains(&addr) {
            4
        } else if shot_set.contains(&addr) {
            3
        } else if hydrated != 0 {
            2
        } else if visit_count > 0 {
            1
        } else {
            0
        };

        out.extend_from_slice(&x_hi.to_le_bytes());
        out.extend_from_slice(&x_lo.to_le_bytes());
        out.extend_from_slice(&y_hi.to_le_bytes());
        out.extend_from_slice(&y_lo.to_le_bytes());
        out.extend_from_slice(&z_hi.to_le_bytes());
        out.extend_from_slice(&z_lo.to_le_bytes());
        out.extend_from_slice(&addr.to_le_bytes());
        out.extend_from_slice(&first_epoch.to_le_bytes());
        out.extend_from_slice(&last_epoch.to_le_bytes());
        out.extend_from_slice(&visits_u16.to_le_bytes());
        out.extend_from_slice(&flags.to_le_bytes());
        out.push(region_id);
        out.push(sc_code);
        out.push(survey_depth);
        out.push(0u8);
    }

    Ok(out)
}

/// Packs all `flight_history_jumps` into a compact `YKEJ` binary buffer (`16B header + 20B * M`)
/// referencing indices into the `ORDER BY system_address ASC` star cloud table.
pub fn pack_galaxy_jumps_binary(conn: &Connection) -> Result<Vec<u8>, String> {
    ensure_flight_history_schema(conn)?;
    let _ = astrometric_ingest::get_astrometric_catalog_summary(conn)?;

    let mut idx_by_addr: HashMap<i64, u32> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT system_address FROM galactic_systems ORDER BY system_address ASC")
            .map_err(|e| format!("prepare jump addr map: {e}"))?;
        let rows = stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .map_err(|e| format!("query jump addr map: {e}"))?;
        for (i, addr) in rows.flatten().enumerate() {
            idx_by_addr.insert(addr, i as u32);
        }
    }

    let mut stmt = conn
        .prepare(
            "SELECT timestamp_utc, from_address, to_address, jump_dist_ly, is_carrier_jump
             FROM flight_history_jumps
             ORDER BY timestamp_utc ASC",
        )
        .map_err(|e| format!("prepare pack_galaxy_jumps_binary: {e}"))?;

    let mut segments: Vec<(u32, u32, u32, f32, u16)> = Vec::new();
    let mut prev_to_idx: Option<u32> = None;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<i64>>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, f64>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })
        .map_err(|e| format!("query pack_galaxy_jumps_binary: {e}"))?;

    for (ts, from_addr_opt, to_addr, dist, is_carrier) in rows.flatten() {
        let Some(&to_idx) = idx_by_addr.get(&to_addr) else {
            continue;
        };
        let from_idx = from_addr_opt
            .and_then(|a| idx_by_addr.get(&a).copied())
            .or(prev_to_idx);
        if let Some(fi) = from_idx {
            if fi != to_idx {
                let epoch = parse_epoch_secs(Some(&ts));
                let mut flags = 0u16;
                if is_carrier != 0 {
                    flags |= JUMP_FLAG_CARRIER;
                } else if dist > 95.0 {
                    flags |= JUMP_FLAG_NEUTRON;
                }
                segments.push((fi, to_idx, epoch, dist as f32, flags));
            }
        }
        prev_to_idx = Some(to_idx);
    }

    let mut out = Vec::with_capacity(16 + segments.len() * JUMP_TRACK_STRIDE);
    out.extend_from_slice(JUMP_TRACK_MAGIC);
    out.extend_from_slice(&1u32.to_le_bytes());
    out.extend_from_slice(&(segments.len() as u32).to_le_bytes());
    out.extend_from_slice(&(JUMP_TRACK_STRIDE as u32).to_le_bytes());

    for (fi, ti, epoch, dist, flags) in segments {
        out.extend_from_slice(&fi.to_le_bytes());
        out.extend_from_slice(&ti.to_le_bytes());
        out.extend_from_slice(&epoch.to_le_bytes());
        out.extend_from_slice(&dist.to_le_bytes());
        out.extend_from_slice(&flags.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
    }

    Ok(out)
}

/// Computes monthly jump cadence histogram, auto-segmented expeditions (>14d gap or >1,000 LY
/// excursion from Sol/HIP 88323), and career milestones.
pub fn load_galaxy_epoch_summary(conn: &Connection) -> Result<GalaxyEpochSummary, String> {
    ensure_flight_history_schema(conn)?;
    let _ = astrometric_ingest::get_astrometric_catalog_summary(conn)?;

    let total_stars: usize = conn
        .query_row("SELECT COUNT(*) FROM galactic_systems", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0) as usize;
    let pending_hydration: usize = conn
        .query_row(
            "SELECT COUNT(*) FROM coord_hydration_queue WHERE status = 'pending'",
            [],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0) as usize;

    let mut stmt = conn
        .prepare(
            "SELECT j.timestamp_utc, j.to_address, j.to_name, j.jump_dist_ly,
                    COALESCE(g.x_ly, 0.0), COALESCE(g.y_ly, 0.0), COALESCE(g.z_ly, 0.0)
             FROM flight_history_jumps j
             LEFT JOIN galactic_systems g ON g.system_address = j.to_address
             ORDER BY j.timestamp_utc ASC",
        )
        .map_err(|e| format!("prepare epoch summary jumps: {e}"))?;

    let jumps: Vec<(String, i64, String, f64, [f64; 3])> = stmt
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                [r.get(4)?, r.get(5)?, r.get(6)?],
            ))
        })
        .map_err(|e| format!("query epoch summary jumps: {e}"))?
        .filter_map(Result::ok)
        .collect();

    let mut min_epoch = u32::MAX;
    let mut max_epoch = 0u32;
    let mut total_distance_ly = 0.0f64;
    let mut bins: BTreeMap<String, (u32, u32, u32, f64)> = BTreeMap::new();

    // Load user-renamed expedition overrides
    let mut renamed_titles: HashMap<String, (String, String)> = HashMap::new();
    if let Ok(mut estmt) = conn.prepare(
        "SELECT id, title, notes FROM flight_expeditions WHERE user_renamed = 1",
    ) {
        if let Ok(erows) = estmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
        }) {
            for (id, title, notes) in erows.flatten() {
                renamed_titles.insert(id, (title, notes));
            }
        }
    }

    // Segment expeditions: new expedition if gap > 14 days (1_209_600s) OR transition into > 1000 LY deep space
    const GAP_SECS: i64 = 14 * 86400;
    let mut expeditions: Vec<FlightExpeditionSummary> = Vec::new();
    let mut cur_start_ts = String::new();
    let mut cur_end_ts = String::new();
    let mut cur_start_ep = 0u32;
    let mut cur_end_ep = 0u32;
    let mut cur_jumps = 0u32;
    let mut cur_dist = 0.0f64;
    let mut cur_max_sol = 0.0f64;
    let mut cur_far_name: Option<String> = None;
    let mut cur_far_addr: Option<i64> = None;
    let mut prev_ep: Option<i64> = None;
    let mut prev_deep = false;

    let flush_expedition = |exps: &mut Vec<FlightExpeditionSummary>,
                            renamed: &HashMap<String, (String, String)>,
                            start_ts: &str,
                            end_ts: &str,
                            start_ep: u32,
                            end_ep: u32,
                            jc: u32,
                            dist: f64,
                            max_sol: f64,
                            far_name: &Option<String>,
                            far_addr: Option<i64>| {
        if jc < 2 {
            return;
        }
        let id = format!("exp_{}_{}", start_ep, end_ep);
        let default_title = if max_sol >= 1000.0 {
            format!(
                "Deep Space Excursion ({})",
                far_name.as_deref().unwrap_or("Frontier")
            )
        } else {
            format!("Bubble Operations ({})", &start_ts[..start_ts.len().min(7)])
        };
        let (title, notes, user_renamed) = if let Some((t, n)) = renamed.get(&id) {
            (t.clone(), n.clone(), true)
        } else {
            (default_title, String::new(), false)
        };
        exps.push(FlightExpeditionSummary {
            id,
            title,
            start_ts: start_ts.to_string(),
            end_ts: end_ts.to_string(),
            start_epoch: start_ep,
            end_epoch: end_ep,
            jump_count: jc,
            total_dist_ly: (dist * 10.0).round() / 10.0,
            max_dist_from_sol_ly: (max_sol * 10.0).round() / 10.0,
            farthest_system_name: far_name.clone(),
            farthest_system_address: far_addr,
            notes,
            user_renamed,
        });
    };

    for (ts, addr, name, dist, pos) in &jumps {
        let ep = parse_epoch_secs(Some(ts));
        if ep > 0 {
            if ep < min_epoch {
                min_epoch = ep;
            }
            if ep > max_epoch {
                max_epoch = ep;
            }
        }
        total_distance_ly += dist.max(0.0);

        if let Ok(dt) = DateTime::parse_from_rfc3339(ts) {
            let key = format!("{:04}-{:02}", dt.year(), dt.month());
            let entry = bins.entry(key).or_insert((ep, ep, 0, 0.0));
            if ep < entry.0 {
                entry.0 = ep;
            }
            if ep > entry.1 {
                entry.1 = ep;
            }
            entry.2 += 1;
            entry.3 += dist.max(0.0);
        }

        let sol_dist = (pos[0] * pos[0] + pos[1] * pos[1] + pos[2] * pos[2]).sqrt();
        let is_deep = sol_dist >= 1000.0;
        let split_needed = match prev_ep {
            Some(pe) => (ep as i64 - pe).abs() > GAP_SECS || (is_deep != prev_deep && cur_jumps >= 5),
            None => false,
        };
        if split_needed {
            flush_expedition(
                &mut expeditions,
                &renamed_titles,
                &cur_start_ts,
                &cur_end_ts,
                cur_start_ep,
                cur_end_ep,
                cur_jumps,
                cur_dist,
                cur_max_sol,
                &cur_far_name,
                cur_far_addr,
            );
            cur_jumps = 0;
            cur_dist = 0.0;
            cur_max_sol = 0.0;
            cur_far_name = None;
            cur_far_addr = None;
        }
        if cur_jumps == 0 {
            cur_start_ts = ts.clone();
            cur_start_ep = ep;
        }
        cur_end_ts = ts.clone();
        cur_end_ep = ep;
        cur_jumps += 1;
        cur_dist += dist.max(0.0);
        if sol_dist >= cur_max_sol {
            cur_max_sol = sol_dist;
            cur_far_name = Some(name.clone());
            cur_far_addr = Some(*addr);
        }
        prev_ep = Some(ep as i64);
        prev_deep = is_deep;
    }

    flush_expedition(
        &mut expeditions,
        &renamed_titles,
        &cur_start_ts,
        &cur_end_ts,
        cur_start_ep,
        cur_end_ep,
        cur_jumps,
        cur_dist,
        cur_max_sol,
        &cur_far_name,
        cur_far_addr,
    );

    // Career Milestones from galactic_systems where visit_count > 0
    let mut milestones: Vec<CareerMilestone> = Vec::new();
    if let Ok((addr, name, x, y, z, d)) = conn.query_row(
        "SELECT system_address, name, x_ly, y_ly, z_ly,
                (x_ly*x_ly + y_ly*y_ly + z_ly*z_ly) AS d2
         FROM galactic_systems
         WHERE visit_count > 0
         ORDER BY d2 DESC LIMIT 1",
        [],
        |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, f64>(3)?,
                r.get::<_, f64>(4)?,
                r.get::<_, f64>(5)?.sqrt(),
            ))
        },
    ) {
        milestones.push(CareerMilestone {
            id: "farthest_sol".to_string(),
            label: "Apogalacticon (Farthest from Sol)".to_string(),
            detail: format!("{d:.1} LY from Sol"),
            system_address: addr,
            system_name: name,
            pos_ly: [x, y, z],
        });
    }

    if let Ok((addr, name, x, y, z, d)) = conn.query_row(
        "SELECT system_address, name, x_ly, y_ly, z_ly,
                ((x_ly-25.2)*(x_ly-25.2) + (y_ly+20.9)*(y_ly+20.9) + (z_ly-25899.9)*(z_ly-25899.9)) AS d2
         FROM galactic_systems
         WHERE visit_count > 0
         ORDER BY d2 ASC LIMIT 1",
        [],
        |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, f64>(3)?,
                r.get::<_, f64>(4)?,
                r.get::<_, f64>(5)?.sqrt(),
            ))
        },
    ) {
        milestones.push(CareerMilestone {
            id: "closest_saga".to_string(),
            label: "Perigalacticon (Closest to Sag A*)".to_string(),
            detail: format!("{d:.1} LY from Sagittarius A*"),
            system_address: addr,
            system_name: name,
            pos_ly: [x, y, z],
        });
    }

    if let Ok((addr, name, x, y, z, vc)) = conn.query_row(
        "SELECT system_address, name, x_ly, y_ly, z_ly, visit_count
         FROM galactic_systems
         WHERE visit_count > 0
         ORDER BY visit_count DESC LIMIT 1",
        [],
        |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, f64>(3)?,
                r.get::<_, f64>(4)?,
                r.get::<_, i64>(5)?,
            ))
        },
    ) {
        milestones.push(CareerMilestone {
            id: "most_visited".to_string(),
            label: "Most Visited Hub".to_string(),
            detail: format!("{vc} recorded visits"),
            system_address: addr,
            system_name: name,
            pos_ly: [x, y, z],
        });
    }

    let histogram = bins
        .into_iter()
        .map(|(month, (s, e, c, d))| EpochHistogramBin {
            month,
            epoch_start: s,
            epoch_end: e,
            jump_count: c,
            dist_ly: (d * 10.0).round() / 10.0,
        })
        .collect();

    Ok(GalaxyEpochSummary {
        min_epoch: if min_epoch == u32::MAX { 0 } else { min_epoch },
        max_epoch,
        total_stars,
        total_jumps: jumps.len(),
        total_distance_ly: (total_distance_ly * 10.0).round() / 10.0,
        pending_hydration,
        histogram,
        expeditions,
        milestones,
    })
}

pub fn load_galaxy_system_dossier(
    conn: &Connection,
    system_address: i64,
) -> Result<Option<GalaxySystemDossier>, String> {
    ensure_flight_history_schema(conn)?;

    let base = conn
        .query_row(
            "SELECT system_address, name, x_ly, y_ly, z_ly, star_class, allegiance,
                    controlling_faction, anchor_roles_json, visit_count,
                    first_visited_at, last_visited_at, source_provenance, hydrated_bodies
             FROM galactic_systems
             WHERE system_address = ?1",
            params![system_address],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    [r.get::<_, f64>(2)?, r.get::<_, f64>(3)?, r.get::<_, f64>(4)?],
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, i64>(9)?,
                    r.get::<_, Option<String>>(10)?,
                    r.get::<_, Option<String>>(11)?,
                    r.get::<_, String>(12)?,
                    r.get::<_, i64>(13)?,
                ))
            },
        )
        .optional()
        .map_err(|e| format!("query dossier base: {e}"))?;

    let Some((
        addr,
        name,
        pos_ly,
        star_class,
        allegiance,
        controlling_faction,
        roles_raw,
        visit_count,
        first_visited_at,
        last_visited_at,
        source_provenance,
        hydrated_bodies,
    )) = base
    else {
        return Ok(None);
    };

    let anchor_roles: Vec<String> = serde_json::from_str(&roles_raw).unwrap_or_default();

    // Enrich with visited_systems (economy, security, population)
    let (economy, security, population) = conn
        .query_row(
            "SELECT economy, security, population FROM visited_systems WHERE system_address = ?1",
            params![addr],
            |r| {
                Ok((
                    r.get::<_, Option<String>>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            },
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or((None, None, 0));

    // Distinct ships flown into this system
    let mut ships_flown = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT DISTINCT ship_type FROM flight_history_jumps
         WHERE to_address = ?1 AND ship_type IS NOT NULL AND trim(ship_type) != ''
         ORDER BY ship_type ASC",
    ) {
        if let Ok(rows) = stmt.query_map(params![addr], |r| r.get::<_, String>(0)) {
            ships_flown = rows.flatten().collect();
        }
    }

    // Geotagged F10 screenshots in this system
    let mut screenshots = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, file_path, body_name, captured_at
         FROM planet_captures
         WHERE system_address = ?1 OR lower(system_name) = lower(?2)
         ORDER BY captured_at DESC LIMIT 12",
    ) {
        if let Ok(rows) = stmt.query_map(params![addr, &name], |r| {
            Ok(DossierScreenshot {
                id: r.get(0)?,
                file_path: r.get(1)?,
                body_name: r.get(2)?,
                captured_at: r.get(3)?,
            })
        }) {
            screenshots = rows.flatten().collect();
        }
    }

    // Missions targeting this system
    let mut missions = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT mission_id, COALESCE(localised_name, name, 'Mission'), faction, status, COALESCE(reward, 0)
         FROM pilot_missions
         WHERE lower(destination_system) = lower(?1)
         ORDER BY accepted_at DESC LIMIT 10",
    ) {
        if let Ok(rows) = stmt.query_map(params![&name], |r| {
            Ok(DossierMission {
                mission_id: r.get(0)?,
                title: r.get(1)?,
                faction: r.get(2)?,
                status: r.get(3)?,
                reward: r.get(4)?,
            })
        }) {
            missions = rows.flatten().collect();
        }
    }

    // Cockpit incidents in this system
    let mut incidents = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, event_type, summary, timestamp
         FROM cockpit_incidents
         WHERE lower(system_name) = lower(?1)
         ORDER BY timestamp DESC LIMIT 10",
    ) {
        if let Ok(rows) = stmt.query_map(params![&name], |r| {
            Ok(DossierIncident {
                id: r.get(0)?,
                event_type: r.get(1)?,
                summary: r.get(2)?,
                timestamp: r.get(3)?,
            })
        }) {
            incidents = rows.flatten().collect();
        }
    }

    // Private local Field Notes + tags
    let (field_note_md, field_note_tags) = conn
        .query_row(
            "SELECT note_md, tags_json FROM system_field_notes WHERE system_address = ?1",
            params![addr],
            |r| {
                let md: String = r.get(0)?;
                let tags_raw: String = r.get(1)?;
                let tags: Vec<String> = serde_json::from_str(&tags_raw).unwrap_or_default();
                Ok((md, tags))
            },
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or_else(|| (String::new(), Vec::new()));

    let is_managed: bool = conn
        .query_row(
            "SELECT 1 FROM managed_systems WHERE system_address = ?1",
            params![addr],
            |_| Ok(true),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or(false);

    let survey_depth = if is_managed {
        "Sovereign"
    } else if !screenshots.is_empty() {
        "DSS / Footfall"
    } else if hydrated_bodies != 0 {
        "FSS Surveyed"
    } else if visit_count > 0 {
        "Transit"
    } else {
        "Reference Anchor"
    }
    .to_string();

    Ok(Some(GalaxySystemDossier {
        system_address: addr,
        name,
        pos_ly,
        region_id: classify_region_id(pos_ly[0], pos_ly[1], pos_ly[2]),
        star_class,
        allegiance,
        controlling_faction,
        economy,
        security,
        population,
        visit_count,
        first_visited_at,
        last_visited_at,
        source_provenance,
        survey_depth,
        anchor_roles,
        ships_flown,
        screenshots,
        missions,
        incidents,
        field_note_md,
        field_note_tags,
    }))
}

pub fn save_system_field_note(
    conn: &Connection,
    system_address: i64,
    system_name: &str,
    note_md: &str,
    tags: &[String],
) -> Result<(), String> {
    ensure_flight_history_schema(conn)?;
    let now = Utc::now().to_rfc3339();
    let tags_json = serde_json::to_string(tags).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "INSERT INTO system_field_notes (system_address, system_name, note_md, tags_json, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(system_address) DO UPDATE SET
           system_name = excluded.system_name,
           note_md = excluded.note_md,
           tags_json = excluded.tags_json,
           updated_at = excluded.updated_at",
        params![system_address, system_name, note_md, tags_json, now],
    )
    .map_err(|e| format!("save_system_field_note: {e}"))?;
    Ok(())
}

pub fn rename_flight_expedition(
    conn: &Connection,
    id: &str,
    title: &str,
    notes: &str,
) -> Result<(), String> {
    ensure_flight_history_schema(conn)?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO flight_expeditions (id, title, start_ts, end_ts, notes, user_renamed, updated_at)
         VALUES (?1, ?2, ?3, ?3, ?4, 1, ?3)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           notes = excluded.notes,
           user_renamed = 1,
           updated_at = excluded.updated_at",
        params![id, title.trim(), now, notes],
    )
    .map_err(|e| format!("rename_flight_expedition: {e}"))?;
    Ok(())
}

pub fn search_galaxy_catalog(
    conn: &Connection,
    query: &str,
    limit: usize,
) -> Result<Vec<GalaxySearchHit>, String> {
    ensure_flight_history_schema(conn)?;
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let prefix = format!("{q}%");
    let contains = format!("%{q}%");

    let mut stmt = conn
        .prepare(
            "SELECT g.system_address, g.name, g.x_ly, g.y_ly, g.z_ly, g.visit_count,
                    (g.anchor_roles_json != '[]') AS is_anchor,
                    EXISTS(SELECT 1 FROM managed_systems m WHERE m.system_address = g.system_address) AS is_managed,
                    g.source_provenance
             FROM galactic_systems g
             WHERE g.name LIKE ?1 ESCAPE '\\'
             ORDER BY
               (lower(g.name) = lower(?2)) DESC,
               (g.name LIKE ?3 ESCAPE '\\') DESC,
               is_managed DESC,
               is_anchor DESC,
               g.visit_count DESC,
               g.name ASC
             LIMIT ?4",
        )
        .map_err(|e| format!("prepare search_galaxy_catalog: {e}"))?;

    let rows = stmt
        .query_map(params![contains, q, prefix, limit.min(50) as i64], |r| {
            let x: f64 = r.get(2)?;
            let y: f64 = r.get(3)?;
            let z: f64 = r.get(4)?;
            Ok(GalaxySearchHit {
                system_address: r.get(0)?,
                name: r.get(1)?,
                pos_ly: [x, y, z],
                region_id: classify_region_id(x, y, z),
                visit_count: r.get(5)?,
                is_anchor: r.get::<_, i64>(6)? != 0,
                is_managed: r.get::<_, i64>(7)? != 0,
                source_provenance: r.get(8)?,
            })
        })
        .map_err(|e| format!("query search_galaxy_catalog: {e}"))?
        .filter_map(Result::ok)
        .collect();

    Ok(rows)
}

/// Upserts a system & optional jump with strict provenance ranking (never downgrades richer local records).
fn upsert_ranked_system_and_jump(
    tx: &Connection,
    addr: i64,
    name: &str,
    pos: [f64; 3],
    ts: Option<&str>,
    ship: Option<&str>,
    source: &str,
) -> (bool, bool, bool) {
    let now = Utc::now().to_rfc3339();
    let new_rank = provenance_rank(source);
    let existing_prov: Option<String> = tx
        .query_row(
            "SELECT source_provenance FROM galactic_systems WHERE system_address = ?1",
            params![addr],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();

    let mut skipped_lower = false;
    let mut sys_written = false;
    if let Some(ref ep) = existing_prov {
        if provenance_rank(ep) > new_rank {
            // Keep existing higher-provenance coords/source, only expand visit timestamps
            let _ = tx.execute(
                "UPDATE galactic_systems
                 SET first_visited_at = CASE
                       WHEN ?2 IS NOT NULL AND (first_visited_at IS NULL OR ?2 < first_visited_at) THEN ?2
                       ELSE first_visited_at END,
                     last_visited_at = CASE
                       WHEN ?2 IS NOT NULL AND (last_visited_at IS NULL OR ?2 > last_visited_at) THEN ?2
                       ELSE last_visited_at END,
                     updated_at = ?3
                 WHERE system_address = ?1",
                params![addr, ts, now],
            );
            skipped_lower = true;
        } else {
            let _ = tx.execute(
                "UPDATE galactic_systems
                 SET name = ?2, x_ly = ?3, y_ly = ?4, z_ly = ?5,
                     source_provenance = ?6,
                     first_visited_at = CASE
                       WHEN ?7 IS NOT NULL AND (first_visited_at IS NULL OR ?7 < first_visited_at) THEN ?7
                       ELSE first_visited_at END,
                     last_visited_at = CASE
                       WHEN ?7 IS NOT NULL AND (last_visited_at IS NULL OR ?7 > last_visited_at) THEN ?7
                       ELSE last_visited_at END,
                     updated_at = ?8
                 WHERE system_address = ?1",
                params![addr, name, pos[0], pos[1], pos[2], source, ts, now],
            );
            sys_written = true;
        }
    } else {
        let _ = tx.execute(
            "INSERT INTO galactic_systems (
                system_address, name, x_ly, y_ly, z_ly, visit_count,
                first_visited_at, last_visited_at, source_provenance, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?6, ?7, ?8)",
            params![addr, name, pos[0], pos[1], pos[2], ts, source, now],
        );
        sys_written = true;
    }

    let mut jump_added = false;
    if let Some(t) = ts {
        let inserted = tx
            .execute(
                "INSERT OR IGNORE INTO flight_history_jumps (
                    timestamp_utc, to_address, to_name, from_address, jump_dist_ly, ship_type, is_carrier_jump, provenance
                 ) VALUES (?1, ?2, ?3, NULL, 0.0, ?4, 0, ?5)",
                params![t, addr, name, ship, source],
            )
            .unwrap_or(0);
        jump_added = inserted > 0;
    }

    (sys_written, jump_added, skipped_lower)
}

fn deterministic_fallback_address(name: &str) -> i64 {
    // Stable FNV-1a 64-bit hash masked into positive i64 space for imports lacking SystemAddress
    let mut h: u64 = 0xcbf29ce484222325;
    for b in name.trim().to_ascii_lowercase().as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    ((h & 0x3FFF_FFFF_FFFF_FFFF) | 0x2000_0000_0000_0000) as i64
}

fn queue_for_hydration(tx: &Connection, system_name: &str, source: &str) -> bool {
    let now = Utc::now().to_rfc3339();
    tx.execute(
        "INSERT OR IGNORE INTO coord_hydration_queue (system_name, source, status, attempts, created_at, updated_at)
         VALUES (?1, ?2, 'pending', 0, ?3, ?3)",
        params![system_name.trim(), source, now],
    )
    .unwrap_or(0)
        > 0
}

/// Strictly-inbound multi-source historical flight importer (zero outbound network calls).
pub fn import_flight_history_source(
    conn: &Connection,
    source_kind: &str,
    path_str: &str,
) -> Result<FlightHistoryImportReport, String> {
    ensure_flight_history_schema(conn)?;
    let path = Path::new(path_str.trim());
    if !path.exists() {
        return Err(format!("Path does not exist: {}", path.display()));
    }

    let mut systems_added_or_updated = 0usize;
    let mut jumps_added = 0usize;
    let mut queued_for_hydration = 0usize;
    let mut skipped_lower_provenance = 0usize;

    match source_kind {
        "archived_journals" => {
            if !path.is_dir() {
                return Err("Archived journals import expects a directory path.".to_string());
            }
            let (_, sys_n, jmp_n) = astrometric_ingest::sweep_journals_into_astrometric_catalog(conn, path)?;
            systems_added_or_updated = sys_n;
            jumps_added = jmp_n;
        }
        "edsm_json" => {
            let text = std::fs::read_to_string(path).map_err(|e| format!("read edsm_json: {e}"))?;
            let val: Value = serde_json::from_str(&text).map_err(|e| format!("parse edsm_json: {e}"))?;
            let entries = val
                .as_array()
                .or_else(|| val.get("logs").and_then(Value::as_array))
                .ok_or_else(|| "Expected JSON array or { \"logs\": [...] }".to_string())?;

            let tx = conn.unchecked_transaction().map_err(|e| format!("tx: {e}"))?;
            for item in entries {
                let Some(name) = item
                    .get("system")
                    .or_else(|| item.get("StarSystem"))
                    .or_else(|| item.get("name"))
                    .and_then(Value::as_str)
                else {
                    continue;
                };
                let ts = item
                    .get("date")
                    .or_else(|| item.get("timestamp"))
                    .and_then(Value::as_str)
                    .map(|s| {
                        if s.contains('T') {
                            s.to_string()
                        } else {
                            format!("{}Z", s.replace(' ', "T"))
                        }
                    });
                let coords = item.get("coords").and_then(Value::as_object);
                let pos_opt = coords.and_then(|c| {
                    Some([
                        c.get("x")?.as_f64()?,
                        c.get("y")?.as_f64()?,
                        c.get("z")?.as_f64()?,
                    ])
                });
                let Some(pos) = pos_opt else {
                    if queue_for_hydration(&tx, name, "edsm") {
                        queued_for_hydration += 1;
                    }
                    continue;
                };
                let addr = item
                    .get("systemId64")
                    .or_else(|| item.get("SystemAddress"))
                    .and_then(Value::as_i64)
                    .unwrap_or_else(|| deterministic_fallback_address(name));
                let ship = item.get("ship").and_then(Value::as_str);
                let (sw, ja, sk) = upsert_ranked_system_and_jump(
                    &tx,
                    addr,
                    name,
                    pos,
                    ts.as_deref(),
                    ship,
                    "edsm",
                );
                if sw {
                    systems_added_or_updated += 1;
                }
                if ja {
                    jumps_added += 1;
                }
                if sk {
                    skipped_lower_provenance += 1;
                }
            }
            let _ = tx.execute(
                "UPDATE galactic_systems SET visit_count = MAX(visit_count, COALESCE((SELECT COUNT(*) FROM flight_history_jumps j WHERE j.to_address = galactic_systems.system_address), 0))",
                [],
            );
            tx.commit().map_err(|e| format!("commit edsm_json: {e}"))?;
        }
        "csv_flight_log" => {
            let text = std::fs::read_to_string(path).map_err(|e| format!("read csv: {e}"))?;
            let mut lines = text.lines();
            let header_line = lines.next().ok_or_else(|| "CSV file is empty".to_string())?;
            let headers: Vec<String> = header_line
                .trim_start_matches('\u{feff}')
                .split(',')
                .map(|h| h.trim().trim_matches('"').to_ascii_lowercase())
                .collect();
            let col = |names: &[&str]| -> Option<usize> {
                headers
                    .iter()
                    .position(|h| names.iter().any(|n| h == n))
            };
            let name_col = col(&["starsystem", "system", "system name", "system_name"])
                .ok_or_else(|| "CSV missing StarSystem/System column".to_string())?;
            let ts_col = col(&["timestamp", "date", "time", "eventtime"]);
            let x_col = col(&["x", "starpos_x", "coord_x"]);
            let y_col = col(&["y", "starpos_y", "coord_y"]);
            let z_col = col(&["z", "starpos_z", "coord_z"]);
            let addr_col = col(&["systemaddress", "system_address", "id64"]);
            let ship_col = col(&["ship", "ship_type"]);

            let tx = conn.unchecked_transaction().map_err(|e| format!("tx: {e}"))?;
            for line in lines {
                if line.trim().is_empty() {
                    continue;
                }
                let cols: Vec<&str> = line
                    .split(',')
                    .map(|c| c.trim().trim_matches('"'))
                    .collect();
                let Some(name) = cols.get(name_col).copied().filter(|s| !s.is_empty()) else {
                    continue;
                };
                let ts = ts_col.and_then(|i| cols.get(i).copied()).filter(|s| !s.is_empty());
                let pos_opt = match (x_col, y_col, z_col) {
                    (Some(xi), Some(yi), Some(zi)) => {
                        match (
                            cols.get(xi).and_then(|s| s.parse::<f64>().ok()),
                            cols.get(yi).and_then(|s| s.parse::<f64>().ok()),
                            cols.get(zi).and_then(|s| s.parse::<f64>().ok()),
                        ) {
                            (Some(x), Some(y), Some(z)) => Some([x, y, z]),
                            _ => None,
                        }
                    }
                    _ => None,
                };
                let Some(pos) = pos_opt else {
                    if queue_for_hydration(&tx, name, "inara") {
                        queued_for_hydration += 1;
                    }
                    continue;
                };
                let addr = addr_col
                    .and_then(|i| cols.get(i).and_then(|s| s.parse::<i64>().ok()))
                    .unwrap_or_else(|| deterministic_fallback_address(name));
                let ship = ship_col.and_then(|i| cols.get(i).copied()).filter(|s| !s.is_empty());
                let (sw, ja, sk) = upsert_ranked_system_and_jump(
                    &tx,
                    addr,
                    name,
                    pos,
                    ts,
                    ship,
                    "eddiscovery",
                );
                if sw {
                    systems_added_or_updated += 1;
                }
                if ja {
                    jumps_added += 1;
                }
                if sk {
                    skipped_lower_provenance += 1;
                }
            }
            let _ = tx.execute(
                "UPDATE galactic_systems SET visit_count = MAX(visit_count, COALESCE((SELECT COUNT(*) FROM flight_history_jumps j WHERE j.to_address = galactic_systems.system_address), 0))",
                [],
            );
            tx.commit().map_err(|e| format!("commit csv: {e}"))?;
        }
        "visited_stars_txt" => {
            let text = std::fs::read_to_string(path).map_err(|e| format!("read txt: {e}"))?;
            let tx = conn.unchecked_transaction().map_err(|e| format!("tx: {e}"))?;
            for raw in text.lines() {
                let name = raw.trim().trim_start_matches('\u{feff}');
                if name.is_empty() || name.starts_with('#') {
                    continue;
                }
                // Check if already in local galactic_systems
                let exists: bool = tx
                    .query_row(
                        "SELECT 1 FROM galactic_systems WHERE lower(name) = lower(?1)",
                        params![name],
                        |_| Ok(true),
                    )
                    .optional()
                    .ok()
                    .flatten()
                    .unwrap_or(false);
                if exists {
                    let _ = tx.execute(
                        "UPDATE galactic_systems SET visit_count = MAX(visit_count, 1) WHERE lower(name) = lower(?1)",
                        params![name],
                    );
                    systems_added_or_updated += 1;
                } else if queue_for_hydration(&tx, name, "visited_stars_cache") {
                    queued_for_hydration += 1;
                }
            }
            tx.commit().map_err(|e| format!("commit visited_stars_txt: {e}"))?;
        }
        other => return Err(format!("Unsupported import source kind: {other}")),
    }

    let summary = astrometric_ingest::get_astrometric_catalog_summary(conn)?;
    Ok(FlightHistoryImportReport {
        source_kind: source_kind.to_string(),
        systems_added_or_updated,
        jumps_added,
        queued_for_hydration,
        skipped_lower_provenance,
        summary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binary_pack_layout_and_double_single_rte_precision() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::initialize_schema_and_seed(&conn).unwrap();
        ensure_flight_history_schema(&conn).unwrap();
        astrometric_ingest::seed_canonical_anchors(&conn).unwrap();

        let cloud_buf = pack_galaxy_star_cloud_binary(&conn).unwrap();
        assert_eq!(&cloud_buf[0..4], STAR_CLOUD_MAGIC);
        let count = u32::from_le_bytes(cloud_buf[8..12].try_into().unwrap()) as usize;
        assert!(count >= 14);
        assert_eq!(cloud_buf.len(), 16 + count * STAR_CLOUD_STRIDE);

        // Verify double-single split reconstructs Sagittarius A* Z = 25899.9 to < 1e-6 LY
        let (hi, lo) = split_double_single(25899.9375123);
        let reconstructed = (hi as f64) + (lo as f64);
        assert!((reconstructed - 25899.9375123).abs() < 1e-6);
    }

    #[test]
    fn provenance_rank_and_edsm_csv_importers_and_expeditions() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::initialize_schema_and_seed(&conn).unwrap();
        ensure_flight_history_schema(&conn).unwrap();

        // Seed a local_journal system first
        conn.execute(
            "INSERT INTO galactic_systems (system_address, name, x_ly, y_ly, z_ly, visit_count, source_provenance, updated_at)
             VALUES (560182888811, 'HIP 88323', -253.4375, 138.15625, 47.375, 5, 'local_journal', '2027-01-01T00:00:00Z')",
            [],
        )
        .unwrap();

        // Write an EDSM JSON file containing both HIP 88323 (must NOT downgrade local_journal) and Colonia
        let tmp = std::env::temp_dir().join(format!(
            "yke_p84_test_{}",
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::create_dir_all(&tmp).unwrap();
        let edsm_path = tmp.join("edsm.json");
        std::fs::write(
            &edsm_path,
            r#"[
              {"system":"HIP 88323","systemId64":560182888811,"date":"2026-01-01 12:00:00","coords":{"x":-253.4,"y":138.1,"z":47.3}},
              {"system":"Colonia","systemId64":3238296097059,"date":"2026-01-02 12:00:00","coords":{"x":-9530.5,"y":-910.28125,"z":19808.125}},
              {"system":"Beagle Point","systemId64":123456789,"date":"2026-02-01 12:00:00","coords":{"x":-1111.5625,"y":-134.21875,"z":65269.75}},
              {"system":"Unresolved Deep Star","date":"2026-02-02 12:00:00"}
            ]"#,
        )
        .unwrap();

        let rep = import_flight_history_source(&conn, "edsm_json", edsm_path.to_str().unwrap()).unwrap();
        assert_eq!(rep.skipped_lower_provenance, 1);
        assert_eq!(rep.queued_for_hydration, 1);
        assert_eq!(rep.jumps_added, 3);

        // Verify local_journal coordinates on HIP 88323 were preserved
        let x: f64 = conn
            .query_row(
                "SELECT x_ly FROM galactic_systems WHERE system_address = 560182888811",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!((x - (-253.4375)).abs() < 1e-9);

        // Verify Field Notes + Dossier + Epoch Summary + Jump Binary
        save_system_field_note(&conn, 560182888811, "HIP 88323", "Primary YTEC Home", &["home".into()]).unwrap();
        let dossier = load_galaxy_system_dossier(&conn, 560182888811).unwrap().unwrap();
        assert_eq!(dossier.field_note_md, "Primary YTEC Home");
        assert_eq!(dossier.field_note_tags, vec!["home".to_string()]);

        let summary = load_galaxy_epoch_summary(&conn).unwrap();
        assert_eq!(summary.total_jumps, 3);
        assert_eq!(summary.pending_hydration, 1);
        assert!(!summary.milestones.is_empty());

        let jump_buf = pack_galaxy_jumps_binary(&conn).unwrap();
        assert_eq!(&jump_buf[0..4], JUMP_TRACK_MAGIC);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
