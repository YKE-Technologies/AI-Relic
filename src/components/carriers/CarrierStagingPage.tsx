import { useMemo, useState } from "react";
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
  TrendingDown,
  Boxes,
} from "lucide-react";
import {
  linkFrontierCapi,
  refreshFrontierCarrier,
  setFrontierClientId,
  unlinkFrontierCapi,
} from "../../lib/ipc";
import { groupByCommodityCategory } from "../../lib/commodities/catalog";
import {
  buildCarrierLoadoutPlan,
  computeTransitWindowCurve,
} from "../../lib/orbital/logistics";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { EdIcon } from "../shell/EdIcon";
import { CarrierBackfillPanel } from "./CarrierBackfillPanel";

export function CarrierStagingPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const authStatus = useAppStore((s) => s.authStatus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const setEpochUtcS = useAppStore((s) => s.setEpochUtcS);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const epochUtcS = useAppStore((s) => s.epochUtcS);

  const [clientIdInput, setClientIdInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const carriers = snapshot?.carriers ?? [];
  const bodies = snapshot?.bodies ?? [];
  const depots = snapshot?.depots ?? [];
  const frontier = authStatus?.frontier;
  const profile = snapshot?.activeProfile;

  const physicalBodies = useMemo(
    () => bodies.filter((b) => b.bodyType !== "Barycentre"),
    [bodies]
  );

  const defaultFromBodyId =
    carriers.find(
      (c) =>
        c.currentSystem?.toUpperCase() === "HIP 88323" && c.parkedBodyId != null
    )?.parkedBodyId ?? 1;
  const defaultToBodyId =
    depots.find((d) => !d.complete && !d.failed && d.bodyId != null)?.bodyId ??
    46;

  const [fromBodyId, setFromBodyId] = useState<number>(defaultFromBodyId);
  const [toBodyId, setToBodyId] = useState<number>(
    defaultToBodyId === defaultFromBodyId ? 46 : defaultToBodyId
  );
  const [windowDays, setWindowDays] = useState<number>(14);
  const [carrierCapTons, setCarrierCapTons] = useState<number>(25_000);
  const [carrierTab, setCarrierTab] = useState<"fleet" | "loadout" | "transit">(
    "fleet"
  );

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
  const capiCollapsed = sections.isCollapsed("capi_auth");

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
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#07080B] relic-page-pad">
      <div className="w-full space-y-4">
      {/* Page Header + Focused Sub-Tab Bar */}
      <div className="border-b border-[#262D3D] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
              <Ship className="w-4 h-4 text-[#3B9EFF]" />
              <span>YTEC Fleet &amp; Squadron Carriers</span>
            </h1>
            <p className="text-xs text-[#9AA3B8] mt-0.5">
              Live carrier manifests, standing Trailblazers backfill reserves, shopping loadouts, and 4D supercruise transit windows.
            </p>
          </div>
          <span
            className={`px-2 py-0.5 text-[10px] font-mono-tabular uppercase border ${
              frontier?.linked
                ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                : "border-[#8B93A7]/40 bg-[#161922] text-[#8B93A7]"
            }`}
          >
            {frontier?.linked ? "cAPI LINKED" : "JOURNAL / MARKET.JSON"}
          </span>
        </div>

        <div className="flex items-center gap-1 font-mono-tabular text-[11px] uppercase tracking-wider">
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
                    ? "border-b-[#3B9EFF] text-[#EDF2FA]"
                    : "border-b-transparent text-[#8B93A7] hover:text-[#E6E8EE]"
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
      <section className="relic-panel p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => sections.toggle("capi_auth")}
            className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
          >
            {capiCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
            )}
            <KeyRound className="w-3.5 h-3.5 text-[#3B9EFF]" />
            <span>Frontier cAPI OAuth2 PKCE (/fleetcarrier)</span>
          </button>
          <div className="flex items-center gap-2">
            <span
              className={`px-2 py-0.5 text-[10px] font-mono-tabular uppercase border ${
                frontier?.linked
                  ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                  : "border-[#8B93A7]/40 bg-[#161922] text-[#8B93A7]"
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
                  className="px-2.5 py-1 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] font-mono-tabular uppercase flex items-center gap-1 cursor-pointer disabled:opacity-40"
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
                  className="px-2 py-1 border border-[#D93848]/40 text-[#F04E5E] hover:bg-[#D93848]/15 text-[10px] font-mono-tabular uppercase flex items-center gap-1 cursor-pointer"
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
          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px]">
            <input
              type="text"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder={
                frontier?.clientIdConfigured
                  ? "Frontier Client ID saved (enter new to replace)..."
                  : "Enter Frontier Developer Portal Client ID (PKCE, no secret)..."
              }
              className="flex-1 min-w-[260px] bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
            />
            <button
              type="button"
              disabled={busy || !clientIdInput.trim()}
              onClick={() => void handleSaveClientId()}
              className="px-3 py-1.5 border border-[#32394B] bg-[#161922] text-[10px] uppercase text-[#E6E8EE] hover:border-[#3B9EFF] cursor-pointer disabled:opacity-40"
            >
              Save ID
            </button>
            <button
              type="button"
              disabled={busy || !frontier?.clientIdConfigured}
              onClick={() => void handleLinkFrontier()}
              className="px-3 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase tracking-wider cursor-pointer disabled:opacity-40"
            >
              Link Frontier Auth
            </button>
          </div>
        )}

        <div className="text-[10px] font-mono-tabular text-[#8B93A7]">
          Rate-limit guard: minimum 15-minute background cooldown and 60-second
          manual debounce. Unlinked carriers automatically fall back to local{" "}
          <code className="text-[#E6E8EE]">CarrierLocation</code>,{" "}
          <code className="text-[#E6E8EE]">CarrierStats</code>, and{" "}
          <code className="text-[#E6E8EE]">Market.json</code>.
        </div>

        {statusMsg && (
          <div className="p-2 border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[11px] font-mono-tabular text-[#4FB39A]">
            {statusMsg}
          </div>
        )}
        {errMsg && (
          <div className="p-2 border border-[#D93848]/50 bg-[#D93848]/10 text-[11px] font-mono-tabular text-[#FFD4D8]">
            {errMsg}
          </div>
        )}
        </>
        )}
      </section>

      {/* Staged Carriers Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-mono-tabular uppercase tracking-[0.16em] text-[#8B93A7]">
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
              className="px-2 py-0.5 text-[10px] font-mono-tabular uppercase border border-[#242936] bg-[#101218] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
            >
              {allCarriersMin ? "Expand All" : "Minimize All"}
            </button>
          )}
        </div>

        {carriers.length === 0 ? (
          <div className="bg-[#101218] border border-[#242936] p-6 text-xs font-mono-tabular text-[#8B93A7]">
            No carriers ingested yet. Launch Elite Dangerous, open Carrier
            Management or dock at your carrier, or link Frontier cAPI above.
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            {carriers.map((c) => {
              const inHip = c.currentSystem?.toUpperCase() === "HIP 88323";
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
                  className="bg-[#101218] border border-[#242936] p-4 space-y-3 font-mono-tabular"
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
                      <span className="mt-0.5 text-[#8B93A7]">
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
                            <Ship className="w-4 h-4 text-[#3B9EFF]" />
                          )}
                          <span className="text-sm font-semibold text-[#EDF2FA]">
                            {c.callsign} {c.name ? `// ${c.name}` : ""}
                          </span>
                          <span className="px-1.5 py-0.5 text-[9px] uppercase border border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF]">
                            {c.carrierType === "SquadronCarrier"
                              ? "Squadron Carrier"
                              : "Fleet Carrier"}
                          </span>
                          {profile?.homeCarrierMarketId === c.marketId && (
                            <span className="px-1.5 py-0.5 text-[9px] uppercase border border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]">
                              Home Carrier
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#8B93A7] mt-1">
                          System:{" "}
                          <span
                            className={inHip ? "text-[#4FB39A]" : "text-[#E6E8EE]"}
                          >
                            {c.currentSystem ?? "Unknown"}
                          </span>{" "}
                          · {bodyNameFor(c.parkedBodyId)}
                          {cardMin && c.cargoUsed != null && (
                            <span>
                              {" "}
                              · {c.cargoUsed.toLocaleString()} t ({c.cargo.length} items)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-1.5 py-0.5 text-[9px] uppercase border border-[#242936] text-[#8B93A7]">
                        {c.source}
                      </span>
                      {inHip && c.parkedBodyId !== null && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveView("map3d");
                            requestCameraFocus("selected_body", c.parkedBodyId!);
                          }}
                          className="px-2 py-1 border border-[#3B9EFF]/50 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 text-[10px] uppercase flex items-center gap-1 cursor-pointer"
                        >
                          <Crosshair className="w-3 h-3" />
                          <span>3D</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {!cardMin && (
                  <>

                  {/* Capacity & Fuel Bar */}
                  <div className="grid grid-cols-3 gap-2 bg-[#090A0D] border border-[#242936] p-2.5 text-[11px]">
                    <div>
                      <div className="text-[9px] text-[#8B93A7] uppercase flex items-center gap-1">
                        <Package className="w-3 h-3" />
                        <span>Cargo Hold</span>
                      </div>
                      <div className="text-[#EDF2FA] font-semibold mt-0.5">
                        {c.cargoUsed != null
                          ? `${c.cargoUsed.toLocaleString()} t`
                          : "--"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-[#8B93A7] uppercase">
                        Capacity / Free
                      </div>
                      <div className="text-[#E6E8EE] mt-0.5">
                        {c.totalCapacity != null
                          ? `${c.totalCapacity.toLocaleString()} t`
                          : "--"}
                        {c.freeSpace != null
                          ? ` (${c.freeSpace.toLocaleString()} free)`
                          : ""}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-[#8B93A7] uppercase flex items-center gap-1">
                        <Fuel className="w-3 h-3 text-[#D99B38]" />
                        <span>Tritium</span>
                      </div>
                      <div className="text-[#D99B38] font-semibold mt-0.5">
                        {c.tritium != null ? `${c.tritium.toLocaleString()} t` : "--"}
                      </div>
                    </div>
                  </div>

                  {pctUsed !== null && (
                    <div className="h-1.5 w-full bg-[#090A0D] border border-[#242936]">
                      <div
                        className="h-full bg-[#3B9EFF]"
                        style={{ width: `${pctUsed}%` }}
                      />
                    </div>
                  )}

                  {/* Staged Commodity Manifest */}
                  <div>
                    <button
                      type="button"
                      onClick={() => manifestLists.toggle(cKey)}
                      className="w-full flex items-center justify-between text-[10px] uppercase tracking-wider text-[#8B93A7] hover:text-[#EDF2FA] mb-1.5 cursor-pointer"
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
                        <div className="text-[10px] text-[#5A6275]">
                          No itemized commodities recorded yet. Link Frontier cAPI
                          or open this carrier&apos;s market in-game to populate
                          exact stock.
                        </div>
                      ) : (
                        <div className="max-h-56 overflow-y-auto border border-[#242936] bg-[#090A0D] divide-y divide-[#242936]/50 text-[11px]">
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
                                  className="w-full px-2.5 py-1 bg-[#101218] hover:bg-[#161922] flex items-center justify-between text-[10px] uppercase cursor-pointer"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    {catMin ? (
                                      <ChevronRight className="w-3 h-3 text-[#8B93A7]" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3 text-[#8B93A7]" />
                                    )}
                                    <span
                                      className="w-1.5 h-1.5 rounded-full"
                                      style={{ backgroundColor: grp.accent }}
                                    />
                                    <span className="text-[#EDF2FA]">
                                      {grp.category} ({grp.items.length})
                                    </span>
                                  </span>
                                  <span className="text-[#8B93A7]">
                                    {catTons.toLocaleString()} t
                                  </span>
                                </button>
                                {!catMin && (
                                  <div className="divide-y divide-[#242936]/40">
                                    {grp.items.map(({ item, meta }) => (
                                      <div
                                        key={item.symbol}
                                        className="px-3 py-1 flex items-center justify-between"
                                      >
                                        <span className="text-[#E6E8EE]">
                                          {item.name}{" "}
                                          <span className="text-[9px] text-[#5A6275]">
                                            [{meta.producedBy[0] ?? "Market"}]
                                          </span>
                                        </span>
                                        <span className="text-[#6CC6FF]">
                                          {item.qty.toLocaleString()} t
                                          {item.buyOrder > 0 && (
                                            <span className="text-[#D99B38] ml-2">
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
      <section className="bg-[#101218] border border-[#242936] p-4 space-y-3 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => sections.toggle("transit_4d")}
            className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
          >
            {sections.isCollapsed("transit_4d") ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
            )}
            <TrendingDown className="w-3.5 h-3.5 text-[#3B9EFF]" />
            <span>4D Supercruise Transit Window Predictor (f64)</span>
          </button>

          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setWindowDays(d)}
                className={`px-2 py-0.5 border cursor-pointer ${
                  windowDays === d
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/15 text-[#6CC6FF]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                {d}D
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-[#242936] pt-3 space-y-3">
            <p className="text-[11px] font-sans text-[#9AA3B8]">
              Predicts when two orbiting HIP 88323 bodies pass closest together
              over the next {windowDays} days so carrier staging jumps and
              supercruise hauls take the shortest distance.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <label className="flex items-center gap-1.5 text-[#8B93A7]">
                <span>Origin:</span>
                <select
                  value={fromBodyId}
                  onChange={(e) => setFromBodyId(Number(e.target.value))}
                  className="bg-[#090A0D] border border-[#242936] px-2 py-1 text-[#E6E8EE]"
                >
                  {physicalBodies.map((b) => (
                    <option key={b.bodyId} value={b.bodyId}>
                      {b.name.replace(/^HIP 88323\s*/i, "")}
                    </option>
                  ))}
                </select>
              </label>

              <span className="text-[#5A6275]">→</span>

              <label className="flex items-center gap-1.5 text-[#8B93A7]">
                <span>Target:</span>
                <select
                  value={toBodyId}
                  onChange={(e) => setToBodyId(Number(e.target.value))}
                  className="bg-[#090A0D] border border-[#242936] px-2 py-1 text-[#E6E8EE]"
                >
                  {physicalBodies.map((b) => (
                    <option key={b.bodyId} value={b.bodyId}>
                      {b.name.replace(/^HIP 88323\s*/i, "")}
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
                  className="ml-auto px-2.5 py-1 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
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
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
                  <div className="bg-[#090A0D] border border-[#242936] p-2.5">
                    <div className="text-[9px] text-[#8B93A7] uppercase">Current Separation</div>
                    <div className="text-sm font-semibold text-[#EDF2FA] mt-0.5">
                      {transitAnalysis.currentLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                  </div>
                  <div className="bg-[#090A0D] border border-[#4FB39A]/40 p-2.5">
                    <div className="text-[9px] text-[#4FB39A] uppercase">Optimal Min Window</div>
                    <div className="text-sm font-semibold text-[#4FB39A] mt-0.5">
                      {transitAnalysis.minLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                    <div className="text-[9px] text-[#8B93A7]">
                      in +{transitAnalysis.minOffsetDays.toFixed(1)} days
                    </div>
                  </div>
                  <div className="bg-[#090A0D] border border-[#242936] p-2.5">
                    <div className="text-[9px] text-[#8B93A7] uppercase">Max Separation</div>
                    <div className="text-sm font-semibold text-[#D99B38] mt-0.5">
                      {transitAnalysis.maxLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                    <div className="text-[9px] text-[#8B93A7]">
                      at +{transitAnalysis.maxOffsetDays.toFixed(1)} days
                    </div>
                  </div>
                  <div className="bg-[#090A0D] border border-[#242936] p-2.5">
                    <div className="text-[9px] text-[#8B93A7] uppercase">Potential Savings</div>
                    <div className="text-sm font-semibold text-[#6CC6FF] mt-0.5">
                      {transitAnalysis.savingsLs.toLocaleString(undefined, { maximumFractionDigits: 1 })} LS
                    </div>
                    <div className="text-[9px] text-[#8B93A7]">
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
                    <div className="bg-[#090A0D] border border-[#242936] p-2">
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
              <div className="text-[11px] text-[#8B93A7]">
                Select two distinct HIP 88323 bodies to plot their 4D supercruise transit curve.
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
      <section className="relic-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => sections.toggle("loadout_plan")}
            className="flex items-center gap-2 text-xs font-display font-semibold text-[#EEF1F7] cursor-pointer"
          >
            {sections.isCollapsed("loadout_plan") ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
            )}
            <Boxes className="w-3.5 h-3.5 text-[#D99B38]" />
            <span>Carrier Shopping Loadout Manifest</span>
            <span className="text-[11px] font-mono-tabular font-normal text-[#9AA3B8]">
              ({loadoutPlan.totalPackedTons.toLocaleString()} /{" "}
              {loadoutPlan.maxCapacityTons.toLocaleString()} t)
            </span>
          </button>

          <div className="flex items-center gap-1.5 text-[10px]">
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
                    ? "border-[#D99B38] bg-[#D99B38]/15 text-[#F5C97B]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-[#242936] pt-3 space-y-3">
            {loadoutPlan.groups.length === 0 ? (
              <div className="text-[11px] text-[#8B93A7]">
                All active HIP 88323 depot deficits are covered by staged carrier holds (or no active depots are open).
              </div>
            ) : (
              <>
                <div className="text-[11px] text-[#8B93A7] flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    PACKED:{" "}
                    <strong className="text-[#EDF2FA]">
                      {loadoutPlan.totalPackedTons.toLocaleString()} t
                    </strong>{" "}
                    ({loadoutPlan.totalHaulerTrips} trips @ {loadoutPlan.shipCargoCapacity}t)
                  </span>
                  {loadoutPlan.overflowTons > 0 && (
                    <span className="text-[#D99B38]">
                      NEXT JUMP OVERFLOW: {loadoutPlan.overflowTons.toLocaleString()} t
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {loadoutPlan.groups.map((grp) => (
                    <div
                      key={grp.economy}
                      className="bg-[#090A0D] border border-[#242936] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between text-[11px] border-b border-[#242936]/70 pb-1.5">
                        <span className="text-[#6CC6FF] font-semibold uppercase">
                          {grp.economy} Stations
                        </span>
                        <span className="text-[#EDF2FA]">
                          {grp.totalTons.toLocaleString()} t ({grp.haulerTrips} runs)
                        </span>
                      </div>
                      <div className="space-y-1 text-[10px]">
                        {grp.items.map((it) => (
                          <div
                            key={it.symbol}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="text-[#E6E8EE] truncate">
                              {it.name}
                            </span>
                            <span className="text-[#8B93A7] whitespace-nowrap">
                              <strong className="text-[#EDF2FA]">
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
      </section>
      </div>
      )}
      </div>
    </div>
  );
}
