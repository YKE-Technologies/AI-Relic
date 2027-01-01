use super::load_pilot_state;
use super::types::{
    CommsMessageRecord, CommsReactionRecord, PilotActivityTotalsRow, SquadronChannelKeyRecord,
    SquadronCollectiveTotals, UserProfile, UserProfilePatch,
};
use crate::journal::models::PilotState;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension, Result as SqlResult};

fn sanitize_handle(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_start_matches('@').to_ascii_lowercase();
    let clean: String = trimmed
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(24)
        .collect();
    if clean.len() >= 2 {
        Some(clean)
    } else {
        None
    }
}

fn sum_delivered_tons_for_cmdr(conn: &Connection, cmdr_name: &str) -> i64 {
    conn.query_row(
        "SELECT COALESCE(SUM(amount), 0) FROM depot_contributions WHERE lower(COALESCE(cmdr_name, '')) = lower(?1)",
        params![cmdr_name],
        |r| r.get::<_, i64>(0),
    )
    .unwrap_or(0)
}

fn row_to_user_profile(r: &rusqlite::Row<'_>) -> SqlResult<UserProfile> {
    let pinned_raw: String = r.get(16)?;
    let pinned: Vec<String> = serde_json::from_str(&pinned_raw).unwrap_or_default();
    Ok(UserProfile {
        user_id: r.get(0)?,
        auth_provider: r.get(1)?,
        cmdr_name: r.get(2)?,
        handle: r.get(3)?,
        squadron_title: r.get(4)?,
        timezone: r.get(5)?,
        bio: r.get(6)?,
        avatar_data_url: r.get(7)?,
        encryption_pubkey: r.get(8)?,
        discord_handle: r.get(9)?,
        role: r.get(10)?,
        approved: r.get::<_, i64>(11)? != 0,
        ship_cargo_capacity: r.get(12)?,
        default_pad_size: r.get(13)?,
        default_sourcing_ly: r.get(14)?,
        home_carrier_market_id: r.get(15)?,
        pinned_commodities: pinned,
        total_delivered_tons: 0,
        updated_at: r.get(17)?,
    })
}

pub fn load_roster_profiles(conn: &Connection) -> Result<Vec<UserProfile>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT user_id, auth_provider, cmdr_name, handle, squadron_title, timezone, bio,
                   avatar_data_url, encryption_pubkey, discord_handle, role, approved,
                   ship_cargo_capacity, default_pad_size, default_sourcing_ly,
                   home_carrier_market_id, pinned_commodities_json, updated_at
            FROM user_profiles
            WHERE (
                -- Hide legacy local:default placeholder whenever an approved Discord YTEC profile exists
                user_id != 'local:default'
                OR NOT EXISTS (
                    SELECT 1 FROM user_profiles
                    WHERE auth_provider = 'discord_ytec' AND approved = 1
                )
            )
            AND (
                -- Hide stale unapproved pending Discord rows when operating on local:default
                approved = 1
                OR NOT EXISTS (
                    SELECT 1 FROM user_profiles
                    WHERE user_id = 'local:default'
                )
            )
            ORDER BY CASE WHEN role = 'architect' THEN 0 ELSE 1 END, cmdr_name ASC
            "#,
        )
        .map_err(|e| format!("prepare roster: {e}"))?;

    let rows: SqlResult<Vec<UserProfile>> = stmt
        .query_map([], row_to_user_profile)
        .map_err(|e| format!("query roster: {e}"))?
        .collect();
    let mut list = rows.map_err(|e| format!("collect roster: {e}"))?;
    let synced_tons_by_uid: std::collections::HashMap<String, i64> = conn
        .prepare(
            "SELECT user_id, colony_tons FROM squadron_activity_totals WHERE window_key = 'all'",
        )
        .ok()
        .and_then(|mut s| {
            s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
                .ok()
                .map(|it| it.filter_map(Result::ok).collect())
        })
        .unwrap_or_default();
    for p in &mut list {
        let local_tons = sum_delivered_tons_for_cmdr(conn, &p.cmdr_name);
        let synced_tons = synced_tons_by_uid.get(&p.user_id).copied().unwrap_or(0);
        p.total_delivered_tons = local_tons.max(synced_tons);
    }
    Ok(list)
}

