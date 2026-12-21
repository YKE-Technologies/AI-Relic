import { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  MessageSquareLock,
  Pencil,
  RefreshCw,
  Save,
  Shield,
  Ship,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import {
  getE2eeIdentity,
  getHaulerStats,
  getMultiDisciplineStats,
  rotateE2eeIdentity,
  signOutYtec,
  updateUserProfile,
  updateYtecPassword,
  type HaulerStatsSummary,
  type MultiDisciplineStats,
} from "../../lib/ipc";
import { formatCommodityDisplayName } from "../../lib/commodities/catalog";
import { formatTimezoneClock } from "../../lib/social/timezones";
import type { E2eeIdentityInfo, UserProfile } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";

type ProfileSubTab = "my_profile" | "roster";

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
      ? "border-[#3B9EFF]/60"
      : "border-[#D93848]/55";

  if (profile.avatarDataUrl) {
    return (
      <img
        src={profile.avatarDataUrl}
        alt={profile.cmdrName}
        style={{ width: size, height: size }}
        className={`rounded-full object-cover border-2 ${ringColor} bg-[#090A0D] shrink-0`}
      />
    );
  }
  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-full border-2 ${ringColor} bg-[#090A0D] flex items-center justify-center font-mono-tabular font-semibold text-[#EDF2FA] shrink-0`}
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
  const setTelemetryPrivacy = useAppStore((s) => s.setTelemetryPrivacy);

  const [e2eeIdentity, setE2eeIdentity] = useState<E2eeIdentityInfo | null>(
    null
  );
  const [haulerStats, setHaulerStats] = useState<HaulerStatsSummary | null>(
    null
  );
  const [disciplineStats, setDisciplineStats] =
    useState<MultiDisciplineStats | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());

  useEffect(() => {
    void getE2eeIdentity()
      .then(setE2eeIdentity)
      .catch(() => {});
    void getHaulerStats()
      .then(setHaulerStats)
      .catch(() => {});
    void getMultiDisciplineStats()
      .then(setDisciplineStats)
      .catch(() => {});
    const timer = window.setInterval(() => setClockNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const profile = snapshot?.activeProfile ?? null;
  const roster = snapshot?.roster ?? [];
  const carriers = snapshot?.carriers ?? [];
  const claims = snapshot?.claims ?? [];
  const plans = snapshot?.plans ?? [];

  const [subTab, setSubTab] = useState<ProfileSubTab>(mode ?? "my_profile");

  useEffect(() => {
    if (mode) setSubTab(mode);
  }, [mode]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rosterCollapse = useCollapsibleSet("roster.cards");
  const [profilePane, setProfilePane] = useState<"loadout" | "security">(
    "loadout"
  );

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
      <div className="flex-1 p-6 text-xs font-mono-tabular text-[#8B93A7]">
        Loading Commander Profile...
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Sub-tab header */}
      <div className="px-5 py-2.5 border-b border-[#242936] bg-[#101218]/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {mode ? (
          <div className="inline-flex items-center gap-2 font-mono-tabular text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
            {mode === "roster" ? (
              <>
                <Users className="w-4 h-4 text-[#6CC6FF]" />
                <span>YTEC Squadron Roster ({roster.length})</span>
              </>
            ) : (
              <>
                <User className="w-4 h-4 text-[#6CC6FF]" />
                <span>Commander Profile</span>
              </>
            )}
          </div>
        ) : (
        <div className="inline-flex border border-[#242936] font-mono-tabular text-[11px]">
          <button
            type="button"
            onClick={() => setSubTab("my_profile")}
            className={`px-3.5 py-1.5 inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === "my_profile"
                ? "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                : "bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>My Profile</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("roster")}
            className={`px-3.5 py-1.5 border-l border-[#242936] inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === "roster"
                ? "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                : "bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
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
          className="px-2.5 py-1 text-[10px] font-mono-tabular uppercase border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]/50 cursor-pointer"
        >
          YTEC Cloud &amp; Sync Settings
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto bg-[#07080B] relic-page-pad space-y-5">
        {subTab === "my_profile" && (
          <div className="grid grid-cols-1 xl:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start font-mono-tabular">
            {/* Left Column: Commander Dossier Rail (Identity + Telemetry + Direct Session Controls) */}
            <aside className="bg-[#101218] border border-[#242936] flex flex-col divide-y divide-[#242936]">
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
                      className="absolute inset-0 rounded-full bg-[#090A0D]/75 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[#EDF2FA] cursor-pointer"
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
                    <h2 className="text-base font-semibold text-[#EDF2FA] tracking-wide truncate">
                      CMDR {cmdrName || profile.cmdrName}
                    </h2>
                    <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                      {sanitizedHandlePreview.length >= 2 && (
                        <span className="text-[#6CC6FF]">
                          @{sanitizedHandlePreview}
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 text-[9px] uppercase border ${
                          profile.authProvider === "discord_ytec"
                            ? "border-[#3B9EFF]/50 bg-[#3B9EFF]/15 text-[#6CC6FF]"
                            : "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                        }`}
                      >
                        {profile.authProvider === "discord_ytec"
                          ? `YTEC ${profile.role}`
                          : "Local Architect"}
                      </span>
                      {timezone.trim() && (
                        <span className="px-1.5 py-0.5 text-[9px] uppercase border border-[#242936] bg-[#090A0D] text-[#E6E8EE] inline-flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5 text-[#6CC6FF]" />
                          <span>{timezone.trim().toUpperCase()}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[#8B93A7] leading-snug">
                      {squadronTitle || "YKE Technologies Pilot"}
                    </div>
                  </div>
                </div>

                <div className="text-[10px] text-[#8B93A7] bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 truncate">
                  {snapshot?.pilot.shipType
                    ? `Ship: ${snapshot.pilot.shipType}`
                    : "Ship telemetry standby"}
                  {snapshot?.pilot.currentSystem
                    ? ` · ${snapshot.pilot.currentSystem}`
                    : ""}
                </div>

                {bio && (
                  <p className="text-[11px] font-sans text-[#C5CCD9] leading-relaxed">
                    {bio}
                  </p>
                )}
              </div>

              {/* Flat 2x2 Hairline Telemetry Grid */}
              <div className="grid grid-cols-2 gap-px bg-[#242936]">
                <div className="bg-[#101218] p-3">
                  <div className="text-[9px] uppercase text-[#8B93A7]">
                    Delivered
                  </div>
                  <div className="text-base font-semibold text-[#4FB39A] mt-0.5">
                    {profile.totalDeliveredTons.toLocaleString()} t
                  </div>
                </div>
                <div className="bg-[#101218] p-3">
                  <div className="text-[9px] uppercase text-[#8B93A7]">
                    Active Claims
                  </div>
                  <div className="text-base font-semibold text-[#EDF2FA] mt-0.5">
                    {myStats.myClaims}{" "}
                    <span className="text-[10px] text-[#8B93A7] font-normal">
                      ({myStats.myClaimTons.toLocaleString()} t)
                    </span>
                  </div>
                </div>
                <div className="bg-[#101218] p-3">
                  <div className="text-[9px] uppercase text-[#8B93A7]">
                    Authored Plans
                  </div>
                  <div className="text-base font-semibold text-[#6CC6FF] mt-0.5">
                    {myStats.myPlans} slots
                  </div>
                </div>
                <div className="bg-[#101218] p-3">
                  <div className="text-[9px] uppercase text-[#8B93A7] flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5 text-[#4FB39A]" />
                    <span>E2EE Key</span>
                  </div>
                  <div className="text-[11px] font-semibold text-[#4FB39A] mt-1 truncate">
                    {e2eeIdentity?.fingerprint ??
                      (profile.encryptionPubkey ? "Active" : "Initializing")}
                  </div>
                </div>
              </div>

              {/* Direct Dossier Actions (Always Visible: Edit Profile + Sign Out / Sign In) */}
              <div className="p-3.5 space-y-2 bg-[#0D1016]">
                <div className="flex items-center justify-between text-[9px] text-[#5A6275]">
                  <span>USER ID</span>
                  <span className="truncate max-w-[200px]" title={profile.userId}>
                    {profile.userId}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-[10px]">
                  {!editing ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMsg(null);
                        setErr(null);
                        setProfilePane("loadout");
                        setEditing(true);
                      }}
                      className="flex-1 py-1.5 px-2.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer"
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
                      className="flex-1 py-1.5 px-2.5 border border-[#32394B] bg-[#161922] text-[#E6E8EE] hover:border-[#6CC6FF] inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer"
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
                      className="py-1.5 px-2.5 border border-[#D93848]/50 bg-[#D93848]/10 hover:bg-[#D93848]/20 text-[#F04E5E] inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer disabled:opacity-40"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>{signingOut ? "..." : "Sign Out"}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSignInModalOpen(true)}
                      className="py-1.5 px-2.5 border border-[#4FB39A]/50 bg-[#4FB39A]/15 hover:bg-[#4FB39A]/25 text-[#4FB39A] inline-flex items-center justify-center gap-1.5 uppercase tracking-wider cursor-pointer"
                    >
                      <LogIn className="w-3 h-3" />
                      <span>Sign In</span>
                    </button>
                  )}
                </div>

                {(msg || err) && (
                  <div className="text-[10px] pt-0.5">
                    {msg && <span className="text-[#4FB39A]">{msg}</span>}
                    {err && <span className="text-[#F04E5E]">{err}</span>}
                  </div>
                )}
              </div>
            </aside>

            {/* Right Column: Focused Tabbed Workspace */}
            <section className="bg-[#101218] border border-[#242936] flex flex-col min-w-0">
              {/* Hairline Sub-Tab Bar */}
              <div className="px-4 border-b border-[#242936] bg-[#0E1016] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-[11px] uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => setProfilePane("loadout")}
                    className={`px-3 py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      profilePane === "loadout"
                        ? "border-b-[#3B9EFF] text-[#EDF2FA]"
                        : "border-b-transparent text-[#8B93A7] hover:text-[#E6E8EE]"
                    }`}
                  >
                    <Ship className="w-3.5 h-3.5" />
                    <span>Loadout &amp; Telemetry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfilePane("security")}
                    className={`px-3 py-2.5 border-b-2 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      profilePane === "security"
                        ? "border-b-[#3B9EFF] text-[#EDF2FA]"
                        : "border-b-transparent text-[#8B93A7] hover:text-[#E6E8EE]"
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Account &amp; Security</span>
                  </button>
                </div>

                {editing && profilePane === "loadout" && (
                  <div className="flex items-center gap-2 py-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2 py-1 border border-[#32394B] bg-[#161922] text-[#E6E8EE] hover:border-[#3B9EFF] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3 h-3" />
                      <span>Avatar</span>
                    </button>
                    {avatarDraft && (
                      <button
                        type="button"
                        onClick={() => setAvatarDraft(null)}
                        className="px-2 py-1 border border-[#D93848]/40 text-[#F04E5E] hover:bg-[#D93848]/15 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave()}
                      className="px-3 py-1 bg-[#3B9EFF]/20 border border-[#3B9EFF]/60 text-[#EDF2FA] hover:bg-[#3B9EFF]/30 inline-flex items-center gap-1 uppercase cursor-pointer disabled:opacity-40"
                    >
                      <Save className="w-3 h-3" />
                      <span>{saving ? "Saving..." : "Save Changes"}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Tab 1: Loadout, Wishlist & Telemetry Sharing */}
              {profilePane === "loadout" && (
                <div className="divide-y divide-[#242936]">
                  {!editing ? (
                    <>
                      {/* Crisp Key-Value Ledger (No nested cards) */}
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
                            Flight &amp; Hauling Defaults
                          </span>
                          <span className="text-[10px] text-[#5A6275]">
                            Drives Hauling claims &amp; market sourcing
                          </span>
                        </div>

                        <div className="divide-y divide-[#1E2330] border-t border-b border-[#1E2330] text-[11px]">
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-[#8B93A7]">Hauler Cargo Capacity</span>
                            <span className="text-[#EDF2FA] font-semibold">
                              {profile.shipCargoCapacity.toLocaleString()} t
                            </span>
                          </div>
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-[#8B93A7]">Default Landing Pad</span>
                            <span className="text-[#EDF2FA] font-semibold">
                              {profile.defaultPadSize === "M" ? "Medium (M)" : "Large (L)"}
                            </span>
                          </div>
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-[#8B93A7]">Default Sourcing Radius</span>
                            <span className="text-[#EDF2FA] font-semibold">
                              {profile.defaultSourcingLy} LY
                            </span>
                          </div>
                          <div className="py-2 flex items-center justify-between gap-4">
                            <span className="text-[#8B93A7]">Home YTEC Carrier</span>
                            <span className="text-[#6CC6FF] font-semibold truncate">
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
                          <span className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
                            Pinned Commodity Wishlist ({profile.pinnedCommodities.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveView("commodities")}
                            className="text-[10px] text-[#6CC6FF] hover:underline cursor-pointer"
                          >
                            Manage in Commodities
                          </button>
                        </div>
                        {profile.pinnedCommodities.length === 0 ? (
                          <div className="text-[11px] text-[#5A6275]">
                            No commodities pinned yet. Pin priorities from the Commodities tab to surface them on Dashboard.
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {profile.pinnedCommodities.map((sym) => (
                              <span
                                key={sym}
                                className="px-2 py-1 text-[10px] border border-[#3B9EFF]/35 bg-[#3B9EFF]/10 text-[#6CC6FF]"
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
                    <div className="p-4 space-y-4 text-[11px]">
                      <div className="space-y-3">
                        <div className="text-[10px] uppercase tracking-[0.14em] text-[#6CC6FF]">
                          Commander Identity &amp; Bio
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              CMDR Display Name
                            </span>
                            <input
                              type="text"
                              maxLength={48}
                              value={cmdrName}
                              onChange={(e) => setCmdrName(e.target.value)}
                              className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              Handle (@a-z, 0-9, _, -)
                            </span>
                            <div className="flex items-center bg-[#090A0D] border border-[#242936]">
                              <span className="pl-2.5 text-[#6CC6FF]">@</span>
                              <input
                                type="text"
                                maxLength={24}
                                value={handle}
                                onChange={(e) => setHandle(e.target.value)}
                                placeholder="dylan_d"
                                className="w-full bg-transparent px-1.5 py-1.5 text-[#E6E8EE] focus:outline-none"
                              />
                            </div>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              Squadron Title
                            </span>
                            <input
                              type="text"
                              maxLength={64}
                              value={squadronTitle}
                              onChange={(e) => setSquadronTitle(e.target.value)}
                              placeholder="Director // Colony Architect"
                              className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              Timezone
                            </span>
                            <input
                              type="text"
                              list="ytec-timezones"
                              maxLength={24}
                              value={timezone}
                              onChange={(e) => setTimezone(e.target.value)}
                              placeholder="EST"
                              className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] uppercase"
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
                          <span className="text-[10px] text-[#8B93A7] uppercase">
                            Commander Bio / Colony Notes ({bio.length}/600)
                          </span>
                          <textarea
                            rows={2}
                            maxLength={600}
                            value={bio}
                            onChange={(e) => setBio(e.target.value)}
                            placeholder="Timezone, primary hauling ships, active HIP 88323 assignments..."
                            className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] resize-y"
                          />
                        </label>
                      </div>

                      <div className="border-t border-[#242936] pt-3 space-y-3">
                        <div className="text-[10px] uppercase tracking-[0.14em] text-[#6CC6FF]">
                          Hauling &amp; Carrier Defaults
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              Hauler Capacity (t)
                            </span>
                            <input
                              type="number"
                              min={16}
                              max={10000}
                              value={shipCap}
                              onChange={(e) => setShipCap(e.target.value)}
                              className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              Default Landing Pad
                            </span>
                            <select
                              value={padSize}
                              onChange={(e) =>
                                setPadSize(e.target.value as "L" | "M")
                              }
                              className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE]"
                            >
                              <option value="L">Large (L)</option>
                              <option value="M">Medium (M)</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              Sourcing Radius (LY)
                            </span>
                            <input
                              type="number"
                              min={5}
                              max={500}
                              value={sourcingLy}
                              onChange={(e) => setSourcingLy(e.target.value)}
                              className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[#8B93A7] uppercase">
                              Home YTEC Carrier
                            </span>
                            <select
                              value={homeCarrier}
                              onChange={(e) => setHomeCarrier(e.target.value)}
                              className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE]"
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

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#8B93A7]">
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
                              className="px-2 py-0.5 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] cursor-pointer"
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
                      <div className="text-[11px] uppercase tracking-[0.12em] text-[#EDF2FA]">
                        Live HIP 88323 Map Telemetry Sharing
                      </div>
                      <div className="text-[10px] text-[#8B93A7]">
                        Controls what approved YTEC colleagues see on the shared 3D Map.
                      </div>
                    </div>
                    <div className="inline-flex border border-[#242936] text-[10px] uppercase shrink-0">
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
                              idx > 0 ? "border-l border-[#242936]" : ""
                            } ${
                              active
                                ? "bg-[#38D9F5]/20 text-[#38D9F5]"
                                : "bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA]"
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

              {/* Tab 2: Account, Password & E2EE Security */}
              {profilePane === "security" && (
                <div className="divide-y divide-[#242936]">
                  {/* YTEC Account & Password */}
                  <div className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-[#EDF2FA]">
                          <Shield className="w-3.5 h-3.5 text-[#3B9EFF]" />
                          <span>YTEC Account &amp; Password</span>
                          <span
                            className={`px-1.5 py-0.5 text-[9px] uppercase border ${
                              authStatus?.ytec.signedIn
                                ? authStatus.ytec.approved
                                  ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                                  : "border-[#D99B38]/50 bg-[#D99B38]/15 text-[#D99B38]"
                                : "border-[#32394B] bg-[#161922] text-[#8B93A7]"
                            }`}
                          >
                            {authStatus?.ytec.signedIn
                              ? `${authStatus.ytec.role} · ${
                                  authStatus.ytec.approved ? "approved" : "pending"
                                }`
                              : "local only"}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#8B93A7]">
                          {authStatus?.ytec.signedIn
                            ? "Set or update a password on this YTEC account so you can sign in with Email + Password as well as Discord."
                            : "Sign in with Discord or Email + Password to sync shared HIP 88323 operations."}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-[10px]">
                        <button
                          type="button"
                          onClick={() => openSettingsTab("cloud")}
                          className="px-2.5 py-1.5 border border-[#32394B] bg-[#161922] text-[#8B93A7] hover:text-[#EDF2FA] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Cloud className="w-3.5 h-3.5" />
                          <span>Cloud Sync</span>
                        </button>
                        {!authStatus?.ytec.signedIn && (
                          <button
                            type="button"
                            onClick={() => setSignInModalOpen(true)}
                            className="px-2.5 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 hover:bg-[#3B9EFF]/25 text-[#6CC6FF] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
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
                        className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]"
                      >
                        <div className="relative">
                          <input
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            value={newPassword}
                            disabled={passwordBusy}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="New password (min 6 chars)"
                            className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 pr-8 text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => setShowNewPassword((v) => !v)}
                            title={showNewPassword ? "Hide password" : "Show password"}
                            aria-label={
                              showNewPassword ? "Hide password" : "Show password"
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-[#5A6275] hover:text-[#E6E8EE] cursor-pointer"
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
                          className="w-full bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
                        />
                        <button
                          type="submit"
                          disabled={
                            passwordBusy || !newPassword || !confirmNewPassword
                          }
                          className="px-3 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 hover:bg-[#3B9EFF]/25 text-[#6CC6FF] text-[10px] uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>
                            {passwordBusy ? "Saving..." : "Set / Update Password"}
                          </span>
                        </button>
                      </form>
                    )}

                    {passwordMsg && (
                      <div className="p-2 border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[11px] text-[#4FB39A]">
                        {passwordMsg}
                      </div>
                    )}
                    {passwordErr && (
                      <div className="p-2 border border-[#D93848]/50 bg-[#D93848]/10 text-[11px] text-[#FFD4D8]">
                        {passwordErr}
                      </div>
                    )}
                  </div>

                  {/* X25519 E2EE Identity */}
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-[#EDF2FA]">
                        <KeyRound className="w-3.5 h-3.5 text-[#4FB39A] shrink-0" />
                        <span>X25519 End-to-End Encryption Identity</span>
                      </div>
                      <div className="text-[11px] text-[#8B93A7]">
                        Fingerprint:{" "}
                        <span className="text-[#4FB39A] font-semibold tracking-wider">
                          {e2eeIdentity?.fingerprint ?? "Generating..."}
                        </span>{" "}
                        ·{" "}
                        <span>
                          {e2eeIdentity?.storedInKeyring
                            ? "Private key locked in Windows Credential Manager"
                            : "Browser preview key"}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-[10px]">
                      <button
                        type="button"
                        onClick={() => openDirectMessage(profile.userId)}
                        className="px-2.5 py-1.5 border border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A] hover:bg-[#4FB39A]/25 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <MessageSquareLock className="w-3.5 h-3.5" />
                        <span>Personal Log</span>
                      </button>
                      {!confirmRotate ? (
                        <button
                          type="button"
                          onClick={() => setConfirmRotate(true)}
                          className="px-2.5 py-1.5 border border-[#32394B] bg-[#161922] text-[#8B93A7] hover:text-[#EDF2FA] whitespace-nowrap cursor-pointer"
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
                          className="px-2.5 py-1.5 border border-[#D93848]/60 bg-[#D93848]/15 text-[#F04E5E] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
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
            </section>
          </div>
        )}

        {subTab === "roster" && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[11px]">
              <div className="text-[#8B93A7] uppercase tracking-[0.14em]">
                YKE Technologies Approved Squadron Roster ({roster.length})
              </div>
              {roster.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    allRosterMin
                      ? rosterCollapse.expandAll()
                      : rosterCollapse.collapseAll(rosterIds)
                  }
                  className="px-2 py-0.5 text-[10px] uppercase border border-[#242936] bg-[#101218] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
                >
                  {allRosterMin ? "Expand All" : "Minimize All"}
                </button>
              )}
            </div>

            {/* Live Squadron Shift & Timezone Strip */}
            {(() => {
              const tzList = Array.from(
                new Set(
                  [
                    profile.timezone,
                    ...roster.map((m) => m.timezone),
                    "UTC",
                  ]
                    .map((t) => t?.trim().toUpperCase())
                    .filter((t): t is string => Boolean(t))
                )
              );
              const clocks = tzList
                .map((tz) => formatTimezoneClock(tz, clockNowMs))
                .filter((c): c is NonNullable<typeof c> => c !== null);
              if (clocks.length === 0) return null;
              return (
                <div className="bg-[#101218] border border-[#242936] p-3 flex flex-wrap items-center gap-2 font-mono-tabular text-[10px]">
                  <span className="inline-flex items-center gap-1.5 text-[#8B93A7] uppercase tracking-wider mr-1">
                    <Clock className="w-3.5 h-3.5 text-[#6CC6FF]" />
                    <span>Squadron Shift Clocks:</span>
                  </span>
                  {clocks.map((c) => (
                    <span
                      key={c.label}
                      className="px-2 py-0.5 bg-[#090A0D] border border-[#242936] inline-flex items-center gap-1.5"
                    >
                      <span className="text-[#EDF2FA] font-semibold">
                        {c.localTime24}
                      </span>
                      <span className="text-[#6CC6FF]">{c.label}</span>
                      <span
                        className={
                          c.shift === "EVENING"
                            ? "text-[#4FB39A]"
                            : c.shift === "DAY"
                              ? "text-[#D99B38]"
                              : "text-[#5A6275]"
                        }
                      >
                        {c.shift}
                      </span>
                    </span>
                  ))}
                </div>
              );
            })()}

            {roster.length === 0 ? (
              <div className="bg-[#101218] border border-[#242936] p-6 font-mono-tabular space-y-3">
                <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
                  <Users className="w-4 h-4 text-[#6CC6FF]" />
                  <span>No Synced YTEC Colleagues Yet</span>
                </div>
                <p className="text-xs font-sans text-[#8B93A7] max-w-xl leading-relaxed">
                  You are currently running in local containment mode. Connect your
                  private YTEC Supabase endpoint and sign in with Discord OAuth to
                  sync approved squadron profiles, timezones, avatars, and hauling
                  assignments across HIP 88323.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveView("settings")}
                  className="px-3 py-1.5 text-[10px] uppercase border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 cursor-pointer"
                >
                  Configure YTEC Supabase &amp; Discord Sign-In
                </button>
              </div>
            ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {roster.map((member) => {
                const isSelf = member.userId === profile.userId;
                const min = rosterCollapse.isCollapsed(member.userId);
                const memberCarrier =
                  member.homeCarrierMarketId != null
                    ? carrierById.get(member.homeCarrierMarketId)
                    : undefined;
                const memberClaims = claims.filter(
                  (c) =>
                    c.ownerUserId === member.userId ||
                    c.cmdrName === member.cmdrName
                );
                return (
                  <div
                    key={member.userId}
                    className={`bg-[#101218] border p-4 space-y-3 font-mono-tabular ${
                      isSelf ? "border-[#3B9EFF]/45" : "border-[#242936]"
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
                      className="flex items-center justify-between gap-3 cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarCircle profile={member} size={46} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-[#EDF2FA] truncate">
                              CMDR {member.cmdrName}
                            </span>
                            {member.handle && (
                              <span className="text-[11px] text-[#6CC6FF]">
                                @{member.handle}
                              </span>
                            )}
                            {isSelf && (
                              <span className="px-1 text-[9px] border border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]">
                                YOU
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[#8B93A7] truncate">
                            {member.squadronTitle || "YKE Technologies Pilot"} ·{" "}
                            {member.role.toUpperCase()}
                            {member.timezone ? ` · ${member.timezone}` : ""}
                          </div>
                        </div>
                      </div>
                      <span className="text-[#8B93A7] shrink-0">
                        {min ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    </div>

                    {!min && (
                      <div className="border-t border-[#242936] pt-3 space-y-2.5 text-[11px]">
                        {member.bio ? (
                          <p className="text-[#C5CCD9] font-sans text-xs leading-relaxed">
                            {member.bio}
                          </p>
                        ) : (
                          <div className="text-[#5A6275] text-[10px]">
                            No commander bio written yet.
                          </div>
                        )}

                        <div className="grid grid-cols-4 gap-2 bg-[#090A0D] border border-[#242936] p-2 text-[10px]">
                          <div>
                            <div className="text-[#8B93A7]">TIMEZONE</div>
                            <div className="text-[#EDF2FA] font-semibold">
                              {member.timezone || "--"}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#8B93A7]">HAUL CAP</div>
                            <div className="text-[#EDF2FA] font-semibold">
                              {member.shipCargoCapacity} t ({member.defaultPadSize})
                            </div>
                          </div>
                          <div>
                            <div className="text-[#8B93A7]">HOME CARRIER</div>
                            <div className="text-[#6CC6FF] truncate">
                              {memberCarrier
                                ? memberCarrier.callsign
                                : "Unassigned"}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#8B93A7]">DELIVERED / CLAIMS</div>
                            <div className="text-[#4FB39A]">
                              {member.totalDeliveredTons.toLocaleString()} t · {memberClaims.length}
                            </div>
                          </div>
                        </div>

                        {member.pinnedCommodities.length > 0 && (
                          <div className="bg-[#090A0D] border border-[#242936] px-2.5 py-2 space-y-1">
                            <div className="text-[9px] uppercase tracking-[0.14em] text-[#8B93A7]">
                              Commodity Wishlist / Favorites
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {member.pinnedCommodities.slice(0, 12).map((sym) => (
                                <span
                                  key={sym}
                                  className="px-1.5 py-0.5 text-[9.5px] border border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF]"
                                >
                                  {formatCommodityDisplayName(sym)}
                                </span>
                              ))}
                              {member.pinnedCommodities.length > 12 && (
                                <span className="px-1.5 py-0.5 text-[9.5px] text-[#8B93A7]">
                                  +{member.pinnedCommodities.length - 12} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-[10px] text-[#5A6275]">
                          <span className="inline-flex items-center gap-1">
                            <Shield className="w-3 h-3" />
                            <span>
                              {member.authProvider === "discord_ytec"
                                ? "Verified YTEC Discord Account"
                                : "Local Containment Profile"}
                            </span>
                          </span>
                          <div className="flex items-center gap-2">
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
                              onClick={() => openDirectMessage(member.userId)}
                              className="px-2 py-0.5 border border-[#4FB39A]/50 bg-[#4FB39A]/12 text-[#4FB39A] hover:bg-[#4FB39A]/25 inline-flex items-center gap-1 cursor-pointer"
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
            </div>
            )}

            {/* Multi-Discipline Pilot & Squadron Activity Strip */}
            {disciplineStats && (
              <div className="bg-[#101218] border border-[#242936] p-4 space-y-2.5 font-mono-tabular">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
                    Multi-Discipline Career Telemetry
                  </div>
                  <span className="text-[10px] text-[#8B93A7]">
                    Role Posture:{" "}
                    <strong className="text-[#6CC6FF] uppercase">
                      {profile.authProvider === "discord_ytec"
                        ? profile.approved
                          ? `Global ${profile.role}`
                          : "Global Pending Approval"
                        : "Local Architect (Offline Sandbox)"}
                    </strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
                  <div className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-0.5">
                    <div className="text-[9.5px] uppercase text-[#8B93A7]">
                      Colony Hauling
                    </div>
                    <div className="text-sm font-semibold text-[#4FB39A]">
                      {disciplineStats.colonyTons.toLocaleString()} t
                    </div>
                    <div className="text-[9.5px] text-[#656E85]">
                      {disciplineStats.colonyDeliveries} runs ·{" "}
                      {disciplineStats.colonyBuiltSlots} built
                    </div>
                  </div>
                  <div className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-0.5">
                    <div className="text-[9.5px] uppercase text-[#8B93A7]">
                      Mining &amp; Rhino
                    </div>
                    <div className="text-sm font-semibold text-[#F5C97B]">
                      {disciplineStats.miningRefinedTons.toLocaleString()} t
                    </div>
                    <div className="text-[9.5px] text-[#656E85]">
                      {disciplineStats.miningRawCollected} raw ·{" "}
                      {disciplineStats.miningCoresCracked} cores
                    </div>
                  </div>
                  <div className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-0.5">
                    <div className="text-[9.5px] uppercase text-[#8B93A7]">
                      Trade Cashflow
                    </div>
                    <div
                      className={`text-sm font-semibold ${
                        disciplineStats.tradeNetCredits >= 0
                          ? "text-[#6CC6FF]"
                          : "text-[#F04E5E]"
                      }`}
                    >
                      {Math.abs(disciplineStats.tradeNetCredits) >= 1_000_000
                        ? `${(disciplineStats.tradeNetCredits / 1_000_000).toFixed(1)}M cr`
                        : `${disciplineStats.tradeNetCredits.toLocaleString()} cr`}
                    </div>
                    <div className="text-[9.5px] text-[#656E85]">
                      {disciplineStats.tradeTransactions} trades logged
                    </div>
                  </div>
                  <div className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-0.5">
                    <div className="text-[9.5px] uppercase text-[#8B93A7]">
                      Exploration &amp; Exo
                    </div>
                    <div className="text-sm font-semibold text-[#EDF2FA]">
                      {disciplineStats.explorationScans.toLocaleString()} scans
                    </div>
                    <div className="text-[9.5px] text-[#656E85]">
                      {disciplineStats.explorationMappings} DSS ·{" "}
                      {disciplineStats.explorationExobiology} exo
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Passive Colony Hauler Ledger (Polite, Non-Intrusive Logistics Summary) */}
            {haulerStats && (
              <div className="bg-[#101218] border border-[#242936] p-4 space-y-3 font-mono-tabular">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
                    HIP 88323 Colony Haulage Ledger
                  </div>
                  <div className="flex items-center gap-3 text-[10px] text-[#8B93A7]">
                    <span>
                      DELIVERED:{" "}
                      <strong className="text-[#4FB39A]">
                        {haulerStats.totalColonyTons.toLocaleString()} t
                      </strong>
                    </span>
                    <span>
                      RUNS:{" "}
                      <strong className="text-[#6CC6FF]">
                        {haulerStats.totalDeliveries.toLocaleString()}
                      </strong>
                    </span>
                    <span>
                      BUILT SLOTS:{" "}
                      <strong className="text-[#F5C97B]">
                        {haulerStats.totalBuiltSlots}
                      </strong>
                    </span>
                  </div>
                </div>

                {haulerStats.commanders.length === 0 ? (
                  <div className="p-3 bg-[#090A0D] border border-[#242936] text-[11px] font-sans text-[#8B93A7]">
                    No depot deliveries logged yet. Contributions from Elite Dangerous journals accumulate here automatically.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
                        Squadron Contributors
                      </div>
                      {haulerStats.commanders.map((c, idx) => {
                        const maxTons = Math.max(
                          1,
                          haulerStats.commanders[0]?.totalTons ?? 1
                        );
                        const pct = Math.max(
                          4,
                          Math.round((c.totalTons / maxTons) * 100)
                        );
                        return (
                          <div
                            key={c.cmdrName}
                            className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-[#EDF2FA] truncate">
                                <span className="text-[#5A6275] mr-1.5">
                                  #{idx + 1}
                                </span>
                                CMDR {c.cmdrName}
                              </span>
                              <span className="text-[#4FB39A] font-semibold shrink-0">
                                {c.totalTons.toLocaleString()} t
                                <span className="text-[#8B93A7] font-normal ml-1.5">
                                  · {c.deliveries} run{c.deliveries === 1 ? "" : "s"}
                                  {c.builtCount > 0 ? ` · ${c.builtCount} built` : ""}
                                </span>
                              </span>
                            </div>
                            <div className="h-1 bg-[#161922] overflow-hidden">
                              <div
                                className="h-full bg-[#4FB39A]/80"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {haulerStats.topCommodities.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
                          Top Hauled Commodities
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {haulerStats.topCommodities.slice(0, 8).map((item) => (
                            <div
                              key={item.symbol}
                              className="px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] flex items-center justify-between gap-2 text-[10px]"
                            >
                              <span className="text-[#C8D0E0] truncate">
                                {item.displayName}
                              </span>
                              <span className="text-[#6CC6FF] font-semibold shrink-0">
                                {item.tons.toLocaleString()} t
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
