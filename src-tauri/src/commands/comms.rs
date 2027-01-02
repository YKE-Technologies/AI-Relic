use super::*;

// --- Phase 8: Social Hub, Squadron Comms & Native Rust E2EE DMs ---

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommsMessageDto {
    pub id: String,
    pub room_id: String,
    pub room_kind: String,
    pub sender_id: String,
    pub sender_cmdr: String,
    pub sender_handle: Option<String>,
    pub recipient_id: Option<String>,
    pub text: String,
    pub encrypted: bool,
    pub decryption_failed: bool,
    pub delivery_state: String, // "sent" | "pending" | "failed"
    pub delivery_error: Option<String>,
    pub attachment: Option<Value>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommsRoomBundle {
    pub messages: Vec<CommsMessageDto>,
    pub safety_number: Option<String>,
    pub voice_wing_url: Option<String>,
    pub channel_key_epoch: Option<i64>,
    pub channel_key_fingerprint: Option<String>,
    pub pending_outbox_count: usize,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceIceServerConfig {
    pub urls: Vec<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub credential: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SquadronChannelKeyInfo {
    pub epoch: i64,
    pub fingerprint: String,
    pub wrapped_members: usize,
}

pub(super) fn load_unwrapped_channel_keys(
    conn: &rusqlite::Connection,
    user_id: &str,
    secret: &x25519_dalek::StaticSecret,
) -> std::collections::HashMap<i64, [u8; 32]> {
    let mut map = std::collections::HashMap::new();
    let Ok(rows) = db::load_squadron_channel_keys_for_user(conn, user_id) else {
        return map;
    };
    for row in rows {
        if let Ok(key) = e2ee::unwrap_channel_key(
            secret,
            &row.sender_pubkey_b64,
            row.epoch,
            &row.wrapped_key_b64,
            &row.nonce_b64,
        ) {
            map.insert(row.epoch, key);
        }
    }
    map
}

fn ensure_or_create_channel_key_locked(
    conn: &rusqlite::Connection,
    profile: &UserProfile,
    secret: &x25519_dalek::StaticSecret,
    info: &E2eeIdentityInfo,
    force_rotate: bool,
    allow_mint: bool,
) -> Result<(i64, [u8; 32], Vec<db::SquadronChannelKeyRecord>), String> {
    if !force_rotate {
        let keys = load_unwrapped_channel_keys(conn, &profile.user_id, secret);
        if let Some((&epoch, &key)) = keys.iter().max_by_key(|(ep, _)| *ep) {
            return Ok((epoch, key, Vec::new()));
        }
    }

    if !allow_mint {
        return Err(
            "No Squadron Channel E2EE key has been wrapped for your account yet. Your public key has been published; ask a Squadron Architect to sync or rotate keys."
                .to_string(),
        );
    }

    let next_epoch = db::get_latest_channel_key_epoch(conn).max(0) + 1;
    let raw_key = e2ee::generate_channel_key_bytes();
    let now = Utc::now().to_rfc3339();

    let mut targets: Vec<(String, String)> = vec![(profile.user_id.clone(), info.public_key_b64.clone())];
    if let Ok(roster) = db::load_roster_profiles(conn) {
        for m in roster {
            if m.user_id == profile.user_id || !m.approved {
                continue;
            }
            if let Some(pub_b64) = m.encryption_pubkey.as_deref().filter(|s| !s.trim().is_empty()) {
                targets.push((m.user_id, pub_b64.to_string()));
            }
        }
    }

    let mut envelopes = Vec::with_capacity(targets.len());
    for (uid, pub_b64) in targets {
        if let Ok(wrapped) = e2ee::wrap_channel_key(secret, &pub_b64, next_epoch, &raw_key) {
            let rec = db::SquadronChannelKeyRecord {
                epoch: next_epoch,
                recipient_user_id: uid,
                wrapped_key_b64: wrapped.wrapped_key_b64,
                nonce_b64: wrapped.nonce_b64,
                sender_pubkey_b64: wrapped.sender_pubkey_b64,
                created_by: Some(profile.user_id.clone()),
                created_at: now.clone(),
            };
            db::upsert_squadron_channel_key(conn, &rec)?;
            envelopes.push(rec);
        }
    }

    Ok((next_epoch, raw_key, envelopes))
}

/// Plan 54 (D1): retries any locally tombstoned comms message deletes against Supabase.
pub(super) async fn retry_pending_comms_deletes(
    state: &State<'_, AppState>,
    session: &discord_ytec::YtecSession,
) {
    let tombstones: Vec<String> = {
        let Ok(conn) = state.db.lock() else {
            return;
        };
        db::load_comms_tombstones(&conn).into_iter().collect()
    };
    if tombstones.is_empty() {
        return;
    }
    let mut confirmed = Vec::new();
    for tid in tombstones {
        match ytec_client::delete_comms_message_remote(session, &tid).await {
            Ok(()) => confirmed.push(tid),
            Err(err) => {
                crate::diagnostics::log_line(
                    "WARN",
                    "comms.sync",
                    &format!("Deferred remote delete retry for message {tid} still pending: {err}"),
                );
            }
        }
    }
    if !confirmed.is_empty() {
        if let Ok(conn) = state.db.lock() {
            for tid in confirmed {
                let _ = db::remove_comms_tombstone(&conn, &tid);
            }
        }
    }
}

/// Plan 54 (D2): retries pushing locally re-wrapped channel-key envelopes from a prior
/// identity rotation before any remote channel-key merge runs.
pub(super) async fn retry_pending_channel_key_rewrap(
    state: &State<'_, AppState>,
    session: &discord_ytec::YtecSession,
) {
    let (pending, matching_envelopes) = {
        let Ok(conn) = state.db.lock() else {
            return;
        };
        let Some(pending) = db::get_channel_key_rewrap_pending(&conn) else {
            return;
        };
        let envelopes: Vec<db::SquadronChannelKeyRecord> =
            db::load_squadron_channel_keys_for_user(&conn, &pending.user_id)
                .unwrap_or_default()
                .into_iter()
                .filter(|rec| rec.sender_pubkey_b64 == pending.pubkey_b64)
                .collect();
        (pending, envelopes)
    };
    if matching_envelopes.is_empty() {
        if let Ok(conn) = state.db.lock() {
            let _ = db::clear_channel_key_rewrap_pending(&conn);
        }
        return;
    }
    match ytec_client::push_channel_key_envelopes(session, &matching_envelopes, false).await {
        Ok(()) => {
            if let Ok(conn) = state.db.lock() {
                let _ = db::clear_channel_key_rewrap_pending(&conn);
            }
        }
        Err(err) => {
            crate::diagnostics::log_line(
                "WARN",
                "e2ee.rotate",
                &format!(
                    "Pending channel-key re-wrap push for {} failed; keeping marker: {err}",
                    pending.user_id
                ),
            );
        }
    }
}

/// Plan 54 (D3): validates a remote channel-key fetch result before any minting path runs.
/// When the fetch failed, refuses to proceed (so callers never mint a diverging local epoch)
/// and returns a clear offline retry error.
pub(super) fn merge_fetched_channel_keys_before_mint(
    conn: &rusqlite::Connection,
    fetch_res: Result<Vec<serde_json::Value>, String>,
    current_identity_pubkey: Option<&str>,
) -> Result<usize, String> {
    let remote_keys = match fetch_res {
        Ok(keys) => keys,
        Err(err) => {
            crate::diagnostics::log_line(
                "WARN",
                "e2ee.sync",
                &format!("Remote channel key fetch failed; blocking mint: {err}"),
            );
            return Err("Channel keys unavailable, retry when online.".to_string());
        }
    };
    if remote_keys.is_empty() {
        return Ok(0);
    }
    ytec_client::merge_channel_key_envelopes_into_sqlite_with_identity(
        conn,
        &remote_keys,
        current_identity_pubkey,
    )
}

#[tauri::command]
pub async fn rotate_squadron_channel_key(
    state: State<'_, AppState>,
) -> Result<SquadronChannelKeyInfo, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref sess) = session {
        if !sess.is_architect_or_above() {
            return Err("Only Squadron Architects or Admins can rotate the shared Squadron Channel E2EE key.".to_string());
        }
        retry_pending_channel_key_rewrap(&state, sess).await;
        // Pull latest remote channel keys and roster public keys before minting the next epoch
        let (remote_keys_res, remote_profiles) = tokio::join!(
            ytec_client::fetch_channel_key_envelopes(sess),
            ytec_client::fetch_ytec_roster_profiles(sess),
        );
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let current_pubkey = ensure_profile_pubkey(&conn, Some(sess))
            .ok()
            .map(|(_, _, info)| info.public_key_b64);
        if !remote_profiles.is_empty() {
            let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &remote_profiles);
        }
        merge_fetched_channel_keys_before_mint(
            &conn,
            remote_keys_res,
            current_pubkey.as_deref(),
        )?;
    }
    let (epoch, fp, envelopes) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        let (ep, key, envs) =
            ensure_or_create_channel_key_locked(&conn, &profile, &secret, &info, true, true)?;
        (ep, e2ee::channel_key_fingerprint(&key), envs)
    };
    if let Some(ref sess) = session {
        ytec_client::push_channel_key_envelopes(sess, &envelopes, false).await?;
    }
    Ok(SquadronChannelKeyInfo {
        epoch,
        fingerprint: fp,
        wrapped_members: envelopes.len(),
    })
}