pub fn load_squadron_collective_totals(
    conn: &Connection,
    window_key: &str,
) -> SquadronCollectiveTotals {
    let mut out = SquadronCollectiveTotals {
        window_key: window_key.to_string(),
        ..Default::default()
    };
    let Ok(mut stmt) = conn.prepare(
        r#"
        SELECT user_id, window_key, cmdr_name,
               colony_tons, colony_deliveries, colony_built_slots,
               mining_refined_tons, mining_raw_collected, mining_cores_cracked,
               missions_active, missions_completed, missions_failed, missions_abandoned,
               missions_reward_credits, missions_donated_credits,
               trade_bought_tons, trade_sold_tons, trade_realized_pnl_credits,
               last_activity_at, updated_at
        FROM squadron_activity_totals
        WHERE window_key = ?1
        ORDER BY colony_tons DESC, mining_refined_tons DESC, cmdr_name ASC
        "#,
    ) else {
        return out;
    };
    let rows: Vec<PilotActivityTotalsRow> = stmt
        .query_map(params![window_key], |r| {
            Ok(PilotActivityTotalsRow {
                user_id: r.get(0)?,
                window_key: r.get(1)?,
                cmdr_name: r.get(2)?,
                colony_tons: r.get(3)?,
                colony_deliveries: r.get(4)?,
                colony_built_slots: r.get(5)?,
                mining_refined_tons: r.get(6)?,
                mining_raw_collected: r.get(7)?,
                mining_cores_cracked: r.get(8)?,
                missions_active: r.get(9)?,
                missions_completed: r.get(10)?,
                missions_failed: r.get(11)?,
                missions_abandoned: r.get(12)?,
                missions_reward_credits: r.get(13)?,
                missions_donated_credits: r.get(14)?,
                trade_bought_tons: r.get(15)?,
                trade_sold_tons: r.get(16)?,
                trade_realized_pnl_credits: r.get(17)?,
                last_activity_at: r.get(18)?,
                updated_at: r.get(19)?,
            })
        })
        .ok()
        .map(|it| it.filter_map(Result::ok).collect())
        .unwrap_or_default();

    out.pilot_count = rows.len();
    for row in &rows {
        out.colony_tons += row.colony_tons;
        out.colony_deliveries += row.colony_deliveries;
        out.colony_built_slots += row.colony_built_slots;
        out.mining_refined_tons += row.mining_refined_tons;
        out.mining_raw_collected += row.mining_raw_collected;
        out.mining_cores_cracked += row.mining_cores_cracked;
        out.missions_active += row.missions_active;
        out.missions_completed += row.missions_completed;
        out.missions_failed += row.missions_failed;
        out.missions_abandoned += row.missions_abandoned;
        out.missions_reward_credits += row.missions_reward_credits;
        out.missions_donated_credits += row.missions_donated_credits;
        out.trade_bought_tons += row.trade_bought_tons;
        out.trade_sold_tons += row.trade_sold_tons;
        out.trade_realized_pnl_credits += row.trade_realized_pnl_credits;
    }
    out.by_pilot = rows;
    out
}

/// Migrates any locally customized fields & ownership from `local:default` into an
/// approved Discord YTEC profile, then removes the redundant `local:default` placeholder
/// so the commander never appears twice in the Roster.
fn merge_local_default_into_discord_profile(
    conn: &Connection,
    prof: &mut UserProfile,
    now: &str,
) {
    if prof.user_id == "local:default" || !prof.approved {
        return;
    }
    let local_opt: Option<UserProfile> = conn
        .query_row(
            r#"
            SELECT user_id, auth_provider, cmdr_name, handle, squadron_title, timezone, bio,
                   avatar_data_url, encryption_pubkey, discord_handle, role, approved,
                   ship_cargo_capacity, default_pad_size, default_sourcing_ly,
                   home_carrier_market_id, pinned_commodities_json, updated_at
            FROM user_profiles
            WHERE user_id = 'local:default'
            "#,
            [],
            row_to_user_profile,
        )
        .optional()
        .ok()
        .flatten();

    let Some(local) = local_opt else {
        return;
    };

    if prof.cmdr_name == "YTEC Pilot" && local.cmdr_name != "YTEC Pilot" {
        prof.cmdr_name = local.cmdr_name;
    }
    if prof.handle.is_none() {
        prof.handle = local.handle;
    }
    if (prof.squadron_title.is_none()
        || prof.squadron_title.as_deref() == Some("YKE Technologies Pilot"))
        && local.squadron_title.is_some()
    {
        prof.squadron_title = local.squadron_title;
    }
    if prof.timezone.is_none() {
        prof.timezone = local.timezone;
    }
    if prof.bio.trim().is_empty() && !local.bio.trim().is_empty() {
        prof.bio = local.bio;
    }
    if prof.avatar_data_url.is_none() {
        prof.avatar_data_url = local.avatar_data_url;
    }
    if prof.ship_cargo_capacity == 720 && local.ship_cargo_capacity != 720 {
        prof.ship_cargo_capacity = local.ship_cargo_capacity;
    }
    if prof.default_pad_size == "L" && local.default_pad_size != "L" {
        prof.default_pad_size = local.default_pad_size;
    }
    if prof.default_sourcing_ly == 50 && local.default_sourcing_ly != 50 {
        prof.default_sourcing_ly = local.default_sourcing_ly;
    }
    if prof.home_carrier_market_id.is_none() {
        prof.home_carrier_market_id = local.home_carrier_market_id;
    }
    if prof.pinned_commodities.is_empty() && !local.pinned_commodities.is_empty() {
        prof.pinned_commodities = local.pinned_commodities;
    }
    prof.updated_at = now.to_string();

    let pinned_json =
        serde_json::to_string(&prof.pinned_commodities).unwrap_or_else(|_| "[]".to_string());
    let _ = conn.execute(
        r#"
        UPDATE user_profiles
        SET cmdr_name = ?1, handle = ?2, squadron_title = ?3, timezone = ?4, bio = ?5,
            avatar_data_url = ?6, ship_cargo_capacity = ?7, default_pad_size = ?8,
            default_sourcing_ly = ?9, home_carrier_market_id = ?10,
            pinned_commodities_json = ?11, updated_at = ?12
        WHERE user_id = ?13
        "#,
        params![
            prof.cmdr_name,
            prof.handle,
            prof.squadron_title,
            prof.timezone,
            prof.bio,
            prof.avatar_data_url,
            prof.ship_cargo_capacity,
            prof.default_pad_size,
            prof.default_sourcing_ly,
            prof.home_carrier_market_id,
            pinned_json,
            prof.updated_at,
            prof.user_id,
        ],
    );
    let _ = conn.execute(
        "UPDATE construction_plans SET owner_user_id = ?1 WHERE owner_user_id = 'local:default'",
        params![prof.user_id],
    );
    let _ = conn.execute(
        "UPDATE hauler_claims SET owner_user_id = ?1 WHERE owner_user_id = 'local:default'",
        params![prof.user_id],
    );
    super::migrate_account_ai_core_prefs(conn, "local:default", &prof.user_id);
    let _ = conn.execute("DELETE FROM user_profiles WHERE user_id = 'local:default'", []);
}

