import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ChevronDown, ChevronRight, RefreshCw, Search, Warehouse } from "lucide-react";
import { backfillHangar, getHangarSummary, isTauriRuntime } from "../../lib/ipc";
import type { HangarShip, HangarStoredModule, HangarSummary } from "../../lib/types";

type ShipSortKey = "name" | "type" | "location" | "jump" | "cargo" | "rebuy" | "seen";
type ModuleSortKey = "name" | "location" | "engineering" | "seen";
type SortDir = "asc" | "desc";

const EMPTY: HangarSummary = {
  ships: [],
  storedModules: [],
  currentShipId: null,
  backfillDone: false,
};

function shipDisplayName(ship: HangarShip): string {
  const name = ship.shipName?.trim();
  if (name) return name;
  const type = shipTypeLabel(ship);
  return ship.shipIdent ? `${type} [${ship.shipIdent}]` : type;
}

function shipTypeLabel(ship: HangarShip): string {
  return ship.shipTypeLocalised?.trim() || prettifySymbol(ship.shipType);
}

function prettifySymbol(raw: string): string {
  const cleaned = raw.replace(/^\$/, "").replace(/_name;$/i, "").replace(/;/g, "");
  return cleaned
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function moduleLabel(m: HangarStoredModule): string {
  return m.itemLocalised?.trim() || prettifySymbol(m.item);
}

function blueprintLabel(raw?: string | null): string {
  if (!raw) return "";
  return raw.replace(/_/g, " ");
}

function locationLabel(system?: string | null, station?: string | null, marketId?: number | null): string {
  const parts = [station?.trim(), system?.trim()].filter((p): p is string => Boolean(p));
  if (parts.length > 0) return parts.join(", ");
  if (marketId != null) return `Market #${marketId}`;
  return "Unknown";
}

function fmtInt(n?: number | null): string {
  return n == null ? "—" : Math.round(n).toLocaleString();
}

function fmtLy(n?: number | null): string {
  return n == null ? "—" : `${n.toFixed(1)} ly`;
}

function fmtSeen(ts?: string | null): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function cmpText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: "base" });
}

