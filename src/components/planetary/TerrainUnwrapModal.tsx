import { useEffect, useState } from "react";
import {
  Camera,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Layers,
  Navigation,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  deleteEdScreenshotFile,
  deletePlanetCapture,
  isTauriRuntime,
  listRecentEdScreenshots,
  readEdScreenshotDataUrl,
  type EdScreenshotEntry,
  type PlanetCaptureRecord,
} from "../../lib/ipc";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import type { SubSolarSolution } from "../../lib/orbital/planetary";
import type { StoredPlanetTexture } from "../../lib/orbital/planetTextureStore";
import {
  stitchPerspectiveShotsToEquirectangular,
  stitchShotsToEquirectangular,
  type PerspectiveShotInput,
  type SphereShotInput,
} from "../../lib/orbital/sphereUnwrap";
import type { LatLonAlt } from "../../lib/types";

interface TerrainUnwrapModalProps {
  bodyId: number;
  bodyName: string;
  systemName?: string;
  planetRadiusM: number;
  subSolar: SubSolarSolution;
  defaultFovDeg: number;
  shipPos: LatLonAlt | null;
  autoCaptures: readonly PlanetCaptureRecord[];
  currentTexture: StoredPlanetTexture | null;
  onApplyTexture: (entry: StoredPlanetTexture) => Promise<void>;
  onClearTexture: () => Promise<void>;
  onRefreshCaptures: () => Promise<void>;
  onClose: () => void;
}

interface EditablePerspectiveShot {
  id: string;
  name: string;
  objectUrl: string;
  image: HTMLImageElement;
  latDeg: number;
  lonDeg: number;
  altitudeKm: number;
  headingDeg: number;
}

interface EditableOrthoShot {
  id: string;
  name: string;
  objectUrl: string;
  image: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  centerX: number;
  centerY: number;
  radiusFrac: number;
  centerLonDeg: number;
  centerLatDeg: number;
}

function loadImageFromFile(file: File): Promise<{
  image: HTMLImageElement;
  objectUrl: string;
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ image: img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Failed to decode image ${file.name}`));
    };
    img.src = objectUrl;
  });
}

function loadImageFromDataUrl(
  dataUrl: string,
  name: string
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to decode screenshot ${name}`));
    img.src = dataUrl;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("File read failed"));
    reader.readAsDataURL(file);
  });
}

