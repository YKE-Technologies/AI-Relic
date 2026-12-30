import type { ReactNode } from "react";
import { ArrowLeft, ChevronRight, Compass, Globe2, Orbit, Sparkles, ZoomOut } from "lucide-react";
import { mapScaleForView } from "../../lib/galaxy/mapNav";
import { stripSystemPrefix } from "../../lib/orbital/orreryLayout";
import type { SystemBody } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

interface MapScaleBreadcrumbProps {
  /** Compact inline overlay mode (e.g. inside 3D viewports) vs full bar. */
  className?: string;
  /** Optional right-aligned slot (e.g. Galactic Map telemetry summary pill). */
  rightSlot?: ReactNode;
  /** Displayed body override when a view falls back to a landable body instead of selectedBodyId. */
  activeBodyOverride?: SystemBody | null;
}

/**
 * Plan 39 (M39.6) — shared multi-scale cockpit breadcrumb across all four map views:
 *   Galaxy › <Active System> › <Active Body>
 * Styled with Plan 36 semantic tokens (`--relic-*`) and tablet-safe tap targets.
 */
export function MapScaleBreadcrumb({
  className = "",
  rightSlot,
  activeBodyOverride = null,
}: MapScaleBreadcrumbProps) {
  const activeView = useAppStore((s) => s.activeView);
  const snapshot = useAppStore((s) => s.snapshot);
  const selectedBodyId = useAppStore((s) => s.selectedBodyId);
  const mapNav = useAppStore((s) => s.mapNav);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const stepUpMapScale = useAppStore((s) => s.stepUpMapScale);
  const enterBodyFromSystem = useAppStore((s) => s.enterBodyFromSystem);
  const setZoomOutStepUpEnabled = useAppStore((s) => s.setZoomOutStepUpEnabled);

  const scale = mapScaleForView(activeView);
  const systemName = snapshot?.systemName ?? "HIP 88323";
  const bodies = snapshot?.bodies ?? [];
  // Plan 39 F5: in Planetary the dropdown / prev / next change selectedBodyId
  // without touching drillBodyId, so prefer the live selection there, and honor
  // an explicit activeBodyOverride when Planetary falls back from a non-landable body.
  const crumbBodyId =
    activeView === "planetary"
      ? (selectedBodyId ?? mapNav.drillBodyId)
      : (mapNav.drillBodyId ?? selectedBodyId);
  const selectedBody =
    activeBodyOverride ?? bodies.find((b) => b.bodyId === crumbBodyId) ?? null;
  const landableSelected =
    selectedBody && selectedBody.bodyType === "Planet" && selectedBody.landable
      ? selectedBody
      : null;

  const shortBodyName = selectedBody
    ? stripSystemPrefix(selectedBody.name, systemName)
    : null;

  return (
    <div
      role="navigation"
      aria-label="Map scale navigation"
      className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b font-mono-tabular text-caption shrink-0 select-none ${className}`}
      style={{
        background: "var(--relic-panel)",
        borderColor: "var(--relic-border)",
        color: "var(--relic-text)",
      }}
    >
      <div className="flex flex-wrap items-center gap-1 min-w-0">
        {scale !== "galaxy" && (
          <button
            type="button"
            onClick={() => stepUpMapScale()}
            title={
              scale === "body"
                ? `Back to ${systemName} system map (Esc)`
                : "Back to Galactic Map (Esc)"
            }
            className="min-h-[28px] px-2 py-1 mr-1 inline-flex items-center gap-1 border text-caption uppercase tracking-wider cursor-pointer transition-colors"
            style={{
              background: "var(--relic-elevated)",
              borderColor: "var(--relic-border-strong)",
              color: "var(--relic-text)",
            }}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Back</span>
          </button>
        )}

        {/* Scale 1: Galaxy */}
        <button
          type="button"
          onClick={() => setActiveView("galaxy")}
          aria-current={scale === "galaxy" ? "page" : undefined}
          className="min-h-[28px] px-2 py-1 inline-flex items-center gap-1.5 uppercase tracking-wider cursor-pointer transition-colors border"
          style={{
            background:
              scale === "galaxy" ? "var(--relic-elevated)" : "transparent",
            borderColor:
              scale === "galaxy" ? "var(--relic-accent)" : "transparent",
            color:
              scale === "galaxy"
                ? "var(--relic-accent-hi)"
                : "var(--relic-text-dim)",
          }}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>Galaxy</span>
        </button>

        {/* Scale 2: System */}
        {(scale === "system" || scale === "body") && (
          <>
            <ChevronRight
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: "var(--relic-text-muted)" }}
            />
            <button
              type="button"
              onClick={() => setActiveView(mapNav.preferredSystemMap)}
              aria-current={scale === "system" ? "page" : undefined}
              className="min-h-[28px] px-2 py-1 inline-flex items-center gap-1.5 uppercase tracking-wider cursor-pointer transition-colors border max-w-[220px]"
              style={{
                background:
                  scale === "system" ? "var(--relic-elevated)" : "transparent",
                borderColor:
                  scale === "system" ? "var(--relic-accent)" : "transparent",
                color:
                  scale === "system"
                    ? "var(--relic-accent-hi)"
                    : "var(--relic-text-dim)",
              }}
            >
              <Globe2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{systemName}</span>
            </button>
          </>
        )}

        {/* Scale 3: Body (active when in planetary, or quick-jump pill when a landable body is selected) */}
        {scale === "body" && shortBodyName && (
          <>
            <ChevronRight
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: "var(--relic-text-muted)" }}
            />
            <span
              aria-current="page"
              className="min-h-[28px] px-2 py-1 inline-flex items-center gap-1.5 uppercase tracking-wider border max-w-[200px]"
              style={{
                background: "var(--relic-elevated)",
                borderColor: "var(--relic-accent)",
                color: "var(--relic-accent-hi)",
              }}
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{shortBodyName}</span>
            </span>
          </>
        )}

        {scale === "system" && landableSelected && (
          <>
            <ChevronRight
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: "var(--relic-text-muted)" }}
            />
            <button
              type="button"
              onClick={() => enterBodyFromSystem(landableSelected.bodyId)}
              title={`Open Planetary Surface Map for ${landableSelected.name}`}
              className="min-h-[28px] px-2 py-1 inline-flex items-center gap-1 uppercase tracking-wider cursor-pointer border max-w-[180px]"
              style={{
                background: "var(--relic-inset)",
                borderColor: "var(--relic-border)",
                color: "var(--relic-text-dim)",
              }}
            >
              <Compass className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {stripSystemPrefix(landableSelected.name, systemName)}
              </span>
            </button>
          </>
        )}
      </div>

      {/* Right side: optional slot + System sibling toggle (3D / 2D) + opt-in zoom-out step-up toggle */}
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {rightSlot}
        {scale === "system" && (
          <div
            className="inline-flex border"
            style={{
              background: "var(--relic-inset)",
              borderColor: "var(--relic-border)",
            }}
          >
            <button
              type="button"
              onClick={() => setActiveView("map3d")}
              className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1 text-caption uppercase tracking-wider cursor-pointer"
              style={{
                background:
                  activeView === "map3d" ? "var(--relic-elevated)" : "transparent",
                color:
                  activeView === "map3d"
                    ? "var(--relic-accent-hi)"
                    : "var(--relic-text-dim)",
              }}
            >
              <Globe2 className="w-3.5 h-3.5" />
              <span>3D Map</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("orrery2d")}
              className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1 text-caption uppercase tracking-wider cursor-pointer border-l"
              style={{
                borderColor: "var(--relic-border)",
                background:
                  activeView === "orrery2d" ? "var(--relic-elevated)" : "transparent",
                color:
                  activeView === "orrery2d"
                    ? "var(--relic-accent-hi)"
                    : "var(--relic-text-dim)",
              }}
            >
              <Orbit className="w-3.5 h-3.5" />
              <span>2D Orrery</span>
            </button>
          </div>
        )}

        {scale !== "galaxy" && (
          <button
            type="button"
            onClick={() => setZoomOutStepUpEnabled(!mapNav.zoomOutStepUpEnabled)}
            title={
              mapNav.zoomOutStepUpEnabled
                ? "Zoom-out step-up ON: zooming past outer boundary returns to parent map"
                : "Zoom-out step-up OFF (opt-in): click to step up automatically when zooming out past boundary"
            }
            aria-pressed={mapNav.zoomOutStepUpEnabled}
            className="min-h-[28px] px-2 py-1 inline-flex items-center gap-1 text-micro uppercase tracking-wider border cursor-pointer"
            style={{
              background: mapNav.zoomOutStepUpEnabled
                ? "var(--relic-elevated)"
                : "var(--relic-inset)",
              borderColor: mapNav.zoomOutStepUpEnabled
                ? "var(--relic-accent)"
                : "var(--relic-border)",
              color: mapNav.zoomOutStepUpEnabled
                ? "var(--relic-accent-hi)"
                : "var(--relic-text-muted)",
            }}
          >
            <ZoomOut className="w-3 h-3" />
            <span className="hidden sm:inline">
              Zoom-Out Step-Up: {mapNav.zoomOutStepUpEnabled ? "ON" : "OFF"}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
