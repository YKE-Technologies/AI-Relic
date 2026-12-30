//! Plan 79 (M79.1): Journal parser for `visited_systems` and `recent_jumps`.
//!
//! Captures real galactic coordinates, economy, security, allegiance, population,
//! controlling faction, and Powerplay fields from `FSDJump` and `Location` events.
//! Local SQLite only, zero network calls.

use crate::db::{self, VisitedSystemUpsert};
use rusqlite::Connection;
use serde_json::Value;

pub fn is_galaxy_journal_event(name: &str) -> bool {
    matches!(name, "FSDJump" | "Location")
}

fn s<'a>(ev: &'a Value, key: &str) -> Option<&'a str> {
    ev.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
}

fn parse_star_pos(ev: &Value) -> Option<[f64; 3]> {
    let arr = ev.get("StarPos")?.as_array()?;
    if arr.len() < 3 {
        return None;
    }
    Some([arr[0].as_f64()?, arr[1].as_f64()?, arr[2].as_f64()?])
}

pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    if !is_galaxy_journal_event(event_name) {
        return Ok(false);
    }
    let Some(name) = s(ev, "StarSystem") else {
        return Ok(false);
    };
    let Some(system_address) = ev.get("SystemAddress").and_then(Value::as_i64) else {
        return Ok(false);
    };
    let Some(pos_ly) = parse_star_pos(ev) else {
        return Ok(false);
    };
    if pos_ly[0] == 0.0 && pos_ly[1] == 0.0 && pos_ly[2] == 0.0 && !name.eq_ignore_ascii_case("Sol")
    {
        return Ok(false);
    }

    let controlling_faction = ev
        .get("SystemFaction")
        .and_then(|v| v.get("Name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty());

    let powers_json = ev
        .get("Powers")
        .filter(|v| v.is_array() && !v.as_array().map(|a| a.is_empty()).unwrap_or(true))
        .map(|v| v.to_string());

    let is_jump = event_name == "FSDJump";
    db::upsert_visited_system(
        conn,
        &VisitedSystemUpsert {
            system_address,
            name,
            pos_ly,
            allegiance: s(ev, "SystemAllegiance"),
            economy: s(ev, "SystemEconomy_Localised").or_else(|| s(ev, "SystemEconomy")),
            second_economy: s(ev, "SystemSecondEconomy_Localised")
                .or_else(|| s(ev, "SystemSecondEconomy")),
            government: s(ev, "SystemGovernment_Localised").or_else(|| s(ev, "SystemGovernment")),
            security: s(ev, "SystemSecurity_Localised").or_else(|| s(ev, "SystemSecurity")),
            population: ev.get("Population").and_then(Value::as_i64).unwrap_or(0),
            controlling_faction,
            controlling_power: s(ev, "ControllingPower"),
            powerplay_state: s(ev, "PowerplayState"),
            powers_json: powers_json.as_deref(),
            timestamp: ts,
            increment_visit: is_jump,
        },
    )?;

    if is_jump {
        let jump_dist = ev.get("JumpDist").and_then(Value::as_f64);
        let fuel_used = ev.get("FuelUsed").and_then(Value::as_f64);
        db::record_recent_jump(conn, ts, system_address, name, pos_ly, jump_dist, fuel_used)?;
    }

    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    #[test]
    fn plan79_tracks_visited_systems_powerplay_and_jump_trail_from_journals() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let loc: Value = serde_json::from_str(
            r#"{"timestamp":"2026-12-28T23:12:22Z","event":"Location","StarSystem":"HIP 88323","SystemAddress":560182888811,"StarPos":[-253.4375,138.15625,47.375],"SystemAllegiance":"Independent","SystemEconomy_Localised":"Refinery","SystemSecurity_Localised":"Low","Population":105000000,"SystemFaction":{"Name":"YKE Technologies"}}"#,
        )
        .unwrap();
        let jump: Value = serde_json::from_str(
            r#"{"timestamp":"2026-12-28T23:55:43Z","event":"FSDJump","StarSystem":"Col 285 Sector OO-Q d5-57","SystemAddress":1968948939123,"StarPos":[-221.03125,135.09375,64.40625],"SystemAllegiance":"Alliance","SystemEconomy_Localised":"High Tech","SystemSecurity_Localised":"High","Population":250000,"ControllingPower":"Edmund Mahon","PowerplayState":"Fortified","Powers":["Edmund Mahon"],"JumpDist":36.8,"FuelUsed":4.2}"#,
        )
        .unwrap();

        assert!(handle_event(&conn, "Location", &loc, "2026-12-28T23:12:22Z").unwrap());
        assert!(handle_event(&conn, "FSDJump", &jump, "2026-12-28T23:55:43Z").unwrap());

        let ctx = db::load_galaxy_journal_context(&conn).unwrap();
        assert_eq!(ctx.visited_systems.len(), 2);
        assert_eq!(ctx.recent_jumps.len(), 1);
        assert_eq!(ctx.recent_jumps[0].system_name, "Col 285 Sector OO-Q d5-57");
        assert_eq!(ctx.recent_jumps[0].jump_dist, Some(36.8));

        let col = ctx
            .visited_systems
            .iter()
            .find(|v| v.system_address == 1968948939123)
            .unwrap();
        assert_eq!(col.controlling_power.as_deref(), Some("Edmund Mahon"));
        assert_eq!(col.powerplay_state.as_deref(), Some("Fortified"));
        assert_eq!(col.economy.as_deref(), Some("High Tech"));
        assert!(ctx.live_ship.is_some());
    }
}
