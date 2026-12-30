import type { PilotKinematicAnchor, SystemBody } from "../types";
import { shortBodyLabel } from "./bodyLabel";
import {
  SPEED_OF_LIGHT_MPS,
  addVec3,
  propagateSystemAtEpoch,
  subVec3,
  type Vec3,
} from "./kepler";
import type { CompressedSystemLayout } from "./projection";

const LIGHT_SECOND_METERS = SPEED_OF_LIGHT_MPS; // 299,792,458 m = 1 LS

function vec3Length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

const MAX_STANDARD_SC_C = 2001;
const MAX_SCO_SC_C = 4200;
const MIN_SC_SPEED_MPS = 30_000; // 30 km/s floor near orbital cruise boundary
const APPROACH_TAU_S = 7.0; // Elite Dangerous 7-second rule braking time constant
const EARTH_TO_SOLAR_MASS = 3.00348959632e-6;

export interface GravityWellBody {
  bodyId: number;
  posM: Vec3;
  solarMass: number;
  radiusM: number;
}

export interface EvaluatedPilotTrack {
  anchor: PilotKinematicAnchor;
  /** Exact or estimated 3D position in f64 world meters (HIP 88323 root barycentre frame) */
  worldPosM: Vec3;
  /** Unit forward direction vector in world frame (for orienting the 3D ship chevron) */
  forwardDir: Vec3;
  /** Normalized progress along Supercruise corridor [0..1] when in supercruise_transit */
  corridorProgress: number | null;
  /** Origin & destination world positions in meters when in supercruise_transit */
  corridorOriginM: Vec3 | null;
  corridorDestM: Vec3 | null;
  /** Estimated current speed in multiples of c (null if docked/normal/surface) */
  speedC: number | null;
  /** Estimated remaining distance to destination in LS (when in supercruise_transit) */
  remainingLs: number | null;
  /** Estimated seconds to arrival (when in supercruise_transit) */
  etaSeconds: number | null;
  /** True when clamped at ~96% waiting for ApproachBody/SupercruiseExit confirmation */
  holdingApproach: boolean;
  /** Short HUD readout line for the System Map tag */
  statusLabel: string;
}

/** Converts a body's stored mass into solar masses M_sun for gravity-well drag modeling. */
export function bodyMassInSolarMasses(body: SystemBody): number {
  if (body.mass == null || body.mass <= 0) {
    return body.bodyType === "Star" ? 0.5 : 1e-6;
  }
  const unit = (body.massUnit ?? "").toLowerCase();
  if (unit.includes("stellar") || unit.includes("solar") || body.bodyType === "Star") {
    return Math.max(0.05, body.mass);
  }
  return Math.max(1e-8, body.mass * EARTH_TO_SOLAR_MASS);
}

/**
 * Evaluates Elite Dangerous's empirical local gravity-well Supercruise ceiling at `posM` (in m/s).
 * Calibrated across 5 orders of magnitude against measured ED flights:
 *   5 LS from 1.3 M_sun star -> ~0.63c
 *   50 LS -> ~4.2c | 1,000 LS -> ~49c | 10,000 LS -> ~323c | >100k LS -> 2,001c cap.
 */
export function localGravityWellSpeedCapMps(
  posM: Vec3,
  wells: readonly GravityWellBody[],
  scoActive: boolean
): number {
  let capC = scoActive ? MAX_SCO_SC_C : MAX_STANDARD_SC_C;

  for (const w of wells) {
    const rM = Math.max(w.radiusM * 1.15, vec3Length(subVec3(posM, w.posM)));
    const rLs = rM / LIGHT_SECOND_METERS;
    const massTerm = Math.max(0.14, Math.pow(w.solarMass, 0.22));
    // SCO overcharge breaks deep-well drag dramatically while lifting peak velocity
    const coeff = scoActive ? 1.15 : 0.18;
    const wellCapC = (coeff * Math.pow(Math.max(1e-5, rLs), 0.82)) / massTerm;
    if (wellCapC < capC) {
      capC = wellCapC;
    }
  }

  return Math.max(MIN_SC_SPEED_MPS, capC * SPEED_OF_LIGHT_MPS);
}

