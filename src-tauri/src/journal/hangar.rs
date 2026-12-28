//! Plan 43: Ship Hangar & Stored Modules registry (journal ingest).
//!
//! Tracks the current ship and its fitted modules from `Loadout`, stored ships from
//! `StoredShips`, stored modules from `StoredModules`, and follows swaps, transfers, buys,
//! sales, remote fetches and renames. `ModulesInfo.json` contributes Power / Priority per slot
//! for the current ship. A one-time history backfill replays existing journals into the hangar
//! tables only and never touches `journal_cursor`. Local only; no network calls.

use crate::db;
use chrono::{DateTime, Duration};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::fs;
use std::path::Path;

const CTX_KEY: &str = "hangar_context_v1";

pub const HANGAR_EVENTS: &[&str] = &[
    "Loadout",
    "LoadGame",
    "Location",
    "Docked",
    "Undocked",
    "FSDJump",
    "StoredShips",
    "StoredModules",
    "ShipyardSwap",
    "ShipyardTransfer",
    "ShipyardBuy",
    "ShipyardNew",
    "ShipyardSell",
    "SetUserShipName",
    "ModuleStore",
    "ModuleRetrieve",
    "FetchRemoteModule",
    "ModuleSellRemote",
];

pub fn is_hangar_event(name: &str) -> bool {
    HANGAR_EVENTS.contains(&name)
}

/// Last known commander location, persisted so live ingest and backfill share it.
#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct HangarContext {
    system: Option<String>,
    station: Option<String>,
    market_id: Option<i64>,
    docked: bool,
}

fn load_ctx(conn: &Connection) -> HangarContext {
    db::get_setting_str(conn, CTX_KEY)
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_ctx_pub(conn: &Connection, ctx: &HangarContext) -> Result<(), String> {
    save_ctx(conn, ctx)
}

pub fn reset_for_backfill(conn: &Connection) -> Result<(), String> {
    db::ensure_hangar_schema(conn)?;
    conn.execute_batch(
        "DELETE FROM hangar_ships; DELETE FROM hangar_stored_modules; DELETE FROM hangar_stations;",
    )
    .map_err(|e| format!("reset hangar tables for backfill: {e}"))?;
    db::set_setting_str(conn, CTX_KEY, "")
}

fn save_ctx(conn: &Connection, ctx: &HangarContext) -> Result<(), String> {
    let encoded = serde_json::to_string(ctx).map_err(|e| format!("encode hangar context: {e}"))?;
    db::set_setting_str(conn, CTX_KEY, &encoded)
}

fn s(ev: &Value, key: &str) -> Option<String> {
    ev.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string)
}

fn i(ev: &Value, key: &str) -> Option<i64> {
    ev.get(key).and_then(Value::as_i64)
}

fn f(ev: &Value, key: &str) -> Option<f64> {
    ev.get(key).and_then(Value::as_f64)
}

fn add_seconds(ts: &str, secs: Option<i64>) -> Option<String> {
    let secs = secs?;
    let t = DateTime::parse_from_rfc3339(ts).ok()?;
    Some((t + Duration::seconds(secs.max(0))).to_rfc3339())
}

fn remember_station(
    conn: &Connection,
    market_id: Option<i64>,
    station: Option<&str>,
    system: Option<&str>,
    ts: &str,
) -> Result<(), String> {
    let Some(mid) = market_id else {
        return Ok(());
    };
    if station.is_none() && system.is_none() {
        return Ok(());
    }
    conn.execute(
        "INSERT INTO hangar_stations (market_id, station_name, star_system, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(market_id) DO UPDATE SET
           station_name = COALESCE(excluded.station_name, hangar_stations.station_name),
           star_system = COALESCE(excluded.star_system, hangar_stations.star_system),
           updated_at = excluded.updated_at",
        params![mid, station, system, ts],
    )
    .map_err(|e| format!("remember hangar station: {e}"))?;
    Ok(())
}

