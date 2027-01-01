use crate::db;
use crate::sourcing::system_assets;
use crate::AppState;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::future::Future;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use tokio::sync::watch;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportOutcome {
    pub system_address: i64,
    pub system_name: String,
    pub bodies_ingested: usize,
    pub stations_ingested: usize,
    pub bgs_seeded: bool,
    pub ardent_used: bool,
    pub warnings: Vec<String>,
    pub managed: db::ManagedSystem,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemImportProgressEvent {
    pub system_address: i64,
    pub phase: String,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct ImportSystemOptions {
    pub fallback_name: String,
    pub overseen_faction_hint: Option<String>,
    pub recluster: bool,
}

type InFlightRx = watch::Receiver<Option<Result<ImportOutcome, String>>>;

#[derive(Default)]
pub struct InFlightImportCoordinator {
    inflight: Mutex<HashMap<i64, InFlightRx>>,
}

impl InFlightImportCoordinator {
    /// Runs `work` at most once concurrently for a given `system_address`.
    /// Any concurrent caller for the same address awaits the same outcome without
    /// issuing duplicate upstream HTTP requests.
    pub async fn run_deduplicated<F, Fut>(
        &self,
        system_address: i64,
        work: F,
    ) -> Result<ImportOutcome, String>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<ImportOutcome, String>>,
    {
        let existing_rx = {
            let map = self
                .inflight
                .lock()
                .map_err(|_| "Import coordinator lock poisoned".to_string())?;
            map.get(&system_address).cloned()
        };

        if let Some(mut rx) = existing_rx {
            loop {
                if let Some(res) = rx.borrow().clone() {
                    return res;
                }
                if rx.changed().await.is_err() {
                    return Err(format!(
                        "In-flight import for system {system_address} ended unexpectedly."
                    ));
                }
            }
        }

        let (tx, rx) = watch::channel(None);
        let raced_rx = {
            let mut map = self
                .inflight
                .lock()
                .map_err(|_| "Import coordinator lock poisoned".to_string())?;
            if let Some(other_rx) = map.get(&system_address).cloned() {
                Some(other_rx)
            } else {
                map.insert(system_address, rx);
                None
            }
        };

        if let Some(mut wait_rx) = raced_rx {
            loop {
                if let Some(res) = wait_rx.borrow().clone() {
                    return res;
                }
                if wait_rx.changed().await.is_err() {
                    return Err(format!(
                        "In-flight import for system {system_address} ended unexpectedly."
                    ));
                }
            }
        }

        let outcome = work().await;
        let _ = tx.send(Some(outcome.clone()));
        if let Ok(mut map) = self.inflight.lock() {
            map.remove(&system_address);
        }
        outcome
    }
}

fn global_coordinator() -> &'static InFlightImportCoordinator {
    static COORD: OnceLock<InFlightImportCoordinator> = OnceLock::new();
    COORD.get_or_init(InFlightImportCoordinator::default)
}

pub fn ardent_stations_url(system_name: &str) -> String {
    let mut u = url::Url::parse("https://api.ardent-insight.com/v2/system/name/")
        .expect("valid ardent base url");
    if let Ok(mut segs) = u.path_segments_mut() {
        segs.pop_if_empty();
        segs.push(system_name.trim());
        segs.push("stations");
    }
    u.to_string()
}

fn emit_progress(app: &AppHandle, system_address: i64, phase: &str, message: &str) {
    let _ = app.emit(
        "system://import-progress",
        SystemImportProgressEvent {
            system_address,
            phase: phase.to_string(),
            message: message.to_string(),
        },
    );
}

/// Fetches a star system's Spansh dump and best-effort Ardent station overlay.
pub async fn fetch_system_payloads(
    client: &reqwest::Client,
    system_address: i64,
    fallback_name: &str,
    app: Option<&AppHandle>,
) -> Result<(Value, Option<Value>, Vec<String>), String> {
    if let Some(a) = app {
        emit_progress(a, system_address, "fetching_spansh", "Fetching system data from Spansh…");
    }
    let dump_url = format!("https://spansh.co.uk/api/dump/{system_address}");
    let dump_resp = crate::net_etiquette::polite_send(client.get(&dump_url))
        .await
        .map_err(|e| format!("Spansh dump fetch failed: {e}"))?;
    if !dump_resp.status().is_success() {
        return Err(format!(
            "Spansh dump HTTP {} for id64 {system_address}",
            dump_resp.status()
        ));
    }
    let spansh_payload: Value = dump_resp
        .json()
        .await
        .map_err(|e| format!("Spansh dump JSON parse: {e}"))?;

    let resolved_name = spansh_payload
        .get("system")
        .unwrap_or(&spansh_payload)
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(fallback_name)
        .to_string();

    if let Some(a) = app {
        emit_progress(a, system_address, "merging_ardent", "Merging station data…");
    }
    let mut warnings = Vec::new();
    let ardent_url = ardent_stations_url(&resolved_name);
    let ardent_payload: Option<Value> =
        match crate::net_etiquette::polite_send(client.get(&ardent_url)).await {
            Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(v) => Some(v),
            Err(e) => {
                warnings.push(format!("Ardent station parse skipped: {e}"));
                None
            }
        },
        Ok(resp) => {
            warnings.push(format!("Ardent stations unavailable (HTTP {})", resp.status()));
            None
        }
        Err(e) => {
            warnings.push(format!("Ardent stations unreachable: {e}"));
            None
        }
    };

    Ok((spansh_payload, ardent_payload, warnings))
}

