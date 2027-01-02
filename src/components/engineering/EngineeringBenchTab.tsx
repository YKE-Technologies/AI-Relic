import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ChevronDown, ChevronRight, FlaskConical, RefreshCw, RotateCcw, Users, Wrench } from "lucide-react";
import {
  backfillEngineering,
  getEngineeredModules,
  getEngineerProgress,
  getEngineeringHistory,
} from "../../lib/ipc";
import {
  formatBlueprintName,
  formatExperimentalEffect,
  formatModuleName,
} from "../../lib/elite/nameNormalizer";
import type {
  EngineeredModuleRow,
  EngineeredModules,
  EngineerProgressRow,
  EngineeringCraftRow,
  EngineeringHistory,
  EngineeringModifier,
} from "../../lib/types";

const EMPTY_HISTORY: EngineeringHistory = { crafts: [], synthesis: [], backfillDone: false };
const EMPTY_MODULES: EngineeredModules = { modules: [], fittedCount: 0, storedCount: 0 };

const STATUS_ORDER = ["Unlocked", "Invited", "Known"] as const;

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

/** Plan 94: canonical Frontier blueprint formatting ("ShieldBooster_HeavyDuty" -> "Heavy Duty"). */
function prettyBlueprint(name?: string | null): string {
  return formatBlueprintName(name) || "--";
}

function prettyItem(m: { item: string; itemLocalised?: string | null }): string {
  return formatModuleName(m.item, m.itemLocalised);
}

function prettyLabel(label: string): string {
  return label.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

/** Modifier values may be numbers or strings; show them as given. */
function formatModifierValue(v: unknown, valueStr?: string | null): string {
  if (valueStr) return valueStr;
  if (v == null) return "--";
  if (typeof v === "number") {
    return Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/\.?0+$/, "");
  }
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "yes" : "no";
  return JSON.stringify(v);
}

function changeTone(m: EngineeringModifier): string {
  const a = typeof m.originalValue === "number" ? m.originalValue : null;
  const b = typeof m.value === "number" ? m.value : null;
  if (a == null || b == null || a === b) return "text-ink-secondary";
  const improved = m.lessIsGood ? b < a : b > a;
  return improved ? "text-status-complete" : "text-status-warning";
}

