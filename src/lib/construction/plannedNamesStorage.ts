import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../ipc";
import {
  DEFAULT_ARX_PER_RENAME,
  EMPTY_ARX_STATE,
  HIP_88323_ADDRESS,
  LEGACY_ARX_STORAGE_KEY,
  ARX_RATE_LOCAL_KEY,
  legacyArxImport,
  localPlannedNamesKey,
  normalizeArxRate,
  parseArxState,
  scopedArxStorageKey,
  type AssetPlannedName,
  type SavedArxState,
} from "./plannedNames";
import type { ConstructionPlanItem } from "../trailblazers/planner";
import type {
  ActiveDepot,
  StationInfo,
  SurfacePoi,
  SystemSignal,
} from "../types";

/**
 * Persistence for planned names and ARX calculator state.
 * Prefers the local SQLite backend (Plan 37 commands). Until the app is rebuilt
 * with those commands, falls back to per-system localStorage so nothing is lost.
 */

let sqliteAvailable: boolean | null = null;

function ls(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readLocal(key: string): string | null {
  try {
    return ls()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    ls()?.setItem(key, value);
  } catch {
    // ignore storage restrictions
  }
}

async function sqlite<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime() || sqliteAvailable === false) {
    throw new Error("sqlite planned-name backend unavailable");
  }
  try {
    const out = await invoke<T>(cmd, args);
    sqliteAvailable = true;
    return out;
  } catch (err) {
    const msg = String(err);
    if (/not found|unknown command/i.test(msg)) sqliteAvailable = false;
    throw err;
  }
}

export interface ArxRenameSettings {
  arxPerRename: number;
  legacyMigrated: boolean;
}

export interface ColonyRenameSystemAssets {
  systemAddress: number;
  systemName: string;
  hydrated: boolean;
  stations: StationInfo[];
  depots: ActiveDepot[];
  signals: SystemSignal[];
  surfacePois: SurfacePoi[];
  plans: ConstructionPlanItem[];
}

function readLocalPlanned(systemAddress: number): AssetPlannedName[] {
  const raw = readLocal(localPlannedNamesKey(systemAddress));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as AssetPlannedName[];
    return Array.isArray(parsed) ? parsed.filter((r) => r && r.systemAddress === systemAddress) : [];
  } catch {
    return [];
  }
}

function writeLocalPlanned(systemAddress: number, rows: AssetPlannedName[]): void {
  writeLocal(localPlannedNamesKey(systemAddress), JSON.stringify(rows));
}

export async function listPlannedNames(systemAddress: number): Promise<AssetPlannedName[]> {
  try {
    const rows = await sqlite<AssetPlannedName[]>("list_asset_planned_names", { systemAddress });
    // Merge any rows saved locally before the backend existed (SQLite wins on key conflicts).
    const local = readLocalPlanned(systemAddress);
    if (local.length > 0) {
      const have = new Set(rows.map((r) => r.assetKey));
      for (const r of local) {
        if (!have.has(r.assetKey)) {
          try {
            await sqlite<AssetPlannedName>("upsert_asset_planned_name", { entry: r });
            rows.push(r);
          } catch {
            rows.push(r);
          }
        }
      }
    }
    return rows;
  } catch {
    return readLocalPlanned(systemAddress);
  }
}

export async function upsertPlannedName(entry: AssetPlannedName): Promise<AssetPlannedName> {
  try {
    return await sqlite<AssetPlannedName>("upsert_asset_planned_name", { entry });
  } catch (err) {
    if (sqliteAvailable) throw err;
    const rows = readLocalPlanned(entry.systemAddress).filter((r) => r.assetKey !== entry.assetKey);
    rows.push(entry);
    writeLocalPlanned(entry.systemAddress, rows);
    return entry;
  }
}

