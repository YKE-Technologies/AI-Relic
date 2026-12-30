//! Plan 79 (M79.1): Local-only journal cartography for the Universal Galactic Map.
//!
//! Stores real star systems visited by the commander (`visited_systems`) and a bounded
//! recent jump trail (`recent_jumps`) parsed strictly from local `FSDJump` and `Location`
//! events. Joins with existing local tables (`managed_systems`, `fleet_carriers`,
//! `carrier_jump_schedule`, `hangar_ships`, `pilot_missions`, `pilot_state`) to give the
//! Galactic Map live ship coordinates, visited systems with economy/security/Powerplay,
//! recent flight trail, parked asset locations, scheduled carrier jump vectors, and
//! active mission destination markers — with zero hallucinated stars and zero network calls.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const GALAXY_JOURNAL_BACKFILL_KEY: &str = "galaxy_journal_backfill_v1";

pub fn ensure_galaxy_journal_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS visited_systems (
          system_address INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          x REAL NOT NULL,
          y REAL NOT NULL,
          z REAL NOT NULL,
          allegiance TEXT,
          economy TEXT,
          second_economy TEXT,
          government TEXT,
          security TEXT,
          population INTEGER NOT NULL DEFAULT 0,
          controlling_faction TEXT,
          controlling_power TEXT,
          powerplay_state TEXT,
          powers_json TEXT,
          visit_count INTEGER NOT NULL DEFAULT 1,
          first_visited_at TEXT NOT NULL,
          last_visited_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS recent_jumps (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp TEXT NOT NULL,
          system_address INTEGER NOT NULL,
          system_name TEXT NOT NULL,
          x REAL NOT NULL,
          y REAL NOT NULL,
          z REAL NOT NULL,
          jump_dist REAL,
          fuel_used REAL,
          UNIQUE (timestamp, system_address)
        );
        CREATE INDEX IF NOT EXISTS idx_visited_systems_last ON visited_systems (last_visited_at DESC);
        CREATE INDEX IF NOT EXISTS idx_visited_systems_name ON visited_systems (name COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS idx_recent_jumps_ts ON recent_jumps (timestamp DESC);
        "#,
    )
    .map_err(|e| format!("ensure galaxy_journal schema: {e}"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveShipGalaxyPos {
    pub system_address: i64,
    pub system_name: String,
    pub pos_ly: [f64; 3],
    pub ship_type: Option<String>,
    pub max_jump_range: Option<f64>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisitedSystemRecord {
    pub system_address: i64,
    pub name: String,
    pub pos_ly: [f64; 3],
    pub allegiance: Option<String>,
    pub economy: Option<String>,
    pub second_economy: Option<String>,
    pub government: Option<String>,
    pub security: Option<String>,
    pub population: i64,
    pub controlling_faction: Option<String>,
    pub controlling_power: Option<String>,
    pub powerplay_state: Option<String>,
    pub powers: Vec<String>,
    pub visit_count: i64,
    pub first_visited_at: String,
    pub last_visited_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentJumpRecord {
    pub timestamp: String,
    pub system_address: i64,
    pub system_name: String,
    pub pos_ly: [f64; 3],
    pub jump_dist: Option<f64>,
    pub fuel_used: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalaxyParkedAsset {
    pub kind: String, // "carrier" | "ship"
    pub label: String,
    pub callsign: Option<String>,
    pub system_name: String,
    pub system_address: Option<i64>,
    pub pos_ly: [f64; 3],
    pub station_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalaxyCarrierJumpArc {
    pub carrier_id: i64,
    pub label: String,
    pub from_system: String,
    pub from_pos_ly: [f64; 3],
    pub to_system: String,
    pub to_system_address: Option<i64>,
    pub to_pos_ly: [f64; 3],
    pub departure_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalaxyMissionTarget {
    pub system_name: String,
    pub system_address: Option<i64>,
    pub pos_ly: [f64; 3],
    pub mission_count: usize,
    pub sample_titles: Vec<String>,
    pub factions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GalaxyJournalContext {
    pub live_ship: Option<LiveShipGalaxyPos>,
    pub visited_systems: Vec<VisitedSystemRecord>,
    pub recent_jumps: Vec<RecentJumpRecord>,
    pub parked_assets: Vec<GalaxyParkedAsset>,
    pub carrier_jump_arcs: Vec<GalaxyCarrierJumpArc>,
    pub active_mission_targets: Vec<GalaxyMissionTarget>,
}

#[derive(Debug, Clone)]
pub struct VisitedSystemUpsert<'a> {
    pub system_address: i64,
    pub name: &'a str,
    pub pos_ly: [f64; 3],
    pub allegiance: Option<&'a str>,
    pub economy: Option<&'a str>,
    pub second_economy: Option<&'a str>,
    pub government: Option<&'a str>,
    pub security: Option<&'a str>,
    pub population: i64,
    pub controlling_faction: Option<&'a str>,
    pub controlling_power: Option<&'a str>,
    pub powerplay_state: Option<&'a str>,
    pub powers_json: Option<&'a str>,
    pub timestamp: &'a str,
    pub increment_visit: bool,
}

pub fn upsert_visited_system(
    conn: &Connection,
    rec: &VisitedSystemUpsert<'_>,
) -> Result<(), String> {
    ensure_galaxy_journal_schema(conn)?;
    let inc = if rec.increment_visit { 1i64 } else { 0i64 };
    conn.execute(
        r#"
        INSERT INTO visited_systems (
          system_address, name, x, y, z, allegiance, economy, second_economy,
          government, security, population, controlling_faction,
          controlling_power, powerplay_state, powers_json,
          visit_count, first_visited_at, last_visited_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 1, ?16, ?16)
        ON CONFLICT(system_address) DO UPDATE SET
          name = excluded.name,
          x = excluded.x,
          y = excluded.y,
          z = excluded.z,
          allegiance = COALESCE(excluded.allegiance, visited_systems.allegiance),
          economy = COALESCE(excluded.economy, visited_systems.economy),
          second_economy = COALESCE(excluded.second_economy, visited_systems.second_economy),
          government = COALESCE(excluded.government, visited_systems.government),
          security = COALESCE(excluded.security, visited_systems.security),
          population = CASE WHEN excluded.population > 0 THEN excluded.population ELSE visited_systems.population END,
          controlling_faction = COALESCE(excluded.controlling_faction, visited_systems.controlling_faction),
          controlling_power = COALESCE(excluded.controlling_power, visited_systems.controlling_power),
          powerplay_state = COALESCE(excluded.powerplay_state, visited_systems.powerplay_state),
          powers_json = COALESCE(excluded.powers_json, visited_systems.powers_json),
          visit_count = visited_systems.visit_count + ?17,
          first_visited_at = CASE WHEN excluded.first_visited_at < visited_systems.first_visited_at
                                  THEN excluded.first_visited_at ELSE visited_systems.first_visited_at END,
          last_visited_at = CASE WHEN excluded.last_visited_at > visited_systems.last_visited_at
                                 THEN excluded.last_visited_at ELSE visited_systems.last_visited_at END
        "#,
        params![
            rec.system_address,
            rec.name,
            rec.pos_ly[0],
            rec.pos_ly[1],
            rec.pos_ly[2],
            rec.allegiance,
            rec.economy,
            rec.second_economy,
            rec.government,
            rec.security,
            rec.population,
            rec.controlling_faction,
            rec.controlling_power,
            rec.powerplay_state,
            rec.powers_json,
            rec.timestamp,
            inc,
        ],
    )
    .map_err(|e| format!("upsert visited_system: {e}"))?;
    Ok(())
}

pub fn record_recent_jump(
    conn: &Connection,
    timestamp: &str,
    system_address: i64,
    system_name: &str,
    pos_ly: [f64; 3],
    jump_dist: Option<f64>,
    fuel_used: Option<f64>,
) -> Result<(), String> {
    ensure_galaxy_journal_schema(conn)?;
    conn.execute(
        "INSERT OR IGNORE INTO recent_jumps (timestamp, system_address, system_name, x, y, z, jump_dist, fuel_used)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            timestamp,
            system_address,
            system_name,
            pos_ly[0],
            pos_ly[1],
            pos_ly[2],
            jump_dist,
            fuel_used,
        ],
    )
    .map_err(|e| format!("insert recent_jump: {e}"))?;
    let _ = conn.execute(
        "DELETE FROM recent_jumps WHERE id NOT IN (
           SELECT id FROM recent_jumps ORDER BY timestamp DESC LIMIT 250
         )",
        [],
    );
    Ok(())
}

fn parse_powers(raw: Option<String>) -> Vec<String> {
    let Some(s) = raw else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<String>>(&s).unwrap_or_default()
}

pub fn load_galaxy_journal_context(conn: &Connection) -> Result<GalaxyJournalContext, String> {
    ensure_galaxy_journal_schema(conn)?;

    // Build real coordinate lookup tables (by system_address and case-insensitive name)
    let mut coords_by_addr: HashMap<i64, (String, [f64; 3])> = HashMap::new();
    let mut coords_by_name: HashMap<String, (Option<i64>, String, [f64; 3])> = HashMap::new();

    if let Ok(mut stmt) = conn.prepare(
        "SELECT system_address, name, x, y, z FROM managed_systems",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                [r.get::<_, f64>(2)?, r.get::<_, f64>(3)?, r.get::<_, f64>(4)?],
            ))
        }) {
            for (addr, name, pos) in rows.flatten() {
                if pos[0] == 0.0 && pos[1] == 0.0 && pos[2] == 0.0 && !name.eq_ignore_ascii_case("Sol") {
                    continue;
                }
                coords_by_addr.insert(addr, (name.clone(), pos));
                coords_by_name.insert(name.to_ascii_lowercase(), (Some(addr), name, pos));
            }
        }
    }

    // 1. Visited systems (latest 500)
    let mut visited_systems = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT system_address, name, x, y, z, allegiance, economy, second_economy,
                        government, security, population, controlling_faction,
                        controlling_power, powerplay_state, powers_json,
                        visit_count, first_visited_at, last_visited_at
                 FROM visited_systems
                 ORDER BY last_visited_at DESC
                 LIMIT 500",
            )
            .map_err(|e| format!("prepare visited_systems: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                let pos = [r.get::<_, f64>(2)?, r.get::<_, f64>(3)?, r.get::<_, f64>(4)?];
                Ok(VisitedSystemRecord {
                    system_address: r.get(0)?,
                    name: r.get(1)?,
                    pos_ly: pos,
                    allegiance: r.get(5)?,
                    economy: r.get(6)?,
                    second_economy: r.get(7)?,
                    government: r.get(8)?,
                    security: r.get(9)?,
                    population: r.get(10)?,
                    controlling_faction: r.get(11)?,
                    controlling_power: r.get(12)?,
                    powerplay_state: r.get(13)?,
                    powers: parse_powers(r.get(14)?),
                    visit_count: r.get(15)?,
                    first_visited_at: r.get(16)?,
                    last_visited_at: r.get(17)?,
                })
            })
            .map_err(|e| format!("query visited_systems: {e}"))?;
        for row in rows.flatten() {
            coords_by_addr
                .entry(row.system_address)
                .or_insert_with(|| (row.name.clone(), row.pos_ly));
            coords_by_name
                .entry(row.name.to_ascii_lowercase())
                .or_insert_with(|| (Some(row.system_address), row.name.clone(), row.pos_ly));
            visited_systems.push(row);
        }
    }

    // 2. Recent jumps (chronological order of latest 60)
    let mut recent_jumps = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT timestamp, system_address, system_name, x, y, z, jump_dist, fuel_used
                 FROM recent_jumps
                 ORDER BY timestamp DESC
                 LIMIT 60",
            )
            .map_err(|e| format!("prepare recent_jumps: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(RecentJumpRecord {
                    timestamp: r.get(0)?,
                    system_address: r.get(1)?,
                    system_name: r.get(2)?,
                    pos_ly: [r.get::<_, f64>(3)?, r.get::<_, f64>(4)?, r.get::<_, f64>(5)?],
                    jump_dist: r.get(6)?,
                    fuel_used: r.get(7)?,
                })
            })
            .map_err(|e| format!("query recent_jumps: {e}"))?;
        for row in rows.flatten() {
            recent_jumps.push(row);
        }
        recent_jumps.reverse();
    }

    // 3. Live ship coordinates (from pilot_state + active hangar ship + visited/managed coords)
    let ship_type: Option<String> = conn
        .query_row("SELECT ship_type FROM pilot_state WHERE id = 1", [], |r| r.get(0))
        .optional()
        .ok()
        .flatten()
        .flatten();
    let pilot_sys_name: Option<String> = conn
        .query_row("SELECT current_system FROM pilot_state WHERE id = 1", [], |r| r.get(0))
        .optional()
        .ok()
        .flatten()
        .flatten();
    let max_jump_range: Option<f64> = conn
        .query_row(
            "SELECT max_jump_range FROM hangar_ships WHERE state = 'current' ORDER BY updated_at DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .flatten();

    let live_ship = if let Some(ref sys) = pilot_sys_name {
        coords_by_name
            .get(&sys.to_ascii_lowercase())
            .map(|(addr, name, pos)| LiveShipGalaxyPos {
                system_address: addr.unwrap_or(0),
                system_name: name.clone(),
                pos_ly: *pos,
                ship_type: ship_type.clone(),
                max_jump_range,
                updated_at: visited_systems
                    .iter()
                    .find(|v| v.name.eq_ignore_ascii_case(name))
                    .map(|v| v.last_visited_at.clone())
                    .unwrap_or_default(),
            })
    } else {
        None
    }
    .or_else(|| {
        visited_systems.first().map(|v| LiveShipGalaxyPos {
            system_address: v.system_address,
            system_name: v.name.clone(),
            pos_ly: v.pos_ly,
            ship_type: ship_type.clone(),
            max_jump_range,
            updated_at: v.last_visited_at.clone(),
        })
    });

    // 4. Parked assets (Fleet Carriers + Hangar Ships) & Scheduled Carrier Jump Arcs
    let mut parked_assets = Vec::new();
    let mut carrier_pos_by_id: HashMap<i64, (String, String, [f64; 3])> = HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT market_id, callsign, name, current_system FROM fleet_carriers",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        }) {
            for (cid, callsign, name, sys_opt) in rows.flatten() {
                if let Some(sys) = sys_opt {
                    if let Some((addr, canon_name, pos)) = coords_by_name.get(&sys.to_ascii_lowercase()) {
                        let label = match name {
                            Some(ref n) if !n.trim().is_empty() => format!("{callsign} · {n}"),
                            _ => callsign.clone(),
                        };
                        carrier_pos_by_id.insert(cid, (label.clone(), canon_name.clone(), *pos));
                        parked_assets.push(GalaxyParkedAsset {
                            kind: "carrier".to_string(),
                            label,
                            callsign: Some(callsign),
                            system_name: canon_name.clone(),
                            system_address: *addr,
                            pos_ly: *pos,
                            station_name: None,
                        });
                    }
                }
            }
        }
    }

    if let Ok(mut stmt) = conn.prepare(
        "SELECT COALESCE(ship_name, ship_type_localised, ship_type), ship_ident, location_system, location_station
         FROM hangar_ships
         WHERE state != 'sold' AND location_system IS NOT NULL",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
            ))
        }) {
            for (label, ident, sys, station) in rows.flatten() {
                if let Some((addr, canon_name, pos)) = coords_by_name.get(&sys.to_ascii_lowercase()) {
                    parked_assets.push(GalaxyParkedAsset {
                        kind: "ship".to_string(),
                        label,
                        callsign: ident,
                        system_name: canon_name.clone(),
                        system_address: *addr,
                        pos_ly: *pos,
                        station_name: station,
                    });
                }
            }
        }
    }

    let mut carrier_jump_arcs = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT carrier_id, destination_system, destination_system_address, departure_time
         FROM carrier_jump_schedule
         WHERE status = 'scheduled'
         ORDER BY requested_at DESC",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<i64>>(2)?,
                r.get::<_, String>(3)?,
            ))
        }) {
            for (cid, dest_sys_opt, dest_addr_opt, dep_time) in rows.flatten() {
                let Some((label, from_sys, from_pos)) = carrier_pos_by_id.get(&cid) else {
                    continue;
                };
                let to_resolved = dest_addr_opt
                    .and_then(|a| coords_by_addr.get(&a).map(|(n, p)| (Some(a), n.clone(), *p)))
                    .or_else(|| {
                        dest_sys_opt
                            .as_deref()
                            .and_then(|s| coords_by_name.get(&s.to_ascii_lowercase()).cloned())
                    });
                if let Some((to_addr, to_name, to_pos)) = to_resolved {
                    carrier_jump_arcs.push(GalaxyCarrierJumpArc {
                        carrier_id: cid,
                        label: label.clone(),
                        from_system: from_sys.clone(),
                        from_pos_ly: *from_pos,
                        to_system: to_name,
                        to_system_address: to_addr,
                        to_pos_ly: to_pos,
                        departure_time: dep_time,
                    });
                }
            }
        }
    }

    // 5. Active mission destinations resolved to real coordinates
    let mut mission_groups: HashMap<String, GalaxyMissionTarget> = HashMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT destination_system, COALESCE(localised_name, name, 'Mission'), faction
         FROM pilot_missions
         WHERE status = 'active' AND destination_system IS NOT NULL",
    ) {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        }) {
            for (dest_sys, title, faction) in rows.flatten() {
                let key = dest_sys.trim().to_ascii_lowercase();
                let Some((addr, canon_name, pos)) = coords_by_name.get(&key) else {
                    continue;
                };
                let entry = mission_groups
                    .entry(key)
                    .or_insert_with(|| GalaxyMissionTarget {
                        system_name: canon_name.clone(),
                        system_address: *addr,
                        pos_ly: *pos,
                        mission_count: 0,
                        sample_titles: Vec::new(),
                        factions: Vec::new(),
                    });
                entry.mission_count += 1;
                if entry.sample_titles.len() < 4 && !entry.sample_titles.contains(&title) {
                    entry.sample_titles.push(title);
                }
                if let Some(f) = faction {
                    if !f.trim().is_empty() && !entry.factions.contains(&f) {
                        entry.factions.push(f);
                    }
                }
            }
        }
    }
    let mut active_mission_targets: Vec<GalaxyMissionTarget> =
        mission_groups.into_values().collect();
    active_mission_targets.sort_by(|a, b| {
        b.mission_count
            .cmp(&a.mission_count)
            .then_with(|| a.system_name.cmp(&b.system_name))
    });

    Ok(GalaxyJournalContext {
        live_ship,
        visited_systems,
        recent_jumps,
        parked_assets,
        carrier_jump_arcs,
        active_mission_targets,
    })
}