pub(super) fn ensure_profile_pubkey(
    conn: &rusqlite::Connection,
    session: Option<&discord_ytec::YtecSession>,
) -> Result<(UserProfile, x25519_dalek::StaticSecret, E2eeIdentityInfo), String> {
    let pilot = db::load_pilot_state(conn)?;
    let mut profile = db::resolve_active_profile(conn, session, &pilot)?;
    let (secret, info) = e2ee::load_or_create_identity_for_user(
        &profile.user_id,
        profile.encryption_pubkey.as_deref(),
    )?;
    if profile.encryption_pubkey.as_deref() != Some(info.public_key_b64.as_str()) {
        db::set_user_encryption_pubkey(conn, &profile.user_id, &info.public_key_b64)?;
        profile.encryption_pubkey = Some(info.public_key_b64.clone());
    }
    Ok((profile, secret, info))
}

#[tauri::command]
pub async fn get_e2ee_identity(state: State<'_, AppState>) -> Result<E2eeIdentityInfo, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    let (profile, info) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (p, _sec, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        (p, info)
    };
    if let Some(sess) = session.as_ref() {
        let _ = discord_ytec::push_user_profile_to_supabase(sess, &profile).await;
    }
    Ok(info)
}

#[tauri::command]
pub async fn rotate_e2ee_identity(state: State<'_, AppState>) -> Result<E2eeIdentityInfo, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    // Unwrap all existing local channel keys with the old secret before overwriting keyring
    let (active_user_id, existing_channel_keys): (String, Vec<(i64, [u8; 32])>) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let p = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        let keys = match e2ee::load_or_create_identity_for_user(
            &p.user_id,
            p.encryption_pubkey.as_deref(),
        ) {
            Ok((old_sec, _)) => load_unwrapped_channel_keys(&conn, &p.user_id, &old_sec)
                .into_iter()
                .collect(),
            Err(_) => Vec::new(),
        };
        (p.user_id, keys)
    };

    let (new_sec, info) = e2ee::rotate_identity_for_user(&active_user_id)?;
    let now = Utc::now().to_rfc3339();
    let (profile, rewrapped_envelopes) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let mut p = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        db::set_user_encryption_pubkey(&conn, &p.user_id, &info.public_key_b64)?;
        p.encryption_pubkey = Some(info.public_key_b64.clone());

        let mut rewrapped = Vec::with_capacity(existing_channel_keys.len());
        for (epoch, raw_key) in &existing_channel_keys {
            if let Ok(wrapped) =
                e2ee::wrap_channel_key(&new_sec, &info.public_key_b64, *epoch, raw_key)
            {
                let rec = db::SquadronChannelKeyRecord {
                    epoch: *epoch,
                    recipient_user_id: p.user_id.clone(),
                    wrapped_key_b64: wrapped.wrapped_key_b64,
                    nonce_b64: wrapped.nonce_b64,
                    sender_pubkey_b64: wrapped.sender_pubkey_b64,
                    created_by: Some(p.user_id.clone()),
                    created_at: now.clone(),
                };
                db::upsert_squadron_channel_key(&conn, &rec)?;
                rewrapped.push(rec);
            }
        }
        (p, rewrapped)
    };
    if let Some(sess) = session.as_ref() {
        let _ = discord_ytec::push_user_profile_to_supabase(sess, &profile).await;
        if !rewrapped_envelopes.is_empty() {
            match ytec_client::push_channel_key_envelopes(sess, &rewrapped_envelopes, false).await {
                Ok(()) => {
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::clear_channel_key_rewrap_pending(&conn);
                    }
                }
                Err(err) => {
                    crate::diagnostics::log_line(
                        "WARN",
                        "e2ee.rotate",
                        &format!(
                            "Channel-key re-wrap push failed after identity rotation; marking pending: {err}"
                        ),
                    );
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::set_channel_key_rewrap_pending(
                            &conn,
                            &profile.user_id,
                            &info.public_key_b64,
                        );
                    }
                }
            }
        }
    } else if !rewrapped_envelopes.is_empty() {
        if let Ok(conn) = state.db.lock() {
            let _ = db::set_channel_key_rewrap_pending(
                &conn,
                &profile.user_id,
                &info.public_key_b64,
            );
        }
    }
    Ok(info)
}

