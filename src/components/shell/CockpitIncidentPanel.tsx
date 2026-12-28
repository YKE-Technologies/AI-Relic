import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { AlertTriangle, RefreshCw, RotateCcw, X } from "lucide-react";
import { backfillCockpitIncidents, getCockpitIncidents } from "../../lib/ipc";
import type { CockpitIncidentFeed, CockpitIncidentRow, CockpitStatus } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

/**
 * Plan 49 — live cockpit readout and incident feed.
 * Opened from the FlightStatusStrip (D1). Local SQLite + in-memory telemetry only.
 */

const EMPTY_FEED: CockpitIncidentFeed = {
  incidents: [],
  totalInRange: 0,
  hiddenLowPriority: 0,
  backfillDone: false,
};

const KIND_LABEL: Record<string, string> = {
  heat_warning: "Heat warning",
  heat_damage: "Heat damage",
  shields_down: "Shields down",
  shields_up: "Shields restored",
  hull_damage: "Hull damage",
  under_attack: "Under attack",
  systems_shutdown: "Systems shutdown",
  docking_denied: "Docking denied",
  died: "Ship destroyed",
  resurrect: "Rebuy / resurrect",
};

const KIND_FILTERS = [
  "all",
  "heat_warning",
  "heat_damage",
  "shields_down",
  "shields_up",
  "hull_damage",
  "under_attack",
  "systems_shutdown",
  "docking_denied",
  "died",
  "resurrect",
] as const;

type RangeKey = "24h" | "7d" | "30d" | "all";

const RANGES: { key: RangeKey; label: string; hours: number | null }[] = [
  { key: "24h", label: "24h", hours: 24 },
  { key: "7d", label: "7d", hours: 24 * 7 },
  { key: "30d", label: "30d", hours: 24 * 30 },
  { key: "all", label: "All", hours: null },
];

const GUI_FOCUS: Record<number, string> = {
  0: "None",
  1: "Internal panel",
  2: "External panel",
  3: "Comms panel",
  4: "Role panel",
  5: "Station services",
  6: "Galaxy map",
  7: "System map",
  8: "Orrery",
  9: "FSS",
  10: "SAA",
  11: "Codex",
};

