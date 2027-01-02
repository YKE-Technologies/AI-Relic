use super::*;

#[tauri::command]
pub fn list_galnet_articles(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<db::GalnetArticle>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_galnet_articles(&conn, limit.unwrap_or(1000))
}

fn strip_galnet_html(raw: &str) -> String {
    let with_breaks = raw
        .replace("</p>", "\n\n")
        .replace("</P>", "\n\n")
        .replace("<br />", "\n")
        .replace("<br/>", "\n")
        .replace("<br>", "\n");
    let mut out = String::with_capacity(with_breaks.len());
    let mut in_tag = false;
    for ch in with_breaks.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&rsquo;", "'")
        .replace("&lsquo;", "'")
        .replace("&rdquo;", "\"")
        .replace("&ldquo;", "\"")
        .replace("&mdash;", " - ")
        .replace("&ndash;", "-")
        .trim()
        .to_string()
}

#[tauri::command]
pub async fn sync_live_galnet(state: State<'_, AppState>) -> Result<db::GalnetSyncResult, String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        if db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false) {
            let total_cached = db::count_galnet_articles(&conn);
            return Ok(db::GalnetSyncResult {
                fetched: 0,
                newly_added: 0,
                total_cached,
                skipped_local_only: true,
            });
        }
    }

    let client = crate::shared_http_client();

    let now = chrono::Utc::now().to_rfc3339();
    let mut newly_added = 0usize;
    let mut fetched = 0usize;
    let mut next_url: Option<String> = Some(
        "https://cms.zaonce.net/en-GB/jsonapi/node/galnet_article?sort=-field_galnet_date&page[limit]=50".to_string(),
    );
    let mut pages = 0usize;

    // Paginate through Frontier's full GalNet archive (~905+ articles); stops early on startup once caught up
    while let Some(url) = next_url.take() {
        pages += 1;
        if pages > 30 {
            break;
        }
        let resp = crate::net_etiquette::polite_send(client.get(&url))
            .await
            .map_err(|e| format!("GalNet fetch failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("GalNet HTTP {}", resp.status()));
        }
        let payload: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("GalNet JSON parse failed: {e}"))?;

        let data = payload
            .get("data")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        if data.is_empty() {
            break;
        }

        let mut page_added = 0usize;
        let current_total: usize;
        {
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            for node in &data {
                let Some(attrs) = node.get("attributes") else {
                    continue;
                };
                let uid = attrs
                    .get("field_galnet_guid")
                    .or_else(|| node.get("id"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let title = attrs
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let galnet_date = attrs
                    .get("field_galnet_date")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let body_raw = attrs
                    .get("body")
                    .and_then(|b| b.get("value"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if uid.is_empty() || title.is_empty() {
                    continue;
                }
                let body = strip_galnet_html(body_raw);
                fetched += 1;
                if db::upsert_galnet_article(&conn, uid, title, galnet_date, &body, &now)? {
                    newly_added += 1;
                    page_added += 1;
                }
            }
            current_total = db::count_galnet_articles(&conn);
        }

        // If archive is already hydrated (>500) and this whole page was already cached, stop early
        if page_added == 0 && current_total >= 500 {
            break;
        }

        next_url = payload
            .get("links")
            .and_then(|l| l.get("next"))
            .and_then(|n| {
                n.as_str()
                    .or_else(|| n.get("href").and_then(|h| h.as_str()))
            })
            .map(|s| s.to_string());
    }

    let total_cached = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::count_galnet_articles(&conn)
    };
    Ok(db::GalnetSyncResult {
        fetched,
        newly_added,
        total_cached,
        skipped_local_only: false,
    })
}

#[tauri::command]
pub fn get_finance_snapshot(state: State<'_, AppState>) -> Result<db::FinanceSnapshot, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_finance_snapshot(&conn)
}

#[tauri::command]
pub fn save_squadron_bank_state(
    state: State<'_, AppState>,
    bank: db::SquadronBankState,
) -> Result<db::SquadronBankState, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::save_squadron_bank(&conn, bank)
}

#[tauri::command]
pub fn get_multi_discipline_stats(
    state: State<'_, AppState>,
) -> Result<db::MultiDisciplineStats, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_multi_discipline_stats(&conn)
}

#[tauri::command]
pub fn list_tourist_beacons(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<db::TouristBeacon>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_tourist_beacons(&conn, limit.unwrap_or(2000))
}

#[tauri::command]
pub fn list_codex_entries(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<db::CodexEntry>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_codex_entries(&conn, limit.unwrap_or(2000))
}

