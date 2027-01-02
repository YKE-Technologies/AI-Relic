use super::*;

// ---------------------------------------------------------------------------
// Squadron Registry, Associated Minor Factions & Dynamic System Intake Probe
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn get_squadron_overview(
    state: State<'_, AppState>,
) -> Result<db::SquadronOverview, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    let local_only = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };

    if !local_only {
        if let Some(ref s) = session {
            if let Ok(Some((remote_sq, remote_facs))) = ytec_client::pull_squadron_registry(s).await {
                if let Ok(conn) = state.db.lock() {
                    let _ = db::save_squadron_profile(&conn, &remote_sq);
                    for f in &remote_facs {
                        let _ = db::upsert_squadron_faction(&conn, f);
                    }
                }
            }
        }
    }

    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let squadron = db::load_squadron_profile(&conn)?;
    let factions = db::load_squadron_factions(&conn, &squadron.id)?;
    let (can_edit, member_role) = match session.as_ref() {
        Some(s) if s.approved => (s.is_architect_or_above(), s.role.clone()),
        Some(s) => (false, format!("pending ({})", s.role)),
        None => (true, "local-architect".to_string()),
    };

    Ok(db::SquadronOverview {
        squadron,
        factions,
        can_edit,
        member_role,
    })
}

#[tauri::command]
pub async fn update_squadron_profile(
    state: State<'_, AppState>,
    mut squadron: db::SquadronProfile,
) -> Result<db::SquadronProfile, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if !s.is_architect_or_above() {
            return Err("Only an approved Squadron Architect or Admin can edit the Squadron Charter.".to_string());
        }
    }
    squadron.name = squadron.name.trim().to_string();
    squadron.tag = squadron.tag.trim().to_uppercase();
    if squadron.name.is_empty() || squadron.tag.is_empty() {
        return Err("Squadron name and 4-letter tag are required.".to_string());
    }
    squadron.updated_at = Utc::now().to_rfc3339();

    let updated_by = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::save_squadron_profile(&conn, &squadron)?;
        let pilot = db::load_pilot_state(&conn).unwrap_or_default();
        db::resolve_active_profile(&conn, session.as_ref(), &pilot)
            .map(|p| p.cmdr_name)
            .unwrap_or_else(|_| "Architect".to_string())
    };
    if let Some(ref s) = session {
        let _ = ytec_client::push_squadron_profile(s, &squadron, &updated_by).await;
    }
    Ok(squadron)
}

#[tauri::command]
pub async fn upsert_squadron_faction(
    state: State<'_, AppState>,
    mut faction: db::SquadronFaction,
) -> Result<Vec<db::SquadronFaction>, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if !s.is_architect_or_above() {
            return Err("Only an approved Squadron Architect or Admin can modify overseen minor factions.".to_string());
        }
    }
    faction.faction_name = faction.faction_name.trim().to_string();
    if faction.faction_name.is_empty() {
        return Err("Minor faction name cannot be empty.".to_string());
    }
    if faction.id.trim().is_empty() {
        let slug: String = faction
            .faction_name
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect();
        faction.id = format!("fac-{}-{}", slug.trim_matches('-'), Utc::now().timestamp());
    }
    faction.updated_at = Utc::now().to_rfc3339();

    let (updated_by, list) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let sq = db::load_squadron_profile(&conn)?;
        if faction.squadron_id.trim().is_empty() {
            faction.squadron_id = sq.id.clone();
        }
        db::upsert_squadron_faction(&conn, &faction)?;
        let pilot = db::load_pilot_state(&conn).unwrap_or_default();
        let actor = db::resolve_active_profile(&conn, session.as_ref(), &pilot)
            .map(|p| p.cmdr_name)
            .unwrap_or_else(|_| "Architect".to_string());
        let facs = db::load_squadron_factions(&conn, &faction.squadron_id)?;
        (actor, facs)
    };
    if let Some(ref s) = session {
        let _ = ytec_client::push_squadron_faction(s, &faction, &updated_by).await;
    }
    Ok(list)
}

