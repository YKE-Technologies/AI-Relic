import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, MapPin, Navigation, Package, Users } from "lucide-react";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import {
  deriveFlightStatus,
  loadStatusStripCollapsed,
  saveStatusStripCollapsed,
  type FlightStateKind,
} from "../../lib/telemetry/flightStatus";
import { subscribeBackfillProgress } from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";
import { IS_AI_CORE_BUILD } from "../../lib/buildFlags";
import { CockpitIncidentPanel, CockpitStripChips } from "./CockpitIncidentPanel";
import { AiGate } from "../ai/AiGate";
const NadirBriefPill = IS_AI_CORE_BUILD
  ? lazy(() =>
      import("../ai/NadirBriefPill").then((m) => ({ default: m.NadirBriefPill }))
    )
  : null;

/**
 * Plan 31 — shell-wide glanceable flight & hauling status strip.
 * Read-only local UI over existing journal/telemetry store state.
 * Zero-AI independent: no Nadir / AI Core imports.
 */

const STATE_CHIP: Record<FlightStateKind, string> = {
  docked: "border-status-complete/60 bg-status-complete/15 text-status-complete",
  supercruise: "border-accent-hi/60 bg-accent-hi/15 text-accent-hi",
  glide: "border-status-active/60 bg-status-active/15 text-status-active",
  orbital: "border-accent-hi/60 bg-accent-hi/15 text-accent-hi",
  normal_space: "border-line-strong bg-surface-elevated text-ink",
  offline: "border-line-strong bg-surface-elevated text-ink-secondary",
};