fn station_lookup(conn: &Connection, market_id: i64) -> (Option<String>, Option<String>) {
    let cached: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT station_name, star_system FROM hangar_stations WHERE market_id = ?1",
            params![market_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .ok()
        .flatten();
    if let Some(c) = cached {
        if c.0.is_some() {
            return c;
        }
    }
    let from_stations: Option<String> = conn
        .query_row(
            "SELECT name FROM system_stations WHERE market_id = ?1",
            params![market_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    (from_stations, None)
}

/// Creates the ship row if missing. Existing rows keep their data.
fn ensure_ship(conn: &Connection, ship_id: i64, ship_type: Option<&str>, ts: &str) -> Result<(), String> {
    conn.execute(
        "INSERT OR IGNORE INTO hangar_ships (ship_id, ship_type, state, modules_json, updated_at)
         VALUES (?1, ?2, 'stored', '[]', ?3)",
        params![ship_id, ship_type.unwrap_or("unknown"), ts],
    )
    .map_err(|e| format!("ensure hangar ship {ship_id}: {e}"))?;
    if let Some(t) = ship_type {
        conn.execute(
            "UPDATE hangar_ships SET ship_type = ?2 WHERE ship_id = ?1 AND (ship_type = 'unknown' OR ship_type = '')",
            params![ship_id, t],
        )
        .map_err(|e| format!("fill hangar ship type {ship_id}: {e}"))?;
    }
    Ok(())
}

fn ship_state(conn: &Connection, ship_id: i64) -> Option<String> {
    conn.query_row(
        "SELECT state FROM hangar_ships WHERE ship_id = ?1",
        params![ship_id],
        |r| r.get(0),
    )
    .optional()
    .ok()
    .flatten()
}

/// Marks every other 'current' ship as stored where the commander is right now.
fn retire_other_current(conn: &Connection, keep_id: i64, ctx: &HangarContext, ts: &str) -> Result<(), String> {
    let (station, market) = if ctx.docked {
        (ctx.station.clone(), ctx.market_id)
    } else {
        (None, None)
    };
    conn.execute(
        "UPDATE hangar_ships SET state = 'stored',
            location_system = COALESCE(?3, location_system),
            location_station = COALESCE(?4, location_station),
            location_market_id = COALESCE(?5, location_market_id),
            transfer_arrival_at = NULL,
            updated_at = ?6
         WHERE state = 'current' AND ship_id != ?1 AND ?2 = ?2",
        params![keep_id, keep_id, ctx.system, station, market, ts],
    )
    .map_err(|e| format!("retire previous current ship: {e}"))?;
    Ok(())
}

fn set_current_location(conn: &Connection, ctx: &HangarContext, ts: &str) -> Result<(), String> {
    let (station, market) = if ctx.docked {
        (ctx.station.clone(), ctx.market_id)
    } else {
        (None, None)
    };
    conn.execute(
        "UPDATE hangar_ships SET location_system = COALESCE(?1, location_system),
            location_station = ?2, location_market_id = ?3, updated_at = ?4
         WHERE state = 'current'",
        params![ctx.system, station, market, ts],
    )
    .map_err(|e| format!("update current ship location: {e}"))?;
    Ok(())
}

fn apply_loadout(conn: &Connection, ev: &Value, ctx: &HangarContext, ts: &str) -> Result<(), String> {
    let Some(ship_id) = i(ev, "ShipID") else {
        return Ok(());
    };
    let ship_type = s(ev, "Ship");
    ensure_ship(conn, ship_id, ship_type.as_deref(), ts)?;
    retire_other_current(conn, ship_id, ctx, ts)?;

    // Keep Power merged from ModulesInfo.json for slots whose fitted item is unchanged.
    let prev_modules: Vec<Value> = conn
        .query_row(
            "SELECT modules_json FROM hangar_ships WHERE ship_id = ?1",
            params![ship_id],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten()
        .and_then(|j| serde_json::from_str(&j).ok())
        .unwrap_or_default();

    let mut modules: Vec<Value> = ev
        .get("Modules")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for m in modules.iter_mut() {
        let slot = m.get("Slot").and_then(Value::as_str).map(str::to_string);
        let item = m.get("Item").and_then(Value::as_str).map(str::to_string);
        let Some(slot) = slot else { continue };
        if let Some(prev) = prev_modules.iter().find(|p| {
            p.get("Slot").and_then(Value::as_str) == Some(slot.as_str())
                && p.get("Item").and_then(Value::as_str).map(str::to_string) == item
        }) {
            if let (Some(power), Some(obj)) = (prev.get("Power").cloned(), m.as_object_mut()) {
                obj.entry("Power").or_insert(power);
            }
        }
    }
    let modules_json = serde_json::to_string(&modules).unwrap_or_else(|_| "[]".to_string());

    let (station, market) = if ctx.docked {
        (ctx.station.clone(), ctx.market_id)
    } else {
        (None, None)
    };
    conn.execute(
        "UPDATE hangar_ships SET
            ship_type = COALESCE(?2, ship_type),
            ship_name = ?3,
            ship_ident = ?4,
            state = 'current',
            location_system = COALESCE(?5, location_system),
            location_station = ?6,
            location_market_id = ?7,
            max_jump_range = COALESCE(?8, max_jump_range),
            cargo_capacity = COALESCE(?9, cargo_capacity),
            rebuy = COALESCE(?10, rebuy),
            hull_value = COALESCE(?11, hull_value),
            modules_value = COALESCE(?12, modules_value),
            unladen_mass = COALESCE(?13, unladen_mass),
            modules_json = ?14,
            loadout_at = ?15,
            transfer_arrival_at = NULL,
            updated_at = ?15
         WHERE ship_id = ?1",
        params![
            ship_id,
            ship_type,
            s(ev, "ShipName"),
            s(ev, "ShipIdent"),
            ctx.system,
            station,
            market,
            f(ev, "MaxJumpRange"),
            i(ev, "CargoCapacity"),
            i(ev, "Rebuy"),
            i(ev, "HullValue"),
            i(ev, "ModulesValue"),
            f(ev, "UnladenMass"),
            modules_json,
            ts
        ],
    )
    .map_err(|e| format!("store loadout for ship {ship_id}: {e}"))?;
    Ok(())
}

fn apply_stored_ships(conn: &Connection, ev: &Value, ts: &str) -> Result<(), String> {
    let here_market = i(ev, "MarketID");
    let here_station = s(ev, "StationName");
    let here_system = s(ev, "StarSystem");
    remember_station(
        conn,
        here_market,
        here_station.as_deref(),
        here_system.as_deref(),
        ts,
    )?;

    let mut listed: Vec<i64> = Vec::new();
    let empty = Vec::new();
    let here = ev.get("ShipsHere").and_then(Value::as_array).unwrap_or(&empty);
    let remote = ev.get("ShipsRemote").and_then(Value::as_array).unwrap_or(&empty);

    for (ship, is_remote) in here
        .iter()
        .map(|x| (x, false))
        .chain(remote.iter().map(|x| (x, true)))
    {
        let Some(ship_id) = i(ship, "ShipID") else {
            continue;
        };
        listed.push(ship_id);
        let ship_type = s(ship, "ShipType");
        ensure_ship(conn, ship_id, ship_type.as_deref(), ts)?;

        let in_transit = ship.get("InTransit").and_then(Value::as_bool).unwrap_or(false);
        let (system, station, market) = if is_remote {
            let mid = i(ship, "ShipMarketID");
            let st = mid.and_then(|m| station_lookup(conn, m).0);
            (s(ship, "StarSystem"), st, mid)
        } else {
            (here_system.clone(), here_station.clone(), here_market)
        };
        let state = if in_transit {
            "in_transit"
        } else if ship_state(conn, ship_id).as_deref() == Some("current") {
            // Defensive: a stale snapshot should not demote the ship being flown.
            "current"
        } else {
            "stored"
        };
        // Remote entries carry "" for unnamed ships; keep a previously known name then.
        let name = s(ship, "Name");
        conn.execute(
            "UPDATE hangar_ships SET
                ship_type = COALESCE(?2, ship_type),
                ship_type_localised = COALESCE(?3, ship_type_localised),
                ship_name = COALESCE(?4, ship_name),
                state = ?5,
                location_system = COALESCE(?6, location_system),
                location_station = COALESCE(?7, location_station),
                location_market_id = COALESCE(?8, location_market_id),
                ship_value = COALESCE(?9, ship_value),
                transfer_arrival_at = CASE WHEN ?5 = 'in_transit' THEN transfer_arrival_at ELSE NULL END,
                updated_at = ?10
             WHERE ship_id = ?1",
            params![
                ship_id,
                ship_type,
                s(ship, "ShipType_Localised"),
                name,
                state,
                system,
                station,
                market,
                i(ship, "Value"),
                ts
            ],
        )
        .map_err(|e| format!("store stored ship {ship_id}: {e}"))?;
    }

    // The snapshot lists every stored ship. A ship still marked stored / in transit but
    // absent from it (and not the current ship) was sold or otherwise left storage.
    let mut stmt = conn
        .prepare("SELECT ship_id FROM hangar_ships WHERE state IN ('stored', 'in_transit')")
        .map_err(|e| format!("prepare stored ship sweep: {e}"))?;
    let ids: Vec<i64> = stmt
        .query_map([], |r| r.get(0))
        .map_err(|e| format!("query stored ship sweep: {e}"))?
        .filter_map(|r| r.ok())
        .collect();
    drop(stmt);
    for id in ids {
        if !listed.contains(&id) {
            conn.execute(
                "UPDATE hangar_ships SET state = 'sold', transfer_arrival_at = NULL, updated_at = ?2 WHERE ship_id = ?1",
                params![id, ts],
            )
            .map_err(|e| format!("sweep missing stored ship {id}: {e}"))?;
        }
    }
    Ok(())
}

fn module_key(slot: i64) -> String {
    format!("slot:{slot}")
}

fn engineering_json(item: &Value) -> (Option<String>, Option<i64>, Option<f64>) {
    let blueprint = s(item, "EngineerModifications");
    let level = i(item, "Level");
    let quality = f(item, "Quality");
    let json = blueprint.as_ref().map(|b| {
        serde_json::json!({ "blueprintName": b, "level": level, "quality": quality }).to_string()
    });
    (json, level, quality)
}

fn apply_stored_modules(conn: &Connection, ev: &Value, ts: &str) -> Result<(), String> {
    remember_station(
        conn,
        i(ev, "MarketID"),
        s(ev, "StationName").as_deref(),
        s(ev, "StarSystem").as_deref(),
        ts,
    )?;
    let empty = Vec::new();
    let items = ev.get("Items").and_then(Value::as_array).unwrap_or(&empty);

    // Snapshot semantics: the event lists every stored module, wherever it is parked.
    conn.execute("DELETE FROM hangar_stored_modules", [])
        .map_err(|e| format!("reset stored modules: {e}"))?;

    for (idx, item) in items.iter().enumerate() {
        let slot = i(item, "StorageSlot");
        let key = match slot {
            Some(sl) => module_key(sl),
            None => format!("idx:{idx}"),
        };
        let market = i(item, "MarketID");
        let station = market.and_then(|m| station_lookup(conn, m).0);
        let (eng, level, quality) = engineering_json(item);
        let in_transit = item.get("InTransit").and_then(Value::as_bool).unwrap_or(false);
        let hot = item.get("Hot").and_then(Value::as_bool).unwrap_or(false);
        conn.execute(
            "INSERT OR REPLACE INTO hangar_stored_modules
             (storage_key, storage_slot, item, item_localised, star_system, station_name, market_id,
              engineering_json, level, quality, buy_price, in_transit, hot, transfer_arrival_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, NULL, ?14)",
            params![
                key,
                slot,
                s(item, "Name").unwrap_or_default(),
                s(item, "Name_Localised"),
                s(item, "StarSystem"),
                station,
                market,
                eng,
                level,
                quality,
                i(item, "BuyPrice"),
                in_transit as i64,
                hot as i64,
                ts
            ],
        )
        .map_err(|e| format!("store stored module {key}: {e}"))?;
    }
    Ok(())
}

/// Inserts a module that was just put into storage at the commander's current station.
/// `ModuleStore` carries no StorageSlot, so the row gets a provisional key until the next
/// `StoredModules` snapshot replaces the table.
fn insert_provisional_module(
    conn: &Connection,
    item: &Value,
    item_key: &str,
    loc_key: &str,
    ctx: &HangarContext,
    ts: &str,
) -> Result<(), String> {
    let Some(name) = s(item, item_key) else {
        return Ok(());
    };
    let localised = s(item, &format!("{item_key}_Localised"));
    let (eng, level, quality) = engineering_json(item);
    let market = i(item, "MarketID").or(ctx.market_id);
    let station = market
        .and_then(|m| station_lookup(conn, m).0)
        .or_else(|| ctx.station.clone());
    let key = format!("pending:{ts}:{name}:{loc_key}");
    conn.execute(
        "INSERT OR REPLACE INTO hangar_stored_modules
         (storage_key, storage_slot, item, item_localised, star_system, station_name, market_id,
          engineering_json, level, quality, buy_price, in_transit, hot, transfer_arrival_at, updated_at)
         VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL, 0, 0, NULL, ?10)",
        params![key, name, localised, ctx.system, station, market, eng, level, quality, ts],
    )
    .map_err(|e| format!("store provisional module: {e}"))?;
    Ok(())
}

/// Removes one stored module matching `name`, preferring one parked at `market`.
fn remove_one_stored_module(conn: &Connection, name: &str, market: Option<i64>) -> Result<(), String> {
    let key: Option<String> = conn
        .query_row(
            "SELECT storage_key FROM hangar_stored_modules WHERE LOWER(item) = LOWER(?1)
             ORDER BY CASE WHEN market_id = ?2 THEN 0 ELSE 1 END, in_transit ASC, storage_slot ASC LIMIT 1",
            params![name, market],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("find stored module: {e}"))?;
    if let Some(k) = key {
        conn.execute(
            "DELETE FROM hangar_stored_modules WHERE storage_key = ?1",
            params![k],
        )
        .map_err(|e| format!("remove stored module: {e}"))?;
    }
    Ok(())
}

fn mark_stored_ship_at(
    conn: &Connection,
    ship_id: i64,
    ship_type: Option<&str>,
    market: Option<i64>,
    ctx: &HangarContext,
    ts: &str,
) -> Result<(), String> {
    ensure_ship(conn, ship_id, ship_type, ts)?;
    let station = market.and_then(|m| station_lookup(conn, m).0).or_else(|| {
        if market.is_some() && market == ctx.market_id {
            ctx.station.clone()
        } else {
            None
        }
    });
    let system = market
        .and_then(|m| station_lookup(conn, m).1)
        .or_else(|| ctx.system.clone());
    conn.execute(
        "UPDATE hangar_ships SET state = 'stored',
            location_system = COALESCE(?2, location_system),
            location_station = COALESCE(?3, location_station),
            location_market_id = COALESCE(?4, location_market_id),
            transfer_arrival_at = NULL, updated_at = ?5
         WHERE ship_id = ?1",
        params![ship_id, system, station, market, ts],
    )
    .map_err(|e| format!("store ship {ship_id}: {e}"))?;
    Ok(())
}

/// Applies one journal event to the hangar tables. Returns true when hangar data changed.
pub fn handle_event(conn: &Connection, event_name: &str, ev: &Value, ts: &str) -> Result<bool, String> {
    if !is_hangar_event(event_name) {
        return Ok(false);
    }
    let mut ctx = load_ctx(conn);
    handle_event_with_ctx(conn, event_name, ev, ts, &mut ctx, true)
}

/// Applies one journal event using an in-memory `HangarContext`, avoiding per-event
/// `app_settings` writes during history backfills (Plan 52 F-02).
pub fn handle_event_with_ctx(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    ts: &str,
    ctx: &mut HangarContext,
    persist_ctx: bool,
) -> Result<bool, String> {
    if !is_hangar_event(event_name) {
        return Ok(false);
    }
    match event_name {
        "Location" | "FSDJump" | "Docked" => {
            if let Some(sys) = s(ev, "StarSystem") {
                ctx.system = Some(sys);
            }
            if event_name == "Docked" {
                ctx.docked = true;
                ctx.station = s(ev, "StationName").or(ctx.station.take());
                ctx.market_id = i(ev, "MarketID").or(ctx.market_id);
                remember_station(
                    conn,
                    ctx.market_id,
                    ctx.station.as_deref(),
                    ctx.system.as_deref(),
                    ts,
                )?;
            } else if event_name == "FSDJump" {
                ctx.docked = false;
                ctx.station = None;
                ctx.market_id = None;
            } else if let Some(d) = ev.get("Docked").and_then(Value::as_bool) {
                ctx.docked = d;
                if d {
                    if let Some(st) = s(ev, "StationName") {
                        ctx.station = Some(st);
                    }
                    if let Some(m) = i(ev, "MarketID") {
                        ctx.market_id = Some(m);
                    }
                    remember_station(
                        conn,
                        ctx.market_id,
                        ctx.station.as_deref(),
                        ctx.system.as_deref(),
                        ts,
                    )?;
                } else {
                    ctx.station = None;
                    ctx.market_id = None;
                }
            }
            if persist_ctx {
                save_ctx(conn, ctx)?;
            }
            set_current_location(conn, ctx, ts)?;
        }
        "Undocked" => {
            ctx.docked = false;
            if persist_ctx {
                save_ctx(conn, ctx)?;
            }
            set_current_location(conn, ctx, ts)?;
        }
        "LoadGame" => {
            if let Some(ship_id) = i(ev, "ShipID") {
                let ship_type = s(ev, "Ship");
                ensure_ship(conn, ship_id, ship_type.as_deref(), ts)?;
                retire_other_current(conn, ship_id, &ctx, ts)?;
                conn.execute(
                    "UPDATE hangar_ships SET state = 'current',
                        ship_name = COALESCE(?2, ship_name),
                        ship_ident = COALESCE(?3, ship_ident),
                        ship_type_localised = COALESCE(?4, ship_type_localised),
                        transfer_arrival_at = NULL, updated_at = ?5
                     WHERE ship_id = ?1",
                    params![
                        ship_id,
                        s(ev, "ShipName"),
                        s(ev, "ShipIdent"),
                        s(ev, "Ship_Localised"),
                        ts
                    ],
                )
                .map_err(|e| format!("loadgame current ship: {e}"))?;
            }
        }
        "Loadout" => apply_loadout(conn, ev, &ctx, ts)?,
        "StoredShips" => apply_stored_ships(conn, ev, ts)?,
        "StoredModules" => apply_stored_modules(conn, ev, ts)?,
        "ShipyardSwap" => {
            let market = i(ev, "MarketID").or(ctx.market_id);
            if let Some(old_id) = i(ev, "StoreShipID") {
                mark_stored_ship_at(conn, old_id, s(ev, "StoreOldShip").as_deref(), market, &ctx, ts)?;
            }
            if let Some(new_id) = i(ev, "ShipID") {
                let ship_type = s(ev, "ShipType");
                ensure_ship(conn, new_id, ship_type.as_deref(), ts)?;
                retire_other_current(conn, new_id, &ctx, ts)?;
                conn.execute(
                    "UPDATE hangar_ships SET state = 'current',
                        ship_type_localised = COALESCE(?2, ship_type_localised),
                        transfer_arrival_at = NULL, updated_at = ?3
                     WHERE ship_id = ?1",
                    params![new_id, s(ev, "ShipType_Localised"), ts],
                )
                .map_err(|e| format!("swap to ship {new_id}: {e}"))?;
            }
        }
        "ShipyardBuy" => {
            if let Some(old_id) = i(ev, "StoreShipID") {
                let market = i(ev, "MarketID").or(ctx.market_id);
                mark_stored_ship_at(conn, old_id, s(ev, "StoreOldShip").as_deref(), market, &ctx, ts)?;
            }
        }
        "ShipyardNew" => {
            if let Some(new_id) = i(ev, "NewShipID") {
                let ship_type = s(ev, "ShipType");
                ensure_ship(conn, new_id, ship_type.as_deref(), ts)?;
                retire_other_current(conn, new_id, &ctx, ts)?;
                conn.execute(
                    "UPDATE hangar_ships SET state = 'current',
                        ship_type_localised = COALESCE(?2, ship_type_localised),
                        location_system = COALESCE(?3, location_system),
                        location_station = COALESCE(?4, location_station),
                        location_market_id = COALESCE(?5, location_market_id),
                        transfer_arrival_at = NULL, updated_at = ?6
                     WHERE ship_id = ?1",
                    params![
                        new_id,
                        s(ev, "ShipType_Localised"),
                        ctx.system,
                        ctx.station,
                        ctx.market_id,
                        ts
                    ],
                )
                .map_err(|e| format!("new ship {new_id}: {e}"))?;
            }
        }
        "ShipyardSell" => {
            // Selling the ship currently flown is followed by a swap/Loadout for the replacement.
            if let Some(id) = i(ev, "SellShipID").or_else(|| i(ev, "ShipID")) {
                ensure_ship(conn, id, s(ev, "ShipType").as_deref(), ts)?;
                conn.execute(
                    "UPDATE hangar_ships SET state = 'sold', transfer_arrival_at = NULL, updated_at = ?2 WHERE ship_id = ?1",
                    params![id, ts],
                )
                .map_err(|e| format!("sell ship {id}: {e}"))?;
            }
        }
        "ShipyardTransfer" => {
            if let Some(id) = i(ev, "ShipID") {
                let ship_type = s(ev, "ShipType");
                ensure_ship(conn, id, ship_type.as_deref(), ts)?;
                // Destination is the station where the transfer was requested.
                let dest_market = i(ev, "MarketID").or(ctx.market_id);
                let dest_station = dest_market.and_then(|m| station_lookup(conn, m).0).or_else(|| {
                    if dest_market == ctx.market_id {
                        ctx.station.clone()
                    } else {
                        None
                    }
                });
                let arrival = add_seconds(ts, i(ev, "TransferTime"));
                conn.execute(
                    "UPDATE hangar_ships SET state = 'in_transit',
                        ship_type_localised = COALESCE(?2, ship_type_localised),
                        location_system = COALESCE(?3, location_system),
                        location_station = ?4,
                        location_market_id = ?5,
                        transfer_arrival_at = ?6,
                        updated_at = ?7
                     WHERE ship_id = ?1 AND state != 'current'",
                    params![
                        id,
                        s(ev, "ShipType_Localised"),
                        ctx.system,
                        dest_station,
                        dest_market,
                        arrival,
                        ts
                    ],
                )
                .map_err(|e| format!("transfer ship {id}: {e}"))?;
            }
        }
        "SetUserShipName" => {
            if let Some(id) = i(ev, "ShipID") {
                ensure_ship(conn, id, s(ev, "Ship").as_deref(), ts)?;
                conn.execute(
                    "UPDATE hangar_ships SET ship_name = ?2, ship_ident = COALESCE(?3, ship_ident), updated_at = ?4 WHERE ship_id = ?1",
                    params![id, s(ev, "UserShipName"), s(ev, "UserShipId"), ts],
                )
                .map_err(|e| format!("rename ship {id}: {e}"))?;
            }
        }
        "ModuleStore" => {
            let slot = s(ev, "Slot").unwrap_or_default();
            insert_provisional_module(conn, ev, "StoredItem", &slot, &ctx, ts)?;
        }
        "ModuleRetrieve" => {
            if let Some(name) = s(ev, "RetrievedItem") {
                remove_one_stored_module(conn, &name, i(ev, "MarketID"))?;
            }
            if ev.get("SwapOutItem").is_some() {
                let slot = s(ev, "Slot").unwrap_or_default();
                insert_provisional_module(conn, ev, "SwapOutItem", &slot, &ctx, ts)?;
            }
        }
        "FetchRemoteModule" => {
            if let Some(slot) = i(ev, "StorageSlot") {
                let arrival = add_seconds(ts, i(ev, "TransferTime"));
                conn.execute(
                    "UPDATE hangar_stored_modules SET in_transit = 1, transfer_arrival_at = ?2, updated_at = ?3 WHERE storage_slot = ?1",
                    params![slot, arrival, ts],
                )
                .map_err(|e| format!("fetch remote module {slot}: {e}"))?;
            }
        }
        "ModuleSellRemote" => {
            if let Some(slot) = i(ev, "StorageSlot") {
                conn.execute(
                    "DELETE FROM hangar_stored_modules WHERE storage_slot = ?1",
                    params![slot],
                )
                .map_err(|e| format!("sell remote module {slot}: {e}"))?;
            }
        }
        _ => return Ok(false),
    }
    Ok(true)
}

/// Merges `ModulesInfo.json` Power / Priority into the current ship's fitted modules by Slot.
/// Only slots whose item matches are updated. Returns true when something changed.
pub fn apply_modules_info(conn: &Connection, raw: &str) -> Result<bool, String> {
    let Ok(doc) = serde_json::from_str::<Value>(raw.trim()) else {
        // Partial write; the next change re-reads the file.
        return Ok(false);
    };
    let Some(list) = doc.get("Modules").and_then(Value::as_array) else {
        return Ok(false);
    };
    let current: Option<(i64, String)> = conn
        .query_row(
            "SELECT ship_id, modules_json FROM hangar_ships WHERE state = 'current' ORDER BY updated_at DESC LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| format!("read current ship modules: {e}"))?;
    let Some((ship_id, modules_json)) = current else {
        return Ok(false);
    };
    let mut modules: Vec<Value> = serde_json::from_str(&modules_json).unwrap_or_default();
    if modules.is_empty() {
        return Ok(false);
    }
    let mut changed = false;
    for info in list {
        let Some(slot) = info.get("Slot").and_then(Value::as_str) else {
            continue;
        };
        let info_item = info.get("Item").and_then(Value::as_str);
        for m in modules.iter_mut() {
            if m.get("Slot").and_then(Value::as_str) != Some(slot) {
                continue;
            }
            if let (Some(a), Some(b)) = (info_item, m.get("Item").and_then(Value::as_str)) {
                if !a.eq_ignore_ascii_case(b) {
                    continue;
                }
            }
            let Some(obj) = m.as_object_mut() else { continue };
            if let Some(p) = info.get("Power").filter(|p| p.is_number()) {
                if obj.get("Power") != Some(p) {
                    obj.insert("Power".to_string(), p.clone());
                    changed = true;
                }
            }
            if let Some(p) = info.get("Priority").filter(|p| p.is_number()) {
                if obj.get("Priority") != Some(p) {
                    obj.insert("Priority".to_string(), p.clone());
                    changed = true;
                }
            }
        }
    }
    if changed {
        let encoded = serde_json::to_string(&modules).unwrap_or(modules_json);
        conn.execute(
            "UPDATE hangar_ships SET modules_json = ?2 WHERE ship_id = ?1",
            params![ship_id, encoded],
        )
        .map_err(|e| format!("store merged modules info: {e}"))?;
    }
    Ok(changed)
}

fn find_companion(dir: &Path, lower_name: &str) -> Option<std::path::PathBuf> {
    let direct = dir.join(lower_name);
    if direct.exists() {
        // Windows is case-insensitive, so also try the canonical capitalisation.
        let canonical = dir.join("ModulesInfo.json");
        if canonical.exists() {
            return Some(canonical);
        }
        return Some(direct);
    }
    None
}

/// Reads ModulesInfo.json from the journal directory and merges it. Safe on partial writes.
pub fn read_modules_info_file(conn: &Connection, dir: &Path) -> Result<bool, String> {
    let Some(path) = find_companion(dir, "modulesinfo.json") else {
        return Ok(false);
    };
    let Ok(raw) = fs::read_to_string(&path) else {
        return Ok(false);
    };
    if raw.trim().is_empty() {
        return Ok(false);
    }
    apply_modules_info(conn, &raw)
}

fn is_journal_log(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("journal.") && lower.ends_with(".log")
}

/// One-time history backfill (D3): replays every journal from byte 0 into the hangar
/// tables only, then merges the current ModulesInfo.json. Never touches journal_cursor
/// or pilot_state. Replaying is deterministic, so the result matches live ingest.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader};
    db::ensure_hangar_schema(conn)?;
    if dir.exists() {
        reset_for_backfill(conn)?;
        let mut files: Vec<String> = fs::read_dir(dir)
            .map_err(|e| format!("read journal dir: {e}"))?
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| is_journal_log(n))
            .collect();
        files.sort();
        let mut ctx = HangarContext::default();
        for name in files {
            let Ok(file) = fs::File::open(dir.join(&name)) else {
                continue;
            };
            let tx = conn
                .unchecked_transaction()
                .map_err(|e| format!("begin hangar backfill tx: {e}"))?;
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            while reader.read_line(&mut line).unwrap_or(0) > 0 {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    if let Some(ev_name) = crate::journal::parser::extract_event_name(trimmed) {
                        if is_hangar_event(ev_name) {
                            if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                                let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                                handle_event_with_ctx(&tx, ev_name, &ev, ts, &mut ctx, false)?;
                            }
                        }
                    }
                }
                line.clear();
            }
            tx.commit().map_err(|e| format!("commit hangar backfill tx: {e}"))?;
        }
        save_ctx(conn, &ctx)?;
        let _ = read_modules_info_file(conn, dir);
    }
    db::set_setting_bool(conn, db::HANGAR_BACKFILL_KEY, true)?;
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM hangar_ships", [], |r| r.get(0))
        .unwrap_or(0);
    Ok(count.max(0) as usize)
}