function cmpNum(a?: number | null, b?: number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

function parseMin(raw: string): number | null {
  const n = Number(raw);
  return raw.trim() === "" || !Number.isFinite(n) ? null : n;
}

const STATE_BADGE: Record<string, string> = {
  current: "border-accent/60 text-accent-hi",
  stored: "border-line-strong text-ink-secondary",
  in_transit: "border-status-active/60 text-status-active",
  sold: "border-status-critical/40 text-status-warning",
};

function StateBadge({ state }: { state: string }) {
  const label = state === "current" ? "Active" : state === "in_transit" ? "In transit" : state;
  return (
    <span
      className={`px-1.5 py-0.5 border text-micro uppercase tracking-wider ${STATE_BADGE[state] ?? STATE_BADGE.stored}`}
    >
      {label}
    </span>
  );
}

function SortHeader({
  label,
  active,
  dir,
  onClick,
  align = "left",
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
  align?: "left" | "right";
}) {
  return (
    <th className={`px-2 py-1.5 font-normal ${align === "right" ? "text-right" : "text-left"}`}>
      <button
        type="button"
        onClick={onClick}
        className={`uppercase tracking-wider cursor-pointer hover:text-ink ${active ? "text-accent-hi" : "text-ink-secondary"}`}
      >
        {label}
        {active ? (dir === "asc" ? " ▲" : " ▼") : ""}
      </button>
    </th>
  );
}

/**
 * Plan 43: Hangar pane for Profile (my_profile). Lists every known ship with where it is
 * parked, jump range, cargo and rebuy; expands a ship's last known fitted loadout with
 * engineering and power/priority; lists stored modules by where they are parked.
 * Reads local SQLite only.
 */
export function HangarPanel() {
  const [summary, setSummary] = useState<HangarSummary>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rebuilding, setRebuilding] = useState(false);

  const [shipQuery, setShipQuery] = useState("");
  const [minJump, setMinJump] = useState("");
  const [minCargo, setMinCargo] = useState("");
  const [showSold, setShowSold] = useState(false);
  const [shipSort, setShipSort] = useState<{ key: ShipSortKey; dir: SortDir }>({ key: "name", dir: "asc" });
  const [expandedShipId, setExpandedShipId] = useState<number | null>(null);

  const [moduleQuery, setModuleQuery] = useState("");
  const [engineeredOnly, setEngineeredOnly] = useState(false);
  const [moduleSort, setModuleSort] = useState<{ key: ModuleSortKey; dir: SortDir }>({
    key: "location",
    dir: "asc",
  });

  const load = useCallback(async () => {
    try {
      const next = await getHangarSummary();
      setSummary(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("journal://updated", () => {
      void load();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [load]);

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      await backfillHangar();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRebuilding(false);
    }
  };

  const toggleShipSort = (key: ShipSortKey) =>
    setShipSort((prev) => ({ key, dir: prev.key === key && prev.dir === "asc" ? "desc" : "asc" }));
  const toggleModuleSort = (key: ModuleSortKey) =>
    setModuleSort((prev) => ({ key, dir: prev.key === key && prev.dir === "asc" ? "desc" : "asc" }));

  const ships = useMemo(() => {
    const q = shipQuery.trim().toLowerCase();
    const jump = parseMin(minJump);
    const cargo = parseMin(minCargo);
    const filtered = summary.ships.filter((s) => {
      if (!showSold && s.state === "sold") return false;
      if (jump != null && (s.maxJumpRange ?? -1) < jump) return false;
      if (cargo != null && (s.cargoCapacity ?? -1) < cargo) return false;
      if (!q) return true;
      const hay = [
        s.shipName,
        s.shipIdent,
        s.shipType,
        s.shipTypeLocalised,
        s.locationSystem,
        s.locationStation,
        String(s.shipId),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
    const dir = shipSort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (a.state === "current" && b.state !== "current") return -1;
      if (b.state === "current" && a.state !== "current") return 1;
      let c = 0;
      switch (shipSort.key) {
        case "name":
          c = cmpText(shipDisplayName(a), shipDisplayName(b));
          break;
        case "type":
          c = cmpText(shipTypeLabel(a), shipTypeLabel(b));
          break;
        case "location":
          c = cmpText(
            locationLabel(a.locationSystem, a.locationStation, a.locationMarketId),
            locationLabel(b.locationSystem, b.locationStation, b.locationMarketId)
          );
          break;
        case "jump":
          c = cmpNum(a.maxJumpRange, b.maxJumpRange);
          break;
        case "cargo":
          c = cmpNum(a.cargoCapacity, b.cargoCapacity);
          break;
        case "rebuy":
          c = cmpNum(a.rebuy, b.rebuy);
          break;
        case "seen":
          c = cmpText(a.updatedAt, b.updatedAt);
          break;
      }
      return c * dir || a.shipId - b.shipId;
    });
  }, [summary.ships, shipQuery, minJump, minCargo, showSold, shipSort]);

  const modules = useMemo(() => {
    const q = moduleQuery.trim().toLowerCase();
    const filtered = summary.storedModules.filter((m) => {
      if (engineeredOnly && !m.engineered) return false;
      if (!q) return true;
      const hay = [moduleLabel(m), m.item, m.blueprintName, m.starSystem, m.stationName]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
    const dir = moduleSort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let c = 0;
      switch (moduleSort.key) {
        case "name":
          c = cmpText(moduleLabel(a), moduleLabel(b));
          break;
        case "location":
          c = cmpText(
            locationLabel(a.starSystem, a.stationName, a.marketId),
            locationLabel(b.starSystem, b.stationName, b.marketId)
          );
          break;
        case "engineering":
          c = cmpText(a.blueprintName ?? "", b.blueprintName ?? "") || cmpNum(a.level, b.level);
          break;
        case "seen":
          c = cmpText(a.updatedAt, b.updatedAt);
          break;
      }
      return c * dir || (a.storageSlot ?? 0) - (b.storageSlot ?? 0);
    });
  }, [summary.storedModules, moduleQuery, engineeredOnly, moduleSort]);

  const soldCount = summary.ships.filter((s) => s.state === "sold").length;
  const activeCount = summary.ships.filter((s) => s.state !== "sold").length;
  const inputCls =
    "bg-surface-canvas border border-hairline px-2 py-1 text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent/60";

  return (
    <div className="divide-y divide-hairline font-mono-tabular">
      {/* Ships */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-caption uppercase tracking-wider text-ink">
            <Warehouse className="w-3.5 h-3.5 text-accent-hi" />
            <span>Ships ({ships.length}/{activeCount})</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="px-2 py-1 border border-hairline text-micro uppercase text-ink-secondary hover:text-accent-hi inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={rebuilding}
              onClick={() => void handleRebuild()}
              title="Replay every journal on disk into the hangar tables"
              className="px-2 py-1 border border-hairline text-micro uppercase text-ink-secondary hover:text-accent-hi cursor-pointer disabled:opacity-40"
            >
              {rebuilding ? "Rebuilding..." : "Rebuild from journals"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative inline-flex items-center">
            <Search className="w-3 h-3 absolute left-2 text-ink-tertiary" />
            <input
              value={shipQuery}
              onChange={(e) => setShipQuery(e.target.value)}
              placeholder="Search ship, type, station, system"
              className={`${inputCls} pl-6 w-60`}
            />
          </label>
          <input
            value={minJump}
            onChange={(e) => setMinJump(e.target.value)}
            placeholder="Min jump ly"
            inputMode="decimal"
            className={`${inputCls} w-24`}
          />
          <input
            value={minCargo}
            onChange={(e) => setMinCargo(e.target.value)}
            placeholder="Min cargo t"
            inputMode="numeric"
            className={`${inputCls} w-24`}
          />
          <label className="inline-flex items-center gap-1.5 text-micro uppercase text-ink-secondary cursor-pointer">
            <input type="checkbox" checked={showSold} onChange={(e) => setShowSold(e.target.checked)} />
            <span>Sold ({soldCount})</span>
          </label>
        </div>

        {error && <div className="text-caption text-status-warning">Hangar unavailable: {error}</div>}

        {loading ? (
          <div className="text-caption text-ink-secondary">Loading hangar…</div>
        ) : summary.ships.length === 0 ? (
          <div className="text-caption text-ink-secondary">
            No ships recorded yet. Ships appear after a Loadout or StoredShips journal event, or use Rebuild from journals.
          </div>
        ) : (
          <div className="overflow-x-auto border border-hairline">
            <table className="w-full text-caption">
              <thead className="bg-surface-inset text-micro">
                <tr>
                  <th className="w-6" />
                  <SortHeader label="Ship" active={shipSort.key === "name"} dir={shipSort.dir} onClick={() => toggleShipSort("name")} />
                  <SortHeader label="Type" active={shipSort.key === "type"} dir={shipSort.dir} onClick={() => toggleShipSort("type")} />
                  <th className="px-2 py-1.5 text-left font-normal uppercase tracking-wider text-ink-secondary">ID</th>
                  <SortHeader label="Parked at" active={shipSort.key === "location"} dir={shipSort.dir} onClick={() => toggleShipSort("location")} />
                  <SortHeader label="Jump" active={shipSort.key === "jump"} dir={shipSort.dir} onClick={() => toggleShipSort("jump")} align="right" />
                  <SortHeader label="Cargo" active={shipSort.key === "cargo"} dir={shipSort.dir} onClick={() => toggleShipSort("cargo")} align="right" />
                  <SortHeader label="Rebuy" active={shipSort.key === "rebuy"} dir={shipSort.dir} onClick={() => toggleShipSort("rebuy")} align="right" />
                  <SortHeader label="Last seen" active={shipSort.key === "seen"} dir={shipSort.dir} onClick={() => toggleShipSort("seen")} />
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {ships.map((ship) => {
                  const open = expandedShipId === ship.shipId;
                  return (
                    <ShipRows
                      key={ship.shipId}
                      ship={ship}
                      open={open}
                      onToggle={() => setExpandedShipId(open ? null : ship.shipId)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="text-micro text-ink-tertiary">
          Locations come from the last storage visit, swap or transfer in your journals and can be stale until the next visit. Jump range, cargo and rebuy come from each ship's last Loadout.
        </div>
      </div>

      {/* Stored modules */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-caption uppercase tracking-wider text-ink">
            Stored modules ({modules.length}/{summary.storedModules.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative inline-flex items-center">
              <Search className="w-3 h-3 absolute left-2 text-ink-tertiary" />
              <input
                value={moduleQuery}
                onChange={(e) => setModuleQuery(e.target.value)}
                placeholder="Search module, blueprint, location"
                className={`${inputCls} pl-6 w-60`}
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-micro uppercase text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={engineeredOnly}
                onChange={(e) => setEngineeredOnly(e.target.checked)}
              />
              <span>Engineered only</span>
            </label>
          </div>
        </div>
        {summary.storedModules.length === 0 ? (
          <div className="text-caption text-ink-secondary">No stored modules recorded. Open module storage at a station to snapshot them.</div>
        ) : (
          <div className="overflow-x-auto border border-hairline max-h-[480px] overflow-y-auto">
            <table className="w-full text-caption">
              <thead className="bg-surface-inset text-micro sticky top-0">
                <tr>
                  <SortHeader label="Module" active={moduleSort.key === "name"} dir={moduleSort.dir} onClick={() => toggleModuleSort("name")} />
                  <SortHeader label="Engineering" active={moduleSort.key === "engineering"} dir={moduleSort.dir} onClick={() => toggleModuleSort("engineering")} />
                  <SortHeader label="Parked at" active={moduleSort.key === "location"} dir={moduleSort.dir} onClick={() => toggleModuleSort("location")} />
                  <th className="px-2 py-1.5 text-left font-normal uppercase tracking-wider text-ink-secondary">Status</th>
                  <SortHeader label="Last seen" active={moduleSort.key === "seen"} dir={moduleSort.dir} onClick={() => toggleModuleSort("seen")} />
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {modules.map((m) => (
                  <tr key={m.storageKey} className="hover:bg-surface-hover">
                    <td className="px-2 py-1.5 text-ink">{moduleLabel(m)}</td>
                    <td className="px-2 py-1.5">
                      {m.engineered ? (
                        <span className="px-1.5 py-0.5 border border-accent/50 text-accent-hi text-micro">
                          {blueprintLabel(m.blueprintName)}
                          {m.level != null ? ` G${m.level}` : ""}
                        </span>
                      ) : (
                        <span className="text-ink-tertiary">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-ink">
                      {m.inTransit && !m.starSystem && m.marketId == null
                        ? "In transit"
                        : locationLabel(m.starSystem, m.stationName, m.marketId)}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex gap-1">
                        {m.inTransit && (
                          <span className="px-1.5 py-0.5 border border-status-active/60 text-status-active text-micro uppercase">In transit</span>
                        )}
                        {m.hot && (
                          <span className="px-1.5 py-0.5 border border-status-critical/50 text-status-warning text-micro uppercase">Hot</span>
                        )}
                        {!m.inTransit && !m.hot && <span className="text-ink-tertiary">Stored</span>}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-ink-secondary">{fmtSeen(m.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function ShipRows({ ship, open, onToggle }: { ship: HangarShip; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="hover:bg-surface-hover cursor-pointer" onClick={onToggle}>
        <td className="px-2 py-1.5 text-ink-secondary">
          {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </td>
        <td className="px-2 py-1.5 text-ink">
          <div className="flex items-center gap-2">
            <span>{shipDisplayName(ship)}</span>
            <StateBadge state={ship.state} />
            {ship.engineeredModuleCount > 0 && (
              <span className="text-micro text-accent-hi">{ship.engineeredModuleCount} eng</span>
            )}
          </div>
          {ship.shipIdent && <div className="text-micro text-ink-tertiary">{ship.shipIdent}</div>}
        </td>
        <td className="px-2 py-1.5 text-ink">{shipTypeLabel(ship)}</td>
        <td className="px-2 py-1.5 text-ink-secondary">{ship.shipId}</td>
        <td className="px-2 py-1.5 text-ink">
          {ship.state === "current" ? "With you · " : ""}
          {locationLabel(ship.locationSystem, ship.locationStation, ship.locationMarketId)}
          {ship.state === "in_transit" && ship.transferArrivalAt && (
            <div className="text-micro text-status-active">ETA {fmtSeen(ship.transferArrivalAt)}</div>
          )}
        </td>
        <td className="px-2 py-1.5 text-right text-ink">{fmtLy(ship.maxJumpRange)}</td>
        <td className="px-2 py-1.5 text-right text-ink">
          {ship.cargoCapacity == null ? "—" : `${fmtInt(ship.cargoCapacity)} t`}
        </td>
        <td className="px-2 py-1.5 text-right text-ink">
          {ship.rebuy == null ? "—" : `${fmtInt(ship.rebuy)} CR`}</td>
        <td className="px-2 py-1.5 text-ink-secondary">{fmtSeen(ship.updatedAt)}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={9} className="bg-surface-inset px-4 py-3">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-micro text-ink-secondary mb-2">
              <span>Hull {fmtInt(ship.hullValue)} CR</span>
              <span>Modules {fmtInt(ship.modulesValue)} CR</span>
              <span>Unladen mass {ship.unladenMass == null ? "—" : `${ship.unladenMass.toFixed(1)} t`}</span>
              <span>Loadout {fmtSeen(ship.loadoutAt)}</span>
            </div>
            {ship.modules.length === 0 ? (
              <div className="text-caption text-ink-secondary">
                No fitted loadout recorded for this ship. Loadouts are captured when the ship is flown.
              </div>
            ) : (
              <table className="w-full text-caption">
                <thead className="text-micro uppercase tracking-wider text-ink-secondary">
                  <tr>
                    <th className="px-2 py-1 text-left font-normal">Slot</th>
                    <th className="px-2 py-1 text-left font-normal">Module</th>
                    <th className="px-2 py-1 text-left font-normal">Engineering</th>
                    <th className="px-2 py-1 text-right font-normal">Power</th>
                    <th className="px-2 py-1 text-right font-normal">Priority</th>
                    <th className="px-2 py-1 text-right font-normal">Health</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {ship.modules.map((m, idx) => (
                    <tr key={`${m.slot}-${idx}`} className={m.on === false ? "opacity-60" : ""}>
                      <td className="px-2 py-1 text-ink-secondary">{m.slot}</td>
                      <td className="px-2 py-1 text-ink">
                        {prettifySymbol(m.item)}
                        {m.on === false && <span className="ml-1 text-micro uppercase text-ink-secondary">off</span>}
                      </td>
                      <td className="px-2 py-1">
                        {m.engineered ? (
                          <span className="px-1.5 py-0.5 border border-accent/50 text-accent-hi text-micro">
                            {blueprintLabel(m.blueprintName)}
                            {m.level != null ? ` G${m.level}` : ""}
                            {m.experimentalEffect ? ` · ${m.experimentalEffect}` : ""}
                          </span>
                        ) : (
                          <span className="text-ink-tertiary">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1 text-right text-ink">{m.power == null ? "—" : `${m.power.toFixed(2)} MW`}</td>
                      <td className="px-2 py-1 text-right text-ink">{m.priority == null ? "—" : m.priority + 1}</td>
                      <td className="px-2 py-1 text-right text-ink">
                        {m.health == null ? "—" : `${Math.round(m.health * 100)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