#[tauri::command]
pub fn list_comms_messages(
    state: State<'_, AppState>,
    room_id: String,
    peer_pubkey_b64: Option<String>,
) -> Result<CommsRoomBundle, String> {
    let session = discord_ytec::load_session();
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let (profile, secret, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
    let records = db::list_comms_messages_for_room(&conn, &room_id, 200)?;
    let outbox_map = db::load_comms_outbox_map(&conn);
    let pending_outbox_count = outbox_map.len();
    let voice_wing_url = db::get_setting_str(&conn, "ytec_voice_wing_url");

    let safety_number = if room_id.starts_with("dm:") {
        peer_pubkey_b64
            .as_deref()
            .and_then(|peer| e2ee::compute_pair_safety_number_b64(&info.public_key_b64, peer).ok())
    } else {
        None
    };

    let channel_keys = load_unwrapped_channel_keys(&conn, &profile.user_id, &secret);
    let latest_channel_key = channel_keys.iter().max_by_key(|(ep, _)| *ep);
    let channel_key_epoch = latest_channel_key.map(|(&ep, _)| ep);
    let channel_key_fingerprint = latest_channel_key.map(|(_, k)| e2ee::channel_key_fingerprint(k));

    let mut messages = Vec::with_capacity(records.len());
    for rec in records {
        let (delivery_state, delivery_error) = match outbox_map.get(&rec.id) {
            Some(entry) if entry.attempts >= 3 => {
                ("failed".to_string(), entry.last_error.clone())
            }
            Some(entry) => ("pending".to_string(), entry.last_error.clone()),
            None => ("sent".to_string(), None),
        };
        let attachment = rec
            .attachment_json
            .as_deref()
            .and_then(|raw| serde_json::from_str::<Value>(raw).ok());
        if rec.room_kind == "dm" {
            let dec = match (
                rec.recipient_id.as_deref(),
                rec.sender_pubkey_b64.as_deref(),
                rec.recipient_pubkey_b64.as_deref(),
                rec.ciphertext_b64.as_deref(),
                rec.nonce_b64.as_deref(),
            ) {
                (Some(rid), Some(spub), Some(rpub), Some(ct), Some(nonce)) => e2ee::decrypt_dm(
                    &secret,
                    &profile.user_id,
                    &rec.sender_id,
                    rid,
                    spub,
                    rpub,
                    ct,
                    nonce,
                ),
                _ => Err("Malformed encrypted envelope".to_string()),
            };
            let (text, failed) = match dec {
                Ok(plain) => (plain, false),
                Err(_) => (
                    "[Encrypted with a previous or mismatched key — restore your E2EE Key Backup to decrypt on this device]"
                        .to_string(),
                    true,
                ),
            };
            messages.push(CommsMessageDto {
                id: rec.id,
                room_id: rec.room_id,
                room_kind: rec.room_kind,
                sender_id: rec.sender_id,
                sender_cmdr: rec.sender_cmdr,
                sender_handle: rec.sender_handle,
                recipient_id: rec.recipient_id,
                text,
                encrypted: true,
                decryption_failed: failed,
                delivery_state,
                delivery_error,
                attachment,
                created_at: rec.created_at,
            });
        } else if let (Some(ct), Some(nonce)) =
            (rec.ciphertext_b64.as_deref(), rec.nonce_b64.as_deref())
        {
            let epoch = rec.key_epoch.unwrap_or(1);
            let dec = channel_keys
                .get(&epoch)
                .ok_or_else(|| format!("Missing Squadron Channel Key epoch {epoch}"))
                .and_then(|k| {
                    e2ee::decrypt_channel_message(k, epoch, &rec.room_id, &rec.sender_id, ct, nonce)
                });
            let (text, failed) = match dec {
                Ok(plain) => (plain, false),
                Err(_) => (
                    format!("[Encrypted channel dispatch (Epoch #{epoch}) — awaiting Squadron key sync or Key Backup restore]"),
                    true,
                ),
            };
            messages.push(CommsMessageDto {
                id: rec.id,
                room_id: rec.room_id,
                room_kind: rec.room_kind,
                sender_id: rec.sender_id,
                sender_cmdr: rec.sender_cmdr,
                sender_handle: rec.sender_handle,
                recipient_id: rec.recipient_id,
                text,
                encrypted: true,
                decryption_failed: failed,
                delivery_state,
                delivery_error,
                attachment,
                created_at: rec.created_at,
            });
        } else {
            messages.push(CommsMessageDto {
                id: rec.id,
                room_id: rec.room_id,
                room_kind: rec.room_kind,
                sender_id: rec.sender_id,
                sender_cmdr: rec.sender_cmdr,
                sender_handle: rec.sender_handle,
                recipient_id: rec.recipient_id,
                text: rec.body_text.unwrap_or_default(),
                encrypted: false,
                decryption_failed: false,
                delivery_state,
                delivery_error,
                attachment,
                created_at: rec.created_at,
            });
        }
    }

    Ok(CommsRoomBundle {
        messages,
        safety_number,
        voice_wing_url,
        channel_key_epoch,
        channel_key_fingerprint,
        pending_outbox_count,
    })
}

#[tauri::command]
pub async fn send_channel_message(
    state: State<'_, AppState>,
    room_id: String,
    room_kind: String,
    text: String,
    attachment: Option<Value>,
) -> Result<CommsMessageDto, String> {
    let clean = text.trim();
    if clean.is_empty() && attachment.is_none() {
        return Err("Message cannot be empty.".to_string());
    }
    if room_kind != "channel" && room_kind != "depot" {
        return Err("room_kind must be 'channel' or 'depot'.".to_string());
    }
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }

    let session = discord_ytec::ensure_fresh_session().await;
    let now = Utc::now().to_rfc3339();
    let id = format!(
        "msg-{}-{}",
        Utc::now().timestamp_millis(),
        rand::random::<u32>()
    );
    let attachment_json = attachment
        .as_ref()
        .and_then(|v| serde_json::to_string(v).ok());

    // If signed in and no local channel key is present yet, pull remote keys + roster pubkeys first
    // so an unsynced client never mints a conflicting epoch 1 key.
    if let Some(ref sess) = session {
        let has_local_key = {
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            let (profile, secret, _info) = ensure_profile_pubkey(&conn, Some(sess))?;
            !load_unwrapped_channel_keys(&conn, &profile.user_id, &secret).is_empty()
        };
        if !has_local_key {
            retry_pending_channel_key_rewrap(&state, sess).await;
            let (remote_keys_res, remote_profiles) = tokio::join!(
                ytec_client::fetch_channel_key_envelopes(sess),
                ytec_client::fetch_ytec_roster_profiles(sess),
            );
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
            let current_pubkey = ensure_profile_pubkey(&conn, Some(sess))
                .ok()
                .map(|(_, _, info)| info.public_key_b64);
            if !remote_profiles.is_empty() {
                let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &remote_profiles);
            }
            merge_fetched_channel_keys_before_mint(
                &conn,
                remote_keys_res,
                current_pubkey.as_deref(),
            )?;
        }
    }

    let allow_mint = match session.as_ref() {
        Some(sess) => sess.is_architect_or_above(),
        None => true,
    };

    let (rec, new_envelopes) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        let (epoch, channel_key, new_envs) =
            ensure_or_create_channel_key_locked(&conn, &profile, &secret, &info, false, allow_mint)?;
        let enc = e2ee::encrypt_channel_message(
            &channel_key,
            epoch,
            &room_id,
            &profile.user_id,
            clean,
        )?;
        let r = CommsMessageRecord {
            id: id.clone(),
            room_id: room_id.clone(),
            room_kind: room_kind.clone(),
            sender_id: profile.user_id,
            sender_cmdr: profile.cmdr_name,
            sender_handle: profile.handle,
            recipient_id: None,
            body_text: None, // Universal E2EE: never persist plaintext for encrypted channel dispatches
            ciphertext_b64: Some(enc.ciphertext_b64),
            nonce_b64: Some(enc.nonce_b64),
            sender_pubkey_b64: Some(info.public_key_b64),
            recipient_pubkey_b64: None,
            key_epoch: Some(epoch),
            attachment_json,
            created_at: now.clone(),
        };
        db::insert_comms_message(&conn, &r)?;
        (r, new_envs)
    };

    let mut delivery_state = "sent".to_string();
    let mut delivery_error: Option<String> = None;

    if let Some(sess) = session.as_ref() {
        if !new_envelopes.is_empty() {
            ytec_client::push_channel_key_envelopes(sess, &new_envelopes, true).await?;
        }
        if let Err(err) = ytec_client::push_comms_message(sess, &rec).await {
            crate::diagnostics::log_line(
                "WARN",
                "comms.outbox",
                &format!("Queued channel dispatch {} in local outbox: {err}", rec.id),
            );
            if let Ok(conn) = state.db.lock() {
                let _ = db::enqueue_comms_outbox(&conn, &rec.id, Some(&err));
            }
            delivery_state = "pending".to_string();
            delivery_error = Some(err);
        }
    }

    Ok(CommsMessageDto {
        id: rec.id,
        room_id: rec.room_id,
        room_kind: rec.room_kind,
        sender_id: rec.sender_id,
        sender_cmdr: rec.sender_cmdr,
        sender_handle: rec.sender_handle,
        recipient_id: None,
        text: clean.to_string(),
        encrypted: true,
        decryption_failed: false,
        delivery_state,
        delivery_error,
        attachment,
        created_at: rec.created_at,
    })
}

