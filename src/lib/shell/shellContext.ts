/**
 * Plan 35 M35.2 — shell-wide, read-only context bridge for Nadir.
 *
 * The shell publishes a typed ShellContext; Nadir only reads it. Domain views
 * report their selection through reportShellSelection (write side owned by the
 * shell). Flight / cargo state comes from Plan 31's deriveFlightStatus, the
 * single source of truth — no duplicate derivation here.
 */
import { getAppContextSnapshot } from "../telemetry/appContext";
import { deriveFlightStatus, type FlightStatusView } from "../telemetry/flightStatus";
import { useAppStore } from "../../store/appStore";
import type { DataLayer, NavSection } from "../types";

export type ShellEntityKind = "body" | "depot" | "hauling_row" | "brief";

export interface ShellEntityRef {
  kind: ShellEntityKind;
  id: string;
  displayName: string;
}

export interface ShellSelection {
  selectedDepot: ShellEntityRef | null;
  selectedHaulingRow: ShellEntityRef | null;
}

export interface ShellContext {
  capturedAtUtc: string;
  activeView: NavSection;
  activeSubTab: string | null;
  activeLayer: DataLayer;
  selectedSystem: { address: number | null; name: string | null };
  selectedBody: { bodyId: number; name: string } | null;
  selectedDepot: ShellEntityRef | null;
  selectedHaulingRow: ShellEntityRef | null;
  flight: {
    stateKind: FlightStatusView["stateKind"];
    modeLabel: string;
    system: string | null;
    body: string | null;
    docked: boolean;
    destination: string | null;
    cargoTons: number;
    cargoCapacity: number;
    depotMatchTons: number;
  };
}

let selection: ShellSelection = { selectedDepot: null, selectedHaulingRow: null };
const selectionListeners = new Set<() => void>();

/** Shell-side write: domain views report the depot / hauling row they are focused on. */
export function reportShellSelection(patch: Partial<ShellSelection>): void {
  selection = { ...selection, ...patch };
  for (const fn of selectionListeners) fn();
}

export function getShellSelection(): ShellSelection {
  return selection;
}

export function subscribeShellSelection(fn: () => void): () => void {
  selectionListeners.add(fn);
  return () => {
    selectionListeners.delete(fn);
  };
}

/** Builds a read-only snapshot of the shell context (frozen so Nadir cannot mutate it). */
export function getShellContext(): Readonly<ShellContext> {
  const s = useAppStore.getState();
  const app = getAppContextSnapshot();
  const snap = s.snapshot;
  const status = deriveFlightStatus(
    snap?.pilot ?? null,
    s.liveTelemetry?.selfAnchor ?? null,
    snap?.activeProfile ?? null,
    snap?.depots,
    { privacyMode: s.liveTelemetry?.privacyMode ?? null, systemName: snap?.systemName ?? null }
  );
  const bodyId = app.navigation.selectedBodyId;
  const ctx: ShellContext = {
    capturedAtUtc: app.capturedAtUtc,
    activeView: app.navigation.activeView,
    activeSubTab: app.navigation.activeSubTab,
    activeLayer: app.navigation.activeLayer,
    selectedSystem: {
      address: snap?.systemAddress ?? null,
      name: snap?.systemName ?? null,
    },
    selectedBody:
      bodyId != null && app.navigation.selectedBodyName
        ? { bodyId, name: app.navigation.selectedBodyName }
        : null,
    selectedDepot: selection.selectedDepot,
    selectedHaulingRow: selection.selectedHaulingRow,
    flight: {
      stateKind: status.stateKind,
      modeLabel: status.modeLabel,
      system: status.system,
      body: status.body,
      docked: status.docked,
      destination: status.destination,
      cargoTons: status.cargoTons,
      cargoCapacity: status.cargoCapacity,
      depotMatchTons: status.depotMatchTons,
    },
  };
  return Object.freeze(ctx);
}

/** Compact prompt block describing the shell context (and optional handoff record). */
export function formatShellContextForNadir(
  ctx: Readonly<ShellContext> = getShellContext(),
  handoff?: ShellEntityRef | null
): string {
  const parts = [
    `View=${ctx.activeView}${ctx.activeSubTab ? `/${ctx.activeSubTab}` : ""}`,
    `Layer=${ctx.activeLayer}`,
    `System=${ctx.selectedSystem.name ?? "unknown"}`,
    ctx.selectedBody ? `SelectedBody=${ctx.selectedBody.name} (#${ctx.selectedBody.bodyId})` : "SelectedBody=none",
    ctx.selectedDepot ? `SelectedDepot=${ctx.selectedDepot.displayName}` : null,
    ctx.selectedHaulingRow ? `HaulingRow=${ctx.selectedHaulingRow.displayName}` : null,
    `Flight=${ctx.flight.modeLabel}`,
    ctx.flight.destination ? `Destination=${ctx.flight.destination}` : null,
    `Hold=${ctx.flight.cargoTons}/${ctx.flight.cargoCapacity}t`,
    ctx.flight.depotMatchTons > 0 ? `DepotMatch=${ctx.flight.depotMatchTons}t` : null,
  ].filter(Boolean);
  const seed = handoff
    ? ` | Handoff=${handoff.kind}:${handoff.displayName} (id ${handoff.id})`
    : "";
  return `[SHELL CONTEXT] ${parts.join(" | ")}${seed}`;
}

