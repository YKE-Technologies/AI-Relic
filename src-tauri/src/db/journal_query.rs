//! Plan 69 (Approach A): Read-only entity lookup fan-out across derived SQLite tables.
//!
//! Answers "who / what is X?" in milliseconds by querying existing local tables
//! (`npc_encounters`, `managed_systems`/`ytec_systems`, `system_bodies`, `system_stations`,
//! `system_bgs_snapshots`, `pilot_missions`, `cockpit_incidents`, `fleet_carriers`,
//! `carrier_jump_schedule`, `npc_crew_members`, `pilot_cost_events`) with zero schema
//! changes and zero outbound network calls.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const DEFAULT_LIMIT: usize = 15;
const MAX_LIMIT: usize = 50;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EntityLookupResult {
    pub query: String,
    pub total_matches: usize,
    pub npcs: Vec<Value>,
    pub npc_dossiers: Vec<Value>,
    pub systems: Vec<Value>,
    pub bodies: Vec<Value>,
    pub stations: Vec<Value>,
    pub factions: Vec<Value>,
    pub missions: Vec<Value>,
    pub incidents: Vec<Value>,
    pub carriers: Vec<Value>,
    pub carrier_jumps: Vec<Value>,
    pub crew: Vec<Value>,
    pub costs: Vec<Value>,
}

