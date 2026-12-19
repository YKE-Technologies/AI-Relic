import { Anchor, Filter } from "lucide-react";
import { findBuyable } from "../../lib/construction/dockedMarket";
import { useDockedMarket } from "./DockedMarketContext";

export interface NeededCommodityRef {
  symbol: string;
  name: string;
}

function formatMarketTime(ts: string | null): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Docked-station strip shown across the Construction tab while the pilot is docked. */
export function DockedStationBanner({
  needed,
}: {
  needed: readonly NeededCommodityRef[];
}) {
  const { market, index, usable, buyableOnly, setBuyableOnly } = useDockedMarket();
  if (!market.docked) return null;

  const neededKeys = new Set(needed.map((n) => `${n.symbol}|${n.name}`));
  let availableNeeded = 0;
  for (const key of neededKeys) {
    const [symbol, name] = key.split("|");
    if (usable && findBuyable(index, symbol, name)) availableNeeded += 1;
  }

  const live = market.source === "live";
  const cached = market.source === "cached";
  const when = formatMarketTime(market.marketTimestamp);

  return (
    <div className="px-4 pt-2 shrink-0">
      <div className="max-w-[1480px] mx-auto w-full">
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border font-mono-tabular text-[11px] ${
            live
              ? "border-[#4FB39A]/45 bg-[#4FB39A]/8"
              : "border-[#242936] bg-[#101218]"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Anchor className="w-3.5 h-3.5 text-[#6CC6FF] shrink-0" />
            <span className="text-[9px] uppercase tracking-[0.16em] text-[#8B93A7]">
              Docked
            </span>
            <span className="text-[#EDF2FA] font-semibold truncate">
              {market.stationName ?? "Unknown station"}
            </span>
            {market.systemName && (
              <span className="text-[#8B93A7] truncate">· {market.systemName}</span>
            )}
            {live && (
              <span className="px-1 text-[9px] border border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]">
                LIVE MARKET
              </span>
            )}
            {cached && (
              <span
                className="px-1 text-[9px] border border-[#D99B38]/45 bg-[#D99B38]/10 text-[#F5C97B]"
                title="Market.json on disk is from another station or visit; showing the locally cached snapshot from your last Commodity Market visit here."
              >
                CACHED{when ? ` · ${when}` : ""}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {usable ? (
              <>
                <span className="text-[#8B93A7]">
                  <strong className="text-[#4FB39A] font-semibold">{availableNeeded}</strong>
                  {" of "}
                  {neededKeys.size} needed commodit{neededKeys.size === 1 ? "y" : "ies"} buyable here
                  {" · "}
                  {market.items.length} for sale
                </span>
                {cached && (
                  <span className="text-[10px] text-[#F5C97B]">
                    Open the Commodity Market in-game to refresh
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setBuyableOnly(!buyableOnly)}
                  className={`px-2 py-0.5 border text-[10px] inline-flex items-center gap-1 cursor-pointer ${
                    buyableOnly
                      ? "border-[#4FB39A]/60 bg-[#4FB39A]/20 text-[#4FB39A]"
                      : "border-[#32394B] bg-[#161922] text-[#E6E8EE] hover:border-[#4FB39A]"
                  }`}
                >
                  <Filter className="w-2.5 h-2.5" />
                  <span>Buyable here only</span>
                </button>
              </>
            ) : (
              <span className="text-[10px] text-[#F5C97B]">
                Open the Commodity Market in-game to load what this station sells
                {market.marketFileStation &&
                market.stationName &&
                market.marketFileStation.toLowerCase() !== market.stationName.toLowerCase()
                  ? ` (last market data is from ${market.marketFileStation})`
                  : ""}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
