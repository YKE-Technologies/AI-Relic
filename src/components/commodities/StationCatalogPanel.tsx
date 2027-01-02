import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { RefreshCw, Search } from "lucide-react";
import {
  refreshStationCatalog,
  searchStationModules,
  searchStationShips,
} from "../../lib/ipc";
import { formatModuleName, formatShipName } from "../../lib/elite/nameNormalizer";
import type { StationModuleHit, StationShipHit } from "../../lib/types";

type CatalogKind = "modules" | "ships";

interface CatalogRow {
  key: string;
  label: string;
  symbol: string;
  stationName?: string | null;
  starSystem?: string | null;
  price: number;
  snapshotAt?: string | null;
  ageDays?: number | null;
  stale: boolean;
}

function moduleRow(h: StationModuleHit): CatalogRow {
  return {
    key: "m:" + h.marketId + ":" + h.symbol,
    label: formatModuleName(h.symbol, h.label),
    symbol: h.symbol,
    stationName: h.stationName,
    starSystem: h.starSystem,
    price: h.buyPrice,
    snapshotAt: h.snapshotAt,
    ageDays: h.ageDays,
    stale: h.stale,
  };
}

function shipRow(h: StationShipHit): CatalogRow {
  return {
    key: "s:" + h.marketId + ":" + h.symbol,
    label: formatShipName(h.symbol, h.label),
    symbol: h.symbol,
    stationName: h.stationName,
    starSystem: h.starSystem,
    price: h.shipPrice,
    snapshotAt: h.snapshotAt,
    ageDays: h.ageDays,
    stale: h.stale,
  };
}

function formatAge(days?: number | null): string {
  if (days == null) return "unknown age";
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  return days + " days ago";
}

function formatWhen(ts?: string | null): string {
  if (!ts) return "--";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const INPUT_CLASS =
  "bg-surface-canvas border border-hairline px-2 py-1 text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent/60";

/**
 * Plan 48: searchable Modules / Ships catalogue built only from Outfitting.json and
 * Shipyard.json snapshots cached for stations the commander has visited. Local only.
 */
export function StationCatalogPanel({ kind }: { kind: CatalogKind }) {
  const [query, setQuery] = useState("");
  const [station, setStation] = useState("");
  const [system, setSystem] = useState("");
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [stationsCached, setStationsCached] = useState(0);
  const [totalMatches, setTotalMatches] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const filter = { query, station, system };
      if (kind === "modules") {
        const res = await searchStationModules(filter);
        setRows(res.results.map(moduleRow));
        setStationsCached(res.stationsCached);
        setTotalMatches(res.totalMatches);
        setTruncated(res.truncated);
      } else {
        const res = await searchStationShips(filter);
        setRows(res.results.map(shipRow));
        setStationsCached(res.stationsCached);
        setTotalMatches(res.totalMatches);
        setTruncated(res.truncated);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [kind, query, station, system]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 180);
    return () => window.clearTimeout(t);
  }, [load, reloadTick]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen("journal://updated", () => setReloadTick((n) => n + 1))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  const onRefresh = async () => {
    try {
      await refreshStationCatalog();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setReloadTick((n) => n + 1);
  };

  const noun = kind === "modules" ? "module" : "ship";
  const file = kind === "modules" ? "Outfitting.json" : "Shipyard.json";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2 border border-hairline bg-surface-panel/80 px-3 py-2.5">
        <label className="flex flex-col gap-1 text-micro font-mono-tabular uppercase tracking-wider text-ink-secondary">
          <span>{kind === "modules" ? "Module" : "Ship"}</span>
          <span className="relative">
            <Search className="pointer-events-none absolute left-2 top-1.5 w-3 h-3 text-ink-tertiary" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={kind === "modules" ? "e.g. cargo rack, pulse laser" : "e.g. panther, python"}
              className={INPUT_CLASS + " pl-6 w-56"}
            />
          </span>
        </label>
        <label className="flex flex-col gap-1 text-micro font-mono-tabular uppercase tracking-wider text-ink-secondary">
          <span>Station</span>
          <input
            value={station}
            onChange={(e) => setStation(e.target.value)}
            placeholder="Any station"
            className={INPUT_CLASS + " w-40"}
          />
        </label>
        <label className="flex flex-col gap-1 text-micro font-mono-tabular uppercase tracking-wider text-ink-secondary">
          <span>System</span>
          <input
            value={system}
            onChange={(e) => setSystem(e.target.value)}
            placeholder="Any system"
            className={INPUT_CLASS + " w-40"}
          />
        </label>
        <div className="ml-auto flex items-center gap-2">
          <span className="font-mono-tabular text-micro text-ink-secondary">
            {stationsCached} station{stationsCached === 1 ? "" : "s"} cached · {totalMatches} match
            {totalMatches === 1 ? "" : "es"}
            {truncated ? " (showing first 2,000)" : ""}
          </span>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1 border border-accent/60 bg-accent/15 px-2 py-1 font-mono-tabular text-micro uppercase tracking-wider text-accent-hi hover:bg-accent/25 cursor-pointer"
          >
            <RefreshCw className={"w-3 h-3 " + (loading ? "animate-spin" : "")} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p className="border border-status-warning/45 bg-status-warning/10 px-3 py-2 text-xs text-status-warning">{error}</p>
      )}

      {rows.length === 0 ? (
        <div className="border border-hairline bg-surface-canvas px-4 py-6 text-xs text-ink-secondary">
          {stationsCached === 0 ? (
            <>
              <p className="text-ink">No {noun} snapshots cached yet.</p>
              <p className="mt-1">
                Open the {kind === "modules" ? "Outfitting" : "Shipyard"} screen at a station in game and
                YKE Network caches that station's {file}. The catalogue only covers stations you have
                visited since this feature was installed: the game keeps just the last station's file,
                and older journals do not contain these lists, so history starts at first run.
              </p>
            </>
          ) : (
            <p>No {noun} matches for this search across {stationsCached} cached station{stationsCached === 1 ? "" : "s"}.</p>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto border border-hairline">
          <table className="w-full text-xs">
            <thead className="bg-surface-panel text-micro font-mono-tabular uppercase tracking-wider text-ink-secondary">
              <tr>
                <th className="px-3 py-1.5 text-left">{kind === "modules" ? "Module" : "Ship"}</th>
                <th className="px-3 py-1.5 text-left">Station</th>
                <th className="px-3 py-1.5 text-left">System</th>
                <th className="px-3 py-1.5 text-right">Price</th>
                <th className="px-3 py-1.5 text-left">Snapshot</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-hairline hover:bg-surface-elevated/45">
                  <td className="px-3 py-1.5 text-ink" title={r.symbol}>
                    {r.label}
                  </td>
                  <td className="px-3 py-1.5 text-ink">{r.stationName ?? "--"}</td>
                  <td className="px-3 py-1.5 text-ink-secondary">{r.starSystem ?? "--"}</td>
                  <td className="px-3 py-1.5 text-right font-mono-tabular text-ink">
                    {r.price > 0 ? r.price.toLocaleString() + " cr" : "free"}
                  </td>
                  <td className="px-3 py-1.5 font-mono-tabular text-micro" title={formatWhen(r.snapshotAt)}>
                    <span className={r.stale ? "text-status-active" : "text-ink-secondary"}>
                      {formatAge(r.ageDays)}
                      {r.stale ? " · stale (>30d)" : ""}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