/// Resolves (or lazily initializes) the active user profile bound either to the signed-in
/// YTEC Discord UUID or a stable local profile, auto-hydrating CMDR name from ED journals.
pub fn resolve_active_profile(
    conn: &Connection,
    session: Option<&crate::auth::discord_ytec::YtecSession>,
    pilot: &PilotState,
) -> Result<UserProfile, String> {
    let now = Utc::now().to_rfc3339();
    // Only bind active profile to Discord session once approved; otherwise keep established local Architect profile.
    let active_session = session.filter(|s| s.approved);
    let (user_id, auth_provider, role, approved, discord_handle, default_cmdr) = match active_session {
        Some(s) => (
            s.user_id.clone(),
            "discord_ytec".to_string(),
            s.role.clone(),
            s.approved,
            s.discord_handle.clone(),
            s.cmdr_name
                .clone()
                .or_else(|| pilot.cmdr_name.clone())
                .or_else(|| s.discord_handle.clone())
                .unwrap_or_else(|| "YTEC Pilot".to_string()),
        ),
        None => (
            "local:default".to_string(),
            "local".to_string(),
            "architect".to_string(),
            true,
            None,
            pilot
                .cmdr_name
                .clone()
                .unwrap_or_else(|| "YTEC Pilot".to_string()),
        ),
    };

    let existing: Option<UserProfile> = conn
        .query_row(
            r#"
            SELECT user_id, auth_provider, cmdr_name, handle, squadron_title, timezone, bio,
                   avatar_data_url, encryption_pubkey, discord_handle, role, approved,
                   ship_cargo_capacity, default_pad_size, default_sourcing_ly,
                   home_carrier_market_id, pinned_commodities_json, updated_at
            FROM user_profiles
            WHERE user_id = ?1
            "#,
            params![user_id],
            row_to_user_profile,
        )
        .optional()
        .map_err(|e| format!("load user_profile: {e}"))?;

    if let Some(mut prof) = existing {
        let mut dirty = false;
        if prof.cmdr_name == "YTEC Pilot" && default_cmdr != "YTEC Pilot" {
            prof.cmdr_name = default_cmdr;
            dirty = true;
        }
        if prof.role != role || prof.approved != approved || prof.discord_handle != discord_handle {
            prof.role = role;
            prof.approved = approved;
            prof.discord_handle = discord_handle;
            dirty = true;
        }
        if dirty {
            prof.updated_at = now.clone();
            let _ = conn.execute(
                r#"
                UPDATE user_profiles
                SET cmdr_name = ?1, discord_handle = ?2, role = ?3, approved = ?4, updated_at = ?5
                WHERE user_id = ?6
                "#,
                params![
                    prof.cmdr_name,
                    prof.discord_handle,
                    prof.role,
                    if prof.approved { 1 } else { 0 },
                    prof.updated_at,
                    prof.user_id,
                ],
            );
        }
        merge_local_default_into_discord_profile(conn, &mut prof, &now);
        prof.total_delivered_tons = sum_delivered_tons_for_cmdr(conn, &prof.cmdr_name);
        return Ok(prof);
    }

    let auto_handle = if default_cmdr != "YTEC Pilot" {
        sanitize_handle(&default_cmdr.replace(' ', "_"))
    } else {
        None
    };

    let mut created = UserProfile {
        user_id: user_id.clone(),
        auth_provider,
        cmdr_name: default_cmdr.clone(),
        handle: auto_handle,
        squadron_title: Some("YKE Technologies Pilot".to_string()),
        timezone: None,
        bio: String::new(),
        avatar_data_url: None,
        encryption_pubkey: None,
        discord_handle,
        role,
        approved,
        ship_cargo_capacity: 720,
        default_pad_size: "L".to_string(),
        default_sourcing_ly: 50,
        home_carrier_market_id: None,
        pinned_commodities: Vec::new(),
        total_delivered_tons: sum_delivered_tons_for_cmdr(conn, &default_cmdr),
        updated_at: now.clone(),
    };

    conn.execute(
        r#"
        INSERT INTO user_profiles (
            user_id, auth_provider, cmdr_name, handle, squadron_title, timezone, bio,
            avatar_data_url, encryption_pubkey, discord_handle, role, approved,
            ship_cargo_capacity, default_pad_size, default_sourcing_ly,
            home_carrier_market_id, pinned_commodities_json, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, '[]', ?17)
        "#,
        params![
            created.user_id,
            created.auth_provider,
            created.cmdr_name,
            created.handle,
            created.squadron_title,
            created.timezone,
            created.bio,
            created.avatar_data_url,
            created.encryption_pubkey,
            created.discord_handle,
            created.role,
            if created.approved { 1 } else { 0 },
            created.ship_cargo_capacity,
            created.default_pad_size,
            created.default_sourcing_ly,
            created.home_carrier_market_id,
            created.updated_at,
        ],
    )
    .map_err(|e| format!("insert user_profile: {e}"))?;

    merge_local_default_into_discord_profile(conn, &mut created, &now);
    Ok(created)
}

