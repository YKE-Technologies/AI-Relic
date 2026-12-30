import type { NavSection, SystemSnapshot } from "../types";

export type AppEventCategory =
  | "construction"
  | "combat"
  | "carrier"
  | "trade"
  | "bgs"
  | "system";

export type AppEventType =
  | "construction_started"
  | "construction_completed"
  | "construction_milestone"
  | "conflict_detected"
  | "bgs_state_changed"
  | "carrier_moved"
  | "trade_opportunity"
  | "system_info";

export type AppEventSeverity = "info" | "success" | "warning" | "critical";

export interface AppNotificationEvent {
  id: string;
  type: AppEventType;
  category: AppEventCategory;
  severity: AppEventSeverity;
  title: string;
  detail: string;
  actionView?: NavSection;
  actionBodyId?: number | null;
  dedupeKey: string;
  createdAtMs: number;
  durationMs: number;
  /** Reserved cue identifier for the v1.1 Audio Engine */
  soundCue: AppEventType;
}

export interface EventCategoryMeta {
  category: AppEventCategory;
  label: string;
  description: string;
}

export const APP_EVENT_CATEGORIES: EventCategoryMeta[] = [
  {
    category: "construction",
    label: "Constructions",
    description: "New depots, completions, and progress milestones",
  },
  {
    category: "combat",
    label: "Combat & War",
    description: "Detected Wars, Civil Wars, Elections, and CZ opportunities",
  },
  {
    category: "carrier",
    label: "Fleet Carriers",
    description: "Carrier jumps into/out of the active system and body relocations",
  },
  {
    category: "trade",
    label: "Trade & Hauling",
    description: "Docked cargo matches and active depot supply alerts",
  },
  {
    category: "bgs",
    label: "BGS States",
    description: "Controlling faction state transitions",
  },
  {
    category: "system",
    label: "System",
    description: "Sync notices, UI snapshots, and local tool feedback",
  },
];

let seqCounter = 0;

export function createNotificationEvent(
  input: Omit<AppNotificationEvent, "id" | "createdAtMs" | "soundCue"> & {
    createdAtMs?: number;
  }
): AppNotificationEvent {
  const now = input.createdAtMs ?? Date.now();
  seqCounter += 1;
  return {
    ...input,
    id: `evt-${now}-${seqCounter}`,
    createdAtMs: now,
    soundCue: input.type,
  };
}

function conflictKey(f1: string, f2: string): string {
  return [f1.toLowerCase(), f2.toLowerCase()].sort().join("::");
}

function shortBodyName(snap: SystemSnapshot, bodyId: number | null): string {
  const sysName = snap.systemName || "HIP 88323";
  if (bodyId == null) return sysName;
  const b = snap.bodies.find((x) => x.bodyId === bodyId);
  if (!b) return `Body #${bodyId}`;
  const escaped = sysName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return b.name.replace(new RegExp(`^${escaped}\\s*`, "i"), "").trim() || b.name;
}

/**
 * Pure snapshot diff detector.
 * Returns zero events on initial boot (`prev === null`) or when switching between
 * different managed star systems so cross-system transitions never fire false alerts.
 */