#[tauri::command]
pub async fn send_encrypted_dm(
    state: State<'_, AppState>,
    recipient_user_id: String,
    recipient_pubkey_b64: String,
    text: String,
    attachment: Option<Value>,
) -> Result<CommsMessageDto, String> {
    let clean = text.trim();
    if clean.is_empty() && attachment.is_none() {
        return Err("Encrypted DM cannot be empty.".to_string());
    }
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }

    let session = discord_ytec::ensure_fresh_session().await;
    let now = Utc::now().to_rfc3339();
    let id = format!(
        "dm-{}-{}",
        Utc::now().timestamp_millis(),
        rand::random::<u32>()
    );
    let attachment_json = attachment
        .as_ref()
        .and_then(|v| serde_json::to_string(v).ok());

    let rec = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, _info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        let room_id = e2ee::canonical_dm_room(&profile.user_id, &recipient_user_id);
        let env = e2ee::encrypt_dm(
            &secret,
            &recipient_pubkey_b64,
            &profile.user_id,
            &recipient_user_id,
            clean,
        )?;
        let r = CommsMessageRecord {
            id: id.clone(),
            room_id,
            room_kind: "dm".to_string(),
            sender_id: profile.user_id,
            sender_cmdr: profile.cmdr_name,
            sender_handle: profile.handle,
            recipient_id: Some(recipient_user_id.clone()),
            body_text: None, // STRICT E2EE: Never persist plaintext for DMs
            ciphertext_b64: Some(env.ciphertext_b64),
            nonce_b64: Some(env.nonce_b64),
            sender_pubkey_b64: Some(env.sender_pubkey_b64),
            recipient_pubkey_b64: Some(env.recipient_pubkey_b64),
            key_epoch: None,
            attachment_json,
            created_at: now.clone(),
        };
        db::insert_comms_message(&conn, &r)?;
        r
    };

    let mut delivery_state = "sent".to_string();
    let mut delivery_error: Option<String> = None;

    if let Some(sess) = session.as_ref() {
        if let Err(err) = ytec_client::push_comms_message(sess, &rec).await {
            crate::diagnostics::log_line(
                "WARN",
                "comms.outbox",
                &format!("Queued encrypted DM {} in local outbox: {err}", rec.id),
            );
            if let Ok(conn) = state.db.lock() {
                let _ = db::enqueue_comms_outbox(&conn, &rec.id, Some(&err));
            }
            delivery_state = "pending".to_string();
            delivery_error = Some(err);
        }
    }

    Ok(CommsMessageDto {
        id: rec.id,
        room_id: rec.room_id,
        room_kind: rec.room_kind,
        sender_id: rec.sender_id,
        sender_cmdr: rec.sender_cmdr,
        sender_handle: rec.sender_handle,
        recipient_id: rec.recipient_id,
        text: clean.to_string(),
        encrypted: true,
        decryption_failed: false,
        delivery_state,
        delivery_error,
        attachment,
        created_at: rec.created_at,
    })
}