export async function deletePlannedName(systemAddress: number, assetKey: string): Promise<void> {
  try {
    await sqlite<void>("delete_asset_planned_name", { systemAddress, assetKey });
  } catch (err) {
    if (sqliteAvailable) throw err;
  }
  const rows = readLocalPlanned(systemAddress);
  if (rows.some((r) => r.assetKey === assetKey)) {
    writeLocalPlanned(systemAddress, rows.filter((r) => r.assetKey !== assetKey));
  }
}

async function getSettings(): Promise<ArxRenameSettings | null> {
  try {
    return await sqlite<ArxRenameSettings>("get_arx_rename_settings");
  } catch {
    return null;
  }
}

export async function getArxRate(): Promise<number> {
  const s = await getSettings();
  if (s) return normalizeArxRate(s.arxPerRename);
  return normalizeArxRate(readLocal(ARX_RATE_LOCAL_KEY));
}

export async function setArxRate(rate: number | null): Promise<number> {
  try {
    const s = await sqlite<ArxRenameSettings>("set_arx_rename_rate", { rate });
    return normalizeArxRate(s.arxPerRename);
  } catch {
    if (rate == null) {
      try {
        ls()?.removeItem(ARX_RATE_LOCAL_KEY);
      } catch {
        // ignore
      }
      return DEFAULT_ARX_PER_RENAME;
    }
    writeLocal(ARX_RATE_LOCAL_KEY, String(normalizeArxRate(rate)));
    return normalizeArxRate(rate);
  }
}

async function readCalcRaw(systemAddress: number): Promise<string | null> {
  try {
    return await sqlite<string | null>("get_arx_rename_calc_state", { systemAddress });
  } catch {
    return readLocal(scopedArxStorageKey(systemAddress));
  }
}

async function writeCalc(systemAddress: number, state: SavedArxState): Promise<void> {
  writeLocal(scopedArxStorageKey(systemAddress), JSON.stringify(state));
  try {
    await sqlite<void>("save_arx_rename_calc_state", { systemAddress, state });
  } catch {
    // local fallback already written
  }
}

const LEGACY_MARKER_LOCAL = "airelic.planning.arxRenames.legacyMigrated.v1";

/**
 * Loads calculator state for one system, importing the legacy unscoped
 * `airelic.planning.arxRenames.v2` value into HIP 88323 once. The legacy value
 * itself is left untouched.
 */
export async function loadArxCalcState(systemAddress: number): Promise<SavedArxState> {
  const legacyRaw = readLocal(LEGACY_ARX_STORAGE_KEY);
  if (systemAddress === HIP_88323_ADDRESS && legacyRaw) {
    const settings = await getSettings();
    const migrated = settings ? settings.legacyMigrated : readLocal(LEGACY_MARKER_LOCAL) === "1";
    if (!migrated) {
      const hipRaw = await readCalcRaw(HIP_88323_ADDRESS);
      const imported = legacyArxImport(legacyRaw, hipRaw);
      if (imported) await writeCalc(HIP_88323_ADDRESS, imported);
      try {
        await sqlite<void>("mark_arx_rename_legacy_migrated");
      } catch {
        // backend absent
      }
      writeLocal(LEGACY_MARKER_LOCAL, "1");
    }
  }
  const raw = await readCalcRaw(systemAddress);
  if (raw) return parseArxState(raw);
  // HIP fallback: if scoped storage is empty but legacy exists, still show legacy selections.
  if (systemAddress === HIP_88323_ADDRESS && legacyRaw) return parseArxState(legacyRaw);
  return { ...EMPTY_ARX_STATE };
}

export async function saveArxCalcState(systemAddress: number, state: SavedArxState): Promise<void> {
  await writeCalc(systemAddress, state);
}

export async function listColonyRenameAssets(): Promise<ColonyRenameSystemAssets[] | null> {
  try {
    return await sqlite<ColonyRenameSystemAssets[]>("list_colony_rename_assets");
  } catch {
    return null;
  }
}

export async function listAllPlannedNames(): Promise<AssetPlannedName[] | null> {
  try {
    return await sqlite<AssetPlannedName[]>("list_asset_planned_names", { systemAddress: null });
  } catch {
    return null;
  }
}
