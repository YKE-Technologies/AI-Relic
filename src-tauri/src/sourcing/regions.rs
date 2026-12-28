use crate::db::{self, ColonyRegion, ManagedSystem};
use chrono::Utc;
use rusqlite::Connection;
use std::collections::{HashMap, HashSet, VecDeque};

const HIP_88323_ADDRESS: i64 = 560182888811;
const HIP_88323_POS: [f64; 3] = [-253.4375, 138.15625, 47.375];

const REGION_PALETTE: &[&str] = &[
    "#3B9EFF", // Fusion Blue (Home Frontier)
    "#4FB39A", // Survey Emerald (Heartland)
    "#D99B38", // Cockpit Amber
    "#F04E5E", // Thermal Crimson
    "#6CC6FF", // Ice Cyan
    "#E879F9", // Nebula Orchid
    "#38BDF8", // Sky Telemetry
    "#F59E0B", // Solar Gold
];
const ENCLAVE_COLOR: &str = "#A78BFA";

pub fn dist_ly(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

fn slugify_region(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "sector".to_string()
    } else {
        trimmed
    }
}

/// Picks a clean human-readable operational theatre name from a spatial cluster's anchor systems.
fn auto_region_name(cluster: &[&ManagedSystem], has_home: bool, center_dist_home: f64) -> (String, String, String) {
    if has_home {
        return (
            "hip-88323-frontier".to_string(),
            "HIP 88323 Frontier".to_string(),
            "HIP 88323".to_string(),
        );
    }
    // Prefer a memorable named/HIP/HR anchor over procedural `Col 285 Sector ...` when close in pop,
    // otherwise use the highest-population anchor system in the cluster.
    let mut sorted = cluster.to_vec();
    sorted.sort_by(|a, b| b.population.cmp(&a.population).then_with(|| a.name.cmp(&b.name)));
    let top = sorted[0];
    let named_anchor = sorted.iter().find(|s| {
        let lower = s.name.to_ascii_lowercase();
        !lower.starts_with("col 285 sector ")
            && !lower.starts_with("col 359 sector ")
            && !lower.starts_with("synuefe ")
            && !lower.starts_with("wredguia ")
    });

    let anchor_name = named_anchor
        .map(|s| s.name.clone())
        .unwrap_or_else(|| top.name.clone());

    let display_name = if cluster.len() >= 35 && center_dist_home >= 140.0 {
        format!("YTEC Heartland ({anchor_name})")
    } else if anchor_name.starts_with("Col 359 Sector") {
        "Col 359 Bridge".to_string()
    } else if anchor_name.starts_with("Col 285 Sector") {
        let parts: Vec<&str> = anchor_name.split_whitespace().collect();
        let code = parts.get(3).copied().unwrap_or("Sector");
        format!("Col 285 · {code} Pocket")
    } else {
        format!("{anchor_name} Sector")
    };

    let id = format!("reg-{}", slugify_region(&anchor_name));
    (id, display_name, anchor_name)
}