export function FlightStatusStrip() {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const journalStatus = useAppStore((s) => s.journalStatus);
  const density = useAppStore((s) => s.activeDisplayProfile.density);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);
  const [collapsed, setCollapsed] = useState<boolean>(() => loadStatusStripCollapsed());
  // Plan 49 D1: incident feed panel opened from the strip.
  const [incidentsOpen, setIncidentsOpen] = useState(false);
  // Plan 52 D1: non-blocking first-run background backfill indicator.
  const [backfillPending, setBackfillPending] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    void subscribeBackfillProgress((ev) => {
      if (cancelled) return;
      if (ev.status === "running") {
        setBackfillPending(ev.modulesPending);
      } else {
        setBackfillPending(0);
        useToastStore.getState().pushSimpleToast({
          type: "system_info",
          category: "system",
          severity: "info",
          title: "Journal History Indexed",
          detail: ev.elapsedMs != null
            ? `Background journal backfill finished in ${ev.elapsedMs} ms.`
            : "Background journal backfill complete.",
          durationMs: 4_500,
          dedupeKey: "plan52:backfill-done",
        });
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  const pilot = snapshot?.pilot ?? null;
  // Plan 42: plotted route progress (local NavRoute.json + journal route events; hidden when none).
  const navRoute = snapshot?.navRoute?.active ? snapshot.navRoute : null;
  const profile = snapshot?.activeProfile ?? null;
  const depots = snapshot?.depots;
  const selfAnchor = liveTelemetry?.selfAnchor ?? null;
  const privacyMode = liveTelemetry?.privacyMode ?? null;

  const status = useMemo(
    () => deriveFlightStatus(pilot, selfAnchor, profile, depots, { privacyMode }),
    [pilot, selfAnchor, profile, depots, privacyMode]
  );

  const presenceIndex = useMemo(
    () =>
      buildSquadronPresenceIndex({
        roster: snapshot?.roster,
        remoteAnchors: liveTelemetry?.remoteAnchors,
        selfAnchor,
        activeProfile: profile,
        managedSystems: snapshot?.managedSystems,
        activeWing: liveTelemetry?.activeWing,
      }),
    [
      snapshot?.roster,
      liveTelemetry?.remoteAnchors,
      selfAnchor,
      profile,
      snapshot?.managedSystems,
      liveTelemetry?.activeWing,
    ]
  );

  const compact = density === "compact" || density === "tablet-hud";

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      saveStatusStripCollapsed(!prev);
      return !prev;
    });
  };

  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const watcherLabel = journalStatus?.watching
    ? `WATCHER: LIVE (${journalStatus.filesTracked} FILES) // TELEMETRY NOMINAL`
    : `YTEC ${activeSystemName} // TELEMETRY NOMINAL`;

  // Collapsed: the original minimal footer, plus an expand control.
  if (collapsed) {
    return (
      <footer className="relic-status-strip h-7 px-4 border-t border-hairline bg-surface-panel flex items-center justify-between text-micro font-mono-tabular text-ink-tertiary shrink-0">
        <span className="truncate">
          {snapshot?.pilot.cmdrName
            ? `CMDR ${snapshot.pilot.cmdrName.toUpperCase()} · ${snapshot.pilot.shipType ?? "SHIP"} · SYS: ${snapshot.pilot.currentSystem ?? "--"} · CARGO: ${snapshot.pilot.cargoCount}t`
            : "SALVAGE ID: CALIFORNIA-NEBULA-01 // CONTAINMENT: NOMINAL"}
        </span>
        <span className="shrink-0 ml-4 flex items-center gap-2">
          <span>{watcherLabel}</span>
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Expand flight & hauling status strip"
            aria-label="Expand flight and hauling status strip"
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
        </span>
      </footer>
    );
  }

  const hasCmdr = Boolean(status.cmdrName);
  const locationTitle = [
    status.system ? `System: ${status.system}` : null,
    status.body ? `Body: ${status.body}` : null,
    "Open 3D Map",
  ]
    .filter(Boolean)
    .join(" · ");
  const stateTitle = [
    status.modeLabel,
    status.destination && !status.modeLabel.includes(status.destination)
      ? `Destination: ${status.destination}`
      : null,
    status.confidence ? `Confidence: ${status.confidence}` : null,
    "Open 3D Map",
  ]
    .filter(Boolean)
    .join(" · ");
  const holdTitle = `Hold ${status.cargoTons}/${status.cargoCapacity} t (${status.fillPct}%)${
    status.depotMatchTons > 0
      ? ` · Active depots still need ${status.depotMatchTons} t of this hold`
      : ""
  } · Open Construction › Hauling`;

  return (
    <footer
      className={`${compact ? "h-8 px-2 gap-1.5" : "h-9 px-3 gap-3"} relic-status-strip border-t border-hairline bg-surface-panel flex items-center text-body-sm font-mono-tabular text-ink shrink-0 min-w-0 relative`}
      data-status-strip="expanded"
    >
      {!hasCmdr ? (
        <span className="truncate text-caption text-ink-secondary">
          SALVAGE ID: CALIFORNIA-NEBULA-01 // CONTAINMENT: NOMINAL
        </span>
      ) : (
        <>
          {/* Ship */}
          <span
            className="flex items-center gap-1.5 min-w-0 shrink"
            title={`CMDR ${status.cmdrName} · ${status.shipLabel}`}
          >
            {!compact && (
              <span className="text-ink-secondary uppercase tracking-[0.08em] text-caption shrink-0">
                CMDR {status.cmdrName}
              </span>
            )}
            <span className="text-ink font-semibold truncate max-w-[160px]">
              {status.shipLabel}
            </span>
          </span>

          <span className="text-ink-disabled shrink-0" aria-hidden>
            │
          </span>

          {/* System / body → 3D Map */}
          <button
            type="button"
            onClick={() => setActiveView("map3d")}
            title={locationTitle}
            className="flex items-center gap-1.5 min-w-0 shrink cursor-pointer hover:text-ink py-1"
          >
            <MapPin className="w-3.5 h-3.5 text-accent-hi shrink-0" />
            <span className="text-ink truncate max-w-[180px]">
              {status.system ?? "--"}
            </span>
            {status.body && status.body !== status.system && (
              <span className="text-ink-secondary truncate max-w-[140px]">
                / {status.body}
              </span>
            )}
          </button>

          {/* State chip → 3D Map */}
          <button
            type="button"
            onClick={() => setActiveView("map3d")}
            title={stateTitle}
            className={`shrink min-w-0 px-2 py-0.5 border uppercase tracking-[0.06em] text-caption font-semibold cursor-pointer truncate max-w-[280px] ${STATE_CHIP[status.stateKind]}`}
          >
            {status.modeLabel}
            {status.estimated && (
              <span className="ml-1.5 text-micro font-normal opacity-80">
                {status.confidence === "sector_only" ? "SECTOR" : "EST"}
              </span>
            )}
            {status.scoActive && (
              <span className="ml-1.5 text-micro text-status-critical">SCO</span>
            )}
          </button>
        </>
      )}

      {hasCmdr && navRoute && (() => {
        const remaining = navRoute.remainingJumps ?? null;
        const nextName = navRoute.nextTarget?.name ?? null;
        const nextClass = navRoute.nextStarClass ?? navRoute.nextTarget?.starClass ?? null;
        const dest = navRoute.destination ?? null;
        const showDest = Boolean(dest && dest !== nextName);
        const routeTitle = [
          remaining != null ? `${remaining} jump${remaining === 1 ? "" : "s"} left on plotted route` : "Plotted route",
          nextName ? `Next: ${nextName}${nextClass ? ` (${nextClass})` : ""}` : null,
          navRoute.nextScoopable ? "Next hop is scoopable (KGBFOAM)" : null,
          dest ? `Destination: ${dest}${navRoute.destinationStarClass ? ` (${navRoute.destinationStarClass})` : ""}` : null,
          navRoute.hops.length > 1 ? `${navRoute.hops.length} plotted systems` : null,
          "Open Galactic Map",
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <>
            <span className="text-ink-disabled shrink-0" aria-hidden>
              │
            </span>
            <button
              type="button"
              onClick={() => setActiveView("galaxy")}
              title={routeTitle}
              className="flex items-center gap-1.5 min-w-0 shrink cursor-pointer hover:text-ink py-1"
              data-status-strip-route="true"
            >
              <Navigation className="w-3.5 h-3.5 text-status-active shrink-0" />
              <span className="text-ink tabular-nums whitespace-nowrap">
                {remaining != null
                  ? `${remaining} jump${remaining === 1 ? "" : "s"} left`
                  : "Route"}
              </span>
              {nextName && (
                <span className="text-ink-secondary truncate max-w-[170px]">
                  · Next: {nextName}
                  {nextClass ? ` (${nextClass})` : ""}
                </span>
              )}
              {navRoute.nextScoopable && (
                <span className="shrink-0 px-1 border border-status-active/60 bg-status-active/15 text-status-active uppercase tracking-[0.06em] text-micro font-semibold">
                  scoop
                </span>
              )}
              {showDest && !compact && (
                <span className="text-ink-secondary truncate max-w-[170px] hidden xl:inline">
                  · Dest: {dest}
                </span>
              )}
            </button>
          </>
        );
      })()}

      <span className="flex-1" />

      {/* Plan 80: Active in-game wing pill cross-referenced against squadron roster */}
      {presenceIndex.inWing && (
        <button
          type="button"
          onClick={() => {
            const firstMatched = presenceIndex.wingMembers.find((w) => w.matched && !w.matched.isSelf)?.matched;
            openCommsDrawer({
              roomId: "channel:colony-ops",
              roomKind: "channel",
              title: firstMatched ? `Wing Comms · ${firstMatched.cmdrName}` : "Wing Comms",
              subtitle: `Active Wing: ${presenceIndex.wingMembers.map((w) => w.cmdrName).join(", ")}`,
            });
          }}
          title={`Active in-game wing: ${presenceIndex.wingMembers.map((w) => w.cmdrName).join(", ")} · Click for Wing Comms`}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-accent/60 bg-accent/15 text-accent-hi text-micro uppercase tracking-[0.06em] whitespace-nowrap shrink-0 cursor-pointer hover:bg-accent/25"
        >
          <Users className="w-3 h-3 shrink-0" />
          <span>
            Wing ({presenceIndex.wingMembers.length})
            {!compact
              ? `: ${presenceIndex.wingMembers.slice(0, 2).map((w) => w.cmdrName).join(", ")}${
                  presenceIndex.wingMembers.length > 2 ? "…" : ""
                }`
              : ""}
          </span>
        </button>
      )}

      {backfillPending > 0 && (
        <span
          className="px-1.5 py-0.5 border border-accent/50 bg-accent/15 text-accent-hi text-micro uppercase tracking-[0.08em] whitespace-nowrap shrink-0"
          data-status-strip-backfill="true"
        >
          Indexing history ({backfillPending})…
        </span>
      )}

      {/* Plan 49: live cockpit chips (pips, legal state, balance) */}
      {hasCmdr && <CockpitStripChips compact={compact} />}

      {hasCmdr && (
        <>
          {/* Hold + depot match → Hauling */}
          <button
            type="button"
            onClick={() => setActiveView("hauling")}
            title={holdTitle}
            className="flex items-center gap-2 shrink-0 cursor-pointer hover:text-ink py-1"
          >
            <Package className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
            {!compact && (
              <span className="text-ink-secondary uppercase tracking-[0.08em] text-caption">
                Hold
              </span>
            )}
            <span className="text-ink tabular-nums whitespace-nowrap">
              {status.cargoTons}
              <span className="text-ink-secondary">/{status.cargoCapacity} t</span>
            </span>
            <span
              className="w-14 h-1.5 bg-surface-elevated border border-line-strong overflow-hidden shrink-0"
              aria-hidden
            >
              <span
                className="block h-full bg-accent"
                style={{ width: `${status.fillPct}%` }}
              />
            </span>
          </button>

          {status.depotMatchTons > 0 && (
            <button
              type="button"
              onClick={() => setActiveView("hauling")}
              title={holdTitle}
              className="shrink-0 px-2 py-0.5 border border-status-complete/60 bg-status-complete/15 text-status-complete uppercase tracking-[0.06em] text-caption font-semibold cursor-pointer whitespace-nowrap"
            >
              {compact ? "MATCH" : "DEPOT MATCH"}{" "}
              <span className="tabular-nums">{status.depotMatchTons} t</span>
            </button>
          )}
        </>
      )}

      {!compact && (
        <span className="shrink-0 text-micro text-ink-tertiary hidden lg:inline">
          {watcherLabel}
        </span>
      )}

      {/* Plan 49 D1: open the cockpit & incident feed */}
      <button
        type="button"
        onClick={() => setIncidentsOpen((v) => !v)}
        title="Cockpit & incident log"
        aria-label="Open cockpit and incident log"
        aria-expanded={incidentsOpen}
        className={incidentsOpen ? "shrink-0 p-1 cursor-pointer text-status-active" : "shrink-0 p-1 cursor-pointer text-ink-secondary hover:text-ink"}
      >
        <AlertTriangle className="w-3.5 h-3.5" />
      </button>
      {incidentsOpen && <CockpitIncidentPanel onClose={() => setIncidentsOpen(false)} />}

      {/* Plan 35 M35.2 — quiet ambient brief pill (AI-only, behind <AiGate>) */}
      {IS_AI_CORE_BUILD && NadirBriefPill && (
        <AiGate>
          <Suspense fallback={null}>
            <NadirBriefPill compact={compact} />
          </Suspense>
        </AiGate>
      )}

      <button
        type="button"
        onClick={toggleCollapsed}
        title="Collapse to minimal status footer"
        aria-label="Collapse status strip"
        className="shrink-0 p-1 text-ink-secondary hover:text-ink cursor-pointer"
      >
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
    </footer>
  );
}
