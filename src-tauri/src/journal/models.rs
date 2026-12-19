use serde::{Deserialize, Serialize};

pub const HIP_88323_ADDRESS: i64 = 560_182_888_811;
pub const HIP_88323_NAME: &str = "HIP 88323";

/// Normalizes Elite Dangerous commodity token strings across all journal & sidecar formats:
///   "$aluminium_name;" -> "aluminium"
///   "$Titanium_name;"  -> "titanium"
///   "Steel"            -> "steel"
pub fn normalize_commodity_symbol(raw: &str) -> String {
    let mut s = raw.trim().to_ascii_lowercase();
    if let Some(stripped) = s.strip_prefix('$') {
        s = stripped.to_string();
    }
    if let Some(stripped) = s.strip_suffix(';') {
        s = stripped.to_string();
    }
    if let Some(stripped) = s.strip_suffix("_name") {
        s = stripped.to_string();
    }
    s
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DepotResource {
    pub symbol: String,
    pub name: String,
    pub required: i64,
    pub provided: i64,
    pub payment: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveDepot {
    pub market_id: i64,
    pub body_id: Option<i64>,
    pub plan_id: Option<String>,
    pub build_type: Option<String>,
    pub station_name: String,
    pub progress: f64,
    pub complete: bool,
    pub failed: bool,
    pub resources: Vec<DepotResource>,
    pub source_cmdr: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CargoItem {
    pub symbol: String,
    pub name: String,
    pub count: i64,
    pub stolen: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CarrierCargoItem {
    pub symbol: String,
    pub name: String,
    pub qty: i64,
    pub for_sale: i64,
    pub buy_order: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetCarrier {
    pub market_id: i64,
    pub callsign: String,
    pub name: Option<String>,
    pub carrier_type: String,
    pub owner_cmdr: Option<String>,
    pub current_system: Option<String>,
    pub parked_body_id: Option<i64>,
    pub tritium: Option<i64>,
    pub total_capacity: Option<i64>,
    pub cargo_used: Option<i64>,
    pub free_space: Option<i64>,
    pub cargo: Vec<CarrierCargoItem>,
    pub source: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSignal {
    pub signal_key: String,
    #[serde(default)]
    pub body_id: Option<i64>,
    pub signal_name: String,
    pub signal_type: Option<String>,
    pub is_station: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PilotState {
    pub cmdr_name: Option<String>,
    pub ship_type: Option<String>,
    pub ship_name: Option<String>,
    pub ship_ident: Option<String>,
    pub current_system: Option<String>,
    pub current_system_address: Option<i64>,
    pub current_body_id: Option<i64>,
    pub current_body_name: Option<String>,
    pub docked: bool,
    pub docked_station: Option<String>,
    pub docked_market_id: Option<i64>,
    pub cargo_count: i64,
    pub cargo: Vec<CargoItem>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalStatus {
    pub watching: bool,
    pub directory_exists: bool,
    pub journal_path_label: String,
    pub files_tracked: usize,
    pub last_event_at: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Default, Clone)]
pub struct IngestReport {
    pub lines_processed: usize,
    pub journal_changed: bool,
    pub depot_changed: bool,
    pub carrier_changed: bool,
    pub body_changed: bool,
}
