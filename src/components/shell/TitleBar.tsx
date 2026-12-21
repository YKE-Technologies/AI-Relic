import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Camera,
  Check,
  Images,
  LayoutGrid,
  Minus,
  Pencil,
  Square,
  Copy,
  X,
  Globe,
  HardDrive,
  Settings,
  User,
} from "lucide-react";
import { captureUiReviewSnapshot, isTauriRuntime } from "../../lib/ipc";
import {
  isLayoutXrayEnabled,
  measureVisibleLayoutBoxes,
  subscribeLayoutXray,
  toggleLayoutXray,
} from "../../lib/dev/layoutXray";
import { formatGalacticUtc } from "../../lib/orbital/galacticTime";
import {
  getAppContextSnapshot,
  reportWindowMaximized,
} from "../../lib/telemetry/appContext";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";
import { FusionCoreBadge } from "./FusionCoreBadge";
import { NotificationBell } from "./NotificationBell";

const UiCaptureAnnotatorModal = import.meta.env.DEV
  ? lazy(() =>
      import("../dev/UiCaptureAnnotatorModal").then((m) => ({
        default: m.UiCaptureAnnotatorModal,
      }))
    )
  : null;

const LayoutXrayOverlay = import.meta.env.DEV
  ? lazy(() =>
      import("../dev/LayoutXrayOverlay").then((m) => ({
        default: m.LayoutXrayOverlay,
      }))
    )
  : null;

function extractStemFromPath(path: string | null): string | null {
  if (!path) return null;
  const base = path.split(/[\\/]/).pop() ?? "";
  return base.toLowerCase().endsWith(".png") ? base.slice(0, -4) : null;
}