#[tauri::command]
pub fn search_lore_crossref(
    state: State<'_, AppState>,
    query: String,
    per_source_limit: Option<usize>,
) -> Result<db::CrossRefSearchResult, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::search_lore_crossref(&conn, &query, per_source_limit.unwrap_or(80))
}

#[tauri::command]
pub fn list_timeline_events(
    state: State<'_, AppState>,
) -> Result<Vec<db::TimelineEvent>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_timeline_events(&conn)
}

#[tauri::command]
pub fn get_lore_source_record(
    state: State<'_, AppState>,
    source_ref: String,
) -> Result<Option<db::CrossRefHit>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_lore_source_by_ref(&conn, &source_ref)
}

#[tauri::command]
pub fn list_field_logs(state: State<'_, AppState>) -> Result<Vec<db::FieldLogEntry>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_field_logs(&conn)
}

#[tauri::command]
pub fn list_wiki_articles(
    state: State<'_, AppState>,
    query: Option<String>,
    category: Option<String>,
    tier: Option<String>,
    limit: Option<usize>,
) -> Result<db::WikiIndexBundle, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_wiki_articles(
        &conn,
        query.as_deref(),
        category.as_deref(),
        tier.as_deref(),
        limit.unwrap_or(120),
    )
}

#[tauri::command]
pub fn get_wiki_article(
    state: State<'_, AppState>,
    slug: String,
) -> Result<Option<db::WikiArticleDetail>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::get_wiki_article(&conn, &slug)
}

#[tauri::command]
pub fn list_ytec_territory(
    state: State<'_, AppState>,
) -> Result<Vec<db::YtecTerritorySystem>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_ytec_territory(&conn)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RealtimeAuthTicket {
    pub supabase_url: String,
    pub anon_key: String,
    pub access_token: String,
    pub user_id: String,
}

/// Returns a short-lived Realtime WebSocket ticket for approved YTEC accounts.
/// Refresh tokens remain strictly inside Windows Credential Manager.
#[tauri::command]
pub async fn get_realtime_auth_ticket(
    state: State<'_, AppState>,
) -> Result<Option<RealtimeAuthTicket>, String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::is_local_only_mode(&conn)
    };
    if local_only {
        return Ok(None);
    }
    let Some(session) = crate::auth::discord_ytec::ensure_fresh_session().await else {
        return Ok(None);
    };
    if !session.approved || session.supabase_url.trim().is_empty() || session.access_token.is_empty() {
        return Ok(None);
    }
    Ok(Some(RealtimeAuthTicket {
        supabase_url: session.supabase_url,
        anon_key: session.anon_key,
        access_token: session.access_token,
        user_id: session.user_id,
    }))
}