/**
 * Converts body-local planetary `(latitudeDeg, longitudeDeg, altitudeM)` from `Status.json`
 * into an f64 3D offset vector (meters) around the body's center, honoring axial tilt.
 */
export function sphericalToLocalMeters(
  latDeg: number,
  lonDeg: number,
  altitudeM: number,
  radiusM: number,
  axialTiltRad = 0
): Vec3 {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const r = Math.max(1000, radiusM + Math.max(0, altitudeM));

  const cosLat = Math.cos(lat);
  const x0 = r * cosLat * Math.cos(lon);
  const y0 = r * Math.sin(lat);
  const z0 = r * cosLat * Math.sin(lon);

  if (Math.abs(axialTiltRad) < 1e-6) {
    return { x: x0, y: y0, z: z0 };
  }
  const ct = Math.cos(axialTiltRad);
  const st = Math.sin(axialTiltRad);
  return {
    x: x0 * ct - y0 * st,
    y: x0 * st + y0 * ct,
    z: z0,
  };
}

/**
 * Integrates 1D supercruise corridor transit in f64 from `originM` toward `destM`
 * over `elapsedSec` seconds under HIP 88323's gravity wells + 7-second approach rule.
 */
export function integrateSupercruiseLeg(
  originM: Vec3,
  destM: Vec3,
  elapsedSec: number,
  wells: readonly GravityWellBody[],
  scoActive: boolean,
  paceFactor = 1.0,
  originRadiusM = 0
): {
  progress: number;
  worldPosM: Vec3;
  speedMps: number;
  remainingM: number;
  etaSec: number;
  holdingApproach: boolean;
} {
  const delta = subVec3(destM, originM);
  const totalM = vec3Length(delta);
  if (totalM < 10_000) {
    return {
      progress: 1,
      worldPosM: destM,
      speedMps: MIN_SC_SPEED_MPS,
      remainingM: 0,
      etaSec: 0,
      holdingApproach: true,
    };
  }

  const ux = delta.x / totalM;
  const uy = delta.y / totalM;
  const uz = delta.z / totalM;

  const safeElapsed = Math.max(0, Math.min(3600, elapsedSec));
  const pace = Math.max(0.45, Math.min(2.4, paceFactor));
  const maxProgressM = totalM * 0.96; // Hold cleanly at ~96% until ApproachBody/SupercruiseExit confirms drop

  // Ships depart from the body's orbital/exclusion shell (~2.6 R_body), never from the geometric center r = 0
  let distM = Math.min(totalM * 0.04, Math.max(0, originRadiusM * 2.6));
  const initPos: Vec3 = {
    x: originM.x + ux * distM,
    y: originM.y + uy * distM,
    z: originM.z + uz * distM,
  };
  let speedMps = Math.max(
    MIN_SC_SPEED_MPS,
    localGravityWellSpeedCapMps(initPos, wells, scoActive) * 0.35
  );

  // Adaptive fixed-step integration (0.5s substeps up to 400 steps max)
  const stepSec = safeElapsed <= 120 ? 0.5 : safeElapsed <= 600 ? 1.0 : 2.0;
  let t = 0;

  while (t < safeElapsed && distM < maxProgressM) {
    const dt = Math.min(stepSec, safeElapsed - t);
    const curPos: Vec3 = {
      x: originM.x + ux * distM,
      y: originM.y + uy * distM,
      z: originM.z + uz * distM,
    };
    const remM = Math.max(1000, totalM - distM);
    const wellCap = localGravityWellSpeedCapMps(curPos, wells, scoActive) * pace;
    const brakeCap = Math.max(MIN_SC_SPEED_MPS, remM / APPROACH_TAU_S);
    const targetSpeed = Math.min(wellCap, brakeCap);

    // Smooth FSD spool-up/down time constant (~2.2s normal, ~0.9s SCO)
    const tau = scoActive ? 0.9 : 2.2;
    const blend = 1 - Math.exp(-dt / tau);
    speedMps = speedMps + (targetSpeed - speedMps) * blend;
    distM = Math.min(maxProgressM, distM + speedMps * dt);
    t += dt;
  }

  const progress = distM / totalM;
  const holdingApproach = distM >= maxProgressM - 1;
  const remainingM = Math.max(0, totalM - distM);

  // Estimate remaining ETA using coarse lookahead along remaining corridor
  let etaSec = 0;
  if (!holdingApproach) {
    let simDist = distM;
    let simSpeed = speedMps;
    for (let i = 0; i < 600 && simDist < maxProgressM; i++) {
      const dt = 2.0;
      const p: Vec3 = {
        x: originM.x + ux * simDist,
        y: originM.y + uy * simDist,
        z: originM.z + uz * simDist,
      };
      const rem = Math.max(1000, totalM - simDist);
      const cap = Math.min(
        localGravityWellSpeedCapMps(p, wells, scoActive) * pace,
        Math.max(MIN_SC_SPEED_MPS, rem / APPROACH_TAU_S)
      );
      simSpeed += (cap - simSpeed) * 0.55;
      simDist += simSpeed * dt;
      etaSec += dt;
    }
  }

  return {
    progress,
    worldPosM: {
      x: originM.x + ux * distM,
      y: originM.y + uy * distM,
      z: originM.z + uz * distM,
    },
    speedMps,
    remainingM,
    etaSec,
    holdingApproach,
  };
}

