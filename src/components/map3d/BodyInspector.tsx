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
      <aside className="w-8 bg-[#101218] border-l border-[#242936] flex flex-col items-center py-3 shrink-0 select-none">
        <button
          type="button"
          onClick={toggleInspectorOpen}
          title="Expand Body Inspector"
          aria-label="Expand Body Inspector"
          className="flex flex-col items-center gap-3 text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
        >
          <PanelRightOpen className="w-4 h-4 text-[#6CC6FF]" />
          <span
            className="text-[9px] font-mono-tabular uppercase tracking-[0.2em]"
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
      <aside className="w-76 bg-[#101218] border-l border-[#242936] p-4 text-xs font-mono-tabular text-[#8B93A7] shrink-0">
        <div className="flex items-center justify-between mb-2">
          <span className="uppercase tracking-wider text-[10px] text-[#5A6275]">
            Body Inspector
          </span>
          <button
            type="button"
            onClick={toggleInspectorOpen}
            title="Collapse Body Inspector"
            className="p-1 text-[#5A6275] hover:text-[#EDF2FA] cursor-pointer"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
        </div>
        Select a HIP 88323 body to inspect telemetry.
      </aside>
    );
  }

  const distFromStarA = distanceBetweenBodiesLs(
    worldPositions,
    1,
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

  const parentBody = bodies.find((b) => b.bodyId === selectedBody.parentId);
  const childCount = bodies.filter(
    (b) => b.parentId === selectedBody.bodyId
  ).length;

  const nearbyStations = (snapshot?.stations ?? []).filter((st) => {
    if (st.distanceToArrivalLs == null || selectedBody.distanceToArrivalLs == null)
      return false;
    return Math.abs(st.distanceToArrivalLs - selectedBody.distanceToArrivalLs) < 5;
  });

  const parkedCarriers = (snapshot?.carriers ?? []).filter(
    (c) =>
      c.currentSystem?.toUpperCase() === "HIP 88323" &&
      c.parkedBodyId === selectedBody.bodyId
  );

  const bodyDepots = (snapshot?.depots ?? []).filter(
    (d) => d.bodyId === selectedBody.bodyId
  );

  const bodyPois = (snapshot?.surfacePois ?? []).filter(
    (p) => p.bodyId === selectedBody.bodyId
  );

  return (
    <aside className="w-76 bg-[#101218] border-l border-[#242936] flex flex-col shrink-0 overflow-y-auto">
      {/* Header */}
      <div className="p-3.5 border-b border-[#242936] space-y-2 bg-[#0D0F14]">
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
              <h2 className="text-sm font-semibold text-[#EDF2FA] truncate tracking-wide">
                {selectedBody.name}
              </h2>
            </div>
            <div className="text-[11px] font-mono-tabular text-[#8B93A7] mt-0.5 flex items-center gap-1 min-w-0">
              <span className="truncate">
                {selectedBody.subType ?? selectedBody.bodyType}
              </span>
              <span className="shrink-0">· #{selectedBody.bodyId}</span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (activeView !== "map3d") setActiveView("map3d");
                requestCameraFocus("selected_body", selectedBody.bodyId);
              }}
              title="Focus camera on this body in System Map"
              className="px-2 py-1 border border-[#3B9EFF]/50 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 text-[10px] font-mono-tabular uppercase flex items-center gap-1 cursor-pointer"
            >
              <Crosshair className="w-3 h-3" />
              <span>Focus</span>
            </button>
            <button
              type="button"
              onClick={toggleInspectorOpen}
              title="Collapse Body Inspector"
              aria-label="Collapse Body Inspector"
              className="p-1 border border-[#242936] bg-[#161922] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B] cursor-pointer"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Status tags */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {selectedBody.landable && (
            <>
              <span className="px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase bg-[#4FB39A]/15 text-[#4FB39A] border border-[#4FB39A]/40">
                Landable
              </span>
              <button
                type="button"
                onClick={() => setActiveView("planetary")}
                title="Open 3D Globe / 2D Coordinate Surface Map for this body"
                className="px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase bg-[#3B9EFF]/12 text-[#6CC6FF] border border-[#3B9EFF]/45 hover:bg-[#3B9EFF]/25 cursor-pointer"
              >
                Surface Map →
              </button>
            </>
          )}
          {selectedBody.rings.length > 0 && (
            <span className="px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase bg-[#3B9EFF]/15 text-[#6CC6FF] border border-[#3B9EFF]/40">
              Rings ×{selectedBody.rings.length}
            </span>
          )}
          {Math.abs((selectedBody.inclinationRad * 180) / Math.PI) > 10 && (
            <span className="px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase bg-[#D93848]/15 text-[#F04E5E] border border-[#D93848]/40">
              High Inclination
            </span>
          )}
          {childCount > 0 && (
            <span className="px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase bg-[#161922] text-[#8B93A7] border border-[#242936]">
              {childCount} children
            </span>
          )}
        </div>

        {/* Diegetic HIP 88323 System Identity Dossier (shown on primary star A) */}
        {selectedBody.bodyId === 1 && (
          <div className="mt-2 p-2.5 bg-[#0B0D12] border border-[#262D3D] border-l-2 border-l-[#3B9EFF] space-y-1">
            <div className="text-[9.5px] font-mono-tabular uppercase tracking-[0.14em] text-[#6CC6FF]">
              System Identity // HIP 88323
            </div>
            <p className="text-[11px] text-[#C4CAD6] leading-relaxed">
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
      <div className="p-4 border-b border-[#242936] space-y-2.5">
        <button
          type="button"
          onClick={() => sec.toggle("rangefinder")}
          className="w-full flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {sec.isCollapsed("rangefinder") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <Ruler className="w-3 h-3 text-[#3B9EFF]" />
            <span>4D f64 Rangefinder</span>
          </span>
        </button>

        {!sec.isCollapsed("rangefinder") && (
        <div className="bg-[#090A0D] border border-[#242936] p-2.5 space-y-2 font-mono-tabular">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#8B93A7]">From Star A (Live)</span>
            <span className="text-[#EDF2FA]">
              {distFromStarA !== null
                ? `${distFromStarA.toLocaleString(undefined, { maximumFractionDigits: 2 })} LS`
                : "--"}
            </span>
          </div>

          <div className="pt-2 border-t border-[#242936]/70 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px] text-[#8B93A7]">
              <span>Measure To</span>
              <select
                value={compareBodyId}
                onChange={(e) => setCompareBodyId(Number(e.target.value))}
                className="bg-[#161922] border border-[#242936] text-[#E6E8EE] text-[10px] px-1.5 py-0.5 max-w-[155px] focus:outline-none focus:border-[#3B9EFF]"
              >
                {bodies.map((b) => (
                  <option key={b.bodyId} value={b.bodyId}>
                    {b.name.replace("HIP 88323 ", "")}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#8B93A7]">Dynamic Distance</span>
              <span className="text-[#6CC6FF] font-semibold">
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
      <div className="p-4 border-b border-[#242936] space-y-2">
        <button
          type="button"
          onClick={() => sec.toggle("physical")}
          className="w-full flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {sec.isCollapsed("physical") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <Radio className="w-3 h-3 text-[#D93848]" />
            <span>Physical Telemetry</span>
          </span>
        </button>

        {!sec.isCollapsed("physical") && (
        <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px] font-mono-tabular">
          <dt className="text-[#8B93A7]">Radius</dt>
          <dd className="text-right text-[#E6E8EE]">
            {selectedBody.radiusM
              ? `${(selectedBody.radiusM / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} km`
              : "--"}
          </dd>

          <dt className="text-[#8B93A7]">Surface Temp</dt>
          <dd className="text-right text-[#E6E8EE]">
            {selectedBody.surfaceTempK != null
              ? `${Math.round(selectedBody.surfaceTempK).toLocaleString()} K`
              : "--"}
          </dd>

          <dt className="text-[#8B93A7]">Gravity</dt>
          <dd className="text-right text-[#E6E8EE]">
            {selectedBody.gravityG != null
              ? `${selectedBody.gravityG.toFixed(2)} G`
              : "--"}
          </dd>

          <dt className="text-[#8B93A7]">Axial Tilt</dt>
          <dd className="text-right text-[#E6E8EE]">
            {selectedBody.axialTiltRad != null
              ? `${((selectedBody.axialTiltRad * 180) / Math.PI).toFixed(2)}°`
              : "--"}
          </dd>

          <dt className="text-[#8B93A7]">Atmosphere</dt>
          <dd className="text-right text-[#E6E8EE] truncate">
            {selectedBody.atmosphereType ?? "None"}
          </dd>
        </dl>
        )}
      </div>

      {/* Keplerian Elements */}
      <div className="p-4 border-b border-[#242936] space-y-2">
        <button
          type="button"
          onClick={() => sec.toggle("kepler")}
          className="w-full flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {sec.isCollapsed("kepler") ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            <Orbit className="w-3 h-3 text-[#3B9EFF]" />
            <span>Keplerian Elements</span>
          </span>
        </button>

        {!sec.isCollapsed("kepler") && (
        <dl className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px] font-mono-tabular">
          <dt className="text-[#8B93A7]">Parent Node</dt>
          <dd className="text-right text-[#E6E8EE] truncate">
            {parentBody
              ? parentBody.name.replace("HIP 88323 ", "")
              : `${selectedBody.parentType}:${selectedBody.parentId}`}
          </dd>

          <dt className="text-[#8B93A7]">Semi-Major Axis</dt>
          <dd className="text-right text-[#E6E8EE]">
            {formatSma(selectedBody.semiMajorAxisM)}
          </dd>

          <dt className="text-[#8B93A7]">Orbital Period</dt>
          <dd className="text-right text-[#E6E8EE]">
            {formatPeriod(selectedBody.orbitalPeriodS)}
          </dd>

          <dt className="text-[#8B93A7]">Inclination</dt>
          <dd className="text-right text-[#E6E8EE]">
            {((selectedBody.inclinationRad * 180) / Math.PI).toFixed(2)}°
          </dd>

          <dt className="text-[#8B93A7]">Eccentricity</dt>
          <dd className="text-right text-[#E6E8EE]">
            {selectedBody.eccentricity.toFixed(5)}
          </dd>

          <dt className="text-[#8B93A7]">Orbital Speed</dt>
          <dd className="text-right text-[#E6E8EE]">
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
        <div className="p-4 border-b border-[#242936] space-y-3 font-mono-tabular">
          <button
            type="button"
            onClick={() => sec.toggle("composition")}
            className="w-full flex items-center justify-between text-[10px] uppercase tracking-[0.15em] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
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
              <div className="text-[10px] uppercase tracking-[0.15em] text-[#8B93A7]">
                Planetary Composition
              </div>
              <div className="flex h-1.5 w-full overflow-hidden bg-[#090A0D] border border-[#242936]">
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
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-[#E6E8EE]">
                {selectedBody.composition!
                  .filter((c) => c.percent > 0.05)
                  .map((c) => (
                    <span key={c.name}>
                      {c.name}{" "}
                      <span className="text-[#8B93A7]">
                        {c.percent.toFixed(1)}%
                      </span>
                    </span>
                  ))}
              </div>
            </div>
          )}

          {(selectedBody.materials?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-[0.15em] text-[#8B93A7]">
                Surface Materials ({selectedBody.materials!.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {selectedBody.materials!.map((m) => (
                  <span
                    key={m.name}
                    className="px-1.5 py-0.5 text-[9px] bg-[#090A0D] border border-[#242936] text-[#E6E8EE]"
                  >
                    {m.name}{" "}
                    <span className="text-[#8B93A7]">
                      {m.percent.toFixed(1)}%
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {(selectedBody.surfaceSignals?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-[0.15em] text-[#6CC6FF]">
                Surface Locations &amp; Signals
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedBody.surfaceSignals!.map((s) => (
                  <span
                    key={s.name}
                    className="px-1.5 py-0.5 text-[10px] bg-[#3B9EFF]/10 border border-[#3B9EFF]/40 text-[#EDF2FA]"
                  >
                    {s.name} ({s.count})
                  </span>
                ))}
              </div>
            </div>
          )}

          {(selectedBody.surfaceGenuses?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-[0.15em] text-[#4FB39A]">
                Biological Genuses ({selectedBody.surfaceGenuses!.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {selectedBody.surfaceGenuses!.map((g) => (
                  <span
                    key={g}
                    className="px-1.5 py-0.5 text-[9px] bg-[#4FB39A]/12 border border-[#4FB39A]/40 text-[#4FB39A]"
                  >
                    {g}
                  </span>
                ))}
              </div>
            </div>
          )}

          {bodyPois.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-[0.15em] text-[#D99B38]">
                Tracked Surface POIs ({bodyPois.length})
              </div>
              <div className="space-y-1">
                {bodyPois.map((poi) => {
                  const persistent =
                    poi.category === "settlement" || poi.distinctDays >= 2;
                  return (
                    <div
                      key={poi.poiKey}
                      className="bg-[#090A0D] border border-[#242936] p-2 text-[10px] space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#EDF2FA] font-medium truncate">
                          {poi.poiName}
                        </span>
                        <span
                          className={`px-1 text-[8px] uppercase border shrink-0 ${
                            persistent
                              ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                              : "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#D99B38]"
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
                        <div className="text-[9px] text-[#8B93A7]">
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
        <div className="p-4 border-b border-[#242936] space-y-2 font-mono-tabular">
          <button
            type="button"
            onClick={() => sec.toggle("slots")}
            className="w-full flex items-center justify-between text-[10px] uppercase tracking-[0.15em] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {sec.isCollapsed("slots") ? (
                <ChevronRight className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
              <Layers className="w-3 h-3 text-[#4FB39A]" />
              <span>Architect Construction Slots</span>
            </span>
          </button>
          {!sec.isCollapsed("slots") && (
          <>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <label className="space-y-1">
              <span className="text-[9px] text-[#8B93A7] uppercase">
                Orbital Max
              </span>
              <input
                type="number"
                min={0}
                max={20}
                value={orbSlotDraft}
                placeholder="?"
                onChange={(e) => setOrbSlotDraft(e.target.value)}
                className="w-full bg-[#090A0D] border border-[#242936] px-2 py-1 text-[#E6E8EE] focus:outline-none focus:border-[#3B9EFF]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[9px] text-[#8B93A7] uppercase">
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
                className="w-full bg-[#090A0D] border border-[#242936] px-2 py-1 text-[#E6E8EE] disabled:opacity-40 focus:outline-none focus:border-[#4FB39A]"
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
            className="w-full py-1 border border-[#32394B] bg-[#161922] hover:border-[#3B9EFF] text-[10px] uppercase text-[#E6E8EE] cursor-pointer disabled:opacity-50"
          >
            {savingSlots ? "Saving..." : "Save Slot Limits"}
          </button>
          </>
          )}
        </div>
      )}

      {/* Rings */}
      {selectedBody.rings.length > 0 && (
        <div className="p-4 border-b border-[#242936] space-y-2">
          <button
            type="button"
            onClick={() => sec.toggle("rings")}
            className="w-full flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {sec.isCollapsed("rings") ? (
                <ChevronRight className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
              <Disc className="w-3 h-3 text-[#6CC6FF]" />
              <span>Ring System ({selectedBody.rings.length})</span>
            </span>
          </button>
          {!sec.isCollapsed("rings") && (
          <div className="space-y-1.5">
            {selectedBody.rings.map((ring) => {
              const shortRing = ring.name.replace("HIP 88323 ", "");
              const ringHotspots = (selectedBody.ringHotspots ?? []).filter(
                (h) => shortRing.toLowerCase().endsWith(h.ringName.toLowerCase())
              );
              return (
                <div
                  key={ring.name}
                  className="bg-[#090A0D] border border-[#242936] p-2 text-[10px] font-mono-tabular space-y-1"
                >
                  <div className="text-[#E6E8EE] font-medium">{shortRing}</div>
                  <div className="text-[#8B93A7]">
                    {ring.ringType} · {(ring.innerRadiusM / 1000).toFixed(0)} –{" "}
                    {(ring.outerRadiusM / 1000).toFixed(0)} km
                  </div>
                  {ringHotspots.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {ringHotspots.map((h) => (
                        <span
                          key={`${h.ringName}-${h.name}`}
                          className="px-1.5 py-0.5 text-[9px] bg-[#D99B38]/12 border border-[#D99B38]/45 text-[#F5C97B]"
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
        <div className="p-4 border-b border-[#242936] space-y-2">
          <button
            type="button"
            onClick={() => sec.toggle("carriers")}
            className="w-full flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#6CC6FF] cursor-pointer"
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
                className="bg-[#090A0D] border border-[#3B9EFF]/45 p-2.5 text-[11px] font-mono-tabular space-y-1"
              >
                <div className="flex items-center justify-between text-[#EDF2FA] font-semibold">
                  <span>
                    {c.callsign} {c.name ? `// ${c.name}` : ""}
                  </span>
                  <span className="text-[9px] px-1 border border-[#3B9EFF]/40 text-[#6CC6FF]">
                    {c.carrierType === "SquadronCarrier" ? "SQDN" : "FC"}
                  </span>
                </div>
                <div className="text-[10px] text-[#8B93A7]">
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
        <div className="p-4 border-b border-[#242936] space-y-2">
          <button
            type="button"
            onClick={() => sec.toggle("depots")}
            className="w-full flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#D99B38] cursor-pointer"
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
                className="bg-[#090A0D] border border-[#D99B38]/45 p-2.5 text-[11px] font-mono-tabular space-y-1"
              >
                <div className="text-[#EDF2FA] font-semibold">{d.stationName}</div>
                <div className="text-[10px] text-[#8B93A7]">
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
            className="w-full flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#4FB39A] cursor-pointer"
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
                className="bg-[#090A0D] border border-[#4FB39A]/40 p-2.5 text-[11px] font-mono-tabular space-y-1"
              >
                <div className="text-[#EDF2FA] font-semibold">{st.name}</div>
                <div className="text-[10px] text-[#8B93A7]">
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