#[tauri::command]
pub async fn delete_comms_message(state: State<'_, AppState>, id: String) -> Result<(), String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::delete_comms_message(&conn, &id)?;
    }
    let remote_confirmed = if let Some(sess) = discord_ytec::ensure_fresh_session().await {
        match ytec_client::delete_comms_message_remote(&sess, &id).await {
            Ok(()) => true,
            Err(err) => {
                crate::diagnostics::log_line(
                    "WARN",
                    "comms.delete",
                    &format!("Remote comms delete failed for {id}; recording local tombstone: {err}"),
                );
                false
            }
        }
    } else {
        false
    };
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    if remote_confirmed {
        db::remove_comms_tombstone(&conn, &id)?;
    } else {
        db::add_comms_tombstone(&conn, &id)?;
    }
    Ok(())
}

/// Retries every locally queued message in `comms_outbox` against Supabase.
pub(super) async fn flush_comms_outbox(
    state: &State<'_, AppState>,
    session: &discord_ytec::YtecSession,
) -> usize {
    if !session.approved {
        return 0;
    }
    let pending_records: Vec<CommsMessageRecord> = {
        let Ok(conn) = state.db.lock() else {
            return 0;
        };
        let entries = db::load_comms_outbox_entries(&conn);
        let mut out = Vec::with_capacity(entries.len());
        for entry in entries {
            match db::load_comms_message_by_id(&conn, &entry.message_id) {
                Ok(Some(rec)) => out.push(rec),
                _ => {
                    let _ = db::remove_comms_outbox(&conn, &entry.message_id);
                }
            }
        }
        out
    };
    if pending_records.is_empty() {
        return 0;
    }

    let mut delivered = 0usize;
    for rec in pending_records {
        match ytec_client::push_comms_message(session, &rec).await {
            Ok(()) => {
                if let Ok(conn) = state.db.lock() {
                    let _ = db::remove_comms_outbox(&conn, &rec.id);
                }
                delivered += 1;
            }
            Err(err) => {
                if let Ok(conn) = state.db.lock() {
                    let _ = db::enqueue_comms_outbox(&conn, &rec.id, Some(&err));
                }
            }
        }
    }
    delivered
}

#[tauri::command]
pub async fn retry_comms_outbox(state: State<'_, AppState>) -> Result<usize, String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let Some(session) = discord_ytec::ensure_fresh_session().await else {
        return Ok(0);
    };
    Ok(flush_comms_outbox(&state, &session).await)
}