#[tauri::command]
pub async fn delete_squadron_faction(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<db::SquadronFaction>, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if !s.is_architect_or_above() {
            return Err("Only an approved Squadron Architect or Admin can remove overseen minor factions.".to_string());
        }
    }
    let list = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_squadron_faction(&conn, &id)?;
        let sq = db::load_squadron_profile(&conn)?;
        db::load_squadron_factions(&conn, &sq.id)?
    };
    if let Some(ref s) = session {
        let _ = ytec_client::delete_remote_squadron_faction(s, &id).await;
    }
    Ok(list)
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemBodySummary {
    pub body_id: i64,
    pub name: String,
    pub body_type: String,
    pub sub_type: String,
    pub distance_to_arrival_ls: f64,
    pub landable: bool,
    pub gravity_g: Option<f64>,
    pub surface_temp_k: Option<f64>,
    pub atmosphere: Option<String>,
    pub volcanism: Option<String>,
    pub ring_count: usize,
    pub bio_signals: i64,
    pub geo_signals: i64,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemStationSummary {
    pub name: String,
    pub station_type: String,
    pub controlling_faction: String,
    pub primary_economy: String,
    pub distance_to_arrival_ls: Option<f64>,
    pub large_pads: i64,
    pub medium_pads: i64,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemFactionSummary {
    pub name: String,
    pub influence: f64,
    pub state: String,
    pub government: String,
    pub allegiance: String,
    pub is_controlling: bool,
    pub overseen_role: Option<String>,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DynamicSystemProbeResult {
    pub system_address: i64,
    pub name: String,
    pub coords_ly: [f64; 3],
    pub dist_from_hip_88323_ly: f64,
    pub population: i64,
    pub allegiance: String,
    pub government: String,
    pub security: String,
    pub primary_economy: String,
    pub secondary_economy: String,
    pub controlling_faction: String,
    pub star_count: usize,
    pub planet_count: usize,
    pub landable_count: usize,
    pub ringed_count: usize,
    pub bio_signal_total: i64,
    pub geo_signal_total: i64,
    pub max_distance_ls: f64,
    pub bodies: Vec<DynamicSystemBodySummary>,
    pub stations: Vec<DynamicSystemStationSummary>,
    pub factions: Vec<DynamicSystemFactionSummary>,
    pub source_notes: Vec<String>,
}

/// Dynamically ingests any Elite Dangerous star system read-only from Spansh + Ardent
/// (zero hardcoded system stats), matching minor factions against the Squadron registry.
#[tauri::command]
pub async fn probe_dynamic_system(
    state: State<'_, AppState>,
    system_name: String,
    system_address: Option<i64>,
) -> Result<DynamicSystemProbeResult, String> {
    let (local_only, overseen_map) = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let lo = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let sq = db::load_squadron_profile(&conn)?;
        let facs = db::load_squadron_factions(&conn, &sq.id)?;
        let map: std::collections::HashMap<String, String> = facs
            .into_iter()
            .filter(|f| f.is_active)
            .map(|f| (f.faction_name.to_lowercase(), f.role))
            .collect();
        (lo, map)
    };
    if local_only {
        return Err("Dynamic system probe disabled while Hard Local-Only Mode is active.".to_string());
    }

    let clean_name = system_name.trim().to_string();
    let client = crate::shared_http_client();

    let mut source_notes: Vec<String> = Vec::new();
    let mut resolved_addr = system_address.filter(|&a| a > 0).unwrap_or(0);

    // Resolve id64 via Spansh name search when only the system name (e.g. "HIP 88536") is provided
    if resolved_addr == 0 {
        if clean_name.is_empty() {
            return Err("Provide a star system name or SystemAddress.".to_string());
        }
        let search_body = serde_json::json!({
            "filters": { "name": { "value": &clean_name } },
            "size": 5,
            "page": 0
        });
        let resp = crate::net_etiquette::polite_send(
            client
                .post("https://spansh.co.uk/api/systems/search")
                .json(&search_body),
        )
        .await
        .map_err(|e| format!("Spansh system lookup failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Spansh lookup HTTP {}", resp.status()));
        }
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Spansh lookup JSON: {e}"))?;
        if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
            let exact = arr.iter().find(|r| {
                r.get("name")
                    .and_then(|v| v.as_str())
                    .map(|n| n.eq_ignore_ascii_case(&clean_name))
                    .unwrap_or(false)
            });
            let chosen = exact.or_else(|| arr.first());
            if let Some(c) = chosen {
                resolved_addr = c.get("id64").and_then(|v| v.as_i64()).unwrap_or(0);
            }
        }
        if resolved_addr == 0 {
            return Err(format!("Could not locate '{clean_name}' in Spansh public archive."));
        }
    }

    let dump_url = format!("https://spansh.co.uk/api/dump/{resolved_addr}");
    let dump_resp = crate::net_etiquette::polite_send(client.get(&dump_url))
        .await
        .map_err(|e| format!("Spansh dump fetch failed: {e}"))?;
    if !dump_resp.status().is_success() {
        return Err(format!(
            "Spansh dump HTTP {} for id64 {resolved_addr}",
            dump_resp.status()
        ));
    }
    let payload: serde_json::Value = dump_resp
        .json()
        .await
        .map_err(|e| format!("Spansh dump JSON parse: {e}"))?;
    let sys = payload.get("system").unwrap_or(&payload);
    source_notes.push(format!("Spansh dump id64:{resolved_addr}"));

    let name = sys
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&clean_name)
        .to_string();
    let coords = sys.get("coords");
    let x = coords.and_then(|c| c.get("x")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let y = coords.and_then(|c| c.get("y")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let z = coords.and_then(|c| c.get("z")).and_then(|v| v.as_f64()).unwrap_or(0.0);
    let dx = x - (-253.4375);
    let dy = y - 138.15625;
    let dz = z - 47.375;
    let dist_from_hip_88323_ly = (dx * dx + dy * dy + dz * dz).sqrt();

    let population = sys.get("population").and_then(|v| v.as_i64()).unwrap_or(0);
    let allegiance = sys.get("allegiance").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let government = sys.get("government").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let security = sys.get("security").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let primary_economy = sys.get("primaryEconomy").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let secondary_economy = sys.get("secondaryEconomy").and_then(|v| v.as_str()).unwrap_or("None").to_string();
    let controlling_faction = sys
        .get("controllingFaction")
        .and_then(|v| v.get("name").and_then(|n| n.as_str()).or_else(|| v.as_str()))
        .unwrap_or("")
        .to_string();

    let mut star_count = 0usize;
    let mut planet_count = 0usize;
    let mut landable_count = 0usize;
    let mut ringed_count = 0usize;
    let mut bio_signal_total = 0i64;
    let mut geo_signal_total = 0i64;
    let mut max_distance_ls = 0.0f64;
    let mut bodies: Vec<DynamicSystemBodySummary> = Vec::new();
    let mut stations: Vec<DynamicSystemStationSummary> = Vec::new();
    let mut seen_stations: std::collections::HashSet<String> = std::collections::HashSet::new();

    let push_spansh_station = |st: &serde_json::Value,
                               stations: &mut Vec<DynamicSystemStationSummary>,
                               seen: &mut std::collections::HashSet<String>| {
        let sname = st.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        let stype = st.get("type").and_then(|v| v.as_str()).unwrap_or("Station").to_string();
        if sname.is_empty() || stype.to_lowercase().contains("carrier") {
            return;
        }
        if !seen.insert(sname.to_lowercase()) {
            return;
        }
        let pads = st.get("landingPads");
        stations.push(DynamicSystemStationSummary {
            name: sname,
            station_type: stype,
            controlling_faction: st
                .get("controllingFaction")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            primary_economy: st
                .get("primaryEconomy")
                .and_then(|v| v.as_str())
                .unwrap_or("Colony")
                .to_string(),
            distance_to_arrival_ls: st.get("distanceToArrival").and_then(|v| v.as_f64()),
            large_pads: pads.and_then(|p| p.get("large")).and_then(|v| v.as_i64()).unwrap_or(0),
            medium_pads: pads.and_then(|p| p.get("medium")).and_then(|v| v.as_i64()).unwrap_or(0),
            source: "spansh".to_string(),
        });
    };

    if let Some(arr) = sys.get("stations").and_then(|v| v.as_array()) {
        for st in arr {
            push_spansh_station(st, &mut stations, &mut seen_stations);
        }
    }

    if let Some(arr) = sys.get("bodies").and_then(|v| v.as_array()) {
        for b in arr {
            let btype = b.get("type").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if btype.eq_ignore_ascii_case("Barycentre") {
                continue;
            }
            if btype.eq_ignore_ascii_case("Star") {
                star_count += 1;
            } else {
                planet_count += 1;
            }
            let landable = b.get("isLandable").and_then(|v| v.as_bool()).unwrap_or(false);
            if landable {
                landable_count += 1;
            }
            let ring_count = b
                .get("rings")
                .and_then(|v| v.as_array())
                .map(|r| r.len())
                .unwrap_or(0);
            if ring_count > 0 {
                ringed_count += 1;
            }
            let dist = b.get("distanceToArrival").and_then(|v| v.as_f64()).unwrap_or(0.0);
            if dist > max_distance_ls {
                max_distance_ls = dist;
            }
            let mut bio = 0i64;
            let mut geo = 0i64;
            if let Some(sig_map) = b.get("signals").and_then(|s| s.get("signals")).and_then(|v| v.as_object()) {
                for (k, v) in sig_map {
                    let cnt = v.as_i64().unwrap_or(0);
                    let kl = k.to_lowercase();
                    if kl.contains("biological") {
                        bio += cnt;
                    } else if kl.contains("geological") {
                        geo += cnt;
                    }
                }
            }
            bio_signal_total += bio;
            geo_signal_total += geo;

            if let Some(bst) = b.get("stations").and_then(|v| v.as_array()) {
                for st in bst {
                    push_spansh_station(st, &mut stations, &mut seen_stations);
                }
            }

            bodies.push(DynamicSystemBodySummary {
                body_id: b.get("bodyId").and_then(|v| v.as_i64()).unwrap_or(0),
                name: b.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                body_type: btype,
                sub_type: b.get("subType").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                distance_to_arrival_ls: dist,
                landable,
                gravity_g: b.get("gravity").and_then(|v| v.as_f64()),
                surface_temp_k: b.get("surfaceTemperature").and_then(|v| v.as_f64()),
                atmosphere: b.get("atmosphereType").and_then(|v| v.as_str()).map(str::to_string),
                volcanism: b.get("volcanismType").and_then(|v| v.as_str()).map(str::to_string),
                ring_count,
                bio_signals: bio,
                geo_signals: geo,
            });
        }
    }
    bodies.sort_by_key(|b| b.body_id);

    // Best-effort Ardent station overlay for newly constructed Trailblazers stations/depots
    let ardent_url = ardent_stations_url(&name);
    if let Ok(resp) = client.get(&ardent_url).send().await {
        if resp.status().is_success() {
            if let Ok(arr) = resp.json::<Vec<serde_json::Value>>().await {
                let mut added = 0usize;
                for st in arr {
                    let sname = st.get("stationName").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                    let stype = st.get("stationType").and_then(|v| v.as_str()).unwrap_or("Station").to_string();
                    if sname.is_empty() || stype.to_lowercase().contains("carrier") {
                        continue;
                    }
                    if seen_stations.insert(sname.to_lowercase()) {
                        added += 1;
                        stations.push(DynamicSystemStationSummary {
                            name: sname,
                            station_type: stype,
                            controlling_faction: String::new(),
                            primary_economy: st
                                .get("economy")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Colony")
                                .to_string(),
                            distance_to_arrival_ls: st.get("distanceToArrival").and_then(|v| v.as_f64()),
                            large_pads: 0,
                            medium_pads: 0,
                            source: "ardent".to_string(),
                        });
                    }
                }
                if added > 0 {
                    source_notes.push(format!("Ardent +{added} live stations"));
                }
            }
        }
    }

    let mut factions: Vec<DynamicSystemFactionSummary> = Vec::new();
    if let Some(arr) = sys.get("factions").and_then(|v| v.as_array()) {
        for f in arr {
            let fname = f.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if fname.is_empty() {
                continue;
            }
            let overseen_role = overseen_map.get(&fname.to_lowercase()).cloned();
            factions.push(DynamicSystemFactionSummary {
                is_controlling: fname.eq_ignore_ascii_case(&controlling_faction),
                name: fname,
                influence: f.get("influence").and_then(|v| v.as_f64()).unwrap_or(0.0),
                state: f.get("state").and_then(|v| v.as_str()).unwrap_or("None").to_string(),
                government: f.get("government").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                allegiance: f.get("allegiance").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                overseen_role,
            });
        }
    }
    factions.sort_by(|a, b| b.influence.total_cmp(&a.influence));

    Ok(DynamicSystemProbeResult {
        system_address: resolved_addr,
        name,
        coords_ly: [x, y, z],
        dist_from_hip_88323_ly,
        population,
        allegiance,
        government,
        security,
        primary_economy,
        secondary_economy,
        controlling_faction,
        star_count,
        planet_count,
        landable_count,
        ringed_count,
        bio_signal_total,
        geo_signal_total,
        max_distance_ls,
        bodies,
        stations,
        factions,
        source_notes,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkControlledImportSummary {
    pub total_systems: usize,
    pub newly_added: usize,
    pub regions_count: usize,
    pub by_faction: std::collections::HashMap<String, usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionHydrationSummary {
    pub region_id: String,
    pub hydrated_now: usize,
    pub remaining_unhydrated: usize,
    pub failed: usize,
}

static ACTIVE_SYSTEM_SWITCH_SEQ: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);

pub(super) fn ardent_stations_url(system_name: &str) -> String {
    crate::sourcing::import_pipeline::ardent_stations_url(system_name)
}

#[tauri::command]
pub fn list_managed_systems(state: State<'_, AppState>) -> Result<Vec<db::ManagedSystem>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db::list_managed_systems(&conn)
}

#[tauri::command]
pub async fn set_active_system(
    app: AppHandle,
    state: State<'_, AppState>,
    system_address: i64,
) -> Result<SystemSnapshot, String> {
    let req_seq = ACTIVE_SYSTEM_SWITCH_SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    let (target_meta, has_local_bodies, local_only) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let meta = db::get_managed_system(&conn, system_address)?.ok_or_else(|| {
            format!("SystemAddress {system_address} is not registered in managed_systems.")
        })?;
        let has_bodies = db::has_hydrated_system_bodies(&conn, system_address);
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        (meta, has_bodies, local_only)
    };

    // Plan 39 F1 / D10 (b): Local-Only Mode never switches to a system with no local bodies,
    // whichever UI path requested the switch (Galactic Map, TitleBar, region map).
    if local_only && !has_local_bodies {
        return Err("Not cached · Local-Only Mode".to_string());
    }

    let mut import_warning: Option<String> = None;

    // Unified Enriched Import Pipeline (Plan 39 M39.4a): lazy switch / Galactic Map drill-down
    // runs the exact same enriched Spansh + Ardent import as manual adopt with in-flight dedupe.
    if (!target_meta.hydrated || !has_local_bodies) && !local_only {
        let import_res = crate::sourcing::import_pipeline::import_system_enriched(
            &app,
            &state,
            system_address,
            crate::sourcing::import_pipeline::ImportSystemOptions {
                fallback_name: target_meta.name.clone(),
                overseen_faction_hint: if target_meta.overseen_faction.is_empty() {
                    None
                } else {
                    Some(target_meta.overseen_faction.clone())
                },
                recluster: true,
            },
        )
        .await;
        if let Err(err) = import_res {
            if !has_local_bodies {
                return Err(format!("Failed to import {}: {err}", target_meta.name));
            }
            crate::diagnostics::log_line(
                "ERROR",
                "system.import",
                &format!(
                    "Unified enriched import fallback to cached bodies for {system_address}: {err}"
                ),
            );
            // Plan 39 F2: keep the switch, but surface the failure so the overlay offers Retry.
            import_warning = Some(format!(
                "Spansh import failed for {}; showing cached bodies. {err}",
                target_meta.name
            ));
        }
    }

    let is_latest =
        ACTIVE_SYSTEM_SWITCH_SEQ.load(std::sync::atomic::Ordering::SeqCst) == req_seq;
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        if is_latest {
            db::set_active_system_address(&conn, system_address)?;
        }
        db::load_system_snapshot(&conn, None)?
    };
    if is_latest {
        let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    }
    let mut snap = snap;
    if is_latest {
        snap.import_warning = import_warning;
    }
    Ok(snap)
}

#[tauri::command]
pub async fn refresh_active_system_astrometry(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SystemSnapshot, String> {
    let (active_sys, fallback_name, faction_hint) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let addr = db::get_active_system_address(&conn);
        let meta = db::get_managed_system(&conn, addr)?;
        let name = meta
            .as_ref()
            .map(|m| m.name.clone())
            .unwrap_or_else(|| "HIP 88323".to_string());
        let fac = meta.map(|m| m.overseen_faction).unwrap_or_default();
        (addr, name, fac)
    };
    let _outcome = crate::sourcing::import_pipeline::import_system_enriched(
        &app,
        &state,
        active_sys,
        crate::sourcing::import_pipeline::ImportSystemOptions {
            fallback_name,
            overseen_faction_hint: if faction_hint.is_empty() {
                None
            } else {
                Some(faction_hint)
            },
            recluster: true,
        },
    )
    .await?;
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::load_system_snapshot(&conn, None)?
    };
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(snap)
}

#[tauri::command]
pub async fn import_all_controlled_systems(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<BulkControlledImportSummary, String> {
    let (local_only, active_factions, existing_addrs) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let sq = db::load_squadron_profile(&conn)?;
        let facs: Vec<String> = db::load_squadron_factions(&conn, &sq.id)?
            .into_iter()
            .filter(|f| f.is_active)
            .map(|f| f.faction_name)
            .collect();
        let existing: std::collections::HashSet<i64> = db::list_managed_systems(&conn)?
            .into_iter()
            .map(|m| m.system_address)
            .collect();
        (local_only, facs, existing)
    };

    if local_only {
        return Err("Local-Only Mode is active. Disable it in Settings to import controlled systems from Spansh.".to_string());
    }
    if active_factions.is_empty() {
        return Err("No active overseen minor factions configured in Squadron Registry.".to_string());
    }

    let client = crate::shared_http_client();

    let mut fetched: Vec<serde_json::Value> = Vec::new();
    let mut expected_total: Option<usize> = None;
    for page in 0..40 {
        let body = serde_json::json!({
            "filters": {
                "controlling_minor_faction": { "value": &active_factions }
            },
            "sort": [
                { "population": { "direction": "desc" } },
                { "id64": { "direction": "asc" } }
            ],
            "size": 50,
            "page": page
        });
        let resp = crate::net_etiquette::polite_send(
            client
                .post("https://spansh.co.uk/api/systems/search")
                .json(&body),
        )
        .await
        .map_err(|e| format!("Spansh controlled-systems search failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Spansh controlled-systems HTTP {}", resp.status()));
        }
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Spansh search JSON: {e}"))?;
        if expected_total.is_none() {
            expected_total = json
                .get("count")
                .and_then(|v| v.as_u64())
                .map(|c| c as usize);
        }
        let arr = json
            .get("results")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let batch_len = arr.len();
        fetched.extend(arr);
        if batch_len < 50 || expected_total.map(|tot| fetched.len() >= tot).unwrap_or(false) {
            break;
        }
    }

    let now = Utc::now().to_rfc3339();
    let mut newly_added = 0usize;
    let mut by_faction: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    let mut seen_addrs: std::collections::HashSet<i64> = std::collections::HashSet::new();

    let (all_managed, regions) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        for r in &fetched {
            let Some(addr) = r.get("id64").and_then(|v| v.as_i64()).filter(|&a| a > 0) else {
                continue;
            };
            if !seen_addrs.insert(addr) {
                continue;
            }
            let Some(name) = r.get("name").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
                continue;
            };
            let ctrl = r
                .get("controlling_minor_faction")
                .and_then(|v| v.as_str())
                .unwrap_or("YKE Technologies")
                .to_string();
            *by_faction.entry(ctrl.clone()).or_insert(0) += 1;
            if !existing_addrs.contains(&addr) {
                newly_added += 1;
            }
            let x = r.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let y = r.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let z = r.get("z").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let pop = r.get("population").and_then(|v| v.as_i64()).unwrap_or(0);
            let econ = r
                .get("primary_economy")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let body_count = r.get("body_count").and_then(|v| v.as_i64()).unwrap_or(0);

            let sys = db::ManagedSystem {
                system_address: addr,
                name: name.to_string(),
                star_pos_ly: [x, y, z],
                overseen_faction: ctrl,
                is_home: addr == 560182888811,
                body_count,
                region_id: None,
                control_status: "controlled".to_string(),
                population: pop,
                primary_economy: econ,
                hydrated: addr == 560182888811,
                adopted_at: now.clone(),
            };
            db::upsert_managed_system(&conn, &sys)?;
        }

        let regions = crate::sourcing::regions::assign_spatial_regions(&conn, 15.0)?;
        let all_managed = db::list_managed_systems(&conn)?;
        (all_managed, regions)
    };

    // Best-effort batch propagate imported regions & controlled systems for Architects & Admins
    if let Some(session) = discord_ytec::ensure_fresh_session().await {
        if session.is_architect_or_above() {
            let _ = ytec_client::push_colony_regions_batch(
                &session,
                &regions,
                session.cmdr_name.as_deref(),
            )
            .await;
            let _ = ytec_client::push_managed_systems_batch(
                &session,
                &all_managed,
                session.cmdr_name.as_deref(),
            )
            .await;
        }
    }

    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(BulkControlledImportSummary {
        total_systems: all_managed.len(),
        newly_added,
        regions_count: regions.len(),
        by_faction,
    })
}

