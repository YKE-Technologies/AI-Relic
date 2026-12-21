import { useEffect, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Database,
  Keyboard,
  Palette,
  ShieldCheck,
  RefreshCw,
  FolderOpen,
  Cloud,
  Cpu,
  Lock,
  LogOut,
  User,
  Volume2,
  X,
} from "lucide-react";
import {
  getDevMcpStatus,
  setAiCoreEnabled,
  setDevMcpEnabled,
  setLocalOnlyMode,
  setYtecSupabaseConfig,
  signInDiscordYtec,
  signOutYtec,
  startAiCoreVerified,
  stopAiCore,
  syncGlobalState,
} from "../../lib/ipc";
import type { DevMcpStatus } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { SoundPacksPanel } from "./SoundPacksPanel";
import { KeybindsPanel } from "./KeybindsPanel";
import { UiCustomizationPanel } from "./UiCustomizationPanel";
import { YtecEmailAuthForm } from "../shell/YtecEmailAuthForm";

function formatDistanceLs(ls: number | null): string {
  if (ls === null) return "BARYCENTRE";
  if (ls === 0) return "0.00 LS";
  return `${ls.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS`;
}

function formatRadiusKm(radiusM: number | null): string {
  if (radiusM === null) return "--";
  return `${(radiusM / 1000).toLocaleString(undefined, { maximumFractionDigits: 0 })} km`;
}

