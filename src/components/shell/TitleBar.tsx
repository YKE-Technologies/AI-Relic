import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Headphones,
  HeadphoneOff,
  Minus,
  Square,
  Copy,
  X,
  Globe,
  HardDrive,
  Settings,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import { isTauriRuntime } from "../../lib/ipc";
import {
  loadSoundEnginePrefs,
  saveSoundEnginePrefs,
  subscribeSoundEnginePrefs,
  type SoundEnginePrefs,
} from "../../lib/notifications/soundEngine";
import { formatGalacticUtc } from "../../lib/orbital/galacticTime";
import { reportWindowMaximized } from "../../lib/telemetry/appContext";
import { useAppStore } from "../../store/appStore";
import { FusionCoreBadge } from "./FusionCoreBadge";
import { NotificationBell } from "./NotificationBell";

export function TitleBar() {
  const snapshot = useAppStore((s) => s.snapshot);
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
  const [soundPrefs, setSoundPrefs] = useState<SoundEnginePrefs>(() =>
    loadSoundEnginePrefs()
  );
  const [galacticUtc, setGalacticUtc] = useState<string>(() =>
    formatGalacticUtc()
  );

  const inTauri = isTauriRuntime();

  useEffect(() => {
    return subscribeSoundEnginePrefs(() =>
      setSoundPrefs(loadSoundEnginePrefs())
    );
  }, []);

  const toggleMusicMute = () => {
    const cur = loadSoundEnginePrefs();
    saveSoundEnginePrefs({ ...cur, musicEnabled: !cur.musicEnabled });
  };

  const toggleSfxMute = () => {
    const cur = loadSoundEnginePrefs();
    saveSoundEnginePrefs({ ...cur, enabled: !cur.enabled });
  };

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

        {/* Quick Music & SFX Mute/Unmute Toggles */}
        <button
          type="button"
          onClick={toggleMusicMute}
          title={
            soundPrefs.musicEnabled
              ? "Mute Ambient Music"
              : "Unmute Ambient Music"
          }
          aria-label="Toggle ambient music"
          className={`mr-1.5 p-1.5 border transition-colors cursor-pointer ${
            soundPrefs.musicEnabled
              ? "border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF]"
              : "border-[#242936] bg-[#090A0D] text-[#5A6275] hover:text-[#8B93A7] hover:border-[#32394B]"
          }`}
        >
          {soundPrefs.musicEnabled ? (
            <Headphones className="w-3.5 h-3.5" />
          ) : (
            <HeadphoneOff className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={toggleSfxMute}
          title={soundPrefs.enabled ? "Mute Sound Effects" : "Unmute Sound Effects"}
          aria-label="Toggle sound effects"
          className={`mr-2 p-1.5 border transition-colors cursor-pointer ${
            soundPrefs.enabled
              ? "border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF]"
              : "border-[#242936] bg-[#090A0D] text-[#5A6275] hover:text-[#8B93A7] hover:border-[#32394B]"
          }`}
        >
          {soundPrefs.enabled ? (
            <Volume2 className="w-3.5 h-3.5" />
          ) : (
            <VolumeX className="w-3.5 h-3.5" />
          )}
        </button>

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
