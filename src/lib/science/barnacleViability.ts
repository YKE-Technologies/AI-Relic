/**
 * Plan 115 (M115.1–M115.3 Core Engine) — Thargoid Barnacle Xenobiological Habitat
 * Envelope, Meta-Alloy Overharvesting / Depletion Cycle Tracker, and HIP 88323
 * Planetary Viability Auditor.
 *
 * Grounded in Canonn Research Group empirical Barnacle telemetry
 * (`data/recovered/canonn_barnacles_catalog.json` + classic Pleiades/California/
 * Coalsack/Witch Head survey bounds).
 */

export type BarnacleMorphology = "classic_barnacle" | "barnacle_matrix";
export type DepletionStatus = "active" | "stressed" | "depleted" | "recovering";

export interface PlanetaryBodyCandidate {
  name: string;
  bodyType: string;
  landable: boolean;
  surfaceTempK: number | null;
  gravityG: number | null;
  atmosphereType: string | null;
  volcanismType: string | null;
  distanceToNearestNebulaLy?: number | null;
}

export interface BarnacleHabitatEnvelope {
  morphology: BarnacleMorphology;
  minTempK: number;
  maxTempK: number;
  minGravityG: number;
  maxGravityG: number;
  allowedBodyTypes: readonly string[];
  requiresThinAtmosphere: boolean;
  maxNebulaDistanceLy: number;
}

export interface ViabilityVerdict {
  bodyName: string;
  morphology: BarnacleMorphology;
  viable: boolean;
  score: number; // 0..100
  tooHot: boolean;
  tooCold: boolean;
  reasons: string[];
}

/**
 * Classic Meta-Alloy Barnacles (Pleiades, California, Witch Head, Coalsack Nebulae):
 * Empirically bound to airless/low-pressure rocky/HMC/metal-rich worlds ~120–500 K.
 */
export const CLASSIC_BARNACLE_ENVELOPE: BarnacleHabitatEnvelope = {
  morphology: "classic_barnacle",
  minTempK: 120,
  maxTempK: 500,
  minGravityG: 0.04,
  maxGravityG: 2.5,
  allowedBodyTypes: ["Rocky body", "High metal content world", "Metal-rich body", "Rocky Ice world"],
  requiresThinAtmosphere: false,
  maxNebulaDistanceLy: 160,
};

/**
 * Thargoid Barnacle Matrix (derived directly from `data/recovered/canonn_barnacles_catalog.json`, N = 57):
 * Gravity 0.036g – 0.629g, Thin Atmospheres (Argon/Neon/Ammonia/CO2/Methane/SO2/Water),
 * primarily Icy (27), Rocky (8), HMC (5), Rocky Ice (5).
 */
export const BARNACLE_MATRIX_ENVELOPE: BarnacleHabitatEnvelope = {
  morphology: "barnacle_matrix",
  minTempK: 40,
  maxTempK: 360,
  minGravityG: 0.036,
  maxGravityG: 0.63,
  allowedBodyTypes: ["Icy body", "Rocky body", "High metal content world", "Rocky Ice world"],
  requiresThinAtmosphere: true,
  maxNebulaDistanceLy: 180,
};

export function evaluateBodyBarnacleViability(
  body: PlanetaryBodyCandidate,
  envelope: BarnacleHabitatEnvelope = CLASSIC_BARNACLE_ENVELOPE
): ViabilityVerdict {
  const reasons: string[] = [];
  let score = 100;
  let tooHot = false;
  let tooCold = false;

  if (!body.landable) {
    return {
      bodyName: body.name,
      morphology: envelope.morphology,
      viable: false,
      score: 0,
      tooHot: false,
      tooCold: false,
      reasons: ["Body is not landable."],
    };
  }

  const normType = body.bodyType.trim().toLowerCase();
  const typeMatch = envelope.allowedBodyTypes.some(
    (allowed) => allowed.toLowerCase() === normType
  );
  if (!typeMatch) {
    score -= 40;
    reasons.push(`Body class '${body.bodyType}' outside empirical habitat envelope.`);
  }

  if (body.surfaceTempK != null) {
    if (body.surfaceTempK > envelope.maxTempK) {
      tooHot = true;
      score -= 45;
      reasons.push(
        `Too hot: ${Math.round(body.surfaceTempK)} K exceeds ${envelope.maxTempK} K ceiling.`
      );
    } else if (body.surfaceTempK < envelope.minTempK) {
      tooCold = true;
      score -= 35;
      reasons.push(
        `Too cold: ${Math.round(body.surfaceTempK)} K below ${envelope.minTempK} K floor.`
      );
    }
  } else {
    score -= 10;
    reasons.push("Surface temperature unmeasured (needs DSS/FSS scan).");
  }

  if (body.gravityG != null) {
    if (body.gravityG < envelope.minGravityG || body.gravityG > envelope.maxGravityG) {
      score -= 25;
      reasons.push(
        `Surface gravity ${body.gravityG.toFixed(3)} g outside ${envelope.minGravityG}–${envelope.maxGravityG} g range.`
      );
    }
  }

  const hasThinAtmo = Boolean(
    body.atmosphereType && /^thin\s+/i.test(body.atmosphereType.trim())
  );
  if (envelope.requiresThinAtmosphere && !hasThinAtmo) {
    score -= 30;
    reasons.push("Barnacle Matrix requires a tenuous (Thin) Odyssey atmosphere.");
  }

  if (
    body.distanceToNearestNebulaLy != null &&
    body.distanceToNearestNebulaLy > envelope.maxNebulaDistanceLy
  ) {
    score -= 30;
    reasons.push(
      `Distance to nearest Barnacle-bearing nebula (${Math.round(body.distanceToNearestNebulaLy)} LY) exceeds ${envelope.maxNebulaDistanceLy} LY empirical corridor.`
    );
  }

  const clamped = Math.max(0, Math.min(100, score));
  const viable = clamped >= 70 && !tooHot && !tooCold && typeMatch;

  return {
    bodyName: body.name,
    morphology: envelope.morphology,
    viable,
    score: clamped,
    tooHot,
    tooCold,
    reasons,
  };
}

/**
 * Classifies Meta-Alloy site overharvesting / depletion state from recent harvest intensity
 * and Frontier's ~14-day (336h) natural recovery cycle.
 */
export function evaluateBarnacleDepletionState(args: {
  harvestedSpikes7d: number;
  maxSustainableSpikes7d: number;
  hoursSinceLastDepletionReport: number | null;
}): DepletionStatus {
  if (args.hoursSinceLastDepletionReport != null) {
    if (args.hoursSinceLastDepletionReport < 168) return "depleted";
    if (args.hoursSinceLastDepletionReport < 336) return "recovering";
  }
  const ratio =
    args.harvestedSpikes7d / Math.max(1, args.maxSustainableSpikes7d);
  if (ratio >= 1.0) return "depleted";
  if (ratio >= 0.65) return "stressed";
  return "active";
}