#[tauri::command]
pub async fn hydrate_region_systems(
    app: AppHandle,
    state: State<'_, AppState>,
    region_id: String,
    max_count: Option<usize>,
) -> Result<RegionHydrationSummary, String> {
    let limit = max_count.unwrap_or(10).clamp(1, 25);
    let (local_only, pending) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let local_only = db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false);
        let list: Vec<db::ManagedSystem> = db::list_managed_systems(&conn)?
            .into_iter()
            .filter(|m| {
                m.region_id.as_deref() == Some(region_id.as_str())
                    && (!m.hydrated || !db::has_hydrated_system_bodies(&conn, m.system_address))
            })
            .collect();
        (local_only, list)
    };
    if local_only {
        return Err("Local-Only Mode is active. Disable it in Settings to hydrate region systems.".to_string());
    }

    let mut hydrated_now = 0usize;
    let mut failed = 0usize;
    for (idx, sys) in pending.iter().take(limit).enumerate() {
        if idx > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(320)).await;
        }
        match crate::sourcing::import_pipeline::import_system_enriched(
            &app,
            &state,
            sys.system_address,
            crate::sourcing::import_pipeline::ImportSystemOptions {
                fallback_name: sys.name.clone(),
                overseen_faction_hint: if sys.overseen_faction.is_empty() {
                    None
                } else {
                    Some(sys.overseen_faction.clone())
                },
                recluster: false,
            },
        )
        .await
        {
            Ok(_) => {
                hydrated_now += 1;
            }
            Err(_) => {
                failed += 1;
            }
        }
    }

    if hydrated_now > 0 {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        let _ = crate::sourcing::regions::assign_spatial_regions(&conn, 15.0);
    }

    let remaining_unhydrated = pending.len().saturating_sub(hydrated_now);
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(RegionHydrationSummary {
        region_id,
        hydrated_now,
        remaining_unhydrated,
        failed,
    })
}

