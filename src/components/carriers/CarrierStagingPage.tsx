import { useEffect, useMemo, useState } from "react";
import {
  Ship,
  KeyRound,
  RefreshCw,
  Unlink,
  Crosshair,
  Fuel,
  Package,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageSquareLock,
  TrendingDown,
  Boxes,
  Users,
} from "lucide-react";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import { CommanderChip } from "../social/CommanderChip";
import {
  getCarrierJumpSchedule,
  linkFrontierCapi,
  refreshFrontierCarrier,
  setFrontierClientId,
  subscribeCarrierJumpUpdates,
  unlinkFrontierCapi,
} from "../../lib/ipc";
import type { CarrierJumpScheduleEntry } from "../../lib/types";
import { CarrierJumpCountdown } from "./CarrierJumpCountdown";
import { groupByCommodityCategory } from "../../lib/commodities/catalog";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import {
  buildCarrierLoadoutPlan,
  computeTransitWindowCurve,
} from "../../lib/orbital/logistics";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { EdIcon } from "../shell/EdIcon";
import { CarrierBackfillPanel } from "./CarrierBackfillPanel";
import { CopyNameButton } from "../ui";

export function CarrierStagingPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const authStatus = useAppStore((s) => s.authStatus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const setEpochUtcS = useAppStore((s) => s.setEpochUtcS);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const epochUtcS = useAppStore((s) => s.epochUtcS);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);

  const [clientIdInput, setClientIdInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const carriers = snapshot?.carriers ?? [];
  const bodies = snapshot?.bodies ?? [];
  const depots = snapshot?.depots ?? [];
  const frontier = authStatus?.frontier;
  const profile = snapshot?.activeProfile;

  const activeSystemAddress = snapshot?.systemAddress ?? 560182888811;
  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const activeSystemUpper = activeSystemName.toUpperCase();

  const activeSystemPilots = useMemo(() => {
    const idx = buildSquadronPresenceIndex({
      roster: snapshot?.roster,
      remoteAnchors: liveTelemetry?.remoteAnchors,
      selfAnchor: liveTelemetry?.selfAnchor,
      activeProfile: profile ?? null,
      managedSystems: snapshot?.managedSystems,
      activeWing: liveTelemetry?.activeWing,
    });
    return idx.pilotsInSystem(activeSystemAddress);
  }, [
    snapshot?.roster,
    snapshot?.managedSystems,
    liveTelemetry?.remoteAnchors,
    liveTelemetry?.selfAnchor,
    liveTelemetry?.activeWing,
    profile,
    activeSystemAddress,
  ]);

  const physicalBodies = useMemo(
    () => bodies.filter((b) => b.bodyType !== "Barycentre"),
    [bodies]
  );

  const defaultFromBodyId =
    carriers.find(
      (c) =>
        c.currentSystem?.toUpperCase() === activeSystemUpper &&
        c.parkedBodyId != null &&
        physicalBodies.some((b) => b.bodyId === c.parkedBodyId)
    )?.parkedBodyId ??
    physicalBodies[0]?.bodyId ??
    1;
  const defaultToBodyId =
    depots.find(
      (d) =>
        !d.complete &&
        !d.failed &&
        d.bodyId != null &&
        physicalBodies.some((b) => b.bodyId === d.bodyId)
    )?.bodyId ??
    physicalBodies.find((b) => b.bodyId !== defaultFromBodyId)?.bodyId ??
    defaultFromBodyId;

  const [fromBodyId, setFromBodyId] = useState<number>(defaultFromBodyId);
  const [toBodyId, setToBodyId] = useState<number>(defaultToBodyId);

  useEffect(() => {
    setFromBodyId(defaultFromBodyId);
    setToBodyId(defaultToBodyId);
  }, [activeSystemAddress, defaultFromBodyId, defaultToBodyId]);
  const [windowDays, setWindowDays] = useState<number>(14);
  const [carrierCapTons, setCarrierCapTons] = useState<number>(25_000);
  const [carrierTab, setCarrierTab] = useState<"fleet" | "loadout" | "transit">(
    "fleet"
  );
  const [jumpSchedule, setJumpSchedule] = useState<CarrierJumpScheduleEntry[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    const loadSchedule = () => {
      void getCarrierJumpSchedule()
        .then((rows) => {
          if (!cancelled) setJumpSchedule(rows);
        })
        .catch(() => {});
    };
    loadSchedule();
    let unlisten: (() => void) | null = null;
    void subscribeCarrierJumpUpdates(loadSchedule).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  const hasScheduledJump = useMemo(
    () => jumpSchedule.some((j) => j.status === "scheduled"),
    [jumpSchedule]
  );

  useEffect(() => {
    if (!hasScheduledJump) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasScheduledJump]);

  const jumpByCarrier = useMemo(() => {
    const map = new Map<number, CarrierJumpScheduleEntry>();
    for (const row of jumpSchedule) map.set(row.carrierId, row);
    return map;
  }, [jumpSchedule]);

  const transitAnalysis = useMemo(
    () =>
      computeTransitWindowCurve(
        bodies,
        fromBodyId,
        toBodyId,
        Math.floor(epochUtcS / 60) * 60,
        windowDays,
        72
      ),
    [bodies, fromBodyId, toBodyId, epochUtcS, windowDays]
  );

  const loadoutPlan = useMemo(
    () =>
      buildCarrierLoadoutPlan(
        depots,
        carriers,
        profile?.shipCargoCapacity ?? 720,
        carrierCapTons
      ),
    [depots, carriers, profile?.shipCargoCapacity, carrierCapTons]
  );

  const sections = useCollapsibleSet("carriers.sections", ["transit_4d"]);
  const carrierCards = useCollapsibleSet("carriers.cards");
  const manifestLists = useCollapsibleSet("carriers.manifests");
  const manifestCats = useCollapsibleSet("carriers.manifestCats");
  const carrierIds = useMemo(() => carriers.map((c) => String(c.marketId)), [carriers]);
  const allCarriersMin = carrierCards.allCollapsed(carrierIds);
  const [capiExpandedWhenLinked, setCapiExpandedWhenLinked] = useState(false);
  const capiCollapsed = frontier?.linked
    ? !capiExpandedWhenLinked
    : sections.isCollapsed("capi_auth");

  const bodyNameFor = (bodyId: number | null) => {
    if (bodyId === null) return "Orbit (unassigned)";
    return (
      bodies.find((b) => b.bodyId === bodyId)?.name ?? `Body #${bodyId}`
    );
  };

  const handleSaveClientId = async () => {
    if (!clientIdInput.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await setFrontierClientId(clientIdInput.trim());
      setClientIdInput("");
      setStatusMsg("Frontier Developer Client ID saved locally.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkFrontier = async () => {
    setBusy(true);
    setErrMsg(null);
    setStatusMsg("Opening browser for Frontier OAuth2 PKCE login...");
    try {
      await linkFrontierCapi();
      setStatusMsg("Frontier cAPI linked securely in Windows Credential Manager.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshCapi = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await refreshFrontierCarrier(true);
      setStatusMsg("Authoritative /fleetcarrier manifest refreshed from Frontier cAPI.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await unlinkFrontierCapi();
      setStatusMsg("Frontier cAPI credentials removed from Windows Credential Manager.");
      await refreshJournalStatus();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="w-full space-y-4">
      {/* Page Header + Focused Sub-Tab Bar */}
      <div className="border-b border-hairline space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Ship className="w-4 h-4 text-accent" />
              <span>YTEC Fleet &amp; Squadron Carriers</span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Live carrier manifests, standing Trailblazers backfill reserves, shopping loadouts, and 4D supercruise transit windows.
            </p>
          </div>
          <span
            className={`px-2 py-0.5 text-micro font-mono-tabular uppercase border ${
              frontier?.linked
                ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                : "border-ink-secondary/40 bg-surface-elevated text-ink-secondary"
            }`}
          >
            {frontier?.linked ? "cAPI LINKED" : "JOURNAL / MARKET.JSON"}
          </span>
        </div>

        <div className="flex items-center gap-1 font-mono-tabular text-caption uppercase tracking-wider">
          {(
            [
              { id: "fleet", label: `Fleet & Manifests (${carriers.length})`, icon: Ship },
              { id: "loadout", label: "Loadout & Backfill", icon: Boxes },
              { id: "transit", label: "4D Transit Windows", icon: TrendingDown },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = carrierTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setCarrierTab(t.id)}
                className={`px-3.5 py-2 border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? "border-b-accent text-ink"
                    : "border-b-transparent text-ink-secondary hover:text-ink"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {carrierTab === "fleet" && (
      <>
      {/* Frontier cAPI PKCE Link Bar */}
      <section className="relic-panel relic-hud-frame p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              frontier?.linked
                ? setCapiExpandedWhenLinked((v) => !v)
                : sections.toggle("capi_auth")
            }
            className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink cursor-pointer"
          >
            {capiCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <KeyRound className="w-3.5 h-3.5 text-accent" />
            <span>Frontier cAPI OAuth2 PKCE (/fleetcarrier)</span>
          </button>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 text-micro font-mono-tabular uppercase border ${
                frontier?.linked
                  ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                  : "border-ink-secondary/40 bg-surface-elevated text-ink-secondary"
              }`}
            >
              {frontier?.linked ? "LINKED (KEYRING)" : "FALLBACK: JOURNAL / MARKET.JSON"}
            </span>
            {frontier?.linked && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRefreshCapi()}
                  className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro font-mono-tabular uppercase flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <RefreshCw className={`w-3 h-3 ${busy ? "animate-spin" : ""}`} />
                  <span>
                    {frontier.nextAllowedManualSecs > 0
                      ? `Cooldown ${frontier.nextAllowedManualSecs}s`
                      : "Pull /fleetcarrier"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUnlink()}
                  className="px-2 py-1 border border-status-critical/40 text-status-warning hover:bg-status-critical/15 text-micro font-mono-tabular uppercase flex items-center gap-1 cursor-pointer"
                >
                  <Unlink className="w-3 h-3" />
                  <span>Unlink</span>
                </button>
              </>
            )}
          </div>
        </div>

        {!capiCollapsed && (
        <>
        {!frontier?.linked && (
          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-caption">
            <input
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder={
                frontier?.clientIdConfigured
                  ? "Frontier Client ID saved (enter new to replace)..."
                  : "Enter Frontier Developer Portal Client ID (PKCE, no secret)..."
              }
              className="flex-1 min-w-[260px] bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
            <button
              type="button"
              disabled={busy || !clientIdInput.trim()}
              onClick={() => void handleSaveClientId()}
              className="px-3 py-1.5 border border-line-strong bg-surface-elevated text-micro uppercase text-ink hover:border-accent cursor-pointer disabled:opacity-40"
            >
              Save ID
            </button>
            <button
              type="button"
              disabled={busy || !frontier?.clientIdConfigured}
              onClick={() => void handleLinkFrontier()}
              className="px-3 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase tracking-wider cursor-pointer disabled:opacity-40"
            >
              Link Frontier Auth
            </button>
          </div>
        )}

        <div className="text-micro font-mono-tabular text-ink-secondary">
          Rate-limit guard: minimum 15-minute background cooldown and 60-second
          manual debounce. Unlinked carriers automatically fall back to local{" "}
          <code className="text-ink">CarrierLocation</code>,{" "}
          <code className="text-ink">CarrierStats</code>, and{" "}
          <code className="text-ink">Market.json</code>.
        </div>

        {statusMsg && (
          <div className="p-2 border border-status-complete/40 bg-status-complete/10 text-caption font-mono-tabular text-status-complete">
            {statusMsg}
          </div>
        )}
        {errMsg && (
          <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-caption font-mono-tabular text-status-critical">
            {errMsg}
          </div>
        )}
        </>
        )}
      </section>

      {/* Plan 80: Live Squadron Carrier Traffic Strip */}
      <div className="bg-surface-panel border border-hairline px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-micro uppercase text-ink-secondary">
            <Users className="w-3.5 h-3.5 text-status-complete" />
            <span>
              Squadron in {activeSystemName} ({activeSystemPilots.length})
            </span>
          </span>
          {activeSystemPilots.length > 0 ? (
            activeSystemPilots.map((p) => (
              <CommanderChip key={p.userId} pilot={p} compact />
            ))
          ) : (
            <span className="text-micro text-ink-tertiary">
              No live squadron beacons in {activeSystemName}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() =>
            openCommsDrawer({
              roomId: "channel:carrier-traffic",
              roomKind: "channel",
              title: `#carrier-traffic · ${activeSystemName}`,
              subtitle: "Fleet Carrier jump slots & loading dispatch",
            })
          }
          className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase cursor-pointer"
        >
          <MessageSquareLock className="w-3 h-3" />
          <span>Carrier Traffic</span>
        </button>
      </div>

      {/* Staged Carriers Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-mono-tabular uppercase tracking-[0.16em] text-ink-secondary">
            Tracked Fleet &amp; Squadron Carriers ({carriers.length})
          </div>
          {carriers.length > 0 && (
            <button
              type="button"
              onClick={() =>
                allCarriersMin
                  ? carrierCards.expandAll()
                  : carrierCards.collapseAll(carrierIds)
              }
              className="px-2 py-0.5 text-micro font-mono-tabular uppercase border border-hairline bg-surface-panel text-accent-hi hover:border-accent cursor-pointer"
            >
              {allCarriersMin ? "Expand All" : "Minimize All"}
            </button>
          )}
        </div>

        {carriers.length === 0 ? (
          <div className="bg-surface-panel border border-hairline p-6 text-xs font-mono-tabular text-ink-secondary">
            No carriers ingested yet. Launch Elite Dangerous, open Carrier
            Management or dock at your carrier, or link Frontier cAPI above.
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            {carriers.map((c) => {
              const inActiveSystem =
                c.currentSystem?.toUpperCase() === activeSystemUpper;
              const pctUsed =
                c.cargoUsed != null && c.totalCapacity
                  ? Math.min(100, Math.round((c.cargoUsed / c.totalCapacity) * 100))
                  : null;
              const cKey = String(c.marketId);
              const cardMin = carrierCards.isCollapsed(cKey);
              const manifestMin = manifestLists.isCollapsed(cKey);
              return (
                <div
                  key={c.marketId}
                  className="bg-surface-panel border border-hairline p-4 space-y-3 font-mono-tabular"
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => carrierCards.toggle(cKey)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        carrierCards.toggle(cKey);
                      }
                    }}
                    className="flex items-start justify-between gap-2 cursor-pointer select-none"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="mt-0.5 text-ink-secondary">
                        {cardMin ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {c.carrierType === "SquadronCarrier" ? (
                            <EdIcon name="squadrons" size={16} />
                          ) : (
                            <Ship className="w-4 h-4 text-accent" />
                          )}
                          <span
                            className="text-sm font-semibold text-ink"
                            data-copy-value={c.callsign}
                          >
                            {c.callsign} {c.name ? `// ${c.name}` : ""}
                          </span>
                          <CopyNameButton
                            value={c.callsign}
                            title={`Copy carrier callsign "${c.callsign}"`}
                          />
                          <span className="px-1.5 py-0.5 text-micro uppercase border border-accent/40 bg-accent/10 text-accent-hi">
                            {c.carrierType === "SquadronCarrier"
                              ? "Squadron Carrier"
                              : "Fleet Carrier"}
                          </span>
                          {profile?.homeCarrierMarketId === c.marketId && (
                            <span className="px-1.5 py-0.5 text-micro uppercase border border-status-complete/50 bg-status-complete/15 text-status-complete">
                              Home Carrier
                            </span>
                          )}
                        </div>
                        <div className="text-caption text-ink-secondary mt-1">
                          System:{" "}
                          <span
                            className={inActiveSystem ? "text-status-complete" : "text-ink"}
                          >
                            {c.currentSystem ?? "Unknown"}
                          </span>{" "}
                          · {inActiveSystem ? bodyNameFor(c.parkedBodyId) : "Remote Orbit"}
                          {cardMin && c.cargoUsed != null && (
                            <span>
                              {" "}
                              · {c.cargoUsed.toLocaleString()} t ({c.cargo.length} items)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline text-ink-secondary">
                        {c.source}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const sched = jumpByCarrier.get(c.marketId);
                          const draft =
                            sched && sched.status === "scheduled"
                              ? `[CARRIER JUMP] ${c.callsign}${c.name ? ` (${c.name})` : ""} jumping to ${sched.destinationSystem} (departing ${sched.departureTime}). Dock now for transit!\n[JUMP:carriers]`
                              : `[CARRIER OPS] ${c.callsign}${c.name ? ` (${c.name})` : ""} staged in ${c.currentSystem ?? activeSystemName}${c.cargoUsed != null ? ` (${c.cargoUsed.toLocaleString()}t cargo)` : ""}.\n[JUMP:carriers]`;
                          openCommsDrawer({
                            roomId: "channel:carrier-traffic",
                            roomKind: "channel",
                            title: `#carrier-traffic · ${c.callsign}`,
                            subtitle: "Post carrier boarding or loading call to squadron",
                            draft,
                          });
                        }}
                        aria-label={`Post ${c.callsign} call to #carrier-traffic`}
                        title="Open #carrier-traffic drawer with a boarding/loading call for this carrier"
                        className="p-1.5 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 cursor-pointer transition-colors"
                      >
                        <MessageSquareLock className="w-3.5 h-3.5" />
                      </button>
                      {inActiveSystem && c.parkedBodyId !== null && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveView("map3d");
                            requestCameraFocus("selected_body", c.parkedBodyId!);
                          }}
                          aria-label={`Focus ${c.callsign} in 3D System Map`}
                          title="Focus carrier parking orbit in 3D Map"
                          className="p-1.5 border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/20 cursor-pointer transition-colors"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <CarrierJumpCountdown
                    entry={jumpByCarrier.get(c.marketId)}
                    nowMs={nowMs}
                  />

                  {!cardMin && (
                  <>

                  {/* Capacity & Fuel Bar (falls back to live Market Stock telemetry when hull stats aren't in Market.json) */}
                  {c.cargoUsed == null &&
                  c.totalCapacity == null &&
                  c.tritium == null ? (() => {
                    const stockTons = c.cargo.reduce((acc, it) => acc + Math.max(0, it.qty), 0);
                    const buyOrders = c.cargo.filter((it) => (it.buyOrder ?? 0) > 0);
                    const buyTons = buyOrders.reduce((acc, it) => acc + Math.max(0, it.buyOrder ?? 0), 0);
                    return (
                      <div className="grid grid-cols-3 gap-2 bg-surface-canvas border border-hairline p-2.5 text-caption">
                        <div>
                          <div className="text-micro text-ink-secondary uppercase flex items-center gap-1">
                            <Package className="w-3 h-3 text-accent-hi" />
                            <span>Market Stock</span>
                          </div>
                          <div className="text-ink font-semibold mt-0.5">
                            {stockTons.toLocaleString()} t
                          </div>
                        </div>
                        <div>
                          <div className="text-micro text-ink-secondary uppercase">
                            Buy Orders
                          </div>
                          <div className="text-status-active font-semibold mt-0.5">
                            {buyOrders.length > 0
                              ? `${buyTons.toLocaleString()} t (${buyOrders.length})`
                              : "None"}
                          </div>
                        </div>
                        <div>
                          <div className="text-micro text-ink-secondary uppercase flex items-center gap-1">
                            <Fuel className="w-3 h-3 text-ink-tertiary" />
                            <span>Hull / Tritium</span>
                          </div>
                          <div className="text-micro text-ink-tertiary mt-1">
                            Market.json only
                          </div>
                        </div>
                      </div>
                    );
                  })() : (
                  <div className="grid grid-cols-3 gap-2 bg-surface-canvas border border-hairline p-2.5 text-caption">
                    <div>
                      <div className="text-micro text-ink-secondary uppercase flex items-center gap-1">
                        <Package className="w-3 h-3" />
                        <span>Cargo Hold</span>
                      </div>
                      <div className="text-ink font-semibold mt-0.5">
                        {c.cargoUsed != null
                          ? `${c.cargoUsed.toLocaleString()} t`
                          : "--"}
                      </div>
                    </div>
                    <div>
                      <div className="text-micro text-ink-secondary uppercase">
                        Capacity / Free
                      </div>
                      <div className="text-ink mt-0.5">
                        {c.totalCapacity != null
                          ? `${c.totalCapacity.toLocaleString()} t`
                          : "--"}
                        {c.freeSpace != null
                          ? ` (${c.freeSpace.toLocaleString()} free)`
                          : ""}
                      </div>
                    </div>
                    <div>
                      <div className="text-micro text-ink-secondary uppercase flex items-center gap-1">
                        <Fuel className="w-3 h-3 text-status-active" />
                        <span>Tritium</span>
                      </div>
                      <div className="text-status-active font-semibold mt-0.5">
                        {c.tritium != null ? `${c.tritium.toLocaleString()} t` : "--"}
                      </div>
                    </div>
                  </div>
                  )}

                  {pctUsed !== null && (
                    <div className="h-1.5 w-full bg-surface-canvas border border-hairline">
                      <div
                        className="h-full bg-accent"
                        style={{ width: `${pctUsed}%` }}
                      />
                    </div>
                  )}

                  {/* Staged Commodity Manifest */}
                  <div>
                    <button
                      type="button"
                      onClick={() => manifestLists.toggle(cKey)}
                      className="w-full flex items-center justify-between text-micro uppercase tracking-wider text-ink-secondary hover:text-ink mb-1.5 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1">
                        {manifestMin ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                        <span>Staged Manifest ({c.cargo.length} commodities)</span>
                      </span>
                      <span>{manifestMin ? "EXPAND" : "HIDE"}</span>
                    </button>
                    {!manifestMin &&
                      (c.cargo.length === 0 ? (
                        <div className="text-micro text-ink-tertiary">
                          No itemized commodities recorded yet. Link Frontier cAPI
                          or open this carrier&apos;s market in-game to populate
                          exact stock.
                        </div>
                      ) : (
                        <div className="max-h-56 overflow-y-auto border border-hairline bg-surface-canvas divide-y divide-hairline/50 text-caption">
                          {groupByCommodityCategory(
                            c.cargo,
                            (item) => item.symbol,
                            (item) => item.name
                          ).map((grp) => {
                            const catKey = `${c.marketId}:${grp.category}`;
                            const catMin = manifestCats.isCollapsed(catKey);
                            const catTons = grp.items.reduce(
                              (acc, x) => acc + x.item.qty,
                              0
                            );
                            return (
                              <div key={grp.category}>
                                <button
                                  type="button"
                                  onClick={() => manifestCats.toggle(catKey)}
                                  className="w-full px-2.5 py-1 bg-surface-panel hover:bg-surface-hover flex items-center justify-between text-micro uppercase cursor-pointer"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    {catMin ? (
                                      <ChevronRight className="w-3 h-3 text-ink-secondary" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3 text-ink-secondary" />
                                    )}
                                    <span
                                      className="w-1.5 h-1.5 rounded-full"
                                      style={{ backgroundColor: grp.accent }}
                                    />
                                    <span className="text-ink">
                                      {grp.category} ({grp.items.length})
                                    </span>
                                  </span>
                                  <span className="text-ink-secondary">
                                    {catTons.toLocaleString()} t
                                  </span>
                                </button>
                                {!catMin && (
                                  <div className="divide-y divide-hairline/40">
                                    {grp.items.map(({ item, meta }) => (
                                      <div
                                        key={item.symbol}
                                        className="px-3 py-1 flex items-center justify-between"
                                      >
                                        <span className="text-ink">
                                          {item.name}{" "}
                                          <span className="text-micro text-ink-tertiary">
                                            [{meta.producedBy[0] ?? "Market"}]
                                          </span>
                                        </span>
                                        <span className="text-accent-hi">
                                          {item.qty.toLocaleString()} t
                                          {item.buyOrder > 0 && (
                                            <span className="text-status-active ml-2">
                                              BUY {item.buyOrder.toLocaleString()} t
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                  </div>
                  </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
      </>
      )}

      {carrierTab === "transit" && (
      /* Phase 9: 4D Supercruise Transit Window Predictor */
      <section className="bg-surface-panel border border-hairline p-4 space-y-3 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => sections.toggle("transit_4d")}
            className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink cursor-pointer"
          >
            {sections.isCollapsed("transit_4d") ? (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <TrendingDown className="w-3.5 h-3.5 text-accent" />
            <span>4D Supercruise Transit Window Predictor (f64)</span>
          </button>

          <div className="flex flex-wrap items-center gap-1.5 text-micro">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setWindowDays(d)}
                className={`px-2 py-0.5 border cursor-pointer ${
                  windowDays === d
                    ? "border-accent bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {d}D
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-hairline pt-3 space-y-3">
            <p className="text-caption font-sans text-ink-secondary">
              Predicts when two orbiting {activeSystemName} bodies pass closest together
              over the next {windowDays} days so carrier staging jumps and
              supercruise hauls take the shortest distance.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-caption">
              <label className="flex items-center gap-1.5 text-ink-secondary">
                <span>Origin:</span>
                <select
                  value={fromBodyId}
                  onChange={(e) => setFromBodyId(Number(e.target.value))}
                  className="bg-surface-canvas border border-hairline px-2 py-1 text-ink"
                >
                  {physicalBodies.map((b) => (
                    <option key={b.bodyId} value={b.bodyId}>
                      {shortBodyLabel(b.name, activeSystemName)}
                    </option>
                  ))}
                </select>
              </label>

              <span className="text-ink-tertiary">→</span>

              <label className="flex items-center gap-1.5 text-ink-secondary">
                <span>Target:</span>
                <select
                  value={toBodyId}
                  onChange={(e) => setToBodyId(Number(e.target.value))}
                  className="bg-surface-canvas border border-hairline px-2 py-1 text-ink"
                >
                  {physicalBodies.map((b) => (
                    <option key={b.bodyId} value={b.bodyId}>
                      {shortBodyLabel(b.name, activeSystemName)}
                    </option>
                  ))}
                </select>
              </label>

              {transitAnalysis && (
                <button
                  type="button"
                  onClick={() => {
                    setEpochUtcS(transitAnalysis.minEpochS);
                    setSelectedBodyId(toBodyId);
                    setActiveView("map3d");
                    requestCameraFocus("selected_body", toBodyId);
                  }}
                  className="ml-auto px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Clock className="w-3 h-3" />
                  <span>
                    Jump Map to Best Window (+{transitAnalysis.minOffsetDays.toFixed(1)}d)
                  </span>
                </button>
              )}
            </div>

            {transitAnalysis ? (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-caption">
                  <div className="bg-surface-canvas border border-hairline p-2.5">
                    <div className="text-micro text-ink-secondary uppercase">Current Separation</div>
                    <div className="text-sm font-semibold text-ink mt-0.5">
                      {transitAnalysis.currentLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                  </div>
                  <div className="bg-surface-canvas border border-status-complete/40 p-2.5">
                    <div className="text-micro text-status-complete uppercase">Optimal Min Window</div>
                    <div className="text-sm font-semibold text-status-complete mt-0.5">
                      {transitAnalysis.minLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                    <div className="text-micro text-ink-secondary">
                      in +{transitAnalysis.minOffsetDays.toFixed(1)} days
                    </div>
                  </div>
                  <div className="bg-surface-canvas border border-hairline p-2.5">
                    <div className="text-micro text-ink-secondary uppercase">Max Separation</div>
                    <div className="text-sm font-semibold text-status-active mt-0.5">
                      {transitAnalysis.maxLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                    <div className="text-micro text-ink-secondary">
                      at +{transitAnalysis.maxOffsetDays.toFixed(1)} days
                    </div>
                  </div>
                  <div className="bg-surface-canvas border border-hairline p-2.5">
                    <div className="text-micro text-ink-secondary uppercase">Potential Savings</div>
                    <div className="text-sm font-semibold text-accent-hi mt-0.5">
                      {transitAnalysis.savingsLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                    <div className="text-micro text-ink-secondary">
                      Avg {transitAnalysis.meanLs.toLocaleString(undefined, { maximumFractionDigits: 0 })} LS
                    </div>
                  </div>
                </div>

                {/* SVG Sparkline Curve */}
                {(() => {
                  const w = 640;
                  const h = 110;
                  const padX = 12;
                  const padY = 14;
                  const spanLs = Math.max(0.1, transitAnalysis.maxLs - transitAnalysis.minLs);
                  const pts = transitAnalysis.points
                    .map((p, idx) => {
                      const x =
                        padX +
                        (idx / Math.max(1, transitAnalysis.points.length - 1)) *
                          (w - padX * 2);
                      const y =
                        h -
                        padY -
                        ((p.distanceLs - transitAnalysis.minLs) / spanLs) *
                          (h - padY * 2);
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(" ");
                  const minIdx = transitAnalysis.points.reduce(
                    (best, p, i, arr) =>
                      p.distanceLs < arr[best].distanceLs ? i : best,
                    0
                  );
                  const minX =
                    padX +
                    (minIdx / Math.max(1, transitAnalysis.points.length - 1)) *
                      (w - padX * 2);
                  return (
                    <div className="bg-surface-canvas border border-hairline p-2">
                      <svg
                        viewBox={`0 0 ${w} ${h}`}
                        className="w-full h-28 block"
                        preserveAspectRatio="none"
                      >
                        <line
                          x1={padX}
                          y1={h - padY}
                          x2={w - padX}
                          y2={h - padY}
                          stroke="#242936"
                          strokeWidth="1"
                        />
                        <polyline
                          fill="none"
                          stroke="#3B9EFF"
                          strokeWidth="2"
                          points={pts}
                        />
                        <circle
                          cx={minX}
                          cy={h - padY}
                          r="4.5"
                          fill="#4FB39A"
                        />
                      </svg>
                    </div>
                  );
                })()}
              </>
            ) : (
              <div className="text-caption text-ink-secondary">
                Select two distinct {activeSystemName} bodies to plot their 4D supercruise transit curve.
              </div>
            )}
          </div>
      </section>
      )}

      {carrierTab === "loadout" && (
      <div className="space-y-4">
      {/* Carrier Category Roles & Standing Trailblazers Backfill Reserve */}
      <CarrierBackfillPanel carriers={carriers} depots={depots} />

      {/* Phase 9: Economy-Grouped Carrier Loadout Manifest */}
      <section className="relic-panel relic-hud-frame p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => sections.toggle("loadout_plan")}
            className="flex items-center gap-2 text-xs font-display font-semibold text-ink cursor-pointer"
          >
            {sections.isCollapsed("loadout_plan") ? (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <Boxes className="w-3.5 h-3.5 text-status-active" />
            <span>Carrier Shopping Loadout Manifest</span>
            <span className="text-caption font-mono-tabular font-normal text-ink-secondary">
              ({loadoutPlan.totalPackedTons.toLocaleString()} /{" "}
              {loadoutPlan.maxCapacityTons.toLocaleString()} t)
            </span>
          </button>

          <div className="flex items-center gap-1.5 text-micro">
            {[
              [25_000, "25k FC"],
              [60_000, "60k SQDN"],
            ].map(([cap, label]) => (
              <button
                key={cap}
                type="button"
                onClick={() => setCarrierCapTons(Number(cap))}
                className={`px-2 py-0.5 border cursor-pointer ${
                  carrierCapTons === cap
                    ? "border-status-active bg-status-active/15 text-status-active"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {!sections.isCollapsed("loadout_plan") && (
        <div className="border-t border-hairline pt-3 space-y-3">
            {loadoutPlan.groups.length === 0 ? (
              <div className="text-caption text-ink-secondary">
                All active {activeSystemName} depot deficits are covered by staged carrier holds (or no active depots are open).
              </div>
            ) : (
              <>
                <div className="text-caption text-ink-secondary flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    PACKED:{" "}
                    <strong className="text-ink">
                      {loadoutPlan.totalPackedTons.toLocaleString()} t
                    </strong>{" "}
                    ({loadoutPlan.totalHaulerTrips} trips @ {loadoutPlan.shipCargoCapacity}t)
                  </span>
                  {loadoutPlan.overflowTons > 0 && (
                    <span className="text-status-active">
                      NEXT JUMP OVERFLOW: {loadoutPlan.overflowTons.toLocaleString()} t
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {loadoutPlan.groups.map((grp) => (
                    <div
                      key={grp.economy}
                      className="bg-surface-canvas border border-hairline p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between text-caption border-b border-hairline/70 pb-1.5">
                        <span className="text-accent-hi font-semibold uppercase">
                          {grp.economy} Stations
                        </span>
                        <span className="text-ink">
                          {grp.totalTons.toLocaleString()} t ({grp.haulerTrips} runs)
                        </span>
                      </div>
                      <div className="space-y-1 text-micro">
                        {grp.items.map((it) => (
                          <div
                            key={it.symbol}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="text-ink truncate">
                              {it.name}
                            </span>
                            <span className="text-ink-secondary whitespace-nowrap">
                              <strong className="text-ink">
                                {it.buyTons.toLocaleString()} t
                              </strong>{" "}
                              ({it.haulerTrips}r)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
        </div>
        )}
      </section>
      </div>
      )}
      </div>
    </div>
  );
}