function ModifierTable({ modifiers }: { modifiers: EngineeringModifier[] }) {
  if (modifiers.length === 0) {
    return <p className="px-3 py-2 text-caption text-ink-tertiary">No modifiers recorded for this entry.</p>;
  }
  return (
    <table className="w-full text-left font-mono-tabular text-caption">
      <thead className="text-micro uppercase tracking-wider text-ink-tertiary">
        <tr className="border-b border-hairline">
          <th className="px-3 py-1.5 font-normal">Modifier</th>
          <th className="px-3 py-1.5 text-right font-normal">Original</th>
          <th className="px-3 py-1.5 text-right font-normal">Current</th>
        </tr>
      </thead>
      <tbody>
        {modifiers.map((m, i) => (
          <tr key={m.label + ":" + i} className="border-b border-hairline last:border-b-0">
            <td className="px-3 py-1 text-ink">
              {m.labelLocalised || prettyLabel(m.label)}
              {m.lessIsGood && <span className="ml-1.5 text-micro text-ink-tertiary">lower is better</span>}
            </td>
            <td className="px-3 py-1 text-right text-ink-secondary">{formatModifierValue(m.originalValue)}</td>
            <td className={"px-3 py-1 text-right " + changeTone(m)}>{formatModifierValue(m.value, m.valueStr)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CraftRow({ craft }: { craft: EngineeringCraftRow }) {
  const [open, setOpen] = useState(false);
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <li className="border border-hairline bg-surface-canvas">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-start gap-2 px-3 py-2 text-left hover:bg-surface-elevated/60"
      >
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-secondary" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="text-ink">{prettyBlueprint(craft.blueprintName)}</span>
            {craft.level != null && (
              <span className="border border-status-active/45 px-1.5 font-mono-tabular text-micro text-status-active">
                G{craft.level}
              </span>
            )}
            {craft.quality != null && (
              <span className="font-mono-tabular text-micro text-ink-secondary">
                quality {(craft.quality * 100).toFixed(0)}%
              </span>
            )}
            {craft.experimentalEffect && (
              <span className="border border-accent/45 px-1.5 text-micro text-accent-hi">
                {formatExperimentalEffect(craft.experimentalEffect)}
              </span>
            )}
          </div>
          <div className="font-mono-tabular text-micro text-ink-tertiary">
            {craft.engineer || "Unknown engineer"} · {formatModuleName(craft.module)}
            {craft.slot ? " · " + craft.slot : ""} · {formatWhen(craft.timestamp)}
          </div>
        </div>
        <span className="shrink-0 font-mono-tabular text-micro text-ink-tertiary">
          {craft.modifiers.length} modifiers
        </span>
      </button>
      {open && (
        <div className="border-t border-hairline">
          <ModifierTable modifiers={craft.modifiers} />
          {craft.ingredients.length > 0 && (
            <div className="border-t border-hairline px-3 py-1.5 font-mono-tabular text-micro text-ink-secondary">
              Ingredients:{" "}
              {craft.ingredients
                .map((g) => (g.nameLocalised || g.name) + (g.count != null ? " x" + g.count : ""))
                .join(", ")}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function EngineeredModuleCard({ m }: { m: EngineeredModuleRow }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-hairline bg-surface-canvas">
      <div className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="text-ink">{prettyItem(m)}</span>
            <span className="text-ink-secondary">{prettyBlueprint(m.blueprintName)}</span>
            {m.level != null && (
              <span className="border border-status-active/45 px-1.5 font-mono-tabular text-micro text-status-active">
                G{m.level}
              </span>
            )}
            {m.experimentalEffect && (
              <span className="border border-accent/45 px-1.5 text-micro text-accent-hi">
                {formatExperimentalEffect(m.experimentalEffect)}
              </span>
            )}
          </div>
          <div className="font-mono-tabular text-micro text-ink-tertiary">
            {m.locationLabel}
            {m.slot ? " · " + m.slot : ""}
            {m.engineer ? " · " + m.engineer : ""}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={
              "border px-1.5 py-0.5 font-mono-tabular text-micro uppercase " +
              (m.source === "fitted"
                ? "border-accent/45 text-accent-hi"
                : "border-status-complete/45 text-status-complete")
            }
          >
            {m.source}
          </span>
          {m.modifiers.length > 0 && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="cursor-pointer font-mono-tabular text-micro text-ink-secondary hover:text-ink"
            >
              {open ? "Hide" : "Modifiers"}
            </button>
          )}
        </div>
      </div>
      {open && (
        <div className="border-t border-hairline">
          <ModifierTable modifiers={m.modifiers} />
        </div>
      )}
    </div>
  );
}

function EngineerGrid({ engineers }: { engineers: EngineerProgressRow[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, EngineerProgressRow[]>();
    for (const e of engineers) {
      const key = e.progress || "Unknown";
      const list = map.get(key) ?? [];
      list.push(e);
      map.set(key, list);
    }
    const ordered: Array<[string, EngineerProgressRow[]]> = [];
    for (const s of STATUS_ORDER) {
      const list = map.get(s);
      if (list) ordered.push([s, list]);
      map.delete(s);
    }
    for (const [k, v] of map) ordered.push([k, v]);
    return ordered;
  }, [engineers]);

  if (engineers.length === 0) {
    return (
      <p className="text-xs text-ink-secondary">
        No engineer progress recorded yet. EngineerProgress is written at session start; use Rebuild to read older journals.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {groups.map(([status, list]) => (
        <div key={status}>
          <div className="mb-1.5 font-mono-tabular text-micro uppercase tracking-wider text-ink-tertiary">
            {status} · {list.length}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {list.map((e) => {
              const isMaxed = status === "Unlocked" && e.rank != null && e.rank >= 5;
              return (
              <div
                key={e.engineerId}
                className={`border bg-surface-canvas px-3 py-2 ${
                  isMaxed ? "border-status-complete/40" : "border-hairline"
                }`}
              >
                <div className="truncate text-xs text-ink" title={e.engineer}>
                  {e.engineer}
                </div>
                <div className="mt-0.5 flex items-center justify-between font-mono-tabular text-micro">
                  <span
                    className={
                      isMaxed
                        ? "text-status-complete"
                        : status === "Unlocked"
                          ? "text-status-active"
                          : "text-ink-secondary"
                    }
                  >
                    {e.rank != null ? "Rank " + e.rank : status}
                  </span>
                  {isMaxed ? (
                    <span className="text-status-complete">MAX</span>
                  ) : (
                    e.rankProgress != null &&
                    e.rank != null &&
                    e.rank < 5 && (
                      <span className="text-ink-tertiary">{e.rankProgress}%</span>
                    )
                  )}
                </div>
                {isMaxed ? (
                  <div className="mt-1 h-1 bg-surface-elevated">
                    <div className="h-1 w-full bg-status-complete/75" />
                  </div>
                ) : (
                  e.rankProgress != null &&
                  e.rank != null &&
                  e.rank < 5 && (
                    <div className="mt-1 h-1 bg-surface-elevated">
                      <div
                        className="h-1 bg-status-active/80"
                        style={{ width: Math.max(0, Math.min(100, e.rankProgress)) + "%" }}
                      />
                    </div>
                  )
                )}
              </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Plan 47: Engineering Bench tab (local SQLite only). */
export function EngineeringBenchTab() {
  const [engineers, setEngineers] = useState<EngineerProgressRow[]>([]);
  const [history, setHistory] = useState<EngineeringHistory>(EMPTY_HISTORY);
  const [modules, setModules] = useState<EngineeredModules>(EMPTY_MODULES);
  const [loading, setLoading] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moduleFilter, setModuleFilter] = useState<"all" | "fitted" | "stored">("all");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, h, m] = await Promise.all([
        getEngineerProgress(),
        getEngineeringHistory(),
        getEngineeredModules(),
      ]);
      setEngineers(p);
      setHistory(h);
      setModules(m);
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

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
    setRebuilding(true);
    try {
      await backfillEngineering();
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setRebuilding(false);
    }
  };

  const visibleModules = modules.modules.filter((m) => moduleFilter === "all" || m.source === moduleFilter);
  const unlocked = engineers.filter((e) => e.progress === "Unlocked").length;

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-3 border border-hairline bg-surface-panel px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Wrench className="h-4 w-4 text-status-active" />
            Engineering Bench
          </h2>
          <p className="mt-0.5 font-mono-tabular text-micro text-ink-secondary">
            {unlocked} engineers unlocked · {history.crafts.length} rolls · {history.synthesis.length} synthesis ·{" "}
            {modules.fittedCount} fitted / {modules.storedCount} stored engineered modules · local only
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono-tabular text-micro">
          <button
            type="button"
            disabled={rebuilding}
            onClick={() => void rebuild()}
            className="inline-flex cursor-pointer items-center gap-1.5 border border-hairline bg-surface-canvas px-2.5 py-1 uppercase text-ink-secondary hover:border-status-active/60 hover:text-status-active disabled:opacity-50"
            title="Re-read every journal on disk into the engineering tables"
          >
            <RotateCcw className={"h-3 w-3 " + (rebuilding ? "animate-spin" : "")} />
            <span>Rebuild</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            className="inline-flex cursor-pointer items-center gap-1.5 border border-hairline bg-surface-canvas px-2.5 py-1 uppercase text-ink hover:border-accent/60 disabled:opacity-50"
          >
            <RefreshCw className={"h-3 w-3 " + (loading ? "animate-spin" : "")} />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      {error && (
        <div className="border border-status-critical/50 bg-surface-canvas px-3 py-2 text-xs text-status-warning">{error}</div>
      )}

      <section className="border border-hairline bg-surface-panel p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
          <Users className="h-4 w-4 text-accent" />
          Engineers
        </h3>
        <EngineerGrid engineers={engineers} />
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <section className="border border-hairline bg-surface-panel p-4 xl:col-span-2">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <Wrench className="h-4 w-4 text-status-active" />
            Roll history
            <span className="font-mono-tabular text-micro font-normal text-ink-tertiary">
              expand a roll for original → current modifiers
            </span>
          </h3>
          {history.crafts.length === 0 ? (
            <p className="text-xs text-ink-secondary">No engineering rolls recorded in the journals on disk.</p>
          ) : (
            <ul className="space-y-1.5">
              {history.crafts.map((c) => (
                <CraftRow key={c.id} craft={c} />
              ))}
            </ul>
          )}
        </section>

        <section className="border border-hairline bg-surface-panel p-4">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <FlaskConical className="h-4 w-4 text-status-complete" />
            Synthesis log
          </h3>
          {history.synthesis.length === 0 ? (
            <p className="text-xs text-ink-secondary">No synthesis recorded.</p>
          ) : (
            <ul className="space-y-1.5">
              {history.synthesis.map((s) => (
                <li key={s.id} className="border border-hairline bg-surface-canvas px-3 py-2">
                  <div className="text-xs text-ink">{s.name}</div>
                  <div className="font-mono-tabular text-micro text-ink-tertiary">{formatWhen(s.timestamp)}</div>
                  {s.materials.length > 0 && (
                    <div className="mt-0.5 font-mono-tabular text-micro text-ink-secondary">
                      {s.materials
                        .map((g) => (g.nameLocalised || g.name) + (g.count != null ? " x" + g.count : ""))
                        .join(", ")}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="border border-hairline bg-surface-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Wrench className="h-4 w-4 text-accent-hi" />
            Engineered modules
            <span className="font-mono-tabular text-micro font-normal text-ink-tertiary">
              from the hangar registry
            </span>
          </h3>
          <div className="flex items-center gap-1 font-mono-tabular text-micro">
            {(["all", "fitted", "stored"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setModuleFilter(f)}
                className={
                  "cursor-pointer border px-2 py-0.5 uppercase " +
                  (moduleFilter === f
                    ? "border-status-active/60 bg-status-active/12 text-ink"
                    : "border-hairline text-ink-secondary hover:text-ink")
                }
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        {visibleModules.length === 0 ? (
          <p className="text-xs text-ink-secondary">No engineered modules found in the hangar registry.</p>
        ) : (
          <div className="grid grid-cols-1 gap-1.5 lg:grid-cols-2">
            {visibleModules.map((m) => (
              <EngineeredModuleCard key={m.key} m={m} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
