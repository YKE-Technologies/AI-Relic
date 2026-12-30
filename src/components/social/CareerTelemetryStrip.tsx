import { useEffect, useState } from "react";
import {
  getMultiDisciplineStats,
  type MultiDisciplineStats,
} from "../../lib/ipc";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import type { UserProfile } from "../../lib/types";

interface CareerTelemetryStripProps {
  profile: UserProfile;
}

/**
 * Plan 67 M67.1 — Multi-Discipline Career Telemetry relocated from Roster to Profile
 * directly above CareerDashboardPanel.
 */
export function CareerTelemetryStrip({ profile }: CareerTelemetryStripProps) {
  const [disciplineStats, setDisciplineStats] =
    useState<MultiDisciplineStats | null>(null);
  const [disciplineLoadErr, setDisciplineLoadErr] = useState<string | null>(
    null
  );

  useEffect(() => {
    let cancelled = false;
    void getMultiDisciplineStats()
      .then((stats) => {
        if (!cancelled) {
          setDisciplineStats(stats);
          setDisciplineLoadErr(null);
        }
      })
      .catch((err) => {
        logSilentError("profile:getMultiDisciplineStats", err);
        if (!cancelled) {
          setDisciplineLoadErr("Couldn't load career telemetry.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (disciplineLoadErr && !disciplineStats) {
    return (
      <div className="bg-surface-panel border border-status-warning/40 p-3 text-xs font-mono-tabular text-status-warning">
        {disciplineLoadErr}
      </div>
    );
  }

  if (!disciplineStats) return null;

  return (
    <div className="bg-surface-panel border border-hairline p-4 space-y-2.5 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs uppercase tracking-[0.14em] text-ink">
          Multi-Discipline Career Telemetry
        </div>
        <span className="text-micro text-ink-secondary">
          Role Posture:{" "}
          <strong className="text-accent-hi uppercase">
            {profile.authProvider === "discord_ytec"
              ? profile.approved
                ? `Global ${profile.role}`
                : "Global Pending Approval"
              : "Local Architect (Offline Sandbox)"}
          </strong>
        </span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-caption">
        <div className="p-2.5 bg-surface-canvas border border-hairline space-y-0.5">
          <div className="text-micro uppercase text-ink-secondary">
            Colony Hauling
          </div>
          <div className="text-sm font-semibold text-status-complete">
            {disciplineStats.colonyTons.toLocaleString()} t
          </div>
          <div className="text-micro text-ink-tertiary">
            {disciplineStats.colonyDeliveries} runs ·{" "}
            {disciplineStats.colonyBuiltSlots} built
          </div>
        </div>
        <div className="p-2.5 bg-surface-canvas border border-hairline space-y-0.5">
          <div className="text-micro uppercase text-ink-secondary">
            Mining &amp; Rhino
          </div>
          <div className="text-sm font-semibold text-status-active">
            {disciplineStats.miningRefinedTons.toLocaleString()} t
          </div>
          <div className="text-micro text-ink-tertiary">
            {disciplineStats.miningRawCollected} raw ·{" "}
            {disciplineStats.miningCoresCracked} cores
          </div>
        </div>
        <div className="p-2.5 bg-surface-canvas border border-hairline space-y-0.5">
          <div className="text-micro uppercase text-ink-secondary">
            Trade Cashflow
          </div>
          <div
            className={`text-sm font-semibold ${
              disciplineStats.tradeNetCredits >= 0
                ? "text-accent-hi"
                : "text-status-warning"
            }`}
          >
            {Math.abs(disciplineStats.tradeNetCredits) >= 1_000_000
              ? `${(disciplineStats.tradeNetCredits / 1_000_000).toFixed(1)}M cr`
              : `${disciplineStats.tradeNetCredits.toLocaleString()} cr`}
          </div>
          <div className="text-micro text-ink-tertiary">
            {disciplineStats.tradeTransactions} trades logged
          </div>
        </div>
        <div className="p-2.5 bg-surface-canvas border border-hairline space-y-0.5">
          <div className="text-micro uppercase text-ink-secondary">
            Exploration &amp; Exo
          </div>
          <div className="text-sm font-semibold text-ink">
            {disciplineStats.explorationScans.toLocaleString()} scans
          </div>
          <div className="text-micro text-ink-tertiary">
            {disciplineStats.explorationMappings} DSS ·{" "}
            {disciplineStats.explorationExobiology} exo
          </div>
        </div>
      </div>
    </div>
  );
}
