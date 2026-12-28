import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Backpack, RefreshCw, Shield, Users } from "lucide-react";
import { getOnFootCrewLedger, isTauriRuntime } from "../../lib/ipc";
import type {
  BackpackItem,
  NpcCrewMember,
  OnFootCrewLedger,
  SuitLoadoutEntry,
} from "../../lib/types";

const EMPTY_LEDGER: OnFootCrewLedger = {
  crew: [],
  totalWagesPaid: 0,
  suitLoadouts: [],
  currentSuitLoadoutId: null,
  backpack: null,
  backfillDone: false,
};

/**
 * Resolves a suit/module display name, falling back to the raw symbol when
 * the localised value is missing, blank, or an unresolved Frontier `$...;` token.
 */
export function resolveSuitDisplayName(
  suitName: string,
  suitNameLocalised?: string | null,
): string {
  const loc = suitNameLocalised?.trim();
  if (loc && !loc.startsWith("$")) {
    return loc;
  }
  return suitName.trim();
}

function fmtCredits(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-US")} cr`;
}

function fmtTimestamp(ts?: string | null): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatModLabel(mod: string): string {
  return mod
    .replace(/^(suit_|weapon_)/i, "")
    .replace(/_/g, " ")
    .trim();
}

function CrewStatusBadge({ status }: { status: NpcCrewMember["status"] }) {
  const styles: Record<string, string> = {
    active: "border-status-complete/60 bg-status-complete/15 text-status-complete",
    fired: "border-status-critical/50 bg-status-critical/15 text-status-warning",
    unknown: "border-line-strong bg-surface-elevated text-ink-secondary",
  };
  const label =
    status === "active" ? "Active" : status === "fired" ? "Fired" : "Unknown";
  return (
    <span
      className={`px-1.5 py-0.5 border text-micro uppercase tracking-wider ${styles[status] ?? styles.unknown}`}
    >
      {label}
    </span>
  );
}

