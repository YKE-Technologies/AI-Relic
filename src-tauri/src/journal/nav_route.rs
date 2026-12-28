//! Plan 42: plotted route & jump progress.
//!
//! Reads the game's `NavRoute.json` companion file and tracks route progress from the
//! `NavRoute`, `NavRouteClear`, `FSDTarget`, hyperspace `StartJump` and `FSDJump` journal events.
//! The current route lives in local `app_settings` under `nav_route_current` (current route only,
//! no history, zero network calls).

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

pub const NAV_ROUTE_SETTING_KEY: &str = "nav_route_current";
pub const NAV_ROUTE_BACKFILL_KEY: &str = "nav_route_backfill_v1";

pub fn is_nav_route_event(name: &str) -> bool {
    matches!(name, "NavRouteClear" | "FSDTarget" | "StartJump" | "FSDJump")
}

pub fn apply_route_event_pub(state: &mut NavRouteState, event_name: &str, ev: &Value, ts: &str) {
    apply_route_event(state, event_name, ev, ts);
}

pub fn finalize_backfill(conn: &Connection, dir: &Path, mut state: NavRouteState) -> Result<(), String> {
    if let Ok(raw) = fs::read_to_string(dir.join("NavRoute.json")) {
        if let Some(file) = parse_nav_route_json(&raw) {
            apply_nav_route_file(&mut state, &file);
        }
    }
    save_state(conn, &state)?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES (?1, 'true') ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![NAV_ROUTE_BACKFILL_KEY],
    )
    .map_err(|e| format!("store nav route backfill flag: {e}"))?;
    Ok(())
}

/// One plotted hop from `NavRoute.json`. `star_pos` is Elite left-handed galactic LY [x, y, z].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteHop {
    pub star_system: String,
    pub system_address: i64,
    pub star_pos: [f64; 3],
    pub star_class: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RouteTarget {
    pub name: String,
    pub system_address: Option<i64>,
    pub star_class: Option<String>,
}

/// Persisted current-route state (stored as JSON in app_settings).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct NavRouteState {
    pub hops: Vec<RouteHop>,
    pub plotted_at: Option<String>,
    pub next_target: Option<RouteTarget>,
    pub remaining_jumps: Option<i64>,
    pub updated_at: Option<String>,
    /// True after NavRouteClear (or an empty NavRoute.json) until a newer route is plotted.
    pub cleared: bool,
    pub cleared_at: Option<String>,
    /// Destination of the hyperspace jump currently in progress (cleared on FSDJump).
    pub pending_jump: Option<RouteTarget>,
    /// True once an FSDTarget updated `remaining_jumps` after the pending StartJump.
    pub progress_seen_in_jump: bool,
    pub last_jump_dist: Option<f64>,
    pub last_fuel_used: Option<f64>,
}

/// Frontend-facing view (camelCase).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavRouteSnapshot {
    pub active: bool,
    pub hops: Vec<RouteHop>,
    pub plotted_at: Option<String>,
    pub next_target: Option<RouteTarget>,
    pub next_star_class: Option<String>,
    pub next_scoopable: bool,
    pub remaining_jumps: Option<i64>,
    pub destination: Option<String>,
    pub destination_star_class: Option<String>,
    pub pending_jump: Option<RouteTarget>,
    pub last_jump_dist: Option<f64>,
    pub last_fuel_used: Option<f64>,
    pub updated_at: Option<String>,
}

/// K, G, B, F, O, A, M main-sequence stars are fuel scoopable.
pub fn is_scoopable_star_class(star_class: &str) -> bool {
    let c = star_class.trim();
    c.len() == 1
        && matches!(
            c.to_ascii_uppercase().as_str(),
            "K" | "G" | "B" | "F" | "O" | "A" | "M"
        )
}

pub fn load_state(conn: &Connection) -> NavRouteState {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            params![NAV_ROUTE_SETTING_KEY],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    raw.and_then(|s| serde_json::from_str::<NavRouteState>(&s).ok())
        .unwrap_or_default()
}