#[tauri::command]
pub async fn update_colony_region(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    name: String,
    color_hex: String,
    description: String,
) -> Result<Vec<db::ColonyRegion>, String> {
    let session = discord_ytec::ensure_fresh_session().await;
    if let Some(ref s) = session {
        if !s.is_architect_or_above() {
            return Err("Only Squadron Architects or Admins can customize shared Colony Regions.".to_string());
        }
    }
    let (regions, updated_reg) = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::update_colony_region_meta(&conn, &id, &name, &color_hex, &description)?;
        let list = db::list_colony_regions(&conn)?;
        let target = list.iter().find(|r| r.id == id).cloned();
        (list, target)
    };
    if let (Some(ref s), Some(ref reg)) = (session, updated_reg) {
        let _ = ytec_client::push_colony_region(s, reg, s.cmdr_name.as_deref()).await;
    }
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(regions)
}

#[tauri::command]
pub async fn remove_managed_system(
    app: AppHandle,
    state: State<'_, AppState>,
    system_address: i64,
) -> Result<SystemSnapshot, String> {
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::delete_managed_system(&conn, system_address)?;
        db::load_system_snapshot(&conn, None)?
    };
    if let Some(session) = discord_ytec::ensure_fresh_session().await {
        let _ = ytec_client::delete_remote_managed_system(&session, system_address).await;
    }
    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(snap)
}

