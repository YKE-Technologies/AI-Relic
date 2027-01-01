use crate::journal::models::{ActiveDepot, FleetCarrier, PilotState, SystemSignal};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConstructionPlanItem {
    pub id: String,
    pub layer: String,
    pub body_id: i64,
    pub slot_kind: String,
    pub slot_index: i64,
    pub facility_key: String,
    pub custom_name: Option<String>,
    pub status: String,
    pub priority: i64,
    pub notes: Option<String>,
    #[serde(default)]
    pub owner_user_id: Option<String>,
    pub updated_by: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RingInfo {
    pub name: String,
    pub ring_type: String,
    pub inner_radius_m: f64,
    pub outer_radius_m: f64,
    pub mass_mt: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompositionEntry {
    pub name: String,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialEntry {
    pub name: String,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SurfaceSignalEntry {
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RingHotspotEntry {
    pub ring_name: String,
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SurfacePoi {
    pub poi_key: String,
    pub body_id: i64,
    pub poi_name: String,
    pub category: String,
    pub latitude_deg: Option<f64>,
    pub longitude_deg: Option<f64>,
    pub first_seen_at: String,
    pub last_seen_at: String,
    pub sightings_count: i64,
    pub distinct_days: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LandingPads {
    pub large: i32,
    pub medium: i32,
    pub small: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationEconomyShare {
    pub name: String,
    pub proportion: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StationInfo {
    pub market_id: i64,
    #[serde(default)]
    pub body_id: Option<i64>,
    pub name: String,
    pub station_type: String,
    pub controlling_faction: Option<String>,
    pub primary_economy: Option<String>,
    #[serde(default)]
    pub economies: Vec<StationEconomyShare>,
    #[serde(default)]
    pub services: Vec<String>,
    pub distance_to_arrival_ls: Option<f64>,
    pub landing_pads: Option<LandingPads>,
    pub state: Option<String>,
    #[serde(default)]
    pub latitude_deg: Option<f64>,
    #[serde(default)]
    pub longitude_deg: Option<f64>,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FactionStateEntry {
    pub state: String,
    pub trend: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MinorFactionStatus {
    pub name: String,
    pub influence: f64,
    pub faction_state: String,
    pub government: String,
    pub allegiance: String,
    pub happiness: Option<String>,
    #[serde(default)]
    pub active_states: Vec<String>,
    #[serde(default)]
    pub pending_states: Vec<FactionStateEntry>,
    #[serde(default)]
    pub recovering_states: Vec<FactionStateEntry>,
    #[serde(default)]
    pub is_controlling: bool,
    #[serde(default)]
    pub squadron_faction: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictSide {
    pub name: String,
    pub stake: String,
    pub won_days: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemConflict {
    pub war_type: String,
    pub status: String,
    pub faction1: ConflictSide,
    pub faction2: ConflictSide,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemBgsSnapshot {
    pub recorded_at: String,
    pub day_key: String,
    pub population: i64,
    pub allegiance: String,
    pub government: String,
    pub security: String,
    pub economy: String,
    pub second_economy: Option<String>,
    pub controlling_faction: Option<String>,
    pub factions: Vec<MinorFactionStatus>,
    #[serde(default)]
    pub conflicts: Vec<SystemConflict>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemBody {
    pub body_id: i64,
    pub name: String,
    pub body_type: String,
    pub sub_type: Option<String>,
    pub parent_id: i64,
    pub parent_type: String,
    pub distance_to_arrival_ls: Option<f64>,
    pub radius_m: Option<f64>,
    pub mass: Option<f64>,
    pub mass_unit: Option<String>,
    pub surface_temp_k: Option<f64>,
    pub gravity_g: Option<f64>,
    pub landable: bool,
    pub atmosphere_type: Option<String>,
    pub volcanism_type: Option<String>,
    pub semi_major_axis_m: Option<f64>,
    pub eccentricity: f64,
    pub inclination_rad: f64,
    pub periapsis_rad: f64,
    pub ascending_node_rad: f64,
    pub mean_anomaly_rad: f64,
    pub orbital_period_s: Option<f64>,
    pub rotation_period_s: Option<f64>,
    pub axial_tilt_rad: Option<f64>,
    pub epoch_utc: i64,
    pub rings: Vec<RingInfo>,
    #[serde(default)]
    pub composition: Vec<CompositionEntry>,
    #[serde(default)]
    pub materials: Vec<MaterialEntry>,
    #[serde(default)]
    pub surface_signals: Vec<SurfaceSignalEntry>,
    #[serde(default)]
    pub surface_genuses: Vec<String>,
    #[serde(default)]
    pub ring_hotspots: Vec<RingHotspotEntry>,
    pub orbital_slots: Option<i64>,
    pub surface_slots: Option<i64>,
    #[serde(default = "default_source")]
    pub source: String,
}

fn default_source() -> String {
    "baseline".to_string()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct BaselinePayload {
    pub(super) system_name: String,
    #[allow(dead_code)]
    pub(super) system_address: i64,
    pub(super) star_pos_ly: [f64; 3],
    pub(super) body_count: i64,
    pub(super) bodies: Vec<SystemBody>,
    pub(super) stations: Vec<StationInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HaulerClaimItem {
    pub claim_id: String,
    pub depot_market_id: i64,
    pub commodity_symbol: String,
    pub cmdr_name: String,
    #[serde(default)]
    pub owner_user_id: Option<String>,
    pub claimed_tons: i64,
    pub expires_at: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub user_id: String,
    pub auth_provider: String, // "local" | "discord_ytec"
    pub cmdr_name: String,
    pub handle: Option<String>,
    pub squadron_title: Option<String>,
    pub timezone: Option<String>,
    pub bio: String,
    pub avatar_data_url: Option<String>,
    pub encryption_pubkey: Option<String>,
    pub discord_handle: Option<String>,
    pub role: String, // "architect" | "hauler" | "pending"
    pub approved: bool,
    pub ship_cargo_capacity: i64,
    pub default_pad_size: String, // "L" | "M"
    pub default_sourcing_ly: i64,
    pub home_carrier_market_id: Option<i64>,
    pub pinned_commodities: Vec<String>,
    pub total_delivered_tons: i64,
    pub updated_at: String,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfilePatch {
    pub cmdr_name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub handle: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub squadron_title: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub timezone: Option<Option<String>>,
    pub bio: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub avatar_data_url: Option<Option<String>>,
    pub ship_cargo_capacity: Option<i64>,
    pub default_pad_size: Option<String>,
    pub default_sourcing_ly: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub home_carrier_market_id: Option<Option<i64>>,
    pub pinned_commodities: Option<Vec<String>>,
}

#[cfg(test)]
mod patch_tests {
    use super::*;

    #[test]
    fn user_profile_patch_distinguishes_null_from_omitted() {
        let patch: UserProfilePatch = serde_json::from_str(
            r#"{"handle": null, "avatarDataUrl": null, "homeCarrierMarketId": null}"#,
        )
        .expect("deserialize patch");
        assert_eq!(patch.handle, Some(None));
        assert_eq!(patch.avatar_data_url, Some(None));
        assert_eq!(patch.home_carrier_market_id, Some(None));
        assert_eq!(patch.squadron_title, None);
        assert_eq!(patch.timezone, None);

        let patch_set: UserProfilePatch = serde_json::from_str(
            r#"{"handle": "ytec_cmdr", "homeCarrierMarketId": 3715220224}"#,
        )
        .expect("deserialize set patch");
        assert_eq!(patch_set.handle, Some(Some("ytec_cmdr".to_string())));
        assert_eq!(patch_set.home_carrier_market_id, Some(Some(3715220224)));
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommsMessageRecord {
    pub id: String,
    pub room_id: String,
    pub room_kind: String,
    pub sender_id: String,
    pub sender_cmdr: String,
    pub sender_handle: Option<String>,
    pub recipient_id: Option<String>,
    pub body_text: Option<String>,
    pub ciphertext_b64: Option<String>,
    pub nonce_b64: Option<String>,
    pub sender_pubkey_b64: Option<String>,
    pub recipient_pubkey_b64: Option<String>,
    pub key_epoch: Option<i64>,
    pub attachment_json: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommsReactionRecord {
    pub message_id: String,
    pub user_id: String,
    pub cmdr_name: String,
    pub reaction_key: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SquadronChannelKeyRecord {
    pub epoch: i64,
    pub recipient_user_id: String,
    pub wrapped_key_b64: String,
    pub nonce_b64: String,
    pub sender_pubkey_b64: String,
    pub created_by: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColonyRegion {
    pub id: String,
    pub name: String,
    pub color_hex: String,
    pub anchor_system_name: String,
    pub description: String,
    pub is_custom: bool,
    pub sort_order: i64,
    pub system_count: i64,
    pub hydrated_count: i64,
    pub total_population: i64,
    pub center_ly: [f64; 3],
    pub dist_from_home_ly: f64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedSystem {
    pub system_address: i64,
    pub name: String,
    pub star_pos_ly: [f64; 3],
    pub overseen_faction: String,
    pub is_home: bool,
    pub body_count: i64,
    pub region_id: Option<String>,
    pub control_status: String,
    pub population: i64,
    pub primary_economy: String,
    pub hydrated: bool,
    pub adopted_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PilotActivityTotalsRow {
    pub user_id: String,
    pub window_key: String,
    pub cmdr_name: String,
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
    pub trade_bought_tons: i64,
    pub trade_sold_tons: i64,
    pub trade_realized_pnl_credits: i64,
    pub last_activity_at: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SquadronCollectiveTotals {
    pub window_key: String,
    pub pilot_count: usize,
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
    pub trade_bought_tons: i64,
    pub trade_sold_tons: i64,
    pub trade_realized_pnl_credits: i64,
    pub by_pilot: Vec<PilotActivityTotalsRow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub system_name: String,
    pub system_address: i64,
    pub star_pos_ly: [f64; 3],
    pub physical_body_count: i64,
    pub active_layer: String,
    pub ai_core_enabled: bool,
    pub local_only_mode: bool,
    pub db_location_label: String,
    pub managed_systems: Vec<ManagedSystem>,
    pub colony_regions: Vec<ColonyRegion>,
    pub bodies: Vec<SystemBody>,
    pub stations: Vec<StationInfo>,
    pub signals: Vec<SystemSignal>,
    pub surface_pois: Vec<SurfacePoi>,
    pub depots: Vec<ActiveDepot>,
    pub carriers: Vec<FleetCarrier>,
    pub plans: Vec<ConstructionPlanItem>,
    pub claims: Vec<HaulerClaimItem>,
    pub pilot: PilotState,
    pub active_profile: UserProfile,
    pub roster: Vec<UserProfile>,
    pub system_bgs: Option<SystemBgsSnapshot>,
    pub bgs_history: Vec<SystemBgsSnapshot>,
    pub public_assets_synced_at: Option<String>,
    /// Plan 39 F2: present only when set_active_system kept cached bodies after a failed import.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub import_warning: Option<String>,
    /// Plan 42: current plotted route (NavRoute.json + route events). None when no route is plotted.
    #[serde(default)]
    pub nav_route: Option<crate::journal::nav_route::NavRouteSnapshot>,
    /// Stage 2 Collective YTEC Database: aggregated cross-pilot activity totals across all approved members.
    #[serde(default)]
    pub squadron_totals: Option<SquadronCollectiveTotals>,
}
