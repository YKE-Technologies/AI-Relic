import { useMemo, useState } from "react";
import { Building2, ChevronDown, ChevronRight } from "lucide-react";
import type { StationInfo } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

interface Props {
  stations: StationInfo[];
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  collapsible?: boolean;
}

export const ECONOMY_COLORS: Record<string, string> = {
  refinery: "#D99B38",
  industrial: "#E07A3F",
  extraction: "#9A6B4A",
  hightech: "#3B9EFF",
  "high tech": "#3B9EFF",
  military: "#D93848",
  agriculture: "#4FB39A",
  tourism: "#A78BFA",
  colony: "#64748B",
  service: "#6CC6FF",
  terraforming: "#2DD4BF",
};

export const KEY_SERVICE_LABELS: Array<{ match: string; label: string }> = [
  { match: "commodities", label: "Market" },
  { match: "shipyard", label: "Shipyard" },
  { match: "outfitting", label: "Outfitting" },
  { match: "exploration", label: "Cartographics" },
  { match: "socialspace", label: "Concourse" },
  { match: "bartender", label: "Vista / Pioneer" },
  { match: "colonisation", label: "Colonisation" },
  { match: "materialtrader", label: "Material Trader" },
  { match: "techbroker", label: "Tech Broker" },
];

export function economyColor(name: string): string {
  return ECONOMY_COLORS[name.trim().toLowerCase()] ?? "#6CC6FF";
}

