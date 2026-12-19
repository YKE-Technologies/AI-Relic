use crate::db::SystemBody;
use serde::Serialize;
use std::collections::HashMap;
use std::f64::consts::TAU;
use std::ops::{Add, Sub};

pub const SPEED_OF_LIGHT_MPS: f64 = 299_792_458.0;
pub const AU_METERS: f64 = 149_597_870_700.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Vec3 {
    pub const ZERO: Vec3 = Vec3 {
        x: 0.0,
        y: 0.0,
        z: 0.0,
    };

    pub fn length(self) -> f64 {
        (self.x * self.x + self.y * self.y + self.z * self.z).sqrt()
    }

    pub fn distance(self, other: Vec3) -> f64 {
        (self - other).length()
    }
}

impl Add for Vec3 {
    type Output = Vec3;

    fn add(self, other: Vec3) -> Vec3 {
        Vec3 {
            x: self.x + other.x,
            y: self.y + other.y,
            z: self.z + other.z,
        }
    }
}

impl Sub for Vec3 {
    type Output = Vec3;

    fn sub(self, other: Vec3) -> Vec3 {
        Vec3 {
            x: self.x - other.x,
            y: self.y - other.y,
            z: self.z - other.z,
        }
    }
}

/// Solves Kepler's equation M = E - e * sin(E) for eccentric anomaly E in radians
/// using Newton-Raphson iteration in f64 precision.
pub fn solve_eccentric_anomaly(mean_anomaly_rad: f64, eccentricity: f64) -> f64 {
    let m = mean_anomaly_rad.rem_euclid(TAU);
    if eccentricity <= 1e-12 {
        return m;
    }
    let mut e_anom = if eccentricity < 0.8 {
        m + eccentricity * m.sin()
    } else {
        std::f64::consts::PI
    };

    for _ in 0..16 {
        let f = e_anom - eccentricity * e_anom.sin() - m;
        let fp = 1.0 - eccentricity * e_anom.cos();
        let delta = f / fp;
        e_anom -= delta;
        if delta.abs() < 1e-13 {
            break;
        }
    }
    e_anom
}

/// Computes a body's local 3D Cartesian offset (in meters, Y-up right-handed engine space)
/// relative to its immediate parent at UTC timestamp `epoch_utc_s`.
///
/// Uses the empirically calibrated Elite Dangerous sign convention:
/// argument of latitude u = periapsis - true_anomaly (clockwise progression in orbital plane),
/// mapped to Y-up via (X = orbital_x, Y = orbital_z_out_of_plane, Z = -orbital_y).
pub fn local_position_at_epoch(body: &SystemBody, epoch_utc_s: f64) -> Vec3 {
    let (Some(a), Some(period_s)) = (body.semi_major_axis_m, body.orbital_period_s) else {
        return Vec3::ZERO;
    };
    if a <= 0.0 || period_s.abs() <= 1e-9 {
        return Vec3::ZERO;
    }

    let dt = epoch_utc_s - (body.epoch_utc as f64);
    let mean_anomaly = body.mean_anomaly_rad + (TAU / period_s) * dt;
    let ecc = body.eccentricity.clamp(0.0, 0.999999);
    let e_anom = solve_eccentric_anomaly(mean_anomaly, ecc);

    let r = a * (1.0 - ecc * e_anom.cos());
    let half_e = 0.5 * e_anom;
    let true_anomaly = 2.0
        * ((1.0 + ecc).sqrt() * half_e.sin()).atan2((1.0 - ecc).sqrt() * half_e.cos());

    let o = body.ascending_node_rad;
    let inc = body.inclination_rad;
    let u = body.periapsis_rad - true_anomaly;

    let (so, co) = o.sin_cos();
    let (si, ci) = inc.sin_cos();
    let (su, cu) = u.sin_cos();

    // Standard perifocal -> ecliptic (Z-up)
    let x_ecl = r * (co * cu - so * su * ci);
    let y_ecl = r * (so * cu + co * su * ci);
    let z_ecl = r * (su * si);

    // Map to Y-up Three.js / WebGL coordinates (preserves all Euclidean distances identically)
    Vec3 {
        x: x_ecl,
        y: z_ecl,
        z: -y_ecl,
    }
}