/// Returns `(user_id, pubkey_b64)` pairs for approved roster members who have published an
/// X25519 public key and are not already in `covered_user_ids` (optionally filtered to one target).
pub(super) fn compute_missing_channel_key_targets(
    roster: &[UserProfile],
    self_user_id: &str,
    covered_user_ids: &std::collections::HashSet<String>,
    target_user_id: Option<&str>,
) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for m in roster {
        if m.user_id == self_user_id || m.user_id.starts_with("local:") || !m.approved {
            continue;
        }
        if let Some(target) = target_user_id {
            if m.user_id != target {
                continue;
            }
        }
        if covered_user_ids.contains(&m.user_id) {
            continue;
        }
        if let Some(pub_b64) = m
            .encryption_pubkey
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            out.push((m.user_id.clone(), pub_b64.to_string()));
        }
    }
    out
}

static MESH_WRAPPED_CACHE: std::sync::OnceLock<
    std::sync::Mutex<std::collections::HashMap<(i64, String), String>>,
> = std::sync::OnceLock::new();

fn mesh_wrapped_cache(
) -> &'static std::sync::Mutex<std::collections::HashMap<(i64, String), String>> {
    MESH_WRAPPED_CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}

/// Ensures this approved commander has a per-user X25519 identity in Windows Credential Manager
/// and publishes their public key to `public.ytec_user_profiles` automatically (zero clicks).
pub(super) async fn publish_identity_if_approved(
    state: &State<'_, AppState>,
    session: &discord_ytec::YtecSession,
) {
    if !session.approved {
        return;
    }
    let profile_opt = {
        let Ok(conn) = state.db.lock() else {
            return;
        };
        if db::is_local_only_mode(&conn) {
            return;
        }
        ensure_profile_pubkey(&conn, Some(session))
            .ok()
            .map(|(p, _, _)| p)
    };
    if let Some(profile) = profile_opt {
        let _ = discord_ytec::push_user_profile_to_supabase(session, &profile).await;
    }
}

/// Zero-click mesh key-sharing: if this online approved member already holds the latest
/// Squadron Channel Key epoch, wraps that *existing* epoch key (no rotation churn) for any
/// approved newcomer who has published an `encryption_pubkey` and lacks an envelope yet.
/// Uses `Prefer: resolution=ignore-duplicates` so multiple online peers stay race-free.
pub(super) async fn auto_distribute_channel_keys_for_missing_members(
    state: &State<'_, AppState>,
    session: &discord_ytec::YtecSession,
    target_user_id: Option<&str>,
) -> Result<usize, String> {
    if !session.approved {
        return Ok(0);
    }

    // Pull latest roster public keys + any remote envelopes visible under RLS
    let (remote_profiles, remote_keys_res) = tokio::join!(
        ytec_client::fetch_ytec_roster_profiles(session),
        ytec_client::fetch_channel_key_envelopes(session),
    );

    let mut covered_user_ids = std::collections::HashSet::<String>::new();
    let (envelopes, epoch_used) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, info) = ensure_profile_pubkey(&conn, Some(session))?;
        if !remote_profiles.is_empty() {
            let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &remote_profiles);
        }
        if let Ok(ref keys) = remote_keys_res {
            let _ = ytec_client::merge_channel_key_envelopes_into_sqlite_with_identity(
                &conn,
                keys,
                Some(&info.public_key_b64),
            );
        }

        let my_keys = load_unwrapped_channel_keys(&conn, &profile.user_id, &secret);
        let Some((&latest_epoch, &latest_key)) = my_keys.iter().max_by_key(|(ep, _)| *ep) else {
            return Ok(0);
        };

        if let Ok(ref keys) = remote_keys_res {
            for row in keys {
                if row.get("epoch").and_then(Value::as_i64) == Some(latest_epoch) {
                    if let Some(uid) = row.get("recipient_user_id").and_then(Value::as_str) {
                        covered_user_ids.insert(uid.to_string());
                    }
                }
            }
        }
        if let Ok(cache) = mesh_wrapped_cache().lock() {
            for ((ep, uid), _) in cache.iter() {
                if *ep == latest_epoch {
                    covered_user_ids.insert(uid.clone());
                }
            }
        }

        let roster = db::load_roster_profiles(&conn).unwrap_or_default();
        let targets = compute_missing_channel_key_targets(
            &roster,
            &profile.user_id,
            &covered_user_ids,
            target_user_id,
        );
        if targets.is_empty() {
            return Ok(0);
        }

        let now = Utc::now().to_rfc3339();
        let mut envs = Vec::with_capacity(targets.len());
        for (uid, pub_b64) in targets {
            if let Ok(wrapped) = e2ee::wrap_channel_key(&secret, &pub_b64, latest_epoch, &latest_key)
            {
                let rec = db::SquadronChannelKeyRecord {
                    epoch: latest_epoch,
                    recipient_user_id: uid,
                    wrapped_key_b64: wrapped.wrapped_key_b64,
                    nonce_b64: wrapped.nonce_b64,
                    sender_pubkey_b64: wrapped.sender_pubkey_b64,
                    created_by: Some(profile.user_id.clone()),
                    created_at: now.clone(),
                };
                envs.push((rec, pub_b64));
            }
        }
        (envs, latest_epoch)
    };

    if envelopes.is_empty() {
        return Ok(0);
    }

    let records: Vec<db::SquadronChannelKeyRecord> =
        envelopes.iter().map(|(r, _)| r.clone()).collect();
    ytec_client::push_channel_key_envelopes(session, &records, true).await?;

    if let Ok(mut cache) = mesh_wrapped_cache().lock() {
        for (rec, pub_b64) in &envelopes {
            cache.insert((epoch_used, rec.recipient_user_id.clone()), pub_b64.clone());
        }
    }
    Ok(records.len())
}

#[tauri::command]
pub async fn distribute_missing_channel_keys(
    state: State<'_, AppState>,
    target_user_id: Option<String>,
) -> Result<usize, String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let Some(session) = discord_ytec::ensure_fresh_session().await else {
        return Ok(0);
    };
    auto_distribute_channel_keys_for_missing_members(
        &state,
        &session,
        target_user_id.as_deref(),
    )
    .await
}