/// Strictly one-way read-only Spansh lookup across ALL active Squadron overseen minor factions
/// (e.g. YKE Technologies + Xenological Protection Agency + any Architect-added allied factions).
#[tauri::command]
pub async fn sync_ytec_territory(
    state: State<'_, AppState>,
) -> Result<Vec<db::YtecTerritorySystem>, String> {
    let (local_only, active_factions) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let lo = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let sq = db::load_squadron_profile(&conn)?;
        let facs: Vec<db::SquadronFaction> = db::load_squadron_factions(&conn, &sq.id)?
            .into_iter()
            .filter(|f| f.is_active && !f.faction_name.trim().is_empty())
            .collect();
        (lo, facs)
    };
    if local_only {
        return Err("Skipped Spansh territory lookup (Hard Local-Only Mode enabled).".to_string());
    }
    if active_factions.is_empty() {
        return Err("No active minor factions configured in Squadron registry.".to_string());
    }

    let client = crate::shared_http_client();

    let mut by_address: std::collections::HashMap<i64, db::YtecTerritorySystem> =
        std::collections::HashMap::new();
    let now = chrono::Utc::now().to_rfc3339();

    for fac in &active_factions {
        for page in 0..8usize {
            let body = serde_json::json!({
                "filters": {
                    "minor_faction_presences": [
                        { "name": { "value": [&fac.faction_name] } }
                    ]
                },
                "sort": [{ "population": { "direction": "desc" } }],
                "size": 100,
                "page": page
            });
            let resp = crate::net_etiquette::polite_send(
                client
                    .post("https://spansh.co.uk/api/systems/search")
                    .json(&body),
            )
            .await
            .map_err(|e| format!("Spansh request failed ({}): {e}", fac.faction_name))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Spansh returned HTTP {} for {}",
                    resp.status(),
                    fac.faction_name
                ));
            }
            let payload: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| format!("Spansh JSON parse: {e}"))?;
            let results = payload
                .get("results")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if results.is_empty() {
                break;
            }
            for item in &results {
                let sys_addr = item.get("id64").and_then(|v| v.as_i64()).unwrap_or(0);
                let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                if sys_addr == 0 || name.is_empty() {
                    continue;
                }
                // Factions are already sorted primary -> secondary -> allied -> watch;
                // keep the highest-priority overseen faction if multiple share one system.
                if by_address.contains_key(&sys_addr) {
                    continue;
                }
                let x = item.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let y = item.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let z = item.get("z").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let population = item.get("population").and_then(|v| v.as_i64()).unwrap_or(0);
                let ctrl = item
                    .get("controlling_minor_faction")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let fac_ctrl = ctrl.eq_ignore_ascii_case(&fac.faction_name);

                let mut fac_inf = 0.0f64;
                let mut active_state = "None".to_string();
                let mut conflict_state = String::new();
                if let Some(factions) = item.get("minor_faction_presences").and_then(|v| v.as_array()) {
                    for f in factions {
                        if f.get("name")
                            .and_then(|v| v.as_str())
                            .map(|n| n.eq_ignore_ascii_case(&fac.faction_name))
                            .unwrap_or(false)
                        {
                            fac_inf = f.get("influence").and_then(|v| v.as_f64()).unwrap_or(0.0);
                            let mut states_list: Vec<String> = Vec::new();
                            if let Some(arr) = f.get("active_states").and_then(|v| v.as_array()) {
                                for s in arr {
                                    if let Some(txt) = s.as_str() {
                                        if !txt.eq_ignore_ascii_case("None") && !txt.is_empty() {
                                            states_list.push(txt.to_string());
                                        }
                                    }
                                }
                            }
                            if states_list.is_empty() {
                                if let Some(st) = f.get("state").and_then(|v| v.as_str()) {
                                    if !st.is_empty() {
                                        states_list.push(st.to_string());
                                    }
                                }
                            }
                            if !states_list.is_empty() {
                                active_state = states_list.join(", ");
                                for st in &states_list {
                                    let low = st.to_lowercase();
                                    if low.contains("war")
                                        || low.contains("election")
                                        || low.contains("retreat")
                                    {
                                        conflict_state = st.clone();
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }

                by_address.insert(
                    sys_addr,
                    db::YtecTerritorySystem {
                        system_address: sys_addr,
                        name,
                        x,
                        y,
                        z,
                        population,
                        controlling_faction: ctrl,
                        ytec_controlling: fac_ctrl,
                        ytec_influence: fac_inf,
                        active_state,
                        conflict_state,
                        overseen_faction: fac.faction_name.clone(),
                        overseen_role: fac.role.clone(),
                        updated_at: now.clone(),
                    },
                );
            }
            if results.len() < 100 {
                break;
            }
        }
    }

    let all_systems: Vec<db::YtecTerritorySystem> = by_address.into_values().collect();
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::replace_ytec_territory(&conn, &all_systems)?;
    db::load_ytec_territory(&conn)
}


// ---------------------------------------------------------------------------
// Plan 41: Global NPC Ship Encounter Registry
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NpcSyncResult {
    pub uploaded: usize,
    pub pulled: usize,
    pub upload_allowed: bool,
    pub pull_allowed: bool,
    pub throttled: bool,
    pub message: String,
    pub prefs: db::NpcRegistryPrefs,
}

#[tauri::command]
pub fn list_npc_encounters(
    state: State<'_, AppState>,
    filter: Option<db::NpcEncounterFilter>,
    scope: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<db::NpcEncounter>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let filter = filter.unwrap_or_default();
    let scope = scope.unwrap_or_else(|| "global".to_string());
    db::list_npc_encounters(&conn, &filter, &scope, limit.unwrap_or(500), offset.unwrap_or(0))
}

#[tauri::command]
pub fn get_npc_dossier(
    state: State<'_, AppState>,
    npc_key_or_name: String,
) -> Result<db::NpcDossier, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::get_npc_dossier(&conn, &npc_key_or_name)
}

#[tauri::command]
pub fn list_recent_npc_encounters(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<db::NpcEncounter>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_recent_npc_encounters(&conn, limit.unwrap_or(50))
}

#[tauri::command]
pub fn get_npc_registry_prefs(state: State<'_, AppState>) -> Result<db::NpcRegistryPrefs, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    Ok(db::load_npc_registry_prefs(&conn))
}

#[tauri::command]
pub fn set_npc_registry_prefs(
    state: State<'_, AppState>,
    share: Option<bool>,
    include_role_npcs: Option<bool>,
    cooldown_min: Option<i64>,
) -> Result<db::NpcRegistryPrefs, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::save_npc_registry_prefs(&conn, share, include_role_npcs, cooldown_min)
}


