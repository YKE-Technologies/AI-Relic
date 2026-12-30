/**
 * Plan 87 M87.2 — YKE Technologies Squadron Initiatives & Scheduled Events Panel.
 *
 * Elevates YTEC internal Community Goals ("Squadron Initiatives") into first-class
 * corporate mandates with 4-tier milestone progress, automatic local journal
 * attribution (hauling, missions, mining, exploration), sponsoring division tags,
 * and scheduled Squadron Events with RSVP controls.
 */

import { useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Compass,
  Flag,
  MapPin,
  Plus,
  Send,
  Sparkles,
  Target,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteSquadronEvent,
  deleteSquadronInitiative,
  setSquadronEventRsvp,
  upsertSquadronEvent,
  upsertSquadronInitiative,
} from "../../lib/ipc";
import {
  CORPORATE_DIVISIONS,
  computeInitiativeTier,
  resolveDivisionSpec,
  type CorporateDivisionId,
} from "../../lib/social/corporateDivisions";
import { shareOpsCardToComms } from "../../lib/comms/shareCard";
import type { SquadronEventRecord, SquadronInitiative } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { MagnitudeBarRow } from "../ui";

const ACTIVITY_LABELS: Record<string, string> = {
  colonization: "Depot Hauling",
  missions: "Faction Missions",
  mining: "Refined Mining",
  exploration: "Astrometry Survey",
  trade: "Exchange Liquidity",
  narrative: "Roleplay Mandate",
};

const EVENT_KIND_LABELS: Record<string, string> = {
  hauling_convoy: "Hauling Convoy",
  expedition: "Expedition",
  bgs_push: "BGS Support",
  survey: "Survey Wing",
  roleplay_assembly: "Corporate Assembly",
};