/// Persists fetched payloads through `system_assets::ingest_spansh_system_dump_opts` and returns
/// a structured `ImportOutcome` with body, station, and BGS counts.
pub fn persist_enriched_payload(
    conn: &rusqlite::Connection,
    spansh_payload: &Value,
    ardent_payload: Option<&Value>,
    overseen_faction_hint: Option<&str>,
    recluster: bool,
    warnings: Vec<String>,
) -> Result<ImportOutcome, String> {
    let managed = system_assets::ingest_spansh_system_dump_opts(
        conn,
        spansh_payload,
        ardent_payload,
        overseen_faction_hint,
        recluster,
    )?;

    let bodies_ingested: usize = conn
        .query_row(
            "SELECT COUNT(*) FROM system_bodies WHERE system_address = ?1",
            rusqlite::params![managed.system_address],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0) as usize;
    let stations_ingested: usize = conn
        .query_row(
            "SELECT COUNT(*) FROM system_stations WHERE system_address = ?1",
            rusqlite::params![managed.system_address],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0) as usize;
    let bgs_seeded: bool = conn
        .query_row(
            "SELECT 1 FROM system_bgs_snapshots WHERE system_address = ?1 LIMIT 1",
            rusqlite::params![managed.system_address],
            |_| Ok(true),
        )
        .unwrap_or(false);

    Ok(ImportOutcome {
        system_address: managed.system_address,
        system_name: managed.name.clone(),
        bodies_ingested,
        stations_ingested,
        bgs_seeded,
        ardent_used: ardent_payload.is_some(),
        warnings,
        managed,
    })
}