/// Propagates all bodies in the system tree to world coordinates (meters, relative to root Null 0)
/// at the specified UTC Unix timestamp in seconds.
pub fn propagate_system_at_epoch(bodies: &[SystemBody], epoch_utc_s: f64) -> HashMap<i64, Vec3> {
    let by_id: HashMap<i64, &SystemBody> = bodies.iter().map(|b| (b.body_id, b)).collect();
    let mut cache: HashMap<i64, Vec3> = HashMap::with_capacity(bodies.len() + 1);
    cache.insert(0, Vec3::ZERO);

    fn resolve(
        id: i64,
        epoch_utc_s: f64,
        by_id: &HashMap<i64, &SystemBody>,
        cache: &mut HashMap<i64, Vec3>,
        depth: u8,
    ) -> Vec3 {
        if let Some(&pos) = cache.get(&id) {
            return pos;
        }
        if depth > 16 {
            return Vec3::ZERO;
        }
        let Some(&body) = by_id.get(&id) else {
            return Vec3::ZERO;
        };
        let parent_pos = if body.parent_id == 0 || body.parent_id == id {
            Vec3::ZERO
        } else {
            resolve(body.parent_id, epoch_utc_s, by_id, cache, depth + 1)
        };
        let local = local_position_at_epoch(body, epoch_utc_s);
        let world = parent_pos + local;
        cache.insert(id, world);
        world
    }

    for b in bodies {
        resolve(b.body_id, epoch_utc_s, &by_id, &mut cache, 0);
    }
    cache
}

/// Computes camera-relative f32 position from f64 world coordinates (Floating Origin),
/// avoiding GPU float32 precision collapse at large system distances (up to 9e12 m).
pub fn floating_origin_f32(world_m: Vec3, camera_world_m: Vec3, meters_per_unit: f64) -> [f32; 3] {
    let rel = world_m - camera_world_m;
    [
        (rel.x / meters_per_unit) as f32,
        (rel.y / meters_per_unit) as f32,
        (rel.z / meters_per_unit) as f32,
    ]
}

