/**
 * Estimates remaining hauling trips (landings) for an individual construction
 * depot relative to the active ship's cargo capacity.
 */

export interface DepotTripEstimate {
  rawTrips: number;
  netTrips: number;
  capacity: number;
}

export function estimateDepotTrips(
  remainingTons: number,
  netDeficitTons: number,
  shipCapacity: number
): DepotTripEstimate {
  const cap = Number.isFinite(shipCapacity) && shipCapacity > 0 ? Math.floor(shipCapacity) : 1;
  const rem = Math.max(0, Math.floor(remainingTons));
  const def = Math.max(0, Math.floor(netDeficitTons));
  return {
    rawTrips: rem === 0 ? 0 : Math.ceil(rem / cap),
    netTrips: def === 0 ? 0 : Math.ceil(def / cap),
    capacity: cap,
  };
}

export function formatDepotTripsBadge(est: DepotTripEstimate): string {
  if (est.rawTrips === 0) return "0 landings";
  const noun = est.rawTrips === 1 ? "landing" : "landings";
  if (est.netTrips > 0 && est.netTrips < est.rawTrips) {
    return `~${est.netTrips} net / ${est.rawTrips} ${noun} @ ${est.capacity}t`;
  }
  if (est.netTrips === 0 && est.rawTrips > 0) {
    return `~${est.rawTrips} ${noun} (carrier-covered) @ ${est.capacity}t`;
  }
  return `~${est.rawTrips} ${noun} @ ${est.capacity}t`;
}
