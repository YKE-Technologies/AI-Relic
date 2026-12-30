//! Plan 50: Real-Data Colony Reach Query (15–30 LY Trailblazers Expansion Bubble).
//!
//! Queries Spansh's public one-way read-only system search endpoint around a given
//! galactic coordinate anchor to discover real neighboring star systems (and whether
//! they are uncolonized / claimable, in-progress, or already colonized).
//!
//! Hard rules:
//! - Zero hallucinated stars: every returned candidate comes from real Spansh or
//!   locally cached SQLite data.
//! - Local-Only Mode: makes zero outbound HTTP requests and returns only real
//!   locally known `managed_systems` within radius with `online_paused = true`.

use crate::db;
use crate::sourcing::regions::dist_ly;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const SPANSH_SYSTEMS_SEARCH_URL: &str = "https://spansh.co.uk/api/systems/search";
const DEFAULT_RADIUS_LY: f64 = 15.0;
const MIN_RADIUS_LY: f64 = 5.0;
const MAX_RADIUS_LY: f64 = 30.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColonyReachCandidate {
    pub system_address: i64,
    pub name: String,
    pub pos_ly: [f64; 3],
    pub distance_ly: f64,
    pub body_count: i64,
    pub population: i64,
    pub primary_economy: Option<String>,
    pub controlling_faction: Option<String>,
    pub star_class: Option<String>,
    pub is_colonised: bool,
    pub is_being_colonised: bool,
    pub readiness_score: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColonyReachResult {
    pub anchor_name: String,
    pub anchor_pos_ly: [f64; 3],
    pub radius_ly: f64,
    pub online_paused: bool,
    pub source: String,
    pub candidates: Vec<ColonyReachCandidate>,
}

/// Deterministic practical colony-readiness score (0..100) using only real Spansh fields:
/// uncolonized bonus, body count (more slots), and proximity to the 15 LY claim anchor.
pub fn compute_readiness_score(
    body_count: i64,
    distance_ly: f64,
    is_colonised: bool,
    is_being_colonised: bool,
) -> i64 {
    if is_colonised {
        return 0;
    }
    let mut score: i64 = if is_being_colonised { 20 } else { 50 };
    score += (body_count.clamp(0, 40) as f64 * 0.9).round() as i64;
    if distance_ly <= 15.0 {
        score += ((15.0 - distance_ly).max(0.0) * 0.9).round() as i64;
    }
    score.clamp(0, 100)
}

pub fn parse_spansh_reach_response(
    payload: &Value,
    anchor_pos_ly: [f64; 3],
    radius_ly: f64,
    uncolonized_only: bool,
) -> Vec<ColonyReachCandidate> {
    let Some(results) = payload.get("results").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in results {
        let Some(id64) = item.get("id64").and_then(Value::as_i64) else {
            continue;
        };
        let Some(name) = item
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let (Some(x), Some(y), Some(z)) = (
            item.get("x").and_then(Value::as_f64),
            item.get("y").and_then(Value::as_f64),
            item.get("z").and_then(Value::as_f64),
        ) else {
            continue;
        };
        // Never plot non-Sol (0, 0, 0) placeholders
        if x == 0.0 && y == 0.0 && z == 0.0 && !name.eq_ignore_ascii_case("Sol") {
            continue;
        }
        let pos = [x, y, z];
        let d = dist_ly(anchor_pos_ly, pos);
        if d > radius_ly + 0.05 || d < 0.01 {
            continue;
        }
        let population = item.get("population").and_then(Value::as_i64).unwrap_or(0);
        let body_count = item.get("body_count").and_then(Value::as_i64).unwrap_or(0);
        let is_being_colonised = item
            .get("system_is_being_colonised")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let is_colonised = item
            .get("system_is_colonised")
            .and_then(Value::as_bool)
            .unwrap_or(population > 0);
        if uncolonized_only && (is_colonised || population > 0) {
            continue;
        }
        let primary_economy = item
            .get("primary_economy")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let controlling_faction = item
            .get("controlling_faction")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let star_class = item
            .get("main_star")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let readiness_score =
            compute_readiness_score(body_count, d, is_colonised, is_being_colonised);
        out.push(ColonyReachCandidate {
            system_address: id64,
            name: name.to_string(),
            pos_ly: pos,
            distance_ly: (d * 100.0).round() / 100.0,
            body_count,
            population,
            primary_economy,
            controlling_faction,
            star_class,
            is_colonised,
            is_being_colonised,
            readiness_score,
        });
    }
    out.sort_by(|a, b| {
        a.distance_ly
            .partial_cmp(&b.distance_ly)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.name.cmp(&b.name))
    });
    out
}

