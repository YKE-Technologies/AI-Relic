import {
  AlertTriangle,
  Crosshair,
  Fuel,
  Maximize2,
  Navigation,
  Ship,
  Sparkles,
} from "lucide-react";
import {
  starFuelBadgeLabel,
  type FormalRouteHop,
  type FormalRouteModel,
} from "../../lib/galaxy/routeSystem";

export interface GalaxyRoutePanelProps {
  routeModel: FormalRouteModel;
  onFocusHop: (hop: FormalRouteHop) => void;
  onFitRoute: () => void;
  onFocusCoords: (posLy: [number, number, number]) => void;
}

/**
 * Plan 79: Formalized hop-by-hop Route Inspector inside the Galactic Map.
 * Shows live progress from NavRoute.json + FSDTarget/StartJump/FSDJump, KGBFOAM
 * scoopable fuel badges, consecutive unscoopable warnings, exact f64 distances,
 * and scheduled Fleet Carrier jump arcs.
 */
export function GalaxyRoutePanel({
  routeModel,
  onFocusHop,
  onFitRoute,
  onFocusCoords,
}: GalaxyRoutePanelProps) {
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden font-mono-tabular">
      {/* Route Summary Header */}
      <div className="p-3 border-b border-hairline bg-surface-inset space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-micro uppercase tracking-wider text-accent-hi">
            <Navigation className="w-3.5 h-3.5 shrink-0" />
            <span>Plotted Jump Route</span>
          </div>
          {routeModel.active && (
            <button
              type="button"
              onClick={onFitRoute}
              className="px-2 py-0.5 border border-accent/55 bg-accent/12 text-accent-hi hover:bg-accent/20 text-micro uppercase inline-flex items-center gap-1 cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Fit Route</span>
            </button>
          )}
        </div>

        {!routeModel.active ? (
          <p className="text-caption font-sans text-ink-secondary leading-relaxed">
            No active hyperspace route in <code className="text-ink">NavRoute.json</code>.
            Plot a route in Elite Dangerous to track jump progress, scoopable fuel stars,
            and remaining light-years live here.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1.5 text-caption">
              <div className="px-2 py-1.5 bg-surface-panel border border-hairline">
                <div className="text-micro uppercase text-ink-tertiary">Remaining</div>
                <div className="font-semibold text-ink">
                  {routeModel.jumpsRemaining} / {routeModel.totalJumps} jumps
                </div>
              </div>
              <div className="px-2 py-1.5 bg-surface-panel border border-hairline">
                <div className="text-micro uppercase text-ink-tertiary">Distance Left</div>
                <div className="font-semibold text-ink">
                  {routeModel.remainingDistanceLy.toFixed(1)} LY
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5 text-micro text-ink-secondary">
              <span>Total: {routeModel.totalDistanceLy.toFixed(1)} LY</span>
              {routeModel.estimatedFuelTons != null && (
                <span className="inline-flex items-center gap-1">
                  <Fuel className="w-3 h-3 text-status-active" />
                  <span>~{routeModel.estimatedFuelTons} t est. fuel</span>
                </span>
              )}
            </div>

            {routeModel.pendingJumpName && (
              <div className="px-2 py-1 border border-accent/55 bg-accent/12 text-accent-hi text-micro flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  Jumping to {routeModel.pendingJumpName}...
                </span>
              </div>
            )}

            {routeModel.fuelWarning && (
              <div className="px-2 py-1.5 border border-status-critical/55 bg-status-critical/12 text-status-warning text-micro flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Fuel caution: {routeModel.unscoopableStreakAhead} consecutive
                  non-scoopable stars ahead. Check fuel before jumping.
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Hop-by-Hop Interactive List */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-hairline/60">
        {routeModel.hops.map((hop) => {
          const isCurrent = hop.status === "current";
          const isNext = hop.status === "next";
          const isDone = hop.status === "completed";
          return (
            <button
              key={`${hop.index}-${hop.systemAddress}-${hop.starSystem}`}
              type="button"
              onClick={() => onFocusHop(hop)}
              className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors hover:bg-surface-elevated/60 ${
                isNext
                  ? "bg-accent/10"
                  : isCurrent
                    ? "bg-surface-elevated/40"
                    : ""
              } ${isDone ? "opacity-55" : ""}`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-micro text-ink-tertiary w-5 shrink-0">
                    #{hop.index}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: hop.colorHex }}
                  />
                  <span
                    className={`text-caption truncate ${
                      isNext
                        ? "text-accent-hi font-semibold"
                        : isCurrent
                          ? "text-ink font-semibold"
                          : "text-ink"
                    }`}
                  >
                    {hop.starSystem}
                  </span>
                  {isCurrent && (
                    <span className="px-1 text-micro uppercase border border-accent/50 text-accent-hi">
                      HERE
                    </span>
                  )}
                  {isNext && (
                    <span className="px-1 text-micro uppercase border border-status-active/55 text-status-active">
                      NEXT
                    </span>
                  )}
                </div>
                <div className="pl-5 text-micro text-ink-secondary flex items-center gap-2">
                  <span>Class {hop.starClass}</span>
                  <span
                    className={
                      hop.fuelClass === "scoopable"
                        ? "text-status-complete"
                        : hop.fuelClass === "non_scoopable"
                          ? "text-status-warning"
                          : "text-accent-hi"
                    }
                  >
                    {starFuelBadgeLabel(hop.fuelClass)}
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0 space-y-0.5">
                <div className="text-micro text-ink">
                  {hop.index === 0 ? "ORIGIN" : `${hop.legDistanceLy.toFixed(1)} LY`}
                </div>
                <div className="text-micro text-ink-tertiary inline-flex items-center gap-0.5">
                  <Crosshair className="w-2.5 h-2.5" />
                  <span>{hop.cumulativeLy.toFixed(0)} LY</span>
                </div>
              </div>
            </button>
          );
        })}

        {/* Scheduled Fleet Carrier Jump Arcs */}
        {routeModel.carrierJumpArcs.length > 0 && (
          <div className="p-3 bg-surface-inset space-y-2">
            <div className="text-micro uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
              <Ship className="w-3.5 h-3.5 text-accent-hi" />
              <span>Scheduled Carrier Jumps ({routeModel.carrierJumpArcs.length})</span>
            </div>
            {routeModel.carrierJumpArcs.map((arc) => (
              <button
                key={`${arc.carrierId}-${arc.departureTime}`}
                type="button"
                onClick={() => onFocusCoords(arc.toPosLy)}
                className="w-full p-2 text-left bg-surface-panel border border-hairline hover:border-accent/60 space-y-0.5 cursor-pointer"
              >
                <div className="text-caption text-ink font-medium truncate">
                  {arc.label}
                </div>
                <div className="text-micro text-ink-secondary truncate">
                  {arc.fromSystem} → {arc.toSystem} ({arc.distanceLy.toFixed(1)} LY)
                </div>
                <div className="text-micro text-ink-tertiary">
                  Departs: {arc.departureTime}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
