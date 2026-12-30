/**
 * Plan 87 M87.3 — YKE Technologies Commander Dossier Corporate Service Banner.
 *
 * Surfaces corporate division affiliation, earned rank & service recognitions
 * (Plan 78), active YTEC initiatives, and pinned Commander Flight Logs (Plan 87)
 * right at the top of Profile so the page reads like an authentic YTEC
 * Executive Dossier rather than a raw settings form.
 */

import { useEffect, useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  Compass,
  Pin,
  Shield,
  Target,
} from "lucide-react";
import { applyPageSubTab } from "../../lib/bridge/controlBridge";
import {
  getCorporationOverview,
  getSquadronRoleplayBundle,
} from "../../lib/ipc";
import {
  inferDivisionForProfile,
  resolveDivisionSpec,
} from "../../lib/social/corporateDivisions";
import type {
  CorporationOverview,
  SquadronRoleplayBundle,
  UserProfile,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";

export function CommanderDossierBanner({
  profile,
}: {
  profile: UserProfile;
}) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const pilot = useAppStore((s) => s.snapshot?.pilot ?? null);
  const [corp, setCorp] = useState<CorporationOverview | null>(null);
  const [roleplay, setRoleplay] = useState<SquadronRoleplayBundle | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      getCorporationOverview("all").catch(() => null),
      getSquadronRoleplayBundle().catch(() => null),
    ]).then(([c, r]) => {
      if (cancelled) return;
      if (c) setCorp(c);
      if (r) setRoleplay(r);
    });
    return () => {
      cancelled = true;
    };
  }, [profile.cmdrName]);

  const division = useMemo(
    () => inferDivisionForProfile(profile.squadronTitle, profile.role),
    [profile.squadronTitle, profile.role]
  );

  const cmdrNorm = profile.cmdrName.trim().toLowerCase();
  const latestPromotion = useMemo(
    () =>
      (corp?.promotions ?? []).find(
        (p) => p.targetCmdr.trim().toLowerCase() === cmdrNorm
      ) ?? null,
    [corp?.promotions, cmdrNorm]
  );
  const myRecognitions = useMemo(
    () =>
      (corp?.recognitions ?? [])
        .filter((r) => r.targetCmdr.trim().toLowerCase() === cmdrNorm)
        .slice(0, 4),
    [corp?.recognitions, cmdrNorm]
  );
  const pinnedLogs = useMemo(
    () => (roleplay?.flightLogs ?? []).filter((l) => l.pinned).slice(0, 2),
    [roleplay?.flightLogs]
  );

  const openSquadronTab = (tab: "initiatives" | "chronicle" | "contributions") => {
    applyPageSubTab("squadron", tab);
    setActiveView("squadron");
  };

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Shield className="w-4 h-4 text-accent-hi shrink-0" />
          <span className="text-xs uppercase tracking-[0.16em] text-ink font-semibold">
            YKE Technologies Service Dossier
          </span>
          <span className={`px-2 py-0.5 text-micro uppercase border ${division.badgeClass}`}>
            {division.shortLabel}
          </span>
          {(latestPromotion?.toRank || corp?.inGameSquadronRankName) && (
            <span className="px-2 py-0.5 text-micro uppercase border border-status-complete/45 bg-status-complete/12 text-status-complete">
              Rank: {latestPromotion?.toRank ?? corp?.inGameSquadronRankName}
            </span>
          )}
          <span className="px-2 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary">
            Peace is Paramount
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-micro uppercase">
          <button
            type="button"
            onClick={() => openSquadronTab("initiatives")}
            className="px-2.5 py-1 border border-accent/55 bg-accent/14 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 cursor-pointer"
          >
            <Target className="w-3 h-3" />
            <span>
              Initiatives ({roleplay?.activeInitiativeCount ?? 0})
            </span>
          </button>
          <button
            type="button"
            onClick={() => openSquadronTab("chronicle")}
            className="px-2.5 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 inline-flex items-center gap-1 cursor-pointer"
          >
            <BookOpen className="w-3 h-3" />
            <span>Write Flight Log</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-caption">
        {/* Division Mandate */}
        <div className="bg-surface-canvas border border-hairline p-3 space-y-1">
          <div className="text-micro uppercase tracking-[0.12em] text-ink-tertiary inline-flex items-center gap-1">
            <Compass className="w-3 h-3 text-accent-hi" />
            <span>Division Assignment</span>
          </div>
          <div className="text-xs font-semibold text-ink">{division.name}</div>
          <div className="text-micro font-sans text-ink-secondary leading-snug">
            {division.charterFocus}
          </div>
        </div>

        {/* Active Flagship & Assignment */}
        <div className="bg-surface-canvas border border-hairline p-3 space-y-1">
          <div className="text-micro uppercase tracking-[0.12em] text-ink-tertiary">
            Active Vessel &amp; Posting
          </div>
          <div className="text-xs font-semibold text-accent-hi truncate">
            {pilot?.shipType || "Vessel Telemetry Standby"}
            {pilot?.shipName ? ` · "${pilot.shipName}"` : ""}
          </div>
          <div className="text-micro text-ink-secondary truncate">
            {pilot?.currentSystem || "HIP 88323"}
            {pilot?.dockedStation ? ` · Docked ${pilot.dockedStation}` : ""} ·{" "}
            {profile.shipCargoCapacity} t ({profile.defaultPadSize})
          </div>
        </div>

        {/* Service Recognitions */}
        <div className="bg-surface-canvas border border-hairline p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-[0.12em] text-ink-tertiary">
            <span className="inline-flex items-center gap-1">
              <Award className="w-3 h-3 text-status-active" />
              <span>Service Recognitions</span>
            </span>
            <button
              type="button"
              onClick={() => openSquadronTab("contributions")}
              className="text-accent-hi hover:underline cursor-pointer"
            >
              Ledger
            </button>
          </div>
          {myRecognitions.length === 0 ? (
            <div className="text-micro font-sans text-ink-secondary leading-snug">
              No formal commendations logged yet. Record awards in Squadron → Corp Ledger.
            </div>
          ) : (
            <div className="flex flex-wrap gap-1">
              {myRecognitions.map((rec) => (
                <span
                  key={rec.id}
                  title={rec.note || rec.title}
                  className="px-1.5 py-0.5 text-micro border border-status-active/50 bg-status-active/12 text-status-active"
                >
                  {rec.title}
                  {rec.periodLabel ? ` (${rec.periodLabel})` : ""}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pinned Flight Log Highlights */}
      {pinnedLogs.length > 0 && (
        <div className="pt-2 border-t border-hairline/70 space-y-1.5">
          <div className="flex items-center justify-between text-micro uppercase tracking-[0.12em] text-ink-tertiary">
            <span className="inline-flex items-center gap-1">
              <Pin className="w-3 h-3 text-status-active" />
              <span>Pinned Commander Flight Logs</span>
            </span>
            <button
              type="button"
              onClick={() => openSquadronTab("chronicle")}
              className="text-accent-hi hover:underline cursor-pointer"
            >
              Open Full Chronicle →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pinnedLogs.map((entry) => {
              const entryDiv = resolveDivisionSpec(entry.division);
              return (
                <div
                  key={entry.id}
                  className="bg-surface-canvas border border-hairline p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-micro">
                    <span className="font-semibold text-ink truncate">
                      {entry.title}
                    </span>
                    <span className={`px-1 py-0.2 border shrink-0 ${entryDiv.badgeClass}`}>
                      {entryDiv.shortLabel}
                    </span>
                  </div>
                  <p className="relic-prose text-micro text-ink-secondary line-clamp-2 leading-relaxed">
                    {entry.body}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