/// Converts a Kelvin blackbody temperature (1,000 K to 40,000 K) to normalized sRGB [0..1].
pub fn kelvin_to_rgb(kelvin: f64) -> [f64; 3] {
    let temp = kelvin.clamp(1000.0, 40_000.0) / 100.0;

    let r = if temp <= 66.0 {
        255.0
    } else {
        329.698_727_446 * (temp - 60.0).powf(-0.133_204_759_2)
    };

    let g = if temp <= 66.0 {
        99.470_802_586_1 * temp.ln() - 161.119_568_166_1
    } else {
        288.122_169_528_3 * (temp - 60.0).powf(-0.075_514_849_2)
    };

    let b = if temp >= 66.0 {
        255.0
    } else if temp <= 19.0 {
        0.0
    } else {
        138.517_731_223_1 * (temp - 10.0).ln() - 305.044_792_730_7
    };

    [
        (r.clamp(0.0, 255.0)) / 255.0,
        (g.clamp(0.0, 255.0)) / 255.0,
        (b.clamp(0.0, 255.0)) / 255.0,
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{initialize_schema_and_seed, load_system_snapshot};
    use rusqlite::Connection;

    fn load_seeded_bodies() -> Vec<SystemBody> {
        let conn = Connection::open_in_memory().expect("sqlite mem");
        initialize_schema_and_seed(&conn).expect("seed");
        load_system_snapshot(&conn, None).expect("snapshot").bodies
    }

    #[test]
    fn newton_raphson_converges_across_eccentricities() {
        for ecc_idx in 0..=20 {
            let e = (ecc_idx as f64) * 0.01;
            for deg in (0..360).step_by(15) {
                let m = (deg as f64).to_radians();
                let ea = solve_eccentric_anomaly(m, e);
                let residual = (ea - e * ea.sin() - m.rem_euclid(TAU)).abs();
                assert!(
                    residual < 1e-12,
                    "Kepler residual {residual} exceeded 1e-12 for e={e}, M={deg} deg"
                );
            }
        }
    }

    #[test]
    fn reproduces_hip_88323_measured_distances_and_periodicity() {
        let bodies = load_seeded_bodies();

        // Single-hop Star A planets must reproduce measured DistanceFromArrivalLS to < 0.002 LS
        for body_id in [5_i64, 6, 8, 12, 14, 15] {
            let b = bodies.iter().find(|x| x.body_id == body_id).unwrap();
            let positions = propagate_system_at_epoch(&bodies, b.epoch_utc as f64);
            let p_a = positions[&1];
            let p_b = positions[&body_id];
            let calc_ls = p_b.distance(p_a) / SPEED_OF_LIGHT_MPS;
            let meas_ls = b.distance_to_arrival_ls.unwrap();
            let err_ls = (calc_ls - meas_ls).abs();
            assert!(
                err_ls < 0.002,
                "{}: calc={calc_ls:.6} LS vs meas={meas_ls:.6} LS (err={err_ls:.6})",
                b.name
            );
        }

        // Distant Cluster BC stars (B, C) and BC 1 reproduce within tight tolerance (< 0.2%)
        for body_id in [3_i64, 4, 46] {
            let b = bodies.iter().find(|x| x.body_id == body_id).unwrap();
            let positions = propagate_system_at_epoch(&bodies, b.epoch_utc as f64);
            let calc_ls = positions[&body_id].distance(positions[&1]) / SPEED_OF_LIGHT_MPS;
            let meas_ls = b.distance_to_arrival_ls.unwrap();
            let rel_err = (calc_ls - meas_ls).abs() / meas_ls;
            assert!(
                rel_err < 0.002,
                "{}: rel_err={rel_err:.6} (calc={calc_ls:.2}, meas={meas_ls:.2})",
                b.name
            );
        }

        // Periodicity check: advancing epoch by exactly 1 orbital period returns body to identical local offset
        for b in &bodies {
            if let Some(period_s) = b.orbital_period_s {
                let t0 = b.epoch_utc as f64;
                let p0 = local_position_at_epoch(b, t0);
                let p1 = local_position_at_epoch(b, t0 + period_s);
                let drift_m = p0.distance(p1);
                assert!(
                    drift_m < 1e-2,
                    "{} drifted by {drift_m} m after 1 orbital period",
                    b.name
                );
            }
        }
    }

    #[test]
    fn floating_origin_preserves_sub_centimeter_precision_at_system_edge() {
        // 9.0e12 m (~30,000 LS, BC 2 e apoapsis) with a Commander 1.8 m away from camera
        let camera = Vec3 {
            x: 8_999_999_998_120.5,
            y: -412_345_678_901.25,
            z: 1_234_567_890_123.75,
        };
        let target = Vec3 {
            x: camera.x + 1.8,
            y: camera.y + 0.45,
            z: camera.z - 2.25,
        };

        // Raw f32 subtraction fails catastrophically at 9e12 m (~1,048 km ULP!)
        let raw_dx = (target.x as f32) - (camera.x as f32);
        assert_eq!(raw_dx, 0.0, "Expected raw f32 to collapse 1.8m offset to 0 at 9e12m");

        // Floating origin preserves ~2 mm f64 ULP accuracy (< 0.01 m Gate 1 requirement)
        let rel_f32 = floating_origin_f32(target, camera, 1.0);
        assert!((rel_f32[0] as f64 - 1.8).abs() < 0.002);
        assert!((rel_f32[1] as f64 - 0.45).abs() < 0.002);
        assert!((rel_f32[2] as f64 - (-2.25)).abs() < 0.002);
    }

    #[test]
    fn blackbody_temperature_matches_hip_88323_stellar_classes() {
        // M-class red dwarf (~2,800 K): red-dominant
        let m_star = kelvin_to_rgb(2800.0);
        assert!(m_star[0] > m_star[1] && m_star[1] > m_star[2]);

        // F-class white star (~6,700 K): balanced high luminance
        let f_star = kelvin_to_rgb(6700.0);
        assert!(f_star[0] > 0.9 && f_star[1] > 0.9 && f_star[2] > 0.9);

        // Fusion plasma (11,400 K): blue-dominant
        let fusion = kelvin_to_rgb(11400.0);
        assert!(fusion[2] > fusion[1] && fusion[1] > fusion[0]);
    }

    #[test]
    fn matches_shared_typescript_golden_orbital_vectors() {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct GoldenVec {
            body_id: i64,
            x: f64,
            y: f64,
            z: f64,
        }
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct GoldenFile {
            epoch_utc_s: f64,
            vectors: Vec<GoldenVec>,
        }

        let raw = include_str!("../../../data/orbital_golden_vectors.json");
        let golden: GoldenFile = serde_json::from_str(raw).expect("golden json");
        let bodies = load_seeded_bodies();
        let world = propagate_system_at_epoch(&bodies, golden.epoch_utc_s);

        for g in golden.vectors {
            let p = world[&g.body_id];
            let drift = p.distance(Vec3 { x: g.x, y: g.y, z: g.z });
            assert!(
                drift < 1e-2,
                "Rust/TS parity drift on body {} was {drift} m",
                g.body_id
            );
        }
    }
}