/// Lightweight Comms-only sync triggered by Supabase Realtime pushes.
/// Flushes local outbox, ensures own E2EE pubkey is published, retries pending deletes/rewraps,
/// pulls comms/keys/profiles, and shares the active channel key with any approved newcomers.
#[tauri::command]
pub async fn sync_comms_delta(state: State<'_, AppState>) -> Result<usize, String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let Some(session) = discord_ytec::ensure_fresh_session().await else {
        return Ok(0);
    };
    if !session.approved {
        return Ok(0);
    }

    let _ = flush_comms_outbox(&state, &session).await;
    retry_pending_comms_deletes(&state, &session).await;
    retry_pending_channel_key_rewrap(&state, &session).await;

    let (g_comms, g_channel_keys, g_profiles) = tokio::join!(
        ytec_client::fetch_comms_messages(&session),
        ytec_client::fetch_channel_key_envelopes(&session),
        ytec_client::fetch_ytec_roster_profiles(&session),
    );

    let (merged, should_publish_self) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, _, info) = ensure_profile_pubkey(&conn, Some(&session))?;
        let remote_has_matching_pubkey = g_profiles.iter().any(|row| {
            row.get("user_id").and_then(Value::as_str) == Some(session.user_id.as_str())
                && row.get("encryption_pubkey").and_then(Value::as_str)
                    == Some(info.public_key_b64.as_str())
        });
        if !g_profiles.is_empty() {
            let _ = ytec_client::merge_roster_profiles_into_sqlite(&conn, &g_profiles);
        }
        if let Ok(ref keys) = g_channel_keys {
            let _ = ytec_client::merge_channel_key_envelopes_into_sqlite_with_identity(
                &conn,
                keys,
                Some(&info.public_key_b64),
            );
        }
        let m = ytec_client::merge_comms_messages_into_sqlite(&conn, &g_comms)?;
        (m, if remote_has_matching_pubkey { None } else { Some(profile) })
    };

    if let Some(profile) = should_publish_self {
        let _ = discord_ytec::push_user_profile_to_supabase(&session, &profile).await;
    }

    let _ = auto_distribute_channel_keys_for_missing_members(&state, &session, None).await;
    Ok(merged)
}

#[tauri::command]
pub async fn get_e2ee_key_backup_status(
    state: State<'_, AppState>,
) -> Result<e2ee::E2eeKeyBackupStatus, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    let (local_info, local_only) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (_, _, info) = ensure_profile_pubkey(&conn, session.as_ref())?;
        (info, db::is_local_only_mode(&conn))
    };

    if local_only {
        return Ok(e2ee::E2eeKeyBackupStatus {
            has_remote_backup: false,
            remote_pubkey_b64: None,
            remote_fingerprint: None,
            local_pubkey_b64: local_info.public_key_b64,
            local_fingerprint: local_info.fingerprint,
            matches_local: false,
            updated_at: None,
        });
    }

    let remote = match session.as_ref() {
        Some(sess) if sess.approved => ytec_client::fetch_e2ee_key_backup(sess).await?,
        _ => None,
    };

    Ok(match remote {
        Some(env) => {
            let matches_local = env.pubkey_b64.trim() == local_info.public_key_b64.trim();
            e2ee::E2eeKeyBackupStatus {
                has_remote_backup: true,
                remote_pubkey_b64: Some(env.pubkey_b64),
                remote_fingerprint: Some(env.fingerprint),
                local_pubkey_b64: local_info.public_key_b64,
                local_fingerprint: local_info.fingerprint,
                matches_local,
                updated_at: env.updated_at,
            }
        }
        None => e2ee::E2eeKeyBackupStatus {
            has_remote_backup: false,
            remote_pubkey_b64: None,
            remote_fingerprint: None,
            local_pubkey_b64: local_info.public_key_b64,
            local_fingerprint: local_info.fingerprint,
            matches_local: false,
            updated_at: None,
        },
    })
}

#[tauri::command]
pub async fn backup_e2ee_identity(
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<e2ee::E2eeKeyBackupStatus, String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .filter(|s| s.approved)
        .ok_or_else(|| "Sign in as an approved YTEC member to back up your E2EE key.".to_string())?;

    let (user_id, secret_bytes, local_info) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let (profile, secret, info) = ensure_profile_pubkey(&conn, Some(&session))?;
        (profile.user_id, *secret.as_bytes(), info)
    };

    let uid_clone = user_id.clone();
    let envelope = tauri::async_runtime::spawn_blocking(move || {
        let secret = x25519_dalek::StaticSecret::from(secret_bytes);
        e2ee::seal_identity_backup(
            &uid_clone,
            &secret,
            &passphrase,
            e2ee::KEY_BACKUP_DEFAULT_ITERATIONS,
        )
    })
    .await
    .map_err(|e| format!("key backup worker failed: {e}"))??;

    ytec_client::push_e2ee_key_backup(&session, &envelope).await?;

    Ok(e2ee::E2eeKeyBackupStatus {
        has_remote_backup: true,
        remote_pubkey_b64: Some(envelope.pubkey_b64),
        remote_fingerprint: Some(envelope.fingerprint),
        local_pubkey_b64: local_info.public_key_b64,
        local_fingerprint: local_info.fingerprint,
        matches_local: true,
        updated_at: Some(Utc::now().to_rfc3339()),
    })
}

