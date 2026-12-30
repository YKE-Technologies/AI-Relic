//! Plan 78: Unified Corporation Contribution, Rewards & Promotions (local SQLite first).
//!
//! Aggregates the local pilot's recorded activity across colonization/hauling
//! (`depot_contributions`), mining (`mining_yield_events`), and missions (reusing
//! Plan 76's `pilot_mission_summary` and `squadron_visible` flags). Engineering is
//! intentionally omitted until its contribution metrics are defined.
//!
//! Privacy baseline (Plan 15 & Plan 78 D4): every sharing flag defaults to `false`,
//! mission payouts remain hidden unless payout sharing is explicitly turned on, and
//! nothing here writes to Supabase or modifies `ytec_members` permission roles.

use chrono::{Duration, SecondsFormat, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const CORP_SHARE_COLONIZATION_KEY: &str = "corp_share_colonization";
pub const CORP_SHARE_MINING_KEY: &str = "corp_share_mining";
pub const CORP_SHARE_MISSIONS_KEY: &str = "corp_share_missions";
pub const CORP_SHARE_PAYOUTS_KEY: &str = "corp_share_payouts";

pub fn ensure_contribution_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS corp_promotions (
          id TEXT PRIMARY KEY,
          target_cmdr TEXT NOT NULL,
          from_rank TEXT,
          to_rank TEXT NOT NULL,
          note TEXT,
          recorded_by TEXT NOT NULL,
          recorded_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS corp_recognitions (
          id TEXT PRIMARY KEY,
          target_cmdr TEXT NOT NULL,
          title TEXT NOT NULL,
          period_label TEXT,
          note TEXT,
          recorded_by TEXT NOT NULL,
          recorded_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS corp_objectives (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          activity TEXT NOT NULL,
          target_amount INTEGER NOT NULL,
          unit TEXT NOT NULL,
          deadline TEXT,
          opted_in INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("ensure contribution schema: {e}"))
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CorporationSharingSettings {
    pub colonization: bool,
    pub mining: bool,
    pub missions: bool,
    pub payouts: bool,
    pub missions_master_visible: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CorporationSharingPatch {
    pub colonization: Option<bool>,
    pub mining: Option<bool>,
    pub missions: Option<bool>,
    pub payouts: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LocalContributionSummary {
    pub colony_tons: i64,
    pub colony_deliveries: i64,
    pub colony_built_slots: i64,
    pub mining_refined_tons: i64,
    pub mining_raw_collected: i64,
    pub mining_cores_cracked: i64,
    pub missions_active: i64,
    pub missions_completed: i64,
    pub missions_failed: i64,
    pub missions_abandoned: i64,
    pub missions_reward_credits: i64,
    pub missions_donated_credits: i64,
    pub last_contribution_at: Option<String>,
}

/// Exact subset of local contribution figures that would be shared under the pilot's
/// current opt-in flags. Unshared activities are `None` ("Not shared"), never zero.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SharedContributionPreview {
    pub any_shared: bool,
    pub colony_tons: Option<i64>,
    pub colony_deliveries: Option<i64>,
    pub mining_refined_tons: Option<i64>,
    pub mining_cores_cracked: Option<i64>,
    pub missions_completed: Option<i64>,
    pub missions_reward_credits: Option<i64>,
    pub missions_donated_credits: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CorpPromotionRecord {
    pub id: String,
    pub target_cmdr: String,
    pub from_rank: Option<String>,
    pub to_rank: String,
    pub note: Option<String>,
    pub recorded_by: String,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CorpRecognitionRecord {
    pub id: String,
    pub target_cmdr: String,
    pub title: String,
    pub period_label: Option<String>,
    pub note: Option<String>,
    pub recorded_by: String,
    pub recorded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CorpObjectiveRecord {
    pub id: String,
    pub title: String,
    pub activity: String,
    pub target_amount: i64,
    pub unit: String,
    pub deadline: Option<String>,
    pub opted_in: bool,
    pub current_progress: i64,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CorporationOverview {
    pub window: String,
    pub since: Option<String>,
    pub local_cmdr_name: Option<String>,
    pub in_game_squadron_name: Option<String>,
    pub in_game_squadron_rank_name: Option<String>,
    pub in_game_squadron_rank_level: Option<i64>,
    pub local_summary: LocalContributionSummary,
    pub shared_preview: SharedContributionPreview,
    pub sharing: CorporationSharingSettings,
    pub promotions: Vec<CorpPromotionRecord>,
    pub recognitions: Vec<CorpRecognitionRecord>,
    pub objectives: Vec<CorpObjectiveRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCorpPromotionInput {
    pub target_cmdr: String,
    pub from_rank: Option<String>,
    pub to_rank: String,
    pub note: Option<String>,
    pub recorded_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCorpRecognitionInput {
    pub target_cmdr: String,
    pub title: String,
    pub period_label: Option<String>,
    pub note: Option<String>,
    pub recorded_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCorpObjectiveInput {
    pub title: String,
    /// "colonization" | "mining" | "missions"
    pub activity: String,
    pub target_amount: i64,
    pub unit: Option<String>,
    pub deadline: Option<String>,
    pub created_by: Option<String>,
}

fn window_since(window: &str) -> Option<String> {
    let hours = match window {
        "24h" => 24,
        "7d" => 24 * 7,
        "30d" => 24 * 30,
        _ => return None,
    };
    Some((Utc::now() - Duration::hours(hours)).to_rfc3339_opts(SecondsFormat::Secs, true))
}

pub fn load_corporation_sharing_settings(conn: &Connection) -> CorporationSharingSettings {
    CorporationSharingSettings {
        colonization: crate::db::get_setting_bool(conn, CORP_SHARE_COLONIZATION_KEY)
            .unwrap_or(false),
        mining: crate::db::get_setting_bool(conn, CORP_SHARE_MINING_KEY).unwrap_or(false),
        missions: crate::db::get_setting_bool(conn, CORP_SHARE_MISSIONS_KEY).unwrap_or(false),
        payouts: crate::db::get_setting_bool(conn, CORP_SHARE_PAYOUTS_KEY).unwrap_or(false),
        missions_master_visible: crate::db::get_missions_master_visible(conn),
    }
}

pub fn update_corporation_sharing_settings(
    conn: &Connection,
    patch: &CorporationSharingPatch,
) -> Result<CorporationSharingSettings, String> {
    if let Some(v) = patch.colonization {
        crate::db::set_setting_bool(conn, CORP_SHARE_COLONIZATION_KEY, v)?;
    }
    if let Some(v) = patch.mining {
        crate::db::set_setting_bool(conn, CORP_SHARE_MINING_KEY, v)?;
    }
    if let Some(v) = patch.missions {
        crate::db::set_setting_bool(conn, CORP_SHARE_MISSIONS_KEY, v)?;
    }
    if let Some(v) = patch.payouts {
        crate::db::set_setting_bool(conn, CORP_SHARE_PAYOUTS_KEY, v)?;
    }
    Ok(load_corporation_sharing_settings(conn))
}

fn load_latest_squadron_rank(conn: &Connection) -> (Option<String>, Option<String>, Option<i64>) {
    let payload: Option<String> = conn
        .query_row(
            "SELECT payload_json FROM career_snapshots
             WHERE kind = 'squadron'
             ORDER BY recorded_at DESC
             LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let Some(raw) = payload else {
        return (None, None, None);
    };
    let Ok(v) = serde_json::from_str::<Value>(&raw) else {
        return (None, None, None);
    };
    let sq_name = v
        .get("SquadronName")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let rank_name = v
        .get("CurrentRankName_Localised")
        .or_else(|| v.get("CurrentRankName"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let rank_level = v.get("CurrentRank").and_then(Value::as_i64);
    (sq_name, rank_name, rank_level)
}

fn max_ts(candidates: &[Option<String>]) -> Option<String> {
    candidates
        .iter()
        .filter_map(|c| c.as_ref())
        .filter(|s| !s.trim().is_empty())
        .max()
        .cloned()
}

pub fn load_corporation_overview(
    conn: &Connection,
    window: Option<&str>,
) -> Result<CorporationOverview, String> {
    ensure_contribution_schema(conn)?;
    crate::db::ensure_bgs_missions_schema(conn)?;

    let norm_window = crate::db::normalise_window(window).to_string();
    let since = window_since(&norm_window);

    let local_cmdr_name: Option<String> = conn
        .query_row(
            "SELECT cmdr_name FROM pilot_state WHERE id = 1",
            [],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()
        .ok()
        .flatten()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    // 1. Colonization / Hauling (reuses depot_contributions & load_hauler_stats built slots)
    let (colony_tons, colony_deliveries, last_colony_at): (i64, i64, Option<String>) = conn
        .query_row(
            "SELECT COALESCE(SUM(amount), 0), COUNT(*), MAX(timestamp)
             FROM depot_contributions
             WHERE (?1 IS NULL OR timestamp >= ?1)",
            params![since],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap_or((0, 0, None));
    let colony_built_slots = crate::db::load_hauler_stats(conn)
        .map(|h| h.total_built_slots)
        .unwrap_or(0);

    // 2. Mining (reuses mining_yield_events)
    let mining_refined_tons: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
             WHERE yield_kind = 'refined' AND (?1 IS NULL OR timestamp >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let mining_raw_collected: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
             WHERE yield_kind = 'raw_material' AND (?1 IS NULL OR timestamp >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let mining_cores_cracked: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(qty), 0) FROM mining_yield_events
             WHERE yield_kind = 'core_cracked' AND (?1 IS NULL OR timestamp >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let last_mining_at: Option<String> = conn
        .query_row(
            "SELECT MAX(timestamp) FROM mining_yield_events
             WHERE (?1 IS NULL OR timestamp >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .flatten();

    // 3. Missions (reuses Plan 76's pilot_mission_summary directly)
    let mission_sum = crate::db::pilot_mission_summary(conn, since.as_deref())?;
    let last_mission_at: Option<String> = conn
        .query_row(
            "SELECT MAX(COALESCE(closed_at, updated_at)) FROM pilot_missions
             WHERE status = 'complete'
               AND (?1 IS NULL OR COALESCE(closed_at, updated_at) >= ?1)",
            params![since],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .flatten();

    let local_summary = LocalContributionSummary {
        colony_tons,
        colony_deliveries,
        colony_built_slots,
        mining_refined_tons,
        mining_raw_collected,
        mining_cores_cracked,
        missions_active: mission_sum.active_count,
        missions_completed: mission_sum.completed_count,
        missions_failed: mission_sum.failed_count,
        missions_abandoned: mission_sum.abandoned_count,
        missions_reward_credits: mission_sum.total_reward_credits,
        missions_donated_credits: mission_sum.total_donated_credits,
        last_contribution_at: max_ts(&[last_colony_at, last_mining_at, last_mission_at]),
    };

    // 4. Opt-in sharing preview (D4/D6: honours per-activity flags, Plan 76 mission flags, & payout hiding)
    let sharing = load_corporation_sharing_settings(conn);
    let (shared_missions_count, shared_reward_raw, shared_donated_raw): (i64, i64, i64) =
        if sharing.missions && sharing.missions_master_visible {
            conn.query_row(
                "SELECT COUNT(*),
                        COALESCE(SUM(CASE WHEN reward > 0 THEN reward ELSE 0 END), 0),
                        COALESCE(SUM(CASE WHEN donated > 0 THEN donated ELSE 0 END), 0)
                 FROM pilot_missions
                 WHERE status = 'complete'
                   AND COALESCE(squadron_visible, 0) = 1
                   AND (?1 IS NULL OR COALESCE(closed_at, updated_at) >= ?1)",
                params![since],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap_or((0, 0, 0))
        } else {
            (0, 0, 0)
        };

    let missions_shared = sharing.missions && sharing.missions_master_visible;
    let shared_preview = SharedContributionPreview {
        any_shared: sharing.colonization || sharing.mining || missions_shared,
        colony_tons: sharing.colonization.then_some(local_summary.colony_tons),
        colony_deliveries: sharing
            .colonization
            .then_some(local_summary.colony_deliveries),
        mining_refined_tons: sharing
            .mining
            .then_some(local_summary.mining_refined_tons),
        mining_cores_cracked: sharing
            .mining
            .then_some(local_summary.mining_cores_cracked),
        missions_completed: missions_shared.then_some(shared_missions_count),
        missions_reward_credits: (missions_shared && sharing.payouts)
            .then_some(shared_reward_raw),
        missions_donated_credits: (missions_shared && sharing.payouts)
            .then_some(shared_donated_raw),
    };

    let (in_game_squadron_name, in_game_squadron_rank_name, in_game_squadron_rank_level) =
        load_latest_squadron_rank(conn);

    // 5. Promotions, Recognitions, and Objectives (local)
    let mut promotions = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT id, target_cmdr, from_rank, to_rank, note, recorded_by, recorded_at
                 FROM corp_promotions ORDER BY recorded_at DESC LIMIT 100",
            )
            .map_err(|e| format!("prepare corp_promotions: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CorpPromotionRecord {
                    id: r.get(0)?,
                    target_cmdr: r.get(1)?,
                    from_rank: r.get(2)?,
                    to_rank: r.get(3)?,
                    note: r.get(4)?,
                    recorded_by: r.get(5)?,
                    recorded_at: r.get(6)?,
                })
            })
            .map_err(|e| format!("query corp_promotions: {e}"))?;
        for row in rows {
            promotions.push(row.map_err(|e| format!("read corp_promotion: {e}"))?);
        }
    }

    let mut recognitions = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT id, target_cmdr, title, period_label, note, recorded_by, recorded_at
                 FROM corp_recognitions ORDER BY recorded_at DESC LIMIT 100",
            )
            .map_err(|e| format!("prepare corp_recognitions: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CorpRecognitionRecord {
                    id: r.get(0)?,
                    target_cmdr: r.get(1)?,
                    title: r.get(2)?,
                    period_label: r.get(3)?,
                    note: r.get(4)?,
                    recorded_by: r.get(5)?,
                    recorded_at: r.get(6)?,
                })
            })
            .map_err(|e| format!("query corp_recognitions: {e}"))?;
        for row in rows {
            recognitions.push(row.map_err(|e| format!("read corp_recognition: {e}"))?);
        }
    }

    let mut objectives = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT id, title, activity, target_amount, unit, deadline, opted_in, created_by, created_at
                 FROM corp_objectives ORDER BY created_at DESC LIMIT 50",
            )
            .map_err(|e| format!("prepare corp_objectives: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                let activity: String = r.get(2)?;
                let opted_in = r.get::<_, i64>(6)? != 0;
                let progress = if !opted_in {
                    0
                } else {
                    match activity.as_str() {
                        "colonization" => local_summary.colony_tons,
                        "mining" => local_summary.mining_refined_tons,
                        "missions" => local_summary.missions_completed,
                        _ => 0,
                    }
                };
                Ok(CorpObjectiveRecord {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    activity,
                    target_amount: r.get(3)?,
                    unit: r.get(4)?,
                    deadline: r.get(5)?,
                    opted_in,
                    current_progress: progress,
                    created_by: r.get(7)?,
                    created_at: r.get(8)?,
                })
            })
            .map_err(|e| format!("query corp_objectives: {e}"))?;
        for row in rows {
            objectives.push(row.map_err(|e| format!("read corp_objective: {e}"))?);
        }
    }

    Ok(CorporationOverview {
        window: norm_window,
        since,
        local_cmdr_name,
        in_game_squadron_name,
        in_game_squadron_rank_name,
        in_game_squadron_rank_level,
        local_summary,
        shared_preview,
        sharing,
        promotions,
        recognitions,
        objectives,
    })
}

pub fn record_corp_promotion(
    conn: &Connection,
    input: &NewCorpPromotionInput,
) -> Result<CorpPromotionRecord, String> {
    ensure_contribution_schema(conn)?;
    let target = input.target_cmdr.trim();
    let to_rank = input.to_rank.trim();
    if target.is_empty() || to_rank.is_empty() {
        return Err("Commander name and new rank are required.".to_string());
    }
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = format!("promo-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    let recorded_by = input
        .recorded_by
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Local Architect")
        .to_string();
    let from_rank = input
        .from_rank
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let note = input
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    conn.execute(
        "INSERT INTO corp_promotions (id, target_cmdr, from_rank, to_rank, note, recorded_by, recorded_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, target, from_rank, to_rank, note, recorded_by, now],
    )
    .map_err(|e| format!("insert corp_promotion: {e}"))?;
    Ok(CorpPromotionRecord {
        id,
        target_cmdr: target.to_string(),
        from_rank,
        to_rank: to_rank.to_string(),
        note,
        recorded_by,
        recorded_at: now,
    })
}

pub fn record_corp_recognition(
    conn: &Connection,
    input: &NewCorpRecognitionInput,
) -> Result<CorpRecognitionRecord, String> {
    ensure_contribution_schema(conn)?;
    let target = input.target_cmdr.trim();
    let title = input.title.trim();
    if target.is_empty() || title.is_empty() {
        return Err("Commander name and recognition title are required.".to_string());
    }
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = format!("recog-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    let recorded_by = input
        .recorded_by
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Local Architect")
        .to_string();
    let period_label = input
        .period_label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let note = input
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    conn.execute(
        "INSERT INTO corp_recognitions (id, target_cmdr, title, period_label, note, recorded_by, recorded_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, target, title, period_label, note, recorded_by, now],
    )
    .map_err(|e| format!("insert corp_recognition: {e}"))?;
    Ok(CorpRecognitionRecord {
        id,
        target_cmdr: target.to_string(),
        title: title.to_string(),
        period_label,
        note,
        recorded_by,
        recorded_at: now,
    })
}

pub fn create_corp_objective(
    conn: &Connection,
    input: &NewCorpObjectiveInput,
) -> Result<CorpObjectiveRecord, String> {
    ensure_contribution_schema(conn)?;
    let title = input.title.trim();
    let activity = match input.activity.trim().to_ascii_lowercase().as_str() {
        "colonization" => "colonization",
        "mining" => "mining",
        "missions" => "missions",
        other => {
            return Err(format!(
                "Unsupported objective activity '{other}'. Expected colonization, mining, or missions."
            ));
        }
    };
    if title.is_empty() || input.target_amount <= 0 {
        return Err("Objective title and positive target amount are required.".to_string());
    }
    let unit = input
        .unit
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(match activity {
            "missions" => "missions",
            _ => "t",
        })
        .to_string();
    let deadline = input
        .deadline
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let created_by = input
        .created_by
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Local Architect")
        .to_string();
    let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
    let id = format!("obj-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    conn.execute(
        "INSERT INTO corp_objectives (id, title, activity, target_amount, unit, deadline, opted_in, created_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8)",
        params![id, title, activity, input.target_amount, unit, deadline, created_by, now],
    )
    .map_err(|e| format!("insert corp_objective: {e}"))?;
    Ok(CorpObjectiveRecord {
        id,
        title: title.to_string(),
        activity: activity.to_string(),
        target_amount: input.target_amount,
        unit,
        deadline,
        opted_in: false,
        current_progress: 0,
        created_by,
        created_at: now,
    })
}

pub fn toggle_corp_objective_opt_in(
    conn: &Connection,
    id: &str,
    opted_in: bool,
) -> Result<(), String> {
    ensure_contribution_schema(conn)?;
    conn.execute(
        "UPDATE corp_objectives SET opted_in = ?2 WHERE id = ?1",
        params![id, if opted_in { 1 } else { 0 }],
    )
    .map_err(|e| format!("toggle corp_objective opt_in: {e}"))?;
    Ok(())
}

pub fn delete_corp_objective(conn: &Connection, id: &str) -> Result<(), String> {
    ensure_contribution_schema(conn)?;
    conn.execute("DELETE FROM corp_objectives WHERE id = ?1", params![id])
        .map_err(|e| format!("delete corp_objective: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();
        conn
    }

    #[test]
    fn plan78_summary_defaults_private_and_hides_payouts_until_opted_in() {
        let conn = test_conn();
        let now = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true);
        let old = (Utc::now() - Duration::days(20)).to_rfc3339_opts(SecondsFormat::Secs, true);

        // Depot contributions: 500t recent, 300t old
        conn.execute(
            "INSERT INTO depot_contributions (market_id, cmdr_name, commodity_symbol, commodity_name, amount, timestamp)
             VALUES (1, 'CMDR Test', 'steel', 'Steel', 500, ?1),
                    (1, 'CMDR Test', 'steel', 'Steel', 300, ?2)",
            params![now, old],
        )
        .unwrap();

        // Mining yields: 40t refined + 1 core recent, 100t refined old
        conn.execute(
            "INSERT INTO mining_yield_events (timestamp, yield_kind, symbol, display_name, qty)
             VALUES (?1, 'refined', 'platinum', 'Platinum', 40),
                    (?1, 'core_cracked', 'monazite', 'Monazite', 1),
                    (?2, 'refined', 'platinum', 'Platinum', 100)",
            params![now, old],
        )
        .unwrap();

        // Missions: 1 visible complete (reward 250k), 1 hidden complete (donated 1M)
        conn.execute(
            "INSERT INTO pilot_missions (mission_id, status, reward, donated, squadron_visible, closed_at, updated_at)
             VALUES ('m1', 'complete', 250000, NULL, 1, ?1, ?1),
                    ('m2', 'complete', 0, 1000000, 0, ?1, ?1)",
            params![now],
        )
        .unwrap();

        // Default 7d window: excludes 20d-old rows, all sharing flags default OFF.
        let ov_7d = load_corporation_overview(&conn, Some("7d")).unwrap();
        assert_eq!(ov_7d.local_summary.colony_tons, 500);
        assert_eq!(ov_7d.local_summary.colony_deliveries, 1);
        assert_eq!(ov_7d.local_summary.mining_refined_tons, 40);
        assert_eq!(ov_7d.local_summary.mining_cores_cracked, 1);
        assert_eq!(ov_7d.local_summary.missions_completed, 2);
        assert_eq!(ov_7d.local_summary.missions_reward_credits, 250_000);
        assert_eq!(ov_7d.local_summary.missions_donated_credits, 1_000_000);

        assert!(!ov_7d.sharing.colonization);
        assert!(!ov_7d.sharing.mining);
        assert!(!ov_7d.sharing.missions);
        assert!(!ov_7d.sharing.payouts);
        assert!(!ov_7d.shared_preview.any_shared);
        assert_eq!(ov_7d.shared_preview.colony_tons, None);
        assert_eq!(ov_7d.shared_preview.missions_completed, None);
        assert_eq!(ov_7d.shared_preview.missions_reward_credits, None);

        // All-time window includes old rows.
        let ov_all = load_corporation_overview(&conn, Some("all")).unwrap();
        assert_eq!(ov_all.local_summary.colony_tons, 800);
        assert_eq!(ov_all.local_summary.mining_refined_tons, 140);

        // Enable mission sharing + Plan 76 master toggle, keeping payouts OFF -> count shared (only m1), payouts still hidden!
        crate::db::set_missions_master_visible(&conn, true).unwrap();
        update_corporation_sharing_settings(
            &conn,
            &CorporationSharingPatch {
                missions: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let ov_missions_only = load_corporation_overview(&conn, Some("7d")).unwrap();
        assert!(ov_missions_only.shared_preview.any_shared);
        assert_eq!(ov_missions_only.shared_preview.missions_completed, Some(1));
        assert_eq!(ov_missions_only.shared_preview.missions_reward_credits, None);
        assert_eq!(ov_missions_only.shared_preview.missions_donated_credits, None);

        // Turn payouts ON -> reward for visible mission m1 is exposed, hidden mission m2's donation stays excluded.
        update_corporation_sharing_settings(
            &conn,
            &CorporationSharingPatch {
                payouts: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let ov_payouts = load_corporation_overview(&conn, Some("7d")).unwrap();
        assert_eq!(
            ov_payouts.shared_preview.missions_reward_credits,
            Some(250_000)
        );
        assert_eq!(ov_payouts.shared_preview.missions_donated_credits, Some(0));

        // Manual promotion, recognition, and objective opt-in progress.
        let promo = record_corp_promotion(
            &conn,
            &NewCorpPromotionInput {
                target_cmdr: "CMDR Test".into(),
                from_rank: Some("Agent".into()),
                to_rank: "Senior Logistics Officer".into(),
                note: Some("Led Era 2 hauling push".into()),
                recorded_by: Some("CMDR Dylan".into()),
            },
        )
        .unwrap();
        assert_eq!(promo.to_rank, "Senior Logistics Officer");

        let recog = record_corp_recognition(
            &conn,
            &NewCorpRecognitionInput {
                target_cmdr: "CMDR Test".into(),
                title: "Top Hauler — 7d".into(),
                period_label: Some("7d".into()),
                note: None,
                recorded_by: Some("CMDR Dylan".into()),
            },
        )
        .unwrap();
        assert_eq!(recog.title, "Top Hauler — 7d");

        let obj = create_corp_objective(
            &conn,
            &NewCorpObjectiveInput {
                title: "Steel Push".into(),
                activity: "colonization".into(),
                target_amount: 1000,
                unit: Some("t".into()),
                deadline: None,
                created_by: Some("CMDR Dylan".into()),
            },
        )
        .unwrap();
        toggle_corp_objective_opt_in(&conn, &obj.id, true).unwrap();

        let ov_final = load_corporation_overview(&conn, Some("7d")).unwrap();
        assert_eq!(ov_final.promotions.len(), 1);
        assert_eq!(ov_final.recognitions.len(), 1);
        assert_eq!(ov_final.objectives.len(), 1);
        assert!(ov_final.objectives[0].opted_in);
        assert_eq!(ov_final.objectives[0].current_progress, 500);
    }
}