#[tauri::command]
pub async fn adopt_managed_system(
    app: AppHandle,
    state: State<'_, AppState>,
    system_name: String,
    system_address: Option<i64>,
    overseen_faction: Option<String>,
) -> Result<SystemSnapshot, String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };
    if local_only {
        return Err(
            "Local-Only Mode is active. Disable Local-Only Mode in Settings to adopt new systems from Spansh."
                .to_string(),
        );
    }

    let clean_name = system_name.trim().to_string();
    let client = crate::shared_http_client();

    let mut resolved_addr = system_address.filter(|&a| a > 0).unwrap_or(0);
    if resolved_addr == 0 {
        if clean_name.is_empty() {
            return Err("Provide a star system name or SystemAddress to adopt.".to_string());
        }
        let search_body = serde_json::json!({
            "filters": { "name": { "value": &clean_name } },
            "size": 5,
            "page": 0
        });
        let resp = crate::net_etiquette::polite_send(
            client
                .post("https://spansh.co.uk/api/systems/search")
                .json(&search_body),
        )
        .await
        .map_err(|e| format!("Spansh system lookup failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Spansh lookup HTTP {}", resp.status()));
        }
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Spansh lookup JSON: {e}"))?;
        if let Some(arr) = json.get("results").and_then(|v| v.as_array()) {
            let exact = arr.iter().find(|r| {
                r.get("name")
                    .and_then(|v| v.as_str())
                    .map(|n| n.eq_ignore_ascii_case(&clean_name))
                    .unwrap_or(false)
            });
            if let Some(c) = exact.or_else(|| arr.first()) {
                resolved_addr = c.get("id64").and_then(|v| v.as_i64()).unwrap_or(0);
            }
        }
        if resolved_addr == 0 {
            return Err(format!(
                "Could not locate '{clean_name}' in Spansh public archive."
            ));
        }
    }

    let outcome = crate::sourcing::import_pipeline::import_system_enriched(
        &app,
        &state,
        resolved_addr,
        crate::sourcing::import_pipeline::ImportSystemOptions {
            fallback_name: clean_name,
            overseen_faction_hint: overseen_faction,
            recluster: true,
        },
    )
    .await?;

    let managed = outcome.managed;
    let snap = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::set_active_system_address(&conn, managed.system_address)?;
        db::load_system_snapshot(&conn, None)?
    };

    // Best-effort propagate newly adopted system to YTEC Supabase managed_systems for Architects
    if let Some(session) = discord_ytec::ensure_fresh_session().await {
        let _ = ytec_client::push_managed_system(
            &session,
            &managed,
            session.cmdr_name.as_deref(),
        )
        .await;
    }

    let _ = app.emit("journal://updated", Utc::now().to_rfc3339());
    Ok(snap)
}


