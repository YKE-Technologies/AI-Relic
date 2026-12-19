import { useEffect, useState } from "react";
import { Search, X, AlertTriangle, ExternalLink } from "lucide-react";
import { classifyCommodity, getCategoryAccent } from "../../lib/commodities/catalog";
import { queryCommoditySources } from "../../lib/ipc";
import type { CommoditySourceResult } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

interface SourcingDrawerProps {
  commodityName: string | null;
  defaultMinSupply: number;
  onClose: () => void;
}

export function SourcingDrawer({
  commodityName,
  defaultMinSupply,
  onClose,
}: SourcingDrawerProps) {
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const profile = useAppStore((s) => s.snapshot?.activeProfile);
  const [minSupply, setMinSupply] = useState(Math.max(100, defaultMinSupply));
  const [padSize, setPadSize] = useState<"L" | "M">(
    profile?.defaultPadSize === "M" ? "M" : "L"
  );
  const [maxLy, setMaxLy] = useState(profile?.defaultSourcingLy ?? 50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<CommoditySourceResult[]>([]);
  const meta = commodityName ? classifyCommodity(commodityName, commodityName) : null;

  useEffect(() => {
    setMinSupply(Math.max(100, defaultMinSupply));
  }, [defaultMinSupply, commodityName]);

  const runLookup = async () => {
    if (!commodityName) return;
    setLoading(true);
    setError(null);
    try {
      const rows = await queryCommoditySources(
        commodityName,
        minSupply,
        padSize,
        maxLy
      );
      setResults(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (commodityName && !localOnlyMode) {
      void runLookup();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commodityName]);

  if (!commodityName) return null;

  return (
    <div className="w-[420px] bg-[#101218] border-l border-[#242936] flex flex-col shrink-0 overflow-hidden">
      <div className="p-3.5 border-b border-[#242936] flex items-center justify-between bg-[#0D0F14]">
        <div>
          <div className="text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#6CC6FF]">
            Read-Only Supply Sourcing (Spansh)
          </div>
          <div className="text-sm font-semibold text-[#EDF2FA] mt-0.5">
            {commodityName}
          </div>
          {meta && (
            <div className="flex items-center gap-1.5 mt-1 text-[10px] font-mono-tabular">
              <span
                className="px-1.5 py-0.5 border border-[#242936] bg-[#101218]"
                style={{ color: getCategoryAccent(meta.category) }}
              >
                {meta.category}
              </span>
              <span className="text-[#8B93A7]">
                {meta.producedBy.join(" · ")}
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-[#8B93A7] hover:text-[#E6E8EE] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Filters */}
      <div className="p-3.5 border-b border-[#242936] space-y-2.5 bg-[#090A0D]/70 font-mono-tabular text-[11px]">
        <div className="grid grid-cols-3 gap-2">
          <label className="space-y-1">
            <span className="text-[9px] uppercase text-[#8B93A7]">Min Stock</span>
            <input
              type="number"
              value={minSupply}
              onChange={(e) => setMinSupply(Math.max(1, Number(e.target.value)))}
              className="w-full bg-[#101218] border border-[#242936] px-2 py-1 text-[#E6E8EE] focus:outline-none focus:border-[#3B9EFF]"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[9px] uppercase text-[#8B93A7]">Pad Size</span>
            <select
              value={padSize}
              onChange={(e) => setPadSize(e.target.value as "L" | "M")}
              className="w-full bg-[#101218] border border-[#242936] px-2 py-1 text-[#E6E8EE] focus:outline-none focus:border-[#3B9EFF]"
            >
              <option value="L">Large (L)</option>
              <option value="M">Medium+ (M/L)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[9px] uppercase text-[#8B93A7]">Max Range</span>
            <input
              type="number"
              value={maxLy}
              onChange={(e) => setMaxLy(Math.max(5, Math.min(250, Number(e.target.value))))}
              className="w-full bg-[#101218] border border-[#242936] px-2 py-1 text-[#E6E8EE] focus:outline-none focus:border-[#3B9EFF]"
            />
          </label>
        </div>

        <button
          type="button"
          disabled={loading || localOnlyMode}
          onClick={() => void runLookup()}
          className="w-full py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
        >
          <Search className="w-3 h-3" />
          <span>{loading ? "Querying Spansh..." : "Query Nearby Supply"}</span>
        </button>

        <div className="text-[9px] text-[#5A6275] flex items-center justify-between">
          <span>ZERO YTEC DATA TRANSMITTED (ONE-WAY READ)</span>
          <span>REF: HIP 88323</span>
        </div>
      </div>

      {/* Results */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {localOnlyMode && (
          <div className="p-3 border border-[#D99B38]/50 bg-[#D99B38]/10 text-[11px] font-mono-tabular text-[#D99B38] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Local-Only Mode is active in Containment settings. Disable it to
              run read-only Spansh market queries.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 border border-[#D93848]/50 bg-[#D93848]/10 text-[11px] font-mono-tabular text-[#FFD4D8]">
            {error}
          </div>
        )}

        {!loading && !error && !localOnlyMode && results.length === 0 && (
          <div className="text-xs font-mono-tabular text-[#8B93A7] py-8 text-center">
            No matching stations found within {maxLy} LY. Increase max range or
            lower minimum stock.
          </div>
        )}

        {results.map((r, idx) => (
          <div
            key={`${r.systemName}-${r.stationName}-${idx}`}
            className="bg-[#090A0D] border border-[#242936] p-2.5 font-mono-tabular space-y-1 hover:border-[#32394B]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#EDF2FA] truncate">
                  {r.stationName}
                </div>
                <div className="text-[10px] text-[#8B93A7] truncate">
                  {r.systemName} · {r.stationType}
                </div>
              </div>
              <span className="px-1.5 py-0.5 text-[9px] border border-[#3B9EFF]/40 text-[#6CC6FF] shrink-0">
                {r.distanceLy.toFixed(1)} LY
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-[#8B93A7] pt-1 border-t border-[#242936]/60">
              <span>
                PAD: <strong className="text-[#E6E8EE]">{r.maxPadSize}</strong> ·{" "}
                {Math.round(r.distanceToArrivalLs).toLocaleString()} LS
              </span>
              <span className="text-[#4FB39A]">
                {r.supply > 0 ? `${r.supply.toLocaleString()} t` : "In stock"}
              </span>
            </div>
            <div className="flex items-center justify-between text-[9px] text-[#5A6275]">
              <span>
                {r.buyPrice > 0
                  ? `${r.buyPrice.toLocaleString()} CR/t`
                  : "Market listed"}
              </span>
              <span className="flex items-center gap-1">
                <ExternalLink className="w-2.5 h-2.5" />
                {r.updatedAt ? r.updatedAt.slice(0, 10) : "recent"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