/** Short human label for the record an answer is about (stale-context guard). */
export function describeShellFocus(ctx: Readonly<ShellContext>, handoff?: ShellEntityRef | null): string {
  if (handoff) return `${handoff.kind.replace("_", " ")} · ${handoff.displayName}`;
  if (ctx.selectedHaulingRow) return `hauling row · ${ctx.selectedHaulingRow.displayName}`;
  if (ctx.selectedDepot) return `depot · ${ctx.selectedDepot.displayName}`;
  if (ctx.selectedBody) return `body · ${ctx.selectedBody.name}`;
  return `view · ${ctx.activeView}`;
}

// ---------------------------------------------------------------------------
// Co-pilot drawer state (shell-owned; only reachable through <AiGate> UI)
// ---------------------------------------------------------------------------

export interface CopilotDrawerState {
  open: boolean;
  handoff: ShellEntityRef | null;
  /** Context snapshot taken when the drawer was opened or seeded. */
  snapshotAtOpen: Readonly<ShellContext> | null;
  nonce: number;
}

let drawer: CopilotDrawerState = { open: false, handoff: null, snapshotAtOpen: null, nonce: 0 };
const drawerListeners = new Set<() => void>();

function emitDrawer() {
  for (const fn of drawerListeners) fn();
}

export function getCopilotDrawerState(): CopilotDrawerState {
  return drawer;
}

export function subscribeCopilotDrawer(fn: () => void): () => void {
  drawerListeners.add(fn);
  return () => {
    drawerListeners.delete(fn);
  };
}

/** Opens/closes the drawer. Refuses to open while Nadir is disabled (Zero-AI Mode). */
export function setCopilotDrawerOpen(open: boolean, aiEnabled: boolean): boolean {
  if (open && !aiEnabled) return false;
  drawer = {
    ...drawer,
    open,
    snapshotAtOpen: open ? getShellContext() : drawer.snapshotAtOpen,
    handoff: open ? drawer.handoff : null,
    nonce: drawer.nonce + 1,
  };
  emitDrawer();
  return drawer.open;
}

export function toggleCopilotDrawer(aiEnabled: boolean): boolean {
  return setCopilotDrawerOpen(!drawer.open, aiEnabled);
}

/** Inline handoff: opens the drawer seeded with one exact record + current context. */
export function openCopilotWithHandoff(entity: ShellEntityRef, aiEnabled: boolean): boolean {
  if (!aiEnabled) return false;
  if (entity.kind === "depot") reportShellSelection({ selectedDepot: entity });
  if (entity.kind === "hauling_row") reportShellSelection({ selectedHaulingRow: entity });
  drawer = {
    open: true,
    handoff: entity,
    snapshotAtOpen: getShellContext(),
    nonce: drawer.nonce + 1,
  };
  emitDrawer();
  return true;
}

/** Forces the drawer closed (e.g. when Nadir is switched off). */
export function resetCopilotDrawer(): void {
  drawer = { open: false, handoff: null, snapshotAtOpen: null, nonce: drawer.nonce + 1 };
  emitDrawer();
}

/** Suggested prompt text for a seeded handoff. */
export function handoffPrompt(entity: ShellEntityRef): string {
  switch (entity.kind) {
    case "depot":
      return `Discuss depot ${entity.displayName}: what does it still need and how should I prioritise runs?`;
    case "hauling_row":
      return `Discuss hauling row ${entity.displayName}: where can I source it and how many runs remain?`;
    case "body":
      return `Discuss body ${entity.displayName}: what is planned or built there?`;
    case "brief":
      return `Tell me more about this brief: ${entity.displayName}`;
  }
}

// ---------------------------------------------------------------------------
// Quiet ambient briefs (verified insights only, session-dismissed)
// ---------------------------------------------------------------------------

export interface NadirBrief {
  id: string;
  text: string;
  verified: boolean;
}

const dismissedBriefs = new Set<string>();

export function dismissBrief(id: string): void {
  dismissedBriefs.add(id);
}

export function isBriefDismissed(id: string): boolean {
  return dismissedBriefs.has(id);
}

export function clearDismissedBriefs(): void {
  dismissedBriefs.clear();
}

/** Derives verified briefs from deterministic shell data (no model claims). */
export function deriveVerifiedBriefs(ctx: Readonly<ShellContext>): NadirBrief[] {
  const out: NadirBrief[] = [];
  if (ctx.flight.depotMatchTons > 0) {
    out.push({
      id: `cargo-match:${ctx.flight.depotMatchTons}`,
      text: `Hold matches ${ctx.flight.depotMatchTons} t of active depot demand`,
      verified: true,
    });
  }
  return out;
}

/** Picks the single brief pill to show: verified and not dismissed this session. */
export function pickVisibleBrief(
  briefs: NadirBrief[],
  dismissed: (id: string) => boolean = isBriefDismissed
): NadirBrief | null {
  return briefs.find((b) => b.verified && !dismissed(b.id)) ?? null;
}