#[tauri::command]
pub async fn backfill_npc_encounters(app: AppHandle) -> Result<usize, String> {
    run_manual_backfill(app, "backfill_npc_encounters", |conn, dir| {
        journal::npc_encounters::backfill_history(conn, dir)
    })
    .await
}

/// Manual or automatic shared-registry sync. force = true bypasses the 60 s throttle.
/// Upload requires: signed in, approved, Local-Only Mode off, sharing on.
/// Pull requires: signed in, approved, Local-Only Mode off.
/// With Local-Only Mode on, no network request is made at all.
#[tauri::command]
pub async fn sync_npc_encounters(
    state: State<'_, AppState>,
    force: Option<bool>,
) -> Result<NpcSyncResult, String> {
    let force = force.unwrap_or(false);
    let (local_only, share, last_flush, last_pull) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        if local_only {
            db::hold_unsent_npc_uploads(&conn)?;
        } else {
            db::release_held_npc_uploads_if_allowed(&conn)?;
        }
        (
            local_only,
            db::npc_share_enabled(&conn),
            db::get_setting_str(&conn, db::NPC_LAST_FLUSH_KEY),
            db::get_setting_str(&conn, db::NPC_LAST_PULL_KEY).filter(|s| !s.is_empty()),
        )
    };

    let session = discord_ytec::load_session();
    let signed_ok = session
        .as_ref()
        .map(|s| s.approved && !s.supabase_url.trim().is_empty())
        .unwrap_or(false);
    let pull_allowed = !local_only && signed_ok;
    let upload_allowed = pull_allowed && share;

    let throttled = !force
        && last_flush
            .as_deref()
            .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok())
            .map(|t| (Utc::now() - t.with_timezone(&Utc)).num_seconds() < 60)
            .unwrap_or(false);

    let mut uploaded = 0usize;
    let mut pulled = 0usize;
    let mut message = String::new();

    if local_only {
        message = "Hard Local-Only Mode: nothing uploaded".to_string();
    } else if !signed_ok {
        message = "Not signed in to an approved YTEC account; registry stays local".to_string();
    } else if throttled {
        message = "Sync throttled; try again in under a minute".to_string();
    } else if let Some(session) = session.as_ref() {
        {
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            db::set_setting_str(&conn, db::NPC_LAST_FLUSH_KEY, &Utc::now().to_rfc3339())?;
        }
        if upload_allowed {
            loop {
                let pending = {
                    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                    // Re-check the gates right before each upload batch.
                    let lo = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
                    if lo || !db::npc_share_enabled(&conn) {
                        Vec::new()
                    } else {
                        db::pending_npc_uploads(&conn, 500)?
                    }
                };
                if pending.is_empty() {
                    break;
                }
                ytec_client::push_npc_encounters_batch(session, &pending).await?;
                let ids: Vec<String> = pending.iter().map(|e| e.encounter_id.clone()).collect();
                let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
                db::mark_npc_uploads_synced(&conn, &ids)?;
                uploaded += ids.len();
                if pending.len() < 500 {
                    break;
                }
            }
        }
        if pull_allowed {
            let remote = ytec_client::pull_npc_encounters(session, last_pull.as_deref()).await?;
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            for row in &remote {
                if db::merge_remote_npc_encounter(&conn, row)? {
                    pulled += 1;
                }
            }
            db::set_setting_str(&conn, db::NPC_LAST_PULL_KEY, &Utc::now().to_rfc3339())?;
        }
        message = if share {
            "Sharing on".to_string()
        } else {
            "Sharing off: reading the shared registry without contributing".to_string()
        };
    }

    let prefs = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::load_npc_registry_prefs(&conn)
    };
    Ok(NpcSyncResult {
        uploaded,
        pulled,
        upload_allowed,
        pull_allowed,
        throttled,
        message,
        prefs,
    })
}

// ---------------------------------------------------------------------------
// Plan 102 M102.2: Global Lore Archive / Codex Portraits & Emblems
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_lore_media(state: State<'_, AppState>) -> Result<Vec<db::LoreMediaItem>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::list_lore_media_cache(&conn)
}

