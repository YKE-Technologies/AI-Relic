/**
 * Plan 34 — Nadir Moonshot Research Synthesis (frontend mirrors + pure helpers).
 *
 * Mirrors the Rust rules in src-tauri/src/ai_core/moonshot.rs so the Settings panel and
 * tests can reason about them without a rebuild:
 *  - M34.1 cockpit-speed adoption decision (adopt only if median latency improves with
 *    identical greedy outputs);
 *  - M34.2 sleep-pass gate and brief verification;
 *  - M34.3 Personalized PageRank;
 *  - M34.4 deterministic journal-driven micro-LoRA router and adapter approval gate.
 */

export const SPECIALTIES = ["colony", "bgs", "lore", "flight", "tools"] as const;
export type Specialty = (typeof SPECIALTIES)[number];
export const ALLOWED_SPEC_TYPES = ["ngram-simple", "ngram-map-k", "ngram-mod"] as const;
export const SLEEP_MIN_IDLE_SECS = 120;

export interface MoonshotPrefs {
  sleepEnabled: boolean;
  speculativeEnabled: boolean;
  specType: string;
  prefixCacheEnabled: boolean;
  loraRoutingEnabled: boolean;
  graphMemoryEnabled: boolean;
}

export const DEFAULT_MOONSHOT_PREFS: MoonshotPrefs = {
  sleepEnabled: false,
  speculativeEnabled: false,
  specType: "ngram-simple",
  prefixCacheEnabled: false,
  loraRoutingEnabled: false,
  graphMemoryEnabled: true,
};

export function normalizeSpecType(spec: string): string {
  const s = spec.trim().toLowerCase();
  return (ALLOWED_SPEC_TYPES as readonly string[]).includes(s) ? s : "ngram-simple";
}

// ---------------------------------------------------------------------------
// M34.1 — adoption decision
// ---------------------------------------------------------------------------

export interface BenchRun {
  latencyMs: number;
  output: string;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface AdoptionDecision {
  adopt: boolean;
  baselineMedianMs: number;
  candidateMedianMs: number;
  outputsIdentical: boolean;
  reason: string;
}

/** Adopt a speculative / prefix-cache option only with >= 30 prompts, identical greedy
 * outputs, and a strictly lower median latency. */
export function decideAdoption(baseline: readonly BenchRun[], candidate: readonly BenchRun[]): AdoptionDecision {
  const baselineMedianMs = median(baseline.map((r) => r.latencyMs));
  const candidateMedianMs = median(candidate.map((r) => r.latencyMs));
  const outputsIdentical =
    baseline.length === candidate.length && baseline.every((r, i) => r.output === candidate[i].output);
  if (baseline.length < 30 || candidate.length < 30) {
    return { adopt: false, baselineMedianMs, candidateMedianMs, outputsIdentical, reason: "Need at least 30 prompts per arm." };
  }
  if (!outputsIdentical) {
    return { adopt: false, baselineMedianMs, candidateMedianMs, outputsIdentical, reason: "Greedy outputs differ from baseline." };
  }
  if (!(candidateMedianMs < baselineMedianMs)) {
    return { adopt: false, baselineMedianMs, candidateMedianMs, outputsIdentical, reason: "Median latency did not improve." };
  }
  return { adopt: true, baselineMedianMs, candidateMedianMs, outputsIdentical, reason: "Median latency improved with identical outputs." };
}

// ---------------------------------------------------------------------------
// M34.2 — sleep gate + brief verification
// ---------------------------------------------------------------------------

export interface SleepGateInput {
  nadirEnabled: boolean;
  sleepEnabled: boolean;
  backgroundAllowed: boolean;
  sidecarRunning: boolean;
  commanderQueriesInFlight: number;
  secondsSinceCommanderQuery: number | null;
  sleepAlreadyRunning: boolean;
}

export function sleepPassAllowed(g: SleepGateInput): { ok: boolean; reason: string } {
  if (!g.nadirEnabled) return { ok: false, reason: "Nadir is disabled (Zero-AI Mode)." };
  if (!g.sleepEnabled) return { ok: false, reason: "Sleep-time compute is off." };
  if (!g.backgroundAllowed) return { ok: false, reason: "Plan 29 background budget does not allow work now." };
  if (!g.sidecarRunning) return { ok: false, reason: "Sidecar is not running; sleep-time compute never starts it." };
  if (g.commanderQueriesInFlight > 0) return { ok: false, reason: "A commander request is in flight." };
  if (g.secondsSinceCommanderQuery !== null && g.secondsSinceCommanderQuery < SLEEP_MIN_IDLE_SECS) {
    return { ok: false, reason: "Commander was active recently." };
  }
  if (g.sleepAlreadyRunning) return { ok: false, reason: "A sleep pass is already running." };
  return { ok: true, reason: "Idle window open." };
}

export interface CalcClaimLite {
  name: string;
  value: number;
}

export function parseCalcClaimsLite(block: string): CalcClaimLite[] {
  const out: CalcClaimLite[] = [];
  for (const raw of block.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("- ")) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const name = line.slice(2, idx).trim();
    const m = line.slice(idx + 1).trim().match(/^(\d{1,3}(?:,\d{3})+|\d+)/);
    if (!name || !m) continue;
    out.push({ name, value: Number(m[1].replace(/,/g, "")) });
  }
  return out;
}

