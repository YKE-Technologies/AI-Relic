/**
 * Plan 113 M113.3 — Elite Glossary Shield.
 *
 * Masks Elite Dangerous proper nouns (star systems, station/depot names,
 * fleet carrier callsigns, CMDR handles, commodities, ships, and acronyms)
 * into opaque `__ELITE_N__` placeholders before translation and restores them
 * verbatim afterwards so neural translators never mangle tactical nomenclature.
 */

export interface GlossaryShieldResult {
  maskedText: string;
  tokens: Array<{ token: string; original: string }>;
}

const STATIC_ELITE_PHRASES: readonly string[] = [
  "Panther Clipper Mk II",
  "Type-9 Heavy",
  "Type-8 Transporter",
  "Imperial Cutter",
  "Federal Corvette",
  "Krait Phantom",
  "Krait Mk II",
  "Cobra Mk V",
  "Corsair",
  "Mandalay",
  "CMM Composite",
  "Insulating Membrane",
  "Ceramic Composites",
  "Liquid Oxygen",
  "Meta-Alloys",
  "Meta-Alloy",
  "Titanium",
  "Steel",
  "Aluminium",
  "Tritium",
  "YKE Technologies",
  "Evangelisti Reach",
  "Two-Light Accord",
  "Pilot's Federation",
  "Pilots' Federation",
  "Trailblazers",
];

const ELITE_PATTERNS: readonly RegExp[] = [
  /\[[A-Z0-9]{3}-[A-Z0-9]{3}\]/g, // Fleet Carrier callsigns e.g. [Q2B-88Z]
  /\b(?:HIP|HD|HR|LHS|LP|LTT|BD|CD|CPD|Gliese|Ross|Wolf|Groombridge)\s+[-+]?\d+[A-Za-z0-9-]*/g,
  /\bCol\s+\d+\s+Sector\s+[A-Z]{2}-[A-Z]\s+[a-z]\d+-\d+/g,
  /\bCMDR\s+[A-Za-z0-9_'-]+(?:\s+[A-Za-z0-9_'-]+)?/g,
  /\b(?:YTEC|FSD|SCO|BGS|SRV|SLF|AX|CZ|CG|RES|DSS|FSS|ARX|E2EE)\b/g,
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskEliteTerms(
  text: string,
  extraTerms: readonly string[] = []
): GlossaryShieldResult {
  const tokens: Array<{ token: string; original: string }> = [];
  let working = text;

  const replaceWithToken = (original: string): string => {
    const idx = tokens.length;
    const token = `__ELITE_${idx}__`;
    tokens.push({ token, original });
    return token;
  };

  // 1. Dynamic caller-provided terms (active systems, depots, CMDR names) + static phrases (longest first)
  const phrases = Array.from(
    new Set(
      [...extraTerms, ...STATIC_ELITE_PHRASES]
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  for (const phrase of phrases) {
    const rx = new RegExp(`(?<![A-Za-z0-9_])${escapeRegex(phrase)}(?![A-Za-z0-9_])`, "g");
    working = working.replace(rx, (m) => replaceWithToken(m));
  }

  // 2. Structural Elite patterns (carrier callsigns, HIP/Col systems, CMDR names, acronyms)
  for (const pattern of ELITE_PATTERNS) {
    working = working.replace(pattern, (m) => replaceWithToken(m));
  }

  return { maskedText: working, tokens };
}

export function restoreEliteTerms(
  translatedText: string,
  tokens: ReadonlyArray<{ token: string; original: string }>
): string {
  let out = translatedText;
  for (const { token, original } of tokens) {
    out = out.split(token).join(original);
  }
  return out;
}