function shortDateTime(iso: string | null | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SquadronInitiativesPanel({
  initiatives,
  events,
  activeSystemName,
  cmdrName,
  onReload,
  onOpenChronicleForInitiative,
}: {
  initiatives: SquadronInitiative[];
  events: SquadronEventRecord[];
  activeSystemName: string;
  cmdrName: string;
  onReload: () => Promise<void>;
  onOpenChronicleForInitiative?: (initiativeId: string) => void;
}) {
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);

  const [showNewInit, setShowNewInit] = useState(false);
  const [showNewEvent, setShowNewEvent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Initiative draft
  const [initTitle, setInitTitle] = useState("");
  const [initBrief, setInitBrief] = useState("");
  const [initDivision, setInitDivision] = useState<CorporateDivisionId>("trailblazers");
  const [initSponsor, setInitSponsor] = useState("YKE Technologies");
  const [initActivity, setInitActivity] = useState("colonization");
  const [initSystem, setInitSystem] = useState(activeSystemName);
  const [initCommodity, setInitCommodity] = useState("");
  const [initTarget, setInitTarget] = useState("10000");

  // Event draft
  const [evtTitle, setEvtTitle] = useState("");
  const [evtKind, setEvtKind] = useState("hauling_convoy");
  const [evtDivision, setEvtDivision] = useState<CorporateDivisionId>("trailblazers");
  const [evtSystem, setEvtSystem] = useState(activeSystemName);
  const [evtStation, setEvtStation] = useState("");
  const [evtStartsAt, setEvtStartsAt] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600_000);
    return d.toISOString().slice(0, 16);
  });
  const [evtBrief, setEvtBrief] = useState("");
  const [evtInitId, setEvtInitId] = useState("");

  const handleCreateInitiative = async () => {
    if (!initTitle.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await upsertSquadronInitiative({
        title: initTitle.trim(),
        narrativeBrief: initBrief.trim(),
        division: initDivision,
        sponsorFaction: initSponsor.trim() || "YKE Technologies",
        activityKind: initActivity,
        targetSystem: initSystem.trim() || null,
        targetCommodity: initCommodity.trim() || null,
        targetAmount: Math.max(1, Number(initTarget) || 1000),
        createdBy: cmdrName,
      });
      setInitTitle("");
      setInitBrief("");
      setInitCommodity("");
      setShowNewInit(false);
      setNotice("Squadron Initiative chartered.");
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleInitiativeStatus = async (item: SquadronInitiative) => {
    setBusy(true);
    setErr(null);
    try {
      await upsertSquadronInitiative({
        id: item.id,
        code: item.code,
        title: item.title,
        narrativeBrief: item.narrativeBrief,
        division: item.division,
        sponsorFaction: item.sponsorFaction,
        activityKind: item.activityKind,
        targetSystem: item.targetSystem,
        targetCommodity: item.targetCommodity,
        targetAmount: item.targetAmount,
        unit: item.unit,
        manualProgress: item.manualProgress,
        status: item.status === "active" ? "completed" : "active",
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        createdBy: item.createdBy,
      });
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteInitiative = async (id: string) => {
    setBusy(true);
    try {
      await deleteSquadronInitiative(id);
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateEvent = async () => {
    if (!evtTitle.trim() || !evtStartsAt.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const iso = evtStartsAt.endsWith("Z")
        ? evtStartsAt
        : new Date(evtStartsAt).toISOString();
      await upsertSquadronEvent({
        title: evtTitle.trim(),
        eventKind: evtKind,
        division: evtDivision,
        hostCmdr: cmdrName,
        stagingSystem: evtSystem.trim() || null,
        stagingStation: evtStation.trim() || null,
        brief: evtBrief.trim(),
        startsAt: iso,
        rsvpStatus: "going",
        initiativeId: evtInitId || null,
      });
      setEvtTitle("");
      setEvtBrief("");
      setEvtStation("");
      setShowNewEvent(false);
      setNotice("Squadron Operation scheduled.");
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRsvp = async (evt: SquadronEventRecord, next: "going" | "tentative" | "none") => {
    try {
      await setSquadronEventRsvp(evt.id, next);
      await onReload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const handleShareInitiative = (item: SquadronInitiative) => {
    const tier = computeInitiativeTier(item.totalProgress, item.targetAmount);
    const div = resolveDivisionSpec(item.division);
    const summary = `${div.shortLabel} · ${item.sponsorFaction} — ${item.totalProgress.toLocaleString()} / ${item.targetAmount.toLocaleString()} ${item.unit} (${tier.pct}%, ${tier.tierLabel}).`;
    void shareOpsCardToComms({
      roomId: "channel:colony-ops",
      tag: item.code,
      title: item.title,
      summary,
      jumpView: "squadron",
    }).catch(() => {
      openCommsDrawer({
        roomId: "channel:colony-ops",
        roomKind: "channel",
        title: "#colony-ops",
        draft: `[${item.code}] ${item.title}: ${summary}`,
      });
    });
    setNotice(`Dispatched ${item.code} briefing to #colony-ops.`);
  };

  return (
    <div className="space-y-5">
      {err && (
        <div className="p-2.5 border border-status-critical/55 bg-status-critical/10 text-caption font-mono-tabular text-status-warning">
          {err}
        </div>
      )}
      {notice && (
        <div className="p-2.5 border border-accent/45 bg-accent/10 text-caption font-mono-tabular text-accent-hi flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Corporate Initiatives Section */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono-tabular">
            <Target className="w-4 h-4 text-accent-hi" />
            <h2 className="text-xs uppercase tracking-[0.16em] text-ink font-semibold">
              YKE Technologies Squadron Initiatives ({initiatives.length})
            </h2>
            <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary">
              Journal Auto-Attributed
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowNewInit((v) => !v)}
            className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro font-mono-tabular uppercase inline-flex items-center gap-1.5 cursor-pointer"
          >
            {showNewInit ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            <span>{showNewInit ? "Cancel" : "Charter Initiative"}</span>
          </button>
        </div>

        {showNewInit && (
          <div className="relic-panel p-4 space-y-3 font-mono-tabular">
            <div className="text-caption uppercase tracking-[0.14em] text-accent-hi">
              New Squadron Initiative (Internal YTEC Mandate)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-caption">
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Directive Title</span>
                <input
                  type="text"
                  value={initTitle}
                  onChange={(e) => setInitTitle(e.target.value)}
                  placeholder="e.g., Phase II Refinery Expansion in HIP 88323"
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Sponsoring Division</span>
                <select
                  value={initDivision}
                  onChange={(e) => {
                    const next = e.target.value as CorporateDivisionId;
                    setInitDivision(next);
                    setInitSponsor(resolveDivisionSpec(next).defaultSponsor);
                  }}
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                >
                  {CORPORATE_DIVISIONS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Sponsoring Faction</span>
                <input
                  type="text"
                  value={initSponsor}
                  onChange={(e) => setInitSponsor(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-micro text-ink-secondary uppercase">Tracked Activity</span>
                  <select
                    value={initActivity}
                    onChange={(e) => setInitActivity(e.target.value)}
                    className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                  >
                    {Object.entries(ACTIVITY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-micro text-ink-secondary uppercase">Target Goal</span>
                  <input
                    type="number"
                    min={1}
                    value={initTarget}
                    onChange={(e) => setInitTarget(e.target.value)}
                    className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                  />
                </label>
              </div>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Target System (Optional)</span>
                <input
                  type="text"
                  value={initSystem}
                  onChange={(e) => setInitSystem(e.target.value)}
                  placeholder="HIP 88323"
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Commodity Filter (Optional)</span>
                <input
                  type="text"
                  value={initCommodity}
                  onChange={(e) => setInitCommodity(e.target.value)}
                  placeholder="e.g., Steel, CMM Composite (blank = all)"
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
            </div>
            <label className="block space-y-1 text-caption">
              <span className="text-micro text-ink-secondary uppercase">Corporate Roleplay Brief</span>
              <textarea
                rows={2}
                value={initBrief}
                onChange={(e) => setInitBrief(e.target.value)}
                placeholder="Explain the operational objective and why this matters to YKE Technologies..."
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink font-sans text-xs focus:outline-none focus:border-accent"
              />
            </label>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy || !initTitle.trim()}
                onClick={() => void handleCreateInitiative()}
                className="px-3 py-1.5 border border-accent bg-accent/20 text-accent-hi hover:bg-accent/30 text-micro uppercase cursor-pointer disabled:opacity-40"
              >
                Publish Initiative
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
          {initiatives.map((item) => {
            const div = resolveDivisionSpec(item.division);
            const tier = computeInitiativeTier(item.totalProgress, item.targetAmount);
            const isComplete = item.status === "completed" || tier.complete;
            return (
              <article
                key={item.id}
                className={`relic-panel relic-hud-frame p-4 flex flex-col justify-between gap-3 ${
                  isComplete ? "border-status-complete/45" : ""
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2 font-mono-tabular">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary">
                        {item.code}
                      </span>
                      <span className={`px-1.5 py-0.5 text-micro uppercase border ${div.badgeClass}`}>
                        {div.shortLabel}
                      </span>
                      <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-panel text-ink-secondary">
                        {ACTIVITY_LABELS[item.activityKind] ?? item.activityKind}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 text-micro uppercase border ${
                          item.synced
                            ? "border-status-complete/50 bg-status-complete/12 text-status-complete"
                            : "border-hairline bg-surface-canvas text-ink-tertiary"
                        }`}
                      >
                        {item.synced ? "YTEC Cloud" : "Local Only"}
                      </span>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 text-micro uppercase border ${
                        isComplete
                          ? "border-status-complete/55 bg-status-complete/15 text-status-complete"
                          : "border-accent/55 bg-accent/14 text-accent-hi"
                      }`}
                    >
                      {tier.tierLabel}
                    </span>
                  </div>

                  <h3 className="text-sm font-semibold text-ink leading-snug">
                    {item.title}
                  </h3>

                  {item.narrativeBrief && (
                    <p className="relic-prose text-xs text-ink-secondary leading-relaxed">
                      {item.narrativeBrief}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro font-mono-tabular text-ink-tertiary">
                    <span className="inline-flex items-center gap-1">
                      <Flag className="w-3 h-3 text-accent-hi" />
                      <span>{item.sponsorFaction}</span>
                    </span>
                    {item.targetSystem && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-accent-hi" />
                        <span>{item.targetSystem}</span>
                      </span>
                    )}
                    {item.targetCommodity && (
                      <span>Commodity: {item.targetCommodity}</span>
                    )}
                  </div>
                </div>

                {/* 4-Tier Magnitude Progress Bar */}
                <div className="space-y-2">
                  <div className="border border-hairline bg-surface-canvas">
                    <MagnitudeBarRow
                      pct={tier.pct}
                      tone={isComplete ? "complete" : "accent"}
                      thresholdPct={75}
                      thresholdTitle="Tier III Milestone (75%)"
                      left={
                        <span className="text-caption text-ink">
                          {item.totalProgress.toLocaleString()} /{" "}
                          {item.targetAmount.toLocaleString()} {item.unit}
                        </span>
                      }
                      right={
                        <span className="text-caption font-semibold text-accent-hi">
                          {tier.pct.toFixed(1)}%
                        </span>
                      }
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular text-ink-tertiary">
                    <span>
                      You: {item.autoProgress.toLocaleString()} {item.unit}
                      {(item.remoteContribProgress ?? 0) > 0
                        ? ` · Wing: +${(item.remoteContribProgress ?? 0).toLocaleString()}`
                        : ""}
                      {item.manualProgress > 0
                        ? ` · Adj: +${item.manualProgress.toLocaleString()}`
                        : ""}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {onOpenChronicleForInitiative && (
                        <button
                          type="button"
                          onClick={() => onOpenChronicleForInitiative(item.id)}
                          className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 cursor-pointer"
                        >
                          Log Entry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleShareInitiative(item)}
                        className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 inline-flex items-center gap-1 cursor-pointer"
                        title="Share mandate update to #colony-ops"
                      >
                        <Send className="w-3 h-3" />
                        <span>Brief</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleInitiativeStatus(item)}
                        className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-complete hover:border-status-complete/55 inline-flex items-center gap-1 cursor-pointer"
                        title="Toggle Completed / Active"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{item.status === "active" ? "Complete" : "Reopen"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteInitiative(item.id)}
                        className="p-1 border border-hairline bg-surface-canvas text-ink-tertiary hover:text-status-warning hover:border-status-critical/55 cursor-pointer"
                        title="Delete initiative"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Upcoming Squadron Events & Assemblies */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-mono-tabular">
            <Calendar className="w-4 h-4 text-accent-hi" />
            <h2 className="text-xs uppercase tracking-[0.16em] text-ink font-semibold">
              Squadron Operations &amp; Events ({events.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowNewEvent((v) => !v)}
            className="px-2.5 py-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-accent-hi hover:border-accent/55 text-micro font-mono-tabular uppercase inline-flex items-center gap-1.5 cursor-pointer"
          >
            {showNewEvent ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            <span>{showNewEvent ? "Cancel" : "Schedule Operation"}</span>
          </button>
        </div>

        {showNewEvent && (
          <div className="relic-panel p-4 space-y-3 font-mono-tabular text-caption">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Operation Title</span>
                <input
                  type="text"
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  placeholder="e.g., HIP 88323 Weekend Bulk Convoy"
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Operation Kind</span>
                <select
                  value={evtKind}
                  onChange={(e) => setEvtKind(e.target.value)}
                  className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                >
                  {Object.entries(EVENT_KIND_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Start (Local / UTC)</span>
                <input
                  type="datetime-local"
                  value={evtStartsAt}
                  onChange={(e) => setEvtStartsAt(e.target.value)}
                  className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Staging System</span>
                <input
                  type="text"
                  value={evtSystem}
                  onChange={(e) => setEvtSystem(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Staging Station / Carrier</span>
                <input
                  type="text"
                  value={evtStation}
                  onChange={(e) => setEvtStation(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-micro text-ink-secondary uppercase">Division / Initiative</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={evtDivision}
                    onChange={(e) => setEvtDivision(e.target.value as CorporateDivisionId)}
                    className="px-1.5 py-1.5 bg-surface-canvas border border-hairline text-ink text-micro focus:outline-none focus:border-accent"
                  >
                    {CORPORATE_DIVISIONS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.shortLabel}
                      </option>
                    ))}
                  </select>
                  <select
                    value={evtInitId}
                    onChange={(e) => setEvtInitId(e.target.value)}
                    className="px-1.5 py-1.5 bg-surface-canvas border border-hairline text-ink text-micro focus:outline-none focus:border-accent"
                  >
                    <option value="">No Initiative</option>
                    {initiatives.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.code}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
            </div>
            <textarea
              rows={2}
              value={evtBrief}
              onChange={(e) => setEvtBrief(e.target.value)}
              placeholder="Briefing notes, ship recommendations, or roleplay context..."
              className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink font-sans text-xs focus:outline-none focus:border-accent"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy || !evtTitle.trim()}
                onClick={() => void handleCreateEvent()}
                className="px-3 py-1.5 border border-accent bg-accent/20 text-accent-hi hover:bg-accent/30 text-micro uppercase cursor-pointer disabled:opacity-40"
              >
                Save Operation
              </button>
            </div>
          </div>
        )}

        {events.length === 0 ? (
          <div className="relic-panel p-4 flex flex-wrap items-center justify-between gap-3 text-caption font-mono-tabular text-ink-secondary">
            <span className="inline-flex items-center gap-2">
              <Compass className="w-4 h-4 text-accent-hi" />
              <span>
                No squadron operations scheduled yet. Plan a hauling convoy, XPA survey wing, or corporate assembly above.
              </span>
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {events.map((evt) => {
              const div = resolveDivisionSpec(evt.division);
              return (
                <div
                  key={evt.id}
                  className="relic-panel p-3.5 space-y-2 font-mono-tabular"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-1.5 py-0.5 text-micro uppercase border ${div.badgeClass}`}>
                          {div.shortLabel}
                        </span>
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary">
                          {EVENT_KIND_LABELS[evt.eventKind] ?? evt.eventKind}
                        </span>
                        <span className="text-micro text-accent-hi">
                          {shortDateTime(evt.startsAt)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-micro uppercase border ${
                            evt.synced
                              ? "border-status-complete/50 bg-status-complete/12 text-status-complete"
                              : "border-hairline bg-surface-canvas text-ink-tertiary"
                          }`}
                        >
                          {evt.synced ? "Synced" : "Local"}
                        </span>
                        {((evt.goingCount ?? 0) > 0 || (evt.tentativeCount ?? 0) > 0) && (
                          <span className="px-1.5 py-0.5 text-micro border border-hairline bg-surface-panel text-ink">
                            {evt.goingCount ?? 0} Going · {evt.tentativeCount ?? 0} Tentative
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-ink">{evt.title}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteSquadronEvent(evt.id).then(onReload)}
                      className="p-1 border border-hairline bg-surface-canvas text-ink-tertiary hover:text-status-warning cursor-pointer"
                      title="Delete event"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  {evt.brief && (
                    <p className="text-xs font-sans text-ink-secondary leading-snug">
                      {evt.brief}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-hairline/70 text-micro">
                    <span className="text-ink-tertiary inline-flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-accent-hi" />
                      <span>
                        Host: CMDR {evt.hostCmdr}
                        {evt.stagingSystem ? ` · ${evt.stagingSystem}` : ""}
                        {evt.stagingStation ? ` (${evt.stagingStation})` : ""}
                      </span>
                    </span>
                    <div className="flex items-center gap-1">
                      {(["going", "tentative"] as const).map((status) => {
                        const active = evt.rsvpStatus === status;
                        return (
                          <button
                            key={status}
                            type="button"
                            onClick={() => void handleRsvp(evt, active ? "none" : status)}
                            className={`px-2 py-0.5 border uppercase cursor-pointer ${
                              active
                                ? status === "going"
                                  ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                                  : "border-status-active/60 bg-status-active/15 text-status-active"
                                : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                            }`}
                          >
                            {status}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
