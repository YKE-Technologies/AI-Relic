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
        if sess.role != "architect" {
            return Err("Only Squadron Architects can rotate the shared Squadron Channel E2EE key.".to_string());
        }
        retry_pending_channel_key_rewrap(&state, sess).await;
        // Pull latest remote channel keys and roster public keys before minting the next epoch
        let (remote_keys_res, remote_profiles) = tokio::join!(
            ytec_client::fetch_channel_key_envelopes(sess),
            ytec_client::fetch_ytec_roster_profiles(sess),
        );
        let current_pubkey = e2ee::load_or_create_identity()
            .ok()
            .map(|(_, info)| info.public_key_b64);
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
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
    let (secret, info) = e2ee::load_or_create_identity()?;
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
    let existing_channel_keys: Vec<(i64, [u8; 32])> = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let pilot = db::load_pilot_state(&conn)?;
        let p = db::resolve_active_profile(&conn, session.as_ref(), &pilot)?;
        match e2ee::load_or_create_identity() {
            Ok((old_sec, _)) => load_unwrapped_channel_keys(&conn, &p.user_id, &old_sec)
                .into_iter()
                .collect(),
            Err(_) => Vec::new(),
        }
    };

    let (new_sec, info) = e2ee::rotate_identity()?;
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
                    "[Encrypted with a previous or mismatched key — unable to decrypt on this device]"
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
                    format!("[Encrypted channel dispatch (Epoch #{epoch}) — awaiting Squadron key sync]"),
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
            let current_pubkey = e2ee::load_or_create_identity()
                .ok()
                .map(|(_, info)| info.public_key_b64);
            let conn = state
                .db
                .lock()
                .map_err(|_| "Database lock poisoned".to_string())?;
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
        Some(sess) => sess.role == "architect",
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

    if let Some(sess) = session.as_ref() {
        if !new_envelopes.is_empty() {
            ytec_client::push_channel_key_envelopes(sess, &new_envelopes, true).await?;
        }
        ytec_client::push_comms_message(sess, &rec).await?;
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

    if let Some(sess) = session.as_ref() {
        let _ = ytec_client::push_comms_message(sess, &rec).await;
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