export function StationEconomiesPanel({
  stations,
  collapsed = false,
  onToggleCollapse,
  collapsible = true,
}: Props) {
  const activeSystemName = useAppStore(
    (s) => s.snapshot?.systemName ?? "HIP 88323"
  );
  const [filterEconomy, setFilterEconomy] = useState<string>("all");

  const availableEconomies = useMemo(() => {
    const set = new Set<string>();
    for (const st of stations) {
      if (st.primaryEconomy) set.add(st.primaryEconomy);
      for (const ec of st.economies ?? []) {
        set.add(ec.name);
      }
    }
    return [...set].sort();
  }, [stations]);

  const sortedStations = useMemo(() => {
    const filtered =
      filterEconomy === "all"
        ? stations
        : stations.filter((st) => {
            const matchPrimary =
              st.primaryEconomy?.toLowerCase() === filterEconomy.toLowerCase();
            const matchSplit = (st.economies ?? []).some(
              (e) => e.name.toLowerCase() === filterEconomy.toLowerCase()
            );
            return matchPrimary || matchSplit;
          });

    return [...filtered].sort((a, b) => {
      const da = a.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER;
      const db = b.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return a.name.localeCompare(b.name);
    });
  }, [stations, filterEconomy]);

  const isCollapsed = collapsible ? collapsed : false;

  return (
    <section className="bg-surface-panel border border-hairline">
      {collapsible && onToggleCollapse ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          className="w-full px-4 py-2.5 flex items-center justify-between border-b border-hairline hover:bg-surface-elevated/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-ink">
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <Building2 className="w-3.5 h-3.5 text-status-active" />
            <span>
              Live Station Economies &amp; Services ({sortedStations.length}
              {filterEconomy !== "all" ? ` / ${stations.length}` : ""})
            </span>
          </div>
          <span className="text-micro font-mono-tabular text-ink-secondary">
            Live station economies captured on Docked / Location
          </span>
        </button>
      ) : (
        <div className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-hairline">
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-ink">
            <Building2 className="w-3.5 h-3.5 text-status-active" />
            <span>
              Live Station Economies &amp; Services ({sortedStations.length}
              {filterEconomy !== "all" ? ` / ${stations.length}` : ""})
            </span>
          </div>
          <span className="text-micro font-mono-tabular text-ink-secondary">
            Live station economies captured on Docked / Location
          </span>
        </div>
      )}

      {!isCollapsed && (
        <div className="p-3.5 space-y-3">
          {/* Quick Economy Filter Strip */}
          {availableEconomies.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro">
              <button
                type="button"
                onClick={() => setFilterEconomy("all")}
                className={`px-2 py-0.5 uppercase border cursor-pointer ${
                  filterEconomy === "all"
                    ? "border-accent/60 bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                All ({stations.length})
              </button>
              {availableEconomies.map((ec) => (
                <button
                  key={ec}
                  type="button"
                  onClick={() => setFilterEconomy(ec)}
                  className={`px-2 py-0.5 uppercase border inline-flex items-center gap-1.5 cursor-pointer ${
                    filterEconomy === ec
                      ? "border-accent/60 bg-accent/15 text-ink"
                      : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: economyColor(ec) }}
                  />
                  <span>{ec}</span>
                </button>
              ))}
            </div>
          )}

          {sortedStations.length === 0 ? (
            <div className="bg-surface-canvas border border-hairline p-4 text-xs text-ink-secondary">
              No permanent stations recorded in {activeSystemName} yet. Dock at any station or
              planetary port to capture its live economy split and services.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {sortedStations.map((st) => {
                const economies = st.economies ?? [];
                const totalProp = economies.reduce((acc, e) => acc + e.proportion, 0);
                const svcSet = new Set(
                  (st.services ?? []).map((s) => s.trim().toLowerCase())
                );
                const highlightedServices = KEY_SERVICE_LABELS.filter((k) =>
                  svcSet.has(k.match)
                );

                return (
                  <div
                    key={st.marketId}
                    className="bg-surface-canvas border border-hairline p-3 space-y-2.5 font-mono-tabular"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">
                          {st.name}
                        </div>
                        <div className="text-micro text-ink-secondary truncate">
                          {st.stationType}
                          {st.controllingFaction ? ` · ${st.controllingFaction}` : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0 flex flex-col items-end gap-1">
                        {st.distanceToArrivalLs != null && (
                          <span className="text-micro text-ink">
                            {Math.round(st.distanceToArrivalLs).toLocaleString()} LS
                          </span>
                        )}
                        {st.landingPads && (
                          <div className="flex items-center gap-1 text-micro">
                            <span
                              className={`px-1 border ${
                                st.landingPads.large > 0
                                  ? "border-status-complete/45 text-status-complete bg-status-complete/10"
                                  : "border-hairline text-ink-tertiary"
                              }`}
                            >
                              L:{st.landingPads.large}
                            </span>
                            <span className="px-1 border border-hairline text-ink-secondary">
                              M:{st.landingPads.medium}
                            </span>
                            <span className="px-1 border border-hairline text-ink-tertiary">
                              S:{st.landingPads.small}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Proportional StationEconomies stacked bar */}
                    {economies.length > 0 && totalProp > 0 ? (
                      <div className="space-y-1.5">
                        <div className="w-full h-2.5 bg-surface-elevated flex overflow-hidden border border-hairline/80">
                          {economies.map((ec) => (
                            <div
                              key={ec.name}
                              style={{
                                width: `${(ec.proportion / totalProp) * 100}%`,
                                backgroundColor: economyColor(ec.name),
                              }}
                              className="border-r border-hairline/70 last:border-r-0"
                              title={`${ec.name}: ${(ec.proportion * 100).toFixed(0)}%`}
                            />
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {economies.map((ec) => (
                            <span
                              key={ec.name}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-micro bg-surface-elevated border border-hairline text-ink"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: economyColor(ec.name) }}
                              />
                              {ec.name} {(ec.proportion * 100).toFixed(0)}%
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-micro">
                        <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 border border-hairline bg-surface-elevated text-ink">
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{
                              backgroundColor: economyColor(
                                st.primaryEconomy ?? "Colony"
                              ),
                            }}
                          />
                          {st.primaryEconomy ?? "Economy Unknown"}
                        </span>
                        <span className="text-micro text-ink-tertiary">
                          Dock to capture exact split
                        </span>
                      </div>
                    )}

                    {/* Highlighted services */}
                    {highlightedServices.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {highlightedServices.map((svc) => (
                          <span
                            key={svc.match}
                            className="px-1.5 py-0.5 text-micro border border-accent/35 bg-accent/10 text-accent-hi"
                          >
                            {svc.label}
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
    </section>
  );
}
