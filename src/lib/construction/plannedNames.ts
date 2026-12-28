import {
  stripConstructionPrefix,
  type ConstructionPlanItem,
  type ObservedAssetsIndex,
  type ObservedBodyAsset,
} from "../trailblazers/planner";

/** Frontier Developments' current Trailblazers rename price (one-time per site). */
export const DEFAULT_ARX_PER_RENAME = 5_000;
export const HIP_88323_ADDRESS = 560182888811;
export const MAX_PLANNED_NAME_LEN = 64;

/** Legacy unscoped calculator state (pre Plan 37). Never deleted; kept as a fallback. */
export const LEGACY_ARX_STORAGE_KEY = "airelic.planning.arxRenames.v2";
export const ARX_STORAGE_PREFIX = "airelic.planning.arxRenames.v2:";
export const PLANNED_NAMES_LOCAL_PREFIX = "airelic.planning.plannedNames.v1:";
export const ARX_RATE_LOCAL_KEY = "airelic.planning.arxPerRename.v1";

export interface AssetPlannedName {
  systemAddress: number;
  /** Stable key: `market:<id>`, `plan:<id>`, `poi:<key>` or `signal:<key>`. */
  assetKey: string;
  marketId: number | null;
  bodyId: number | null;
  assetKind: string;
  /** Real in-game name when the planned name was saved. */
  originalName: string;
  plannedName: string;
  excluded: boolean;
  appliedAt: string | null;
  updatedAt: string;
}

export interface SavedArxState {
  unlockedKeys: string[];
  excludedKeys: string[];
  extraSites: number;
}

export const EMPTY_ARX_STATE: SavedArxState = {
  unlockedKeys: [],
  excludedKeys: [],
  extraSites: 0,
};

export function scopedArxStorageKey(systemAddress: number): string {
  return `${ARX_STORAGE_PREFIX}${systemAddress}`;
}

export function localPlannedNamesKey(systemAddress: number): string {
  return `${PLANNED_NAMES_LOCAL_PREFIX}${systemAddress}`;
}

export function parseArxState(raw: string | null | undefined): SavedArxState {
  if (!raw) return { ...EMPTY_ARX_STATE };
  try {
    const parsed = JSON.parse(raw) as Partial<SavedArxState>;
    return {
      unlockedKeys: Array.isArray(parsed.unlockedKeys)
        ? parsed.unlockedKeys.map(String)
        : [],
      excludedKeys: Array.isArray(parsed.excludedKeys)
        ? parsed.excludedKeys.map(String)
        : [],
      extraSites:
        typeof parsed.extraSites === "number" && Number.isFinite(parsed.extraSites)
          ? Math.max(0, Math.floor(parsed.extraSites))
          : 0,
    };
  } catch {
    return { ...EMPTY_ARX_STATE };
  }
}

/**
 * One-time legacy import decision. The old unscoped key is imported into
 * HIP 88323 only, and only when HIP has no scoped state yet.
 */
export function legacyArxImport(
  legacyRaw: string | null | undefined,
  hipScopedRaw: string | null | undefined
): SavedArxState | null {
  if (!legacyRaw || hipScopedRaw) return null;
  return parseArxState(legacyRaw);
}

export function normalizeArxRate(rate: unknown): number {
  const n = typeof rate === "string" ? Number(rate) : rate;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) {
    return DEFAULT_ARX_PER_RENAME;
  }
  return Math.floor(n);
}

/** Trims and validates a planned name. Returns null when it cannot be saved. */
export function sanitizePlannedName(value: string): string | null {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  if ([...trimmed].length > MAX_PLANNED_NAME_LEN) return null;
  return trimmed;
}