#[tauri::command]
pub async fn restore_e2ee_identity(
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<E2eeIdentityInfo, String> {
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .filter(|s| s.approved)
        .ok_or_else(|| "Sign in as an approved YTEC member to restore your E2EE key.".to_string())?;

    let envelope = ytec_client::fetch_e2ee_key_backup(&session)
        .await?
        .ok_or_else(|| "No cloud E2EE key backup found for this account.".to_string())?;

    let uid = session.user_id.clone();
    let (raw_secret, info) = tauri::async_runtime::spawn_blocking(move || {
        e2ee::open_identity_backup(&uid, &envelope, &passphrase)
    })
    .await
    .map_err(|e| format!("key restore worker failed: {e}"))??;

    let (_, installed_info) = e2ee::import_identity_for_user(&session.user_id, raw_secret)?;

    let profile = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let mut p = db::resolve_active_profile(&conn, Some(&session), &pilot)?;
        db::set_user_encryption_pubkey(&conn, &p.user_id, &installed_info.public_key_b64)?;
        p.encryption_pubkey = Some(installed_info.public_key_b64.clone());
        p
    };

    let _ = discord_ytec::push_user_profile_to_supabase(&session, &profile).await;
    let _ = sync_comms_delta(state).await;
    Ok(info)
}

const VOICE_ICE_SERVERS_SETTING: &str = "ytec_voice_ice_servers_json";

#[tauri::command]
pub fn get_voice_ice_servers(
    state: State<'_, AppState>,
) -> Result<Vec<VoiceIceServerConfig>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let Some(raw) = db::get_setting_str(&conn, VOICE_ICE_SERVERS_SETTING) else {
        return Ok(Vec::new());
    };
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    Ok(serde_json::from_str::<Vec<VoiceIceServerConfig>>(&raw).unwrap_or_default())
}

#[tauri::command]
pub fn set_voice_ice_servers(
    state: State<'_, AppState>,
    servers: Vec<VoiceIceServerConfig>,
) -> Result<Vec<VoiceIceServerConfig>, String> {
    let mut cleaned = Vec::new();
    for s in servers {
        let urls: Vec<String> = s
            .urls
            .into_iter()
            .map(|u| u.trim().to_string())
            .filter(|u| {
                u.starts_with("stun:")
                    || u.starts_with("stuns:")
                    || u.starts_with("turn:")
                    || u.starts_with("turns:")
            })
            .collect();
        if urls.is_empty() {
            continue;
        }
        cleaned.push(VoiceIceServerConfig {
            urls,
            username: s.username.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()),
            credential: s.credential.filter(|v| !v.is_empty()),
        });
    }
    let encoded =
        serde_json::to_string(&cleaned).map_err(|e| format!("encode voice ICE servers: {e}"))?;
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::set_setting_str(&conn, VOICE_ICE_SERVERS_SETTING, &encoded)?;
    Ok(cleaned)
}

#[tauri::command]
pub fn set_voice_wing_url(
    state: State<'_, AppState>,
    url: Option<String>,
) -> Result<Option<String>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    let clean = url.map(|u| u.trim().to_string()).filter(|u| !u.is_empty());
    if let Some(ref u) = clean {
        if !u.starts_with("https://discord.gg/")
            && !u.starts_with("https://discord.com/channels/")
            && !u.starts_with("discord://")
        {
            return Err(
                "Voice Wing URL must be a discord://, https://discord.gg/, or https://discord.com/channels/ link."
                    .to_string(),
            );
        }
        db::set_setting_str(&conn, "ytec_voice_wing_url", u)?;
    } else {
        db::set_setting_str(&conn, "ytec_voice_wing_url", "")?;
    }
    Ok(clean)
}

/// Plan 95 M95.4: Lists synced tactical icon reactions for a bounded set of comms messages.
#[tauri::command]
pub async fn list_comms_reactions(
    state: State<'_, AppState>,
    message_ids: Vec<String>,
) -> Result<Vec<db::CommsReactionRecord>, String> {
    if message_ids.is_empty() {
        return Ok(Vec::new());
    }
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::is_local_only_mode(&conn)
    };
    if !local_only {
        if let Some(sess) = discord_ytec::ensure_fresh_session().await {
            if sess.approved {
                if let Ok(remote) =
                    ytec_client::fetch_comms_reactions_for_messages(&sess, &message_ids).await
                {
                    if let Ok(conn) = state.db.lock() {
                        let _ = db::replace_comms_reactions_for_messages(
                            &conn,
                            &message_ids,
                            &remote,
                        );
                    }
                    return Ok(remote);
                }
            }
        }
    }
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::load_comms_reactions_for_messages(&conn, &message_ids)
}

/// Plan 95 M95.4: Toggles a tactical icon reaction on a message (optimistic local SQLite + remote Supabase sync).
#[tauri::command]
pub async fn toggle_comms_reaction(
    state: State<'_, AppState>,
    message_id: String,
    reaction_key: String,
) -> Result<Vec<db::CommsReactionRecord>, String> {
    let msg_id = message_id.trim().to_string();
    let key = reaction_key.trim().to_string();
    if msg_id.is_empty() {
        return Err("message_id is required".to_string());
    }
    if !db::is_valid_reaction_key(&key) {
        return Err(format!("Unsupported reaction key: {key}"));
    }

    let session = discord_ytec::ensure_fresh_session().await;
    let (added, rec, local_only) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let local_only = db::is_local_only_mode(&conn);
        let pilot = db::load_pilot_state(&conn)?;
        let profile = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        let (added, rec) = db::toggle_local_comms_reaction(
            &conn,
            &msg_id,
            &profile.user_id,
            &profile.cmdr_name,
            &key,
        )?;
        (added, rec, local_only)
    };

    if !local_only {
        if let Some(ref sess) = session {
            if sess.approved {
                let remote_res = if added {
                    ytec_client::push_comms_reaction(sess, &rec).await
                } else {
                    ytec_client::delete_comms_reaction_remote(sess, &msg_id, &key).await
                };
                if let Err(err) = remote_res {
                    crate::diagnostics::log_line(
                        "WARN",
                        "comms.reactions",
                        &format!("Remote reaction sync failed for {msg_id}/{key}: {err}"),
                    );
                }
            }
        }
    }

    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::load_comms_reactions_for_messages(&conn, &[msg_id])
}