export function TitleBar() {
  const snapshot = useAppStore((s) => s.snapshot);
  const activeView = useAppStore((s) => s.activeView);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const toggleSettingsOpen = useAppStore((s) => s.toggleSettingsOpen);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const setActiveLayer = useAppStore((s) => s.setActiveLayer);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const stepUiScale = useAppStore((s) => s.stepUiScale);
  const thermalMode = useAppStore((s) => s.getThermalMode());
  const profile = snapshot?.activeProfile;
  const [maximized, setMaximized] = useState(false);
  const [snapBusy, setSnapBusy] = useState(false);
  const [snapSaved, setSnapSaved] = useState(false);
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);
  const [annotatorOpen, setAnnotatorOpen] = useState(false);
  const [annotatorStem, setAnnotatorStem] = useState<string | null>(null);
  const [xrayOn, setXrayOn] = useState(() => isLayoutXrayEnabled());
  const snapMenuRef = useRef<HTMLDivElement | null>(null);
  const [galacticUtc, setGalacticUtc] = useState<string>(() =>
    formatGalacticUtc()
  );

  const inTauri = isTauriRuntime();
  const isDev = import.meta.env.DEV;

  useEffect(() => {
    if (!isDev) return;
    return subscribeLayoutXray(() => setXrayOn(isLayoutXrayEnabled()));
  }, [isDev]);

  const handleUiSnapshot = async (openAnnotatorAfter = false): Promise<string | null> => {
    if (!inTauri || !isDev || snapBusy) return null;
    setSnapBusy(true);
    try {
      const ctx = {
        ...getAppContextSnapshot(),
        ...(xrayOn ? { layoutXray: measureVisibleLayoutBoxes() } : {}),
      };
      const saved = await captureUiReviewSnapshot(activeView, JSON.stringify(ctx));
      const stem = extractStemFromPath(saved);
      setSnapSaved(true);
      if (saved && !openAnnotatorAfter) {
        useToastStore.getState().pushSimpleToast({
          title: "UI Snapshot Saved",
          detail: `Captured ${activeView} + telemetry sidecar. Right-click camera to annotate.`,
          severity: "success",
          durationMs: 3500,
        });
      }
      if (openAnnotatorAfter && stem) {
        setAnnotatorStem(stem);
        setAnnotatorOpen(true);
      }
      window.setTimeout(() => setSnapSaved(false), 1800);
      return stem;
    } catch {
      return null;
    } finally {
      setSnapBusy(false);
    }
  };

  useEffect(() => {
    if (!snapMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (snapMenuRef.current && !snapMenuRef.current.contains(e.target as Node)) {
        setSnapMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [snapMenuOpen]);

  useEffect(() => {
    if (!isDev) return;
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        void handleUiSnapshot();
      } else if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === "x") {
        ev.preventDefault();
        toggleLayoutXray();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      setGalacticUtc(formatGalacticUtc());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!inTauri) return;
    const win = getCurrentWindow();
    win
      .isMaximized()
      .then((m) => {
        setMaximized(m);
        reportWindowMaximized(m);
      })
      .catch(() => {});
    const unlistenPromise = win.onResized(() => {
      win
        .isMaximized()
        .then((m) => {
          setMaximized(m);
          reportWindowMaximized(m);
        })
        .catch(() => {});
    });
    return () => {
      unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, [inTauri]);

  const handleMinimize = () => {
    if (inTauri) getCurrentWindow().minimize().catch(() => {});
  };

  const handleToggleMaximize = () => {
    if (inTauri) getCurrentWindow().toggleMaximize().catch(() => {});
  };

  const handleClose = () => {
    if (inTauri) getCurrentWindow().close().catch(() => {});
  };

  const thermalAccent =
    thermalMode === "sync_lock"
      ? "text-[#3B9EFF] border-[#3B9EFF]/40 bg-[#3B9EFF]/10"
      : thermalMode === "thermal_alert"
        ? "text-[#D99B38] border-[#D99B38]/40 bg-[#D99B38]/10"
        : "text-[#D93848] border-[#D93848]/40 bg-[#D93848]/10";

  return (
    <header className="h-11 bg-[#101218] border-b border-[#242936] flex items-center justify-between select-none shrink-0">
      {/* Left drag region: Fusion Core + YTEC Relic Identification */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-3 pl-3 pr-4 h-full flex-1 min-w-0"
      >
        <FusionCoreBadge mode={thermalMode} size={28} />
        <div data-tauri-drag-region className="flex items-center gap-2.5 min-w-0">
          <span
            data-tauri-drag-region
            className="text-xs font-semibold tracking-[0.18em] text-[#E6E8EE] uppercase truncate"
          >
            AI-RELIC
          </span>
          <span className="hidden md:inline text-[#32394B]">/</span>
          <span
            data-tauri-drag-region
            className="hidden md:inline text-[11px] tracking-[0.14em] text-[#8B93A7] uppercase truncate"
          >
            YKE TECHNOLOGIES
          </span>
          <span
            data-tauri-drag-region
            className={`hidden lg:inline-flex items-center px-2 py-0.5 text-[10px] font-mono-tabular uppercase tracking-wider border ${thermalAccent}`}
          >
            <span>{snapshot?.systemName ?? "HIP 88323"}</span>
          </span>
          <span
            data-tauri-drag-region
            title="Live Elite Dangerous Galactic Standard Time (UTC + 1286 years)"
            className="hidden xl:inline text-[10px] font-mono-tabular text-[#8B93A7] whitespace-nowrap"
          >
            {galacticUtc}
          </span>
        </div>
      </div>

      {/* Right controls: Account Pill + Local/Global Layer Switch + Native Window Controls */}
      <div className="flex items-center h-full">
        {profile && (
          <button
            type="button"
            onClick={() => setActiveView("profile")}
            title={`Account: ${profile.cmdrName}${profile.handle ? ` (@${profile.handle})` : ""} · Ship cap ${profile.shipCargoCapacity}t`}
            className="hidden lg:inline-flex items-center gap-1.5 mr-2.5 px-2 py-1 border border-[#242936] bg-[#090A0D] hover:border-[#3B9EFF]/60 text-[10px] font-mono-tabular transition-colors cursor-pointer"
          >
            {profile.avatarDataUrl ? (
              <img
                src={profile.avatarDataUrl}
                alt=""
                className="w-4 h-4 rounded-full object-cover border border-[#32394B] shrink-0"
              />
            ) : (
              <User
                className={`w-3 h-3 ${
                  profile.authProvider === "discord_ytec"
                    ? "text-[#6CC6FF]"
                    : "text-[#8B93A7]"
                }`}
              />
            )}
            <span className="text-[#EDF2FA] max-w-[120px] truncate">
              {profile.handle ? `@${profile.handle}` : profile.cmdrName}
            </span>
            <span
              className={`px-1 text-[9px] uppercase border ${
                profile.authProvider === "discord_ytec"
                  ? profile.approved
                    ? "border-[#3B9EFF]/50 text-[#6CC6FF] bg-[#3B9EFF]/10"
                    : "border-[#D99B38]/50 text-[#D99B38] bg-[#D99B38]/10"
                  : "border-[#32394B] text-[#8B93A7]"
              }`}
            >
              {profile.authProvider === "discord_ytec"
                ? profile.approved
                  ? profile.role
                  : "pending"
                : "local"}
            </span>
          </button>
        )}

        {/* Colony Event Notification Center */}
        <NotificationBell />

        {/* Iconized Settings Cogwheel (opens Settings Modal over active workspace) */}
        <button
          type="button"
          onClick={toggleSettingsOpen}
          title="Settings & Containment"
          aria-label="Settings"
          className={`mr-2 p-1.5 border transition-colors cursor-pointer ${
            settingsOpen
              ? "border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF]"
              : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]/60"
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {/* Dev-only UI Review Snapshot button + discrete right-click Gallery/Annotator menu (hidden in release builds) */}
        {inTauri && isDev && (
          <div ref={snapMenuRef} className="relative mr-2">
            <button
              type="button"
              disabled={snapBusy}
              onClick={() => {
                setSnapMenuOpen(false);
                void handleUiSnapshot(false);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setSnapMenuOpen((v) => !v);
              }}
              title="Left-click: Save screenshot (Ctrl+Shift+S) · Right-click: Gallery, Annotator & Layout X-Ray"
              aria-label="Save UI review screenshot"
              className={`relative p-1.5 border transition-colors cursor-pointer ${
                snapSaved
                  ? "border-[#4FB39A]/60 bg-[#4FB39A]/15 text-[#4FB39A]"
                  : xrayOn
                    ? "border-[#F5C97B]/70 bg-[#F5C97B]/15 text-[#F5C97B]"
                    : snapMenuOpen
                      ? "border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF]"
                      : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]/60"
              }`}
            >
              {snapSaved ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              {xrayOn && (
                <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#F5C97B]" />
              )}
            </button>

            {snapMenuOpen && (
              <div
                data-dev-xray-ignore="true"
                className="absolute right-0 top-full mt-1.5 w-56 bg-[#101218] border border-[#242936] shadow-2xl z-[70] py-1 font-mono-tabular text-[11px]"
              >
                <div className="px-2.5 py-1 text-[9px] uppercase tracking-[0.14em] text-[#5A6275] border-b border-[#242936]/80">
                  Dev Capture Tools
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSnapMenuOpen(false);
                    window.setTimeout(() => void handleUiSnapshot(false), 80);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#8B93A7]" />
                  <span>Capture View (Ctrl+Shift+S)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSnapMenuOpen(false);
                    window.setTimeout(() => void handleUiSnapshot(true), 100);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#F5C97B]" />
                  <span>Capture & Annotate Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSnapMenuOpen(false);
                    setAnnotatorStem(null);
                    setAnnotatorOpen(true);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
                >
                  <Images className="w-3.5 h-3.5 text-[#4FB39A]" />
                  <span>Open Capture Gallery</span>
                </button>
                <div className="my-1 border-t border-[#242936]/80" />
                <button
                  type="button"
                  onClick={() => {
                    toggleLayoutXray();
                    setSnapMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#F5C97B] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <LayoutGrid className="w-3.5 h-3.5 text-[#F5C97B]" />
                    <span>Layout X-Ray (Ctrl+Shift+X)</span>
                  </span>
                  <span
                    className={`px-1 text-[9px] uppercase border ${
                      xrayOn
                        ? "border-[#F5C97B]/70 bg-[#F5C97B]/15 text-[#F5C97B]"
                        : "border-[#242936] text-[#5A6275]"
                    }`}
                  >
                    {xrayOn ? "ON" : "OFF"}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {isDev && LayoutXrayOverlay && xrayOn && !annotatorOpen && (
          <Suspense fallback={null}>
            <LayoutXrayOverlay />
          </Suspense>
        )}

        {isDev && UiCaptureAnnotatorModal && annotatorOpen && (
          <Suspense fallback={null}>
            <UiCaptureAnnotatorModal
              open={annotatorOpen}
              initialStem={annotatorStem}
              onClose={() => setAnnotatorOpen(false)}
              onRequestCaptureNow={() => handleUiSnapshot(true)}
            />
          </Suspense>
        )}

        {/* UI Scale Control (Ctrl+- / Ctrl+= / Ctrl+0) for high-DPI & compact displays */}
        <div
          className="flex items-center mr-2 border border-[#242936] bg-[#090A0D] font-mono-tabular text-[10px]"
          title="UI Display Scale (Ctrl+- / Ctrl+= / Ctrl+0 to reset)"
        >
          <button
            type="button"
            onClick={() => stepUiScale(-1)}
            disabled={uiScale <= 0.75}
            aria-label="Zoom out UI"
            className="px-1.5 py-1 text-[#8B93A7] hover:text-[#EDF2FA] hover:bg-[#161922] disabled:opacity-35 cursor-pointer"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setUiScale(1)}
            title="Reset UI scale to 100%"
            className={`px-1.5 py-1 border-x border-[#242936] cursor-pointer ${
              uiScale === 1
                ? "text-[#8B93A7] hover:text-[#EDF2FA]"
                : "text-[#6CC6FF] bg-[#3B9EFF]/10"
            }`}
          >
            {Math.round(uiScale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => stepUiScale(1)}
            disabled={uiScale >= 1.25}
            aria-label="Zoom in UI"
            className="px-1.5 py-1 text-[#8B93A7] hover:text-[#EDF2FA] hover:bg-[#161922] disabled:opacity-35 cursor-pointer"
          >
            +
          </button>
        </div>

        <div
          className="flex items-center mr-2.5 border border-[#242936] bg-[#090A0D] p-0.5"
          title="Switch between Global YTEC server state and Local journal/sandbox state"
        >
          <button
            type="button"
            onClick={() => void setActiveLayer("global")}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-mono-tabular uppercase tracking-wider transition-colors cursor-pointer ${
              activeLayer === "global"
                ? "bg-[#3B9EFF]/20 text-[#6CC6FF] border border-[#3B9EFF]/50"
                : "text-[#8B93A7] hover:text-[#E6E8EE] border border-transparent"
            }`}
          >
            <Globe className="w-3 h-3" />
            <span>Global</span>
          </button>
          <button
            type="button"
            onClick={() => void setActiveLayer("local")}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-mono-tabular uppercase tracking-wider transition-colors cursor-pointer ${
              activeLayer === "local"
                ? "bg-[#EDF2FA]/15 text-[#EDF2FA] border border-[#EDF2FA]/55"
                : "text-[#8B93A7] hover:text-[#E6E8EE] border border-transparent"
            }`}
          >
            <HardDrive className="w-3 h-3" />
            <span>Local</span>
          </button>
        </div>

        <div className="flex items-center h-full border-l border-[#242936]">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize"
            className="h-full w-11 flex items-center justify-center text-[#8B93A7] hover:bg-[#161922] hover:text-[#E6E8EE] transition-colors cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label={maximized ? "Restore" : "Maximize"}
            className="h-full w-11 flex items-center justify-center text-[#8B93A7] hover:bg-[#161922] hover:text-[#E6E8EE] transition-colors cursor-pointer"
          >
            {maximized ? (
              <Copy className="w-3 h-3" />
            ) : (
              <Square className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="h-full w-11 flex items-center justify-center text-[#8B93A7] hover:bg-[#D93848] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