export function SettingsPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const journalStatus = useAppStore((s) => s.journalStatus);
  const authStatus = useAppStore((s) => s.authStatus);
  const aiCoreStatus = useAppStore((s) => s.aiCoreStatus);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const loading = useAppStore((s) => s.loading);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const triggerJournalRescan = useAppStore((s) => s.triggerJournalRescan);
  const updateJournalPath = useAppStore((s) => s.updateJournalPath);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setAiCoreStatus = useAppStore((s) => s.setAiCoreStatus);

  const [customJournalPath, setCustomJournalPath] = useState("");
  const [rescanning, setRescanning] = useState(false);

  // Phase 6 Supabase / Discord state
  const [sbUrl, setSbUrl] = useState(authStatus?.ytec.supabaseUrl ?? "");
  const [sbAnon, setSbAnon] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncErr, setSyncErr] = useState<string | null>(null);

  // Phase 7 Opt-In Local AI Core state (prefilled with account's saved/pinned SHA-256 digests; stays OFF by default per account)
  const [binSha, setBinSha] = useState(
    aiCoreStatus?.pinnedBinarySha256 ??
      "623d1f00c4531e2bf5f23a54131297eb614f3c832444cf978b983caaf69c5f40"
  );
  const [modelSha, setModelSha] = useState(
    aiCoreStatus?.pinnedModelSha256 ??
      "5e8d147a625fc003ab3ae89f7088477bdaa71d6e98d621920590452ee45af695"
  );
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const [aiErr, setAiErr] = useState<string | null>(null);
  const [devMcp, setDevMcp] = useState<DevMcpStatus | null>(null);
  const [devMcpPort, setDevMcpPort] = useState("47321");
  const [devMcpCopied, setDevMcpCopied] = useState(false);
  const settingsTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const sec = useCollapsibleSet("settings.sections");

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    void getDevMcpStatus().then((st) => {
      setDevMcp(st);
      setDevMcpPort(String(st.port));
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSettingsOpen]);

  useEffect(() => {
    if (aiCoreStatus?.pinnedBinarySha256) {
      setBinSha(aiCoreStatus.pinnedBinarySha256);
    }
    if (aiCoreStatus?.pinnedModelSha256) {
      setModelSha(aiCoreStatus.pinnedModelSha256);
    }
  }, [aiCoreStatus?.pinnedBinarySha256, aiCoreStatus?.pinnedModelSha256]);

  const profile = snapshot?.activeProfile;

  const stars = snapshot?.bodies.filter((b) => b.bodyType === "Star") ?? [];
  const planets = snapshot?.bodies.filter((b) => b.bodyType === "Planet") ?? [];
  const landableCount = planets.filter((b) => b.landable).length;

  const accentBorder =
    activeLayer === "global" ? "border-[#3B9EFF]/40" : "border-[#D93848]/40";
  const accentText =
    activeLayer === "global" ? "text-[#6CC6FF]" : "text-[#F04E5E]";

  const ytec = authStatus?.ytec;

  return (
    <div
      className="fixed inset-0 z-[75] bg-[#07080B]/80 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setSettingsOpen(false);
      }}
    >
      <div className="w-full max-w-[980px] h-[84vh] bg-[#101218] border border-[#242936] shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Top Header */}
        <header className="h-11 px-4 border-b border-[#242936] bg-[#0E1016] flex items-center justify-between gap-3 shrink-0 font-mono-tabular">
          <div className="flex items-center gap-2.5 text-xs uppercase tracking-[0.16em] text-[#EDF2FA]">
            <span>Settings &amp; Containment</span>
            {profile && (
              <span className="text-[10px] text-[#8B93A7] normal-case">
                · CMDR {profile.cmdrName}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {profile && (
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setActiveView("profile");
                }}
                className="px-2 py-1 border border-[#242936] bg-[#090A0D] text-[10px] text-[#6CC6FF] hover:border-[#3B9EFF]/60 inline-flex items-center gap-1 cursor-pointer"
              >
                <User className="w-3 h-3" />
                <span>Profile &amp; Roster</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              title="Close Settings (Esc)"
              aria-label="Close Settings"
              className="p-1.5 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Modal Body: Left Category List + Right Single-Column Content */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside className="w-48 sm:w-52 border-r border-[#242936] bg-[#0E1016] p-2.5 flex flex-col gap-0.5 shrink-0 overflow-y-auto select-none font-mono-tabular">
            <div className="px-2 pt-1 pb-1.5 text-[9.5px] uppercase tracking-[0.16em] text-[#5A6275]">
              Preferences
            </div>
            {(
              [
                { id: "appearance", label: "Appearance", icon: Palette },
                { id: "audio", label: "Audio & Packs", icon: Volume2 },
                { id: "keybinds", label: "Keybinds", icon: Keyboard },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = settingsTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSettingsTab(t.id)}
                  className={`w-full px-2.5 py-2 text-left text-[11px] flex items-center gap-2 transition-colors cursor-pointer border-l-2 ${
                    active
                      ? "border-l-[#3B9EFF] bg-[#161922] text-[#EDF2FA]"
                      : "border-l-transparent text-[#8B93A7] hover:bg-[#161922]/60 hover:text-[#E6E8EE]"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-[#6CC6FF]" : "text-[#5A6275]"
                    }`}
                  />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}

            <div className="px-2 pt-3 pb-1.5 text-[9.5px] uppercase tracking-[0.16em] text-[#5A6275]">
              System &amp; Sync
            </div>
            {(
              [
                { id: "general", label: "Journals & Status", icon: FolderOpen },
                { id: "cloud", label: "YTEC Cloud", icon: Cloud },
                ...(import.meta.env.DEV
                  ? [{ id: "ai" as const, label: "AI Core (Nadir)", icon: Cpu }]
                  : []),
                { id: "baseline", label: "HIP 88323 Data", icon: Database },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = settingsTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSettingsTab(t.id)}
                  className={`w-full px-2.5 py-2 text-left text-[11px] flex items-center gap-2 transition-colors cursor-pointer border-l-2 ${
                    active
                      ? "border-l-[#3B9EFF] bg-[#161922] text-[#EDF2FA]"
                      : "border-l-transparent text-[#8B93A7] hover:bg-[#161922]/60 hover:text-[#E6E8EE]"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-[#6CC6FF]" : "text-[#5A6275]"
                    }`}
                  />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </aside>

          <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-5 bg-[#07080B]">
            <div className="max-w-[740px] mx-auto w-full space-y-4">
              {settingsTab === "appearance" && <UiCustomizationPanel />}
              {settingsTab === "audio" && <SoundPacksPanel />}
              {settingsTab === "keybinds" && <KeybindsPanel />}
              {settingsTab === "general" && (
              <>
      {/* Active Commander Profile Summary Link */}
      {profile && (
        <section className="bg-[#101218] border border-[#242936] px-4 py-3 flex flex-wrap items-center justify-between gap-3 font-mono-tabular">
          <div className="flex flex-wrap items-center gap-2.5 text-xs min-w-0">
            <User className="w-4 h-4 text-[#3B9EFF] shrink-0" />
            <span className="text-[#EDF2FA] font-semibold">
              CMDR {profile.cmdrName}
            </span>
            {profile.handle && (
              <span className="text-[#6CC6FF]">@{profile.handle}</span>
            )}
            <span
              className={`px-1.5 py-0.5 text-[9px] uppercase border ${
                profile.authProvider === "discord_ytec"
                  ? "border-[#3B9EFF]/50 bg-[#3B9EFF]/15 text-[#6CC6FF]"
                  : "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
              }`}
            >
              {profile.authProvider === "discord_ytec"
                ? `YTEC · ${profile.role}`
                : "LOCAL ARCHITECT"}
            </span>
            <span className="text-[11px] text-[#8B93A7]">
              {profile.shipCargoCapacity}t ({profile.defaultPadSize}) ·{" "}
              {profile.defaultSourcingLy} LY
              {profile.timezone ? ` · ${profile.timezone}` : ""}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveView("profile")}
            className="px-3 py-1.5 border border-[#32394B] bg-[#161922] hover:border-[#3B9EFF] text-[10px] uppercase text-[#EDF2FA] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <span>Edit Profile &amp; Roster</span>
            <ArrowRight className="w-3 h-3 text-[#6CC6FF]" />
          </button>
        </section>
      )}

      {/* Compact System & Security Posture Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className={`bg-[#101218] border ${accentBorder} p-4 space-y-1`}>
          <div className="flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-wider text-[#8B93A7]">
            <span>HIP 88323 System Baseline</span>
            <Database className={`w-3.5 h-3.5 ${accentText}`} />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-[#E6E8EE]">
            {loading ? "--" : `${snapshot?.bodies.length ?? 0} bodies · ${landableCount} landable`}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#8B93A7]">
            {stars.length} stars · {planets.length} worlds · {snapshot?.stations.length ?? 0} stations · {snapshot?.signals.length ?? 0} signals
          </div>
        </div>

        <div className="bg-[#101218] border border-[#242936] p-4 space-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-wider text-[#8B93A7]">
            <span>Privacy &amp; Sync Posture</span>
            <ShieldCheck className="w-3.5 h-3.5 text-[#4FB39A]" />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-[#E6E8EE]">
            {snapshot?.localOnlyMode ? "AIR-GAPPED" : "YTEC-ONLY"}
          </div>
          <label className="flex items-center gap-2 text-[11px] font-mono-tabular text-[#8B93A7] pt-0.5 cursor-pointer">
            <input
              type="checkbox"
              checked={snapshot?.localOnlyMode ?? false}
              onChange={async (e) => {
                await setLocalOnlyMode(e.target.checked);
                await refreshJournalStatus();
              }}
              className="accent-[#D93848]"
            />
            <span>Hard Local-Only Mode</span>
          </label>
        </div>
      </section>
      </>
      )}

      {/* Phase 6: Private YTEC Server Sync & Discord Sign-In */}
      {settingsTab === "cloud" && (
      <section className="bg-[#101218] border border-[#242936] p-4 space-y-3 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
            <Cloud className="w-4 h-4 text-[#3B9EFF]" />
            <span>YTEC Cloud Sync &amp; Auth</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 text-[10px] uppercase border ${
                ytec?.approved
                  ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                  : "border-[#8B93A7]/40 bg-[#161922] text-[#8B93A7]"
              }`}
            >
              {ytec?.signedIn
                ? `${ytec.role.toUpperCase()} (${ytec.approved ? "APPROVED" : "PENDING"})`
                : "NOT SIGNED IN"}
            </span>
            {ytec?.signedIn && (
              <>
                <button
                  type="button"
                  disabled={syncBusy || !ytec.approved}
                  onClick={async () => {
                    setSyncBusy(true);
                    setSyncErr(null);
                    try {
                      const res = await syncGlobalState();
                      setSyncMsg(
                        `Synced Global HIP 88323: ${res.plansPulled} plans, ${res.depotsPulled} depots, ${res.carriersPulled} carriers.`
                      );
                      await refreshJournalStatus();
                    } catch (e) {
                      setSyncErr(e instanceof Error ? e.message : String(e));
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                  className="px-2.5 py-1 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase cursor-pointer disabled:opacity-40"
                >
                  Sync Global State
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await signOutYtec();
                    setSyncMsg("Signed out of YTEC Global workspace.");
                    await refreshJournalStatus();
                  }}
                  className="px-2 py-1 border border-[#D93848]/40 text-[#F04E5E] text-[10px] uppercase flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
          <input
            type="text"
            value={sbUrl}
            onChange={(e) => setSbUrl(e.target.value)}
            placeholder="https://your-project.supabase.co"
            className="bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] placeholder:text-[#5A6275]"
          />
          <input
            type="password"
            value={sbAnon}
            onChange={(e) => setSbAnon(e.target.value)}
            placeholder={
              ytec?.configured
                ? "Anon key saved (enter to update)"
                : "Publishable Anon Key (public)"
            }
            className="bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] placeholder:text-[#5A6275]"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!sbUrl.trim() || !sbAnon.trim()}
              onClick={async () => {
                await setYtecSupabaseConfig(sbUrl, sbAnon);
                setSbAnon("");
                setSyncMsg("Private YTEC Supabase endpoint configured.");
                await refreshJournalStatus();
              }}
              className="px-3 py-1.5 border border-[#32394B] bg-[#161922] text-[10px] uppercase text-[#E6E8EE] whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              Save Config
            </button>
            <button
              type="button"
              disabled={syncBusy || !ytec?.configured}
              onClick={async () => {
                setSyncBusy(true);
                setSyncErr(null);
                setSyncMsg("Opening browser for Discord OAuth sign-in...");
                try {
                  await signInDiscordYtec();
                  setSyncMsg("Authenticated as approved YTEC member.");
                  await refreshJournalStatus();
                } catch (e) {
                  setSyncErr(e instanceof Error ? e.message : String(e));
                  setSyncMsg(null);
                } finally {
                  setSyncBusy(false);
                }
              }}
              className="flex-1 px-3 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              Sign in with Discord
            </button>
          </div>
        </div>

        {!ytec?.signedIn && (
          <div className="border-t border-[#242936] pt-3 space-y-2">
            <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
              Email &amp; Password Auth (No Discord Required)
            </div>
            <YtecEmailAuthForm
              compact
              disabled={syncBusy || !ytec?.configured}
              onSignedIn={async (message) => {
                setSyncErr(null);
                setSyncMsg(message);
                await refreshJournalStatus();
              }}
              onNotice={(notice) => {
                setSyncErr(null);
                setSyncMsg(notice);
              }}
              onError={(error) => {
                if (error) setSyncMsg(null);
                setSyncErr(error);
              }}
            />
          </div>
        )}

        <div className="text-[10px] text-[#8B93A7]">
          Schema migration ready at{" "}
          <code className="text-[#E6E8EE]">supabase/migrations/0001_ytec_core.sql</code>{" "}
          (strict Row-Level Security enforcing allowlisted{" "}
          <code className="text-[#E6E8EE]">approved = true</code> and{" "}
          <code className="text-[#E6E8EE]">architect</code>-only plan writes).
          {authStatus?.lastGlobalSyncAt
            ? ` Last sync: ${authStatus.lastGlobalSyncAt}`
            : ""}
        </div>

        {syncMsg && (
          <div className="p-2 border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[11px] text-[#4FB39A]">
            {syncMsg}
          </div>
        )}
        {syncErr && (
          <div className="p-2 border border-[#D93848]/50 bg-[#D93848]/10 text-[11px] text-[#FFD4D8]">
            {syncErr}
          </div>
        )}
      </section>
      )}

      {/* Local ED Journal Watcher & Live Pilot Telemetry */}
      {settingsTab === "general" && (
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-[#101218] border border-[#242936] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
              <FolderOpen className="w-3.5 h-3.5 text-[#3B9EFF]" />
              <span>Local ED Journal Watcher</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={`px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase border whitespace-nowrap ${
                  journalStatus?.watching
                    ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                    : "border-[#D99B38]/50 bg-[#D99B38]/15 text-[#D99B38]"
                }`}
              >
                {journalStatus?.watching ? "WATCHING" : "IDLE"}
              </span>
              <button
                type="button"
                disabled={rescanning}
                onClick={async () => {
                  setRescanning(true);
                  await triggerJournalRescan(false);
                  setRescanning(false);
                }}
                className="px-2 py-1 border border-[#242936] bg-[#090A0D] text-[10px] font-mono-tabular text-[#E6E8EE] hover:border-[#3B9EFF]/60 flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${rescanning ? "animate-spin" : ""}`}
                />
                <span>Rescan</span>
              </button>
              <button
                type="button"
                disabled={rescanning}
                title="Reset journal byte cursors and re-parse all local log files from the beginning"
                onClick={async () => {
                  setRescanning(true);
                  await triggerJournalRescan(true);
                  setRescanning(false);
                }}
                className="px-2 py-1 border border-[#32394B] bg-[#161922] text-[10px] font-mono-tabular text-[#8B93A7] hover:text-[#E6E8EE] hover:border-[#3B9EFF]/60 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                Full Re-Import
              </button>
            </div>
          </div>

          <div className="text-[11px] font-mono-tabular text-[#8B93A7] space-y-1">
            <div>
              DIR:{" "}
              <span className="text-[#E6E8EE]">
                {journalStatus?.journalPathLabel ?? "resolving..."}
              </span>
            </div>
            <div>
              TRACKED FILES:{" "}
              <span className="text-[#E6E8EE]">
                {journalStatus?.filesTracked ?? 0}
              </span>{" "}
              · CARRIERS:{" "}
              <span className="text-[#6CC6FF]">
                {snapshot?.carriers.length ?? 0}
              </span>{" "}
              · DEPOTS:{" "}
              <span className="text-[#D99B38]">
                {snapshot?.depots.length ?? 0}
              </span>
            </div>
          </div>

          <form
            className="flex items-center gap-2 pt-1"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!customJournalPath.trim()) return;
              await updateJournalPath(customJournalPath.trim());
              setCustomJournalPath("");
            }}
          >
            <input
              type="text"
              value={customJournalPath}
              onChange={(e) => setCustomJournalPath(e.target.value)}
              placeholder="Override journal folder path (optional)..."
              className="flex-1 bg-[#090A0D] border border-[#242936] px-2.5 py-1 text-[11px] font-mono-tabular text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
            />
            <button
              type="submit"
              className="px-2.5 py-1 border border-[#32394B] bg-[#161922] text-[10px] font-mono-tabular uppercase text-[#E6E8EE] hover:border-[#3B9EFF] cursor-pointer"
            >
              Apply
            </button>
          </form>
        </div>

        <div className="bg-[#101218] border border-[#242936] p-4 space-y-2.5 font-mono-tabular">
          <div className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
            Live Pilot &amp; HIP 88323 Signal Telemetry
          </div>
          <div className="grid grid-cols-2 gap-y-1 text-[11px]">
            <span className="text-[#8B93A7]">Commander / Ship</span>
            <span className="text-right text-[#E6E8EE] truncate">
              {snapshot?.pilot.cmdrName ?? "--"}
              {snapshot?.pilot.shipType ? ` · ${snapshot.pilot.shipType}` : ""}
            </span>
            <span className="text-[#8B93A7]">Current System</span>
            <span className="text-right text-[#E6E8EE] truncate">
              {snapshot?.pilot.currentSystem ?? "--"}
              {snapshot?.pilot.docked && snapshot.pilot.dockedStation
                ? ` (${snapshot.pilot.dockedStation})`
                : ""}
            </span>
            <span className="text-[#8B93A7]">Ship Cargo Hold</span>
            <span className="text-right text-[#E6E8EE]">
              {snapshot?.pilot.cargoCount ?? 0} t
            </span>
          </div>

          {(snapshot?.signals.length ?? 0) > 0 && (
            <div className="pt-2 border-t border-[#242936]/70">
              <button
                type="button"
                onClick={() => sec.toggle("signals")}
                className="w-full flex items-center justify-between text-[10px] uppercase tracking-wider text-[#8B93A7] hover:text-[#EDF2FA] mb-1 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1">
                  {sec.isCollapsed("signals") ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                  <span>
                    Detected HIP 88323 Installations &amp; Signals ({snapshot!.signals.length})
                  </span>
                </span>
                <span>{sec.isCollapsed("signals") ? "EXPAND" : "HIDE"}</span>
              </button>
              {!sec.isCollapsed("signals") && (
              <div className="flex flex-wrap gap-1.5">
                {snapshot!.signals.map((sig) => (
                  <span
                    key={sig.signalKey}
                    className="px-1.5 py-0.5 text-[10px] bg-[#090A0D] border border-[#242936] text-[#E6E8EE]"
                  >
                    {sig.signalName}
                    {sig.signalType ? (
                      <span className="text-[#5A6275]"> [{sig.signalType}]</span>
                    ) : null}
                  </span>
                ))}
              </div>
              )}
            </div>
          )}
        </div>
      </section>
      )}

      {/* Phase 7: Opt-In Local AI Relic Core (Strictly OFF by default) */}
      {settingsTab === "ai" && (
      <section className="bg-[#101218] border border-[#242936] p-4 space-y-3 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => sec.toggle("ai_core")}
            className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
          >
            {sec.isCollapsed("ai_core") ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
            )}
            <Cpu className="w-4 h-4 text-[#D93848]" />
            <span>Opt-In Local AI Core (Nadir · Off By Default)</span>
          </button>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[11px] text-[#E6E8EE] cursor-pointer">
              <input
                type="checkbox"
                checked={aiCoreStatus?.enabled ?? false}
                onChange={async (e) => {
                  setAiErr(null);
                  setAiMsg(null);
                  const next = e.target.checked;
                  const st = await setAiCoreEnabled(next);
                  setAiCoreStatus(st);
                  setAiMsg(
                    next
                      ? "Nadir tab enabled and persisted locally for this account."
                      : "Nadir tab hidden and local sidecar disabled for this account."
                  );
                }}
                className="accent-[#3B9EFF]"
              />
              <span>Enable Nadir Tab (This Account)</span>
            </label>
            <select
              value={aiCoreStatus?.computeMode ?? "cpu"}
              disabled={!aiCoreStatus?.enabled}
              onChange={async (e) => {
                const st = await setAiCoreEnabled(
                  aiCoreStatus?.enabled ?? false,
                  e.target.value as "cpu" | "vulkan"
                );
                setAiCoreStatus(st);
              }}
              className="bg-[#090A0D] border border-[#242936] px-2 py-1 text-[10px] text-[#E6E8EE] disabled:opacity-40"
            >
              <option value="cpu">CPU Only (Zero ED VRAM impact)</option>
              <option value="vulkan">Vulkan GPU Offload</option>
            </select>
            {aiCoreStatus?.enabled && (
              <button
                type="button"
                onClick={() => setActiveView("relic")}
                className="px-2.5 py-1 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Nadir</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {!sec.isCollapsed("ai_core") && (
        <>
        <div className="text-[11px] text-[#8B93A7] flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            STATE:{" "}
            <strong
              className={
                aiCoreStatus?.running
                  ? "text-[#4FB39A]"
                  : aiCoreStatus?.starting
                    ? "text-[#D99B38]"
                    : "text-[#8B93A7]"
              }
            >
              {aiCoreStatus?.running
                ? `RUNNING (${aiCoreStatus.boundEndpoint})`
                : aiCoreStatus?.starting
                  ? "VERIFYING SHA-256 & STARTING..."
                  : "STANDBY (0 PROCESSES)"}
            </strong>
          </span>
          <span>
            BINARY: {aiCoreStatus?.binaryPresent ? "PRESENT" : "NOT INSTALLED"}
          </span>
          <span>
            GGUF: {aiCoreStatus?.modelPresent ? "PRESENT" : "NOT INSTALLED"}
          </span>
          <span>
            LORE VAULT: {aiCoreStatus?.vaultPresent ? "PRESENT" : "OPTIONAL"}
          </span>
          <span>
            SCOPE:{" "}
            <strong className="text-[#E6E8EE]">
              {profile?.handle ? `@${profile.handle}` : profile?.cmdrName ?? "LOCAL"} (LOCAL PERSISTENT)
            </strong>
          </span>
        </div>

        {aiCoreStatus?.enabled && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] pt-1">
            <input
              type="text"
              value={binSha}
              onChange={(e) => setBinSha(e.target.value)}
              placeholder="Pinned llama-server.exe SHA-256 (64 hex)..."
              className="bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] placeholder:text-[#5A6275]"
            />
            <input
              type="text"
              value={modelSha}
              onChange={(e) => setModelSha(e.target.value)}
              placeholder="Pinned GGUF weights SHA-256 (64 hex)..."
              className="bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] placeholder:text-[#5A6275]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  setAiErr(null);
                  setAiMsg(null);
                  try {
                    const st = await startAiCoreVerified(binSha, modelSha);
                    setAiCoreStatus(st);
                    setAiMsg("Verified sidecar bound on 127.0.0.1 with session bearer token.");
                  } catch (e) {
                    setAiErr(e instanceof Error ? e.message : String(e));
                  }
                }}
                className="flex-1 px-3 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] text-[10px] uppercase cursor-pointer"
              >
                Verify &amp; Start
              </button>
              {aiCoreStatus.running && (
                <button
                  type="button"
                  onClick={async () => {
                    const st = await stopAiCore();
                    setAiCoreStatus(st);
                    setAiMsg("AI Relic Core sidecar stopped.");
                  }}
                  className="px-3 py-1.5 border border-[#D93848]/50 text-[#F04E5E] text-[10px] uppercase cursor-pointer"
                >
                  Stop
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5 text-[10px] text-[#5A6275]">
          <Lock className="w-3 h-3 shrink-0" />
          <span>
            Sandbox Whitelist: focus_body, set_map_epoch, query_depot_bottleneck,
            simulate_slot_plan, query_carrier_staging (No shell / no filesystem writes).
          </span>
        </div>

        {aiMsg && (
          <div className="p-2 border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[11px] text-[#4FB39A]">
            {aiMsg}
          </div>
        )}
        {(aiErr ?? aiCoreStatus?.lastError) && (
          <div className="p-2 border border-[#D93848]/50 bg-[#D93848]/10 text-[11px] text-[#FFD4D8]">
            {aiErr ?? aiCoreStatus?.lastError}
          </div>
        )}

        {import.meta.env.DEV && devMcp?.available && (
          <div className="mt-3 pt-3 border-t border-[#242936] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] uppercase tracking-[0.14em] text-[#EDF2FA]">
                Dev MCP Server (Localhost Only · Stripped In Release)
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] cursor-pointer text-[#E6E8EE]">
                <input
                  type="checkbox"
                  checked={devMcp.enabled}
                  onChange={async (e) => {
                    setAiErr(null);
                    try {
                      const parsedPort = Math.max(
                        1024,
                        Math.min(65535, Number.parseInt(devMcpPort, 10) || 47321)
                      );
                      const st = await setDevMcpEnabled(e.target.checked, parsedPort);
                      setDevMcp(st);
                    } catch (err) {
                      setAiErr(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="accent-[#4FB39A]"
                />
                <span>{devMcp.running ? "LISTENING" : "OFF (DEFAULT)"}</span>
              </label>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
              <div className="bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#8B93A7] flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase">Port</span>
                <input
                  type="text"
                  value={devMcpPort}
                  disabled={devMcp.running}
                  onChange={(e) => setDevMcpPort(e.target.value)}
                  className="w-20 bg-transparent text-right text-[#E6E8EE] focus:outline-none disabled:opacity-60"
                />
              </div>
              <div className="bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#8B93A7] truncate">
                {devMcp.endpoint ?? `http://127.0.0.1:${devMcpPort}/mcp`}
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(devMcp.bearerToken);
                  setDevMcpCopied(true);
                  window.setTimeout(() => setDevMcpCopied(false), 1800);
                }}
                className="px-2.5 py-1.5 border border-[#32394B] bg-[#161922] text-[10px] uppercase text-[#E6E8EE] hover:border-[#4FB39A] cursor-pointer"
              >
                {devMcpCopied ? "Bearer Token Copied" : "Copy Session Bearer Token"}
              </button>
            </div>
            <div className="text-[10px] text-[#5A6275]">
              Exposed Dev Tools: get_hip88323_context, query_nadir, read_relic_forum, post_relic_forum (127.0.0.1 only).
            </div>
          </div>
        )}
        </>
        )}
      </section>
      )}

      {/* HIP 88323 Verified SI Orbital Table */}
      {settingsTab === "baseline" && (
      <section className="bg-[#101218] border border-[#242936] flex flex-col">
        <button
          type="button"
          onClick={() => sec.toggle("baseline_table")}
          className="px-4 py-2.5 flex items-center justify-between text-left hover:bg-[#161922]/60 cursor-pointer"
        >
          <div className="inline-flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#E6E8EE]">
            {sec.isCollapsed("baseline_table") ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
            )}
            <span>
              HIP 88323 Verified SI Orbital Baseline Table ({snapshot?.bodies.length ?? 0} nodes)
            </span>
          </div>
          <div className="text-[10px] font-mono-tabular text-[#8B93A7]">
            {sec.isCollapsed("baseline_table")
              ? "EXPAND TABLE"
              : `DB: ${snapshot?.dbLocationLabel ?? "..."}`}
          </div>
        </button>

        {!sec.isCollapsed("baseline_table") && (
        <div className="border-t border-[#242936] overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
            <thead className="sticky top-0 bg-[#161922] text-[#8B93A7] uppercase text-[10px] tracking-wider border-b border-[#242936]">
              <tr>
                <th className="py-2 px-3">ID</th>
                <th className="py-2 px-3">Body</th>
                <th className="py-2 px-3">Class</th>
                <th className="py-2 px-3">Parent</th>
                <th className="py-2 px-3 text-right">Dist (LS)</th>
                <th className="py-2 px-3 text-right">Radius</th>
                <th className="py-2 px-3 text-right">Temp (K)</th>
                <th className="py-2 px-3 text-center">Flags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242936]/50">
              {(snapshot?.bodies ?? []).map((b) => {
                const isStar = b.bodyType === "Star";
                const isBary = b.bodyType === "Barycentre";
                const tempColor = isStar
                  ? (b.surfaceTempK ?? 0) > 5500
                    ? "text-[#6CC6FF]"
                    : "text-[#F04E5E]"
                  : "text-[#8B93A7]";

                return (
                  <tr
                    key={b.bodyId}
                    className="hover:bg-[#161922]/80 transition-colors"
                  >
                    <td className="py-1.5 px-3 text-[#5A6275]">{b.bodyId}</td>
                    <td
                      className={`py-1.5 px-3 font-medium ${
                        isStar
                          ? "text-[#EDF2FA]"
                          : isBary
                            ? "text-[#8B93A7] italic"
                            : "text-[#E6E8EE]"
                      }`}
                    >
                      {b.name}
                    </td>
                    <td className="py-1.5 px-3 text-[#8B93A7]">
                      {b.subType ?? b.bodyType}
                    </td>
                    <td className="py-1.5 px-3 text-[#8B93A7]">
                      {b.parentType}:{b.parentId}
                    </td>
                    <td className="py-1.5 px-3 text-right text-[#E6E8EE]">
                      {formatDistanceLs(b.distanceToArrivalLs)}
                    </td>
                    <td className="py-1.5 px-3 text-right text-[#8B93A7]">
                      {formatRadiusKm(b.radiusM)}
                    </td>
                    <td className={`py-1.5 px-3 text-right ${tempColor}`}>
                      {b.surfaceTempK != null
                        ? `${Math.round(b.surfaceTempK)} K`
                        : "--"}
                    </td>
                    <td className="py-1.5 px-3 text-center">
                      <span className="inline-flex items-center gap-1">
                        {b.landable && (
                          <span className="px-1.5 py-0.2 bg-[#4FB39A]/15 text-[#4FB39A] border border-[#4FB39A]/35 text-[9px]">
                            LAND
                          </span>
                        )}
                        {b.rings.length > 0 && (
                          <span className="px-1.5 py-0.2 bg-[#3B9EFF]/15 text-[#6CC6FF] border border-[#3B9EFF]/35 text-[9px]">
                            RING×{b.rings.length}
                          </span>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}
      </section>
      )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
