//! Plan 61: Journal capture & idempotent backfill for Crime, Fines & Cost of Mistakes.
//!
//! Verified journal events only (D3):
//! - CrimeBountyPayoff -> fine_paid / bounty_paid (per jurisdiction)
//! - CommitCrime       -> fine_assessed (per jurisdiction; never added to paid totals)
//! - Resurrect         -> rebuy (when Cost > 0; non-rebuy options keep option in detail)
//! - RefuelAll         -> refuel
//! - RepairAll/Repair  -> repair
//! - BuyAmmo           -> ammo
//! - BuyDrones         -> drones (TotalCost)
//! - RestockVehicle    -> srv_restock
//!
//! Unverified events (PayFines, PayBounties, PayLegacyFines, RefuelPartial) are
//! intentionally ignored until real payloads are observed.

use crate::db;
use rusqlite::Connection;
use serde_json::Value;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::Path;

pub fn is_cost_ledger_event(event_name: &str) -> bool {
    matches!(
        event_name,
        "CrimeBountyPayoff"
            | "CommitCrime"
            | "Resurrect"
            | "RefuelAll"
            | "RepairAll"
            | "Repair"
            | "BuyAmmo"
            | "BuyDrones"
            | "RestockVehicle"
    )
}

pub fn handle_event(
    conn: &Connection,
    event_name: &str,
    ev: &Value,
    timestamp: &str,
) -> Result<bool, String> {
    if timestamp.trim().is_empty() {
        return Ok(false);
    }

    match event_name {
        "CrimeBountyPayoff" => handle_crime_bounty_payoff(conn, ev, timestamp),
        "CommitCrime" => handle_commit_crime(conn, ev, timestamp),
        "Resurrect" => handle_resurrect(conn, ev, timestamp),
        "RefuelAll" => handle_refuel_all(conn, ev, timestamp),
        "RepairAll" => handle_repair_all(conn, ev, timestamp),
        "Repair" => handle_repair(conn, ev, timestamp),
        "BuyAmmo" => handle_buy_ammo(conn, ev, timestamp),
        "BuyDrones" => handle_buy_drones(conn, ev, timestamp),
        "RestockVehicle" => handle_restock_vehicle(conn, ev, timestamp),
        _ => Ok(false),
    }
}

fn handle_crime_bounty_payoff(
    conn: &Connection,
    ev: &Value,
    ts: &str,
) -> Result<bool, String> {
    let Some(jurisdictions) = ev.get("Jurisdictions").and_then(Value::as_array) else {
        return Ok(false);
    };
    let is_global = ev.get("WasGlobalPayoff").and_then(Value::as_i64) == Some(1);
    let detail = if is_global {
        Some("Global payoff")
    } else {
        None
    };

    let mut changed = false;
    for j in jurisdictions {
        let faction = j.get("Name").and_then(Value::as_str);
        if let Some(fine) = j.get("Fine").and_then(Value::as_i64) {
            if fine > 0 {
                changed |= db::record_cost_event(
                    conn,
                    ts,
                    db::CATEGORY_FINE_PAID,
                    fine,
                    faction,
                    detail,
                )?;
            }
        }
        if let Some(bounty) = j.get("Bounty").and_then(Value::as_i64) {
            if bounty > 0 {
                changed |= db::record_cost_event(
                    conn,
                    ts,
                    db::CATEGORY_BOUNTY_PAID,
                    bounty,
                    faction,
                    detail,
                )?;
            }
        }
    }
    Ok(changed)
}

fn handle_commit_crime(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(jurisdictions) = ev.get("Jurisdictions").and_then(Value::as_array) else {
        return Ok(false);
    };
    let crime_type = ev
        .get("CrimeType")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let victim = ev
        .get("Victim")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let detail = match (crime_type, victim) {
        (Some(ct), Some(v)) => Some(format!("{ct} ({v})")),
        (Some(ct), None) => Some(ct.to_string()),
        (None, Some(v)) => Some(v.to_string()),
        (None, None) => None,
    };

    let mut changed = false;
    for j in jurisdictions {
        let faction = j.get("Name").and_then(Value::as_str);
        if let Some(fine) = j.get("Fine").and_then(Value::as_i64) {
            if fine > 0 {
                changed |= db::record_cost_event(
                    conn,
                    ts,
                    db::CATEGORY_FINE_ASSESSED,
                    fine,
                    faction,
                    detail.as_deref(),
                )?;
            }
        }
    }
    Ok(changed)
}