/// Single shared enriched Spansh + Ardent import pipeline used by lazy switch hydration
/// (Galactic Map drill-down, TitleBar switch, region click), typed manual adopt, astrometry
/// refresh, and region batch caching (Plan 39 M39.4a).
pub async fn import_system_enriched(
    app: &AppHandle,
    state: &AppState,
    system_address: i64,
    opts: ImportSystemOptions,
) -> Result<ImportOutcome, String> {
    let local_only = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock poisoned".to_string())?;
        db::get_setting_bool(&conn, "local_only_mode").unwrap_or(false)
    };
    if local_only {
        return Err(
            "Local-Only Mode is active. Disable Local-Only Mode in Settings to import from Spansh."
                .to_string(),
        );
    }

    global_coordinator()
        .run_deduplicated(system_address, || async {
            let client = crate::shared_http_client();

            let (spansh_payload, ardent_payload, warnings) = match fetch_system_payloads(
                &client,
                system_address,
                &opts.fallback_name,
                Some(app),
            )
            .await
            {
                Ok(v) => v,
                Err(e) => {
                    emit_progress(app, system_address, "error", &e);
                    return Err(e);
                }
            };

            emit_progress(
                app,
                system_address,
                "persisting",
                "Saving bodies & factions…",
            );

            let res = {
                let conn = state
                    .db
                    .lock()
                    .map_err(|_| "Database lock poisoned".to_string())?;
                persist_enriched_payload(
                    &conn,
                    &spansh_payload,
                    ardent_payload.as_ref(),
                    opts.overseen_faction_hint.as_deref(),
                    opts.recluster,
                    warnings,
                )
            };

            match &res {
                Ok(_) => emit_progress(app, system_address, "complete", "Import complete."),
                Err(e) => emit_progress(app, system_address, "error", e),
            }
            res
        })
        .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    #[tokio::test]
    async fn deduplicates_concurrent_imports_for_same_system_address() {
        let coord = Arc::new(InFlightImportCoordinator::default());
        let calls = Arc::new(AtomicUsize::new(0));

        let c1 = coord.clone();
        let n1 = calls.clone();
        let t1 = tokio::spawn(async move {
            c1.run_deduplicated(628902365547, || async move {
                n1.fetch_add(1, Ordering::SeqCst);
                tokio::time::sleep(std::time::Duration::from_millis(60)).await;
                Ok(ImportOutcome {
                    system_address: 628902365547,
                    system_name: "HIP 88536".to_string(),
                    bodies_ingested: 11,
                    stations_ingested: 0,
                    bgs_seeded: false,
                    ardent_used: false,
                    warnings: vec![],
                    managed: db::ManagedSystem {
                        system_address: 628902365547,
                        name: "HIP 88536".to_string(),
                        star_pos_ly: [-258.0, 138.5, 46.6],
                        overseen_faction: "Xenological Protection Agency".to_string(),
                        is_home: false,
                        body_count: 11,
                        region_id: Some("hip-88323-frontier".to_string()),
                        control_status: "controlled".to_string(),
                        population: 50_000,
                        primary_economy: "Colony".to_string(),
                        hydrated: true,
                        adopted_at: "2026-12-28T00:00:00Z".to_string(),
                    },
                })
            })
            .await
        });

        tokio::time::sleep(std::time::Duration::from_millis(15)).await;

        let c2 = coord.clone();
        let n2 = calls.clone();
        let t2 = tokio::spawn(async move {
            c2.run_deduplicated(628902365547, || async move {
                n2.fetch_add(1, Ordering::SeqCst);
                Err("should not run second fetch".to_string())
            })
            .await
        });

        let r1 = t1.await.unwrap().expect("first caller succeeds");
        let r2 = t2.await.unwrap().expect("second caller shares result");
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert_eq!(r1.bodies_ingested, 11);
        assert_eq!(r2.bodies_ingested, 11);
        assert_eq!(r1.system_name, r2.system_name);
    }

    #[test]
    fn shared_pipeline_persists_identical_bodies_stations_and_bgs_for_lazy_and_adopt() {
        let payload = json!({
            "id64": 7266951046553_i64,
            "name": "Mech",
            "coords": { "x": -80.78125, "y": 160.84375, "z": -39.375 },
            "population": 1250000,
            "allegiance": "Independent",
            "government": "Corporate",
            "security": "Medium",
            "primaryEconomy": "Industrial",
            "controllingFaction": { "name": "YKE Technologies" },
            "factions": [
                { "name": "YKE Technologies", "influence": 0.64, "state": "Boom", "government": "Corporate", "allegiance": "Independent" }
            ],
            "stations": [
                { "id": 128900001, "name": "Mech Orbital", "type": "Coriolis Starport", "distanceToArrival": 420.0, "primaryEconomy": "Industrial", "controllingFaction": "YKE Technologies" }
            ],
            "bodies": [
                { "bodyId": 0, "name": "Mech", "type": "Star", "subType": "G (White-Yellow) Star", "distanceToArrival": 0.0, "solarRadius": 1.0, "solarMasses": 1.0, "surfaceTemperature": 5778.0 }
            ]
        });

        let conn_lazy = rusqlite::Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn_lazy).unwrap();
        let out_lazy = persist_enriched_payload(
            &conn_lazy,
            &payload,
            None,
            Some("YKE Technologies"),
            true,
            vec![],
        )
        .unwrap();

        let conn_adopt = rusqlite::Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn_adopt).unwrap();
        let out_adopt = persist_enriched_payload(
            &conn_adopt,
            &payload,
            None,
            Some("YKE Technologies"),
            true,
            vec![],
        )
        .unwrap();

        assert_eq!(out_lazy.bodies_ingested, out_adopt.bodies_ingested);
        assert_eq!(out_lazy.stations_ingested, out_adopt.stations_ingested);
        assert_eq!(out_lazy.bgs_seeded, out_adopt.bgs_seeded);
        assert!(out_lazy.bgs_seeded);
        assert_eq!(out_lazy.stations_ingested, 1);
        assert_eq!(out_lazy.managed.name, "Mech");
        assert!(out_lazy.managed.hydrated);
    }

    #[test]
    fn ardent_stations_url_encodes_special_characters() {
        let u = ardent_stations_url("BD+22 3878 #1 'Alpha'");
        assert_eq!(
            u,
            "https://api.ardent-insight.com/v2/system/name/BD+22%203878%20%231%20'Alpha'/stations"
        );
    }
}