/** Status.json Pips are half-pips: 8 = 4, 1 = 0.5. */
export function formatHalfPips(raw: number): string {
  const v = raw / 2;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function sinceFor(range: RangeKey): string | null {
  const r = RANGES.find((x) => x.key === range);
  if (!r || r.hours == null) return null;
  return new Date(Date.now() - r.hours * 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function formatWhen(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function detailText(row: CockpitIncidentRow): string {
  const d = (row.detail ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  switch (row.kind) {
    case "hull_damage": {
      if (typeof d.health === "number") parts.push(`hull ${Math.round(d.health * 100)}%`);
      if (d.source === "fighter") parts.push("fighter");
      else if (d.source === "srv") parts.push("SRV");
      break;
    }
    case "under_attack":
      if (typeof d.target === "string") parts.push(`target: ${d.target}`);
      break;
    case "docking_denied":
      if (typeof d.reason === "string") parts.push(d.reason);
      if (typeof d.stationType === "string") parts.push(d.stationType);
      break;
    case "died": {
      const killer = typeof d.killerName === "string" ? d.killerName : d.killerShip;
      if (typeof killer === "string") parts.push(`killer: ${killer.replace(/_/g, " ")}`);
      break;
    }
    case "resurrect":
      if (typeof d.option === "string") parts.push(d.option);
      if (typeof d.cost === "number") parts.push(`${d.cost.toLocaleString()} CR`);
      if (d.bankrupt === true) parts.push("bankrupt");
      break;
    default:
      break;
  }
  if (row.repeatCount > 1) parts.push(`×${row.repeatCount}`);
  return parts.join(" · ");
}

function placeText(row: CockpitIncidentRow): string {
  return [row.systemName, row.bodyName && row.bodyName !== row.systemName ? row.bodyName : null, row.stationName]
    .filter(Boolean)
    .join(" / ");
}

const SEVERITY_DOT: Record<string, string> = {
  high: "bg-status-warning",
  medium: "bg-status-active",
  low: "bg-accent-hi",
};

function CockpitReadout({ cockpit }: { cockpit: CockpitStatus | null | undefined }) {
  const pips = cockpit?.pips ?? null;
  const legal = cockpit?.legalState ?? null;
  const legalTone =
    !legal || legal.toLowerCase() === "clean"
      ? "text-status-complete"
      : "text-status-critical";
  const items: { label: string; value: string; tone?: string }[] = [
    { label: "SYS", value: pips ? formatHalfPips(pips[0]) : "--" },
    { label: "ENG", value: pips ? formatHalfPips(pips[1]) : "--" },
    { label: "WEP", value: pips ? formatHalfPips(pips[2]) : "--" },
    { label: "Legal", value: legal ?? "--", tone: legal ? legalTone : undefined },
    {
      label: "Balance",
      value: cockpit?.balance != null ? `${cockpit.balance.toLocaleString()} CR` : "--",
    },
    { label: "Cargo", value: cockpit?.cargo != null ? `${cockpit.cargo} t` : "--" },
    { label: "Fire group", value: cockpit?.fireGroup != null ? String(cockpit.fireGroup) : "--" },
    {
      label: "GUI focus",
      value:
        cockpit?.guiFocus != null ? GUI_FOCUS[cockpit.guiFocus] ?? String(cockpit.guiFocus) : "--",
    },
  ];
  return (
    <div className="grid grid-cols-4 gap-1.5 px-3 py-2 border-b border-hairline">
      {items.map((it) => (
        <div key={it.label} className="min-w-0 border border-hairline bg-surface-canvas px-2 py-1">
          <div className="text-micro uppercase tracking-wider text-ink-tertiary">{it.label}</div>
          <div className={`truncate font-mono-tabular text-body-sm ${it.tone ?? "text-ink"}`}>{it.value}</div>
        </div>
      ))}
    </div>
  );
}

export function CockpitIncidentPanel({ onClose }: { onClose: () => void }) {
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const [range, setRange] = useState<RangeKey>("7d");
  const [kind, setKind] = useState<string>("all");
  const [showLow, setShowLow] = useState(false);
  const [feed, setFeed] = useState<CockpitIncidentFeed>(EMPTY_FEED);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await getCockpitIncidents({
        since: sinceFor(range),
        kind: kind === "all" ? null : kind,
        includeLowPriority: showLow,
      });
      setFeed(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [range, kind, showLow]);

  useEffect(() => {
    void load();
    let unlisten: (() => void) | undefined;
    let disposed = false;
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
      unlisten?.();
    };
  }, [load]);

  const rebuild = async () => {
    setBusy(true);
    try {
      await backfillCockpitIncidents();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(() => feed.incidents, [feed]);

  return (
    <div
      role="dialog"
      aria-label="Cockpit and incident log"
      data-cockpit-incident-panel="true"
      className="absolute bottom-full right-2 mb-1 z-40 flex w-[min(560px,calc(100vw-16px))] max-h-[min(70vh,560px)] flex-col border border-line-strong bg-surface-panel text-ink shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-3 py-2">
        <div className="flex items-center gap-2 text-caption uppercase tracking-[0.08em] text-ink">
          <AlertTriangle className="h-3.5 w-3.5 text-status-active" />
          Cockpit &amp; incidents
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void load()}
            title="Refresh incident feed"
            aria-label="Refresh incident feed"
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void rebuild()}
            disabled={busy}
            title="Rebuild incident log from journals"
            aria-label="Rebuild incident log from journals"
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close cockpit and incident log"
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <CockpitReadout cockpit={liveTelemetry?.cockpit} />

      <div className="flex flex-wrap items-center gap-1.5 border-b border-hairline px-3 py-1.5 text-micro font-mono-tabular">
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setRange(r.key)}
            className={`cursor-pointer border px-1.5 py-0.5 ${
              range === r.key
                ? "border-accent-hi/60 bg-accent-hi/15 text-accent-hi"
                : "border-line-strong text-ink-secondary hover:text-ink"
            }`}
          >
            {r.label}
          </button>
        ))}
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          aria-label="Filter incidents by kind"
          className="border border-line-strong bg-surface-canvas px-1 py-0.5 text-ink"
        >
          {KIND_FILTERS.map((k) => (
            <option key={k} value={k}>
              {k === "all" ? "All kinds" : KIND_LABEL[k] ?? k}
            </option>
          ))}
        </select>
        <label className="ml-auto flex cursor-pointer items-center gap-1 text-ink-secondary">
          <input
            type="checkbox"
            checked={showLow}
            onChange={(e) => setShowLow(e.target.checked)}
          />
          Show distance denials &amp; shield restores
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && <p className="px-3 py-2 text-caption text-status-critical">{error}</p>}
        {!error && rows.length === 0 && (
          <p className="px-3 py-3 text-caption text-ink-tertiary">No incidents in this range.</p>
        )}
        <ul>
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex items-start gap-2 border-b border-hairline px-3 py-1.5 text-caption last:border-b-0"
            >
              <span
                className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_DOT[row.severity] ?? "bg-accent-hi"}`}
                title={row.severity}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-ink">{KIND_LABEL[row.kind] ?? row.kind}</span>
                  {detailText(row) && <span className="text-ink-secondary">{detailText(row)}</span>}
                </div>
                <div className="truncate text-micro text-ink-tertiary">
                  {formatWhen(row.timestamp)}
                  {placeText(row) ? ` · ${placeText(row)}` : ""}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-hairline px-3 py-1 text-micro text-ink-tertiary">
        {feed.totalInRange} in range
        {!showLow && feed.hiddenLowPriority > 0 ? ` · ${feed.hiddenLowPriority} low-priority hidden` : ""}
        {" · local only"}
      </div>
    </div>
  );
}

/** Compact strip chips: SYS / ENG / WEP pips, legal state, balance. Hidden until Status.json has them. */
export function CockpitStripChips({ compact }: { compact: boolean }) {
  const cockpit = useAppStore((s) => s.liveTelemetry?.cockpit ?? null);
  if (!cockpit) return null;
  const hasAny =
    cockpit.pips != null || cockpit.legalState != null || cockpit.balance != null;
  if (!hasAny) return null;
  const pips = cockpit.pips;
  const legal = cockpit.legalState;
  const legalBad = Boolean(legal && legal.toLowerCase() !== "clean");
  return (
    <span
      className="flex items-center gap-2 shrink-0 whitespace-nowrap font-mono-tabular"
      data-status-strip-cockpit="true"
      title={[
        pips
          ? `Pips SYS ${formatHalfPips(pips[0])} / ENG ${formatHalfPips(pips[1])} / WEP ${formatHalfPips(pips[2])}`
          : null,
        legal ? `Legal state: ${legal}` : null,
        cockpit.balance != null ? `Balance: ${cockpit.balance.toLocaleString()} CR` : null,
        cockpit.fireGroup != null ? `Fire group ${cockpit.fireGroup}` : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      <span className="text-ink-disabled" aria-hidden>
        │
      </span>
      {pips && (
        <span className="tabular-nums text-ink">
          <span className="text-accent-hi">S</span>
          {formatHalfPips(pips[0])}
          <span className="ml-1 text-status-complete">E</span>
          {formatHalfPips(pips[1])}
          <span className="ml-1 text-status-active">W</span>
          {formatHalfPips(pips[2])}
        </span>
      )}
      {legal && !compact && (
        <span
          className={`uppercase tracking-[0.06em] text-micro font-semibold ${
            legalBad ? "text-status-critical" : "text-status-complete"
          }`}
        >
          {legal}
        </span>
      )}
      {cockpit.balance != null && !compact && (
        <span className="hidden xl:inline tabular-nums text-ink-secondary">
          {cockpit.balance.toLocaleString()} CR
        </span>
      )}
    </span>
  );
}