// ---------------------------------------------------------------------------
// Plan 78: Unified Corporation Contribution, Rewards & Promotions (local-first)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_corporation_overview(
    state: State<'_, AppState>,
    window: Option<String>,
) -> Result<db::CorporationOverview, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_corporation_overview(&conn, window.as_deref())
}

#[tauri::command]
pub fn set_corporation_sharing_settings(
    state: State<'_, AppState>,
    patch: db::CorporationSharingPatch,
) -> Result<db::CorporationSharingSettings, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::update_corporation_sharing_settings(&conn, &patch)
}

#[tauri::command]
pub fn record_corp_promotion(
    state: State<'_, AppState>,
    input: db::NewCorpPromotionInput,
) -> Result<db::CorpPromotionRecord, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::record_corp_promotion(&conn, &input)
}

#[tauri::command]
pub fn record_corp_recognition(
    state: State<'_, AppState>,
    input: db::NewCorpRecognitionInput,
) -> Result<db::CorpRecognitionRecord, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::record_corp_recognition(&conn, &input)
}

#[tauri::command]
pub fn create_corp_objective(
    state: State<'_, AppState>,
    input: db::NewCorpObjectiveInput,
) -> Result<db::CorpObjectiveRecord, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::create_corp_objective(&conn, &input)
}

