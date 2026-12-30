import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Crosshair,
  Image as ImageIcon,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  deleteCommsMessage,
  listCommsMessages,
  listPlanetCaptures,
  listRecentEdScreenshots,
  readEdScreenshotDataUrl,
  sendChannelMessage,
  subscribeScreenshotCaptured,
  syncGlobalState,
  type EdScreenshotEntry,
  type PlanetCaptureRecord,
} from "../../lib/ipc";
import type { CommsAttachment, CommsMessageDto } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";

const GALLERY_ROOM_ID = "channel:gallery";

type ScreenshotAttachment = Extract<CommsAttachment, { kind: "screenshot" }>;

async function compressToWebp(
  srcDataUrl: string,
  maxEdge = 1280,
  quality = 0.8
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("Could not decode image."));
    img.onload = () => {
      const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas unavailable."));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      let dataUrl = canvas.toDataURL("image/webp", quality);
      if (!dataUrl.startsWith("data:image/webp")) {
        dataUrl = canvas.toDataURL("image/jpeg", quality);
      }
      resolve({ dataUrl, width, height });
    };
    img.src = srcDataUrl;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function GalleryPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const authStatus = useAppStore((s) => s.authStatus);
  const commsRealtimeNonce = useAppStore((s) => s.commsRealtimeNonce);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);

  const myUserId = snapshot?.activeProfile?.userId ?? "local:default";
  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const pilot = snapshot?.pilot;

  const [posts, setPosts] = useState<CommsMessageDto[]>([]);
  const [recentShots, setRecentShots] = useState<EdScreenshotEntry[]>([]);
  const [capturesByName, setCapturesByName] = useState<
    Record<string, PlanetCaptureRecord>
  >({});
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedShot, setSelectedShot] = useState<ScreenshotAttachment | null>(
    null
  );
  const [caption, setCaption] = useState("");
  const [loadingShot, setLoadingShot] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    post: CommsMessageDto;
    att: ScreenshotAttachment;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadGallery = useCallback(async () => {
    try {
      const bundle = await listCommsMessages(GALLERY_ROOM_ID, null);
      setPosts(bundle.messages);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const loadLocalCaptures = useCallback(async () => {
    try {
      const [shots, caps] = await Promise.all([
        listRecentEdScreenshots(12),
        listPlanetCaptures(),
      ]);
      setRecentShots(shots);
      const map: Record<string, PlanetCaptureRecord> = {};
      for (const c of caps) {
        map[c.fileName] = c;
      }
      setCapturesByName(map);
    } catch {
      // ignore on browser preview
    }
  }, []);

  useEffect(() => {
    void loadGallery();
    void loadLocalCaptures();
  }, [loadGallery, loadLocalCaptures, commsRealtimeNonce]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void subscribeScreenshotCaptured(() => {
      void loadLocalCaptures();
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [loadLocalCaptures]);

  const galleryItems = useMemo(() => {
    const out: Array<{ post: CommsMessageDto; att: ScreenshotAttachment }> = [];
    for (let i = posts.length - 1; i >= 0; i--) {
      const post = posts[i];
      if (post.attachment && post.attachment.kind === "screenshot") {
        out.push({ post, att: post.attachment });
      }
    }
    return out;
  }, [posts]);

  const handleSelectEdShot = async (shot: EdScreenshotEntry) => {
    setLoadingShot(true);
    setErr(null);
    try {
      const rawDataUrl = await readEdScreenshotDataUrl(shot.path);
      const compressed = await compressToWebp(rawDataUrl, 1280, 0.8);
      const cap = capturesByName[shot.fileName];
      setSelectedShot({
        kind: "screenshot",
        dataUrl: compressed.dataUrl,
        fileName: shot.fileName,
        width: compressed.width,
        height: compressed.height,
        bodyId: cap?.bodyId ?? pilot?.currentBodyId ?? null,
        bodyName: cap?.bodyName ?? pilot?.currentBodyName ?? null,
        systemName: pilot?.currentSystem ?? snapshot?.systemName ?? "HIP 88323",
        latitudeDeg: cap?.latitudeDeg ?? null,
        longitudeDeg: cap?.longitudeDeg ?? null,
        altitudeM: cap?.altitudeM ?? null,
        shipType: pilot?.shipType ?? null,
        capturedAt:
          cap?.capturedAt ??
          new Date(shot.modifiedEpochS * 1000).toISOString(),
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingShot(false);
    }
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setLoadingShot(true);
    setErr(null);
    try {
      const raw = await readFileAsDataUrl(file);
      const compressed = await compressToWebp(raw, 1280, 0.8);
      setSelectedShot({
        kind: "screenshot",
        dataUrl: compressed.dataUrl,
        fileName: file.name,
        width: compressed.width,
        height: compressed.height,
        bodyId: pilot?.currentBodyId ?? null,
        bodyName: pilot?.currentBodyName ?? null,
        systemName: pilot?.currentSystem ?? snapshot?.systemName ?? "HIP 88323",
        shipType: pilot?.shipType ?? null,
        capturedAt: new Date().toISOString(),
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingShot(false);
    }
  };

  const handlePublish = async (alsoPostComms: boolean) => {
    if (!selectedShot || publishing) return;
    setPublishing(true);
    setErr(null);
    try {
      const text =
        caption.trim() ||
        `${selectedShot.bodyName ?? selectedShot.systemName ?? "HIP 88323"} capture`;
      await sendChannelMessage(GALLERY_ROOM_ID, "channel", text, selectedShot);
      if (alsoPostComms) {
        await sendChannelMessage(
          "channel:colony-ops",
          "channel",
          `[GALLERY] ${text}\n[JUMP:gallery]`,
          selectedShot
        );
      }
      setSelectedShot(null);
      setCaption("");
      setComposerOpen(false);
      await loadGallery();
      useToastStore.getState().pushSimpleToast({
        title: "Published to Gallery",
        detail: alsoPostComms
          ? "Shared to Squadron Gallery and #colony-ops."
          : "Shared to Squadron Gallery.",
        severity: "success",
        durationMs: 2800,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setPublishing(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setErr(null);
    try {
      if (authStatus?.ytec.signedIn && authStatus.ytec.approved) {
        await syncGlobalState();
        await refreshJournalStatus();
      }
      await loadGallery();
      await loadLocalCaptures();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  const focusBodyIn3D = (bodyId: number) => {
    setSelectedBodyId(bodyId);
    requestCameraFocus("selected_body", bodyId);
    setActiveView("map3d");
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Header Bar */}
      <div className="px-5 py-3 border-b border-hairline bg-surface-panel flex flex-wrap items-center justify-between gap-3 shrink-0 font-mono-tabular">
        <div>
          <h1 className="text-sm font-display font-semibold text-ink flex items-center gap-2 uppercase tracking-[0.14em]">
            <ImageIcon className="w-4 h-4 text-accent-hi" />
            <span>Squadron Gallery ({galleryItems.length})</span>
          </h1>
          <p className="text-caption font-sans text-ink-secondary mt-0.5">
            Shared Elite Dangerous F10 screenshots paired with live system telemetry.
          </p>
        </div>

        <div className="flex items-center gap-2 text-micro">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink hover:border-accent inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setComposerOpen((o) => !o);
              if (!composerOpen) void loadLocalCaptures();
            }}
            className="px-3 py-1.5 border border-accent/60 bg-accent/15 hover:bg-accent/25 text-accent-hi inline-flex items-center gap-1.5 uppercase tracking-wider cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{composerOpen ? "Close F10 Picker" : "Share F10 Capture"}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad space-y-4">
        {err && (
          <div className="p-2.5 border border-status-critical/50 bg-status-critical/10 text-caption font-mono-tabular text-status-critical">
            {err}
          </div>
        )}

        {/* F10 Capture Composer */}
        {composerOpen && (
          <section className="bg-surface-panel border border-accent/40 p-4 space-y-3 font-mono-tabular">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs uppercase tracking-[0.14em] text-ink inline-flex items-center gap-2">
                <Camera className="w-3.5 h-3.5 text-accent-hi" />
                <span>Recent Elite Dangerous F10 Screenshots</span>
              </div>
              <div className="flex items-center gap-2 text-micro">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 border border-line-strong bg-surface-elevated text-ink hover:border-accent inline-flex items-center gap-1.5 uppercase cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Browse Image</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/bmp"
                  className="hidden"
                  onChange={(e) => {
                    void handleUploadFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>

            {recentShots.length === 0 ? (
              <div className="text-caption text-ink-secondary bg-surface-canvas border border-hairline p-3">
                No recent F10 screenshots found in{" "}
                <code className="text-ink">
                  Pictures\Frontier Developments\Elite Dangerous
                </code>
                . Press F10 in-game or use Browse Image above.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {recentShots.map((shot) => {
                  const cap = capturesByName[shot.fileName];
                  const active = selectedShot?.fileName === shot.fileName;
                  return (
                    <button
                      key={shot.path}
                      type="button"
                      disabled={loadingShot}
                      onClick={() => void handleSelectEdShot(shot)}
                      className={`px-2.5 py-1.5 text-micro border text-left cursor-pointer transition-colors ${
                        active
                          ? "border-accent bg-accent/20 text-ink"
                          : "border-hairline bg-surface-canvas text-ink-secondary hover:border-accent/50 hover:text-ink"
                      }`}
                    >
                      <div className="truncate max-w-[200px]">{shot.fileName}</div>
                      {cap?.bodyName && (
                        <div className="text-micro text-status-complete truncate">
                          {cap.bodyName}
                          {cap.latitudeDeg != null && cap.longitudeDeg != null
                            ? ` (${cap.latitudeDeg.toFixed(1)}°, ${cap.longitudeDeg.toFixed(1)}°)`
                            : ""}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {loadingShot && (
              <div className="text-caption text-accent-hi">
                Compressing screenshot to WebP...
              </div>
            )}

            {selectedShot && (
              <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-4 border-t border-hairline pt-3 items-start">
                <img
                  src={selectedShot.dataUrl}
                  alt={selectedShot.fileName}
                  className="w-full aspect-video object-cover border border-hairline bg-surface-canvas"
                />
                <div className="space-y-2.5 text-caption">
                  <div className="flex flex-wrap items-center gap-1.5 text-micro">
                    <span className="px-2 py-0.5 border border-accent/40 bg-accent/10 text-accent-hi">
                      {selectedShot.systemName ?? "HIP 88323"}
                    </span>
                    {selectedShot.bodyName && (
                      <span className="px-2 py-0.5 border border-status-complete/40 bg-status-complete/10 text-status-complete">
                        {selectedShot.bodyName}
                      </span>
                    )}
                    {selectedShot.latitudeDeg != null &&
                      selectedShot.longitudeDeg != null && (
                        <span className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink">
                          {selectedShot.latitudeDeg.toFixed(2)}°,{" "}
                          {selectedShot.longitudeDeg.toFixed(2)}°
                        </span>
                      )}
                    {selectedShot.shipType && (
                      <span className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary">
                        {selectedShot.shipType}
                      </span>
                    )}
                    <span className="text-ink-tertiary">
                      {selectedShot.width}×{selectedShot.height} WebP
                    </span>
                  </div>

                  <input
                    type="text"
                    maxLength={240}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder={`Add a caption (e.g. Ring sunrise over ${activeSystemName})...`}
                    className="w-full bg-surface-canvas border border-hairline px-2.5 py-2 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                  />

                  <div className="flex flex-wrap items-center gap-2 text-micro">
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => void handlePublish(false)}
                      className="px-3 py-1.5 border border-accent/70 bg-accent/20 hover:bg-accent/30 text-ink uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{publishing ? "Publishing..." : "Publish to Gallery"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={publishing}
                      onClick={() => void handlePublish(true)}
                      className="px-3 py-1.5 border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/25 text-status-complete uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Publish + Post in #colony-ops</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Shared Gallery Grid */}
        {galleryItems.length === 0 ? (
          <div className="bg-surface-panel border border-hairline p-8 text-center space-y-2 font-mono-tabular">
            <ImageIcon className="w-8 h-8 text-ink-tertiary mx-auto" />
            <div className="text-xs text-ink">
              No squadron screenshots shared yet
            </div>
            <div className="text-caption text-ink-secondary">
              Hit F10 in Elite Dangerous and click{" "}
              <strong className="text-accent-hi">Share F10 Capture</strong> to
              publish a shot with live {activeSystemName} telemetry.
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start font-mono-tabular">
            {galleryItems.map(({ post, att }) => {
              const isMine = post.senderId === myUserId;
              return (
                <article
                  key={post.id}
                  className="bg-surface-panel border border-hairline overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => setLightbox({ post, att })}
                    className="relative group block w-full bg-surface-canvas cursor-pointer overflow-hidden"
                  >
                    <img
                      src={att.dataUrl}
                      alt={post.text}
                      className="w-full aspect-video object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    />
                  </button>

                  <div className="p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-micro">
                      <span className="text-ink font-semibold truncate">
                        CMDR {post.senderCmdr}
                        {post.senderHandle ? (
                          <span className="text-accent-hi font-normal ml-1">
                            @{post.senderHandle}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-ink-tertiary shrink-0">
                        {formatDateTime(post.createdAt)}
                      </span>
                    </div>

                    {post.text && (
                      <p className="text-xs font-sans text-ink leading-snug">
                        {post.text}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-hairline text-micro">
                      <div
                        className="flex items-center gap-1.5 text-ink-secondary min-w-0 truncate"
                        title={[
                          att.bodyName || att.systemName,
                          att.latitudeDeg != null && att.longitudeDeg != null
                            ? `${att.latitudeDeg.toFixed(1)}°, ${att.longitudeDeg.toFixed(1)}°`
                            : null,
                          att.shipType,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      >
                        {att.bodyName && (
                          <span className="text-status-complete shrink-0">{att.bodyName}</span>
                        )}
                        {!att.bodyName && att.systemName && (
                          <span className="shrink-0">{att.systemName}</span>
                        )}
                        {att.latitudeDeg != null && att.longitudeDeg != null && (
                          <span className="shrink-0">
                            {att.latitudeDeg.toFixed(1)}°, {att.longitudeDeg.toFixed(1)}°
                          </span>
                        )}
                        {att.shipType && (
                          <span className="truncate">· {att.shipType}</span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {att.bodyId != null && (
                          <button
                            type="button"
                            onClick={() => focusBodyIn3D(att.bodyId!)}
                            aria-label="Focus body in 3D Map"
                            title="Focus body in 3D Map"
                            className="p-1 border border-hairline bg-surface-canvas text-accent-hi hover:border-accent cursor-pointer transition-colors"
                          >
                            <Crosshair className="w-3 h-3" />
                          </button>
                        )}
                        {isMine && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteCommsMessage(post.id);
                              await loadGallery();
                            }}
                            aria-label="Delete screenshot"
                            title="Delete screenshot"
                            className="p-1 border border-hairline bg-surface-canvas text-ink-tertiary hover:text-status-warning hover:border-status-critical/50 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Lightbox Modal */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[95] bg-surface-canvas/90 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setLightbox(null);
          }}
        >
          <div className="max-w-5xl w-full bg-surface-panel border border-line-strong overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-hairline flex items-center justify-between gap-3 font-mono-tabular text-xs">
              <div className="truncate text-ink">
                CMDR {lightbox.post.senderCmdr} · {lightbox.post.text}
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="text-ink-secondary hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightbox.att.dataUrl}
              alt={lightbox.post.text}
              className="w-full max-h-[80vh] object-contain bg-surface-canvas"
            />
          </div>
        </div>
      )}
    </div>
  );
}