pub fn update_user_profile(
    conn: &Connection,
    session: Option<&crate::auth::discord_ytec::YtecSession>,
    patch: UserProfilePatch,
) -> Result<UserProfile, String> {
    let pilot = load_pilot_state(conn)?;
    let mut prof = resolve_active_profile(conn, session, &pilot)?;

    if let Some(name) = patch.cmdr_name {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            prof.cmdr_name = trimmed.chars().take(48).collect();
        }
    }
    if let Some(handle_opt) = patch.handle {
        prof.handle = handle_opt.and_then(|h| sanitize_handle(&h));
    }
    if let Some(title_opt) = patch.squadron_title {
        prof.squadron_title = title_opt.and_then(|t| {
            let trimmed = t.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.chars().take(64).collect())
            }
        });
    }
    if let Some(tz_opt) = patch.timezone {
        prof.timezone = tz_opt.and_then(|t| {
            let trimmed = t.trim().to_uppercase();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.chars().take(24).collect())
            }
        });
    }
    if let Some(bio) = patch.bio {
        prof.bio = bio.trim().chars().take(600).collect();
    }
    if let Some(avatar_opt) = patch.avatar_data_url {
        match avatar_opt {
            None => prof.avatar_data_url = None,
            Some(url) => {
                let trimmed = url.trim();
                if trimmed.is_empty() {
                    prof.avatar_data_url = None;
                } else if trimmed.len() > 350_000 {
                    return Err("Avatar image is too large (max ~250 KB after compression).".to_string());
                } else if trimmed.starts_with("data:image/") || trimmed.starts_with("https://") {
                    prof.avatar_data_url = Some(trimmed.to_string());
                } else {
                    return Err("Avatar must be a valid image data URL or HTTPS URL.".to_string());
                }
            }
        }
    }
    if let Some(cap) = patch.ship_cargo_capacity {
        prof.ship_cargo_capacity = cap.clamp(16, 10_000);
    }
    if let Some(pad) = patch.default_pad_size {
        if pad == "L" || pad == "M" {
            prof.default_pad_size = pad;
        }
    }
    if let Some(ly) = patch.default_sourcing_ly {
        prof.default_sourcing_ly = ly.clamp(5, 500);
    }
    if let Some(home) = patch.home_carrier_market_id {
        prof.home_carrier_market_id = home;
    }
    if let Some(pinned) = patch.pinned_commodities {
        let mut clean: Vec<String> = pinned
            .into_iter()
            .map(|s| crate::journal::models::normalize_commodity_symbol(&s))
            .filter(|s| !s.is_empty())
            .collect();
        clean.sort();
        clean.dedup();
        prof.pinned_commodities = clean;
    }

    prof.updated_at = Utc::now().to_rfc3339();
    let pinned_json =
        serde_json::to_string(&prof.pinned_commodities).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        r#"
        UPDATE user_profiles
        SET cmdr_name = ?1,
            handle = ?2,
            squadron_title = ?3,
            timezone = ?4,
            bio = ?5,
            avatar_data_url = ?6,
            ship_cargo_capacity = ?7,
            default_pad_size = ?8,
            default_sourcing_ly = ?9,
            home_carrier_market_id = ?10,
            pinned_commodities_json = ?11,
            updated_at = ?12
        WHERE user_id = ?13
        "#,
        params![
            prof.cmdr_name,
            prof.handle,
            prof.squadron_title,
            prof.timezone,
            prof.bio,
            prof.avatar_data_url,
            prof.ship_cargo_capacity,
            prof.default_pad_size,
            prof.default_sourcing_ly,
            prof.home_carrier_market_id,
            pinned_json,
            prof.updated_at,
            prof.user_id,
        ],
    )
    .map_err(|e| format!("update user_profile: {e}"))?;

    prof.total_delivered_tons = sum_delivered_tons_for_cmdr(conn, &prof.cmdr_name);
    Ok(prof)
}

pub fn set_user_encryption_pubkey(
    conn: &Connection,
    user_id: &str,
    pubkey_b64: &str,
) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE user_profiles SET encryption_pubkey = ?1, updated_at = ?2 WHERE user_id = ?3",
        params![pubkey_b64, now, user_id],
    )
    .map_err(|e| format!("set encryption_pubkey: {e}"))?;
    Ok(())
}

pub fn insert_comms_message(
    conn: &Connection,
    msg: &CommsMessageRecord,
) -> Result<(), String> {
    conn.execute(
        r#"
        INSERT OR REPLACE INTO comms_messages (
            id, room_id, room_kind, sender_id, sender_cmdr, sender_handle,
            recipient_id, body_text, ciphertext_b64, nonce_b64,
            sender_pubkey_b64, recipient_pubkey_b64, key_epoch, attachment_json, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
        "#,
        params![
            msg.id,
            msg.room_id,
            msg.room_kind,
            msg.sender_id,
            msg.sender_cmdr,
            msg.sender_handle,
            msg.recipient_id,
            msg.body_text,
            msg.ciphertext_b64,
            msg.nonce_b64,
            msg.sender_pubkey_b64,
            msg.recipient_pubkey_b64,
            msg.key_epoch,
            msg.attachment_json,
            msg.created_at,
        ],
    )
    .map_err(|e| format!("insert comms message: {e}"))?;
    Ok(())
}

pub fn list_comms_messages_for_room(
    conn: &Connection,
    room_id: &str,
    limit: i64,
) -> Result<Vec<CommsMessageRecord>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, room_id, room_kind, sender_id, sender_cmdr, sender_handle,
                   recipient_id, body_text, ciphertext_b64, nonce_b64,
                   sender_pubkey_b64, recipient_pubkey_b64, key_epoch, attachment_json, created_at
            FROM comms_messages
            WHERE room_id = ?1
            ORDER BY created_at DESC, rowid DESC
            LIMIT ?2
            "#,
        )
        .map_err(|e| format!("prepare list comms: {e}"))?;

    let rows: SqlResult<Vec<CommsMessageRecord>> = stmt
        .query_map(params![room_id, limit], |r| {
            Ok(CommsMessageRecord {
                id: r.get(0)?,
                room_id: r.get(1)?,
                room_kind: r.get(2)?,
                sender_id: r.get(3)?,
                sender_cmdr: r.get(4)?,
                sender_handle: r.get(5)?,
                recipient_id: r.get(6)?,
                body_text: r.get(7)?,
                ciphertext_b64: r.get(8)?,
                nonce_b64: r.get(9)?,
                sender_pubkey_b64: r.get(10)?,
                recipient_pubkey_b64: r.get(11)?,
                key_epoch: r.get(12)?,
                attachment_json: r.get(13)?,
                created_at: r.get(14)?,
            })
        })
        .map_err(|e| format!("query comms: {e}"))?
        .collect();
    let mut list = rows.map_err(|e| format!("collect comms: {e}"))?;
    list.reverse();
    Ok(list)
}