#[tauri::command]
pub fn toggle_corp_objective_opt_in(
    state: State<'_, AppState>,
    id: String,
    opted_in: bool,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::toggle_corp_objective_opt_in(&conn, &id, opted_in)
}

#[tauri::command]
pub fn delete_corp_objective(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::delete_corp_objective(&conn, &id)
}

// Plan 87 + Plan 88 M88.3 — YKE Technologies Corporate Initiatives, Commander Flight Logs & Squadron Events (local-first + opt-in YTEC Supabase sync).

async fn active_online_session_if_allowed(state: &State<'_, AppState>) -> Option<discord_ytec::YtecSession> {
    let online = state
        .db
        .lock()
        .ok()
        .map(|c| db::require_online_mode(&c).is_ok())
        .unwrap_or(false);
    if !online {
        return None;
    }
    discord_ytec::ensure_fresh_session()
        .await
        .filter(|s| s.approved)
}

#[tauri::command]
pub async fn list_ytec_members_admin(
    state: State<'_, AppState>,
) -> Result<Vec<ytec_client::YtecMemberAdminRow>, String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to YKE Technologies Cloud first.".to_string())?;
    ytec_client::list_ytec_members_admin(&session).await
}

#[tauri::command]
pub async fn set_ytec_member_approval(
    state: State<'_, AppState>,
    user_id: String,
    approved: bool,
    role: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to YKE Technologies Cloud first.".to_string())?;
    ytec_client::set_ytec_member_approval(&session, &user_id, approved, &role).await
}