export function TerrainUnwrapModal({
  bodyId,
  bodyName,
  systemName = "HIP 88323",
  planetRadiusM,
  subSolar,
  defaultFovDeg,
  shipPos,
  autoCaptures,
  currentTexture,
  onApplyTexture,
  onClearTexture,
  onRefreshCaptures,
  onClose,
}: TerrainUnwrapModalProps) {
  const [mode, setMode] = useState<"perspective" | "ortho" | "direct">(
    "perspective"
  );

  // Perspective live-space nadir state
  const [pShots, setPShots] = useState<EditablePerspectiveShot[]>([]);
  const [activePShotId, setActivePShotId] = useState<string | null>(null);
  const [verticalFovDeg, setVerticalFovDeg] = useState<number>(defaultFovDeg);
  const [cropMarginPct, setCropMarginPct] = useState<number>(0);
  const [mergeExisting, setMergeExisting] = useState<boolean>(
    Boolean(currentTexture)
  );
  const [maskNightside, setMaskNightside] = useState<boolean>(false);

  // Orthographic disc fallback state
  const [oShots, setOShots] = useState<EditableOrthoShot[]>([]);
  const [activeOShotId, setActiveOShotId] = useState<string | null>(null);

  // Recent ED screenshots
  const [recentScreenshots, setRecentScreenshots] = useState<
    EdScreenshotEntry[]
  >([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [importingPath, setImportingPath] = useState<string | null>(null);
  const [stitching, setStitching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshRecent = async () => {
    if (!isTauriRuntime()) return;
    setLoadingRecent(true);
    try {
      const [list] = await Promise.all([
        listRecentEdScreenshots(12),
        onRefreshCaptures(),
      ]);
      setRecentScreenshots(list);
    } catch {
      // Non-fatal if screenshots folder does not exist yet
    } finally {
      setLoadingRecent(false);
    }
  };

  useEffect(() => {
    void refreshRecent();
    return () => {
      for (const s of pShots) {
        if (s.objectUrl.startsWith("blob:")) URL.revokeObjectURL(s.objectUrl);
      }
      for (const s of oShots) {
        if (s.objectUrl.startsWith("blob:")) URL.revokeObjectURL(s.objectUrl);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activePShot =
    pShots.find((s) => s.id === activePShotId) ?? pShots[0] ?? null;
  const activeOShot =
    oShots.find((s) => s.id === activeOShotId) ?? oShots[0] ?? null;

  const handleLoadAutoCapture = async (rec: PlanetCaptureRecord) => {
    setImportingPath(rec.filePath);
    setError(null);
    try {
      const dataUrl = await readEdScreenshotDataUrl(rec.filePath);
      const img = await loadImageFromDataUrl(dataUrl, rec.fileName);
      const id = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const next: EditablePerspectiveShot = {
        id,
        name: rec.fileName,
        objectUrl: dataUrl,
        image: img,
        latDeg: Number((rec.latitudeDeg ?? shipPos?.latitudeDeg ?? 0).toFixed(3)),
        lonDeg: Number((rec.longitudeDeg ?? shipPos?.longitudeDeg ?? 0).toFixed(3)),
        altitudeKm: Number(
          ((rec.altitudeM ?? shipPos?.altitudeM ?? 250_000) / 1000).toFixed(1)
        ),
        headingDeg: Number((rec.headingDeg ?? shipPos?.headingDeg ?? 0).toFixed(1)),
      };
      setPShots((prev) => [...prev, next]);
      setActivePShotId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingPath(null);
    }
  };

  const handleAddPerspectiveFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const loaded: EditablePerspectiveShot[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const { image, objectUrl } = await loadImageFromFile(file);
        loaded.push({
          id: `pshot-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          objectUrl,
          image,
          latDeg: Number((shipPos?.latitudeDeg ?? 0).toFixed(3)),
          lonDeg: Number((shipPos?.longitudeDeg ?? 0).toFixed(3)),
          altitudeKm: Number(
            ((shipPos?.altitudeM ?? planetRadiusM * 0.25) / 1000).toFixed(1)
          ),
          headingDeg: Number((shipPos?.headingDeg ?? 0).toFixed(1)),
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    if (loaded.length > 0) {
      setPShots((prev) => [...prev, ...loaded]);
      if (!activePShotId) setActivePShotId(loaded[0].id);
    }
  };

  const handleLoadRecentIntoActiveMode = async (entry: EdScreenshotEntry) => {
    setImportingPath(entry.path);
    setError(null);
    try {
      const dataUrl = await readEdScreenshotDataUrl(entry.path);
      const img = await loadImageFromDataUrl(dataUrl, entry.fileName);
      const id = `ed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (mode === "perspective") {
        const next: EditablePerspectiveShot = {
          id,
          name: entry.fileName,
          objectUrl: dataUrl,
          image: img,
          latDeg: Number((shipPos?.latitudeDeg ?? 0).toFixed(3)),
          lonDeg: Number((shipPos?.longitudeDeg ?? 0).toFixed(3)),
          altitudeKm: Number(
            ((shipPos?.altitudeM ?? planetRadiusM * 0.25) / 1000).toFixed(1)
          ),
          headingDeg: Number((shipPos?.headingDeg ?? 0).toFixed(1)),
        };
        setPShots((prev) => [...prev, next]);
        setActivePShotId(id);
      } else {
        const next: EditableOrthoShot = {
          id,
          name: entry.fileName,
          objectUrl: dataUrl,
          image: img,
          naturalWidth: img.naturalWidth || img.width,
          naturalHeight: img.naturalHeight || img.height,
          centerX: 0.5,
          centerY: 0.5,
          radiusFrac: 0.38,
          centerLonDeg: shipPos ? Number(shipPos.longitudeDeg.toFixed(2)) : 0,
          centerLatDeg: shipPos ? Number(shipPos.latitudeDeg.toFixed(2)) : 0,
        };
        setOShots((prev) => [...prev, next]);
        setActiveOShotId(id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingPath(null);
    }
  };

  const handleProjectPerspective = async () => {
    if (pShots.length === 0) return;
    setStitching(true);
    setError(null);
    await new Promise((r) => setTimeout(r, 20));
    try {
      let existingBaseImage: HTMLImageElement | null = null;
      if (mergeExisting && currentTexture) {
        existingBaseImage = await loadImageFromDataUrl(
          currentTexture.dataUrl,
          "existing"
        );
      }
      const inputs: PerspectiveShotInput[] = pShots.map((s) => ({
        id: s.id,
        name: s.name,
        image: s.image,
        latDeg: s.latDeg,
        lonDeg: s.lonDeg,
        altitudeM: Math.max(500, s.altitudeKm * 1000),
        planetRadiusM,
        headingDeg: s.headingDeg,
        verticalFovDeg,
        cropMarginFrac: cropMarginPct / 100,
      }));
      const result = stitchPerspectiveShotsToEquirectangular(inputs, {
        outWidth: 2048,
        outHeight: 1024,
        existingBaseImage,
        nightsideMask: maskNightside
          ? {
              subSolarLatDeg: subSolar.subSolarLatDeg,
              subSolarLonDeg: subSolar.subSolarLonDeg,
              minSunElevDeg: 6,
            }
          : null,
      });
      if (result.pixelsWritten === 0) {
        setError(
          "0 pixels projected onto the planet. Turn off 'Mask night' if checked, and verify Altitude (km) > 0 and valid Lat/Lon."
        );
        return;
      }
      await onApplyTexture({
        bodyId,
        dataUrl: result.dataUrl,
        lonOffsetDeg: 0,
        sourceName: mergeExisting && currentTexture
          ? `${currentTexture.sourceName} + ${pShots.length} F10`
          : `${pShots.length} live-space nadir capture${pShots.length === 1 ? "" : "s"}`,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStitching(false);
    }
  };

  const handleAddOrthoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const loaded: EditableOrthoShot[] = [];
    const baseCount = oShots.length;
    const totalAfter = baseCount + files.length;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const { image, objectUrl } = await loadImageFromFile(file);
        const idx = baseCount + i;
        const autoLon =
          totalAfter > 1
            ? Math.round((((idx * 360) / totalAfter + 180) % 360) - 180)
            : 0;
        loaded.push({
          id: `oshot-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          objectUrl,
          image,
          naturalWidth: image.naturalWidth || image.width,
          naturalHeight: image.naturalHeight || image.height,
          centerX: 0.5,
          centerY: 0.5,
          radiusFrac: 0.38,
          centerLonDeg: autoLon,
          centerLatDeg: 0,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    if (loaded.length > 0) {
      setOShots((prev) => [...prev, ...loaded]);
      if (!activeOShotId) setActiveOShotId(loaded[0].id);
    }
  };

  const handleUnwrapOrtho = async () => {
    if (oShots.length === 0) return;
    setStitching(true);
    setError(null);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const inputs: SphereShotInput[] = oShots.map((s) => ({
        id: s.id,
        name: s.name,
        image: s.image,
        centerX: s.centerX,
        centerY: s.centerY,
        radiusFrac: s.radiusFrac,
        centerLonDeg: s.centerLonDeg,
        centerLatDeg: s.centerLatDeg,
      }));
      const dataUrl = stitchShotsToEquirectangular(inputs, 2048, 1024);
      await onApplyTexture({
        bodyId,
        dataUrl,
        lonOffsetDeg: currentTexture?.lonOffsetDeg ?? 0,
        sourceName: `${oShots.length} orthographic disc shot${oShots.length === 1 ? "" : "s"}`,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStitching(false);
    }
  };

  const handleDirectImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    try {
      const file = files[0];
      const dataUrl = await readFileAsDataUrl(file);
      await onApplyTexture({
        bodyId,
        dataUrl,
        lonOffsetDeg: currentTexture?.lonOffsetDeg ?? 0,
        sourceName: file.name,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadCurrent = () => {
    if (!currentTexture) return;
    const a = document.createElement("a");
    a.href = currentTexture.dataUrl;
    const slug = bodyName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const ext = currentTexture.dataUrl.startsWith("data:image/webp")
      ? "webp"
      : "png";
    a.download = `${slug}_equirect.${ext}`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[90vh] bg-surface-panel border border-line-strong flex flex-col overflow-hidden font-mono-tabular">
        {/* Header */}
        <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Layers className="w-4 h-4 text-accent-hi" />
            <span>Terrain Capture &amp; Projection // {bodyName}</span>
          </div>
          <div className="flex items-center gap-2">
            {currentTexture && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadCurrent}
                  className="px-2 py-1 text-micro border border-hairline bg-surface-canvas text-accent-hi hover:border-accent inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Export Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onClearTexture().then(onClose)}
                  className="px-2 py-1 text-micro border border-status-critical/45 bg-status-critical/10 text-status-warning hover:bg-status-critical/20 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear Map</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 pt-2 border-b border-hairline flex flex-wrap items-center gap-2 text-caption">
          <button
            type="button"
            onClick={() => setMode("perspective")}
            className={`px-3 py-1.5 border-b-2 cursor-pointer ${
              mode === "perspective"
                ? "border-accent-hi text-ink"
                : "border-transparent text-ink-secondary hover:text-ink"
            }`}
          >
            Perspective Nadir (F10 Live Space)
          </button>
          <button
            type="button"
            onClick={() => setMode("ortho")}
            className={`px-3 py-1.5 border-b-2 cursor-pointer ${
              mode === "ortho"
                ? "border-accent text-ink"
                : "border-transparent text-ink-secondary hover:text-ink"
            }`}
          >
            Orthographic Disc Unwrap
          </button>
          <button
            type="button"
            onClick={() => setMode("direct")}
            className={`px-3 py-1.5 border-b-2 cursor-pointer ${
              mode === "direct"
                ? "border-accent text-ink"
                : "border-transparent text-ink-secondary hover:text-ink"
            }`}
          >
            Import Equirectangular
          </button>
        </div>

        {error && (
          <div className="mx-4 mt-3 p-2.5 border border-status-critical/60 bg-status-critical/12 text-caption text-status-critical">
            {error}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {mode === "direct" && (
            <div className="border border-dashed border-line-strong bg-surface-canvas p-8 text-center space-y-3">
              <ImageIcon className="w-8 h-8 text-accent-hi mx-auto" />
              <div className="text-xs text-ink">
                Load a 2:1 Equirectangular Terrain Texture (PNG, WebP, or JPG)
              </div>
              <label className="inline-flex items-center gap-2 px-4 py-2 bg-accent/20 border border-accent/60 text-xs text-ink hover:bg-accent/30 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Choose Equirectangular Image</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleDirectImport(e.target.files)}
                />
              </label>
            </div>
          )}

          {mode === "perspective" && (
            <div className="space-y-3">
              {/* Auto-tagged F10 Captures for this body */}
              {isTauriRuntime() && (
                <div className="bg-surface-canvas border border-accent-hi/35 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-micro">
                    <span className="inline-flex items-center gap-1.5 text-accent-hi uppercase tracking-wider">
                      <Camera className="w-3.5 h-3.5" />
                      <span>
                        Auto-Tagged F10 Captures on {shortBodyLabel(bodyName, systemName)} (
                        {autoCaptures.length})
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void refreshRecent()}
                        disabled={loadingRecent}
                        className="px-2 py-0.5 border border-hairline text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${loadingRecent ? "animate-spin" : ""}`}
                        />
                        <span>Refresh</span>
                      </button>
                      <label className="px-2 py-0.5 bg-accent/18 border border-accent/60 text-ink hover:bg-accent/28 inline-flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3 h-3" />
                        <span>Browse Files</span>
                        <input
                          type="file"
                          multiple
                          accept="image/png,image/jpeg,image/webp,image/bmp"
                          className="hidden"
                          onChange={(e) => void handleAddPerspectiveFiles(e.target.files)}
                        />
                      </label>
                    </div>
                  </div>

                  {autoCaptures.length === 0 ? (
                    <div className="text-micro text-ink-secondary">
                      No auto-tagged F10 captures for this body yet. Enter Orbital Cruise,
                      aim nadir, hide HUD (Ctrl+Alt+G), and press F10 — YKE Network records
                      exact Lat/Lon/Alt/Heading automatically.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {autoCaptures.map((rec) => (
                        <div
                          key={rec.filePath}
                          className="inline-flex items-center border border-hairline bg-surface-panel text-micro"
                        >
                          <button
                            type="button"
                            disabled={importingPath === rec.filePath}
                            onClick={() => void handleLoadAutoCapture(rec)}
                            className="px-2 py-1 text-ink hover:text-accent-hi cursor-pointer disabled:opacity-50"
                            title={`Load ${rec.fileName} (${rec.latitudeDeg?.toFixed(2)}°, ${rec.longitudeDeg?.toFixed(2)}°, ${rec.altitudeM ? `${(rec.altitudeM / 1000).toFixed(0)} km` : "?"})`}
                          >
                            {importingPath === rec.filePath
                              ? "Loading..."
                              : `${rec.fileName} · ${rec.altitudeM ? `${Math.round(rec.altitudeM / 1000)}km` : ""}`}
                          </button>
                          <button
                            type="button"
                            title="Hide from capture list (keeps file on disk)"
                            onClick={async () => {
                              await deletePlanetCapture(rec.filePath);
                              await onRefreshCaptures();
                            }}
                            className="px-1.5 py-1 border-l border-hairline text-ink-tertiary hover:text-ink cursor-pointer"
                          >
                            ×
                          </button>
                          <button
                            type="button"
                            title="Delete malformed screenshot file permanently from disk"
                            onClick={async () => {
                              try {
                                await deleteEdScreenshotFile(rec.filePath);
                                await refreshRecent();
                              } catch (err) {
                                setError(
                                  err instanceof Error ? err.message : String(err)
                                );
                              }
                            }}
                            className="px-1.5 py-1 border-l border-hairline text-ink-tertiary hover:text-status-warning cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {recentScreenshots.length > 0 && (
                    <div className="pt-1.5 border-t border-hairline/70 space-y-1">
                      <div className="text-micro uppercase text-ink-secondary">
                        Or load any recent ED screenshot manually:
                      </div>
                      <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                        {recentScreenshots.slice(0, 8).map((entry) => (
                          <div
                            key={entry.path}
                            className="inline-flex items-center border border-hairline bg-surface-panel text-micro"
                          >
                            <button
                              type="button"
                              disabled={importingPath === entry.path}
                              onClick={() => void handleLoadRecentIntoActiveMode(entry)}
                              className="px-1.5 py-0.5 text-ink-secondary hover:text-ink cursor-pointer"
                            >
                              {entry.fileName}
                            </button>
                            <button
                              type="button"
                              title="Delete malformed screenshot file permanently from disk"
                              onClick={async () => {
                                try {
                                  await deleteEdScreenshotFile(entry.path);
                                  await refreshRecent();
                                } catch (err) {
                                  setError(
                                    err instanceof Error ? err.message : String(err)
                                  );
                                }
                              }}
                              className="px-1 py-0.5 border-l border-hairline text-ink-tertiary hover:text-status-warning cursor-pointer"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!isTauriRuntime() && (
                <div className="flex justify-end">
                  <label className="px-3 py-1.5 bg-accent/18 border border-accent/60 text-caption text-ink hover:bg-accent/28 inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Add Nadir Screenshots</span>
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg,image/webp,image/bmp"
                      className="hidden"
                      onChange={(e) => void handleAddPerspectiveFiles(e.target.files)}
                    />
                  </label>
                </div>
              )}

              {/* Global Projection Settings */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-canvas border border-hairline p-2.5 text-micro">
                <label className="space-y-1">
                  <span className="text-ink-secondary">Vertical FOV (°)</span>
                  <input
                    type="number"
                    min={30}
                    max={105}
                    step={0.25}
                    value={verticalFovDeg}
                    onChange={(e) => setVerticalFovDeg(Number(e.target.value))}
                    className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-secondary">Edge Crop (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={1}
                    value={cropMarginPct}
                    onChange={(e) => setCropMarginPct(Number(e.target.value))}
                    className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                    title="Trim canopy struts from image edges when shooting from cockpit"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-ink cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={mergeExisting}
                    disabled={!currentTexture}
                    onChange={(e) => setMergeExisting(e.target.checked)}
                  />
                  <span>Merge onto map</span>
                </label>
                <label className="flex items-center gap-1.5 text-ink cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={maskNightside}
                    onChange={(e) => setMaskNightside(e.target.checked)}
                  />
                  <span>Mask night (&lt;6°)</span>
                </label>
              </div>

              {/* Queued Perspective Shots Editor */}
              {pShots.length > 0 && activePShot && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                  <div className="lg:col-span-7 bg-surface-canvas border border-hairline p-2 flex items-center justify-center relative">
                    <img
                      src={activePShot.objectUrl}
                      alt={activePShot.name}
                      className="w-full h-auto block max-h-72 object-contain"
                    />
                    {cropMarginPct > 0 && (
                      <div
                        className="absolute border border-dashed border-status-active/80 pointer-events-none"
                        style={{
                          inset: `${cropMarginPct}%`,
                        }}
                      />
                    )}
                  </div>

                  <div className="lg:col-span-5 space-y-2.5 text-caption">
                    <div className="bg-surface-canvas border border-hairline p-3 space-y-2">
                      <div className="text-micro uppercase text-accent-hi truncate">
                        Telemetry: {activePShot.name}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5">
                          <span className="text-micro text-ink-secondary">Lat (°)</span>
                          <input
                            type="number"
                            step={0.01}
                            value={activePShot.latDeg}
                            onChange={(e) =>
                              setPShots((prev) =>
                                prev.map((s) =>
                                  s.id === activePShot.id
                                    ? { ...s, latDeg: Number(e.target.value) }
                                    : s
                                )
                              )
                            }
                            className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-micro text-ink-secondary">Lon (°)</span>
                          <input
                            type="number"
                            step={0.01}
                            value={activePShot.lonDeg}
                            onChange={(e) =>
                              setPShots((prev) =>
                                prev.map((s) =>
                                  s.id === activePShot.id
                                    ? { ...s, lonDeg: Number(e.target.value) }
                                    : s
                                )
                              )
                            }
                            className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-micro text-ink-secondary">
                            Altitude (km)
                          </span>
                          <input
                            type="number"
                            min={0.5}
                            step={1}
                            value={activePShot.altitudeKm}
                            onChange={(e) =>
                              setPShots((prev) =>
                                prev.map((s) =>
                                  s.id === activePShot.id
                                    ? { ...s, altitudeKm: Number(e.target.value) }
                                    : s
                                )
                              )
                            }
                            className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-micro text-ink-secondary">
                            Heading (°)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={360}
                            step={1}
                            value={activePShot.headingDeg}
                            onChange={(e) =>
                              setPShots((prev) =>
                                prev.map((s) =>
                                  s.id === activePShot.id
                                    ? { ...s, headingDeg: Number(e.target.value) }
                                    : s
                                )
                              )
                            }
                            className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                          />
                        </label>
                      </div>

                      {shipPos && (
                        <button
                          type="button"
                          onClick={() =>
                            setPShots((prev) =>
                              prev.map((s) =>
                                s.id === activePShot.id
                                  ? {
                                      ...s,
                                      latDeg: Number(shipPos.latitudeDeg.toFixed(3)),
                                      lonDeg: Number(shipPos.longitudeDeg.toFixed(3)),
                                      altitudeKm: Number(
                                        (shipPos.altitudeM / 1000).toFixed(1)
                                      ),
                                      headingDeg: Number(
                                        (shipPos.headingDeg ?? 0).toFixed(1)
                                      ),
                                    }
                                  : s
                              )
                            )
                          }
                          className="w-full px-2 py-1 text-micro border border-accent-hi/50 bg-accent-hi/10 text-accent-hi hover:bg-accent-hi/20 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Stamp Live Ship Telemetry</span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      {pShots.map((s, idx) => (
                        <div
                          key={s.id}
                          onClick={() => setActivePShotId(s.id)}
                          className={`px-2.5 py-1.5 border flex items-center justify-between gap-2 text-micro cursor-pointer ${
                            s.id === activePShot.id
                              ? "border-accent-hi bg-accent-hi/12 text-ink"
                              : "border-hairline bg-surface-canvas text-ink-secondary"
                          }`}
                        >
                          <span className="truncate">
                            #{idx + 1} {s.name} ({s.latDeg.toFixed(1)}°,{" "}
                            {s.lonDeg.toFixed(1)}°, {s.altitudeKm}km)
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (s.objectUrl.startsWith("blob:")) {
                                URL.revokeObjectURL(s.objectUrl);
                              }
                              setPShots((prev) => prev.filter((x) => x.id !== s.id));
                            }}
                            className="text-ink-tertiary hover:text-status-warning cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === "ortho" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-secondary">
                <span>
                  Fallback orthographic disc unwrapper for distant whole-sphere shots.
                </span>
                <label className="px-3 py-1.5 bg-accent/18 border border-accent/60 text-ink hover:bg-accent/28 inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Add Disc Screenshots</span>
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/bmp"
                    className="hidden"
                    onChange={(e) => void handleAddOrthoFiles(e.target.files)}
                  />
                </label>
              </div>

              {oShots.length > 0 && activeOShot && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                  <div className="lg:col-span-7 bg-surface-canvas border border-hairline p-2 flex items-center justify-center">
                    <div className="relative w-full">
                      <img
                        src={activeOShot.objectUrl}
                        alt={activeOShot.name}
                        className="w-full h-auto block"
                      />
                      <svg
                        viewBox={`0 0 ${activeOShot.naturalWidth} ${activeOShot.naturalHeight}`}
                        className="absolute inset-0 w-full h-full pointer-events-none"
                      >
                        <circle
                          cx={activeOShot.centerX * activeOShot.naturalWidth}
                          cy={activeOShot.centerY * activeOShot.naturalHeight}
                          r={
                            activeOShot.radiusFrac *
                            Math.min(
                              activeOShot.naturalWidth,
                              activeOShot.naturalHeight
                            )
                          }
                          fill="none"
                          stroke="#38D9F5"
                          strokeWidth={Math.max(
                            2,
                            activeOShot.naturalWidth * 0.0022
                          )}
                        />
                      </svg>
                    </div>
                  </div>
                  <div className="lg:col-span-5 space-y-2 text-caption bg-surface-canvas border border-hairline p-3">
                    <label className="block">
                      <span className="text-micro text-ink-secondary">Center X</span>
                      <input
                        type="range"
                        min={0.1}
                        max={0.9}
                        step={0.002}
                        value={activeOShot.centerX}
                        onChange={(e) =>
                          setOShots((prev) =>
                            prev.map((s) =>
                              s.id === activeOShot.id
                                ? { ...s, centerX: Number(e.target.value) }
                                : s
                            )
                          )
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="block">
                      <span className="text-micro text-ink-secondary">Center Y</span>
                      <input
                        type="range"
                        min={0.1}
                        max={0.9}
                        step={0.002}
                        value={activeOShot.centerY}
                        onChange={(e) =>
                          setOShots((prev) =>
                            prev.map((s) =>
                              s.id === activeOShot.id
                                ? { ...s, centerY: Number(e.target.value) }
                                : s
                            )
                          )
                        }
                        className="w-full"
                      />
                    </label>
                    <label className="block">
                      <span className="text-micro text-ink-secondary">Radius</span>
                      <input
                        type="range"
                        min={0.1}
                        max={0.55}
                        step={0.002}
                        value={activeOShot.radiusFrac}
                        onChange={(e) =>
                          setOShots((prev) =>
                            prev.map((s) =>
                              s.id === activeOShot.id
                                ? { ...s, radiusFrac: Number(e.target.value) }
                                : s
                            )
                          )
                        }
                        className="w-full"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label>
                        <span className="text-micro text-ink-secondary">Lon (°)</span>
                        <input
                          type="number"
                          value={activeOShot.centerLonDeg}
                          onChange={(e) =>
                            setOShots((prev) =>
                              prev.map((s) =>
                                s.id === activeOShot.id
                                  ? { ...s, centerLonDeg: Number(e.target.value) }
                                  : s
                              )
                            )
                          }
                          className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                        />
                      </label>
                      <label>
                        <span className="text-micro text-ink-secondary">Lat (°)</span>
                        <input
                          type="number"
                          value={activeOShot.centerLatDeg}
                          onChange={(e) =>
                            setOShots((prev) =>
                              prev.map((s) =>
                                s.id === activeOShot.id
                                  ? { ...s, centerLatDeg: Number(e.target.value) }
                                  : s
                              )
                            )
                          }
                          className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
                        />
                      </label>
                    </div>
                    {oShots.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setOShots((prev) =>
                            prev.map((s) => ({
                              ...s,
                              centerX: activeOShot.centerX,
                              centerY: activeOShot.centerY,
                              radiusFrac: activeOShot.radiusFrac,
                            }))
                          )
                        }
                        className="px-2 py-1 text-micro border border-hairline text-accent-hi inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy Circle to All</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {mode !== "direct" && (
          <div className="px-4 py-3 border-t border-hairline bg-surface-canvas flex items-center justify-between gap-2">
            <span className="text-micro text-ink-secondary">
              Output: 2048×1024 equirectangular WebP stored locally in IndexedDB.
            </span>
            <button
              type="button"
              disabled={
                stitching ||
                (mode === "perspective" ? pShots.length === 0 : oShots.length === 0)
              }
              onClick={() =>
                void (mode === "perspective"
                  ? handleProjectPerspective()
                  : handleUnwrapOrtho())
              }
              className="px-4 py-1.5 bg-status-complete/20 border border-status-complete/60 text-xs text-ink hover:bg-status-complete/30 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5 text-status-complete" />
              <span>
                {stitching
                  ? "Projecting Terrain..."
                  : mode === "perspective"
                    ? `Project & ${mergeExisting && currentTexture ? "Merge" : "Apply"} (${pShots.length})`
                    : `Unwrap & Apply (${oShots.length})`}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