/// Clusters all registered `managed_systems` into organic 3D spatial regions using
/// `link_radius_ly` (default `15.0 LY`, matching Elite Dangerous Trailblazers colonisation range).
///
/// Clusters of 3+ systems (or containing Primary Home HIP 88323) become named operational regions;
/// isolated 1-2 system distant outposts group cleanly under `outlying-enclaves`.
/// Any region marked `is_custom = true` keeps its Architect-customized name, color, and description.
pub fn assign_spatial_regions(conn: &Connection, link_radius_ly: f64) -> Result<Vec<ColonyRegion>, String> {
    let systems = db::list_managed_systems(conn)?;
    if systems.is_empty() {
        return Ok(Vec::new());
    }

    let existing_regions: HashMap<String, ColonyRegion> = db::list_colony_regions(conn)?
        .into_iter()
        .map(|r| (r.id.clone(), r))
        .collect();

    // Connected components in 3D galactic space (<= link_radius_ly)
    let n = systems.len();
    let mut visited = vec![false; n];
    let mut components: Vec<Vec<usize>> = Vec::new();
    for i in 0..n {
        if visited[i] {
            continue;
        }
        let mut comp = Vec::new();
        let mut q = VecDeque::new();
        visited[i] = true;
        q.push_back(i);
        while let Some(cur) = q.pop_front() {
            comp.push(cur);
            for j in 0..n {
                if !visited[j] && dist_ly(systems[cur].star_pos_ly, systems[j].star_pos_ly) <= link_radius_ly {
                    visited[j] = true;
                    q.push_back(j);
                }
            }
        }
        components.push(comp);
    }

    let mut major_clusters: Vec<Vec<&ManagedSystem>> = Vec::new();
    let mut enclave_systems: Vec<&ManagedSystem> = Vec::new();

    for comp in &components {
        let members: Vec<&ManagedSystem> = comp.iter().map(|&idx| &systems[idx]).collect();
        let has_home = members.iter().any(|s| s.is_home || s.system_address == HIP_88323_ADDRESS);
        if has_home || members.len() >= 3 {
            major_clusters.push(members);
        } else {
            enclave_systems.extend(members);
        }
    }

    // Sort: Home Frontier first, then largest clusters descending
    major_clusters.sort_by(|a, b| {
        let a_home = a.iter().any(|s| s.is_home || s.system_address == HIP_88323_ADDRESS);
        let b_home = b.iter().any(|s| s.is_home || s.system_address == HIP_88323_ADDRESS);
        b_home
            .cmp(&a_home)
            .then_with(|| b.len().cmp(&a.len()))
            .then_with(|| {
                let pa: i64 = a.iter().map(|s| s.population).sum();
                let pb: i64 = b.iter().map(|s| s.population).sum();
                pb.cmp(&pa)
            })
    });

    let now = Utc::now().to_rfc3339();
    let mut active_region_ids: HashSet<String> = HashSet::new();

    for (idx, cluster) in major_clusters.iter().enumerate() {
        let has_home = cluster.iter().any(|s| s.is_home || s.system_address == HIP_88323_ADDRESS);
        let len_f = cluster.len().max(1) as f64;
        let center = [
            cluster.iter().map(|s| s.star_pos_ly[0]).sum::<f64>() / len_f,
            cluster.iter().map(|s| s.star_pos_ly[1]).sum::<f64>() / len_f,
            cluster.iter().map(|s| s.star_pos_ly[2]).sum::<f64>() / len_f,
        ];
        let center_dist = dist_ly(center, HIP_88323_POS);
        let (auto_reg_id, auto_name, anchor) = auto_region_name(cluster, has_home, center_dist);

        // Preserve majority Architect-customized region ID even if a higher-population anchor joins
        let custom_region_from_members: Option<&ColonyRegion> = if has_home {
            existing_regions.get(&auto_reg_id).filter(|r| r.is_custom)
        } else {
            let mut votes: HashMap<&str, usize> = HashMap::new();
            for s in cluster {
                if let Some(rid) = s.region_id.as_deref() {
                    if existing_regions
                        .get(rid)
                        .map(|r| r.is_custom)
                        .unwrap_or(false)
                        && !active_region_ids.contains(rid)
                    {
                        *votes.entry(rid).or_insert(0) += 1;
                    }
                }
            }
            votes
                .into_iter()
                .max_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.cmp(a.0)))
                .and_then(|(rid, _)| existing_regions.get(rid))
                .or_else(|| existing_regions.get(&auto_reg_id).filter(|r| r.is_custom))
        };

        let reg_id = custom_region_from_members
            .map(|c| c.id.clone())
            .unwrap_or(auto_reg_id);
        let custom = custom_region_from_members;
        let name = custom
            .map(|c| c.name.clone())
            .unwrap_or(auto_name);
        let color_hex = custom
            .map(|c| c.color_hex.clone())
            .unwrap_or_else(|| REGION_PALETTE[idx % REGION_PALETTE.len()].to_string());
        let description = custom
            .map(|c| c.description.clone())
            .unwrap_or_else(|| {
                if has_home {
                    "Primary YKE Technologies Trailblazers colony theatre anchored on HIP 88323.".to_string()
                } else {
                    format!(
                        "{}-system spatial cluster linked within {:.0} LY jumps (~{:.0} LY from HIP 88323).",
                        cluster.len(),
                        link_radius_ly,
                        center_dist
                    )
                }
            });

        let reg = ColonyRegion {
            id: reg_id.clone(),
            name,
            color_hex,
            anchor_system_name: anchor,
            description,
            is_custom: custom.is_some(),
            sort_order: idx as i64,
            system_count: cluster.len() as i64,
            hydrated_count: cluster.iter().filter(|s| s.hydrated).count() as i64,
            total_population: cluster.iter().map(|s| s.population).sum(),
            center_ly: center,
            dist_from_home_ly: center_dist,
            updated_at: now.clone(),
        };
        db::upsert_colony_region(conn, &reg)?;
        active_region_ids.insert(reg_id.clone());

        for sys in cluster {
            db::assign_managed_system_region(conn, sys.system_address, &reg_id)?;
        }
    }

    if !enclave_systems.is_empty() {
        let reg_id = "outlying-enclaves".to_string();
        let len_f = enclave_systems.len().max(1) as f64;
        let center = [
            enclave_systems.iter().map(|s| s.star_pos_ly[0]).sum::<f64>() / len_f,
            enclave_systems.iter().map(|s| s.star_pos_ly[1]).sum::<f64>() / len_f,
            enclave_systems.iter().map(|s| s.star_pos_ly[2]).sum::<f64>() / len_f,
        ];
        let center_dist = dist_ly(center, HIP_88323_POS);
        let custom = existing_regions.get(&reg_id).filter(|r| r.is_custom);
        let reg = ColonyRegion {
            id: reg_id.clone(),
            name: custom
                .map(|c| c.name.clone())
                .unwrap_or_else(|| "Outlying Enclaves".to_string()),
            color_hex: custom
                .map(|c| c.color_hex.clone())
                .unwrap_or_else(|| ENCLAVE_COLOR.to_string()),
            anchor_system_name: enclave_systems
                .iter()
                .max_by_key(|s| s.population)
                .map(|s| s.name.clone())
                .unwrap_or_default(),
            description: custom
                .map(|c| c.description.clone())
                .unwrap_or_else(|| {
                    format!(
                        "{} isolated frontier outposts beyond {:.0} LY jump links from major clusters.",
                        enclave_systems.len(),
                        link_radius_ly
                    )
                }),
            is_custom: custom.is_some(),
            sort_order: 99,
            system_count: enclave_systems.len() as i64,
            hydrated_count: enclave_systems.iter().filter(|s| s.hydrated).count() as i64,
            total_population: enclave_systems.iter().map(|s| s.population).sum(),
            center_ly: center,
            dist_from_home_ly: center_dist,
            updated_at: now.clone(),
        };
        db::upsert_colony_region(conn, &reg)?;
        active_region_ids.insert(reg_id.clone());
        for sys in &enclave_systems {
            db::assign_managed_system_region(conn, sys.system_address, &reg_id)?;
        }
    }

    // Prune stale auto-generated regions that no longer own any systems
    for old in existing_regions.values() {
        if !old.is_custom && !active_region_ids.contains(&old.id) {
            let _ = db::delete_unused_colony_region(conn, &old.id);
        }
    }

    db::list_colony_regions(conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::initialize_schema_and_seed;

    fn mk_sys(addr: i64, name: &str, pos: [f64; 3], pop: i64, fac: &str) -> ManagedSystem {
        ManagedSystem {
            system_address: addr,
            name: name.to_string(),
            star_pos_ly: pos,
            overseen_faction: fac.to_string(),
            is_home: addr == HIP_88323_ADDRESS,
            body_count: 0,
            region_id: None,
            control_status: "controlled".to_string(),
            population: pop,
            primary_economy: "Industrial".to_string(),
            hydrated: false,
            adopted_at: "2026-12-27T12:00:00Z".to_string(),
        }
    }

    #[test]
    fn clusters_systems_into_15ly_regions_and_preserves_custom_names() {
        let conn = Connection::open_in_memory().unwrap();
        initialize_schema_and_seed(&conn).unwrap();

        // Add HIP 88536 (4.6 LY from HIP 88323) + another neighbor -> joins Home Frontier
        db::upsert_managed_system(&conn, &mk_sys(628902365547, "HIP 88536", [-258.0, 138.5, 46.6], 50_000, "Xenological Protection Agency")).unwrap();
        db::upsert_managed_system(&conn, &mk_sys(1001, "Col 285 Sector TS-U b18-0", [-244.2, 138.0, 37.9], 158_000, "YKE Technologies")).unwrap();

        // Add a 3-system Heartland cluster ~195 LY away (all within 10 LY of each other)
        db::upsert_managed_system(&conn, &mk_sys(2001, "74 Ursae Majoris", [-111.7, 233.7, -86.7], 275_000_000, "YKE Technologies")).unwrap();
        db::upsert_managed_system(&conn, &mk_sys(2002, "HIP 61411", [-109.9, 228.4, -81.6], 5_700_000, "YKE Technologies")).unwrap();
        db::upsert_managed_system(&conn, &mk_sys(2003, "Col 285 Sector JD-Q c6-9", [-98.3, 232.4, -85.0], 641_000_000, "YKE Technologies")).unwrap();

        // Add an isolated distant enclave ~298 LY away
        db::upsert_managed_system(&conn, &mk_sys(3001, "Col 285 Sector EC-R b6-0", [-127.5, 90.9, -218.1], 40_300_000, "YKE Technologies")).unwrap();

        let regions = assign_spatial_regions(&conn, 15.0).unwrap();
        assert_eq!(regions.len(), 3, "Expected Frontier + Heartland + Outlying Enclaves");
        assert_eq!(regions[0].id, "hip-88323-frontier");
        assert_eq!(regions[0].system_count, 3);
        assert!(regions[1].name.contains("74 Ursae Majoris"));
        assert_eq!(regions[1].system_count, 3);
        assert_eq!(regions[2].id, "outlying-enclaves");
        assert_eq!(regions[2].system_count, 1);

        // Customize Heartland name and re-run clustering: custom name & color must stick!
        db::update_colony_region_meta(
            &conn,
            &regions[1].id,
            "Ursa Major Core",
            "#F59E0B",
            "YTEC Old Bubble HQ",
        )
        .unwrap();
        let after = assign_spatial_regions(&conn, 15.0).unwrap();
        let custom = after.iter().find(|r| r.id == regions[1].id).unwrap();
        assert_eq!(custom.name, "Ursa Major Core");
        assert_eq!(custom.color_hex, "#F59E0B");
        assert!(custom.is_custom);

        // Add an even higher-population named system into the customized cluster:
        // custom region ID, name, and color must STILL be preserved instead of minting a new slug!
        db::upsert_managed_system(
            &conn,
            &mk_sys(2004, "Alioth Prime", [-112.0, 234.0, -86.0], 5_000_000_000, "YKE Technologies"),
        )
        .unwrap();
        let after_anchor_shift = assign_spatial_regions(&conn, 15.0).unwrap();
        let preserved = after_anchor_shift
            .iter()
            .find(|r| r.id == regions[1].id)
            .expect("custom region ID preserved across anchor shift");
        assert_eq!(preserved.name, "Ursa Major Core");
        assert_eq!(preserved.color_hex, "#F59E0B");
        assert_eq!(preserved.system_count, 4);
    }
}