pub fn local_reach_fallback(
    conn: &Connection,
    anchor_name: &str,
    anchor_pos_ly: [f64; 3],
    radius_ly: f64,
    uncolonized_only: bool,
) -> Result<ColonyReachResult, String> {
    let systems = db::list_managed_systems(conn)?;
    let mut candidates = Vec::new();
    for s in systems {
        let pos = s.star_pos_ly;
        if pos[0] == 0.0 && pos[1] == 0.0 && pos[2] == 0.0 && !s.name.eq_ignore_ascii_case("Sol") {
            continue;
        }
        let d = dist_ly(anchor_pos_ly, pos);
        if d < 0.01 || d > radius_ly + 0.05 {
            continue;
        }
        let is_colonised = s.population > 0;
        if uncolonized_only && is_colonised {
            continue;
        }
        let readiness_score = compute_readiness_score(s.body_count, d, is_colonised, false);
        candidates.push(ColonyReachCandidate {
            system_address: s.system_address,
            name: s.name,
            pos_ly: pos,
            distance_ly: (d * 100.0).round() / 100.0,
            body_count: s.body_count,
            population: s.population,
            primary_economy: if s.primary_economy.trim().is_empty() {
                None
            } else {
                Some(s.primary_economy)
            },
            controlling_faction: if s.overseen_faction.trim().is_empty() {
                None
            } else {
                Some(s.overseen_faction)
            },
            star_class: None,
            is_colonised,
            is_being_colonised: false,
            readiness_score,
        });
    }
    candidates.sort_by(|a, b| {
        a.distance_ly
            .partial_cmp(&b.distance_ly)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    Ok(ColonyReachResult {
        anchor_name: anchor_name.to_string(),
        anchor_pos_ly,
        radius_ly,
        online_paused: true,
        source: "local_only".to_string(),
        candidates,
    })
}

pub async fn fetch_spansh_colony_reach(
    anchor_name: &str,
    anchor_pos_ly: [f64; 3],
    radius_ly: Option<f64>,
    uncolonized_only: bool,
) -> Result<ColonyReachResult, String> {
    let radius = radius_ly
        .unwrap_or(DEFAULT_RADIUS_LY)
        .clamp(MIN_RADIUS_LY, MAX_RADIUS_LY);

    let body = json!({
        "reference_coords": {
            "x": anchor_pos_ly[0],
            "y": anchor_pos_ly[1],
            "z": anchor_pos_ly[2]
        },
        "filters": {
            "distance": {
                "min": "0",
                "max": format!("{radius:.2}")
            }
        },
        "sort": [
            { "distance": { "direction": "asc" } }
        ],
        "size": 100,
        "page": 0
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .user_agent("AI-Relic/1.2 (YKE Technologies; read-only)")
        .build()
        .map_err(|e| format!("build spansh client: {e}"))?;

    let resp = client
        .post(SPANSH_SYSTEMS_SEARCH_URL)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("spansh colony reach request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("spansh colony reach HTTP {}", resp.status()));
    }
    let payload: Value = resp
        .json()
        .await
        .map_err(|e| format!("decode spansh colony reach JSON: {e}"))?;

    let candidates = parse_spansh_reach_response(&payload, anchor_pos_ly, radius, uncolonized_only);
    Ok(ColonyReachResult {
        anchor_name: anchor_name.to_string(),
        anchor_pos_ly,
        radius_ly: radius,
        online_paused: false,
        source: "spansh".to_string(),
        candidates,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plan50_parses_spansh_reach_enforces_radius_and_filters_uncolonized() {
        let anchor = [-253.4375, 138.15625, 47.375];
        let payload = json!({
            "results": [
                {
                    "id64": 101,
                    "name": "Uncolonized Neighbor",
                    "x": -258.0, "y": 139.0, "z": 48.0,
                    "population": 0,
                    "body_count": 24,
                    "system_is_colonised": false,
                    "system_is_being_colonised": false,
                    "main_star": "K (Yellow-Orange) Star"
                },
                {
                    "id64": 102,
                    "name": "Already Colonised Neighbor",
                    "x": -255.0, "y": 138.0, "z": 47.0,
                    "population": 50000,
                    "body_count": 12,
                    "system_is_colonised": true,
                    "controlling_faction": "YKE Technologies"
                },
                {
                    "id64": 103,
                    "name": "Zero Coords Placeholder",
                    "x": 0.0, "y": 0.0, "z": 0.0,
                    "population": 0,
                    "body_count": 5
                },
                {
                    "id64": 104,
                    "name": "Too Far System",
                    "x": -280.0, "y": 138.0, "z": 47.0,
                    "population": 0,
                    "body_count": 18
                }
            ]
        });

        let all = parse_spansh_reach_response(&payload, anchor, 15.0, false);
        assert_eq!(all.len(), 2, "must exclude (0,0,0) and >15 LY systems");
        assert_eq!(all[0].name, "Already Colonised Neighbor");
        assert_eq!(all[1].name, "Uncolonized Neighbor");
        assert!(all[1].readiness_score > 60);

        let uncol = parse_spansh_reach_response(&payload, anchor, 15.0, true);
        assert_eq!(uncol.len(), 1);
        assert_eq!(uncol[0].name, "Uncolonized Neighbor");
    }
}
