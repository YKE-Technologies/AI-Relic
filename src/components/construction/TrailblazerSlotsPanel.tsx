import { useMemo } from "react";
import { ChevronDown, ChevronRight, Layers } from "lucide-react";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import {
  SLOT_GROUP_LABELS,
  resolveSlotSurvey,
  tallySlots,
  type SlotGroup,
  type TrailblazerSlotSurveyEntry,
} from "../../lib/trailblazers/buildingSlots";
import type { SystemBody } from "../../lib/types";

interface TrailblazerSlotsPanelProps {
  bodies: readonly SystemBody[];
  selectedBodyId: number | null;
  onSelectBody: (bodyId: number) => void;
}

const GROUP_ORDER: readonly SlotGroup[] = ["A", "B", "BC", "C"];

function SlotCell({
  total,
  inUse,
}: {
  total: number | null;
  inUse: number;
}) {
  if (total == null) {
    return <span className="text-ink-tertiary" title="Not recorded in survey">?</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={total === 0 ? "text-ink-tertiary" : "text-ink"}>{total}</span>
      {inUse > 0 && (
        <span
          className="px-1 text-micro bg-status-active/15 border border-status-active/40 text-status-active"
          title={`${inUse} filled / in use · ${Math.max(0, total - inUse)} open`}
        >
          {inUse} USED
        </span>
      )}
    </span>
  );
}

/**
 * System-wide Trailblazer building slot survey for HIP 88323, grouped by star cluster.
 * Clicking a row selects that body in the Planning inspector.
 */
export function TrailblazerSlotsPanel({
  bodies,
  selectedBodyId,
  onSelectBody,
}: TrailblazerSlotsPanelProps) {
  const collapse = useCollapsibleSet("planning.trailblazerSlots", ["panel"]);
  const collapsed = collapse.isCollapsed("panel");
  const resolvedSurvey = useMemo(() => resolveSlotSurvey(bodies), [bodies]);
  const totals = useMemo(() => tallySlots(resolvedSurvey), [resolvedSurvey]);
  const totalSlots = totals.orbital + totals.planetary;
  const totalUsed = totals.orbitalInUse + totals.planetaryInUse;

  return (
    <section className="bg-surface-panel border border-hairline p-3.5 space-y-2.5 font-mono-tabular">
      <button
        type="button"
        onClick={() => collapse.toggle("panel")}
        className="w-full flex items-center justify-between gap-2 text-left text-caption uppercase tracking-[0.14em] text-ink cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
          )}
          <Layers className="w-3.5 h-3.5 text-status-complete" />
          <span>Trailblazer Building Slots ({totals.bodies} Bodies)</span>
        </span>
        <span className="text-micro text-ink-secondary normal-case tracking-normal">
          <span className="text-accent-hi">{totals.orbital} orbital</span>
          {" · "}
          <span className="text-status-complete">{totals.planetary} planetary</span>
          {" · "}
          <span className="text-status-active">{totalUsed} filled / in use</span>
          {" · "}
          {totalSlots - totalUsed} open
        </span>
      </button>

      {!collapsed && (
        <div className="border-t border-hairline pt-2 overflow-x-auto">
          <table className="w-full text-left border-collapse text-caption">
            <thead className="text-micro uppercase text-ink-secondary border-b border-hairline">
              <tr>
                <th className="py-1 pr-3 w-28">Body</th>
                <th className="py-1 px-2 w-32">Orbital Slots</th>
                <th className="py-1 px-2 w-32">Planetary Slots</th>
                <th className="py-1 px-2 w-24 text-right">Open (O / P)</th>
                <th className="py-1 pl-2">Survey Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline/50">
              {GROUP_ORDER.map((g) => {
                const rows = resolvedSurvey.filter((e) => e.group === g);
                const gt = tallySlots(rows);
                return (
                  <GroupRows
                    key={g}
                    label={SLOT_GROUP_LABELS[g]}
                    rows={rows}
                    summary={`O ${gt.orbital}${gt.orbitalInUse ? ` (${gt.orbitalInUse} used)` : ""} · P ${gt.planetary}${gt.planetaryInUse ? ` (${gt.planetaryInUse} used)` : ""}`}
                    selectedBodyId={selectedBodyId}
                    onSelectBody={onSelectBody}
                  />
                );
              })}
              <tr className="border-t border-line-strong text-ink font-semibold">
                <td className="py-1.5 pr-3">System Total</td>
                <td className="py-1.5 px-2">
                  <SlotCell total={totals.orbital} inUse={totals.orbitalInUse} />
                </td>
                <td className="py-1.5 px-2">
                  <SlotCell total={totals.planetary} inUse={totals.planetaryInUse} />
                </td>
                <td className="py-1.5 px-2 text-right">
                  {totals.orbital - totals.orbitalInUse} / {totals.planetary - totals.planetaryInUse}
                </td>
                <td className="py-1.5 pl-2 text-micro font-normal text-ink-secondary">
                  {totalSlots} slots total
                  {totals.unrecorded > 0
                    ? ` · ${totals.unrecorded} bodies have an unrecorded count (?)`
                    : ""}
                </td>
              </tr>
            </tbody>
          </table>
          <div className="mt-1.5 text-micro text-ink-tertiary">
            Click any row to inspect that body or edit its orbital and planetary slot counts.
          </div>
        </div>
      )}
    </section>
  );
}

function GroupRows({
  label,
  rows,
  summary,
  selectedBodyId,
  onSelectBody,
}: {
  label: string;
  rows: readonly TrailblazerSlotSurveyEntry[];
  summary: string;
  selectedBodyId: number | null;
  onSelectBody: (bodyId: number) => void;
}) {
  return (
    <>
      <tr className="bg-surface-canvas/80">
        <td
          colSpan={4}
          className="py-1 pr-3 text-micro uppercase tracking-[0.16em] text-accent-hi"
        >
          {label} ({rows.length})
        </td>
        <td className="py-1 pl-2 text-right text-micro text-ink-secondary">{summary}</td>
      </tr>
      {rows.map((e) => {
        const openO = e.orbital == null ? "?" : Math.max(0, e.orbital - e.orbitalInUse);
        const openP = e.planetary == null ? "?" : Math.max(0, e.planetary - e.planetaryInUse);
        const isSel = selectedBodyId === e.bodyId;
        return (
          <tr
            key={e.bodyId}
            onClick={() => onSelectBody(e.bodyId)}
            className={`cursor-pointer transition-colors ${
              isSel ? "bg-accent/12" : "hover:bg-surface-elevated/70"
            }`}
          >
            <td className="py-1.5 pr-3 text-ink font-semibold whitespace-nowrap">
              {e.label}
            </td>
            <td className="py-1.5 px-2">
              <SlotCell total={e.orbital} inUse={e.orbitalInUse} />
            </td>
            <td className="py-1.5 px-2">
              <SlotCell total={e.planetary} inUse={e.planetaryInUse} />
            </td>
            <td className="py-1.5 px-2 text-right text-ink-secondary">
              {openO} / {openP}
            </td>
            <td className="py-1.5 pl-2 text-micro text-ink-secondary">{e.note}</td>
          </tr>
        );
      })}
    </>
  );
}
