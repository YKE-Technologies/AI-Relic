import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Crosshair,
  Disc,
  Layers,
  Orbit,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Ruler,
} from "lucide-react";
import { updateBodySlots } from "../../lib/ipc";
import {
  AU_METERS,
  distanceBetweenBodiesLs,
  orbitalSpeedMps,
  propagateSystemAtEpoch,
} from "../../lib/orbital/kepler";
import { kelvinToHex } from "../../lib/orbital/blackbody";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { PlannedNameSubtag } from "../construction/PlannedNameSubtag";
import { DiscussWithNadirAction } from "../ai/DiscussWithNadirAction";

function formatPeriod(seconds: number | null): string {
  if (seconds === null) return "--";
  const hours = seconds / 3600;
  if (hours < 48) return `${hours.toFixed(2)} hr`;
  const days = seconds / 86_400;
  if (days < 730) return `${days.toFixed(2)} d`;
  return `${(days / 365.25).toFixed(2)} yr`;
}

function formatSma(meters: number | null): string {
  if (meters === null) return "--";
  const au = meters / AU_METERS;
  if (au >= 0.01) return `${au.toFixed(4)} AU`;
  return `${(meters / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
}

export function BodyInspector() {
  const snapshot = useAppStore((s) => s.snapshot);
  const selectedBodyId = useAppStore((s) => s.selectedBodyId);
  const compareBodyId = useAppStore((s) => s.compareBodyId);
  const epochUtcS = useAppStore((s) => s.epochUtcS);
  const activeView = useAppStore((s) => s.activeView);

  const setCompareBodyId = useAppStore((s) => s.setCompareBodyId);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const enterBodyFromSystem = useAppStore((s) => s.enterBodyFromSystem);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const toggleInspectorOpen = useAppStore((s) => s.toggleInspectorOpen);

  const bodies = snapshot?.bodies ?? [];
  const selectedBody = useMemo(
    () => bodies.find((b) => b.bodyId === selectedBodyId) ?? bodies[0] ?? null,
    [bodies, selectedBodyId]
  );

  const [orbSlotDraft, setOrbSlotDraft] = useState<string>("");
  const [surfSlotDraft, setSurfSlotDraft] = useState<string>("");
  const [savingSlots, setSavingSlots] = useState(false);
  const sec = useCollapsibleSet("inspector.sections");

  useEffect(() => {
    setOrbSlotDraft(
      selectedBody?.orbitalSlots != null ? String(selectedBody.orbitalSlots) : ""
    );
    setSurfSlotDraft(
      selectedBody?.surfaceSlots != null ? String(selectedBody.surfaceSlots) : ""
    );
  }, [selectedBody?.bodyId, selectedBody?.orbitalSlots, selectedBody?.surfaceSlots]);

  // Quantize epoch to 1-second buckets for inspector readouts so React doesn't thrash every animation frame
  const quantizedEpoch = Math.floor(epochUtcS);
  const worldPositions = useMemo(
    () => propagateSystemAtEpoch(bodies, quantizedEpoch),
    [bodies, quantizedEpoch]
  );

  if (!inspectorOpen) {
    return (
      <aside className="w-8 bg-surface-panel border-l border-hairline flex flex-col items-center py-3 shrink-0 select-none">
        <button
          type="button"
          onClick={toggleInspectorOpen}
          title="Expand Body Inspector"
          aria-label="Expand Body Inspector"
          className="flex flex-col items-center gap-3 text-ink-secondary hover:text-ink cursor-pointer"
        >
          <PanelRightOpen className="w-4 h-4 text-accent-hi" />
          <span
            className="text-micro font-mono-tabular uppercase tracking-[0.2em]"
            style={{ writingMode: "vertical-rl" }}
          >
            Inspector
          </span>
        </button>
      </aside>
    );
  }

  if (!selectedBody) {
    return (
      <aside className="w-76 bg-surface-panel border-l border-hairline p-4 text-xs font-mono-tabular text-ink-secondary shrink-0">
        <div className="flex items-center justify-between mb-2">
          <span className="uppercase tracking-wider text-micro text-ink-tertiary">
            Body Inspector
          </span>
          <button
            type="button"
            onClick={toggleInspectorOpen}
            title="Collapse Body Inspector"
            className="p-1 text-ink-tertiary hover:text-ink cursor-pointer"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
        </div>
        Select a {snapshot?.systemName ?? "system"} body to inspect telemetry.
      </aside>
    );
  }

  const primaryStarId =
    bodies
      .filter((b) => b.bodyType === "Star")
      .sort(
        (a, b) =>
          (a.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER) -
            (b.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER) ||
          a.bodyId - b.bodyId
      )[0]?.bodyId ?? 1;

  const distFromStarA = distanceBetweenBodiesLs(
    worldPositions,
    primaryStarId,
    selectedBody.bodyId
  );
  const distToCompare = distanceBetweenBodiesLs(
    worldPositions,
    selectedBody.bodyId,
    compareBodyId
  );
  const speedMps = orbitalSpeedMps(selectedBody, quantizedEpoch);
  const starColorHex =
    selectedBody.bodyType === "Star" && selectedBody.surfaceTempK
      ? kelvinToHex(selectedBody.surfaceTempK)
      : null;

  const parentBody =
    selectedBody.parentId !== selectedBody.bodyId
      ? bodies.find((b) => b.bodyId === selectedBody.parentId)
      : undefined;
  const childCount = bodies.filter(
    (b) => b.parentId === selectedBody.bodyId && b.bodyId !== selectedBody.bodyId
  ).length;

  const nearbyStations = (snapshot?.stations ?? []).filter((st) => {
    if (st.distanceToArrivalLs == null || selectedBody.distanceToArrivalLs == null)
      return false;
    return Math.abs(st.distanceToArrivalLs - selectedBody.distanceToArrivalLs) < 5;
  });

  const activeSysUpper = (snapshot?.systemName ?? "HIP 88323").toUpperCase();
  const activeSystemPrefix = new RegExp(
    `^${(snapshot?.systemName?.trim() || "HIP 88323").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`,
    "i"
  );
  const stripSystemPrefix = (name: string) => name.replace(activeSystemPrefix, "");
  const parkedCarriers = (snapshot?.carriers ?? []).filter(
    (c) =>
      c.currentSystem?.toUpperCase() === activeSysUpper &&
      c.parkedBodyId === selectedBody.bodyId
  );

  const bodyDepots = (snapshot?.depots ?? []).filter(
    (d) => d.bodyId === selectedBody.bodyId
  );

  const bodyPois = (snapshot?.surfacePois ?? []).filter(
    (p) => p.bodyId === selectedBody.bodyId
  );

  return (
    <aside className="w-76 bg-surface-panel border-l border-hairline flex flex-col shrink-0 overflow-y-auto">
      {/* Header */}
      <div className="p-3.5 border-b border-hairline space-y-2 bg-surface-inset">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {starColorHex && (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: starColorHex,
                    boxShadow: `0 0 8px ${starColorHex}`,
                  }}
                />
              )}
              <h2 className="text-sm font-semibold text-ink truncate tracking-wide">
                {selectedBody.name}
              </h2>
            </div>
            <div className="text-caption font-mono-tabular text-ink-secondary mt-0.5 flex items-center gap-1 min-w-0">
              <span className="truncate">
                {selectedBody.subType ?? selectedBody.bodyType}
              </span>
              <span className="shrink-0">· #{selectedBody.bodyId}</span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <DiscussWithNadirAction
              compact
              entity={{ kind: "body", id: String(selectedBody.bodyId), displayName: selectedBody.name }}
            />
            <button
              type="button"
              onClick={() => {
                if (activeView !== "map3d") setActiveView("map3d");
                requestCameraFocus("selected_body", selectedBody.bodyId);
              }}
              title="Focus camera on this body in 3D Map"
              className="px-2 py-1 border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/20 text-micro font-mono-tabular uppercase flex items-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-3 h-3" />
              <span>Focus</span>
            </button>
            <button
              type="button"
              onClick={toggleInspectorOpen}
              title="Collapse Body Inspector"
              aria-label="Collapse Body Inspector"
              className="p-1 border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink hover:border-line-strong cursor-pointer"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Status tags */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {selectedBody.landable && (
            <>
              <span className="px-1.5 py-0.5 text-micro font-mono-tabular uppercase bg-status-complete/15 text-status-complete border border-status-complete/40">
                Landable
              </span>
              <button
                type="button"
                onClick={() => enterBodyFromSystem(selectedBody.bodyId)}
                title="Open 3D Globe / 2D Coordinate Surface Map for this body"
                className="px-1.5 py-0.5 text-micro font-mono-tabular uppercase bg-accent/12 text-accent-hi border border-accent/45 hover:bg-accent/25 cursor-pointer"
              >
                Surface Map →
              </button>
            </>
          )}
          {selectedBody.rings.length > 0 && (
            <span className="px-1.5 py-0.5 text-micro font-mono-tabular uppercase bg-accent/15 text-accent-hi border border-accent/40">
              Rings ×{selectedBody.rings.length}
            </span>
          )}
          {Math.abs((selectedBody.inclinationRad * 180) / Math.PI) > 10 && (
            <span className="px-1.5 py-0.5 text-micro font-mono-tabular uppercase bg-status-critical/15 text-status-warning border border-status-critical/40">
              High Inclination
            </span>
          )}
          {childCount > 0 && (
            <span className="px-1.5 py-0.5 text-micro font-mono-tabular uppercase bg-surface-elevated text-ink-secondary border border-hairline">
              {childCount} children
            </span>
          )}
        </div>

        {/* Diegetic HIP 88323 System Identity Dossier (shown on primary star A only in HIP 88323) */}
        {snapshot?.systemAddress === 560182888811 && selectedBody.bodyId === 1 && (
          <div className="mt-2 p-2.5 bg-surface-inset border border-hairline border-l-2 border-l-accent space-y-1">
            <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-accent-hi">
              System Identity // HIP 88323
            </div>
            <p className="text-caption text-ink leading-relaxed">
              Independent Trailblazers colony stewarded by YKE Technologies
              (YTEC). Anchored by a wide trinary star architecture (A, B, and C)
              with high-yield Refinery and Extraction moons orbiting the outer
              BC gas giants, serving as YTEC&apos;s deep-space research and
              industrial hub.
            </p>
          </div>
        )}
      </div>

      {/* Live 4D f64 Rangefinder */}
      <div className="p-4 border-b border-hairline space-y-2.5">
        <button
          type="button"
          onClick={() => sec.toggle("rangefinder")}
          className="w-full flex items-center justify-between text-micro font-mono-tabular uppercase tracking-[0.15em] text-ink-secondary hover:text-ink cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {sec.isCollapsed("rangefinder") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <Ruler className="w-3 h-3 text-accent" />
            <span>4D f64 Rangefinder</span>
          </span>
        </button>

        {!sec.isCollapsed("rangefinder") && (
        <div className="bg-surface-canvas border border-hairline p-2.5 space-y-2 font-mono-tabular">
          <div className="flex items-center justify-between text-caption">
            <span className="text-ink-secondary">From Star A (Live)</span>
            <span className="text-ink">
              {distFromStarA !== null
                ? `${distFromStarA.toLocaleString(undefined, { maximumFractionDigits: 2 })} LS`
                : "--"}
            </span>
          </div>

          <div className="pt-2 border-t border-hairline/70 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-micro text-ink-secondary">
              <span>Measure To</span>
              <select
                value={compareBodyId}
                onChange={(e) => setCompareBodyId(Number(e.target.value))}
                className="bg-surface-elevated border border-hairline text-ink text-micro px-1.5 py-0.5 max-w-[155px] focus:outline-none focus:border-accent"
              >
                {bodies.map((b) => (
                  <option key={b.bodyId} value={b.bodyId}>
                    {stripSystemPrefix(b.name)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-secondary">Dynamic Distance</span>
              <span className="text-accent-hi font-semibold">
                {distToCompare !== null
                  ? `${distToCompare.toLocaleString(undefined, { maximumFractionDigits: 2 })} LS`
                  : "--"}
              </span>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Physical Properties */}
      <div className="p-4 border-b border-hairline space-y-2">
        <button
          type="button"
          onClick={() => sec.toggle("physical")}
          className="w-full flex items-center justify-between text-micro font-mono-tabular uppercase tracking-[0.15em] text-ink-secondary hover:text-ink cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {sec.isCollapsed("physical") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <Radio className="w-3 h-3 text-status-critical" />
            <span>Physical Telemetry</span>
          </span>
        </button>

        {!sec.isCollapsed("physical") && (
        <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-caption font-mono-tabular">
          <dt className="text-ink-secondary">Radius</dt>
          <dd className="text-right text-ink">
            {selectedBody.radiusM
              ? `${(selectedBody.radiusM / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} km`
              : "--"}
          </dd>

          <dt className="text-ink-secondary">Surface Temp</dt>
          <dd className="text-right text-ink">
            {selectedBody.surfaceTempK != null
              ? `${Math.round(selectedBody.surfaceTempK).toLocaleString()} K`
              : "--"}
          </dd>

          <dt className="text-ink-secondary">Gravity</dt>
          <dd className="text-right text-ink">
            {selectedBody.gravityG != null
              ? `${selectedBody.gravityG.toFixed(2)} G`
              : "--"}
          </dd>

          <dt className="text-ink-secondary">Axial Tilt</dt>
          <dd className="text-right text-ink">
            {selectedBody.axialTiltRad != null
              ? `${((selectedBody.axialTiltRad * 180) / Math.PI).toFixed(2)}°`
              : "--"}
          </dd>

          <dt className="text-ink-secondary">Atmosphere</dt>
          <dd className="text-right text-ink truncate">
            {selectedBody.atmosphereType ?? "None"}
          </dd>
        </dl>
        )}
      </div>

      {/* Keplerian Elements */}
      <div className="p-4 border-b border-hairline space-y-2">
        <button
          type="button"
          onClick={() => sec.toggle("kepler")}
          className="w-full flex items-center justify-between text-micro font-mono-tabular uppercase tracking-[0.15em] text-ink-secondary hover:text-ink cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {sec.isCollapsed("kepler") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <Orbit className="w-3 h-3 text-accent" />
            <span>Keplerian Elements</span>
          </span>
        </button>

        {!sec.isCollapsed("kepler") && (
        <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-caption font-mono-tabular">
          <dt className="text-ink-secondary">Parent Node</dt>
          <dd className="text-right text-ink truncate">
            {parentBody
              ? stripSystemPrefix(parentBody.name)
              : `${selectedBody.parentType}:${selectedBody.parentId}`}
          </dd>

          <dt className="text-ink-secondary">Semi-Major Axis</dt>
          <dd className="text-right text-ink">
            {formatSma(selectedBody.semiMajorAxisM)}
          </dd>

          <dt className="text-ink-secondary">Orbital Period</dt>
          <dd className="text-right text-ink">
            {formatPeriod(selectedBody.orbitalPeriodS)}
          </dd>

          <dt className="text-ink-secondary">Inclination</dt>
          <dd className="text-right text-ink">
            {((selectedBody.inclinationRad * 180) / Math.PI).toFixed(2)}°
          </dd>

          <dt className="text-ink-secondary">Eccentricity</dt>
          <dd className="text-right text-ink">
            {selectedBody.eccentricity.toFixed(5)}
          </dd>

          <dt className="text-ink-secondary">Orbital Speed</dt>
          <dd className="text-right text-ink">
            {speedMps !== null ? `${(speedMps / 1000).toFixed(2)} km/s` : "--"}
          </dd>
        </dl>
        )}
      </div>

      {/* Planetary Composition, Materials, & Surface Signals (per IN-GAME SCHEMA.md) */}
      {((selectedBody.composition?.length ?? 0) > 0 ||
        (selectedBody.materials?.length ?? 0) > 0 ||
        (selectedBody.surfaceSignals?.length ?? 0) > 0 ||
        (selectedBody.surfaceGenuses?.length ?? 0) > 0 ||
        bodyPois.length > 0) && (
        <div className="p-4 border-b border-hairline space-y-3 font-mono-tabular">
          <button
            type="button"
            onClick={() => sec.toggle("composition")}
            className="w-full flex items-center justify-between text-micro uppercase tracking-[0.15em] text-ink-secondary hover:text-ink cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {sec.isCollapsed("composition") ? (
                <ChevronRight className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
              <span>Composition, Materials &amp; Signals</span>
            </span>
          </button>
          {!sec.isCollapsed("composition") && (
          <>
          {(selectedBody.composition?.filter((c) => c.percent > 0.05).length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-micro uppercase tracking-[0.15em] text-ink-secondary">
                Planetary Composition
              </div>
              <div className="flex h-1.5 w-full overflow-hidden bg-surface-canvas border border-hairline">
                {selectedBody.composition!
                  .filter((c) => c.percent > 0.05)
                  .map((c) => {
                    const color =
                      c.name === "Metal"
                        ? "#D99B38"
                        : c.name === "Ice"
                          ? "#6CC6FF"
                          : "#7E8799";
                    return (
                      <div
                        key={c.name}
                        style={{
                          width: `${Math.min(100, c.percent)}%`,
                          backgroundColor: color,
                        }}
                        title={`${c.name}: ${c.percent.toFixed(1)}%`}
                      />
                    );
                  })}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-micro text-ink">
                {selectedBody.composition!
                  .filter((c) => c.percent > 0.05)
                  .map((c) => (
                    <span key={c.name}>
                      {c.name}{" "}
                      <span className="text-ink-secondary">
                        {c.percent.toFixed(1)}%
                      </span>
                    </span>
                  ))}
              </div>
            </div>
          )}

          {(selectedBody.materials?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-micro uppercase tracking-[0.15em] text-ink-secondary">
                Surface Materials ({selectedBody.materials!.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {selectedBody.materials!.map((m) => (
                  <span
                    key={m.name}
                    className="px-1.5 py-0.5 text-micro bg-surface-canvas border border-hairline text-ink"
                  >
                    {m.name}{" "}
                    <span className="text-ink-secondary">
                      {m.percent.toFixed(1)}%
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {(selectedBody.surfaceSignals?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-micro uppercase tracking-[0.15em] text-accent-hi">
                Surface Locations &amp; Signals
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedBody.surfaceSignals!.map((s) => (
                  <span
                    key={s.name}
                    className="px-1.5 py-0.5 text-micro bg-accent/10 border border-accent/40 text-ink"
                  >
                    {s.name} ({s.count})
                  </span>
                ))}
              </div>
            </div>
          )}

          {(selectedBody.surfaceGenuses?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-micro uppercase tracking-[0.15em] text-status-complete">
                Biological Genuses ({selectedBody.surfaceGenuses!.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {selectedBody.surfaceGenuses!.map((g) => (
                  <span
                    key={g}
                    className="px-1.5 py-0.5 text-micro bg-status-complete/12 border border-status-complete/40 text-status-complete"
                  >
                    {g}
                  </span>
                ))}
              </div>
            </div>
          )}

          {bodyPois.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-micro uppercase tracking-[0.15em] text-status-active">
                Tracked Surface POIs ({bodyPois.length})
              </div>
              <div className="space-y-1">
                {bodyPois.map((poi) => {
                  const persistent =
                    poi.category === "settlement" || poi.distinctDays >= 2;
                  return (
                    <div
                      key={poi.poiKey}
                      className="bg-surface-canvas border border-hairline p-2 text-micro space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ink font-medium truncate">
                          {poi.poiName}
                        </span>
                        <span
                          className={`px-1 text-micro uppercase border shrink-0 ${
                            persistent
                              ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                              : "border-status-active/45 bg-status-active/12 text-status-active"
                          }`}
                        >
                          {poi.category === "settlement"
                            ? "SETTLEMENT"
                            : persistent
                              ? `PERSISTENT (${poi.distinctDays}d)`
                              : `INSTANCE (${poi.sightingsCount}×)`}
                        </span>
                      </div>
                      {poi.latitudeDeg != null && poi.longitudeDeg != null && (
                        <div className="text-micro text-ink-secondary">
                          Lat {poi.latitudeDeg.toFixed(3)}° · Lon{" "}
                          {poi.longitudeDeg.toFixed(3)}°
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          </>
          )}
        </div>
      )}

      {/* Architect Slot Capacity Editor (Stars, Planets & Moons) */}
      {(selectedBody.bodyType === "Planet" || selectedBody.bodyType === "Star") && (
        <div className="p-4 border-b border-hairline space-y-2 font-mono-tabular">
          <button
            type="button"
            onClick={() => sec.toggle("slots")}
            className="w-full flex items-center justify-between text-micro uppercase tracking-[0.15em] text-ink-secondary hover:text-ink cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {sec.isCollapsed("slots") ? (
                <ChevronRight className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
              <Layers className="w-3 h-3 text-status-complete" />
              <span>Architect Construction Slots</span>
            </span>
          </button>
          {!sec.isCollapsed("slots") && (
          <>
          <div className="grid grid-cols-2 gap-2 text-caption">
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">
                Orbital Max
              </span>
              <input
                type="number"
                min={0}
                max={20}
                value={orbSlotDraft}
                placeholder="?"
                onChange={(e) => setOrbSlotDraft(e.target.value)}
                className="w-full bg-surface-canvas border border-hairline px-2 py-1 text-ink focus:outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-micro text-ink-secondary uppercase">
                Surface Max
              </span>
              <input
                type="number"
                min={0}
                max={20}
                disabled={!selectedBody.landable}
                value={selectedBody.landable ? surfSlotDraft : "0"}
                placeholder={selectedBody.landable ? "?" : "0"}
                onChange={(e) => setSurfSlotDraft(e.target.value)}
                className="w-full bg-surface-canvas border border-hairline px-2 py-1 text-ink disabled:opacity-40 focus:outline-none focus:border-status-complete"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={savingSlots}
            onClick={async () => {
              setSavingSlots(true);
              try {
                const orb =
                  orbSlotDraft.trim() === "" ? null : Math.max(0, Number(orbSlotDraft));
                const surf = !selectedBody.landable
                  ? 0
                  : surfSlotDraft.trim() === ""
                    ? null
                    : Math.max(0, Number(surfSlotDraft));
                await updateBodySlots(selectedBody.bodyId, orb, surf);
                await refreshJournalStatus();
              } finally {
                setSavingSlots(false);
              }
            }}
            className="w-full py-1 border border-line-strong bg-surface-elevated hover:border-accent text-micro uppercase text-ink cursor-pointer disabled:opacity-50"
          >
            {savingSlots ? "Saving..." : "Save Slot Limits"}
          </button>
          </>
          )}
        </div>
      )}

      {/* Rings */}
      {selectedBody.rings.length > 0 && (
        <div className="p-4 border-b border-hairline space-y-2">
          <button
            type="button"
            onClick={() => sec.toggle("rings")}
            className="w-full flex items-center justify-between text-micro font-mono-tabular uppercase tracking-[0.15em] text-ink-secondary hover:text-ink cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {sec.isCollapsed("rings") ? (
                <ChevronRight className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
              <Disc className="w-3 h-3 text-accent-hi" />
              <span>Ring System ({selectedBody.rings.length})</span>
            </span>
          </button>
          {!sec.isCollapsed("rings") && (
          <div className="space-y-1.5">
            {selectedBody.rings.map((ring) => {
              const shortRing = stripSystemPrefix(ring.name);
              const ringHotspots = (selectedBody.ringHotspots ?? []).filter(
                (h) => shortRing.toLowerCase().endsWith(h.ringName.toLowerCase())
              );
              return (
                <div
                  key={ring.name}
                  className="bg-surface-canvas border border-hairline p-2 text-micro font-mono-tabular space-y-1"
                >
                  <div className="text-ink font-medium">{shortRing}</div>
                  <div className="text-ink-secondary">
                    {ring.ringType} · {(ring.innerRadiusM / 1000).toFixed(0)} –{" "}
                    {(ring.outerRadiusM / 1000).toFixed(0)} km
                  </div>
                  {ringHotspots.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {ringHotspots.map((h) => (
                        <span
                          key={`${h.ringName}-${h.name}`}
                          className="px-1.5 py-0.5 text-micro bg-status-active/12 border border-status-active/45 text-status-active"
                        >
                          {h.name} ×{h.count}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* Parked Carriers on this Body */}
      {parkedCarriers.length > 0 && (
        <div className="p-4 border-b border-hairline space-y-2">
          <button
            type="button"
            onClick={() => sec.toggle("carriers")}
            className="w-full flex items-center gap-1.5 text-micro font-mono-tabular uppercase tracking-[0.15em] text-accent-hi cursor-pointer"
          >
            {sec.isCollapsed("carriers") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <span>Staged Carriers In Orbit ({parkedCarriers.length})</span>
          </button>
          {!sec.isCollapsed("carriers") &&
            parkedCarriers.map((c) => (
              <div
                key={c.marketId}
                className="bg-surface-canvas border border-accent/45 p-2.5 text-caption font-mono-tabular space-y-1"
              >
                <div className="flex items-center justify-between text-ink font-semibold">
                  <span>
                    {c.callsign} {c.name ? `// ${c.name}` : ""}
                  </span>
                  <span className="text-micro px-1 border border-accent/40 text-accent-hi">
                    {c.carrierType === "SquadronCarrier" ? "SQDN" : "FC"}
                  </span>
                </div>
                <div className="text-micro text-ink-secondary">
                  {c.cargoUsed != null && c.totalCapacity != null
                    ? `Cargo: ${c.cargoUsed.toLocaleString()} / ${c.totalCapacity.toLocaleString()} t`
                    : "Manifest pending"}
                  {c.tritium != null ? ` · Tritium: ${c.tritium} t` : ""}
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Active Construction Depots on this Body */}
      {bodyDepots.length > 0 && (
        <div className="p-4 border-b border-hairline space-y-2">
          <button
            type="button"
            onClick={() => sec.toggle("depots")}
            className="w-full flex items-center gap-1.5 text-micro font-mono-tabular uppercase tracking-[0.15em] text-status-active cursor-pointer"
          >
            {sec.isCollapsed("depots") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <span>Active Construction Depots ({bodyDepots.length})</span>
          </button>
          {!sec.isCollapsed("depots") &&
            bodyDepots.map((d) => (
              <div
                key={d.marketId}
                className="bg-surface-canvas border border-status-active/45 p-2.5 text-caption font-mono-tabular space-y-1"
              >
                <div className="text-ink font-semibold">{d.stationName}</div>
                <PlannedNameSubtag
                  target={{
                    key: `depot:${d.marketId}`,
                    marketId: d.marketId,
                    bodyId: d.bodyId,
                    realName: d.stationName,
                    kind: "depot",
                  }}
                />
                <div className="text-micro text-ink-secondary">
                  Progress: {(d.progress * 100).toFixed(1)}% ·{" "}
                  {d.resources.length} commodities
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Nearby Existing Stations */}
      {nearbyStations.length > 0 && (
        <div className="p-4 space-y-2">
          <button
            type="button"
            onClick={() => sec.toggle("stations")}
            className="w-full flex items-center gap-1.5 text-micro font-mono-tabular uppercase tracking-[0.15em] text-status-complete cursor-pointer"
          >
            {sec.isCollapsed("stations") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <span>Local Infrastructure ({nearbyStations.length})</span>
          </button>
          {!sec.isCollapsed("stations") &&
            nearbyStations.map((st) => (
              <div
                key={st.marketId}
                className="bg-surface-canvas border border-status-complete/40 p-2.5 text-caption font-mono-tabular space-y-1"
              >
                <div className="text-ink font-semibold">{st.name}</div>
                <PlannedNameSubtag
                  target={{
                    key: `station:${st.marketId}`,
                    marketId: st.marketId,
                    bodyId: st.bodyId ?? null,
                    realName: st.name,
                    kind: "station",
                  }}
                />
                <div className="text-micro text-ink-secondary">
                  {st.stationType} · {st.primaryEconomy ?? "Unknown"} ·{" "}
                  {st.controllingFaction ?? ""}
                </div>
              </div>
            ))}
        </div>
      )}
    </aside>
  );
}