fn handle_resurrect(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(cost) = ev.get("Cost").and_then(Value::as_i64) else {
        return Ok(false);
    };
    if cost <= 0 {
        return Ok(false);
    }
    let option = ev
        .get("Option")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let detail = match option {
        Some(opt) if opt.eq_ignore_ascii_case("rebuy") => None,
        Some(opt) => Some(opt),
        None => None,
    };

    db::record_cost_event(conn, ts, db::CATEGORY_REBUY, cost, None, detail)
}

fn handle_refuel_all(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(cost) = ev.get("Cost").and_then(Value::as_i64) else {
        return Ok(false);
    };
    if cost <= 0 {
        return Ok(false);
    }
    let detail = ev
        .get("Amount")
        .and_then(Value::as_f64)
        .filter(|a| *a > 0.0)
        .map(|a| format!("{a:.2} t"));
    db::record_cost_event(conn, ts, db::CATEGORY_REFUEL, cost, None, detail.as_deref())
}

fn handle_repair_all(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(cost) = ev.get("Cost").and_then(Value::as_i64) else {
        return Ok(false);
    };
    if cost <= 0 {
        return Ok(false);
    }
    db::record_cost_event(conn, ts, db::CATEGORY_REPAIR, cost, None, Some("RepairAll"))
}

fn handle_repair(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(cost) = ev.get("Cost").and_then(Value::as_i64) else {
        return Ok(false);
    };
    if cost <= 0 {
        return Ok(false);
    }
    let items_detail = ev
        .get("Items")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ")
        })
        .filter(|s| !s.is_empty());

    let detail = items_detail.as_deref().or(Some("Repair"));
    db::record_cost_event(conn, ts, db::CATEGORY_REPAIR, cost, None, detail)
}

fn handle_buy_ammo(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(cost) = ev.get("Cost").and_then(Value::as_i64) else {
        return Ok(false);
    };
    if cost <= 0 {
        return Ok(false);
    }
    db::record_cost_event(conn, ts, db::CATEGORY_AMMO, cost, None, None)
}

fn handle_buy_drones(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(total_cost) = ev.get("TotalCost").and_then(Value::as_i64) else {
        return Ok(false);
    };
    if total_cost <= 0 {
        return Ok(false);
    }
    let detail = ev
        .get("Count")
        .and_then(Value::as_i64)
        .filter(|c| *c > 0)
        .map(|c| format!("{c} drones"));
    db::record_cost_event(
        conn,
        ts,
        db::CATEGORY_DRONES,
        total_cost,
        None,
        detail.as_deref(),
    )
}

fn handle_restock_vehicle(conn: &Connection, ev: &Value, ts: &str) -> Result<bool, String> {
    let Some(cost) = ev.get("Cost").and_then(Value::as_i64) else {
        return Ok(false);
    };
    if cost <= 0 {
        return Ok(false);
    }
    let vehicle_type = ev
        .get("Type")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let count = ev.get("Count").and_then(Value::as_i64).unwrap_or(1);
    let detail = match (vehicle_type, count > 1) {
        (Some(vt), true) => Some(format!("{vt} x{count}")),
        (Some(vt), false) => Some(vt.to_string()),
        (None, true) => Some(format!("x{count}")),
        (None, false) => None,
    };
    db::record_cost_event(
        conn,
        ts,
        db::CATEGORY_SRV_RESTOCK,
        cost,
        None,
        detail.as_deref(),
    )
}