pub fn delete_comms_message(conn: &Connection, id: &str) -> Result<(), String> {
    let _ = conn.execute("DELETE FROM comms_outbox WHERE message_id = ?1", params![id]);
    conn.execute("DELETE FROM comms_messages WHERE id = ?1", params![id])
        .map_err(|e| format!("delete comms message {id}: {e}"))?;
    Ok(())
}

pub fn load_comms_message_by_id(
    conn: &Connection,
    id: &str,
) -> Result<Option<CommsMessageRecord>, String> {
    conn.query_row(
        r#"
        SELECT id, room_id, room_kind, sender_id, sender_cmdr, sender_handle, recipient_id,
               body_text, ciphertext_b64, nonce_b64, sender_pubkey_b64, recipient_pubkey_b64,
               key_epoch, attachment_json, created_at
        FROM comms_messages
        WHERE id = ?1
        "#,
        params![id],
        |r| {
            Ok(CommsMessageRecord {
                id: r.get(0)?,
                room_id: r.get(1)?,
                room_kind: r.get(2)?,
                sender_id: r.get(3)?,
                sender_cmdr: r.get(4)?,
                sender_handle: r.get(5)?,
                recipient_id: r.get(6)?,
                body_text: r.get(7)?,
                ciphertext_b64: r.get(8)?,
                nonce_b64: r.get(9)?,
                sender_pubkey_b64: r.get(10)?,
                recipient_pubkey_b64: r.get(11)?,
                key_epoch: r.get(12)?,
                attachment_json: r.get(13)?,
                created_at: r.get(14)?,
            })
        },
    )
    .optional()
    .map_err(|e| format!("load comms message by id: {e}"))
}

#[derive(Debug, Clone)]
pub struct CommsOutboxEntry {
    pub message_id: String,
    pub attempts: i64,
    pub last_error: Option<String>,
}

pub fn enqueue_comms_outbox(
    conn: &Connection,
    message_id: &str,
    last_error: Option<&str>,
) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        r#"
        INSERT INTO comms_outbox (message_id, attempts, last_error, created_at, updated_at)
        VALUES (?1, 1, ?2, ?3, ?3)
        ON CONFLICT(message_id) DO UPDATE SET
            attempts = comms_outbox.attempts + 1,
            last_error = excluded.last_error,
            updated_at = excluded.updated_at
        "#,
        params![message_id, last_error, now],
    )
    .map_err(|e| format!("enqueue comms_outbox: {e}"))?;
    Ok(())
}

pub fn remove_comms_outbox(conn: &Connection, message_id: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM comms_outbox WHERE message_id = ?1",
        params![message_id],
    )
    .map_err(|e| format!("remove comms_outbox: {e}"))?;
    Ok(())
}

pub fn load_comms_outbox_entries(conn: &Connection) -> Vec<CommsOutboxEntry> {
    let Ok(mut stmt) = conn.prepare(
        "SELECT message_id, attempts, last_error FROM comms_outbox ORDER BY created_at ASC",
    ) else {
        return Vec::new();
    };
    stmt.query_map([], |r| {
        Ok(CommsOutboxEntry {
            message_id: r.get(0)?,
            attempts: r.get(1)?,
            last_error: r.get(2)?,
        })
    })
    .ok()
    .map(|rows| rows.filter_map(Result::ok).collect())
    .unwrap_or_default()
}

pub fn load_comms_outbox_map(
    conn: &Connection,
) -> std::collections::HashMap<String, CommsOutboxEntry> {
    load_comms_outbox_entries(conn)
        .into_iter()
        .map(|e| (e.message_id.clone(), e))
        .collect()
}

/// Clears strictly remote-backed social caches on account sign-out or account switch
/// so another account signing in on the same PC never sees stale messages or wrapped keys.
/// Local journals, career history, hangar, construction plans, and local logs remain untouched.
pub fn clear_remote_social_cache_on_sign_out(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        DELETE FROM comms_messages;
        DELETE FROM comms_outbox;
        DELETE FROM comms_reactions;
        DELETE FROM squadron_channel_keys;
        DELETE FROM squadron_activity_totals;
        "#,
    )
    .map_err(|e| format!("clear remote social cache: {e}"))?;
    let _ = super::set_setting_str(conn, COMMS_TOMBSTONES_KEY, "[]");
    let _ = clear_channel_key_rewrap_pending(conn);
    let _ = clear_all_sync_cursors(conn);
    Ok(())
}

