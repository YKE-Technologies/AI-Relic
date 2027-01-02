import { useEffect, useState } from "react";
import {
  Activity,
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
  Search,
  SlidersHorizontal,
  User,
  Volume2,
  X,
} from "lucide-react";
import {
  setAiCoreEnabled,
  setLocalOnlyMode,
  setYtecSupabaseConfig,
  signInDiscordYtec,
  signOutYtec,
  startAiCoreVerified,
  stopAiCore,
  setAiResourceBudget,
  syncGlobalState,
} from "../../lib/ipc";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { APP_BUILD_PROFILE, IS_DEV_BRIDGE_BUILD } from "../../lib/buildFlags";
import { shouldListAiCoreSettingsTab } from "../../lib/ai/zeroAiMode";
import { DiagnosticsPanel } from "./DiagnosticsPanel";
import { ControlBridgePanel } from "./ControlBridgePanel";
import { PilotWalkthroughModal } from "../shell/PilotWalkthroughModal";
import { LLAMA_SERVER_B13304_SHA256, NADIR_V2_MODEL_SHA256 } from "../../lib/relic/conversationMemory";
import { RELIC_TOOL_WHITELIST } from "../../lib/relic/tools";
import {
  DEFAULT_IDLE_UNLOAD_MINUTES,
  DEFAULT_VRAM_FLOOR_MIB,
  defaultThreadCap,
  sidecarDisplayLabel,
  sidecarDisplayState,
} from "../../lib/ai/resourceBudget";
import { AiGate } from "../ai/AiGate";
import { NadirCharterDisclosure } from "../relic/NadirCharterPanel";
import { NadirDomainIntelPanel } from "../relic/NadirDomainIntelPanel";
import { NadirMoonshotPanel } from "../relic/NadirMoonshotPanel";
import { useAppStore } from "../../store/appStore";
import { SoundPacksPanel } from "./SoundPacksPanel";
import { ShipVoiceSettingsPanel } from "../ai/ShipVoiceSettingsPanel";
import { KeybindsPanel } from "./KeybindsPanel";
import { UiCustomizationPanel } from "./UiCustomizationPanel";
import { SettingsOverviewPanel } from "./SettingsOverviewPanel";
import { FrontierCapiPanel } from "./FrontierCapiPanel";
import { DiscordRelayPanel } from "./DiscordRelayPanel";
import { AppUpdatesPanel } from "./AppUpdatesPanel";
import { LocalDirectoriesPanel } from "./LocalDirectoriesPanel";
import { LanguageAndTranslationPanel } from "./LanguageAndTranslationPanel";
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
  const autoFollowInGameSystem = useAppStore((s) => s.autoFollowInGameSystem);
  const autoFollowStatus = useAppStore((s) => s.autoFollowStatus);
  const setAutoFollowInGameSystem = useAppStore((s) => s.setAutoFollowInGameSystem);
  const reopenFirstRunGuideCard = useAppStore((s) => s.reopenFirstRunGuideCard);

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
      LLAMA_SERVER_B13304_SHA256
  );
  const [modelSha, setModelSha] = useState(
    aiCoreStatus?.pinnedModelSha256 ??
      NADIR_V2_MODEL_SHA256
  );
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const [aiErr, setAiErr] = useState<string | null>(null);
  // Plan 29 resource budget drafts (empty thread cap = automatic)
  const [budgetThreads, setBudgetThreads] = useState("");
  const [budgetIdleMin, setBudgetIdleMin] = useState(String(DEFAULT_IDLE_UNLOAD_MINUTES));
  const [budgetVramFloor, setBudgetVramFloor] = useState(String(DEFAULT_VRAM_FLOOR_MIB));
  const [budgetLoadedFor, setBudgetLoadedFor] = useState<string | null>(null);
  const settingsTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const sec = useCollapsibleSet("settings.sections");
  const [settingsSearch, setSettingsSearch] = useState("");
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const showingOverview = overviewOpen || settingsSearch.trim().length > 0;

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

  useEffect(() => {
    if (!aiCoreStatus?.enabled) return;
    const key = [
      aiCoreStatus.accountUserId ?? "",
      aiCoreStatus.threadCapOverride ?? "",
      aiCoreStatus.idleUnloadMinutes ?? "",
      aiCoreStatus.vramFloorMib ?? "",
    ].join("|");
    if (key === budgetLoadedFor) return;
    setBudgetLoadedFor(key);
    setBudgetThreads(aiCoreStatus.threadCapOverride ? String(aiCoreStatus.threadCapOverride) : "");
    setBudgetIdleMin(String(aiCoreStatus.idleUnloadMinutes ?? DEFAULT_IDLE_UNLOAD_MINUTES));
    setBudgetVramFloor(String(aiCoreStatus.vramFloorMib ?? DEFAULT_VRAM_FLOOR_MIB));
  }, [
    aiCoreStatus?.enabled,
    aiCoreStatus?.accountUserId,
    aiCoreStatus?.threadCapOverride,
    aiCoreStatus?.idleUnloadMinutes,
    aiCoreStatus?.vramFloorMib,
    budgetLoadedFor,
  ]);

  const profile = snapshot?.activeProfile;
  const activeSystemName = snapshot?.systemName?.trim() || "";
  const activeSystemLabel = activeSystemName || "Active System";
  const baselineTabLabel = activeSystemName ? `${activeSystemName} Data` : "System Data";

  const stars = snapshot?.bodies.filter((b) => b.bodyType === "Star") ?? [];
  const planets = snapshot?.bodies.filter((b) => b.bodyType === "Planet") ?? [];
  const landableCount = planets.filter((b) => b.landable).length;

  const accentBorder =
    activeLayer === "global" ? "border-accent/40" : "border-status-critical/40";
  const accentText =
    activeLayer === "global" ? "text-accent-hi" : "text-status-warning";

  const ytec = authStatus?.ytec;

  return (
    <div
      className="fixed inset-0 z-[75] bg-surface-canvas/80 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setSettingsOpen(false);
      }}
    >
      <div className="w-full max-w-[980px] h-[84vh] relic-panel relic-hud-frame shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Top Header */}
        <header className="h-11 px-4 border-b border-hairline bg-surface-inset flex items-center justify-between gap-3 shrink-0 font-mono-tabular">
          <div className="flex items-center gap-2.5 text-xs uppercase tracking-[0.16em] text-ink">
            <span>Settings &amp; Containment</span>
            {profile && (
              <span className="text-caption text-ink-secondary normal-case">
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
                className="px-2 py-1 border border-hairline bg-surface-canvas text-caption text-accent-hi hover:border-accent/60 inline-flex items-center gap-1 cursor-pointer"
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
              className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Modal Body: Left Category List + Right Single-Column Content */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside className="w-48 sm:w-52 border-r border-hairline bg-surface-inset p-2.5 flex flex-col gap-0.5 shrink-0 overflow-y-auto select-none font-mono-tabular">
            <div className="px-1 pb-2 space-y-1.5">
              <div className="relative">
                <Search className="w-3 h-3 text-ink-muted absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={settingsSearch}
                  onChange={(e) => setSettingsSearch(e.target.value)}
                  placeholder="Search settings..."
                  aria-label="Search settings"
                  className="w-full pl-6 pr-2 py-1 bg-surface-canvas border border-hairline text-caption text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                />
              </div>
              <button
                type="button"
                onClick={() => setOverviewOpen(true)}
                className={`w-full px-2 py-1.5 text-left text-caption flex items-center gap-2 transition-colors cursor-pointer border-l-2 ${
                  showingOverview
                    ? "border-l-accent bg-surface-elevated text-ink"
                    : "border-l-transparent text-ink-secondary hover:bg-surface-hover/60 hover:text-ink"
                }`}
              >
                <SlidersHorizontal
                  className={`w-3.5 h-3.5 shrink-0 ${
                    showingOverview ? "text-accent-hi" : "text-ink-muted"
                  }`}
                />
                <span className="truncate">All Settings</span>
              </button>
            </div>
            <div className="px-2 pt-1 pb-1.5 text-caption uppercase tracking-[0.16em] text-ink-muted">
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
              const active = !showingOverview && settingsTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setOverviewOpen(false);
                    setSettingsSearch("");
                    setSettingsTab(t.id);
                  }}
                  className={`w-full px-2.5 py-2 text-left text-caption flex items-center gap-2 transition-colors cursor-pointer border-l-2 ${
                    active
                      ? "border-l-accent bg-surface-elevated text-ink"
                      : "border-l-transparent text-ink-secondary hover:bg-surface-hover/60 hover:text-ink"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-accent-hi" : "text-ink-muted"
                    }`}
                  />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}

            <div className="px-2 pt-3 pb-1.5 text-caption uppercase tracking-[0.16em] text-ink-muted">
              System &amp; Sync
            </div>
            {(
              [
                { id: "general", label: "Journals & Status", icon: FolderOpen },
                { id: "cloud", label: "YTEC Cloud", icon: Cloud },
                // Plan 35 M35.1: listed in release builds too — holds the master Zero-AI Mode switch
                ...(shouldListAiCoreSettingsTab()
                  ? [{ id: "ai" as const, label: "AI Core (Nadir)", icon: Cpu }]
                  : []),
                { id: "baseline", label: baselineTabLabel, icon: Database },
                { id: "diagnostics", label: "Diagnostics", icon: Activity },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = !showingOverview && settingsTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setOverviewOpen(false);
                    setSettingsSearch("");
                    setSettingsTab(t.id);
                  }}
                  className={`w-full px-2.5 py-2 text-left text-caption flex items-center gap-2 transition-colors cursor-pointer border-l-2 ${
                    active
                      ? "border-l-accent bg-surface-elevated text-ink"
                      : "border-l-transparent text-ink-secondary hover:bg-surface-hover/60 hover:text-ink"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? "text-accent-hi" : "text-ink-muted"
                    }`}
                  />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </aside>

          <div className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 sm:p-5 pb-8 bg-surface-canvas relic-settings-scroll">
            <div className="max-w-[740px] mx-auto w-full space-y-4">
              {showingOverview && (
                <SettingsOverviewPanel
                  query={settingsSearch}
                  onQueryChange={setSettingsSearch}
                  includeAiTab={shouldListAiCoreSettingsTab()}
                  aiEnabled={Boolean(aiCoreStatus?.enabled)}
                  onJumpToTab={(tab) => {
                    setOverviewOpen(false);
                    setSettingsSearch("");
                    setSettingsTab(tab);
                  }}
                />
              )}
              {!showingOverview && settingsTab === "appearance" && <UiCustomizationPanel />}
              {!showingOverview && settingsTab === "diagnostics" && (
                <>
                  <div className="relic-panel relic-hud-frame px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-caption">
                    <span className="uppercase tracking-[0.14em] text-ink-secondary">
                      Build Isolation Profile
                    </span>
                    <span
                      className={`px-2 py-0.5 border uppercase ${
                        APP_BUILD_PROFILE === "main"
                          ? "border-status-complete/55 bg-status-complete/15 text-status-complete"
                          : APP_BUILD_PROFILE === "lab"
                            ? "border-status-active/55 bg-status-active/15 text-status-active"
                            : "border-accent/55 bg-accent/15 text-accent-hi"
                      }`}
                    >
                      {APP_BUILD_PROFILE === "main"
                        ? "Main Release · Zero-AI Isolated"
                        : APP_BUILD_PROFILE === "lab"
                          ? "Lab Build · AI + Bridge Compiled"
                          : "Dev Build · Bridge Compiled · AI Excluded"}
                    </span>
                  </div>
                  {IS_DEV_BRIDGE_BUILD && <ControlBridgePanel />}
                  <DiagnosticsPanel />
                </>
              )}
              {!showingOverview && settingsTab === "audio" && (
                <>
                  <SoundPacksPanel />
                  {/* Plan 35 M35.3a — Layer 1 ship voice (works in Zero-AI Mode) */}
                  <ShipVoiceSettingsPanel />
                </>
              )}
              {!showingOverview && settingsTab === "keybinds" && <KeybindsPanel />}
              {!showingOverview && settingsTab === "general" && (
              <>
      <AppUpdatesPanel />
      <details className="relic-panel relic-hud-frame p-3 font-mono-tabular">
        <summary className="text-xs uppercase tracking-[0.14em] text-ink cursor-pointer select-none">
          Language Packs &amp; E2EE Comms Translation
        </summary>
        <div className="pt-3">
          <LanguageAndTranslationPanel />
        </div>
      </details>
      <details className="relic-panel relic-hud-frame p-3 font-mono-tabular">
        <summary className="text-xs uppercase tracking-[0.14em] text-ink cursor-pointer select-none">
          Local Directories &amp; Storage Paths
        </summary>
        <div className="pt-3">
          <LocalDirectoriesPanel />
        </div>
      </details>
      {/* Active Commander Profile Summary Link */}
      {profile && (
        <section className="relic-panel relic-hud-frame px-4 py-3 flex flex-wrap items-center justify-between gap-3 font-mono-tabular">
          <div className="flex flex-wrap items-center gap-2.5 text-xs min-w-0">
            <User className="w-4 h-4 text-accent shrink-0" />
            <span className="text-ink font-semibold">
              CMDR {profile.cmdrName}
            </span>
            {profile.handle && (
              <span className="text-accent-hi">@{profile.handle}</span>
            )}
            <span
              className={`px-1.5 py-0.5 text-caption uppercase border ${
                profile.authProvider === "discord_ytec"
                  ? "border-accent/50 bg-accent/15 text-accent-hi"
                  : "border-status-complete/50 bg-status-complete/15 text-status-complete"
              }`}
            >
              {profile.authProvider === "discord_ytec"
                ? `YTEC · ${profile.role}`
                : "LOCAL ARCHITECT"}
            </span>
            <span className="text-caption text-ink-secondary">
              {profile.shipCargoCapacity}t ({profile.defaultPadSize}) ·{" "}
              {profile.defaultSourcingLy} LY
              {profile.timezone ? ` · ${profile.timezone}` : ""}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveView("profile")}
            className="px-3 py-1.5 border border-line-strong bg-surface-elevated hover:border-accent text-caption uppercase text-ink inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <span>Edit Profile &amp; Roster</span>
            <ArrowRight className="w-3 h-3 text-accent-hi" />
          </button>
        </section>
      )}

      {/* Compact System & Security Posture Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className={`bg-surface-panel border ${accentBorder} p-4 space-y-1`}>
          <div className="flex items-center justify-between text-caption font-mono-tabular uppercase tracking-wider text-ink-secondary">
            <span>{activeSystemLabel} System Baseline</span>
            <Database className={`w-3.5 h-3.5 ${accentText}`} />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-ink">
            {loading ? "--" : `${snapshot?.bodies.length ?? 0} bodies · ${landableCount} landable`}
          </div>
          <div className="text-caption font-mono-tabular text-ink-secondary">
            {stars.length} stars · {planets.length} worlds · {snapshot?.stations.length ?? 0} stations · {snapshot?.signals.length ?? 0} signals
          </div>
        </div>

        <div className="relic-panel relic-hud-frame p-4 space-y-1">
          <div className="flex items-center justify-between text-caption font-mono-tabular uppercase tracking-wider text-ink-secondary">
            <span>Privacy &amp; Sync Posture</span>
            <ShieldCheck className="w-3.5 h-3.5 text-status-complete" />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-ink">
            {snapshot?.localOnlyMode ? "AIR-GAPPED" : "YTEC-ONLY"}
          </div>
          <label className="flex items-center gap-2 text-caption font-mono-tabular text-ink-secondary pt-0.5 cursor-pointer">
            <input
              type="checkbox"
              checked={snapshot?.localOnlyMode ?? false}
              onChange={async (e) => {
                await setLocalOnlyMode(e.target.checked);
                await refreshJournalStatus();
              }}
              className="accent-status-critical"
            />
            <span>Hard Local-Only Mode</span>
          </label>
        </div>
      </section>
      </>
      )}

      {/* Phase 6 / Plan 64: User-Facing Account Card & Advanced Server Disclosure */}
      {!showingOverview && settingsTab === "cloud" && (
      <section className="relic-panel relic-hud-frame p-4 space-y-4 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Cloud className="w-4 h-4 text-accent" />
            <span>Account &amp; Squadron Sync</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 text-caption uppercase border ${
                ytec?.signedIn && ytec.approved
                  ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                  : "border-ink-secondary/40 bg-surface-elevated text-ink-secondary"
              }`}
            >
              {ytec?.signedIn
                ? ytec.approved
                  ? "Approved"
                  : "Waiting for approval"
                : "Not signed in"}
            </span>
            {ytec?.signedIn ? (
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
                        `Synced Global State: ${res.plansPulled} plans, ${res.depotsPulled} depots, ${res.carriersPulled} carriers.`
                      );
                      await refreshJournalStatus();
                    } catch (e) {
                      setSyncErr(e instanceof Error ? e.message : String(e));
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                  className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-caption uppercase cursor-pointer disabled:opacity-40"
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
                  className="px-2 py-1 border border-status-critical/40 text-status-warning text-caption uppercase flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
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
                className="px-3 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-caption uppercase whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                Sign in with Discord
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-caption">
          <div className="bg-surface-canvas border border-hairline px-3 py-2 space-y-0.5">
            <div className="text-micro uppercase tracking-wider text-ink-muted">
              Account Status
            </div>
            <div className="text-ink font-semibold">
              {ytec?.signedIn ? "Signed in" : "Not signed in"}
            </div>
            <div className="text-ink-secondary">
              {ytec?.signedIn
                ? ytec.approved
                  ? "Approved"
                  : "Waiting for approval"
                : "Offline / Local-Only"}
            </div>
          </div>

          <div className="bg-surface-canvas border border-hairline px-3 py-2 space-y-0.5">
            <div className="text-micro uppercase tracking-wider text-ink-muted">
              Commander
            </div>
            <div className="text-ink font-semibold truncate">
              {ytec?.cmdrName ?? profile?.cmdrName ?? "Not set"}
            </div>
            <div className="text-ink-secondary truncate">
              Role: {ytec?.signedIn ? ytec.role : "None"}
            </div>
          </div>

          <div className="bg-surface-canvas border border-hairline px-3 py-2 space-y-0.5">
            <div className="text-micro uppercase tracking-wider text-ink-muted">
              Discord
            </div>
            <div className="text-ink font-semibold truncate">
              {ytec?.discordHandle ?? "Not linked"}
            </div>
            <div className="text-ink-secondary">
              {ytec?.signedIn ? "Squadron account" : "Optional sign-in"}
            </div>
          </div>

          <div className="bg-surface-canvas border border-hairline px-3 py-2 space-y-0.5">
            <div className="text-micro uppercase tracking-wider text-ink-muted">
              Last Sync
            </div>
            <div className="text-ink font-semibold truncate">
              {authStatus?.lastGlobalSyncAt ?? "Never synced"}
            </div>
            <div className="text-ink-secondary">
              {ytec?.signedIn && ytec.approved ? "Ready to sync" : "Sign in to sync"}
            </div>
          </div>
        </div>

        {!ytec?.signedIn && (
          <div className="border-t border-hairline pt-3 space-y-2">
            <div className="text-caption uppercase tracking-[0.14em] text-ink-secondary">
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

        {syncMsg && (
          <div className="p-2 border border-status-complete/40 bg-status-complete/10 text-caption text-status-complete">
            {syncMsg}
          </div>
        )}
        {syncErr && (
          <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical">
            {syncErr}
          </div>
        )}

        <details className="border-t border-hairline pt-3">
          <summary className="text-caption uppercase tracking-[0.14em] text-ink-secondary hover:text-ink cursor-pointer select-none">
            Advanced / Self-Hosted Server
          </summary>
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-caption">
              <input
                type="text"
                value={sbUrl}
                onChange={(e) => setSbUrl(e.target.value)}
                placeholder="https://your-project.supabase.co"
                className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-muted"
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
                className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-muted"
              />
              <button
                type="button"
                disabled={!sbUrl.trim() || !sbAnon.trim()}
                onClick={async () => {
                  await setYtecSupabaseConfig(sbUrl, sbAnon);
                  setSbAnon("");
                  setSyncMsg("Private YTEC Supabase endpoint configured.");
                  await refreshJournalStatus();
                }}
                className="px-3 py-1.5 border border-line-strong bg-surface-elevated text-caption uppercase text-ink whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                Save Config
              </button>
            </div>
            <div className="text-caption text-ink-secondary">
              Schema migration ready at{" "}
              <code className="text-ink">supabase/migrations/0001_ytec_core.sql</code>{" "}
              (strict Row-Level Security enforcing allowlisted{" "}
              <code className="text-ink">approved = true</code> and{" "}
              <code className="text-ink">architect</code>-only plan writes).
            </div>
          </div>
        </details>
      </section>
      )}
      {!showingOverview && settingsTab === "cloud" && <FrontierCapiPanel />}
      {!showingOverview && settingsTab === "cloud" && <DiscordRelayPanel />}

      {/* Local ED Journal Watcher & Live Pilot Telemetry */}
      {settingsTab === "general" && (
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="relic-panel relic-hud-frame p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
              <FolderOpen className="w-3.5 h-3.5 text-accent" />
              <span>Local ED Journal Watcher</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={`px-1.5 py-0.5 text-caption font-mono-tabular uppercase border whitespace-nowrap ${
                  journalStatus?.watching
                    ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                    : "border-status-active/50 bg-status-active/15 text-status-active"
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
                className="px-2 py-1 border border-hairline bg-surface-canvas text-caption font-mono-tabular text-ink hover:border-accent/60 flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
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
                className="px-2 py-1 border border-line-strong bg-surface-elevated text-caption font-mono-tabular text-ink-secondary hover:text-ink hover:border-accent/60 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                Full Re-Import
              </button>
            </div>
          </div>

          <div className="text-caption font-mono-tabular text-ink-secondary space-y-1">
            <div>
              DIR:{" "}
              <span className="text-ink">
                {journalStatus?.journalPathLabel ?? "resolving..."}
              </span>
            </div>
            <div>
              TRACKED FILES:{" "}
              <span className="text-ink">
                {journalStatus?.filesTracked ?? 0}
              </span>{" "}
              · CARRIERS:{" "}
              <span className="text-accent-hi">
                {snapshot?.carriers.length ?? 0}
              </span>{" "}
              · DEPOTS:{" "}
              <span className="text-status-active">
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
              className="flex-1 bg-surface-canvas border border-hairline px-2.5 py-1 text-caption font-mono-tabular text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              className="px-2.5 py-1 border border-line-strong bg-surface-elevated text-caption font-mono-tabular uppercase text-ink hover:border-accent cursor-pointer"
            >
              Apply
            </button>
          </form>

          <div className="pt-2.5 border-t border-hairline/70 space-y-1">
            <label className="flex items-center gap-2 text-caption font-mono-tabular text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={autoFollowInGameSystem}
                onChange={(e) => setAutoFollowInGameSystem(e.target.checked)}
                className="accent-accent"
              />
              <span>Follow my in-game system</span>
            </label>
            <p className="text-caption font-mono-tabular text-ink-secondary leading-relaxed">
              Automatically switch the active system when you jump or dock in Elite Dangerous. Unmanaged systems and uncached systems in Local-Only Mode are not switched to.
            </p>
            {autoFollowInGameSystem && autoFollowStatus && (
              <div
                role="status"
                className="text-caption font-mono-tabular text-status-active pt-0.5"
              >
                {autoFollowStatus}
              </div>
            )}
          </div>

          <div className="pt-2.5 border-t border-hairline/70 flex items-center justify-between gap-2">
            <span className="text-caption font-mono-tabular text-ink-secondary">
              First-run orientation (offline vs. squadron features)
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setWalkthroughOpen(true)}
                className="text-caption font-mono-tabular text-accent-hi hover:underline cursor-pointer whitespace-nowrap"
              >
                Launch Pilot Walkthrough
              </button>
              <button
                type="button"
                onClick={() => {
                  reopenFirstRunGuideCard();
                  setSettingsOpen(false);
                }}
                className="text-caption font-mono-tabular text-ink-secondary hover:text-ink hover:underline cursor-pointer whitespace-nowrap"
              >
                Show getting-started guide
              </button>
            </div>
          </div>
        </div>

        <div className="relic-panel relic-hud-frame p-4 space-y-2.5 font-mono-tabular">
          <div className="text-xs uppercase tracking-[0.14em] text-ink">
            Live Pilot &amp; {activeSystemLabel} Signal Telemetry
          </div>
          <div className="grid grid-cols-2 gap-y-1 text-caption">
            <span className="text-ink-secondary">Commander / Ship</span>
            <span className="text-right text-ink truncate">
              {snapshot?.pilot.cmdrName ?? "--"}
              {snapshot?.pilot.shipType ? ` · ${snapshot.pilot.shipType}` : ""}
            </span>
            <span className="text-ink-secondary">Current System</span>
            <span className="text-right text-ink truncate">
              {snapshot?.pilot.currentSystem ?? "--"}
              {snapshot?.pilot.docked && snapshot.pilot.dockedStation
                ? ` (${snapshot.pilot.dockedStation})`
                : ""}
            </span>
            <span className="text-ink-secondary">Ship Cargo Hold</span>
            <span className="text-right text-ink">
              {snapshot?.pilot.cargoCount ?? 0} t
            </span>
          </div>

          {(snapshot?.signals.length ?? 0) > 0 && (
            <div className="pt-2 border-t border-hairline/70">
              <button
                type="button"
                onClick={() => sec.toggle("signals")}
                className="w-full flex items-center justify-between text-caption uppercase tracking-wider text-ink-secondary hover:text-ink mb-1 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1">
                  {sec.isCollapsed("signals") ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                  <span>
                    Detected {activeSystemLabel} Installations &amp; Signals ({snapshot!.signals.length})
                  </span>
                </span>
                <span>{sec.isCollapsed("signals") ? "EXPAND" : "HIDE"}</span>
              </button>
              {!sec.isCollapsed("signals") && (
              <div className="flex flex-wrap gap-1.5">
                {snapshot!.signals.map((sig) => (
                  <span
                    key={sig.signalKey}
                    className="px-1.5 py-0.5 text-caption bg-surface-canvas border border-hairline text-ink"
                  >
                    {sig.signalName}
                    {sig.signalType ? (
                      <span className="text-ink-muted"> [{sig.signalType}]</span>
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
      {!showingOverview && shouldListAiCoreSettingsTab() && settingsTab === "ai" && (
      <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => sec.toggle("ai_core")}
            className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink cursor-pointer"
          >
            {sec.isCollapsed("ai_core") ? (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <Cpu className="w-4 h-4 text-status-critical" />
            <span>Opt-In Local AI Core (Nadir · Off By Default)</span>
          </button>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-caption text-ink cursor-pointer">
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
                      ? "Nadir enabled and persisted locally for this account."
                      : "Zero-AI Mode active: all Nadir UI removed and local AI processes stopped for this account."
                  );
                }}
                className="accent-accent"
              />
              <span>Enable Nadir (AI Co-pilot) — This Account</span>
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
              className="bg-surface-canvas border border-hairline px-2 py-1 text-caption text-ink disabled:opacity-40"
            >
              <option value="cpu">CPU Only (Zero ED VRAM impact)</option>
              <option value="vulkan">Vulkan GPU Offload</option>
            </select>
            {aiCoreStatus?.enabled && (
              <button
                type="button"
                onClick={() => setActiveView("relic")}
                className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-caption uppercase inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Nadir</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <p className="text-caption leading-relaxed text-ink-secondary">
          <strong className="text-ink">Zero-AI Mode</strong> is active whenever this switch is
          off (the default). Turning Nadir off removes every AI element from the app, stops the
          local <span className="text-ink">llama-server</span> sidecar and any AI voice
          processes, and blocks model downloads. YKE Network keeps working as a colony, hauling
          and astrometry tool.
        </p>

        {!sec.isCollapsed("ai_core") && (
        <>
        <div className="text-caption text-ink-secondary flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            STATE:{" "}
            <strong
              className={
                aiCoreStatus?.running
                  ? "text-status-complete"
                  : aiCoreStatus?.starting
                    ? "text-status-active"
                    : "text-ink-secondary"
              }
            >
              {sidecarDisplayState(aiCoreStatus) === "running"
                ? `RUNNING (${aiCoreStatus?.boundEndpoint})`
                : sidecarDisplayLabel(sidecarDisplayState(aiCoreStatus))}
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
            <strong className="text-ink">
              {profile?.handle ? `@${profile.handle}` : profile?.cmdrName ?? "LOCAL"} (LOCAL PERSISTENT)
            </strong>
          </span>
        </div>

        {aiCoreStatus?.enabled && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-caption pt-1">
            <input
              type="text"
              value={binSha}
              onChange={(e) => setBinSha(e.target.value)}
              placeholder="Pinned llama-server.exe SHA-256 (64 hex)..."
              className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-muted"
            />
            <input
              type="text"
              value={modelSha}
              onChange={(e) => setModelSha(e.target.value)}
              placeholder="Pinned GGUF weights SHA-256 (64 hex)..."
              className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-muted"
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
                className="flex-1 px-3 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi text-caption uppercase cursor-pointer"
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
                  className="px-3 py-1.5 border border-status-critical/50 text-status-warning text-caption uppercase cursor-pointer"
                >
                  Stop
                </button>
              )}
            </div>
          </div>
        )}

        {/* Plan 29: in-game resource budget — AI-only UI, rendered only through <AiGate> */}
        <AiGate>
          {aiCoreStatus?.enabled && (
            <div className="relic-panel relic-hud-frame p-3 space-y-2 text-caption">
              <div className="uppercase tracking-[0.14em] text-ink">
                In-Game Resource Budget
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <label className="flex flex-col gap-1 text-ink-secondary">
                  <span>
                    CPU threads (auto:{" "}
                    {aiCoreStatus.threadCap ??
                      defaultThreadCap(aiCoreStatus.logicalCores ?? 4)}
                    {aiCoreStatus.logicalCores ? ` of ${aiCoreStatus.logicalCores} cores` : ""})
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={budgetThreads}
                    onChange={(e) => setBudgetThreads(e.target.value)}
                    placeholder="Auto"
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink placeholder:text-ink-muted"
                  />
                </label>
                <label className="flex flex-col gap-1 text-ink-secondary">
                  <span>Idle unload (minutes, 0 = off)</span>
                  <input
                    type="number"
                    min={0}
                    value={budgetIdleMin}
                    onChange={(e) => setBudgetIdleMin(e.target.value)}
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink"
                  />
                </label>
                <label className="flex flex-col gap-1 text-ink-secondary">
                  <span>Vulkan VRAM floor while in game (MiB)</span>
                  <input
                    type="number"
                    min={256}
                    value={budgetVramFloor}
                    onChange={(e) => setBudgetVramFloor(e.target.value)}
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-ink-secondary">
                <button
                  type="button"
                  onClick={async () => {
                    setAiErr(null);
                    setAiMsg(null);
                    try {
                      const threads = budgetThreads.trim() === "" ? 0 : Number(budgetThreads);
                      const idle = Number(budgetIdleMin);
                      const floor = Number(budgetVramFloor);
                      const st = await setAiResourceBudget(
                        Number.isFinite(threads) ? Math.max(0, Math.floor(threads)) : 0,
                        Number.isFinite(idle) ? Math.max(0, Math.floor(idle)) : DEFAULT_IDLE_UNLOAD_MINUTES,
                        Number.isFinite(floor) ? Math.floor(floor) : DEFAULT_VRAM_FLOOR_MIB
                      );
                      setAiCoreStatus(st);
                      setBudgetLoadedFor(null);
                      setAiMsg("Resource budget saved for this account. Thread and VRAM changes apply on the next sidecar start.");
                    } catch (e) {
                      setAiErr(e instanceof Error ? e.message : String(e));
                    }
                  }}
                  className="px-3 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi uppercase cursor-pointer"
                >
                  Save Budget
                </button>
                <span>
                  SIDECAR COMPUTE:{" "}
                  <strong className="text-ink">
                    {(aiCoreStatus.effectiveComputeMode ?? aiCoreStatus.computeMode ?? "cpu").toUpperCase()}
                  </strong>
                </span>
                {aiCoreStatus.computeDecisionReason && (
                  <span className="text-ink-muted">{aiCoreStatus.computeDecisionReason}</span>
                )}
              </div>
              <p className="text-ink-muted leading-relaxed">
                After the idle period the model unloads to free RAM/VRAM while Nadir stays enabled;
                the next prompt re-verifies SHA-256 and reloads it. While Elite Dangerous runs, Vulkan
                offload falls back to CPU if free VRAM is below the floor.
              </p>
            </div>
          )}
        </AiGate>

        <div className="flex items-center gap-1.5 text-caption text-ink-muted">
          <Lock className="w-3 h-3 shrink-0" />
          <span>
            Sandbox Whitelist ({RELIC_TOOL_WHITELIST.length}):{" "}
            {RELIC_TOOL_WHITELIST.join(", ")} (No shell / no filesystem writes).
          </span>
        </div>

        {/* Plan 32 — Autonomy & Safeguards charter, AI-only UI rendered only through <AiGate> */}
        <AiGate>
          <NadirCharterDisclosure />
        </AiGate>

        {/* Plan 33 — Domain Intelligence: memory, compute tier, staged-model gate (AI-only, <AiGate>) */}
        <AiGate>
          {aiCoreStatus?.enabled && <NadirDomainIntelPanel />}
        </AiGate>

        {/* Plan 34 - Moonshot: idle briefs, associative memory graph, micro-LoRA gate, cockpit speed (AI-only, <AiGate>) */}
        <AiGate>
          {aiCoreStatus?.enabled && <NadirMoonshotPanel />}
        </AiGate>

        {aiMsg && (
          <div className="p-2 border border-status-complete/40 bg-status-complete/10 text-caption text-status-complete">
            {aiMsg}
          </div>
        )}
        {(aiErr ?? aiCoreStatus?.lastError) && (
          <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical">
            {aiErr ?? aiCoreStatus?.lastError}
          </div>
        )}
        </>
        )}
      </section>
      )}

      {/* Active System Verified SI Orbital Table */}
      {!showingOverview && settingsTab === "baseline" && (
      <section className="relic-panel relic-hud-frame flex flex-col">
        <button
          type="button"
          onClick={() => sec.toggle("baseline_table")}
          className="px-4 py-2.5 flex items-center justify-between text-left hover:bg-surface-hover/60 cursor-pointer"
        >
          <div className="inline-flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
            {sec.isCollapsed("baseline_table") ? (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <span>
              {activeSystemLabel} Verified SI Orbital Baseline Table ({snapshot?.bodies.length ?? 0} nodes)
            </span>
          </div>
          <div className="text-caption font-mono-tabular text-ink-secondary">
            {sec.isCollapsed("baseline_table")
              ? "EXPAND TABLE"
              : `DB: ${snapshot?.dbLocationLabel ?? "..."}`}
          </div>
        </button>

        {!sec.isCollapsed("baseline_table") && (
        <div className="border-t border-hairline overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full text-left border-collapse font-mono-tabular text-caption">
            <thead className="sticky top-0 bg-surface-elevated text-ink-secondary uppercase text-caption tracking-wider border-b border-hairline">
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
            <tbody className="divide-y divide-hairline/50">
              {(snapshot?.bodies ?? []).map((b) => {
                const isStar = b.bodyType === "Star";
                const isBary = b.bodyType === "Barycentre";
                const tempColor = isStar
                  ? (b.surfaceTempK ?? 0) > 5500
                    ? "text-accent-hi"
                    : "text-status-warning"
                  : "text-ink-secondary";

                return (
                  <tr
                    key={b.bodyId}
                    className="hover:bg-surface-hover/80 transition-colors"
                  >
                    <td className="py-1.5 px-3 text-ink-muted">{b.bodyId}</td>
                    <td
                      className={`py-1.5 px-3 font-medium ${
                        isStar
                          ? "text-ink"
                          : isBary
                            ? "text-ink-secondary italic"
                            : "text-ink"
                      }`}
                    >
                      {b.name}
                    </td>
                    <td className="py-1.5 px-3 text-ink-secondary">
                      {b.subType ?? b.bodyType}
                    </td>
                    <td className="py-1.5 px-3 text-ink-secondary">
                      {b.parentType}:{b.parentId}
                    </td>
                    <td className="py-1.5 px-3 text-right text-ink">
                      {formatDistanceLs(b.distanceToArrivalLs)}
                    </td>
                    <td className="py-1.5 px-3 text-right text-ink-secondary">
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
                          <span className="px-1.5 py-0.2 bg-status-complete/15 text-status-complete border border-status-complete/35 text-caption">
                            LAND
                          </span>
                        )}
                        {b.rings.length > 0 && (
                          <span className="px-1.5 py-0.2 bg-accent/15 text-accent-hi border border-accent/35 text-caption">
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
      <PilotWalkthroughModal
        open={walkthroughOpen}
        onClose={() => setWalkthroughOpen(false)}
      />
    </div>
  );
}