/// Standalone idempotent backfill over a journal directory.
/// Does NOT touch `journal_cursor` or Plan 15's `pilot_finance_events`.
pub fn backfill_history(conn: &Connection, dir: &Path) -> Result<usize, String> {
    db::ensure_cost_ledger_schema(conn)?;
    if !dir.exists() {
        return Ok(0);
    }

    let mut files: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("read journal dir for cost_ledger backfill: {e}"))?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|name| name.starts_with("Journal.") && name.ends_with(".log"))
        .collect();
    files.sort();

    let mut inserted = 0usize;
    for name in &files {
        let Ok(file) = File::open(dir.join(name)) else {
            continue;
        };
        let mut reader = BufReader::new(file);
        let mut line = String::new();
        while reader.read_line(&mut line).unwrap_or(0) > 0 {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                if let Ok(ev) = serde_json::from_str::<Value>(trimmed) {
                    if let Some(event_name) = ev.get("event").and_then(Value::as_str) {
                        if is_cost_ledger_event(event_name) {
                            let ts = ev.get("timestamp").and_then(Value::as_str).unwrap_or("");
                            if handle_event(conn, event_name, &ev, ts)? {
                                inserted += 1;
                            }
                        }
                    }
                }
            }
            line.clear();
        }
    }

    db::set_setting_bool(conn, db::COST_LEDGER_BACKFILL_KEY, true)?;
    Ok(inserted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use serde_json::json;

    fn setup_db() -> Connection {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        db::initialize_schema_and_seed(&conn).expect("init schema");
        conn
    }

    fn dispatch(conn: &Connection, ev: &Value) -> bool {
        let name = ev.get("event").and_then(Value::as_str).unwrap();
        let ts = ev.get("timestamp").and_then(Value::as_str).unwrap();
        assert!(is_cost_ledger_event(name), "expected {name} to be handled");
        handle_event(conn, name, ev, ts).expect("handle_event")
    }

    #[test]
    fn parses_real_payloads_and_sums_multi_jurisdiction_payoffs() {
        let conn = setup_db();

        // Real CommitCrime payloads (assessed only, NOT paid).
        let commit_1 = json!({
            "timestamp": "2026-12-15T06:03:47Z",
            "event": "CommitCrime",
            "CrimeType": "collidedAtSpeedInNoFireZone",
            "Victim": "Zomb Townshend",
            "Jurisdictions": [{
                "Type": "Faction",
                "Name": "Avalonian Wayfarers",
                "FactionID": 180146057139751267i64,
                "Fine": 1000,
                "Confirmed": true,
                "Hostile": false
            }]
        });
        let commit_2 = json!({
            "timestamp": "2026-12-20T12:00:00Z",
            "event": "CommitCrime",
            "CrimeType": "collidedAtSpeedInNoFireZone_hulldamage",
            "Jurisdictions": [{
                "Type": "Faction",
                "Name": "Avalonian Wayfarers",
                "Fine": 5000,
                "Confirmed": true,
                "Hostile": false
            }]
        });
        let commit_3 = json!({
            "timestamp": "2026-12-27T21:04:14Z",
            "event": "CommitCrime",
            "CrimeType": "dockingMinorTresspass",
            "Jurisdictions": [{
                "Type": "Faction",
                "Name": "Xenological Protection Agency",
                "Fine": 1000,
                "Confirmed": true,
                "Hostile": false
            }]
        });

        // Real CrimeBountyPayoff payloads (Acceptance Criterion 1: 1000 + 1071 + 828 + 5000 + 1000 = 8899).
        let payoff_1 = json!({
            "timestamp": "2026-12-15T06:05:12Z",
            "event": "CrimeBountyPayoff",
            "WasGlobalPayoff": 0,
            "Jurisdictions": [{
                "Type": "Faction",
                "Name": "Avalonian Wayfarers",
                "FactionID": 180146057139751267i64,
                "CrimeTier": 1,
                "Bounty": 0,
                "Fine": 1000
            }]
        });
        let payoff_global = json!({
            "timestamp": "2026-12-18T16:48:35Z",
            "event": "CrimeBountyPayoff",
            "WasGlobalPayoff": 1,
            "MaxTierPaidOff": 1,
            "Jurisdictions": [
                { "Name": "Purple Fortune Partners", "Bounty": 0, "Fine": 1071 },
                { "Name": "Brewer Corporation", "Bounty": 0, "Fine": 828 }
            ]
        });
        let payoff_3 = json!({
            "timestamp": "2026-12-20T12:15:00Z",
            "event": "CrimeBountyPayoff",
            "WasGlobalPayoff": 0,
            "Jurisdictions": [{ "Name": "Avalonian Wayfarers", "Bounty": 0, "Fine": 5000 }]
        });
        let payoff_4 = json!({
            "timestamp": "2026-12-27T21:10:00Z",
            "event": "CrimeBountyPayoff",
            "WasGlobalPayoff": 0,
            "Jurisdictions": [{ "Name": "Xenological Protection Agency", "Bounty": 0, "Fine": 1000 }]
        });

        // Real Resurrect & service payloads from Plan 61 Section 1.
        let resurrect = json!({
            "timestamp": "2026-12-18T16:36:49Z",
            "event": "Resurrect",
            "Option": "rebuy",
            "Cost": 2902999,
            "Bankrupt": false
        });
        let refuel = json!({
            "timestamp": "2026-12-18T17:00:00Z",
            "event": "RefuelAll",
            "Cost": 6008,
            "Amount": 120.132454
        });
        let repair_all = json!({
            "timestamp": "2026-12-18T17:01:00Z",
            "event": "RepairAll",
            "Cost": 3882
        });
        let repair = json!({
            "timestamp": "2026-12-18T17:02:00Z",
            "event": "Repair",
            "Items": ["Wear", "Paint"],
            "Cost": 5769
        });
        let buy_ammo = json!({
            "timestamp": "2026-12-18T17:03:00Z",
            "event": "BuyAmmo",
            "Cost": 25
        });
        let buy_drones = json!({
            "timestamp": "2026-12-18T17:04:00Z",
            "event": "BuyDrones",
            "Type": "Drones",
            "Count": 64,
            "BuyPrice": 101,
            "TotalCost": 6464
        });
        let restock_srv = json!({
            "timestamp": "2026-12-18T17:05:00Z",
            "event": "RestockVehicle",
            "Type": "mev_rhino",
            "Cost": 62254,
            "Count": 1
        });

        for ev in [
            &commit_1,
            &commit_2,
            &commit_3,
            &payoff_1,
            &payoff_global,
            &payoff_3,
            &payoff_4,
            &resurrect,
            &refuel,
            &repair_all,
            &repair,
            &buy_ammo,
            &buy_drones,
            &restock_srv,
        ] {
            assert!(dispatch(&conn, ev));
        }

        let snap = db::load_cost_of_mistakes(&conn).expect("load snapshot");
        assert_eq!(snap.fines_paid_total, 8_899);
        assert_eq!(snap.fines_paid_count, 5);
        assert_eq!(snap.bounties_paid_total, 0);
        assert_eq!(snap.rebuy_total, 2_902_999);
        assert_eq!(snap.rebuy_count, 1);
        // Headline = fine_paid + bounty_paid + rebuy; assessed fines NEVER added.
        assert_eq!(snap.mistakes_total, 8_899 + 2_902_999);

        // Assessed fines tracked separately.
        assert_eq!(snap.fines_assessed_total, 7_000);
        assert_eq!(snap.fines_assessed_count, 3);

        // Service costs tracked separately.
        assert_eq!(snap.refuel_total, 6_008);
        assert_eq!(snap.repair_total, 3_882 + 5_769);
        assert_eq!(snap.repair_count, 2);
        assert_eq!(snap.ammo_total, 25);
        assert_eq!(snap.drones_total, 6_464);
        assert_eq!(snap.srv_restock_total, 62_254);
        assert_eq!(
            snap.service_total,
            6_008 + 3_882 + 5_769 + 25 + 6_464 + 62_254
        );
    }

    #[test]
    fn assessed_fines_are_never_counted_as_paid_and_bounties_sum_separately() {
        let conn = setup_db();

        let commit = json!({
            "timestamp": "2026-12-21T01:00:00Z",
            "event": "CommitCrime",
            "CrimeType": "assault",
            "Victim": "Test Pilot",
            "Jurisdictions": [{ "Name": "Test Faction", "Fine": 2500 }]
        });
        let payoff_with_bounty = json!({
            "timestamp": "2026-12-21T02:00:00Z",
            "event": "CrimeBountyPayoff",
            "WasGlobalPayoff": 0,
            "Jurisdictions": [{ "Name": "Test Faction", "Bounty": 4000, "Fine": 0 }]
        });

        dispatch(&conn, &commit);
        dispatch(&conn, &payoff_with_bounty);

        let snap = db::load_cost_of_mistakes(&conn).expect("load snapshot");
        assert_eq!(snap.fines_assessed_total, 2_500);
        assert_eq!(snap.fines_paid_total, 0);
        assert_eq!(snap.bounties_paid_total, 4_000);
        assert_eq!(snap.bounties_paid_count, 1);
        assert_eq!(snap.mistakes_total, 4_000);
    }

    #[test]
    fn replay_and_backfill_are_idempotent_and_preserve_journal_cursor() {
        let conn = setup_db();

        // Seed a journal_cursor row to prove backfill never touches it.
        conn.execute(
            "INSERT INTO journal_cursor (file_name, byte_offset, updated_at)
             VALUES ('Journal.2026-12-18T000000.01.log', 1234, '2026-12-18T00:00:00Z')",
            [],
        )
        .expect("seed journal_cursor");

        let tmp_dir = std::env::temp_dir().join(format!(
            "ai_relic_plan61_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp_dir);
        fs::create_dir_all(&tmp_dir).expect("create tmp dir");

        let journal_lines = [
            json!({
                "timestamp": "2026-12-18T16:36:49Z",
                "event": "Resurrect",
                "Option": "rebuy",
                "Cost": 2902999,
                "Bankrupt": false
            })
            .to_string(),
            json!({
                "timestamp": "2026-12-18T16:48:35Z",
                "event": "CrimeBountyPayoff",
                "WasGlobalPayoff": 1,
                "Jurisdictions": [
                    { "Name": "Purple Fortune Partners", "Bounty": 0, "Fine": 1071 },
                    { "Name": "Brewer Corporation", "Bounty": 0, "Fine": 828 }
                ]
            })
            .to_string(),
            // Unverified events must be ignored (D3).
            json!({
                "timestamp": "2026-12-18T16:50:00Z",
                "event": "PayFines",
                "Amount": 9999
            })
            .to_string(),
            json!({
                "timestamp": "2026-12-18T16:51:00Z",
                "event": "RefuelPartial",
                "Cost": 555
            })
            .to_string(),
        ]
        .join("\n");
        fs::write(
            tmp_dir.join("Journal.2026-12-18T160000.01.log"),
            journal_lines,
        )
        .expect("write journal");

        let first = backfill_history(&conn, &tmp_dir).expect("first backfill");
        assert_eq!(first, 2);
        let snap1 = db::load_cost_of_mistakes(&conn).expect("snap1");
        assert_eq!(snap1.fines_paid_total, 1_899);
        assert_eq!(snap1.rebuy_total, 2_902_999);
        assert_eq!(snap1.refuel_total, 0);
        assert!(snap1.backfill_done);

        // Replay the same directory a second time: zero duplicates.
        let second = backfill_history(&conn, &tmp_dir).expect("second backfill");
        assert_eq!(second, 0);
        let snap2 = db::load_cost_of_mistakes(&conn).expect("snap2");
        assert_eq!(snap1, snap2);

        // journal_cursor untouched.
        let cursor_offset: i64 = conn
            .query_row(
                "SELECT byte_offset FROM journal_cursor WHERE file_name = 'Journal.2026-12-18T000000.01.log'",
                [],
                |r| r.get(0),
            )
            .expect("read cursor");
        assert_eq!(cursor_offset, 1234);

        let _ = fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn plan15_finance_snapshot_totals_remain_unchanged() {
        let conn = setup_db();

        // Seed Plan 15 finance events.
        conn.execute(
            "INSERT INTO pilot_finance_events (timestamp, event_kind, credits_delta, balance_after, detail)
             VALUES ('2026-12-18T10:00:00Z', 'market_buy', -100000, 500000, 'Buy 100t Gold')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO pilot_finance_events (timestamp, event_kind, credits_delta, balance_after, detail)
             VALUES ('2026-12-18T11:00:00Z', 'market_sell', 250000, 750000, 'Sell 100t Gold')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO pilot_finance_events (timestamp, event_kind, credits_delta, balance_after, detail)
             VALUES ('2026-12-18T12:00:00Z', 'mission_completed', 500000, 1250000, 'Mission')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO pilot_finance_events (timestamp, event_kind, credits_delta, balance_after, detail)
             VALUES ('2026-12-18T13:00:00Z', 'redeem_voucher', 75000, 1325000, 'Bounty voucher')",
            [],
        )
        .unwrap();

        let before = db::load_finance_snapshot(&conn).expect("before snapshot");

        // Ingest Plan 61 cost events.
        dispatch(
            &conn,
            &json!({
                "timestamp": "2026-12-18T16:36:49Z",
                "event": "Resurrect",
                "Option": "rebuy",
                "Cost": 2902999,
                "Bankrupt": false
            }),
        );
        dispatch(
            &conn,
            &json!({
                "timestamp": "2026-12-18T16:48:35Z",
                "event": "CrimeBountyPayoff",
                "WasGlobalPayoff": 1,
                "Jurisdictions": [{ "Name": "Brewer Corporation", "Bounty": 0, "Fine": 828 }]
            }),
        );
        dispatch(
            &conn,
            &json!({
                "timestamp": "2026-12-18T17:00:00Z",
                "event": "RefuelAll",
                "Cost": 6008,
                "Amount": 120.132454
            }),
        );

        let after = db::load_finance_snapshot(&conn).expect("after snapshot");
        assert_eq!(before.net_trade_profit, after.net_trade_profit);
        assert_eq!(before.trade_count, after.trade_count);
        assert_eq!(before.mission_income, after.mission_income);
        assert_eq!(before.voucher_income, after.voucher_income);
        assert_eq!(before.recent_events.len(), after.recent_events.len());
    }

    #[test]
    fn unverified_events_are_rejected_by_filter() {
        assert!(!is_cost_ledger_event("PayFines"));
        assert!(!is_cost_ledger_event("PayBounties"));
        assert!(!is_cost_ledger_event("PayLegacyFines"));
        assert!(!is_cost_ledger_event("RefuelPartial"));
        assert!(!is_cost_ledger_event("CrimeVictim"));
    }
}