/// Plan 99 M99.1/M99.2: Read a per-user/per-table sync push digest or pull watermark.
pub fn get_sync_cursor(conn: &Connection, key: &str) -> Option<String> {
    super::get_setting_str(conn, key).filter(|s| !s.trim().is_empty())
}

/// Plan 99 M99.1/M99.2: Persist a per-user/per-table sync push digest or pull watermark.
pub fn set_sync_cursor(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    super::set_setting_str(conn, key, value)
}

/// Plan 99 M99.1/M99.2: Clear all push digests and pull watermarks on sign-out/account switch
/// so the next login runs a clean initial baseline sync.
pub fn clear_all_sync_cursors(conn: &Connection) -> Result<(), String> {
    conn.execute(
        "DELETE FROM app_settings WHERE key LIKE 'sync_push_digest:%' OR key LIKE 'sync_pull_watermark:%'",
        [],
    )
    .map_err(|e| format!("clear sync cursors: {e}"))?;
    Ok(())
}

pub const COMMS_TOMBSTONES_KEY: &str = "comms_deleted_tombstones_v1";
pub const E2EE_REWRAP_PENDING_KEY: &str = "e2ee_channel_key_rewrap_pending_v1";

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
pub struct ChannelKeyRewrapPending {
    pub user_id: String,
    pub pubkey_b64: String,
}

pub fn load_comms_tombstones(conn: &Connection) -> std::collections::HashSet<String> {
    let Some(raw) = super::get_setting_str(conn, COMMS_TOMBSTONES_KEY) else {
        return std::collections::HashSet::new();
    };
    serde_json::from_str::<Vec<String>>(&raw)
        .unwrap_or_default()
        .into_iter()
        .filter(|id| !id.trim().is_empty())
        .collect()
}

pub fn add_comms_tombstone(conn: &Connection, id: &str) -> Result<(), String> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let mut set = load_comms_tombstones(conn);
    set.insert(trimmed.to_string());
    let mut list: Vec<String> = set.into_iter().collect();
    list.sort();
    let encoded = serde_json::to_string(&list).map_err(|e| format!("encode comms tombstones: {e}"))?;
    super::set_setting_str(conn, COMMS_TOMBSTONES_KEY, &encoded)
}

pub fn remove_comms_tombstone(conn: &Connection, id: &str) -> Result<(), String> {
    let mut set = load_comms_tombstones(conn);
    if !set.remove(id.trim()) {
        return Ok(());
    }
    let mut list: Vec<String> = set.into_iter().collect();
    list.sort();
    let encoded = serde_json::to_string(&list).map_err(|e| format!("encode comms tombstones: {e}"))?;
    super::set_setting_str(conn, COMMS_TOMBSTONES_KEY, &encoded)
}

pub fn get_channel_key_rewrap_pending(conn: &Connection) -> Option<ChannelKeyRewrapPending> {
    let raw = super::get_setting_str(conn, E2EE_REWRAP_PENDING_KEY)?;
    if raw.trim().is_empty() {
        return None;
    }
    serde_json::from_str::<ChannelKeyRewrapPending>(&raw).ok()
}

pub fn set_channel_key_rewrap_pending(
    conn: &Connection,
    user_id: &str,
    pubkey_b64: &str,
) -> Result<(), String> {
    let payload = ChannelKeyRewrapPending {
        user_id: user_id.to_string(),
        pubkey_b64: pubkey_b64.to_string(),
    };
    let encoded =
        serde_json::to_string(&payload).map_err(|e| format!("encode e2ee rewrap pending: {e}"))?;
    super::set_setting_str(conn, E2EE_REWRAP_PENDING_KEY, &encoded)
}

pub fn clear_channel_key_rewrap_pending(conn: &Connection) -> Result<(), String> {
    super::set_setting_str(conn, E2EE_REWRAP_PENDING_KEY, "")
}

