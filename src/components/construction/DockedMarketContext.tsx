import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ShoppingCart } from "lucide-react";
import { getDockedStationMarket } from "../../lib/ipc";
import {
  buildBuyableIndex,
  findBuyable,
  hasUsableMarket,
  UNDOCKED_MARKET,
  type DockedStationMarket,
  type MarketCommodity,
} from "../../lib/construction/dockedMarket";

interface DockedMarketContextValue {
  market: DockedStationMarket;
  index: ReadonlyMap<string, MarketCommodity>;
  usable: boolean;
  buyableOnly: boolean;
  setBuyableOnly: (v: boolean) => void;
}

const EMPTY_INDEX: ReadonlyMap<string, MarketCommodity> = new Map();

const DockedMarketContext = createContext<DockedMarketContextValue>({
  market: UNDOCKED_MARKET,
  index: EMPTY_INDEX,
  usable: false,
  buyableOnly: false,
  setBuyableOnly: () => {},
});

/**
 * Loads the docked-station market from the backend and reloads whenever the system
 * snapshot changes (the snapshot is refreshed on every journal / Market.json /
 * Cargo.json watcher event), so docking, undocking and market updates flow through live.
 */
export function DockedMarketProvider({
  refreshKey,
  children,
}: {
  refreshKey: unknown;
  children: ReactNode;
}) {
  const [market, setMarket] = useState<DockedStationMarket>(UNDOCKED_MARKET);
  const [buyableOnly, setBuyableOnly] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getDockedStationMarket()
      .then((m) => {
        if (!cancelled) setMarket(m);
      })
      .catch(() => {
        if (!cancelled) setMarket(UNDOCKED_MARKET);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const usable = hasUsableMarket(market);
  const index = useMemo(
    () => (usable ? buildBuyableIndex(market.items) : EMPTY_INDEX),
    [usable, market.items]
  );

  useEffect(() => {
    if (!usable && buyableOnly) setBuyableOnly(false);
  }, [usable, buyableOnly]);

  const value = useMemo(
    () => ({ market, index, usable, buyableOnly, setBuyableOnly }),
    [market, index, usable, buyableOnly]
  );

  return (
    <DockedMarketContext.Provider value={value}>
      {children}
    </DockedMarketContext.Provider>
  );
}

export function useDockedMarket(): DockedMarketContextValue {
  return useContext(DockedMarketContext);
}

/** Buyable entry for a needed commodity at the docked station, if any. */
export function useBuyableHere(
  symbol: string,
  name?: string
): MarketCommodity | undefined {
  const { index, usable } = useDockedMarket();
  if (!usable) return undefined;
  return findBuyable(index, symbol, name);
}

/** True when the row should be hidden by the "Buyable here only" filter. */
export function useHiddenByBuyableFilter(symbol: string, name?: string): boolean {
  const { index, usable, buyableOnly } = useDockedMarket();
  if (!usable || !buyableOnly) return false;
  return !findBuyable(index, symbol, name);
}

export function buyHereRowClass(buyable: MarketCommodity | undefined): string {
  return buyable
    ? "bg-status-complete/10 border-l-2 border-l-status-complete hover:bg-status-complete/15"
    : "hover:bg-surface-elevated/45";
}

/** Inline badge: `BUY HERE · 12,450t @ 4,200 cr` (tagged CACHED when from a previous visit). */
export function BuyHereBadge({ symbol, name }: { symbol: string; name?: string }) {
  const { market } = useDockedMarket();
  const buyable = useBuyableHere(symbol, name);
  if (!buyable) return null;
  const cached = market.source === "cached";
  return (
    <span
      title={`Available to buy at ${market.stationName ?? "docked station"}${
        cached ? " (cached from your last Commodity Market visit)" : " (live Market.json)"
      }`}
      className={`ml-1.5 inline-flex items-center gap-1 px-1 text-micro font-mono-tabular whitespace-nowrap border align-middle ${
        cached
          ? "border-status-active/45 bg-status-active/10 text-status-active"
          : "border-status-complete/50 bg-status-complete/15 text-status-complete"
      }`}
    >
      <ShoppingCart className="w-2.5 h-2.5" />
      <span>
        BUY HERE{cached ? " (CACHED)" : ""} · {buyable.stock.toLocaleString()}t
        {buyable.buyPrice > 0 ? ` @ ${buyable.buyPrice.toLocaleString()} cr` : ""}
      </span>
    </span>
  );
}