function BackpackGroup({
  title,
  items,
}: {
  title: string;
  items: BackpackItem[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <div className="text-micro uppercase tracking-[0.12em] text-ink-secondary">
        {title} ({items.length})
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
        {items.map((item) => (
          <div
            key={`${item.name}:${item.ownerId ?? 0}`}
            className="px-2.5 py-1.5 border border-hairline bg-surface-canvas flex items-center justify-between gap-2 text-caption"
          >
            <span className="text-ink truncate">
              {resolveSuitDisplayName(item.name, item.nameLocalised || item.displayName)}
            </span>
            <span className="font-mono text-accent-hi shrink-0">
              ×{item.count.toLocaleString("en-US")}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SuitLoadoutCard({ loadout }: { loadout: SuitLoadoutEntry }) {
  const suitLabel = resolveSuitDisplayName(
    loadout.suitName,
    loadout.suitNameLocalised ?? loadout.suitDisplayName,
  );

  return (
    <div
      className={`p-3 border bg-surface-canvas space-y-2 ${
        loadout.isCurrent ? "border-accent/70" : "border-hairline"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-ink truncate">
            {loadout.loadoutName || `Loadout #${loadout.loadoutId}`}
          </span>
          {loadout.isCurrent && (
            <span className="px-1.5 py-0.5 border border-accent/60 bg-accent/15 text-accent-hi text-micro uppercase tracking-wider">
              Current
            </span>
          )}
        </div>
        <span className="text-micro font-mono text-ink-secondary">{suitLabel}</span>
      </div>

      {loadout.suitMods.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-micro uppercase tracking-wider text-ink-secondary mr-1">
            Suit Mods:
          </span>
          {loadout.suitMods.map((mod) => (
            <span
              key={mod}
              title={mod}
              className="px-1.5 py-0.5 border border-line-strong bg-surface-elevated text-micro text-ink"
            >
              {formatModLabel(mod)}
            </span>
          ))}
        </div>
      )}

      {loadout.modules.length > 0 ? (
        <div className="space-y-1">
          {loadout.modules.map((mod) => (
            <div
              key={`${mod.slotName}:${mod.suitModuleId ?? mod.moduleName}`}
              className="px-2 py-1.5 border border-hairline bg-surface-inset flex flex-wrap items-center justify-between gap-2 text-caption"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-micro uppercase tracking-wider text-ink-secondary">
                  {mod.slotName}
                </span>
                <span className="text-ink">
                  {resolveSuitDisplayName(
                    mod.moduleName,
                    mod.moduleNameLocalised ?? mod.displayName,
                  )}
                </span>
                {mod.class != null && (
                  <span className="px-1 py-0.5 border border-line-strong text-micro font-mono text-accent-hi">
                    G{mod.class}
                  </span>
                )}
              </div>
              {mod.weaponMods.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {mod.weaponMods.map((wm) => (
                    <span
                      key={wm}
                      title={wm}
                      className="px-1.5 py-0.5 border border-line-strong bg-surface-elevated text-micro text-ink-secondary"
                    >
                      {formatModLabel(wm)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="text-micro text-ink-tertiary">No weapons fitted.</div>
      )}
    </div>
  );
}

export interface OnFootCrewLedgerViewProps {
  ledger: OnFootCrewLedger;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
}

export function OnFootCrewLedgerView({
  ledger,
  loading = false,
  error = null,
  onRefresh,
}: OnFootCrewLedgerViewProps) {
  const bp = ledger.backpack;
  const hasAnyBackpackEntries =
    bp != null &&
    (bp.consumables.length > 0 ||
      bp.items.length > 0 ||
      bp.components.length > 0 ||
      bp.data.length > 0);

  return (
    <div className="divide-y divide-hairline">
      {/* Header & Refresh */}
      <div className="p-4 flex flex-wrap items-center justify-between gap-2 bg-surface-inset/60">
        <div className="space-y-0.5">
          <div className="text-xs uppercase tracking-[0.12em] text-ink">
            On-Foot Kit &amp; Hired Crew Wages Ledger
          </div>
          <div className="text-micro text-ink-secondary">
            Local journal record of NPC crew wages, Odyssey suit loadouts, and latest backpack snapshot.
          </div>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-2.5 py-1.5 border border-line-strong bg-surface-elevated text-ink hover:border-accent inline-flex items-center gap-1.5 text-micro uppercase tracking-wider cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Loading..." : "Refresh"}</span>
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 bg-status-critical/15 border-b border-status-critical/40 text-caption text-status-warning"
        >
          {error}
        </div>
      )}

      {/* Section 1: Hired Crew Wages Ledger */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-ink">
            <Users className="w-3.5 h-3.5 text-accent" />
            <span>Hired Crew Wages</span>
            <span className="text-micro font-mono text-ink-secondary">
              ({ledger.crew.length})
            </span>
          </div>
          <div className="text-caption font-mono text-ink">
            Total Paid: <span className="text-status-complete">{fmtCredits(ledger.totalWagesPaid)}</span>
          </div>
        </div>

        {ledger.crew.length === 0 ? (
          <div className="p-3 border border-hairline bg-surface-canvas text-caption text-ink-secondary">
            No hired NPC crew wage or assignment events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto border border-hairline bg-surface-canvas">
            <table className="w-full text-left border-collapse text-caption">
              <thead>
                <tr className="border-b border-hairline bg-surface-inset text-micro uppercase tracking-wider text-ink-secondary">
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Role</th>
                  <th className="px-3 py-2 font-medium text-right">Total Wages Paid</th>
                  <th className="px-3 py-2 font-medium text-right">Paid Wages</th>
                  <th className="px-3 py-2 font-medium text-right">Last Wage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {ledger.crew.map((member) => (
                  <tr key={member.crewId} className="hover:bg-surface-panel">
                    <td className="px-3 py-2 text-ink font-medium">
                      {member.name || `Crew #${member.crewId}`}
                    </td>
                    <td className="px-3 py-2">
                      <CrewStatusBadge status={member.status} />
                    </td>
                    <td className="px-3 py-2 text-ink">
                      {member.role || "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-ink">
                      {fmtCredits(member.wagesPaidTotal)}
                    </td>
                    <td
                      className="px-3 py-2 text-right font-mono text-ink"
                      title={`${member.wagePaymentCount} paid / ${member.wageEventCount} total wage events`}
                    >
                      {member.wagePaymentCount.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-ink-secondary">
                      {fmtTimestamp(member.lastWageAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 2: On-Foot Suit Loadouts */}
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-ink">
          <Shield className="w-3.5 h-3.5 text-accent" />
          <span>On-Foot Suit Loadouts</span>
          <span className="text-micro font-mono text-ink-secondary">
            ({ledger.suitLoadouts.length})
          </span>
        </div>

        {ledger.suitLoadouts.length === 0 ? (
          <div className="p-3 border border-hairline bg-surface-canvas text-caption text-ink-secondary">
            No Odyssey suit loadouts recorded yet.
          </div>
        ) : (
          <div className="space-y-2">
            {ledger.suitLoadouts.map((loadout) => (
              <SuitLoadoutCard key={loadout.loadoutId} loadout={loadout} />
            ))}
          </div>
        )}
      </div>

      {/* Section 3: Latest Backpack Snapshot */}
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-ink">
            <Backpack className="w-3.5 h-3.5 text-accent" />
            <span>Backpack</span>
          </div>
          {bp?.timestamp && (
            <span className="text-micro font-mono text-ink-secondary">
              Snapshot: {fmtTimestamp(bp.timestamp)}
            </span>
          )}
        </div>

        {!bp ? (
          <div className="p-3 border border-hairline bg-surface-canvas text-caption text-ink-secondary">
            No backpack snapshot recorded yet.
          </div>
        ) : !hasAnyBackpackEntries ? (
          <div className="p-3 border border-hairline bg-surface-canvas text-caption text-ink-secondary">
            Backpack is empty.
          </div>
        ) : (
          <div className="space-y-3">
            <BackpackGroup title="Consumables" items={bp.consumables} />
            <BackpackGroup title="Items" items={bp.items} />
            <BackpackGroup title="Components" items={bp.components} />
            <BackpackGroup title="Data" items={bp.data} />
          </div>
        )}
      </div>
    </div>
  );
}

export function OnFootCrewPanel() {
  const [ledger, setLedger] = useState<OnFootCrewLedger>(EMPTY_LEDGER);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getOnFootCrewLedger();
      setLedger(data);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Failed to load On-Foot Kit & Crew Ledger: ${err.message}`
          : `Failed to load On-Foot Kit & Crew Ledger: ${String(err)}`,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listen("journal://updated", () => {
      if (active) void load();
    })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? `Couldn't subscribe to journal updates: ${err.message}`
              : `Couldn't subscribe to journal updates: ${String(err)}`,
          );
        }
      });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [load]);

  return (
    <OnFootCrewLedgerView
      ledger={ledger}
      loading={loading}
      error={error}
      onRefresh={() => void load()}
    />
  );
}
