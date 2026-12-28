/**
 * Local IndexedDB store for per-body equirectangular planetary terrain textures.
 * Persists high-resolution PNG/WebP maps inside the WebView2 / browser profile
 * without hitting localStorage's 5 MB quota.
 */

export interface StoredPlanetTexture {
  /** Composite key `<systemAddress>:<bodyId>` used by IndexedDB v2 store. */
  storageKey?: string;
  systemAddress?: number;
  bodyId: number;
  /** Data URL (image/webp or image/png) of the equirectangular map. */
  dataUrl: string;
  /** Fine longitude alignment offset in degrees (-180..+180). */
  lonOffsetDeg: number;
  sourceName: string;
  updatedAt: string;
}

const HIP_88323_ADDRESS = 560182888811;
const DB_NAME = "ai-relic-planet-maps";
const LEGACY_STORE_NAME = "textures";
const STORE_NAME = "textures_v2";
const DB_VERSION = 2;

function makeKey(systemAddress: number, bodyId: number): string {
  return `${systemAddress}:${bodyId}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        db.createObjectStore(LEGACY_STORE_NAME, { keyPath: "bodyId" });
      }
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "storageKey" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

export async function loadPlanetTexture(
  bodyId: number,
  systemAddress: number = HIP_88323_ADDRESS
): Promise<StoredPlanetTexture | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  try {
    const db = await openDb();
    const key = makeKey(systemAddress, bodyId);
    const v2 = await new Promise<StoredPlanetTexture | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as StoredPlanetTexture) ?? null);
      req.onerror = () => reject(req.error);
    });
    if (v2) return v2;
    // Backwards-compatible fallback for pre-v2 HIP 88323 textures
    if (systemAddress === HIP_88323_ADDRESS && db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
      return await new Promise<StoredPlanetTexture | null>((resolve, reject) => {
        const tx = db.transaction(LEGACY_STORE_NAME, "readonly");
        const req = tx.objectStore(LEGACY_STORE_NAME).get(bodyId);
        req.onsuccess = () => resolve((req.result as StoredPlanetTexture) ?? null);
        req.onerror = () => reject(req.error);
      });
    }
    return null;
  } catch {
    return null;
  }
}

export async function savePlanetTexture(
  entry: StoredPlanetTexture,
  systemAddress?: number
): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const sysAddr = systemAddress ?? entry.systemAddress ?? HIP_88323_ADDRESS;
  const record: StoredPlanetTexture = {
    ...entry,
    systemAddress: sysAddr,
    storageKey: makeKey(sysAddr, entry.bodyId),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePlanetTexture(
  bodyId: number,
  systemAddress: number = HIP_88323_ADDRESS
): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const db = await openDb();
  const key = makeKey(systemAddress, bodyId);
  await new Promise<void>((resolve, reject) => {
    const stores =
      systemAddress === HIP_88323_ADDRESS && db.objectStoreNames.contains(LEGACY_STORE_NAME)
        ? [STORE_NAME, LEGACY_STORE_NAME]
        : [STORE_NAME];
    const tx = db.transaction(stores, "readwrite");
    tx.objectStore(STORE_NAME).delete(key);
    if (stores.includes(LEGACY_STORE_NAME)) {
      tx.objectStore(LEGACY_STORE_NAME).delete(bodyId);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