export function diffSnapshotsForEvents(
  prev: SystemSnapshot | null,
  next: SystemSnapshot,
  nowMs: number = Date.now()
): AppNotificationEvent[] {
  if (!prev) return [];
  if (prev.systemAddress !== next.systemAddress) return [];
  const activeSysName = next.systemName || "HIP 88323";
  const activeSysUpper = activeSysName.toUpperCase();
  const events: AppNotificationEvent[] = [];

  // 1. Construction Depots: new, completed, and 50%/90% milestones
  const prevDepots = new Map(prev.depots.map((d) => [d.marketId, d]));
  for (const d of next.depots) {
    const old = prevDepots.get(d.marketId);
    if (!old) {
      if (!d.complete && !d.failed) {
        events.push(
          createNotificationEvent({
            type: "construction_started",
            category: "construction",
            severity: "info",
            title: "New Construction Depot",
            detail: `${d.stationName} (${shortBodyName(next, d.bodyId)}) is now active.`,
            actionView: "construction",
            actionBodyId: d.bodyId,
            dedupeKey: `depot:new:${d.marketId}`,
            durationMs: 7000,
            createdAtMs: nowMs,
          })
        );
      }
      continue;
    }

    if (!old.complete && d.complete) {
      events.push(
        createNotificationEvent({
          type: "construction_completed",
          category: "construction",
          severity: "success",
          title: "Construction Completed",
          detail: `${d.stationName} (${shortBodyName(next, d.bodyId)}) reached 100%.`,
          actionView: "construction",
          actionBodyId: d.bodyId,
          dedupeKey: `depot:done:${d.marketId}`,
          durationMs: 8500,
          createdAtMs: nowMs,
        })
      );
    } else if (!d.complete && !d.failed) {
      if (old.progress < 0.9 && d.progress >= 0.9) {
        events.push(
          createNotificationEvent({
            type: "construction_milestone",
            category: "construction",
            severity: "success",
            title: "Depot 90% Complete",
            detail: `${d.stationName} is in final haul (${Math.round(d.progress * 100)}%).`,
            actionView: "construction",
            actionBodyId: d.bodyId,
            dedupeKey: `depot:m90:${d.marketId}`,
            durationMs: 6500,
            createdAtMs: nowMs,
          })
        );
      } else if (old.progress < 0.5 && d.progress >= 0.5) {
        events.push(
          createNotificationEvent({
            type: "construction_milestone",
            category: "construction",
            severity: "info",
            title: "Depot Halfway Complete",
            detail: `${d.stationName} crossed 50% (${Math.round(d.progress * 100)}%).`,
            actionView: "construction",
            actionBodyId: d.bodyId,
            dedupeKey: `depot:m50:${d.marketId}`,
            durationMs: 6000,
            createdAtMs: nowMs,
          })
        );
      }
    }
  }

  // 2. Combat & Conflicts: newly detected Wars / Civil Wars / Elections
  const prevConflicts = new Set(
    (prev.systemBgs?.conflicts ?? []).map((c) =>
      conflictKey(c.faction1.name, c.faction2.name)
    )
  );
  for (const c of next.systemBgs?.conflicts ?? []) {
    const key = conflictKey(c.faction1.name, c.faction2.name);
    if (!prevConflicts.has(key)) {
      const isWar = c.warType.toLowerCase().includes("war");
      events.push(
        createNotificationEvent({
          type: "conflict_detected",
          category: "combat",
          severity: isWar ? "critical" : "warning",
          title: isWar ? "Combat Opportunity Detected" : "System Election Detected",
          detail: `${c.warType}: ${c.faction1.name} vs ${c.faction2.name}.`,
          actionView: "factions",
          dedupeKey: `conflict:${key}:${c.warType.toLowerCase()}`,
          durationMs: 9500,
          createdAtMs: nowMs,
        })
      );
    }
  }

  // 3. Controlling Faction BGS State transitions
  const prevCtrlName = prev.systemBgs?.controllingFaction;
  const nextCtrlName = next.systemBgs?.controllingFaction;
  if (prevCtrlName && nextCtrlName && prevCtrlName === nextCtrlName) {
    const prevCtrl = prev.systemBgs?.factions.find(
      (f) => f.name === prevCtrlName
    );
    const nextCtrl = next.systemBgs?.factions.find(
      (f) => f.name === nextCtrlName
    );
    if (prevCtrl && nextCtrl) {
      const prevStates = new Set(
        prevCtrl.activeStates.map((s) => s.toLowerCase())
      );
      for (const st of nextCtrl.activeStates) {
        if (!prevStates.has(st.toLowerCase())) {
          events.push(
            createNotificationEvent({
              type: "bgs_state_changed",
              category: "bgs",
              severity:
                /war|lockdown|bust|famine|outbreak|pirate/i.test(st)
                  ? "warning"
                  : "info",
              title: `BGS State: ${st}`,
              detail: `${nextCtrlName} entered ${st} in ${activeSysName}.`,
              actionView: "factions",
              dedupeKey: `bgs:state:${nextCtrlName}:${st.toLowerCase()}`,
              durationMs: 7500,
              createdAtMs: nowMs,
            })
          );
        }
      }
    }
  }

  // 4. Fleet Carrier Movements (system jump or parked body change)
  const prevCarriers = new Map(prev.carriers.map((c) => [c.marketId, c]));
  for (const c of next.carriers) {
    const old = prevCarriers.get(c.marketId);
    if (!old) continue;
    const oldSys = (old.currentSystem ?? "").trim();
    const newSys = (c.currentSystem ?? "").trim();
    const label = c.name ? `${c.name} [${c.callsign}]` : c.callsign;
    if (oldSys && newSys && oldSys.toUpperCase() !== newSys.toUpperCase()) {
      const arrivedActive = newSys.toUpperCase() === activeSysUpper;
      events.push(
        createNotificationEvent({
          type: "carrier_moved",
          category: "carrier",
          severity: arrivedActive ? "success" : "info",
          title: arrivedActive ? `Carrier Arrived in ${activeSysName}` : "Carrier Departed",
          detail: `${label} jumped ${oldSys} -> ${newSys}.`,
          actionView: "carriers",
          actionBodyId: c.parkedBodyId,
          dedupeKey: `carrier:sys:${c.marketId}:${newSys.toUpperCase()}`,
          durationMs: 7500,
          createdAtMs: nowMs,
        })
      );
    } else if (
      old.parkedBodyId !== c.parkedBodyId &&
      c.parkedBodyId != null &&
      newSys.toUpperCase() === activeSysUpper
    ) {
      events.push(
        createNotificationEvent({
          type: "carrier_moved",
          category: "carrier",
          severity: "info",
          title: "Carrier Relocated",
          detail: `${label} parked at ${shortBodyName(next, c.parkedBodyId)}.`,
          actionView: "carriers",
          actionBodyId: c.parkedBodyId,
          dedupeKey: `carrier:body:${c.marketId}:${c.parkedBodyId}`,
          durationMs: 6500,
          createdAtMs: nowMs,
        })
      );
    }
  }

  // 5. Trade / Hauling Match on Dock
  if (!prev.pilot.docked && next.pilot.docked && next.pilot.cargo.length > 0) {
    const activeDepots = next.depots.filter((d) => !d.complete && !d.failed);
    const neededSymbols = new Set<string>();
    for (const d of activeDepots) {
      for (const r of d.resources) {
        if (r.required > r.provided) {
          neededSymbols.add(r.symbol.toLowerCase());
        }
      }
    }
    const matchingTons = next.pilot.cargo
      .filter((c) => neededSymbols.has(c.symbol.toLowerCase()))
      .reduce((acc, c) => acc + c.count, 0);
    if (matchingTons > 0) {
      events.push(
        createNotificationEvent({
          type: "trade_opportunity",
          category: "trade",
          severity: "success",
          title: "Depot Cargo Ready",
          detail: `Docked at ${next.pilot.dockedStation ?? "station"} with ${matchingTons.toLocaleString()} t needed by active ${activeSysName} depots.`,
          actionView: "construction",
          dedupeKey: `trade:dock:${next.pilot.dockedMarketId ?? "s"}:${matchingTons}`,
          durationMs: 6500,
          createdAtMs: nowMs,
        })
      );
    }
  }

  return events;
}