#[tauri::command]
pub async fn sync_lore_media(state: State<'_, AppState>) -> Result<Vec<db::LoreMediaItem>, String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        if db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false) {
            return db::list_lore_media_cache(&conn);
        }
    }
    let Some(session) = discord_ytec::ensure_fresh_session().await else {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        return db::list_lore_media_cache(&conn);
    };
    if !session.approved {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        return db::list_lore_media_cache(&conn);
    }
    let remote = ytec_client::fetch_lore_media_remote(&session).await?;
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::replace_lore_media_cache(&conn, &remote)?;
    db::list_lore_media_cache(&conn)
}

#[tauri::command]
pub async fn upload_lore_media(
    app: AppHandle,
    state: State<'_, AppState>,
    target_key: String,
    data_base64: String,
    mime_type: String,
    caption: Option<String>,
    credit: Option<String>,
) -> Result<db::LoreMediaItem, String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to an approved YTEC Admin or Moderator account to upload global portraits.".to_string())?;
    use base64::Engine;
    let raw_b64 = data_base64
        .split_once(',')
        .map(|(_, rhs)| rhs)
        .unwrap_or(&data_base64)
        .trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("decode portrait image base64: {e}"))?;
    let item = ytec_client::upload_lore_media_portrait_remote(
        &session,
        &target_key,
        bytes,
        &mime_type,
        caption.as_deref().unwrap_or(""),
        credit.as_deref().unwrap_or(""),
    )
    .await?;
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::upsert_lore_media_cache(&conn, &item)?;
    }
    let _ = app.emit("lore-media://updated", &item);
    Ok(item)
}

#[tauri::command]
pub async fn delete_lore_media(
    app: AppHandle,
    state: State<'_, AppState>,
    target_key: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to an approved YTEC Admin or Moderator account to remove global portraits.".to_string())?;
    let existing_path = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::list_lore_media_cache(&conn)
            .ok()
            .and_then(|rows| rows.into_iter().find(|r| r.target_key == target_key))
            .map(|r| r.storage_path)
    };
    ytec_client::delete_lore_media_remote(&session, &target_key, existing_path.as_deref()).await?;
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let _ = db::delete_lore_media_cache(&conn, &target_key)?;
    }
    let _ = app.emit("lore-media://updated", &target_key);
    Ok(())
}

// ---------------------------------------------------------------------------
// Plan 103: Universal Multi-Tab Text Highlights (Per-User Local & Global)
// ---------------------------------------------------------------------------

fn resolve_active_highlight_actor(conn: &rusqlite::Connection) -> (String, String, bool) {
    let session = discord_ytec::load_session();
    let pilot = db::load_pilot_state(conn).unwrap_or_default();
    let profile = db::resolve_active_profile(conn, session.as_ref(), &pilot).ok();
    let uid = profile
        .as_ref()
        .map(|p| p.user_id.clone())
        .unwrap_or_else(|| "local:default".to_string());
    let cmdr = profile
        .as_ref()
        .map(|p| p.cmdr_name.clone())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Commander".to_string());
    let is_mod = session
        .as_ref()
        .map(|s| s.approved && matches!(s.role.as_str(), "admin" | "moderator"))
        .unwrap_or(false);
    (uid, cmdr, is_mod)
}

#[tauri::command]
pub fn list_text_highlights(
    state: State<'_, AppState>,
    doc_key: Option<String>,
    category: Option<String>,
    scope: Option<String>,
) -> Result<Vec<db::TextHighlightRecord>, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let (uid, _, _) = resolve_active_highlight_actor(&conn);
    db::list_text_highlights_db(
        &conn,
        &uid,
        doc_key.as_deref(),
        category.as_deref(),
        scope.as_deref(),
    )
}

#[tauri::command]
pub fn upsert_text_highlight(
    app: AppHandle,
    state: State<'_, AppState>,
    input: db::UpsertTextHighlightInput,
) -> Result<db::TextHighlightRecord, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let (uid, cmdr, is_mod) = resolve_active_highlight_actor(&conn);
    let scope = db::normalize_highlight_scope(input.scope.as_deref());
    if scope == "global" && !is_mod {
        return Err("Only approved Admins and Moderators can publish Global highlights.".to_string());
    }
    let rec = db::upsert_text_highlight_db(&conn, &uid, &cmdr, &input, false)?;
    let _ = app.emit("text-highlights://updated", &rec.doc_key);
    Ok(rec)
}

#[tauri::command]
pub fn delete_text_highlight(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let (uid, _, is_mod) = resolve_active_highlight_actor(&conn);
    let ok = db::soft_delete_text_highlight_db(&conn, &id, &uid, is_mod)?;
    if ok {
        let _ = app.emit("text-highlights://updated", &id);
    }
    Ok(ok)
}


