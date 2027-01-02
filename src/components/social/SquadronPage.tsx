import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  Compass,
  Flag,
  Globe2,
  Map as MapIcon,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  Target,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteSquadronFaction,
  getSquadronOverview,
  getSquadronRoleplayBundle,
  isTauriRuntime,
  listYtecMembersAdmin,
  listYtecTerritory,
  syncGlobalState,
  syncYtecTerritory,
  updateSquadronProfile,
  upsertSquadronFaction,
} from "../../lib/ipc";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import type {
  SquadronFaction,
  SquadronFactionRole,
  SquadronOverview,
  SquadronRoleplayBundle,
  YtecTerritorySystem,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { DynamicSystemProbeDrawer } from "../bgs/DynamicSystemProbeDrawer";
import { GalacticRegionsPanel } from "../bgs/GalacticRegionsPanel";
import { MissionInfluencePanel } from "../bgs/MissionInfluencePanel";
import { CorporationContributionPanel } from "./CorporationContributionPanel";
import { hasYtecCapability } from "../../lib/auth/roles";
import { MemberApprovalsPanel } from "./MemberApprovalsPanel";
import { SquadronInitiativesPanel } from "./SquadronInitiativesPanel";
import { SquadronEventsHub } from "./SquadronEventsHub";
import { FlightChroniclePanel } from "./FlightChroniclePanel";

export type SquadronSubTab = "initiatives" | "events" | "chronicle" | "charter" | "contributions";
const SQUADRON_TABS: readonly SquadronSubTab[] = [
  "initiatives",
  "events",
  "chronicle",
  "charter",
  "contributions",
];

const ROLE_OPTIONS: Array<{
  value: SquadronFactionRole;
  label: string;
  defaultColor: string;
}> = [
  { value: "primary", label: "Primary (Squadron)", defaultColor: "#3B9EFF" },
  { value: "secondary", label: "Secondary (BGS)", defaultColor: "#4FB39A" },
  { value: "allied", label: "Allied (Coalition)", defaultColor: "#D99B38" },
  { value: "watch", label: "Watchlist", defaultColor: "#D93848" },
];

const COLOR_PRESETS = ["#3B9EFF", "#4FB39A", "#D99B38", "#D93848", "#A78BFA", "#6CC6FF"];

export function SquadronPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const authStatus = useAppStore((s) => s.authStatus);
  const localOnlyMode = snapshot?.localOnlyMode ?? false;
  const setActiveView = useAppStore((s) => s.setActiveView);
  const activeProfile = snapshot?.activeProfile ?? null;

  const [subTab, setSubTab] = usePersistedSubTab<SquadronSubTab>(
    "squadron",
    "initiatives",
    SQUADRON_TABS
  );
  useBridgeSubTab("squadron", SQUADRON_TABS, subTab, setSubTab);

  const [overview, setOverview] = useState<SquadronOverview | null>(null);
  const [territory, setTerritory] = useState<YtecTerritorySystem[]>([]);
  const [roleplay, setRoleplay] = useState<SquadronRoleplayBundle>({
    initiatives: [],
    flightLogs: [],
    events: [],
    activeInitiativeCount: 0,
    pinnedLogCount: 0,
  });
  const [chronicleInitId, setChronicleInitId] = useState<string | null>(null);
  const [pendingApprovalCount, setPendingApprovalCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Charter inline editor
  const [editingCharter, setEditingCharter] = useState(false);
  const [charterDraft, setCharterDraft] = useState({
    tag: "",
    name: "",
    homeSystemName: "",
    allegiance: "",
    description: "",
  });

  // Add minor faction form
  const [newFactionName, setNewFactionName] = useState("");
  const [newRole, setNewRole] = useState<SquadronFactionRole>("secondary");
  const [newAccent, setNewAccent] = useState("#4FB39A");
  const [newNotes, setNewNotes] = useState("");

  // Dynamic system probe field test
  const [probeQuery, setProbeQuery] = useState("HIP 88536");
  const [activeProbe, setActiveProbe] = useState<{
    name: string;
    address?: number | null;
  } | null>(null);

  const reloadRoleplay = useCallback(async () => {
    try {
      const rp = await getSquadronRoleplayBundle();
      setRoleplay(rp);
    } catch {
      // keep existing state on transient error
    }
  }, []);

  useEffect(() => {
    if (!overview?.canEdit || localOnlyMode || !isTauriRuntime()) {
      setPendingApprovalCount(0);
      return;
    }
    let cancelled = false;
    const loadPending = async () => {
      try {
        const rows = await listYtecMembersAdmin();
        if (!cancelled) {
          setPendingApprovalCount(rows.filter((r) => !r.approved).length);
        }
      } catch {
        // non-fatal
      }
    };
    void loadPending();
    const onChanged = () => void loadPending();
    window.addEventListener("airelic:approvals-changed", onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("airelic:approvals-changed", onChanged);
    };
  }, [overview?.canEdit, localOnlyMode]);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, terr, rp] = await Promise.all([
        getSquadronOverview(),
        listYtecTerritory(),
        getSquadronRoleplayBundle(),
      ]);
      setOverview(ov);
      setTerritory(terr);
      setRoleplay(rp);
      setCharterDraft({
        tag: ov.squadron.tag,
        name: ov.squadron.name,
        homeSystemName: ov.squadron.homeSystemName,
        allegiance: ov.squadron.allegiance,
        description: ov.squadron.description,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("journal://updated", () => {
      void reloadRoleplay();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [reloadRoleplay]);

  const factionStats = useMemo(() => {
    const map = new Map<string, { present: number; controlled: number }>();
    for (const s of territory) {
      const key = (s.overseenFaction || "").toLowerCase();
      const cur = map.get(key) ?? { present: 0, controlled: 0 };
      cur.present += 1;
      if (s.ytecControlling) cur.controlled += 1;
      map.set(key, cur);
    }
    return map;
  }, [territory]);

  const handleSaveCharter = async () => {
    if (!overview) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateSquadronProfile({
        ...overview.squadron,
        tag: charterDraft.tag.trim().toUpperCase(),
        name: charterDraft.name.trim(),
        homeSystemName: charterDraft.homeSystemName.trim() || "HIP 88323",
        allegiance: charterDraft.allegiance.trim() || "Independent",
        description: charterDraft.description.trim(),
      });
      setOverview({ ...overview, squadron: updated });
      setEditingCharter(false);
      setNotice("Squadron charter updated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleAddFaction = async () => {
    if (!overview || !newFactionName.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const fac: SquadronFaction = {
        id: "",
        squadronId: overview.squadron.id,
        factionName: newFactionName.trim(),
        role: newRole,
        accentHex: newAccent,
        notes: newNotes.trim(),
        isActive: true,
        sortOrder: overview.factions.length + 1,
        updatedAt: new Date().toISOString(),
      };
      const updated = await upsertSquadronFaction(fac);
      setOverview({ ...overview, factions: updated });
      setNewFactionName("");
      setNewNotes("");
      setNotice(`Registered '${fac.factionName}' under ${overview.squadron.tag}. Click Sync Territory to ingest its systems.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFactionActive = async (fac: SquadronFaction) => {
    if (!overview || !overview.canEdit) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await upsertSquadronFaction({
        ...fac,
        isActive: !fac.isActive,
      });
      setOverview({ ...overview, factions: updated });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveFaction = async (fac: SquadronFaction) => {
    if (!overview || !overview.canEdit) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await deleteSquadronFaction(fac.id);
      setOverview({ ...overview, factions: updated });
      setNotice(`Removed '${fac.factionName}' from overseen factions.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAllTerritory = async () => {
    if (syncing || localOnlyMode) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await syncYtecTerritory();
      setTerritory(updated);
      const activeCount = (overview?.factions ?? []).filter((f) => f.isActive).length;
      setNotice(
        `Synced ${updated.length} star systems across ${activeCount} active overseen minor faction${activeCount === 1 ? "" : "s"}.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };

  const hip88536Row = useMemo(
    () => territory.find((t) => t.name.toLowerCase() === "hip 88536") ?? null,
    [territory]
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="max-w-[1440px] mx-auto w-full space-y-4">
        {/* Top Squadron Charter Panel */}
        <section className="bg-surface-panel border border-hairline p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Shield className="w-4 h-4 text-accent" />
                <span className="px-1.5 py-0.5 text-micro font-mono-tabular font-semibold border border-accent/60 bg-accent/15 text-accent-hi">
                  [{overview?.squadron.tag ?? "YTEC"}]
                </span>
                <h1 className="text-base font-display font-semibold text-ink">
                  {overview?.squadron.name ?? "YKE Technologies"} — Corporate Operations
                </h1>
                <span className="px-1.5 py-0.5 text-micro font-mono-tabular uppercase border border-status-complete/45 bg-status-complete/12 text-status-complete">
                  Peace is Paramount
                </span>
                <span className="px-1.5 py-0.5 text-micro font-mono-tabular uppercase border border-hairline bg-surface-canvas text-ink-secondary">
                  Role: {overview?.memberRole ?? activeProfile?.role ?? "local"}
                </span>
              </div>
              <p className="text-xs text-ink-secondary max-w-3xl leading-relaxed">
                {overview?.squadron.description ||
                  "Registered Squadron charter and overseen minor factions synced with your user account."}
              </p>
              <div className="flex flex-wrap items-center gap-3 text-micro font-mono-tabular text-ink-secondary pt-0.5">
                <span>
                  Home:{" "}
                  <strong className="text-ink">
                    {overview?.squadron.homeSystemName ?? "HIP 88323"}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Allegiance:{" "}
                  <strong className="text-ink">
                    {overview?.squadron.allegiance ?? "Independent"}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Overseen Factions:{" "}
                  <strong className="text-status-complete">
                    {overview?.factions.filter((f) => f.isActive).length ?? 0} active
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Cached Territory:{" "}
                  <strong className="text-accent-hi">{territory.length} systems</strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 font-mono-tabular text-micro uppercase shrink-0">
              {overview?.canEdit && !editingCharter && (
                <button
                  type="button"
                  onClick={() => setEditingCharter(true)}
                  aria-label="Edit Squadron Charter"
                  title="Edit Squadron Charter"
                  className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent cursor-pointer transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                disabled={syncing || localOnlyMode}
                onClick={async () => {
                  setSyncing(true);
                  setError(null);
                  try {
                    await syncGlobalState();
                    await reloadRoleplay();
                    setNotice("Synced Squadron Initiatives, shared Chronicles, Events, and Roster with YKE Technologies Cloud.");
                  } catch (e) {
                    setError(e instanceof Error ? e.message : String(e));
                  } finally {
                    setSyncing(false);
                  }
                }}
                title="Sync Initiatives, Chronicles, Events & Roster with YKE Technologies Cloud"
                className="px-2.5 py-1.5 border border-status-complete/55 bg-status-complete/14 text-status-complete hover:bg-status-complete/25 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
                <span>Sync Cloud</span>
              </button>
              <button
                type="button"
                disabled={syncing || localOnlyMode}
                onClick={() => void handleSyncAllTerritory()}
                title="Sync Multi-Faction Territory from Spansh (read-only)"
                className="px-2.5 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
                <span>{syncing ? "Syncing..." : "Sync Territory"}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView("territory")}
                title="Open Multi-Faction Territory table"
                className="px-2.5 py-1.5 border border-status-complete/50 bg-status-complete/12 text-status-complete hover:bg-status-complete/20 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <MapIcon className="w-3 h-3" />
                <span>Territory</span>
              </button>
            </div>
          </div>

          {editingCharter && (
            <div className="border-t border-hairline pt-3 grid grid-cols-1 md:grid-cols-12 gap-2.5 font-mono-tabular text-xs">
              <input
                type="text"
                maxLength={6}
                value={charterDraft.tag}
                onChange={(e) => setCharterDraft({ ...charterDraft, tag: e.target.value })}
                placeholder="Tag (YTEC)"
                className="md:col-span-2 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
              />
              <input
                type="text"
                value={charterDraft.name}
                onChange={(e) => setCharterDraft({ ...charterDraft, name: e.target.value })}
                placeholder="Squadron Name"
                className="md:col-span-4 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
              />
              <input
                type="text"
                value={charterDraft.homeSystemName}
                onChange={(e) =>
                  setCharterDraft({ ...charterDraft, homeSystemName: e.target.value })
                }
                placeholder="Home System"
                className="md:col-span-3 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
              />
              <input
                type="text"
                value={charterDraft.allegiance}
                onChange={(e) =>
                  setCharterDraft({ ...charterDraft, allegiance: e.target.value })
                }
                placeholder="Allegiance"
                className="md:col-span-3 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
              />
              <input
                type="text"
                value={charterDraft.description}
                onChange={(e) =>
                  setCharterDraft({ ...charterDraft, description: e.target.value })
                }
                placeholder="Squadron charter / roleplay summary"
                className="md:col-span-9 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
              />
              <div className="md:col-span-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCharter(false)}
                  className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveCharter()}
                  className="px-3 py-1.5 border border-accent/60 bg-accent/18 text-ink hover:bg-accent/28 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Save className="w-3 h-3" />
                  <span>Save</span>
                </button>
              </div>
            </div>
          )}

          {notice && (
            <div className="px-3 py-2 border border-status-complete/50 bg-status-complete/10 text-xs font-mono-tabular text-status-complete">
              {notice}
            </div>
          )}
          {error && (
            <div className="px-3 py-2 border border-status-critical/60 bg-status-critical/12 text-xs font-mono-tabular text-status-critical">
              {error}
            </div>
          )}

          {/* Plan 87 M87.2: 4 focused Squadron sub-tabs */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-hairline font-mono-tabular text-micro uppercase">
            {(
              [
                {
                  id: "initiatives",
                  label: "Initiatives",
                  count: roleplay.activeInitiativeCount,
                  icon: Target,
                },
                {
                  id: "events",
                  label: "Events",
                  count: roleplay.events.length,
                  icon: Calendar,
                },
                {
                  id: "chronicle",
                  label: "Flight Logs & Chronicle",
                  count: roleplay.flightLogs.length,
                  icon: BookOpen,
                },
                {
                  id: "charter",
                  label: "Charter & Territory",
                  count: overview?.factions.length ?? 0,
                  icon: Flag,
                },
                {
                  id: "contributions",
                  label: "Corp Ledger & Ranks",
                  count: null,
                  icon: Award,
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (t.id !== "chronicle") setChronicleInitId(null);
                    setSubTab(t.id);
                  }}
                  aria-pressed={active}
                  className={`px-3 py-1.5 border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? "border-accent bg-accent/18 text-accent-hi font-semibold"
                      : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                  {t.count != null && t.count > 0 && (
                    <span className="px-1 py-0.2 text-micro border border-hairline bg-surface-panel text-ink">
                      {t.count}
                    </span>
                  )}
                  {t.id === "charter" && pendingApprovalCount > 0 && (
                    <span
                      title={`${pendingApprovalCount} pending member approval${pendingApprovalCount === 1 ? "" : "s"}`}
                      className="px-1.5 py-0.2 text-micro border border-status-active/70 bg-status-active/20 text-status-active"
                    >
                      +{pendingApprovalCount} pending
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {subTab === "initiatives" && (
          <SquadronInitiativesPanel
            initiatives={roleplay.initiatives}
            events={roleplay.events}
            activeSystemName={snapshot?.systemName ?? "HIP 88323"}
            cmdrName={activeProfile?.cmdrName ?? snapshot?.pilot.cmdrName ?? "Commander"}
            onReload={reloadRoleplay}
            onOpenChronicleForInitiative={(initId) => {
              setChronicleInitId(initId);
              setSubTab("chronicle");
            }}
          />
        )}

        {subTab === "events" && (
          <SquadronEventsHub
            cmdrName={activeProfile?.cmdrName ?? snapshot?.pilot.cmdrName ?? "Commander"}
            onAarCreated={reloadRoleplay}
          />
        )}

        {subTab === "chronicle" && (
          <FlightChroniclePanel
            logs={roleplay.flightLogs}
            initiatives={roleplay.initiatives}
            cmdrName={activeProfile?.cmdrName ?? snapshot?.pilot.cmdrName ?? "Commander"}
            defaultSystem={snapshot?.systemName ?? "HIP 88323"}
            defaultShip={snapshot?.pilot.shipType ?? null}
            initialInitiativeId={chronicleInitId}
            onReload={reloadRoleplay}
          />
        )}

        {subTab === "charter" && (
        <>
        {/* Plan 88 M88.2 & Plan 102 M102.1: In-app Staff/Admin Member Approvals & Role Manager */}
        <MemberApprovalsPanel
          canManage={Boolean(
            overview?.canEdit ||
              hasYtecCapability(
                "approve_members",
                authStatus?.ytec.role,
                Boolean(authStatus?.ytec.approved)
              )
          )}
        />

        {/* Main 2-Column Layout: Overseen Minor Factions + Dynamic Intake Field Test */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left 7 cols: Associated Minor Factions Registry */}
          <section className="lg:col-span-7 bg-surface-panel border border-hairline p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2">
              <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                <Flag className="w-3.5 h-3.5 text-status-complete" />
                <span>Associated Minor Factions ({overview?.factions.length ?? 0})</span>
              </div>
              <span className="text-micro font-mono-tabular text-ink-secondary">
                All active factions feed Multi-Faction Territory Sync
              </span>
            </div>

            {loading ? (
              <div className="text-xs font-mono-tabular text-ink-secondary py-4">
                Loading Squadron registry...
              </div>
            ) : (
              <div className="space-y-2">
                {(overview?.factions ?? []).map((fac) => {
                  const st = factionStats.get(fac.factionName.toLowerCase());
                  return (
                    <div
                      key={fac.id}
                      className="bg-surface-canvas border border-hairline p-3 flex flex-wrap items-start justify-between gap-3"
                      style={{ borderLeft: `3px solid ${fac.accentHex}` }}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap font-mono-tabular">
                          <span className="text-xs font-semibold text-ink">
                            {fac.factionName}
                          </span>
                          <span
                            className="px-1.5 py-0.25 text-micro uppercase border"
                            style={{
                              color: fac.accentHex,
                              borderColor: `${fac.accentHex}66`,
                              backgroundColor: `${fac.accentHex}18`,
                            }}
                          >
                            {fac.role}
                          </span>
                          {!fac.isActive && (
                            <span className="px-1.5 py-0.25 text-micro uppercase border border-line-strong text-ink-tertiary">
                              Paused
                            </span>
                          )}
                        </div>
                        {fac.notes && (
                          <p className="text-caption text-ink-secondary leading-snug">
                            {fac.notes}
                          </p>
                        )}
                        <div className="space-y-1 pt-0.5">
                          <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular text-ink-tertiary">
                            <span>
                              Territory:{" "}
                              <span className="text-status-complete">
                                {st?.controlled ?? 0} controlled
                              </span>{" "}
                              ·{" "}
                              <span className="text-accent-hi">
                                {st?.present ?? 0} present
                              </span>
                            </span>
                            {(st?.present ?? 0) > 0 && (
                              <span className="text-ink-secondary">
                                {Math.round(
                                  ((st?.controlled ?? 0) / Math.max(1, st?.present ?? 1)) * 100
                                )}
                                % ctrl
                              </span>
                            )}
                          </div>
                          {(st?.present ?? 0) > 0 && (
                            <div className="h-1 w-full bg-surface-panel border border-hairline/70 overflow-hidden">
                              <div
                                className="h-full"
                                style={{
                                  width: `${Math.max(
                                    3,
                                    Math.round(
                                      ((st?.controlled ?? 0) /
                                        Math.max(1, st?.present ?? 1)) *
                                        100
                                    )
                                  )}%`,
                                  backgroundColor: fac.accentHex,
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </div>

                      {overview?.canEdit && (
                        <div className="flex items-center gap-1.5 font-mono-tabular text-micro shrink-0">
                          <button
                            type="button"
                            disabled={saving || fac.role === "primary"}
                            onClick={() => void handleToggleFactionActive(fac)}
                            title={
                              fac.role === "primary"
                                ? "Primary Squadron faction is always active"
                                : "Toggle whether Territory Sync includes this faction"
                            }
                            className={`px-2 py-1 border cursor-pointer disabled:opacity-40 ${
                              fac.isActive
                                ? "border-status-complete/50 bg-status-complete/12 text-status-complete"
                                : "border-hairline bg-surface-panel text-ink-secondary"
                            }`}
                          >
                            {fac.isActive ? (
                              <span className="inline-flex items-center gap-1">
                                <Check className="w-2.5 h-2.5" /> Active
                              </span>
                            ) : (
                              "Enable"
                            )}
                          </button>
                          {fac.role !== "primary" && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleRemoveFaction(fac)}
                              title="Remove minor faction"
                              className="p-1.5 border border-hairline bg-surface-panel text-ink-secondary hover:text-status-warning hover:border-status-critical/60 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Architect: Register Additional Minor Faction */}
            {overview?.canEdit && (
              <div className="border-t border-hairline pt-3 space-y-2.5 font-mono-tabular text-xs">
                <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                  Register Associated Minor Faction (BGS Oversight)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={newFactionName}
                    onChange={(e) => setNewFactionName(e.target.value)}
                    placeholder="Exact in-game Minor Faction name..."
                    className="sm:col-span-6 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary"
                  />
                  <select
                    value={newRole}
                    onChange={(e) => {
                      const role = e.target.value as SquadronFactionRole;
                      setNewRole(role);
                      const def = ROLE_OPTIONS.find((r) => r.value === role);
                      if (def) setNewAccent(def.defaultColor);
                    }}
                    className="sm:col-span-4 bg-surface-canvas border border-hairline px-2 py-1.5 text-ink"
                  >
                    {ROLE_OPTIONS.filter((r) => r.value !== "primary").map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <div className="sm:col-span-2 flex items-center gap-1 justify-end">
                    {COLOR_PRESETS.slice(0, 4).map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setNewAccent(hex)}
                        className={`w-4 h-4 rounded-full cursor-pointer border ${
                          newAccent === hex ? "border-white scale-110" : "border-transparent opacity-70"
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="Roleplay / BGS oversight note (optional)"
                    className="flex-1 min-w-[200px] bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary"
                  />
                  <button
                    type="button"
                    disabled={saving || !newFactionName.trim()}
                    onClick={() => void handleAddFaction()}
                    className="px-3 py-1.5 border border-accent/60 bg-accent/18 hover:bg-accent/28 text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Faction</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Right 5 cols: Dynamic System Intake Field Test (HIP 88536 & Beyond) */}
          <section className="lg:col-span-5 bg-surface-panel border border-hairline p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2">
              <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                <Compass className="w-3.5 h-3.5 text-accent" />
                <span>Dynamic System Intake // Field Test</span>
              </div>
              <span className="text-micro font-mono-tabular text-status-complete uppercase">
                Stage 1 Live
              </span>
            </div>

            <p className="text-xs text-ink-secondary leading-relaxed">
              Test zero-hardcoding system ingestion on neighboring colonies like{" "}
              <strong className="text-ink">HIP 88536</strong> (colonized by{" "}
              <span className="text-status-complete">Xenological Protection Agency</span>). Pulls live
              Spansh astrometry, landable worlds, signals, minor factions, and Ardent stations on demand.
            </p>

            {/* Quick Launch Cards */}
            <div className="space-y-2 font-mono-tabular">
              <div className="bg-surface-canvas border border-status-complete/45 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Globe2 className="w-3.5 h-3.5 text-status-complete" />
                    <span>HIP 88536</span>
                    <span className="px-1.5 py-0.25 text-micro uppercase border border-status-complete/50 bg-status-complete/12 text-status-complete">
                      XPA Colony
                    </span>
                  </div>
                  <div className="text-micro text-ink-secondary mt-0.5">
                    {hip88536Row
                      ? `Cached · Ctrl: ${hip88536Row.controllingFaction || "--"} · Pop ${hip88536Row.population.toLocaleString()}`
                      : "Dynamic intake target (not hardcoded)"}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={localOnlyMode}
                  onClick={() =>
                    setActiveProbe({
                      name: "HIP 88536",
                      address: hip88536Row?.systemAddress ?? null,
                    })
                  }
                  className="px-2.5 py-1.5 text-micro uppercase border border-status-complete/60 bg-status-complete/15 hover:bg-status-complete/25 text-ink cursor-pointer shrink-0 disabled:opacity-40"
                >
                  Probe Live
                </button>
              </div>

              <div className="bg-surface-canvas border border-hairline p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                    <span>HIP 88323</span>
                    <span className="px-1.5 py-0.25 text-micro uppercase border border-accent/50 bg-accent/12 text-accent-hi">
                      Primary Home
                    </span>
                  </div>
                  <div className="text-micro text-ink-secondary mt-0.5">
                    YKE Technologies flagship colony (560182888811)
                  </div>
                </div>
                <button
                  type="button"
                  disabled={localOnlyMode}
                  onClick={() =>
                    setActiveProbe({ name: "HIP 88323", address: 560182888811 })
                  }
                  className="px-2.5 py-1.5 text-micro uppercase border border-accent/55 bg-accent/15 hover:bg-accent/25 text-accent-hi cursor-pointer shrink-0 disabled:opacity-40"
                >
                  Probe Live
                </button>
              </div>
            </div>

            {/* Arbitrary System Name Probe */}
            <div className="border-t border-hairline pt-3 space-y-2 font-mono-tabular">
              <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                Probe Any Star System Dynamically
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={probeQuery}
                  onChange={(e) => setProbeQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && probeQuery.trim() && !localOnlyMode) {
                      setActiveProbe({ name: probeQuery.trim(), address: null });
                    }
                  }}
                  placeholder="Enter star system name (e.g. HIP 88536)..."
                  className="flex-1 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-tertiary"
                />
                <button
                  type="button"
                  disabled={localOnlyMode || !probeQuery.trim()}
                  onClick={() =>
                    setActiveProbe({ name: probeQuery.trim(), address: null })
                  }
                  className="px-3 py-1.5 text-micro uppercase border border-accent/60 bg-accent/18 hover:bg-accent/28 text-ink cursor-pointer disabled:opacity-40"
                >
                  Probe
                </button>
              </div>
              {localOnlyMode && (
                <div className="text-micro text-status-active">
                  Hard Local-Only Mode is active. Disable it in Settings to probe Spansh/Ardent.
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Plan 44: compact read-only mission influence summary for tracked squadron factions */}
        <MissionInfluencePanel variant="summary" />

        {/* Interactive 15 LY Spatial Regions & Controlled Empire Map (Plan 22) */}
        <GalacticRegionsPanel
          canEditRegions={overview?.canEdit ?? true}
          onProbeSystem={(sys) =>
            setActiveProbe({ name: sys.name, address: sys.address })
          }
        />
        </>
        )}

        {subTab === "contributions" && (
          /* Plan 78: Unified Corporation Contribution, Recognition & Promotions (local-first) */
          <CorporationContributionPanel canEdit={overview?.canEdit ?? true} />
        )}
      </div>

      {activeProbe && (
        <DynamicSystemProbeDrawer
          systemName={activeProbe.name}
          systemAddress={activeProbe.address}
          onClose={() => setActiveProbe(null)}
        />
      )}
    </div>
  );
}
