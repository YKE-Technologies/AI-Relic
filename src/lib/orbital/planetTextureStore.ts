/**
 * Local IndexedDB store for per-body equirectangular planetary terrain textures.
 * Persists high-resolution PNG/WebP maps inside the WebView2 / browser profile
 * without hitting localStorage's 5 MB quota.
 */

export interface StoredPlanetTexture {
  bodyId: number;
  /** Data URL (image/webp or image/png) of the equirectangular map. */
  dataUrl: string;
  /** Fine longitude alignment offset in degrees (-180..+180). */
  lonOffsetDeg: number;
  sourceName: string;
  updatedAt: string;
}

const DB_NAME = "ai-relic-planet-maps";
const STORE_NAME = "textures";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "bodyId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

export async function loadPlanetTexture(
  bodyId: number
): Promise<StoredPlanetTexture | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(bodyId);
      req.onsuccess = () => resolve((req.result as StoredPlanetTexture) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function savePlanetTexture(
  entry: StoredPlanetTexture
): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePlanetTexture(bodyId: number): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(bodyId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
