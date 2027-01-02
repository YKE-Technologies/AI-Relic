import { useEffect, useMemo, useRef, useState } from "react";
import {
  Backpack,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Crosshair,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  MessageSquareLock,
  Pencil,
  Radio,
  RefreshCw,
  Save,
  Shield,
  Ship,
  Target,
  Trash2,
  User,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { applyPageSubTab } from "../../lib/bridge/controlBridge";
import { IS_DEV_BRIDGE_BUILD } from "../../lib/buildFlags";
import {
  getE2eeIdentity,
  rotateE2eeIdentity,
  signOutYtec,
  updateUserProfile,
  updateYtecPassword,
} from "../../lib/ipc";
import { formatCommodityDisplayName } from "../../lib/commodities/catalog";
import {
  CORPORATE_DIVISIONS,
  inferDivisionForProfile,
  type CorporateDivisionId,
} from "../../lib/social/corporateDivisions";
import { getDevSquadronPreviewBundle } from "../../lib/social/devSquadronPreview";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import { formatTimezoneClock } from "../../lib/social/timezones";
import type { E2eeIdentityInfo, UserProfile } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { MagnitudeBarRow } from "../ui";
import { CommanderDossierBanner } from "./CommanderDossierBanner";
import { HangarPanel } from "./HangarPanel";
import { OnFootCrewPanel } from "./OnFootCrewPanel";
import { CareerTelemetryStrip } from "./CareerTelemetryStrip";
import { CareerDashboardPanel } from "./CareerDashboardPanel";
import { hasYtecCapability } from "../../lib/auth/roles";
import { MemberApprovalsPanel } from "./MemberApprovalsPanel";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { useAppStore } from "../../store/appStore";

type ProfileSubTab = "my_profile" | "roster";
type ProfileBridgeTab =
  | "loadout"
  | "career"
  | "hangar"
  | "kit_crew"
  | "security"
  | "my_profile"
  | "roster";
// Plan 53 F4: each mode only accepts its own sub-tabs, so a bridge request can
// never show the other page's content while activeView stays "profile"/"roster".
const PROFILE_MODE_BRIDGE_TABS: readonly ProfileBridgeTab[] = [
  "loadout",
  "career",
  "hangar",
  "kit_crew",
  "security",
  "my_profile",
];
const ROSTER_MODE_BRIDGE_TABS: readonly ProfileBridgeTab[] = ["roster"];
const PROFILE_BRIDGE_TABS: readonly ProfileBridgeTab[] = [
  ...PROFILE_MODE_BRIDGE_TABS,
  ...ROSTER_MODE_BRIDGE_TABS,
];

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "YT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Center-crops and compresses an uploaded image file to a crisp 160x160 data URL (~12-25 KB). */
async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid or unsupported image format."));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        let dataUrl = canvas.toDataURL("image/webp", 0.84);
        if (!dataUrl.startsWith("data:image/webp")) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.84);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function AvatarCircle({
  profile,
  size = 64,
}: {
  profile: Pick<UserProfile, "cmdrName" | "avatarDataUrl" | "authProvider">;
  size?: number;
}) {
  const ringColor =
    profile.authProvider === "discord_ytec"
      ? "border-accent/60"
      : "border-status-critical/55";

  if (profile.avatarDataUrl) {
    return (
      <img
        src={profile.avatarDataUrl}
        alt={profile.cmdrName}
        style={{ width: size, height: size }}
        className={`rounded-full object-cover border-2 ${ringColor} bg-surface-canvas shrink-0`}
      />
    );
  }
  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-full border-2 ${ringColor} bg-surface-canvas flex items-center justify-center font-mono-tabular font-semibold text-ink shrink-0`}
    >
      <span style={{ fontSize: Math.round(size * 0.34) }}>
        {initialsFor(profile.cmdrName)}
      </span>
    </div>
  );
}

export function ProfileRosterPage({
  mode,
}: {
  mode?: ProfileSubTab;
} = {}) {
  const snapshot = useAppStore((s) => s.snapshot);
  const authStatus = useAppStore((s) => s.authStatus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);
  const setSignInModalOpen = useAppStore((s) => s.setSignInModalOpen);
  const openDirectMessage = useAppStore((s) => s.openDirectMessage);

  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);
  const [passwordErr, setPasswordErr] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const onlinePresenceByUserId = useAppStore((s) => s.onlinePresenceByUserId);
  const setTelemetryPrivacy = useAppStore((s) => s.setTelemetryPrivacy);

  const [e2eeIdentity, setE2eeIdentity] = useState<E2eeIdentityInfo | null>(
    null
  );
  const [e2eeLoadErr, setE2eeLoadErr] = useState<string | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [rosterDivisionFilter, setRosterDivisionFilter] = useState<
    "all" | CorporateDivisionId
  >("all");
  const [devWingPreview, setDevWingPreview] = useState(false);

  useEffect(() => {
    void getE2eeIdentity()
      .then((info) => {
        setE2eeIdentity(info);
        setE2eeLoadErr(null);
      })
      .catch((err) => {
        logSilentError("profile:getE2eeIdentity", err);
        setE2eeLoadErr("Couldn't load E2EE identity.");
      });
    const timer = window.setInterval(() => setClockNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const profile = snapshot?.activeProfile ?? null;
  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const roster = snapshot?.roster ?? [];
  const carriers = snapshot?.carriers ?? [];
  const claims = snapshot?.claims ?? [];
  const plans = snapshot?.plans ?? [];

  const [persistedSubTab, setPersistedSubTab] = usePersistedSubTab<ProfileSubTab>(
    "profile:subTab",
    "my_profile",
    ["my_profile", "roster"] as const
  );
  const [subTab, setSubTabState] = useState<ProfileSubTab>(
    mode ?? persistedSubTab
  );
  const setSubTab = (next: ProfileSubTab) => {
    setSubTabState(next);
    if (!mode) setPersistedSubTab(next);
  };

  useEffect(() => {
    if (mode) setSubTabState(mode);
  }, [mode]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rosterCollapse = useCollapsibleSet("roster.cards");
  const [profilePane, setProfilePane] = usePersistedSubTab<
    "loadout" | "career" | "hangar" | "kit_crew" | "security"
  >(
    "profile",
    "loadout",
    ["loadout", "career", "hangar", "kit_crew", "security"] as const
  );

  const bridgeView = mode === "roster" ? "roster" : "profile";
  const bridgeTabs: readonly ProfileBridgeTab[] =
    mode === "roster"
      ? ROSTER_MODE_BRIDGE_TABS
      : mode === "my_profile"
        ? PROFILE_MODE_BRIDGE_TABS
        : PROFILE_BRIDGE_TABS;
  const currentBridgeTab: ProfileBridgeTab =
    subTab === "roster" ? "roster" : profilePane;
  useBridgeSubTab(bridgeView, bridgeTabs, currentBridgeTab, (next) => {
    if (!bridgeTabs.includes(next)) return;
    if (next === "roster") {
      setSubTab("roster");
    } else if (next === "my_profile") {
      setSubTab("my_profile");
    } else {
      setSubTab("my_profile");
      setProfilePane(next);
    }
  });

  const [cmdrName, setCmdrName] = useState(profile?.cmdrName ?? "");
  const [handle, setHandle] = useState(profile?.handle ?? "");
  const [squadronTitle, setSquadronTitle] = useState(
    profile?.squadronTitle ?? ""
  );
  const [timezone, setTimezone] = useState(profile?.timezone ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [avatarDraft, setAvatarDraft] = useState<string | null>(
    profile?.avatarDataUrl ?? null
  );
  const [shipCap, setShipCap] = useState(
    String(profile?.shipCargoCapacity ?? 720)
  );
  const [padSize, setPadSize] = useState<"L" | "M">(
    profile?.defaultPadSize === "M" ? "M" : "L"
  );
  const [sourcingLy, setSourcingLy] = useState(
    String(profile?.defaultSourcingLy ?? 50)
  );
  const [homeCarrier, setHomeCarrier] = useState(
    profile?.homeCarrierMarketId != null
      ? String(profile.homeCarrierMarketId)
      : ""
  );
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const resetDraftToProfile = () => {
    if (!profile) return;
    setCmdrName(profile.cmdrName);
    setHandle(profile.handle ?? "");
    setSquadronTitle(profile.squadronTitle ?? "");
    setTimezone(profile.timezone ?? "");
    setBio(profile.bio ?? "");
    setAvatarDraft(profile.avatarDataUrl ?? null);
    setShipCap(String(profile.shipCargoCapacity));
    setPadSize(profile.defaultPadSize === "M" ? "M" : "L");
    setSourcingLy(String(profile.defaultSourcingLy));
    setHomeCarrier(
      profile.homeCarrierMarketId != null
        ? String(profile.homeCarrierMarketId)
        : ""
    );
  };

  useEffect(() => {
    if (!profile) return;
    setCmdrName(profile.cmdrName);
    setHandle(profile.handle ?? "");
    setSquadronTitle(profile.squadronTitle ?? "");
    setTimezone(profile.timezone ?? "");
    setBio(profile.bio ?? "");
    setAvatarDraft(profile.avatarDataUrl ?? null);
    setShipCap(String(profile.shipCargoCapacity));
    setPadSize(profile.defaultPadSize === "M" ? "M" : "L");
    setSourcingLy(String(profile.defaultSourcingLy));
    setHomeCarrier(
      profile.homeCarrierMarketId != null
        ? String(profile.homeCarrierMarketId)
        : ""
    );
  }, [profile]);

  const carrierById = useMemo(
    () => new Map(carriers.map((c) => [c.marketId, c])),
    [carriers]
  );

  const myStats = useMemo(() => {
    if (!profile) return { myClaims: 0, myClaimTons: 0, myPlans: 0 };
    const mine = claims.filter(
      (c) => c.ownerUserId === profile.userId || c.cmdrName === profile.cmdrName
    );
    const myPlans = plans.filter(
      (p) => p.ownerUserId === profile.userId || p.updatedBy === profile.cmdrName
    ).length;
    return {
      myClaims: mine.length,
      myClaimTons: mine.reduce((a, c) => a + c.claimedTons, 0),
      myPlans,
    };
  }, [profile, claims, plans]);

  const sanitizedHandlePreview = handle
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 24);

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    try {
      const dataUrl = await compressAvatarFile(file);
      setAvatarDraft(dataUrl);
      setMsg("Avatar staged. Click Save Profile to persist.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSave = async () => {
    if (!profile) return;
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await updateUserProfile({
        cmdrName: cmdrName.trim() || profile.cmdrName,
        handle: sanitizedHandlePreview.length >= 2 ? sanitizedHandlePreview : null,
        squadronTitle: squadronTitle.trim() || null,
        timezone: timezone.trim() || null,
        bio: bio.trim(),
        avatarDataUrl: avatarDraft,
        shipCargoCapacity: Math.max(16, Number(shipCap) || 720),
        defaultPadSize: padSize,
        defaultSourcingLy: Math.max(5, Number(sourcingLy) || 50),
        homeCarrierMarketId: homeCarrier ? Number(homeCarrier) : null,
      });
      await refreshJournalStatus();
      setEditing(false);
      setMsg(
        profile.authProvider === "discord_ytec"
          ? "Profile saved locally and synced to YTEC Supabase."
          : "Profile saved to local containment database."
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const rosterIds = useMemo(() => roster.map((m) => m.userId), [roster]);
  const allRosterMin = rosterCollapse.allCollapsed(rosterIds);

  if (!profile) {
    return (
      <div className="flex-1 p-6 text-xs font-mono-tabular text-ink-secondary">
        Loading Commander Profile...
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Sub-tab header */}
      <div className="px-5 py-2.5 border-b border-hairline bg-surface-panel/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {mode ? (
          <div className="inline-flex items-center gap-2 font-mono-tabular text-xs uppercase tracking-[0.14em] text-ink">
            {mode === "roster" ? (
              <>
                <Users className="w-4 h-4 text-accent-hi" />
                <span>YTEC Squadron Roster ({roster.length})</span>
              </>
            ) : (
              <>
                <User className="w-4 h-4 text-accent-hi" />
                <span>Commander Profile</span>
              </>
            )}
          </div>
        ) : (
        <div className="inline-flex border border-hairline font-mono-tabular text-caption">
          <button
            type="button"
            onClick={() => setSubTab("my_profile")}
            className={`px-3.5 py-1.5 inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === "my_profile"
                ? "bg-accent/20 text-ink"
                : "bg-surface-canvas text-ink-secondary hover:text-ink"
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>My Profile</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("roster")}
            className={`px-3.5 py-1.5 border-l border-hairline inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === "roster"
                ? "bg-accent/20 text-ink"
                : "bg-surface-canvas text-ink-secondary hover:text-ink"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>YTEC Roster ({roster.length})</span>
          </button>
        </div>
        )}

        <button
          type="button"
          onClick={() => openSettingsTab("cloud")}
          className="px-2.5 py-1 text-micro font-mono-tabular uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/50 cursor-pointer"
        >
          YTEC Cloud &amp; Sync Settings
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad space-y-4">
        {subTab === "my_profile" && (
          <div className="grid grid-cols-1 xl:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start font-mono-tabular">
            {/* Left Column: Commander Dossier Rail (Identity + Telemetry + Direct Session Controls) */}
            <aside className="relic-panel relic-hud-frame flex flex-col divide-y divide-hairline">
              {/* Identity Block */}
              <div className="p-4 space-y-3">
                <div className="flex items-start gap-3.5">
                  <div className="relative group shrink-0">
                    <AvatarCircle
                      profile={{
                        cmdrName: cmdrName || profile.cmdrName,
                        avatarDataUrl: avatarDraft,
                        authProvider: profile.authProvider,
                      }}
                      size={68}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Upload profile picture"
                      className="absolute inset-0 rounded-full bg-surface-canvas/75 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-ink cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        void handleAvatarUpload(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="text-base font-semibold text-ink tracking-wide truncate">
                      CMDR {cmdrName || profile.cmdrName}
                    </h2>
                    <div className="flex items-center gap-1.5 flex-wrap text-micro">
                      {sanitizedHandlePreview.length >= 2 && (
                        <span className="text-accent-hi">
                          @{sanitizedHandlePreview}
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 text-micro uppercase border ${
                          profile.authProvider === "discord_ytec"
                            ? "border-accent/50 bg-accent/15 text-accent-hi"
                            : "border-status-complete/50 bg-status-complete/15 text-status-complete"
                        }`}
                      >
                        {profile.authProvider === "discord_ytec"
                          ? `YTEC ${profile.role}`
                          : "Local Architect"}
                      </span>
                      {timezone.trim() && (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink inline-flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5 text-accent-hi" />
                          <span>{timezone.trim().toUpperCase()}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-micro text-ink-secondary leading-snug">
                      {squadronTitle || "YKE Technologies Pilot"}
                    </div>
                  </div>
                </div>

                <div className="text-micro text-ink-secondary bg-surface-canvas border border-hairline px-2.5 py-1.5 truncate">
                  {snapshot?.pilot.shipType
                    ? `Ship: ${snapshot.pilot.shipType}`
                    : "Ship telemetry standby"}
                  {snapshot?.pilot.currentSystem
                    ? ` · ${snapshot.pilot.currentSystem}`
                    : ""}
                </div>

                {bio && (
                  <p className="text-caption font-sans text-ink leading-relaxed">
                    {bio}
                  </p>
                )}
              </div>

              {/* Flat 2x2 Hairline Telemetry Grid */}
              <div className="grid grid-cols-2 gap-px bg-hairline">
                <div className="bg-surface-panel p-3">
                  <div className="text-micro uppercase text-ink-secondary">
                    Delivered
                  </div>
                  <div className="text-base font-semibold text-status-complete mt-0.5">
                    {profile.totalDeliveredTons.toLocaleString()} t
                  </div>
                </div>
                <div className="bg-surface-panel p-3">
                  <div className="text-micro uppercase text-ink-secondary">
                    Active Claims
                  </div>
                  <div className="text-base font-semibold text-ink mt-0.5">
                    {myStats.myClaims}{" "}
                    <span className="text-micro text-ink-secondary font-normal">
                      ({myStats.myClaimTons.toLocaleString()} t)
                    </span>
                  </div>
                </div>
                <div className="bg-surface-panel p-3">
                  <div className="text-micro uppercase text-ink-secondary">
                    Authored Plans
                  </div>
                  <div className="text-base font-semibold text-accent-hi mt-0.5">
                    {myStats.myPlans} slots
                  </div>
                </div>
                <div className="bg-surface-panel p-3">
                  <div className="text-micro uppercase text-ink-secondary flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5 text-status-complete" />
                    <span>E2EE Key</span>
                  </div>
                  <div className="text-caption font-semibold text-status-complete mt-1 truncate">
                    {e2eeIdentity?.fingerprint ??
                      (profile.encryptionPubkey ? "Active" : "Initializing")}
                  </div>
                </div>
              </div>

              {/* Direct Dossier Actions (Always Visible: Edit Profile + Sign Out / Sign In) */}
              <div className="p-3.5 space-y-2 bg-surface-inset">
                <div className="flex items-center justify-between text-micro text-ink-tertiary">
                  <span>USER ID</span>
                  <span className="truncate max-w-[200px]" title={profile.userId}>
                    {profile.userId}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-micro">
                  {!editing ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMsg(null);
                        setErr(null);
                        setProfilePane("loadout");
                        setEditing(true);
                      }}
                      className="flex-1 py-1.5 px-2.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit Profile</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        resetDraftToProfile();
                        setEditing(false);
                        setErr(null);
                      }}
                      className="flex-1 py-1.5 px-2.5 border border-line-strong bg-surface-elevated text-ink hover:border-accent-hi inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>Cancel Edit</span>
                    </button>
                  )}

                  {authStatus?.ytec.signedIn ? (
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={async () => {
                        setSigningOut(true);
                        setPasswordErr(null);
                        try {
                          await signOutYtec();
                          await refreshJournalStatus();
                          setMsg("Signed out of YTEC Global workspace.");
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : String(e));
                        } finally {
                          setSigningOut(false);
                        }
                      }}
                      className="py-1.5 px-2.5 border border-status-critical/50 bg-status-critical/10 hover:bg-status-critical/20 text-status-warning inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer disabled:opacity-40"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>{signingOut ? "..." : "Sign Out"}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSignInModalOpen(true)}
                      className="py-1.5 px-2.5 border border-status-complete/50 bg-status-complete/15 hover:bg-status-complete/25 text-status-complete inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer"
                    >
                      <LogIn className="w-3 h-3" />
                      <span>Sign In</span>
                    </button>
                  )}
                </div>

                {(msg || err) && (
                  <div className="text-micro pt-0.5">
                    {msg && <span className="text-status-complete">{msg}</span>}
                    {err && <span className="text-status-warning">{err}</span>}
                  </div>
                )}
              </div>
            </aside>

            {/* Right Column: Focused Tabbed Workspace */}
            <section className="bg-surface-panel border border-hairline flex flex-col min-w-0">
              {/* Hairline Sub-Tab Bar */}
              <div className="px-4 border-b border-hairline bg-surface-inset flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-caption uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setProfilePane("loadout")}
                    className={`px-3 py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      profilePane === "loadout"
                        ? "border-b-accent text-ink"
                        : "border-b-transparent text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Ship className="w-3.5 h-3.5" />
                    <span>Loadout &amp; Telemetry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfilePane("career")}
                    className={`px-3 py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      profilePane === "career"
                        ? "border-b-accent text-ink"
                        : "border-b-transparent text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Target className="w-3.5 h-3.5" />
                    <span>Career &amp; Stats</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfilePane("hangar")}
                    className={`px-3 py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      profilePane === "hangar"
                        ? "border-b-accent text-ink"
                        : "border-b-transparent text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Warehouse className="w-3.5 h-3.5" />
                    <span>Hangar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfilePane("kit_crew")}
                    className={`px-3 py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      profilePane === "kit_crew"
                        ? "border-b-accent text-ink"
                        : "border-b-transparent text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Backpack className="w-3.5 h-3.5" />
                    <span>Kit &amp; Crew</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfilePane("security")}
                    className={`px-3 py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      profilePane === "security"
                        ? "border-b-accent text-ink"
                        : "border-b-transparent text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Account &amp; Security</span>
                  </button>
                </div>

                {editing && profilePane === "loadout" && (
                  <div className="flex items-center gap-2 py-1.5 text-micro">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2 py-1 border border-line-strong bg-surface-elevated text-ink hover:border-accent inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3 h-3" />
                      <span>Avatar</span>
                    </button>
                    {avatarDraft && (
                      <button
                        type="button"
                        onClick={() => setAvatarDraft(null)}
                        className="px-2 py-1 border border-status-critical/40 text-status-warning hover:bg-status-critical/15 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave()}
                      className="px-3 py-1 bg-accent/20 border border-accent/60 text-ink hover:bg-accent/30 inline-flex items-center gap-1 uppercase cursor-pointer disabled:opacity-40"
                    >
                      <Save className="w-3 h-3" />
                      <span>{saving ? "Saving..." : "Save Changes"}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Tab 1: Loadout, Service Dossier, Wishlist & Telemetry Sharing */}
              {profilePane === "loadout" && (
                <div className="divide-y divide-hairline">
                  {!editing && (
                    <div className="p-4">
                      <CommanderDossierBanner profile={profile} />
                    </div>
                  )}
                  {!editing ? (
                    <>
                      {/* Crisp Key-Value Ledger (No nested cards) */}
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                            Flight &amp; Hauling Defaults
                          </span>
                          <span className="text-micro text-ink-tertiary">
                            Drives Hauling claims &amp; market sourcing
                          </span>
                        </div>

                        <div className="divide-y divide-hairline border-t border-b border-hairline text-caption">
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-ink-secondary">Hauler Cargo Capacity</span>
                            <span className="text-ink font-semibold">
                              {profile.shipCargoCapacity.toLocaleString()} t
                            </span>
                          </div>
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-ink-secondary">Default Landing Pad</span>
                            <span className="text-ink font-semibold">
                              {profile.defaultPadSize === "M" ? "Medium (M)" : "Large (L)"}
                            </span>
                          </div>
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-ink-secondary">Default Sourcing Radius</span>
                            <span className="text-ink font-semibold">
                              {profile.defaultSourcingLy} LY
                            </span>
                          </div>
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-ink-secondary">Home YTEC Carrier</span>
                            <span className="text-accent-hi font-semibold truncate">
                              {profile.homeCarrierMarketId != null &&
                              carrierById.get(profile.homeCarrierMarketId)
                                ? `${carrierById.get(profile.homeCarrierMarketId)!.callsign}${
                                    carrierById.get(profile.homeCarrierMarketId)!.name
                                      ? ` // ${carrierById.get(profile.homeCarrierMarketId)!.name}`
                                      : ""
                                  }`
                                : "None assigned"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Pinned Commodity Wishlist */}
                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                            Pinned Commodity Wishlist ({profile.pinnedCommodities.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveView("commodities")}
                            className="text-micro text-accent-hi hover:underline cursor-pointer"
                          >
                            Manage in Commodities
                          </button>
                        </div>
                        {profile.pinnedCommodities.length === 0 ? (
                          <div className="text-caption text-ink-tertiary">
                            No commodities pinned yet. Pin priorities from the Commodities tab to surface them on Dashboard.
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {profile.pinnedCommodities.map((sym) => (
                              <span
                                key={sym}
                                className="px-2 py-1 text-micro border border-accent/35 bg-accent/10 text-accent-hi"
                              >
                                {formatCommodityDisplayName(sym)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    /* Inline Edit Form (Identity + Bio + Logistics in one clean flow) */
                    <div className="p-4 space-y-4 text-caption">
                      <div className="space-y-3">
                        <div className="text-micro uppercase tracking-[0.14em] text-accent-hi">
                          Commander Identity &amp; Bio
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              CMDR Display Name
                            </span>
                            <input
                              type="text"
                              maxLength={48}
                              value={cmdrName}
                              onChange={(e) => setCmdrName(e.target.value)}
                              className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              Handle (@a-z, 0-9, _, -)
                            </span>
                            <div className="flex items-center bg-surface-canvas border border-hairline">
                              <span className="pl-2.5 text-accent-hi">@</span>
                              <input
                                type="text"
                                maxLength={24}
                                value={handle}
                                onChange={(e) => setHandle(e.target.value)}
                                placeholder="dylan_d"
                                className="w-full bg-transparent px-1.5 py-1.5 text-ink focus:outline-none"
                              />
                            </div>
                          </label>
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              Squadron Title
                            </span>
                            <input
                              type="text"
                              maxLength={64}
                              value={squadronTitle}
                              onChange={(e) => setSquadronTitle(e.target.value)}
                              placeholder="Director // Colony Architect"
                              className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              Timezone
                            </span>
                            <input
                              type="text"
                              list="ytec-timezones"
                              maxLength={24}
                              value={timezone}
                              onChange={(e) => setTimezone(e.target.value)}
                              placeholder="EST"
                              className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink uppercase"
                            />
                            <datalist id="ytec-timezones">
                              <option value="EST">EST (UTC-5)</option>
                              <option value="EDT">EDT (UTC-4)</option>
                              <option value="CST">CST (UTC-6)</option>
                              <option value="CDT">CDT (UTC-5)</option>
                              <option value="MST">MST (UTC-7)</option>
                              <option value="PST">PST (UTC-8)</option>
                              <option value="UTC">UTC (In-Game Time)</option>
                              <option value="GMT">GMT (UTC+0)</option>
                              <option value="CET">CET (UTC+1)</option>
                              <option value="AEST">AEST (UTC+10)</option>
                              <option value="JST">JST (UTC+9)</option>
                            </datalist>
                          </label>
                        </div>

                        <label className="block space-y-1">
                          <span className="text-micro text-ink-secondary uppercase">
                            Commander Bio / Colony Notes ({bio.length}/600)
                          </span>
                          <textarea
                            rows={2}
                            maxLength={600}
                            value={bio}
                            onChange={(e) => setBio(e.target.value)}
                            placeholder={`Timezone, primary hauling ships, active ${activeSystemName} assignments...`}
                            className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink resize-y"
                          />
                        </label>
                      </div>

                      <div className="border-t border-hairline pt-3 space-y-3">
                        <div className="text-micro uppercase tracking-[0.14em] text-accent-hi">
                          Hauling &amp; Carrier Defaults
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              Hauler Capacity (t)
                            </span>
                            <input
                              type="number"
                              min={16}
                              max={10000}
                              value={shipCap}
                              onChange={(e) => setShipCap(e.target.value)}
                              className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              Default Landing Pad
                            </span>
                            <select
                              value={padSize}
                              onChange={(e) =>
                                setPadSize(e.target.value as "L" | "M")
                              }
                              className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
                            >
                              <option value="L">Large (L)</option>
                              <option value="M">Medium (M)</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              Sourcing Radius (LY)
                            </span>
                            <input
                              type="number"
                              min={5}
                              max={500}
                              value={sourcingLy}
                              onChange={(e) => setSourcingLy(e.target.value)}
                              className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-micro text-ink-secondary uppercase">
                              Home YTEC Carrier
                            </span>
                            <select
                              value={homeCarrier}
                              onChange={(e) => setHomeCarrier(e.target.value)}
                              className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
                            >
                              <option value="">None selected</option>
                              {carriers.map((c) => (
                                <option key={c.marketId} value={String(c.marketId)}>
                                  {c.callsign} {c.name ? `// ${c.name}` : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-micro text-ink-secondary">
                          <span>Quick Presets:</span>
                          {[
                            ["720", "720t"],
                            ["752", "Type-9 (752t)"],
                            ["784", "Cutter (784t)"],
                            ["1232", "Panther (1232t)"],
                          ].map(([val, label]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setShipCap(val)}
                              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink hover:border-accent cursor-pointer"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Live Map Telemetry Sharing Row */}
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-caption uppercase tracking-[0.12em] text-ink">
                        Live Squadron Map Telemetry Sharing
                      </div>
                      <div className="text-micro text-ink-secondary">
                        Controls what approved YTEC colleagues see on the shared Galactic &amp; 3D Maps.
                      </div>
                    </div>
                    <div className="inline-flex border border-hairline text-micro uppercase shrink-0">
                      {(
                        [
                          ["off", "Off"],
                          ["docked_only", "Docked Only"],
                          ["live_telemetry", "Full Live"],
                        ] as const
                      ).map(([mode, label], idx) => {
                        const active =
                          (liveTelemetry?.privacyMode ?? "live_telemetry") === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => void setTelemetryPrivacy(mode)}
                            className={`px-2.5 py-1.5 cursor-pointer whitespace-nowrap ${
                              idx > 0 ? "border-l border-hairline" : ""
                            } ${
                              active
                                ? "bg-accent-hi/20 text-accent-hi"
                                : "bg-surface-canvas text-ink-secondary hover:text-ink"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Plan 43: Hangar (ships, fitted loadouts, stored modules) */}
              {profilePane === "hangar" && <HangarPanel />}
              {profilePane === "kit_crew" && <OnFootCrewPanel />}

              {/* Tab 2: Account, Password & E2EE Security */}
              {profilePane === "security" && (
                <div className="divide-y divide-hairline">
                  {/* YTEC Account & Password */}
                  <div className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-ink">
                          <Shield className="w-3.5 h-3.5 text-accent" />
                          <span>YTEC Account &amp; Password</span>
                          <span
                            className={`px-1.5 py-0.5 text-micro uppercase border ${
                              authStatus?.ytec.signedIn
                                ? authStatus.ytec.approved
                                  ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                                  : "border-status-active/50 bg-status-active/15 text-status-active"
                                : "border-line-strong bg-surface-elevated text-ink-secondary"
                            }`}
                          >
                            {authStatus?.ytec.signedIn
                              ? `${authStatus.ytec.role} · ${
                                  authStatus.ytec.approved ? "approved" : "pending"
                                }`
                              : "local only"}
                          </span>
                        </div>
                        <div className="text-caption text-ink-secondary">
                          {authStatus?.ytec.signedIn
                            ? "Set or update a password on this YTEC account so you can sign in with Email + Password as well as Discord."
                            : `Sign in with Discord or Email + Password to sync shared ${activeSystemName} operations.`}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-micro">
                        <button
                          type="button"
                          onClick={() => openSettingsTab("cloud")}
                          className="px-2.5 py-1.5 border border-line-strong bg-surface-elevated text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Cloud className="w-3.5 h-3.5" />
                          <span>Cloud Sync</span>
                        </button>
                        {!authStatus?.ytec.signedIn && (
                          <button
                            type="button"
                            onClick={() => setSignInModalOpen(true)}
                            className="px-2.5 py-1.5 border border-accent/60 bg-accent/15 hover:bg-accent/25 text-accent-hi inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>Sign In to YTEC</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {authStatus?.ytec.signedIn && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setPasswordErr(null);
                          setPasswordMsg(null);
                          if (newPassword.length < 6) {
                            setPasswordErr("Password must be at least 6 characters.");
                            return;
                          }
                          if (newPassword !== confirmNewPassword) {
                            setPasswordErr("Passwords do not match.");
                            return;
                          }
                          setPasswordBusy(true);
                          try {
                            const res = await updateYtecPassword(newPassword);
                            setNewPassword("");
                            setConfirmNewPassword("");
                            setPasswordMsg(res);
                          } catch (err) {
                            setPasswordErr(
                              err instanceof Error ? err.message : String(err)
                            );
                          } finally {
                            setPasswordBusy(false);
                          }
                        }}
                        className="grid grid-cols-1 md:grid-cols-3 gap-2 text-caption"
                      >
                        <div className="relative">
                          <input
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            value={newPassword}
                            disabled={passwordBusy}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="New password (min 6 chars)"
                            className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 pr-8 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => setShowNewPassword((v) => !v)}
                            title={showNewPassword ? "Hide password" : "Show password"}
                            aria-label={
                              showNewPassword ? "Hide password" : "Show password"
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-tertiary hover:text-ink cursor-pointer"
                          >
                            {showNewPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        <input
                          type={showNewPassword ? "text" : "password"}
                          autoComplete="new-password"
                          value={confirmNewPassword}
                          disabled={passwordBusy}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Confirm new password"
                          className="w-full bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
                        />
                        <button
                          type="submit"
                          disabled={
                            passwordBusy || !newPassword || !confirmNewPassword
                          }
                          className="px-3 py-1.5 border border-accent/60 bg-accent/15 hover:bg-accent/25 text-accent-hi text-micro uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>
                            {passwordBusy ? "Saving..." : "Set / Update Password"}
                          </span>
                        </button>
                      </form>
                    )}

                    {passwordMsg && (
                      <div className="p-2 border border-status-complete/40 bg-status-complete/10 text-caption text-status-complete">
                        {passwordMsg}
                      </div>
                    )}
                    {passwordErr && (
                      <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical">
                        {passwordErr}
                      </div>
                    )}
                  </div>

                  {/* X25519 E2EE Identity */}
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-ink">
                        <KeyRound className="w-3.5 h-3.5 text-status-complete shrink-0" />
                        <span>X25519 End-to-End Encryption Identity</span>
                      </div>
                      {e2eeLoadErr && !e2eeIdentity ? (
                        <div className="text-caption text-status-warning">
                          {e2eeLoadErr}
                        </div>
                      ) : (
                        <div className="text-caption text-ink-secondary">
                          Fingerprint:{" "}
                          <span className="text-status-complete font-semibold tracking-wider">
                            {e2eeIdentity?.fingerprint ?? "Generating..."}
                          </span>{" "}
                          ·{" "}
                          <span>
                            {e2eeIdentity?.storedInKeyring
                              ? "Private key locked in Windows Credential Manager"
                              : "Browser preview key"}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-micro">
                      <button
                        type="button"
                        onClick={() => openDirectMessage(profile.userId)}
                        className="px-2.5 py-1.5 border border-status-complete/50 bg-status-complete/15 text-status-complete hover:bg-status-complete/25 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <MessageSquareLock className="w-3.5 h-3.5" />
                        <span>Personal Log</span>
                      </button>
                      {!confirmRotate ? (
                        <button
                          type="button"
                          onClick={() => setConfirmRotate(true)}
                          className="px-2.5 py-1.5 border border-line-strong bg-surface-elevated text-ink-secondary hover:text-ink whitespace-nowrap cursor-pointer"
                        >
                          Rotate Key
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={rotatingKey}
                          onClick={async () => {
                            setRotatingKey(true);
                            try {
                              const next = await rotateE2eeIdentity();
                              setE2eeIdentity(next);
                              setConfirmRotate(false);
                              await refreshJournalStatus();
                              setMsg(
                                "Rotated X25519 identity keypair in Windows Credential Manager."
                              );
                            } catch (e) {
                              setErr(e instanceof Error ? e.message : String(e));
                            } finally {
                              setRotatingKey(false);
                            }
                          }}
                          className="px-2.5 py-1.5 border border-status-critical/60 bg-status-critical/15 text-status-warning inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${
                              rotatingKey ? "animate-spin" : ""
                            }`}
                          />
                          <span>Confirm Rotate (Invalidates Old DMs)</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab: Career Telemetry & Lifetime Ranks (consolidated from stacked bottom bands) */}
              {profilePane === "career" && (
                <div className="p-4 space-y-4">
                  <CareerTelemetryStrip profile={profile} />
                  <CareerDashboardPanel />
                </div>
              )}
            </section>
          </div>
        )}

        {subTab === "roster" && (() => {
          const simBundle = getDevSquadronPreviewBundle(
            devWingPreview,
            activeSystemName,
            snapshot?.systemAddress ?? 560182888811
          );
          const effectiveRoster: UserProfile[] =
            simBundle.roster.length > 0
              ? [
                  ...roster,
                  ...simBundle.roster.filter(
                    (s) => !roster.some((r) => r.userId === s.userId)
                  ),
                ]
              : roster;
          const existingAnchorUids = new Set(
            (liveTelemetry?.remoteAnchors ?? []).map((a) => a.userId)
          );
          if (liveTelemetry?.selfAnchor?.userId) {
            existingAnchorUids.add(liveTelemetry.selfAnchor.userId);
          }
          const gatewayOnlineAnchors = Object.values(onlinePresenceByUserId)
            .filter((m) => !existingAnchorUids.has(m.userId))
            .map((m) => ({
              userId: m.userId,
              cmdrName: m.cmdrName,
              handle: m.handle,
              shipType: m.shipType,
              isSelf: m.userId === profile?.userId,
              systemAddress: null,
              inHip88323: m.systemName?.toLowerCase() === "hip 88323",
              mode: m.mode ?? "docked",
              confidence: "sector_only" as const,
              originBodyId: null,
              originStationName: m.systemName,
              destBodyId: null,
              destName: null,
              departedAtUtc: 0,
              scoActive: false,
              fuelBurnRateTps: 0,
              latLonAlt: null,
              paceFactor: 1,
              privacyMode: "live_telemetry" as const,
              updatedAt: m.onlineAt,
            }));
          const presence = buildSquadronPresenceIndex({
            roster: effectiveRoster,
            remoteAnchors: [
              ...(liveTelemetry?.remoteAnchors ?? []),
              ...gatewayOnlineAnchors,
              ...simBundle.remoteAnchors,
            ],
            selfAnchor: liveTelemetry?.selfAnchor,
            activeProfile: profile,
            managedSystems: snapshot?.managedSystems,
            activeWing: liveTelemetry?.activeWing,
          });
          const filteredRoster = effectiveRoster.filter((m) => {
            if (rosterDivisionFilter === "all") return true;
            return (
              inferDivisionForProfile(m.squadronTitle, m.role).id ===
              rosterDivisionFilter
            );
          });
          const totalFleetHaulCap = effectiveRoster.reduce(
            (sum, m) => sum + (m.shipCargoCapacity || 0),
            0
          );
          const totalFleetTons = effectiveRoster.reduce(
            (sum, m) => sum + (m.totalDeliveredTons || 0),
            0
          );
          const maxMemberTons = Math.max(
            1,
            ...effectiveRoster.map((m) => m.totalDeliveredTons || 0)
          );
          const livePilotCount = effectiveRoster.filter((m) =>
            Boolean(presence.byUserId.get(m.userId))
          ).length;

          const tzList = Array.from(
            new Set(
              [
                profile.timezone,
                ...effectiveRoster.map((m) => m.timezone),
                "UTC",
              ]
                .map((t) => t?.trim().toUpperCase())
                .filter((t): t is string => Boolean(t))
            )
          );
          const clocks = tzList
            .map((tz) => formatTimezoneClock(tz, clockNowMs))
            .filter((c): c is NonNullable<typeof c> => c !== null);

          return (
          <section className="space-y-4">
            {/* Staff Member Approvals surfaced directly on Roster for zero-hunting access */}
            <MemberApprovalsPanel
              canManage={hasYtecCapability(
                "approve_members",
                authStatus?.ytec.role,
                Boolean(authStatus?.ytec.approved)
              )}
            />

            {/* Plan 87 M87.3: Squadron Watch Header + Summary KPIs */}
            <div className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Users className="w-4 h-4 text-accent-hi" />
                  <h2 className="text-xs uppercase tracking-[0.16em] text-ink font-semibold">
                    YKE Technologies Squadron Roster Board ({effectiveRoster.length})
                  </h2>
                  {devWingPreview && (
                    <span className="px-1.5 py-0.5 text-micro uppercase border border-status-active/60 bg-status-active/15 text-status-active">
                      Dev Wing Simulation Active
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-micro uppercase">
                  {IS_DEV_BRIDGE_BUILD && (
                    <button
                      type="button"
                      onClick={() => setDevWingPreview((v) => !v)}
                      title="Dev-only simulated multi-pilot wing preview (excluded from main release)"
                      className={`px-2.5 py-1 border inline-flex items-center gap-1.5 cursor-pointer ${
                        devWingPreview
                          ? "border-status-active/60 bg-status-active/15 text-status-active"
                          : "border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55"
                      }`}
                    >
                      <FlaskConical className="w-3 h-3" />
                      <span>
                        {devWingPreview ? "Exit Wing Preview" : "Simulate Wing (Dev)"}
                      </span>
                    </button>
                  )}
                  {effectiveRoster.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        allRosterMin
                          ? rosterCollapse.expandAll()
                          : rosterCollapse.collapseAll(
                              effectiveRoster.map((m) => m.userId)
                            )
                      }
                      className="px-2 py-1 border border-hairline bg-surface-canvas text-accent-hi hover:border-accent cursor-pointer"
                    >
                      {allRosterMin ? "Expand All" : "Compact View"}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-surface-canvas border border-hairline px-3 py-2">
                  <div className="text-micro uppercase text-ink-tertiary">Approved Crew</div>
                  <div className="text-sm font-semibold text-ink">{effectiveRoster.length}</div>
                </div>
                <div className="bg-surface-canvas border border-hairline px-3 py-2">
                  <div className="text-micro uppercase text-ink-tertiary">Live Telemetry</div>
                  <div className="text-sm font-semibold text-status-complete">
                    {livePilotCount} active
                  </div>
                </div>
                <div className="bg-surface-canvas border border-hairline px-3 py-2">
                  <div className="text-micro uppercase text-ink-tertiary">Combined Lift</div>
                  <div className="text-sm font-semibold text-accent-hi">
                    {totalFleetHaulCap.toLocaleString()} t
                  </div>
                </div>
                <div className="bg-surface-canvas border border-hairline px-3 py-2">
                  <div className="text-micro uppercase text-ink-tertiary">Colony Delivered</div>
                  <div className="text-sm font-semibold text-status-complete">
                    {totalFleetTons.toLocaleString()} t
                  </div>
                </div>
              </div>

              {/* Division Filter Pills + Squadron Shift Clocks */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline/70 text-micro">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setRosterDivisionFilter("all")}
                    className={`px-2 py-0.5 border uppercase cursor-pointer ${
                      rosterDivisionFilter === "all"
                        ? "border-accent bg-accent/18 text-accent-hi"
                        : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                    }`}
                  >
                    All Divisions
                  </button>
                  {CORPORATE_DIVISIONS.map((div) => {
                    const active = rosterDivisionFilter === div.id;
                    return (
                      <button
                        key={div.id}
                        type="button"
                        onClick={() => setRosterDivisionFilter(div.id)}
                        className={`px-2 py-0.5 border uppercase cursor-pointer ${
                          active
                            ? div.badgeClass
                            : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {div.shortLabel}
                      </button>
                    );
                  })}
                </div>

                {clocks.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-ink-secondary uppercase tracking-wider">
                      <Clock className="w-3 h-3 text-accent-hi" />
                      <span>Squadron Shift Clocks:</span>
                    </span>
                    {clocks.map((c) => (
                      <span
                        key={c.label}
                        className="px-1.5 py-0.5 bg-surface-canvas border border-hairline inline-flex items-center gap-1"
                      >
                        <span className="text-ink font-semibold">
                          {c.localTime24}
                        </span>
                        <span className="text-accent-hi">{c.label}</span>
                        <span
                          className={
                            c.shift === "EVENING"
                              ? "text-status-complete"
                              : c.shift === "DAY"
                                ? "text-status-active"
                                : "text-ink-tertiary"
                          }
                        >
                          {c.shift}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {effectiveRoster.length === 0 ? (
              <div className="relic-panel p-6 font-mono-tabular space-y-3">
                <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
                  <Users className="w-4 h-4 text-accent-hi" />
                  <span>No Synced YTEC Colleagues Yet</span>
                </div>
                <p className="text-xs font-sans text-ink-secondary max-w-xl leading-relaxed">
                  You are currently running in local containment mode. Connect your
                  private YTEC Supabase endpoint and sign in with Discord OAuth to
                  sync approved squadron profiles, timezones, avatars, and hauling
                  assignments across {activeSystemName}.
                </p>
                <button
                  type="button"
                  onClick={() => openSettingsTab("cloud")}
                  className="px-3 py-1.5 text-micro uppercase border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 cursor-pointer"
                >
                  Configure YTEC Supabase &amp; Discord Sign-In
                </button>
              </div>
            ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {filteredRoster.map((member) => {
                const isSelf = member.userId === profile.userId;
                const isSim = member.userId.startsWith("dev-sim:");
                const min = rosterCollapse.isCollapsed(member.userId);
                const div = inferDivisionForProfile(member.squadronTitle, member.role);
                const pres = presence.byUserId.get(member.userId) ?? null;
                const memberCarrier =
                  member.homeCarrierMarketId != null
                    ? carrierById.get(member.homeCarrierMarketId)
                    : undefined;
                const memberClaims = claims.filter(
                  (c) =>
                    c.ownerUserId === member.userId ||
                    c.cmdrName === member.cmdrName
                );
                const sharePct = Math.round(
                  ((member.totalDeliveredTons || 0) / maxMemberTons) * 100
                );

                return (
                  <div
                    key={member.userId}
                    className={`relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular ${
                      isSelf ? "border-accent/55" : ""
                    }`}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => rosterCollapse.toggle(member.userId)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          rosterCollapse.toggle(member.userId);
                        }
                      }}
                      className="flex items-start justify-between gap-3 cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarCircle profile={member} size={48} />
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold text-ink truncate">
                              CMDR {member.cmdrName}
                            </span>
                            {member.handle && (
                              <span className="text-caption text-accent-hi">
                                @{member.handle}
                              </span>
                            )}
                            {isSelf && (
                              <span className="px-1.5 py-0.2 text-micro border border-status-complete/50 bg-status-complete/15 text-status-complete">
                                YOU
                              </span>
                            )}
                            {isSim && (
                              <span className="px-1.5 py-0.2 text-micro border border-status-active/50 bg-status-active/15 text-status-active">
                                SIM
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-micro">
                            <span className={`px-1.5 py-0.2 border uppercase ${div.badgeClass}`}>
                              {div.shortLabel}
                            </span>
                            <span className="text-ink-secondary truncate">
                              {member.squadronTitle || "YKE Technologies Pilot"} ·{" "}
                              {member.role.toUpperCase()}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {pres ? (
                          <span className="px-2 py-0.5 text-micro uppercase border border-status-complete/50 bg-status-complete/12 text-status-complete inline-flex items-center gap-1">
                            <Radio className="w-3 h-3" />
                            <span>{pres.mode}</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-tertiary">
                            Standby
                          </span>
                        )}
                        <span className="text-ink-secondary">
                          {min ? (
                            <ChevronRight className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </div>
                    </div>

                    {!min && (
                      <div className="border-t border-hairline pt-3 space-y-2.5 text-caption">
                        {/* Live ship & posting line */}
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-canvas border border-hairline px-2.5 py-1.5 text-micro">
                          <span className="inline-flex items-center gap-1.5 text-ink">
                            <Ship className="w-3 h-3 text-accent-hi shrink-0" />
                            <span>
                              {pres?.shipType || (isSelf ? snapshot?.pilot.shipType : null) || "Vessel standby"}
                            </span>
                          </span>
                          <span className="text-ink-secondary truncate">
                            {pres?.systemName || (isSelf ? activeSystemName : "Unreported system")}
                            {pres?.locationDetail ? ` · ${pres.locationDetail}` : ""}
                          </span>
                        </div>

                        {member.bio && (
                          <p className="text-ink-secondary font-sans text-xs leading-relaxed">
                            {member.bio}
                          </p>
                        )}

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-canvas border border-hairline p-2 text-micro">
                          <div>
                            <div className="text-ink-tertiary">TIMEZONE</div>
                            <div className="text-ink font-semibold">
                              {member.timezone || "--"}
                            </div>
                          </div>
                          <div>
                            <div className="text-ink-tertiary">HAUL CAP</div>
                            <div className="text-ink font-semibold">
                              {member.shipCargoCapacity} t ({member.defaultPadSize})
                            </div>
                          </div>
                          <div>
                            <div className="text-ink-tertiary">HOME CARRIER</div>
                            <div className="text-accent-hi truncate">
                              {memberCarrier
                                ? memberCarrier.callsign
                                : "Unassigned"}
                            </div>
                          </div>
                          <div>
                            <div className="text-ink-tertiary">ACTIVE CLAIMS</div>
                            <div className="text-status-complete font-semibold">
                              {memberClaims.length}
                            </div>
                          </div>
                        </div>

                        {/* Relative Haulage Contribution Spectrograph */}
                        <div className="border border-hairline bg-surface-canvas">
                          <MagnitudeBarRow
                            pct={sharePct}
                            tone="complete"
                            left={
                              <span className="text-micro uppercase text-ink-secondary">
                                Colony Contribution
                              </span>
                            }
                            right={
                              <span className="text-caption font-semibold text-status-complete">
                                {member.totalDeliveredTons.toLocaleString()} t
                              </span>
                            }
                          />
                        </div>

                        {member.pinnedCommodities.length > 0 && (
                          <div className="bg-surface-canvas border border-hairline px-2.5 py-2 space-y-1">
                            <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                              Commodity Focus
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {member.pinnedCommodities.slice(0, 12).map((sym) => (
                                <span
                                  key={sym}
                                  className="px-1.5 py-0.5 text-micro border border-accent/40 bg-accent/10 text-accent-hi"
                                >
                                  {formatCommodityDisplayName(sym)}
                                </span>
                              ))}
                              {member.pinnedCommodities.length > 12 && (
                                <span className="px-1.5 py-0.5 text-micro text-ink-secondary">
                                  +{member.pinnedCommodities.length - 12} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-tertiary">
                          <span className="inline-flex items-center gap-1">
                            <Shield className="w-3 h-3" />
                            <span>
                              {member.authProvider === "discord_ytec"
                                ? "Verified YTEC Account"
                                : "Local Containment Profile"}
                            </span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              <span>
                                {member.encryptionPubkey
                                  ? "E2EE Ready"
                                  : "Key Pending"}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setActiveView("galaxy")}
                              title="Locate on Galactic Map"
                              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3" />
                              <span>Locate</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSim}
                              onClick={() => openDirectMessage(member.userId)}
                              className="px-2 py-0.5 border border-status-complete/50 bg-status-complete/12 text-status-complete hover:bg-status-complete/25 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                            >
                              <MessageSquareLock className="w-3 h-3" />
                              <span>Message (E2EE)</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Solo / Small-Crew Graceful Balance Card (eliminates empty void when roster has 1 member) */}
              {effectiveRoster.length <= 1 && (
                <div className="relic-panel relic-hud-frame p-4 space-y-3.5 font-mono-tabular">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink font-semibold">
                      <Shield className="w-4 h-4 text-accent-hi" />
                      <span>YKE Technologies Squadron Readiness</span>
                    </div>
                    <span className="px-1.5 py-0.5 text-micro uppercase border border-status-complete/50 bg-status-complete/12 text-status-complete">
                      Peace is Paramount
                    </span>
                  </div>
                  <p className="text-xs font-sans text-ink-secondary leading-relaxed">
                    Approved YTEC &amp; XPA commanders appear automatically here once they sign in through your private YTEC Supabase hub and exchange X25519 E2EE keys.
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-micro">
                    <div className="bg-surface-canvas border border-hairline p-2.5 space-y-0.5">
                      <div className="text-ink-tertiary uppercase">E2EE Transport</div>
                      <div className="text-status-complete font-semibold">
                        {e2eeIdentity?.fingerprint ? "Identity Ready" : "Initializing"}
                      </div>
                    </div>
                    <div className="bg-surface-canvas border border-hairline p-2.5 space-y-0.5">
                      <div className="text-ink-tertiary uppercase">Active Anchor</div>
                      <div className="text-accent-hi font-semibold truncate">
                        {activeSystemName}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-micro uppercase">
                    <button
                      type="button"
                      onClick={() => {
                        applyPageSubTab("squadron", "initiatives");
                        setActiveView("squadron");
                      }}
                      className="px-2.5 py-1.5 border border-accent/55 bg-accent/14 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Target className="w-3 h-3" />
                      <span>Squadron Initiatives</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        applyPageSubTab("squadron", "chronicle");
                        setActiveView("squadron");
                      }}
                      className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>Flight Chronicle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView("comms")}
                      className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-complete hover:border-status-complete/55 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageSquareLock className="w-3 h-3" />
                      <span>Open Forums</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}
          </section>
          );
        })()}
      </div>
    </div>
  );
}