#[tauri::command]
pub async fn remove_ytec_member_admin(
    state: State<'_, AppState>,
    user_id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::require_online_mode(&conn)?;
    }
    let session = discord_ytec::ensure_fresh_session()
        .await
        .ok_or_else(|| "Sign in to YKE Technologies Cloud first.".to_string())?;
    ytec_client::remove_ytec_member_admin(&session, &user_id).await
}

#[tauri::command]
pub fn get_squadron_roleplay_bundle(
    state: State<'_, AppState>,
) -> Result<db::SquadronRoleplayBundle, String> {
    let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
    db::load_squadron_roleplay_bundle(&conn)
}

#[tauri::command]
pub async fn upsert_squadron_initiative(
    state: State<'_, AppState>,
    input: db::UpsertSquadronInitiativeInput,
) -> Result<db::SquadronInitiative, String> {
    let mut item = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::upsert_squadron_initiative(&conn, &input)?
    };
    if let Some(session) = active_online_session_if_allowed(&state).await {
        if ytec_client::push_squadron_initiative_remote(&session, &item)
            .await
            .is_ok()
        {
            if let Ok(conn) = state.db.lock() {
                db::mark_initiative_synced(&conn, &item.id, true);
            }
            item.synced = true;
        }
    }
    Ok(item)
}

#[tauri::command]
pub async fn delete_squadron_initiative(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_squadron_initiative(&conn, &id)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let _ = ytec_client::delete_squadron_initiative_remote(&session, &id).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn create_flight_log_entry(
    state: State<'_, AppState>,
    input: db::CreateFlightLogInput,
) -> Result<db::FlightLogEntry, String> {
    let mut entry = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::create_flight_log_entry(&conn, &input)?
    };
    if entry.squadron_shared {
        if let Some(session) = active_online_session_if_allowed(&state).await {
            if ytec_client::push_flight_log_remote(&session, &entry)
                .await
                .is_ok()
            {
                if let Ok(conn) = state.db.lock() {
                    db::mark_flight_log_synced(&conn, &entry.id, true);
                }
                entry.synced = true;
            }
        }
    }
    Ok(entry)
}

#[tauri::command]
pub async fn update_flight_log_entry(
    state: State<'_, AppState>,
    patch: db::UpdateFlightLogPatch,
) -> Result<(), String> {
    let updated_entry = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::update_flight_log_entry(&conn, &patch)?;
        db::list_flight_log_entries(&conn, Some(200))?
            .into_iter()
            .find(|e| e.id == patch.id)
    };
    if let Some(entry) = updated_entry {
        if let Some(session) = active_online_session_if_allowed(&state).await {
            if entry.squadron_shared {
                if ytec_client::push_flight_log_remote(&session, &entry)
                    .await
                    .is_ok()
                {
                    if let Ok(conn) = state.db.lock() {
                        db::mark_flight_log_synced(&conn, &entry.id, true);
                    }
                }
            } else {
                let _ = ytec_client::delete_flight_log_remote(&session, &entry.id).await;
                if let Ok(conn) = state.db.lock() {
                    db::mark_flight_log_synced(&conn, &entry.id, false);
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_flight_log_entry(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_flight_log_entry(&conn, &id)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let _ = ytec_client::delete_flight_log_remote(&session, &id).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn upsert_squadron_event(
    state: State<'_, AppState>,
    input: db::UpsertSquadronEventInput,
) -> Result<db::SquadronEventRecord, String> {
    let mut evt = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::upsert_squadron_event(&conn, &input)?
    };
    if let Some(session) = active_online_session_if_allowed(&state).await {
        if ytec_client::push_squadron_event_remote(&session, &evt)
            .await
            .is_ok()
        {
            let cmdr = session
                .cmdr_name
                .clone()
                .unwrap_or_else(|| evt.host_cmdr.clone());
            let _ = ytec_client::push_event_rsvp_remote(&session, &evt.id, &cmdr, &evt.rsvp_status).await;
            if let Ok(conn) = state.db.lock() {
                db::mark_event_synced(&conn, &evt.id, true);
            }
            evt.synced = true;
        }
    }
    Ok(evt)
}

#[tauri::command]
pub async fn set_squadron_event_rsvp(
    state: State<'_, AppState>,
    id: String,
    rsvp_status: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::set_squadron_event_rsvp(&conn, &id, &rsvp_status)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let cmdr = session
            .cmdr_name
            .clone()
            .unwrap_or_else(|| "Commander".to_string());
        let _ = ytec_client::push_event_rsvp_remote(&session, &id, &cmdr, &rsvp_status).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_squadron_event(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
        db::delete_squadron_event(&conn, &id)?;
    }
    if let Some(session) = active_online_session_if_allowed(&state).await {
        let _ = ytec_client::delete_squadron_event_remote(&session, &id).await;
    }
    Ok(())
}