pub fn backfill_history_once(conn: &Connection, dir: &Path) -> Result<usize, String> {
    if db::get_setting_bool(conn, db::HANGAR_BACKFILL_KEY).unwrap_or(false) {
        return Ok(0);
    }
    backfill_history(conn, dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{self, initialize_schema_and_seed};

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        db::ensure_hangar_schema(&conn).unwrap();
        conn
    }

    fn ev(raw: &str) -> Value {
        serde_json::from_str(raw).unwrap()
    }

    fn apply(conn: &Connection, raw: &str) {
        let v = ev(raw);
        let name = v.get("event").and_then(Value::as_str).unwrap().to_string();
        let ts = v.get("timestamp").and_then(Value::as_str).unwrap_or("").to_string();
        handle_event(conn, &name, &v, &ts).unwrap();
    }

    const DOCK_EVANGELISTI: &str = r#"{ "timestamp":"2026-12-27T12:00:00Z", "event":"Docked", "StationName":"Evangelisti Reach", "StarSystem":"HIP 88323", "MarketID":4412262915 }"#;

    const LOADOUT_PANTHER: &str = r#"{ "timestamp":"2026-12-27T12:01:00Z", "event":"Loadout", "Ship":"panthermkii", "ShipID":167, "ShipName":"The Harbinger", "ShipIdent":"YKE-99", "HullValue":279733043, "ModulesValue":366163878, "UnladenMass":1736.699951, "CargoCapacity":1040, "MaxJumpRange":39.114483, "Rebuy":32294846, "Modules":[ { "Slot":"PowerPlant", "Item":"int_powerplant_size8_class5", "On":true, "Priority":1, "Health":0.98, "Engineering":{ "Engineer":"Hera Tani", "BlueprintName":"PowerPlant_Armoured", "Level":4, "Quality":0.5, "ExperimentalEffect":"special_powerplant_cooled", "ExperimentalEffect_Localised":"Thermal Spread" } }, { "Slot":"MainEngines", "Item":"int_engine_size8_class5", "On":true, "Priority":0, "Health":1.0 } ] }"#;

    #[test]
    fn loadout_records_current_ship_stats_and_engineering() {
        let conn = test_conn();
        apply(&conn, DOCK_EVANGELISTI);
        apply(&conn, LOADOUT_PANTHER);
        let ship = db::get_hangar_ship(&conn, 167).unwrap().unwrap();
        assert_eq!(ship.state, "current");
        assert_eq!(ship.ship_name.as_deref(), Some("The Harbinger"));
        assert_eq!(ship.cargo_capacity, Some(1040));
        assert!((ship.max_jump_range.unwrap() - 39.114483).abs() < 1e-6);
        assert_eq!(ship.rebuy, Some(32294846));
        assert_eq!(ship.location_station.as_deref(), Some("Evangelisti Reach"));
        assert_eq!(ship.modules.len(), 2);
        let pp = &ship.modules[0];
        assert!(pp.engineered);
        assert_eq!(pp.blueprint_name.as_deref(), Some("PowerPlant_Armoured"));
        assert_eq!(pp.level, Some(4));
        assert_eq!(pp.experimental_effect.as_deref(), Some("Thermal Spread"));
        assert!(pp.engineering.is_some());
        assert!(!ship.modules[1].engineered);
        assert_eq!(ship.engineered_module_count, 1);
    }

    #[test]
    fn stored_ships_snapshot_sets_locations_and_current_stays_current() {
        let conn = test_conn();
        apply(&conn, DOCK_EVANGELISTI);
        apply(&conn, LOADOUT_PANTHER);
        apply(
            &conn,
            r#"{ "timestamp":"2026-12-27T12:05:00Z", "event":"StoredShips", "StationName":"Evangelisti Reach", "MarketID":4412262915, "StarSystem":"HIP 88323", "ShipsHere":[ { "ShipID":244, "ShipType":"smallcombat01_nx", "ShipType_Localised":"Kestrel Mk II", "Name":"STARSHIELD SECURITY", "Value":57896784 }, { "ShipID":160, "ShipType":"type8", "ShipType_Localised":"Type-8 Transporter", "Name":"Innuitu's Hope", "Value":52253946 } ], "ShipsRemote":[ { "ShipID":33, "ShipType":"Federation_Corvette", "ShipType_Localised":"Federal Corvette", "Name":"cHILDREN oF Equilibria", "StarSystem":"Mech", "ShipMarketID":3227614208, "TransferPrice":1, "TransferTime":300, "Value":5 } ] }"#,
        );
        let ships = db::list_hangar_ships(&conn).unwrap();
        assert_eq!(ships.iter().filter(|s| s.state == "current").count(), 1);
        let kestrel = db::get_hangar_ship(&conn, 244).unwrap().unwrap();
        assert_eq!(kestrel.state, "stored");
        assert_eq!(kestrel.location_station.as_deref(), Some("Evangelisti Reach"));
        assert_eq!(kestrel.ship_type_localised.as_deref(), Some("Kestrel Mk II"));
        let corvette = db::get_hangar_ship(&conn, 33).unwrap().unwrap();
        assert_eq!(corvette.location_system.as_deref(), Some("Mech"));
        assert_eq!(corvette.location_market_id, Some(3227614208));

        // Remote view from another station: blank remote name must not erase the known name.
        apply(
            &conn,
            r#"{ "timestamp":"2026-12-28T07:52:15Z", "event":"StoredShips", "StationName":"YTEC", "MarketID":3715220224, "StarSystem":"HIP 88323", "ShipsHere":[  ], "ShipsRemote":[ { "ShipID":244, "ShipType":"SmallCombat01_NX", "Name":"", "StarSystem":"HIP 88323", "ShipMarketID":4412262915, "TransferPrice":13865, "TransferTime":300, "Value":57896784 }, { "ShipID":160, "ShipType":"Type8", "Name":"Innuitu's Hope", "StarSystem":"HIP 88323", "ShipMarketID":4412262915, "Value":1 }, { "ShipID":33, "ShipType":"Federation_Corvette", "Name":"x", "StarSystem":"Mech", "ShipMarketID":3227614208, "Value":5 } ] }"#,
        );
        let kestrel = db::get_hangar_ship(&conn, 244).unwrap().unwrap();
        assert_eq!(kestrel.ship_name.as_deref(), Some("STARSHIELD SECURITY"));
        assert_eq!(kestrel.location_station.as_deref(), Some("Evangelisti Reach"));
    }

    #[test]
    fn stored_modules_snapshot_replaces_and_keeps_engineering() {
        let conn = test_conn();
        apply(&conn, DOCK_EVANGELISTI);
        apply(
            &conn,
            r#"{ "timestamp":"2026-12-27T12:46:46Z", "event":"StoredModules", "MarketID":4412262915, "StationName":"Evangelisti Reach", "StarSystem":"HIP 88323", "Items":[ { "Name":"$hpt_guardian_gausscannon_fixed_medium_name;", "Name_Localised":"Gauss Cannon", "StorageSlot":23, "StarSystem":"HIP 88323", "MarketID":4412262915, "BuyPrice":0, "EngineerModifications":"Weapon_RapidFire", "Level":1, "Quality":0.0 }, { "Name":"$int_cargorack_size3_class1_name;", "Name_Localised":"Cargo Rack", "StorageSlot":61, "StarSystem":"Mech", "MarketID":3227614208, "BuyPrice":0 }, { "Name":"$int_shieldgenerator_size4_class5_strong_name;", "Name_Localised":"Prismatic Shield", "StorageSlot":543, "InTransit":true, "BuyPrice":1 } ] }"#,
        );
        let mods = db::list_hangar_stored_modules(&conn).unwrap();
        assert_eq!(mods.len(), 3);
        let gauss = mods.iter().find(|m| m.storage_slot == Some(23)).unwrap();
        assert!(gauss.engineered);
        assert_eq!(gauss.blueprint_name.as_deref(), Some("Weapon_RapidFire"));
        assert_eq!(gauss.level, Some(1));
        assert_eq!(gauss.station_name.as_deref(), Some("Evangelisti Reach"));
        let shield = mods.iter().find(|m| m.storage_slot == Some(543)).unwrap();
        assert!(shield.in_transit);

        // Fetch marks in transit; remote sale removes; next snapshot replaces everything.
        apply(&conn, r#"{ "timestamp":"2026-12-27T13:00:00Z", "event":"FetchRemoteModule", "StorageSlot":61, "StoredItem":"$int_cargorack_size3_class1_name;", "TransferCost":100, "TransferTime":300 }"#);
        let mods = db::list_hangar_stored_modules(&conn).unwrap();
        let rack = mods.iter().find(|m| m.storage_slot == Some(61)).unwrap();
        assert!(rack.in_transit);
        assert!(rack.transfer_arrival_at.is_some());
        apply(&conn, r#"{ "timestamp":"2026-12-27T13:01:00Z", "event":"ModuleSellRemote", "StorageSlot":23, "SellItem":"$hpt_guardian_gausscannon_fixed_medium_name;", "SellPrice":1 }"#);
        assert_eq!(db::list_hangar_stored_modules(&conn).unwrap().len(), 2);

        apply(&conn, r#"{ "timestamp":"2026-12-27T14:00:00Z", "event":"StoredModules", "MarketID":4412262915, "StationName":"Evangelisti Reach", "StarSystem":"HIP 88323", "Items":[ { "Name":"$int_cargorack_size3_class1_name;", "Name_Localised":"Cargo Rack", "StorageSlot":61, "StarSystem":"HIP 88323", "MarketID":4412262915 } ] }"#);
        let mods = db::list_hangar_stored_modules(&conn).unwrap();
        assert_eq!(mods.len(), 1);
        assert!(!mods[0].in_transit);
    }

    #[test]
    fn modules_info_merges_power_and_priority_on_current_ship_only() {
        let conn = test_conn();
        apply(&conn, DOCK_EVANGELISTI);
        apply(&conn, LOADOUT_PANTHER);
        // A stored ship with its own loadout must stay untouched.
        apply(&conn, r#"{ "timestamp":"2026-12-27T12:02:00Z", "event":"ShipyardSwap", "ShipType":"smallcombat01_nx", "ShipID":244, "StoreOldShip":"PantherMkII", "StoreShipID":167, "MarketID":4412262915 }"#);
        apply(&conn, r#"{ "timestamp":"2026-12-27T12:02:01Z", "event":"Loadout", "Ship":"smallcombat01_nx", "ShipID":244, "ShipName":"STARSHIELD SECURITY", "ShipIdent":"STARS1", "CargoCapacity":64, "MaxJumpRange":30.0, "Rebuy":100, "Modules":[ { "Slot":"MainEngines", "Item":"int_engine_size5_class5", "On":true, "Priority":0 } ] }"#);
        let changed = apply_modules_info(
            &conn,
            r#"{ "timestamp":"2026-12-27T12:03:00Z", "event":"ModuleInfo", "Modules":[
{ "Slot":"MainEngines", "Item":"int_engine_size5_class5", "Power":2.400000, "Priority":3 },
{ "Slot":"PowerPlant", "Item":"int_powerplant_size8_class5", "Power":0.0, "Priority":1 } ] }"#,
        )
        .unwrap();
        assert!(changed);
        let kestrel = db::get_hangar_ship(&conn, 244).unwrap().unwrap();
        assert_eq!(kestrel.state, "current");
        assert_eq!(kestrel.modules[0].power, Some(2.4));
        assert_eq!(kestrel.modules[0].priority, Some(3));
        let panther = db::get_hangar_ship(&conn, 167).unwrap().unwrap();
        assert_eq!(panther.state, "stored");
        assert_eq!(panther.location_station.as_deref(), Some("Evangelisti Reach"));
        assert_eq!(panther.modules[0].power, None);
        assert!(panther.modules[0].engineered);

        // Partial write is ignored.
        assert!(!apply_modules_info(&conn, "{ \"timestamp\":").unwrap());

        // A later Loadout for the same fitted item keeps the merged Power.
        apply(&conn, r#"{ "timestamp":"2026-12-27T12:10:00Z", "event":"Loadout", "Ship":"smallcombat01_nx", "ShipID":244, "ShipName":"STARSHIELD SECURITY", "Modules":[ { "Slot":"MainEngines", "Item":"int_engine_size5_class5", "On":true, "Priority":3 } ] }"#);
        let kestrel = db::get_hangar_ship(&conn, 244).unwrap().unwrap();
        assert_eq!(kestrel.modules[0].power, Some(2.4));
    }

    #[test]
    fn swap_rename_transfer_and_sell_update_states() {
        let conn = test_conn();
        apply(&conn, DOCK_EVANGELISTI);
        apply(&conn, LOADOUT_PANTHER);
        apply(&conn, r#"{ "timestamp":"2026-12-27T12:27:32Z", "event":"ShipyardSwap", "ShipType":"smallcombat01_nx", "ShipType_Localised":"Kestrel Mk II", "ShipID":244, "StoreOldShip":"PantherMkII", "StoreShipID":167, "MarketID":4412262915 }"#);
        assert_eq!(db::get_hangar_ship(&conn, 167).unwrap().unwrap().state, "stored");
        assert_eq!(db::get_hangar_ship(&conn, 244).unwrap().unwrap().state, "current");

        apply(&conn, r#"{ "timestamp":"2026-12-27T12:29:41Z", "event":"SetUserShipName", "Ship":"smallcombat01_nx", "ShipID":244, "UserShipName":"STARSHIELD SECURITY", "UserShipId":"STARS1" }"#);
        let kestrel = db::get_hangar_ship(&conn, 244).unwrap().unwrap();
        assert_eq!(kestrel.ship_name.as_deref(), Some("STARSHIELD SECURITY"));
        assert_eq!(kestrel.ship_ident.as_deref(), Some("STARS1"));

        apply(&conn, r#"{ "timestamp":"2026-12-27T13:00:00Z", "event":"ShipyardTransfer", "ShipType":"PantherMkII", "ShipID":167, "System":"HIP 88323", "ShipMarketID":3715220224, "TransferPrice":1, "TransferTime":300, "MarketID":4412262915 }"#);
        let panther = db::get_hangar_ship(&conn, 167).unwrap().unwrap();
        assert_eq!(panther.state, "in_transit");
        assert!(panther.transfer_arrival_at.as_deref().unwrap().starts_with("2026-12-27T13:05:00"));

        apply(&conn, r#"{ "timestamp":"2026-12-27T13:30:00Z", "event":"ShipyardSell", "ShipType":"panthermkii", "SellShipID":167, "ShipPrice":1, "MarketID":4412262915 }"#);
        assert_eq!(db::get_hangar_ship(&conn, 167).unwrap().unwrap().state, "sold");
        let summary = db::hangar_summary(&conn).unwrap();
        assert_eq!(summary.current_ship_id, Some(244));
    }

    #[test]
    fn module_store_and_retrieve_adjust_storage_between_snapshots() {
        let conn = test_conn();
        apply(&conn, DOCK_EVANGELISTI);
        apply(&conn, r#"{ "timestamp":"2026-12-27T12:46:25Z", "event":"ModuleStore", "MarketID":4412262915, "Slot":"Slot06_Size2", "StoredItem":"$int_supercruiseassist_name;", "StoredItem_Localised":"Supercruise Assist", "Ship":"smallcombat01_nx", "ShipID":244 }"#);
        let mods = db::list_hangar_stored_modules(&conn).unwrap();
        assert_eq!(mods.len(), 1);
        assert_eq!(mods[0].station_name.as_deref(), Some("Evangelisti Reach"));
        apply(&conn, r#"{ "timestamp":"2026-12-27T12:47:00Z", "event":"ModuleRetrieve", "MarketID":4412262915, "Slot":"Slot06_Size2", "RetrievedItem":"$int_supercruiseassist_name;", "Ship":"smallcombat01_nx", "ShipID":244 }"#);
        assert!(db::list_hangar_stored_modules(&conn).unwrap().is_empty());
    }
}