function numbersIn(text: string): number[] {
  return [...text.matchAll(/(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(?![\w])/g)].map((m) => Number(m[1].replace(/,/g, "")));
}

/** Mirrors Rust verify_brief: every numeric claim must agree with [CALC]; without [CALC]
 * any stated figure is unverifiable and the brief is rejected. */
export function verifyBrief(content: string, calcBlock: string | null): { ok: boolean; reason: string } {
  const trimmed = content.trim();
  if (!trimmed) return { ok: false, reason: "empty brief" };
  if (trimmed.length > 2400) return { ok: false, reason: "brief too long" };
  const claims = calcBlock ? parseCalcClaimsLite(calcBlock) : [];
  if (claims.length === 0) {
    return numbersIn(trimmed).length === 0
      ? { ok: true, reason: "no figures stated" }
      : { ok: false, reason: "brief states figures but no [CALC] block can verify them" };
  }
  const low = trimmed.toLowerCase();
  for (const claim of claims) {
    const pos = low.indexOf(claim.name.toLowerCase());
    if (pos < 0) continue;
    const from = pos + claim.name.length;
    const rest = trimmed.slice(from, from + 120);
    const stop = rest.search(/[.\n;]/);
    const sentence = stop >= 0 ? rest.slice(0, stop) : rest;
    const nums = numbersIn(sentence);
    if (nums.length > 0 && !nums.includes(claim.value)) {
      return { ok: false, reason: claim.name + ": brief stated " + nums[0] + ", verified " + claim.value };
    }
  }
  return { ok: true, reason: "figures match [CALC]" };
}

export interface SleepBriefLite {
  stateHash: string;
  verified: boolean;
  expiresAt: string;
}

export function freshBriefs<T extends SleepBriefLite>(briefs: readonly T[], stateHash: string, now: Date): T[] {
  return briefs.filter((b) => b.verified && b.stateHash === stateHash && Date.parse(b.expiresAt) > now.getTime());
}

// ---------------------------------------------------------------------------
// M34.3 — Personalized PageRank
// ---------------------------------------------------------------------------

export class AssocGraph {
  ids: string[] = [];
  index = new Map<string, number>();
  adj: Array<Array<[number, number]>> = [];

  node(id: string): number {
    const existing = this.index.get(id);
    if (existing !== undefined) return existing;
    const i = this.ids.length;
    this.ids.push(id);
    this.index.set(id, i);
    this.adj.push([]);
    return i;
  }

  edge(a: string, b: string, w = 1): void {
    const ia = this.node(a);
    const ib = this.node(b);
    if (ia === ib) return;
    this.adj[ia].push([ib, w]);
    this.adj[ib].push([ia, w]);
  }
}

export function personalizedPageRank(
  g: AssocGraph,
  seed: ReadonlyMap<number, number>,
  damping = 0.5,
  iterations = 30
): number[] {
  const n = g.ids.length;
  if (n === 0) return [];
  const p = new Array<number>(n).fill(0);
  let total = 0;
  for (const v of seed.values()) if (v > 0) total += v;
  if (total <= 0) p.fill(1 / n);
  else for (const [i, v] of seed) if (i < n && v > 0) p[i] = v / total;
  const outW = g.adj.map((nbrs) => nbrs.reduce((s, [, w]) => s + w, 0));
  let r = [...p];
  for (let it = 0; it < iterations; it++) {
    const next = new Array<number>(n).fill(0);
    let dangling = 0;
    for (let i = 0; i < n; i++) {
      if (r[i] === 0) continue;
      if (outW[i] <= 0) {
        dangling += r[i];
        continue;
      }
      for (const [j, w] of g.adj[i]) next[j] += damping * r[i] * (w / outW[i]);
    }
    for (let i = 0; i < n; i++) next[i] += (1 - damping) * p[i] + damping * dangling * p[i];
    let delta = 0;
    for (let i = 0; i < n; i++) delta += Math.abs(next[i] - r[i]);
    r = next;
    if (delta < 1e-9) break;
  }
  return r;
}

// ---------------------------------------------------------------------------
// M34.4 — router + adapter gate
// ---------------------------------------------------------------------------

export interface RouterDecision {
  specialty: Specialty | "base";
  intent: string;
  scales: Array<[Specialty, number]>;
}

function containsPhrase(haystack: string, needle: string): boolean {
  let from = 0;
  while (from <= haystack.length) {
    const pos = haystack.indexOf(needle, from);
    if (pos < 0) return false;
    const before = pos === 0 ? "" : haystack[pos - 1];
    const after = haystack[pos + needle.length] ?? "";
    const isWord = (c: string) => c !== "" && /[\p{L}\p{N}]/u.test(c);
    if (!isWord(before) && !isWord(after)) return true;
    from = pos + Math.max(1, needle.length);
  }
  return false;
}

function hasAny(text: string, words: readonly string[]): boolean {
  return words.some((w) => containsPhrase(text, w));
}

export function routePrompt(prompt: string, systemContext = "", activity?: string | null): RouterDecision {
  const p = prompt.toLowerCase();
  const ctx = systemContext.toLowerCase();
  const scores = new Map<Specialty, number>(SPECIALTIES.map((s) => [s, 0]));
  const add = (s: Specialty, v: number) => scores.set(s, (scores.get(s) ?? 0) + v);
  let intent = "general";
  if (hasAny(p, ["tool", "focus", "show me", "open", "switch", "map"])) {
    add("tools", 1.0);
    intent = "ui_action";
  }
  if (hasAny(p, ["bgs", "faction", "factions", "influence", "conflict", "war", "election", "expansion", "retreat"])) {
    add("bgs", 2.0);
    intent = "bgs";
  }
  if (hasAny(p, ["lore", "history", "story", "who is", "who was", "thargoid", "thargoids", "guardian", "guardians", "canon", "archive"])) {
    add("lore", 2.0);
    intent = "lore";
  }
  if (hasAny(p, ["depot", "depots", "deficit", "construction", "build", "steel", "haul", "hauling", "carrier", "staging", "slots", "tier", "colony", "commodity", "commodities", "manifest"])) {
    add("colony", 2.0);
    intent = "colony";
  }
  if (hasAny(p, ["fuel", "jump", "dock", "docked", "supercruise", "cargo", "hold", "destination", "route", "where am i"])) {
    add("flight", 1.5);
    if (intent === "general") intent = "flight";
  }
  if (activity === "combat" || ctx.includes("in danger")) add("flight", 1.0);
  if (ctx.includes("supercruise")) add("flight", 0.5);
  if (ctx.includes("[calc]")) add("colony", 0.5);

  let best: Specialty = SPECIALTIES[0];
  let top = -1;
  // Rust max_by keeps the later element on ties? No: it uses then(b.cmp(a)), preferring the earlier index.
  for (const s of SPECIALTIES) {
    const v = scores.get(s) ?? 0;
    if (v > top) {
      top = v;
      best = s;
    }
  }
  const scales: Array<[Specialty, number]> = SPECIALTIES.map((s) => {
    const v = scores.get(s) ?? 0;
    const scale = top <= 0 ? 0 : s === best ? 1 : v > 0 ? 0.25 : 0;
    return [s, scale];
  });
  return { specialty: top <= 0 ? "base" : best, intent, scales };
}

export interface AdapterGateInput {
  approved: boolean;
  declaredSha: string;
  actualSha: string | null;
  adapterBaseSha: string;
  pinnedBaseSha: string;
}

export function adapterActivationCheck(a: AdapterGateInput): { ok: boolean; reason: string } {
  if (!a.approved) return { ok: false, reason: "Not approved by the commander." };
  if (a.actualSha === null) return { ok: false, reason: "Adapter file missing." };
  if (!a.declaredSha.trim() || a.declaredSha.trim().toLowerCase() !== a.actualSha.trim().toLowerCase()) {
    return { ok: false, reason: "SHA-256 mismatch; adapter refused." };
  }
  if (!a.adapterBaseSha.trim() || a.adapterBaseSha.trim().toLowerCase() !== a.pinnedBaseSha.trim().toLowerCase()) {
    return { ok: false, reason: "Adapter was built for a different base model." };
  }
  return { ok: true, reason: "Approved and verified." };
}