fn like_pattern(query: &str) -> String {
    let escaped = query
        .trim()
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

pub fn lookup_journal_entity(
    conn: &Connection,
    query: &str,
    limit: Option<usize>,
) -> Result<EntityLookupResult, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("lookup_journal_entity requires a non-empty query".to_string());
    }
    let cap = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT) as i64;
    let pat = like_pattern(trimmed);
    let mut out = EntityLookupResult {
        query: trimmed.to_string(),
        ..Default::default()
    };

    // 1. NPC encounters (grouped by npc_key + full dossier for top 3 matches)
    if let Ok(mut stmt) = conn.prepare(
        "SELECT npc_key, npc_name, npc_kind, MAX(pilot_rank), MAX(ship_localised),
                MAX(faction), MAX(legal_status), MAX(bounty), COUNT(*),
                MIN(first_seen_at), MAX(last_seen_at)
         FROM npc_encounters
         WHERE npc_name LIKE ?1 ESCAPE '\\'
            OR pilot_name_token LIKE ?1 ESCAPE '\\'
            OR COALESCE(faction, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(ship_localised, ship, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(comms_lines_json, '') LIKE ?1 ESCAPE '\\'
         GROUP BY npc_key
         ORDER BY MAX(last_seen_at) DESC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok((
                r.get::<_, String>(0)?,
                json!({
                    "npcKey": r.get::<_, String>(0)?,
                    "npcName": r.get::<_, String>(1)?,
                    "npcKind": r.get::<_, String>(2)?,
                    "pilotRank": r.get::<_, Option<String>>(3)?,
                    "ship": r.get::<_, Option<String>>(4)?,
                    "faction": r.get::<_, Option<String>>(5)?,
                    "legalStatus": r.get::<_, Option<String>>(6)?,
                    "bounty": r.get::<_, i64>(7)?,
                    "sightings": r.get::<_, i64>(8)?,
                    "firstSeenAt": r.get::<_, Option<String>>(9)?,
                    "lastSeenAt": r.get::<_, Option<String>>(10)?,
                }),
            ))
        }) {
            let mut npc_keys = Vec::new();
            for row in rows.flatten() {
                npc_keys.push(row.0);
                out.npcs.push(row.1);
            }
            for key in npc_keys.into_iter().take(3) {
                if let Ok(dossier) = crate::db::get_npc_dossier(conn, &key) {
                    if let Ok(val) = serde_json::to_value(dossier) {
                        out.npc_dossiers.push(val);
                    }
                }
            }
        }
    }

    // 2. Managed / YTEC systems
    if let Ok(mut stmt) = conn.prepare(
        "SELECT system_address, name, x, y, z,
                overseen_faction, control_status, primary_economy, population
         FROM managed_systems
         WHERE name LIKE ?1 ESCAPE '\\' OR COALESCE(overseen_faction, '') LIKE ?1 ESCAPE '\\'
         ORDER BY name ASC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "systemAddress": r.get::<_, i64>(0)?,
                "name": r.get::<_, String>(1)?,
                "posLy": [r.get::<_, Option<f64>>(2)?, r.get::<_, Option<f64>>(3)?, r.get::<_, Option<f64>>(4)?],
                "overseenFaction": r.get::<_, Option<String>>(5)?,
                "controlStatus": r.get::<_, Option<String>>(6)?,
                "primaryEconomy": r.get::<_, Option<String>>(7)?,
                "population": r.get::<_, Option<i64>>(8)?,
            }))
        }) {
            for row in rows.flatten() {
                out.systems.push(row);
            }
        }
    }

    // 3. System bodies
    if let Ok(mut stmt) = conn.prepare(
        "SELECT body_id, name, body_type, sub_type, landable, distance_to_arrival_ls
         FROM system_bodies
         WHERE name LIKE ?1 ESCAPE '\\'
         ORDER BY body_id ASC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "bodyId": r.get::<_, i64>(0)?,
                "name": r.get::<_, String>(1)?,
                "bodyType": r.get::<_, Option<String>>(2)?,
                "subType": r.get::<_, Option<String>>(3)?,
                "landable": r.get::<_, Option<i64>>(4)?.unwrap_or(0) != 0,
                "distanceLs": r.get::<_, Option<f64>>(5)?,
            }))
        }) {
            for row in rows.flatten() {
                out.bodies.push(row);
            }
        }
    }

    // 4. System stations
    if let Ok(mut stmt) = conn.prepare(
        "SELECT market_id, name, station_type, primary_economy, controlling_faction, body_id
         FROM system_stations
         WHERE name LIKE ?1 ESCAPE '\\' OR COALESCE(controlling_faction, '') LIKE ?1 ESCAPE '\\'
         ORDER BY name ASC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "marketId": r.get::<_, i64>(0)?,
                "name": r.get::<_, String>(1)?,
                "stationType": r.get::<_, Option<String>>(2)?,
                "primaryEconomy": r.get::<_, Option<String>>(3)?,
                "controllingFaction": r.get::<_, Option<String>>(4)?,
                "bodyId": r.get::<_, Option<i64>>(5)?,
            }))
        }) {
            for row in rows.flatten() {
                out.stations.push(row);
            }
        }
    }

    // 5. Factions in latest system BGS snapshots
    let needle_lower = trimmed.to_ascii_lowercase();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT day_key, recorded_at, factions_json
         FROM system_bgs_snapshots
         WHERE factions_json LIKE ?1 ESCAPE '\\'
         ORDER BY recorded_at DESC
         LIMIT 20",
    ) {
        let mut seen = std::collections::HashSet::new();
        if let Ok(rows) = stmt.query_map(params![pat], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        }) {
            for (day_key, recorded_at, raw) in rows.flatten() {
                if out.factions.len() >= cap as usize {
                    break;
                }
                if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&raw) {
                    for f in arr {
                        let name = f.get("name").or_else(|| f.get("Name")).and_then(Value::as_str).unwrap_or("");
                        if name.to_ascii_lowercase().contains(&needle_lower) {
                            let dedup_key = name.to_ascii_lowercase();
                            if seen.insert(dedup_key) {
                                out.factions.push(json!({
                                    "dayKey": day_key,
                                    "recordedAt": recorded_at,
                                    "faction": f,
                                }));
                                if out.factions.len() >= cap as usize {
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // 6. Pilot missions
    if let Ok(mut stmt) = conn.prepare(
        "SELECT mission_id, COALESCE(localised_name, name), faction, target_faction,
                destination_system, destination_station, commodity, reward, donated,
                status, accepted_at, closed_at
         FROM pilot_missions
         WHERE COALESCE(localised_name, name, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(faction, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(target_faction, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(destination_system, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(destination_station, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(commodity, '') LIKE ?1 ESCAPE '\\'
         ORDER BY COALESCE(closed_at, accepted_at, updated_at) DESC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "missionId": r.get::<_, String>(0)?,
                "title": r.get::<_, Option<String>>(1)?,
                "faction": r.get::<_, Option<String>>(2)?,
                "targetFaction": r.get::<_, Option<String>>(3)?,
                "destinationSystem": r.get::<_, Option<String>>(4)?,
                "destinationStation": r.get::<_, Option<String>>(5)?,
                "commodity": r.get::<_, Option<String>>(6)?,
                "reward": r.get::<_, Option<i64>>(7)?,
                "donated": r.get::<_, Option<i64>>(8)?,
                "status": r.get::<_, String>(9)?,
                "acceptedAt": r.get::<_, Option<String>>(10)?,
                "closedAt": r.get::<_, Option<String>>(11)?,
            }))
        }) {
            for row in rows.flatten() {
                out.missions.push(row);
            }
        }
    }

    // 7. Cockpit incidents
    if let Ok(mut stmt) = conn.prepare(
        "SELECT id, timestamp, kind, system_name, body_name, station_name, detail_json, repeat_count
         FROM cockpit_incidents
         WHERE kind LIKE ?1 ESCAPE '\\'
            OR COALESCE(system_name, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(body_name, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(station_name, '') LIKE ?1 ESCAPE '\\'
            OR detail_json LIKE ?1 ESCAPE '\\'
         ORDER BY timestamp DESC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "timestamp": r.get::<_, String>(1)?,
                "kind": r.get::<_, String>(2)?,
                "systemName": r.get::<_, Option<String>>(3)?,
                "bodyName": r.get::<_, Option<String>>(4)?,
                "stationName": r.get::<_, Option<String>>(5)?,
                "detailJson": r.get::<_, String>(6)?,
                "repeatCount": r.get::<_, i64>(7)?,
            }))
        }) {
            for row in rows.flatten() {
                out.incidents.push(row);
            }
        }
    }

    // 8. Fleet carriers & carrier jump schedule
    if let Ok(mut stmt) = conn.prepare(
        "SELECT market_id, callsign, name, current_system, tritium
         FROM fleet_carriers
         WHERE callsign LIKE ?1 ESCAPE '\\'
            OR COALESCE(name, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(current_system, '') LIKE ?1 ESCAPE '\\'
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "marketId": r.get::<_, i64>(0)?,
                "callsign": r.get::<_, String>(1)?,
                "name": r.get::<_, Option<String>>(2)?,
                "currentSystem": r.get::<_, Option<String>>(3)?,
                "tritium": r.get::<_, Option<i64>>(4)?,
            }))
        }) {
            for row in rows.flatten() {
                out.carriers.push(row);
            }
        }
    }
    if let Ok(mut stmt) = conn.prepare(
        "SELECT carrier_id, destination_system, destination_body, departure_time, status
         FROM carrier_jump_schedule
         WHERE COALESCE(destination_system, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(destination_body, '') LIKE ?1 ESCAPE '\\'
         ORDER BY requested_at DESC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "carrierId": r.get::<_, i64>(0)?,
                "destinationSystem": r.get::<_, Option<String>>(1)?,
                "destinationBody": r.get::<_, Option<String>>(2)?,
                "departureTime": r.get::<_, String>(3)?,
                "status": r.get::<_, String>(4)?,
            }))
        }) {
            for row in rows.flatten() {
                out.carrier_jumps.push(row);
            }
        }
    }

    // 9. Hired NPC crew
    if let Ok(mut stmt) = conn.prepare(
        "SELECT crew_id, name, role, status, wages_paid_total, last_seen_at
         FROM npc_crew_members
         WHERE name LIKE ?1 ESCAPE '\\' OR COALESCE(role, '') LIKE ?1 ESCAPE '\\'
         ORDER BY last_seen_at DESC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "crewId": r.get::<_, i64>(0)?,
                "name": r.get::<_, String>(1)?,
                "role": r.get::<_, Option<String>>(2)?,
                "status": r.get::<_, String>(3)?,
                "wagesPaidTotal": r.get::<_, i64>(4)?,
                "lastSeenAt": r.get::<_, String>(5)?,
            }))
        }) {
            for row in rows.flatten() {
                out.crew.push(row);
            }
        }
    }

    // 10. Pilot cost events
    if let Ok(mut stmt) = conn.prepare(
        "SELECT timestamp, category, amount, faction, detail
         FROM pilot_cost_events
         WHERE category LIKE ?1 ESCAPE '\\'
            OR COALESCE(faction, '') LIKE ?1 ESCAPE '\\'
            OR COALESCE(detail, '') LIKE ?1 ESCAPE '\\'
         ORDER BY timestamp DESC
         LIMIT ?2",
    ) {
        if let Ok(rows) = stmt.query_map(params![pat, cap], |r| {
            Ok(json!({
                "timestamp": r.get::<_, String>(0)?,
                "category": r.get::<_, String>(1)?,
                "amount": r.get::<_, i64>(2)?,
                "faction": r.get::<_, Option<String>>(3)?,
                "detail": r.get::<_, Option<String>>(4)?,
            }))
        }) {
            for row in rows.flatten() {
                out.costs.push(row);
            }
        }
    }

    out.total_matches = out.npcs.len()
        + out.systems.len()
        + out.bodies.len()
        + out.stations.len()
        + out.factions.len()
        + out.missions.len()
        + out.incidents.len()
        + out.carriers.len()
        + out.carrier_jumps.len()
        + out.crew.len()
        + out.costs.len();

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    #[test]
    fn plan69_lookup_entity_fans_out_across_npc_missions_and_incidents() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        crate::db::ensure_npc_encounters_schema(&conn).unwrap();
        crate::db::ensure_incidents_schema(&conn).unwrap();

        conn.execute(
            "INSERT INTO npc_encounters (
                encounter_id, npc_key, npc_kind, pilot_name_token, npc_name,
                pilot_rank, ship, ship_localised, faction, legal_status, bounty,
                first_seen_at, last_seen_at, updated_at
             ) VALUES (
                'enc-ariel-1', 'ariel', 'trader', '$npc_name_decorate:#name=ARIEL;', 'ARIEL',
                'Dangerous', 'type9', 'Type-9 Heavy', 'YKE Technologies', 'Clean', 0,
                '2026-12-28T20:33:00Z', '2026-12-28T20:33:20Z', '2026-12-28T20:33:20Z'
             )",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO pilot_missions (mission_id, localised_name, faction, destination_station, status, updated_at)
             VALUES ('m-99', 'Deliver 81 Tea to Evangelisti Reach', 'YKE Technologies', 'Evangelisti Reach', 'active', '2026-12-28T20:30:00Z')",
            [],
        )
        .unwrap();

        let ariel = lookup_journal_entity(&conn, "Ariel", Some(10)).unwrap();
        assert_eq!(ariel.npcs.len(), 1);
        assert_eq!(ariel.npc_dossiers.len(), 1);
        assert!(ariel.total_matches >= 1);

        let yke = lookup_journal_entity(&conn, "YKE Technologies", Some(10)).unwrap();
        assert!(!yke.npcs.is_empty());
        assert!(!yke.missions.is_empty());

        assert!(lookup_journal_entity(&conn, "   ", None).is_err());
    }
}