export function normalizeName(s: string | null | undefined): string {
  return stripConstructionPrefix(s ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

export interface KeyedAsset {
  key: string;
  marketId?: number | null;
}

/** Market-backed assets share `market:<id>` so a depot keeps its planned name after completion. */
export function stableAssetKey(asset: KeyedAsset): string {
  if (asset.marketId != null && Number.isFinite(asset.marketId)) {
    return `market:${asset.marketId}`;
  }
  const m = /^(depot|station):(\d+)$/.exec(asset.key);
  if (m) return `market:${m[2]}`;
  return asset.key;
}

/** All keys that may refer to the same asset in saved calculator selections. */
export function assetKeyAliases(asset: KeyedAsset): string[] {
  const stable = stableAssetKey(asset);
  const out = new Set<string>([asset.key, stable]);
  const m = /^market:(\d+)$/.exec(stable);
  if (m) {
    out.add(`depot:${m[1]}`);
    out.add(`station:${m[1]}`);
  }
  return [...out];
}

export type PlannedNameStatus = "none" | "pending" | "applied";

export function plannedNameStatus(
  realName: string,
  planned: Pick<AssetPlannedName, "plannedName"> | string | null | undefined
): PlannedNameStatus {
  const plannedName = typeof planned === "string" ? planned : planned?.plannedName;
  if (!plannedName || !plannedName.trim()) return "none";
  return normalizeName(realName) === normalizeName(plannedName) ? "applied" : "pending";
}

export type SubtagKind = "pending" | "applied" | "orphaned";

export interface PlannedNameSubtagInfo {
  kind: SubtagKind;
  text: string;
}

/**
 * Secondary label shown beneath the real in-game name. Null when there is no
 * planned name, so layouts do not shift. Never replaces the real name.
 */
export function plannedNameSubtag(
  realName: string,
  planned: Pick<AssetPlannedName, "plannedName"> | null | undefined,
  orphaned = false
): PlannedNameSubtagInfo | null {
  if (!planned || !planned.plannedName.trim()) return null;
  if (orphaned) return { kind: "orphaned", text: `Planned: ${planned.plannedName} · re-link` };
  const status = plannedNameStatus(realName, planned);
  if (status === "applied") return { kind: "applied", text: `Applied: ${planned.plannedName}` };
  return { kind: "pending", text: `Planned: ${planned.plannedName}` };
}

export interface RenameSite {
  /** Calculator row key (observed key or `plan:<id>`), kept for legacy toggle compatibility. */
  key: string;
  stableKey: string;
  aliases: string[];
  bodyId: number | null;
  /** Real in-game name (construction prefix stripped). */
  name: string;
  slotKind: "orbital" | "surface";
  state: "built" | "active";
  detail: string;
  kind: string;
  marketId: number | null;
  source: string | null;
  planId: string | null;
}

export function buildRenameSites(
  observed: ObservedAssetsIndex,
  plans: readonly ConstructionPlanItem[],
  facilityNameFor: (key: string) => string
): RenameSite[] {
  const out: RenameSite[] = [];
  const seenNorm = new Set<string>();

  const push = (
    bodyId: number | null,
    rawName: string,
    slotKind: "orbital" | "surface",
    state: "built" | "active",
    detail: string,
    key: string,
    kind: string,
    marketId: number | null,
    source: string | null,
    planId: string | null
  ) => {
    const clean = stripConstructionPrefix(rawName) || rawName;
    const norm = `${bodyId ?? "u"}:${clean.toLowerCase()}`;
    if (seenNorm.has(norm)) return;
    seenNorm.add(norm);
    const keyed = { key, marketId };
    out.push({
      key,
      stableKey: stableAssetKey(keyed),
      aliases: assetKeyAliases(keyed),
      bodyId,
      name: clean,
      slotKind,
      state,
      detail,
      kind,
      marketId,
      source,
      planId,
    });
  };

  const pushObserved = (bodyId: number | null, a: ObservedBodyAsset) =>
    push(
      bodyId,
      a.cleanName,
      a.slotKind,
      a.state,
      a.stationType,
      a.key,
      a.kind,
      a.marketId ?? null,
      a.source,
      null
    );

  for (const [bodyId, list] of observed.byBody.entries()) {
    for (const a of list) pushObserved(bodyId, a);
  }
  for (const a of observed.unlinked) pushObserved(null, a);
  for (const p of plans) {
    if (p.status !== "built" && p.status !== "active") continue;
    const facName = facilityNameFor(p.facilityKey);
    push(
      p.bodyId,
      p.customName || facName,
      p.slotKind,
      p.status,
      facName,
      `plan:${p.id}`,
      "plan",
      null,
      null,
      p.id
    );
  }
  return out;
}

export interface ResolvedPlannedName {
  record: AssetPlannedName;
  /** Key the record is stored under (may differ from the site's stable key after re-link / carry-over). */
  storedKey: string;
  orphaned: boolean;
  status: PlannedNameStatus;
}

export interface PlannedNameResolution {
  bySiteKey: Map<string, ResolvedPlannedName>;
  orphans: AssetPlannedName[];
  /** Carry-overs / re-links to persist: move storedKey -> targetKey. */
  moves: { from: AssetPlannedName; toKey: string }[];
}

/**
 * Matches saved planned names (one system only) to the current rename sites.
 * - direct stable-key / alias match
 * - `plan:<id>` rows carry over to the observed market-backed site on the same body with the same name
 * - poi/signal rows whose key vanished re-link to a same-body asset now bearing the planned name
 * - anything else is reported as orphaned
 */
export function resolvePlannedNames(
  sites: readonly RenameSite[],
  records: readonly AssetPlannedName[]
): PlannedNameResolution {
  const bySiteKey = new Map<string, ResolvedPlannedName>();
  const orphans: AssetPlannedName[] = [];
  const moves: { from: AssetPlannedName; toKey: string }[] = [];
  const claimed = new Set<string>();

  const aliasIndex = new Map<string, RenameSite>();
  for (const s of sites) {
    for (const a of s.aliases) if (!aliasIndex.has(a)) aliasIndex.set(a, s);
    aliasIndex.set(s.stableKey, s);
  }

  const unmatched: AssetPlannedName[] = [];
  for (const r of records) {
    if (!r.plannedName || !r.plannedName.trim()) continue;
    const site = aliasIndex.get(r.assetKey);
    if (site && !bySiteKey.has(site.key)) {
      bySiteKey.set(site.key, {
        record: r,
        storedKey: r.assetKey,
        orphaned: false,
        status: plannedNameStatus(site.name, r),
      });
      claimed.add(site.key);
    } else if (site) {
      // Duplicate record for an already matched site: ignore quietly.
    } else {
      unmatched.push(r);
    }
  }

  for (const r of unmatched) {
    let target: RenameSite | undefined;
    if (r.assetKey.startsWith("plan:")) {
      // Plan matched to an observed asset: carry over by body + original name.
      target = sites.find(
        (s) =>
          !claimed.has(s.key) &&
          s.planId == null &&
          s.bodyId === r.bodyId &&
          normalizeName(s.name) === normalizeName(r.originalName)
      );
    } else if (r.assetKey.startsWith("poi:") || r.assetKey.startsWith("signal:")) {
      target = sites.find(
        (s) =>
          !claimed.has(s.key) &&
          s.bodyId === r.bodyId &&
          normalizeName(s.name) === normalizeName(r.plannedName)
      );
    }
    if (target) {
      bySiteKey.set(target.key, {
        record: r,
        storedKey: r.assetKey,
        orphaned: false,
        status: plannedNameStatus(target.name, r),
      });
      claimed.add(target.key);
      if (target.stableKey !== r.assetKey) moves.push({ from: r, toKey: target.stableKey });
    } else {
      orphans.push(r);
    }
  }

  return { bySiteKey, orphans, moves };
}

export type RenameScope = "pending" | "system";

export interface RenameCostRow {
  site: RenameSite;
  planned: ResolvedPlannedName | null;
  status: PlannedNameStatus;
  excluded: boolean;
  unlocked: boolean;
  applied: boolean;
  /** Counted in the selected scope's cost. */
  counted: boolean;
}

export interface RenameCostResult {
  scope: RenameScope;
  rate: number;
  rows: RenameCostRow[];
  countedSites: number;
  extraSites: number;
  totalSites: number;
  totalArx: number;
  appliedCount: number;
  unlockedCount: number;
  excludedCount: number;
  orphanedCount: number;
  pendingPlannedCount: number;
}

function hasAny(set: ReadonlySet<string>, keys: readonly string[]): boolean {
  return keys.some((k) => set.has(k));
}

/**
 * ARX cost for one system.
 * - pending: sites with a saved planned name that differs from the real name,
 *   minus excluded, manually unlocked and orphan-free applied rows.
 * - system: every renameable site plus future sites, minus excluded, unlocked and applied.
 */
export function computeRenameCost(
  sites: readonly RenameSite[],
  planned: PlannedNameResolution,
  calcState: SavedArxState,
  rate: number = DEFAULT_ARX_PER_RENAME,
  scope: RenameScope = "system"
): RenameCostResult {
  const r = normalizeArxRate(rate);
  const unlockedSet = new Set(calcState.unlockedKeys);
  const excludedSet = new Set(calcState.excludedKeys);
  const rows: RenameCostRow[] = [];
  let counted = 0;
  let appliedCount = 0;
  let unlockedCount = 0;
  let excludedCount = 0;
  let pendingPlannedCount = 0;

  for (const site of sites) {
    const p = planned.bySiteKey.get(site.key) ?? null;
    const status = p ? p.status : "none";
    const excluded = hasAny(excludedSet, site.aliases) || !!p?.record.excluded;
    const unlocked = hasAny(unlockedSet, site.aliases);
    const applied = status === "applied";
    if (applied) appliedCount += 1;
    if (unlocked) unlockedCount += 1;
    if (excluded) excludedCount += 1;
    if (status === "pending") pendingPlannedCount += 1;

    let inScope: boolean;
    if (scope === "pending") {
      inScope = status === "pending";
    } else {
      inScope = true;
    }
    const isCounted = inScope && !excluded && !unlocked && !applied;
    if (isCounted) counted += 1;
    rows.push({ site, planned: p, status, excluded, unlocked, applied, counted: isCounted });
  }

  // Orphaned planned names are still pending renames the Commander intends to buy.
  let orphanPending = 0;
  for (const o of planned.orphans) {
    const excluded = excludedSet.has(o.assetKey) || o.excluded;
    const unlocked = unlockedSet.has(o.assetKey);
    if (!excluded && !unlocked) orphanPending += 1;
  }
  if (scope === "pending") counted += orphanPending;

  const extraSites = scope === "system" ? Math.max(0, calcState.extraSites) : 0;
  const totalSites = counted + extraSites;
  return {
    scope,
    rate: r,
    rows,
    countedSites: counted,
    extraSites,
    totalSites,
    totalArx: totalSites * r,
    appliedCount,
    unlockedCount,
    excludedCount,
    orphanedCount: planned.orphans.length,
    pendingPlannedCount: pendingPlannedCount + orphanPending,
  };
}

/** Reference-only ARX budget helper: shortfall and packs needed. */
export function arxBudgetShortfall(
  totalArx: number,
  heldArx: number,
  packSize: number | null
): { shortfall: number; packs: number | null } {
  const shortfall = Math.max(0, totalArx - Math.max(0, heldArx));
  const packs =
    packSize && packSize > 0 ? Math.ceil(shortfall / packSize) : null;
  return { shortfall, packs };
}