fn save_state(conn: &Connection, state: &NavRouteState) -> Result<(), String> {
    let encoded =
        serde_json::to_string(state).map_err(|e| format!("encode nav route state: {e}"))?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![NAV_ROUTE_SETTING_KEY, encoded],
    )
    .map_err(|e| format!("store nav route state: {e}"))?;
    Ok(())
}

fn clear_route(state: &mut NavRouteState, ts: Option<&str>) {
    state.hops.clear();
    state.next_target = None;
    state.remaining_jumps = None;
    state.pending_jump = None;
    state.progress_seen_in_jump = false;
    state.plotted_at = None;
    state.cleared = true;
    if let Some(t) = ts {
        state.cleared_at = Some(t.to_string());
        state.updated_at = Some(t.to_string());
    }
}

/// Result of parsing NavRoute.json.
#[derive(Debug, Clone, PartialEq)]
pub struct NavRouteFile {
    pub timestamp: Option<String>,
    pub hops: Vec<RouteHop>,
}

/// Parses NavRoute.json. Returns None for empty or partially written content (caller keeps
/// the previous route). An empty `Route` array parses to zero hops.
pub fn parse_nav_route_json(raw: &str) -> Option<NavRouteFile> {
    let trimmed = raw.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return None;
    }
    let val: Value = serde_json::from_str(trimmed).ok()?;
    let route = val.get("Route")?.as_array()?;
    let mut hops = Vec::with_capacity(route.len());
    for item in route {
        let star_system = item.get("StarSystem").and_then(Value::as_str)?.to_string();
        let system_address = item
            .get("SystemAddress")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let pos = item.get("StarPos").and_then(Value::as_array)?;
        if pos.len() < 3 {
            return None;
        }
        let star_pos = [pos[0].as_f64()?, pos[1].as_f64()?, pos[2].as_f64()?];
        let star_class = item
            .get("StarClass")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        hops.push(RouteHop {
            star_system,
            system_address,
            star_pos,
            star_class,
        });
    }
    Some(NavRouteFile {
        timestamp: val
            .get("timestamp")
            .and_then(Value::as_str)
            .map(str::to_string),
        hops,
    })
}

fn ts_after(a: Option<&str>, b: Option<&str>) -> bool {
    match (a, b) {
        (Some(x), Some(y)) => x > y,
        (Some(_), None) => true,
        _ => false,
    }
}

fn target_from_hop(hop: &RouteHop) -> RouteTarget {
    RouteTarget {
        name: hop.star_system.clone(),
        system_address: Some(hop.system_address),
        star_class: Some(hop.star_class.clone()),
    }
}

/// Applies a parsed NavRoute.json to state. Returns true when state changed.
pub fn apply_nav_route_file(state: &mut NavRouteState, file: &NavRouteFile) -> bool {
    let before = state.clone();
    if file.hops.is_empty() {
        // Empty file wins over stored state.
        if !state.cleared || !state.hops.is_empty() || state.remaining_jumps.is_some() {
            clear_route(state, file.timestamp.as_deref());
        }
    } else if state.cleared && !ts_after(file.timestamp.as_deref(), state.cleared_at.as_deref()) {
        // Stale file written before the clear; keep the cleared state.
    } else {
        if state.hops != file.hops {
            // Any change to the hop list is a newly plotted route. First hop is the start
            // system, so jumps = hops - 1. A following FSDTarget overrides with the live count.
            state.hops = file.hops.clone();
            state.plotted_at = file.timestamp.clone();
            state.remaining_jumps = Some((file.hops.len() as i64 - 1).max(0));
            state.next_target = file.hops.get(1).map(target_from_hop);
            state.pending_jump = None;
            state.progress_seen_in_jump = false;
        }
        state.cleared = false;
        if let Some(t) = &file.timestamp {
            state.updated_at = Some(t.clone());
        }
    }
    before != *state
}

/// Reads `NavRoute.json` from the journal directory and stores it. A missing file leaves the
/// stored route alone; partial writes are rejected and keep the previous route.
pub fn read_nav_route_file(conn: &Connection, dir: &Path) -> Result<bool, String> {
    let path = dir.join("NavRoute.json");
    if !path.exists() {
        return Ok(false);
    }
    let Ok(raw) = fs::read_to_string(&path) else {
        return Ok(false);
    };
    let Some(file) = parse_nav_route_json(&raw) else {
        return Ok(false);
    };
    let mut state = load_state(conn);
    if apply_nav_route_file(&mut state, &file) {
        save_state(conn, &state)?;
        return Ok(true);
    }
    Ok(false)
}