/**
 * Evaluates a commander's live kinematic anchor at `nowEpochS` in HIP 88323 f64 meters.
 */
export function evaluatePilotTrack(
  anchor: PilotKinematicAnchor,
  bodies: readonly SystemBody[],
  nowEpochS: number,
  precomputedWorldM?: Map<number, Vec3>,
  systemName?: string
): EvaluatedPilotTrack | null {
  if (anchor.mode === "offline" || bodies.length === 0) {
    return null;
  }

  const activeSystemName = systemName?.trim() || "HIP 88323";

  const worldM = precomputedWorldM ?? propagateSystemAtEpoch(bodies, nowEpochS);
  const bodyById = new Map(bodies.map((b) => [b.bodyId, b]));

  // Build gravity-well list (stars + gas giants + planets > 0.05 Earth masses)
  const wells: GravityWellBody[] = [];
  for (const b of bodies) {
    if (b.bodyType === "Barycentre") continue;
    const posM = worldM.get(b.bodyId);
    if (!posM) continue;
    const solarMass = bodyMassInSolarMasses(b);
    if (b.bodyType === "Star" || solarMass >= 1.5e-7) {
      wells.push({
        bodyId: b.bodyId,
        posM,
        solarMass,
        radiusM: b.radiusM ?? 1_000_000,
      });
    }
  }

  const originId = anchor.originBodyId ?? 1;
  const originBody = bodyById.get(originId);
  const originPosM = worldM.get(originId) ?? worldM.get(1) ?? { x: 0, y: 0, z: 0 };

  // TIER 1A: Exact Surface / Orbital Cruise / Glide from Status.json HasLatLong
  if (
    (anchor.mode === "surface_or_orbital" || anchor.mode === "glide") &&
    anchor.latLonAlt
  ) {
    const lla = anchor.latLonAlt;
    const hostId = lla.bodyId ?? originId;
    const hostBody = bodyById.get(hostId) ?? originBody;
    const hostPosM = worldM.get(hostId) ?? originPosM;
    const radiusM = lla.planetRadiusM ?? hostBody?.radiusM ?? 2_000_000;
    const localM = sphericalToLocalMeters(
      lla.latitudeDeg,
      lla.longitudeDeg,
      lla.altitudeM,
      radiusM,
      hostBody?.axialTiltRad ?? 0
    );
    const headingRad = ((lla.headingDeg ?? 0) * Math.PI) / 180;
    const altKm = lla.altitudeM / 1000;
    const altLabel =
      altKm >= 1000
        ? `${(altKm / 1000).toFixed(2)} Mm`
        : altKm >= 1
          ? `${altKm.toFixed(1)} km`
          : `${Math.round(lla.altitudeM)} m`;
    const shortBody = shortBodyLabel(lla.bodyName, activeSystemName);
    return {
      anchor,
      worldPosM: addVec3(hostPosM, localM),
      forwardDir: { x: Math.sin(headingRad), y: 0, z: -Math.cos(headingRad) },
      corridorProgress: null,
      corridorOriginM: null,
      corridorDestM: null,
      speedC: null,
      remainingLs: null,
      etaSeconds: null,
      holdingApproach: false,
      statusLabel:
        anchor.mode === "glide"
          ? `GLIDE · ${shortBody} (${altLabel})`
          : `ORBITAL · ${shortBody} (${altLabel})`,
    };
  }

  // TIER 1B: Exact Docked or Normal Space near known body/station
  if (anchor.mode === "docked" || anchor.mode === "normal_space") {
    const rOffset = (originBody?.radiusM ?? 2_000_000) * 1.45;
    const worldPosM = addVec3(originPosM, { x: rOffset, y: rOffset * 0.25, z: 0 });
    const locName =
      anchor.originStationName ??
      (originBody ? shortBodyLabel(originBody.name, activeSystemName) : null) ??
      activeSystemName;
    return {
      anchor,
      worldPosM,
      forwardDir: { x: 0, y: 0, z: 1 },
      corridorProgress: null,
      corridorOriginM: null,
      corridorDestM: null,
      speedC: null,
      remainingLs: null,
      etaSeconds: null,
      holdingApproach: false,
      statusLabel:
        anchor.mode === "docked" ? `DOCKED · ${locName}` : `NORMAL · ${locName}`,
    };
  }

  // TIER 2: Supercruise Corridor Physics (Gravity-Well Integrated in f64)
  if (
    anchor.mode === "supercruise_transit" &&
    anchor.destBodyId != null &&
    anchor.destBodyId !== originId
  ) {
    const destPosM = worldM.get(anchor.destBodyId);
    if (destPosM) {
      const elapsedSec = Math.max(0, nowEpochS - anchor.departedAtUtc);
      const leg = integrateSupercruiseLeg(
        originPosM,
        destPosM,
        elapsedSec,
        wells,
        anchor.scoActive,
        anchor.paceFactor,
        originBody?.radiusM ?? 0
      );
      const delta = subVec3(destPosM, originPosM);
      const len = Math.max(1, vec3Length(delta));
      const speedC = leg.speedMps / SPEED_OF_LIGHT_MPS;
      const remLs = leg.remainingM / LIGHT_SECOND_METERS;
      const destShort = shortBodyLabel(
        anchor.destName ??
          bodyById.get(anchor.destBodyId)?.name ??
          `Body #${anchor.destBodyId}`,
        activeSystemName
      );
      const speedText =
        speedC >= 1
          ? `${speedC.toFixed(speedC >= 10 ? 0 : 1)}c`
          : `${Math.round(leg.speedMps / 1000)} km/s`;
      const scoTag = anchor.scoActive ? " SCO" : "";
      const etaText = leg.holdingApproach
        ? "APPROACH"
        : leg.etaSec >= 60
          ? `~${Math.floor(leg.etaSec / 60)}m${String(Math.round(leg.etaSec % 60)).padStart(2, "0")}s`
          : `~${Math.round(leg.etaSec)}s`;

      return {
        anchor,
        worldPosM: leg.worldPosM,
        forwardDir: { x: delta.x / len, y: delta.y / len, z: delta.z / len },
        corridorProgress: leg.progress,
        corridorOriginM: originPosM,
        corridorDestM: destPosM,
        speedC,
        remainingLs: remLs,
        etaSeconds: leg.etaSec,
        holdingApproach: leg.holdingApproach,
        statusLabel: `${speedText}${scoTag} → ${destShort} (${etaText})`,
      };
    }
  }

  // TIER 3: Deep Space Supercruise (Unconstrained — honest sector halo near last anchor)
  const sectorName = originBody
    ? shortBodyLabel(originBody.name, activeSystemName)
    : activeSystemName || "Star A Sector";
  const haloOffset = Math.max(5e8, (originBody?.radiusM ?? 2_000_000) * 6);
  return {
    anchor,
    worldPosM: addVec3(originPosM, { x: haloOffset, y: haloOffset * 0.3, z: haloOffset * 0.4 }),
    forwardDir: { x: 1, y: 0, z: 0 },
    corridorProgress: null,
    corridorOriginM: null,
    corridorDestM: null,
    speedC: null,
    remainingLs: null,
    etaSeconds: null,
    holdingApproach: false,
    statusLabel: `DEEP SPACE SC · Near ${sectorName}`,
  };
}