/// Plan 54 (D2): merges a remote channel-key envelope into SQLite without overwriting a local
/// envelope whose `sender_pubkey_b64` matches the recipient's current identity public key when
/// the remote envelope's `sender_pubkey_b64` does not. Returns `Ok(true)` if written, `Ok(false)`
/// if skipped to protect a newer local re-wrap.
pub fn merge_remote_squadron_channel_key(
    conn: &Connection,
    rec: &SquadronChannelKeyRecord,
    current_identity_pubkey: Option<&str>,
) -> Result<bool, String> {
    let existing_sender: Option<String> = conn
        .query_row(
            "SELECT sender_pubkey_b64 FROM squadron_channel_keys WHERE epoch = ?1 AND recipient_user_id = ?2",
            params![rec.epoch, rec.recipient_user_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("query existing channel key sender: {e}"))?;

    if let Some(local_sender) = existing_sender {
        // Resolve the recipient's current identity public key from explicit caller override,
        // pending rewrap marker, or persisted user_profiles.encryption_pubkey.
        let active_pubkey: Option<String> = current_identity_pubkey
            .filter(|k| !k.trim().is_empty())
            .map(str::to_string)
            .or_else(|| {
                get_channel_key_rewrap_pending(conn)
                    .filter(|p| p.user_id == rec.recipient_user_id && !p.pubkey_b64.trim().is_empty())
                    .map(|p| p.pubkey_b64)
            })
            .or_else(|| {
                conn.query_row(
                    "SELECT encryption_pubkey FROM user_profiles WHERE user_id = ?1",
                    params![rec.recipient_user_id],
                    |r| r.get::<_, Option<String>>(0),
                )
                .optional()
                .ok()
                .flatten()
                .flatten()
                .filter(|k| !k.trim().is_empty())
            });

        if let Some(ref cur_pk) = active_pubkey {
            if local_sender == *cur_pk && rec.sender_pubkey_b64 != *cur_pk {
                return Ok(false);
            }
        }
    }

    upsert_squadron_channel_key(conn, rec)?;
    Ok(true)
}

pub fn upsert_squadron_channel_key(
    conn: &Connection,
    rec: &SquadronChannelKeyRecord,
) -> Result<(), String> {
    conn.execute(
        r#"
        INSERT INTO squadron_channel_keys (
            epoch, recipient_user_id, wrapped_key_b64, nonce_b64,
            sender_pubkey_b64, created_by, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ON CONFLICT(epoch, recipient_user_id) DO UPDATE SET
            wrapped_key_b64 = excluded.wrapped_key_b64,
            nonce_b64 = excluded.nonce_b64,
            sender_pubkey_b64 = excluded.sender_pubkey_b64,
            created_by = COALESCE(excluded.created_by, squadron_channel_keys.created_by),
            created_at = excluded.created_at
        "#,
        params![
            rec.epoch,
            rec.recipient_user_id,
            rec.wrapped_key_b64,
            rec.nonce_b64,
            rec.sender_pubkey_b64,
            rec.created_by,
            rec.created_at,
        ],
    )
    .map_err(|e| format!("upsert squadron channel key: {e}"))?;
    Ok(())
}

pub fn load_squadron_channel_keys_for_user(
    conn: &Connection,
    user_id: &str,
) -> Result<Vec<SquadronChannelKeyRecord>, String> {
    let mut stmt = conn
        .prepare(
            r#"
            SELECT epoch, recipient_user_id, wrapped_key_b64, nonce_b64,
                   sender_pubkey_b64, created_by, created_at
            FROM squadron_channel_keys
            WHERE recipient_user_id = ?1
            ORDER BY epoch DESC
            "#,
        )
        .map_err(|e| format!("prepare channel keys: {e}"))?;
    let rows: SqlResult<Vec<SquadronChannelKeyRecord>> = stmt
        .query_map(params![user_id], |r| {
            Ok(SquadronChannelKeyRecord {
                epoch: r.get(0)?,
                recipient_user_id: r.get(1)?,
                wrapped_key_b64: r.get(2)?,
                nonce_b64: r.get(3)?,
                sender_pubkey_b64: r.get(4)?,
                created_by: r.get(5)?,
                created_at: r.get(6)?,
            })
        })
        .map_err(|e| format!("query channel keys: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect channel keys: {e}"))
}

pub const VALID_REACTION_KEYS: &[&str] = &[
    "ack",
    "salute",
    "hauling",
    "boost",
    "alert",
    "star",
    "thumbs_up",
    "caution",
];

pub fn is_valid_reaction_key(key: &str) -> bool {
    VALID_REACTION_KEYS.contains(&key)
}

pub fn load_comms_reactions_for_messages(
    conn: &Connection,
    message_ids: &[String],
) -> Result<Vec<CommsReactionRecord>, String> {
    let clean: Vec<&str> = message_ids
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .take(250)
        .collect();
    if clean.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders: Vec<String> = (1..=clean.len()).map(|i| format!("?{i}")).collect();
    let sql = format!(
        "SELECT message_id, user_id, cmdr_name, reaction_key, created_at
         FROM comms_reactions
         WHERE message_id IN ({})
         ORDER BY created_at ASC",
        placeholders.join(", ")
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("prepare comms reactions: {e}"))?;
    let rows: SqlResult<Vec<CommsReactionRecord>> = stmt
        .query_map(rusqlite::params_from_iter(clean.iter()), |r| {
            Ok(CommsReactionRecord {
                message_id: r.get(0)?,
                user_id: r.get(1)?,
                cmdr_name: r.get(2)?,
                reaction_key: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .map_err(|e| format!("query comms reactions: {e}"))?
        .collect();
    rows.map_err(|e| format!("collect comms reactions: {e}"))
}

/// Toggles a local reaction row. Returns `(added, record)`.
pub fn toggle_local_comms_reaction(
    conn: &Connection,
    message_id: &str,
    user_id: &str,
    cmdr_name: &str,
    reaction_key: &str,
) -> Result<(bool, CommsReactionRecord), String> {
    let exists: bool = conn
        .query_row(
            "SELECT 1 FROM comms_reactions WHERE message_id = ?1 AND user_id = ?2 AND reaction_key = ?3",
            params![message_id, user_id, reaction_key],
            |_| Ok(true),
        )
        .optional()
        .map_err(|e| format!("check comms reaction: {e}"))?
        .unwrap_or(false);
    let now = Utc::now().to_rfc3339();
    let rec = CommsReactionRecord {
        message_id: message_id.to_string(),
        user_id: user_id.to_string(),
        cmdr_name: cmdr_name.to_string(),
        reaction_key: reaction_key.to_string(),
        created_at: now.clone(),
    };
    if exists {
        conn.execute(
            "DELETE FROM comms_reactions WHERE message_id = ?1 AND user_id = ?2 AND reaction_key = ?3",
            params![message_id, user_id, reaction_key],
        )
        .map_err(|e| format!("delete local comms reaction: {e}"))?;
        Ok((false, rec))
    } else {
        conn.execute(
            "INSERT OR REPLACE INTO comms_reactions (message_id, user_id, cmdr_name, reaction_key, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![message_id, user_id, cmdr_name, reaction_key, now],
        )
        .map_err(|e| format!("insert local comms reaction: {e}"))?;
        Ok((true, rec))
    }
}

pub fn replace_comms_reactions_for_messages(
    conn: &Connection,
    message_ids: &[String],
    rows: &[CommsReactionRecord],
) -> Result<(), String> {
    let clean: Vec<&str> = message_ids
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .take(250)
        .collect();
    if clean.is_empty() {
        return Ok(());
    }
    let placeholders: Vec<String> = (1..=clean.len()).map(|i| format!("?{i}")).collect();
    let del_sql = format!(
        "DELETE FROM comms_reactions WHERE message_id IN ({})",
        placeholders.join(", ")
    );
    conn.execute(&del_sql, rusqlite::params_from_iter(clean.iter()))
        .map_err(|e| format!("clear cached comms reactions: {e}"))?;
    for r in rows {
        conn.execute(
            "INSERT OR REPLACE INTO comms_reactions (message_id, user_id, cmdr_name, reaction_key, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![r.message_id, r.user_id, r.cmdr_name, r.reaction_key, r.created_at],
        )
        .map_err(|e| format!("upsert cached comms reaction: {e}"))?;
    }
    Ok(())
}

pub fn get_latest_channel_key_epoch(conn: &Connection) -> i64 {
    conn.query_row(
        "SELECT COALESCE(MAX(epoch), 0) FROM squadron_channel_keys",
        [],
        |r| r.get::<_, i64>(0),
    )
    .unwrap_or(0)
}

#[cfg(test)]
mod social_audit_tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    #[test]
    fn list_comms_messages_returns_newest_limit_in_chronological_order() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        for i in 1..=5 {
            let rec = CommsMessageRecord {
                id: format!("m-{i}"),
                room_id: "channel:colony-ops".to_string(),
                room_kind: "channel".to_string(),
                sender_id: "u-1".to_string(),
                sender_cmdr: "CMDR Test".to_string(),
                sender_handle: None,
                recipient_id: None,
                body_text: Some(format!("msg {i}")),
                ciphertext_b64: None,
                nonce_b64: None,
                sender_pubkey_b64: None,
                recipient_pubkey_b64: None,
                key_epoch: None,
                attachment_json: None,
                created_at: format!("2026-12-27T12:00:0{i}Z"),
            };
            insert_comms_message(&conn, &rec).unwrap();
        }

        let recent = list_comms_messages_for_room(&conn, "channel:colony-ops", 3).unwrap();
        let ids: Vec<&str> = recent.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, vec!["m-3", "m-4", "m-5"]);
    }

    #[test]
    fn comms_outbox_tracks_retries_and_sign_out_clears_remote_social_cache() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let rec = CommsMessageRecord {
            id: "dm-outbox-1".to_string(),
            room_id: "dm:a__b".to_string(),
            room_kind: "dm".to_string(),
            sender_id: "a".to_string(),
            sender_cmdr: "CMDR A".to_string(),
            sender_handle: None,
            recipient_id: Some("b".to_string()),
            body_text: None,
            ciphertext_b64: Some("ct".to_string()),
            nonce_b64: Some("nonce".to_string()),
            sender_pubkey_b64: Some("spub".to_string()),
            recipient_pubkey_b64: Some("rpub".to_string()),
            key_epoch: None,
            attachment_json: None,
            created_at: "2026-12-30T12:00:00Z".to_string(),
        };
        insert_comms_message(&conn, &rec).unwrap();
        enqueue_comms_outbox(&conn, &rec.id, Some("network timeout")).unwrap();
        enqueue_comms_outbox(&conn, &rec.id, Some("still offline")).unwrap();

        let map = load_comms_outbox_map(&conn);
        let entry = map.get("dm-outbox-1").expect("outbox row present");
        assert_eq!(entry.attempts, 2);
        assert_eq!(entry.last_error.as_deref(), Some("still offline"));

        let loaded = load_comms_message_by_id(&conn, "dm-outbox-1")
            .unwrap()
            .expect("message present");
        assert_eq!(loaded.room_id, "dm:a__b");

        clear_remote_social_cache_on_sign_out(&conn).unwrap();
        assert!(load_comms_outbox_entries(&conn).is_empty());
        assert!(load_comms_message_by_id(&conn, "dm-outbox-1").unwrap().is_none());
    }

    #[test]
    fn comms_reactions_toggle_and_clear_on_sign_out() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        let (added, _) =
            toggle_local_comms_reaction(&conn, "msg-1", "u-1", "CMDR Dylan", "ack").unwrap();
        assert!(added);
        let list = load_comms_reactions_for_messages(&conn, &["msg-1".to_string()]).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].reaction_key, "ack");

        let (added_again, _) =
            toggle_local_comms_reaction(&conn, "msg-1", "u-1", "CMDR Dylan", "ack").unwrap();
        assert!(!added_again);
        assert!(load_comms_reactions_for_messages(&conn, &["msg-1".to_string()])
            .unwrap()
            .is_empty());

        let _ = toggle_local_comms_reaction(&conn, "msg-1", "u-1", "CMDR Dylan", "salute").unwrap();
        clear_remote_social_cache_on_sign_out(&conn).unwrap();
        assert!(load_comms_reactions_for_messages(&conn, &["msg-1".to_string()])
            .unwrap()
            .is_empty());
    }
}