fn target_from_event(ev: &Value, name_key: &str) -> Option<RouteTarget> {
    let name = ev.get(name_key).and_then(Value::as_str)?.to_string();
    Some(RouteTarget {
        name,
        system_address: ev.get("SystemAddress").and_then(Value::as_i64),
        star_class: ev
            .get("StarClass")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

/// Applies one journal event to route state in memory. Returns true if state may have changed.
pub fn apply_route_event(
    state: &mut NavRouteState,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> bool {
    match event_name {
        "NavRouteClear" => {
            clear_route(state, Some(ts));
            true
        }
        "FSDTarget" => {
            let Some(remaining) = ev.get("RemainingJumpsInRoute").and_then(Value::as_i64) else {
                // Manual target without a plotted route: ignore.
                return false;
            };
            // A plotted route exists in game even if the file has not been read yet.
            state.cleared = false;
            state.remaining_jumps = Some(remaining.max(0));
            if let Some(t) = target_from_event(ev, "Name") {
                state.next_target = Some(t);
            }
            if state.pending_jump.is_some() {
                state.progress_seen_in_jump = true;
            }
            state.updated_at = Some(ts.to_string());
            true
        }
        "StartJump" => {
            let jump_type = ev.get("JumpType").and_then(Value::as_str).unwrap_or("");
            if !jump_type.eq_ignore_ascii_case("Hyperspace") {
                return false;
            }
            // Taxi jumps still advance the route.
            state.pending_jump = target_from_event(ev, "StarSystem");
            state.progress_seen_in_jump = false;
            state.pending_jump.is_some()
        }
        "FSDJump" => {
            if let Some(d) = ev.get("JumpDist").and_then(Value::as_f64) {
                state.last_jump_dist = Some(d);
            }
            if let Some(f) = ev.get("FuelUsed").and_then(Value::as_f64) {
                state.last_fuel_used = Some(f);
            }
            let arrived_addr = ev.get("SystemAddress").and_then(Value::as_i64);
            let arrived_name = ev.get("StarSystem").and_then(Value::as_str);
            let was_hyperspace = state.pending_jump.take().is_some();
            let route_active =
                !state.cleared && (state.remaining_jumps.is_some() || state.hops.len() > 1);
            if was_hyperspace && route_active && !state.progress_seen_in_jump {
                // No FSDTarget arrived during the jump: advance progress ourselves.
                if let Some(r) = state.remaining_jumps {
                    state.remaining_jumps = Some((r - 1).max(0));
                }
                if let Some(idx) = state.hops.iter().position(|h| {
                    (arrived_addr.is_some() && Some(h.system_address) == arrived_addr)
                        || arrived_name
                            .map(|n| n.eq_ignore_ascii_case(&h.star_system))
                            .unwrap_or(false)
                }) {
                    state.next_target = state.hops.get(idx + 1).map(target_from_hop);
                }
            }
            state.progress_seen_in_jump = false;
            state.updated_at = Some(ts.to_string());
            true
        }
        _ => false,
    }
}

/// Journal hook called from `apply_journal_event`. Never fails ingest.
pub fn handle_journal_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
) -> bool {
    if !matches!(
        event_name,
        "NavRouteClear" | "FSDTarget" | "StartJump" | "FSDJump"
    ) {
        return false;
    }
    let mut state = load_state(conn);
    let before = state.clone();
    apply_route_event(&mut state, event_name, ev, ts);
    if before != state {
        let _ = save_state(conn, &state);
        return true;
    }
    false
}

fn is_journal_log_filename(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// Plan 42 D3: one-time restore of the latest route state from existing journals.
/// Replays only route events in memory and never reads or writes `journal_cursor`.
pub fn backfill_latest_route_once(conn: &Connection, dir: &Path) -> Result<bool, String> {
    let done: Option<String> = conn
        .query_row(
            "SELECT value_json FROM app_settings WHERE key = ?1",
            params![NAV_ROUTE_BACKFILL_KEY],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("read nav route backfill flag: {e}"))?;
    if done.is_some() {
        return Ok(false);
    }
    let mut files: Vec<String> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|n| is_journal_log_filename(n))
                .collect()
        })
        .unwrap_or_default();
    files.sort();

    let mut state = NavRouteState::default();
    for name in files {
        let Ok(text) = fs::read_to_string(dir.join(&name)) else {
            continue;
        };
        for line in text.lines() {
            let t = line.trim();
            if !(t.contains("\"NavRouteClear\"")
                || t.contains("\"FSDTarget\"")
                || t.contains("\"StartJump\"")
                || t.contains("\"FSDJump\""))
            {
                continue;
            }
            let Ok(ev) = serde_json::from_str::<Value>(t) else {
                continue;
            };
            let Some(event_name) = ev.get("event").and_then(Value::as_str) else {
                continue;
            };
            let ts = ev
                .get("timestamp")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            apply_route_event(&mut state, event_name, &ev, &ts);
        }
    }
    if let Ok(raw) = fs::read_to_string(dir.join("NavRoute.json")) {
        if let Some(file) = parse_nav_route_json(&raw) {
            apply_nav_route_file(&mut state, &file);
        }
    }
    save_state(conn, &state)?;
    conn.execute(
        "INSERT INTO app_settings (key, value_json) VALUES (?1, 'true') ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![NAV_ROUTE_BACKFILL_KEY],
    )
    .map_err(|e| format!("store nav route backfill flag: {e}"))?;
    Ok(true)
}

fn hop_matches_target(hop: &RouteHop, t: &RouteTarget) -> bool {
    match t.system_address {
        Some(a) if a != 0 && hop.system_address != 0 => hop.system_address == a,
        _ => hop.star_system.eq_ignore_ascii_case(&t.name),
    }
}

fn same_target(a: &RouteTarget, b: &RouteTarget) -> bool {
    match (a.system_address, b.system_address) {
        (Some(x), Some(y)) if x != 0 && y != 0 => x == y,
        _ => a.name.eq_ignore_ascii_case(&b.name),
    }
}

/// Builds the snapshot view. Returns None when no route is plotted.
pub fn load_nav_route_snapshot(conn: &Connection) -> Option<NavRouteSnapshot> {
    let state = load_state(conn);
    if state.cleared {
        return None;
    }
    let has_route = state.hops.len() > 1 || state.remaining_jumps.unwrap_or(0) > 0;
    if !has_route {
        return None;
    }
    // Next hop: prefer the live FSDTarget. While a hyperspace jump is under way the in-jump
    // FSDTarget already points at the hop after the jump destination, so show the destination.
    let mut next = state.next_target.clone();
    if let Some(p) = &state.pending_jump {
        let points_elsewhere = next
            .as_ref()
            .map(|n| !same_target(n, p))
            .unwrap_or(true);
        if points_elsewhere {
            next = Some(p.clone());
        }
    }
    if next.is_none() {
        next = state.hops.get(1).map(target_from_hop);
    }
    let next_star_class = next.as_ref().and_then(|n| {
        n.star_class
            .clone()
            .filter(|s| !s.is_empty())
            .or_else(|| {
                state
                    .hops
                    .iter()
                    .find(|h| hop_matches_target(h, n))
                    .map(|h| h.star_class.clone())
            })
    });
    let last = state.hops.last();
    Some(NavRouteSnapshot {
        active: true,
        plotted_at: state.plotted_at.clone(),
        next_scoopable: next_star_class
            .as_deref()
            .map(is_scoopable_star_class)
            .unwrap_or(false),
        next_star_class,
        destination: last.map(|h| h.star_system.clone()),
        destination_star_class: last.map(|h| h.star_class.clone()),
        next_target: next,
        remaining_jumps: state.remaining_jumps,
        pending_jump: state.pending_jump.clone(),
        last_jump_dist: state.last_jump_dist,
        last_fuel_used: state.last_fuel_used,
        updated_at: state.updated_at.clone(),
        hops: state.hops,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIVE_HOPS: &str = r#"{ "timestamp":"2026-12-28T01:00:00Z", "event":"NavRoute", "Route":[
        { "StarSystem":"HIP 88323", "SystemAddress":560182888811, "StarPos":[-253.4375,138.15625,47.375], "StarClass":"F" },
        { "StarSystem":"Col 285 Sector A", "SystemAddress":11, "StarPos":[-240.0,130.0,40.0], "StarClass":"K" },
        { "StarSystem":"Col 285 Sector B", "SystemAddress":12, "StarPos":[-230.0,120.0,35.0], "StarClass":"L" },
        { "StarSystem":"Col 285 Sector C", "SystemAddress":13, "StarPos":[-220.0,110.0,30.0], "StarClass":"M" },
        { "StarSystem":"HIP 88536", "SystemAddress":628902365547, "StarPos":[-210.0,100.0,25.0], "StarClass":"F" }
    ] }"#;

    fn ev(s: &str) -> Value {
        serde_json::from_str(s).unwrap()
    }

    fn plotted() -> NavRouteState {
        let mut s = NavRouteState::default();
        apply_nav_route_file(&mut s, &parse_nav_route_json(FIVE_HOPS).unwrap());
        s
    }

    #[test]
    fn parses_five_hop_nav_route_with_star_pos() {
        let f = parse_nav_route_json(FIVE_HOPS).unwrap();
        assert_eq!(f.hops.len(), 5);
        assert_eq!(f.hops[0].star_system, "HIP 88323");
        assert_eq!(f.hops[1].star_pos, [-240.0, 130.0, 40.0]);
        assert_eq!(f.hops[4].star_class, "F");
        let s = plotted();
        assert_eq!(s.remaining_jumps, Some(4));
        assert_eq!(s.next_target.as_ref().unwrap().name, "Col 285 Sector A");
    }

    #[test]
    fn empty_route_means_no_route_and_partial_is_rejected() {
        let empty = parse_nav_route_json(
            r#"{ "timestamp":"2026-12-28T07:28:01Z", "event":"NavRouteClear", "Route":[ ] }"#,
        )
        .unwrap();
        assert!(empty.hops.is_empty());
        let mut s = plotted();
        assert!(apply_nav_route_file(&mut s, &empty));
        assert!(s.cleared);
        assert!(s.hops.is_empty());

        assert!(parse_nav_route_json(
            r#"{ "timestamp":"2026-12-28T01:00:00Z", "event":"NavRo"#
        )
        .is_none());
        assert!(parse_nav_route_json("").is_none());
    }

    #[test]
    fn partial_file_keeps_previous_route_in_db() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::initialize_schema_and_seed(&conn).unwrap();
        let dir = std::env::temp_dir().join(format!(
            "ai_relic_navroute_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("NavRoute.json"), FIVE_HOPS).unwrap();
        assert!(read_nav_route_file(&conn, &dir).unwrap());
        fs::write(dir.join("NavRoute.json"), "{ \"Route\": [ { \"StarSys").unwrap();
        assert!(!read_nav_route_file(&conn, &dir).unwrap());
        assert_eq!(load_state(&conn).hops.len(), 5);
        let snap = load_nav_route_snapshot(&conn).unwrap();
        assert_eq!(snap.destination.as_deref(), Some("HIP 88536"));
        assert!(snap.next_scoopable);
        let json = serde_json::to_value(&snap).unwrap();
        assert!(json.get("remainingJumps").is_some());
        assert!(json.get("nextStarClass").is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn nav_route_clear_drops_route_and_stale_file_does_not_restore_it() {
        let mut s = plotted();
        apply_route_event(
            &mut s,
            "NavRouteClear",
            &ev(r#"{"timestamp":"2026-12-28T02:00:00Z","event":"NavRouteClear"}"#),
            "2026-12-28T02:00:00Z",
        );
        assert!(s.cleared);
        assert!(s.hops.is_empty());
        // Stale file (older timestamp) must not resurrect the route.
        apply_nav_route_file(&mut s, &parse_nav_route_json(FIVE_HOPS).unwrap());
        assert!(s.cleared);
        // A newer plot does.
        let newer = FIVE_HOPS.replace("2026-12-28T01:00:00Z", "2026-12-28T03:00:00Z");
        apply_nav_route_file(&mut s, &parse_nav_route_json(&newer).unwrap());
        assert!(!s.cleared);
        assert_eq!(s.hops.len(), 5);
    }

    #[test]
    fn fsd_target_records_remaining_jumps() {
        let mut s = NavRouteState::default();
        apply_route_event(
            &mut s,
            "FSDTarget",
            &ev(
                r#"{ "timestamp":"2026-12-12T08:24:53Z", "event":"FSDTarget", "Name":"Col 285 Sector YT-S b19-1", "SystemAddress":2866488485313, "StarClass":"M", "RemainingJumpsInRoute":77 }"#,
            ),
            "2026-12-12T08:24:53Z",
        );
        assert_eq!(s.remaining_jumps, Some(77));
        assert_eq!(
            s.next_target.as_ref().unwrap().star_class.as_deref(),
            Some("M")
        );
        // Manual target without RemainingJumpsInRoute does not create a route.
        let mut m = NavRouteState::default();
        assert!(!apply_route_event(
            &mut m,
            "FSDTarget",
            &ev(
                r#"{ "event":"FSDTarget", "Name":"HIP 88323", "SystemAddress":560182888811, "StarClass":"F" }"#
            ),
            "2026-12-24T03:41:31Z",
        ));
        assert!(m.remaining_jumps.is_none());
    }

    #[test]
    fn route_progress_on_hyperspace_jump_but_not_supercruise() {
        let mut s = plotted();
        // Jump starts toward hop 2; in-jump FSDTarget already reports the following hop.
        apply_route_event(&mut s, "StartJump", &ev(r#"{ "event":"StartJump", "JumpType":"Hyperspace", "Taxi":false, "StarSystem":"Col 285 Sector A", "SystemAddress":11, "StarClass":"K" }"#), "t1");
        apply_route_event(&mut s, "FSDTarget", &ev(r#"{ "event":"FSDTarget", "Name":"Col 285 Sector B", "SystemAddress":12, "StarClass":"L", "RemainingJumpsInRoute":3 }"#), "t2");
        apply_route_event(&mut s, "FSDJump", &ev(r#"{ "event":"FSDJump", "StarSystem":"Col 285 Sector A", "SystemAddress":11, "JumpDist":15.2, "FuelUsed":0.8 }"#), "t3");
        assert_eq!(s.remaining_jumps, Some(3));
        assert_eq!(s.last_jump_dist, Some(15.2));
        assert_eq!(s.last_fuel_used, Some(0.8));
        assert!(s.pending_jump.is_none());

        // Supercruise StartJump does not change progress.
        apply_route_event(
            &mut s,
            "StartJump",
            &ev(r#"{ "event":"StartJump", "JumpType":"Supercruise", "Taxi":false }"#),
            "t4",
        );
        assert_eq!(s.remaining_jumps, Some(3));

        // Hyperspace jump (taxi) with no in-jump FSDTarget: FSDJump decrements once.
        apply_route_event(&mut s, "StartJump", &ev(r#"{ "event":"StartJump", "JumpType":"Hyperspace", "Taxi":true, "StarSystem":"Col 285 Sector B", "SystemAddress":12, "StarClass":"L" }"#), "t5");
        apply_route_event(
            &mut s,
            "FSDJump",
            &ev(r#"{ "event":"FSDJump", "StarSystem":"Col 285 Sector B", "SystemAddress":12 }"#),
            "t6",
        );
        assert_eq!(s.remaining_jumps, Some(2));
        assert_eq!(s.next_target.as_ref().unwrap().name, "Col 285 Sector C");
    }

    #[test]
    fn scoopable_classes() {
        for c in ["K", "G", "B", "F", "O", "A", "M", "k"] {
            assert!(is_scoopable_star_class(c), "{c}");
        }
        for c in ["L", "T", "Y", "N", "D", "TTS", ""] {
            assert!(!is_scoopable_star_class(c), "{c}");
        }
    }
}
