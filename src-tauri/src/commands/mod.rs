#[cfg(feature = "ai-core")]
use crate::ai_core::{self, AiCoreStatus, RelicQueryReply};
use crate::auth::{
    discord_ytec::{self, YtecAuthStatus, YtecEmailSignUpResult},
    frontier_capi::{self, FrontierAuthStatus},
};
use crate::crypto::e2ee::{self, E2eeIdentityInfo};
use crate::db::{
    self, CommsMessageRecord, ConstructionPlanItem, HaulerClaimItem, SystemSnapshot, UserProfile,
    UserProfilePatch,
};
use crate::journal::{
    self,
    models::JournalStatus,
    status::{read_status_json_file, LiveTelemetrySnapshot},
};
use crate::sourcing::{
    market_query::{self, CommoditySourceResult},
    system_assets::{self, PublicAssetsSyncSummary},
};
use crate::sync::ytec_client::{self, SyncSummary};
use crate::AppState;
use chrono::Utc;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildCapabilities {
    pub ai_core_compiled: bool,
    pub dev_bridge_compiled: bool,
    pub debug_build: bool,
    pub build_profile: &'static str,
}

#[tauri::command]
pub fn get_build_capabilities() -> BuildCapabilities {
    let ai_core_compiled = cfg!(feature = "ai-core");
    let dev_bridge_compiled = cfg!(any(debug_assertions, feature = "dev-bridge"));
    let debug_build = cfg!(debug_assertions);
    let build_profile = if ai_core_compiled && dev_bridge_compiled {
        "lab"
    } else if dev_bridge_compiled {
        "dev"
    } else {
        "main"
    };
    BuildCapabilities {
        ai_core_compiled,
        dev_bridge_compiled,
        debug_build,
        build_profile,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusBundle {
    pub frontier: FrontierAuthStatus,
    pub ytec: YtecAuthStatus,
    pub last_global_sync_at: Option<String>,
}


/// Plan 54 (D7): runs a manual full-history journal backfill on a dedicated WAL SQLite
/// connection so `AppState::db` is held only for the brief directory lookup, never across
/// all 39+ journal files.
async fn run_manual_backfill<F>(
    app: AppHandle,
    scope: &'static str,
    replay: F,
) -> Result<usize, String>
where
    F: FnOnce(&rusqlite::Connection, &std::path::Path) -> Result<usize, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (db_path, dir) = {
            let t_lock = std::time::Instant::now();
            let conn = state.db.lock().map_err(|_| "DB lock poisoned".to_string())?;
            let dir = journal::resolve_journal_dir(&conn);
            drop(conn);
            crate::diagnostics::warn_if_slow_lock(scope, t_lock.elapsed().as_millis());
            (state.db_path.clone(), dir)
        };
        let worker_conn = db::open_worker_connection(&db_path)?;
        replay(&worker_conn, &dir)
    })
    .await
    .map_err(|e| format!("{scope} task failed: {e}"))?
}


pub mod ai;
pub mod archive;
pub mod auth;
pub mod bridge;
pub mod colony;
pub mod comms;
pub mod journal_suites;
pub mod squadron;
pub mod telemetry;

pub use ai::*;
pub use archive::*;
pub use auth::*;
pub use bridge::*;
pub use colony::*;
pub use comms::*;
pub use journal_suites::*;
pub use squadron::*;
pub use telemetry::*;

#[cfg(test)]
mod command_url_tests {
    use super::*;

    #[test]
    fn ardent_stations_url_percent_encodes_special_characters() {
        let u = ardent_stations_url("BD+22 3878 #1 'Alpha'");
        assert_eq!(
            u,
            "https://api.ardent-insight.com/v2/system/name/BD+22%203878%20%231%20'Alpha'/stations"
        );
        // Ensure `+` in star designations and `#` fragments never break the URL path
        let parsed = url::Url::parse(&u).expect("valid encoded URL");
        let segs: Vec<&str> = parsed.path_segments().unwrap().collect();
        assert_eq!(segs.last().copied(), Some("stations"));
        assert!(parsed.fragment().is_none());
    }
}



#[cfg(test)]
mod plan54_e2ee_sync_tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn plan54_b3_failed_key_fetch_returns_unavailable_and_does_not_mint() {
        let conn = Connection::open_in_memory().unwrap();
        db::initialize_schema_and_seed(&conn).unwrap();

        let err = merge_fetched_channel_keys_before_mint(
            &conn,
            Err("fetch channel key envelopes failed (HTTP 503)".to_string()),
            None,
        )
        .expect_err("failed remote fetch must return error before minting");

        assert!(
            err.to_ascii_lowercase()
                .contains("channel keys unavailable, retry when online"),
            "unexpected error message: {err}"
        );
        assert_eq!(
            db::get_latest_channel_key_epoch(&conn),
            0,
            "failed key fetch must not mint any local channel key epoch"
        );
    }
}