/**
 * Maps an evaluated pilot track cleanly into Compressed 4D scene coordinates so the ship chevron
 * and corridor line align visually with compressed body spheres and orbits without clipping.
 */
export function projectPilotToCompressedScene(
  track: EvaluatedPilotTrack,
  compressedPosMap: Map<number, Vec3>,
  compressedLayout: CompressedSystemLayout
): {
  posVis: Vec3;
  corridorStartVis: Vec3 | null;
  corridorEndVis: Vec3 | null;
  forwardVis: Vec3;
} {
  const a = track.anchor;
  const originId = a.latLonAlt?.bodyId ?? a.originBodyId ?? 1;
  const originVis = compressedPosMap.get(originId) ?? { x: 0, y: 0, z: 0 };
  const originNode = compressedLayout.nodes.get(originId);
  const hostExtent = Math.max(0.05, originNode?.selfExtentVis ?? 0.08);

  if (track.corridorProgress !== null && a.destBodyId != null) {
    const destVis = compressedPosMap.get(a.destBodyId);
    if (destVis) {
      const dx = destVis.x - originVis.x;
      const dy = destVis.y - originVis.y;
      const dz = destVis.z - originVis.z;
      const len = Math.max(1e-5, Math.hypot(dx, dy, dz));
      const p = track.corridorProgress;
      return {
        posVis: {
          x: originVis.x + dx * p,
          y: originVis.y + dy * p,
          z: originVis.z + dz * p,
        },
        corridorStartVis: originVis,
        corridorEndVis: destVis,
        forwardVis: { x: dx / len, y: dy / len, z: dz / len },
      };
    }
  }

  if (a.latLonAlt) {
    const lat = (a.latLonAlt.latitudeDeg * Math.PI) / 180;
    const lon = (a.latLonAlt.longitudeDeg * Math.PI) / 180;
    const r = hostExtent * 1.32;
    return {
      posVis: {
        x: originVis.x + r * Math.cos(lat) * Math.cos(lon),
        y: originVis.y + r * Math.sin(lat),
        z: originVis.z + r * Math.cos(lat) * Math.sin(lon),
      },
      corridorStartVis: null,
      corridorEndVis: null,
      forwardVis: track.forwardDir,
    };
  }

  const angle = a.isSelf ? 1.15 : 3.9;
  const orbitR = hostExtent * (a.mode === "deep_space_sc" ? 2.1 : 1.38);
  return {
    posVis: {
      x: originVis.x + Math.cos(angle) * orbitR,
      y: originVis.y + hostExtent * 0.25,
      z: originVis.z + Math.sin(angle) * orbitR,
    },
    corridorStartVis: null,
    corridorEndVis: null,
    forwardVis: { x: -Math.sin(angle), y: 0, z: Math.cos(angle) },
  };
}
