import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Calendar,
  CheckCircle2,
  Compass,
  Flag,
  Play,
  Plus,
  Users,
  X,
} from "lucide-react";
import {
  isTauriRuntime,
  listSquadronEventsFull,
  recordExpeditionCheckin,
  setSquadronEventSignup,
  setSquadronEventStatus,
  upsertSquadronEventFull,
  type EventWaypoint,
  type SquadronEventFull,
} from "../../lib/ipc";
import {
  computeRoleSlotFill,
  SQUADRON_EVENT_PRESETS,
  type EventPresetTemplate,
} from "../../lib/social/eventEngine";
import { useAppStore } from "../../store/appStore";
import { DiscordDispatchButton } from "./DiscordDispatchButton";

export interface SquadronEventsHubProps {
  cmdrName: string;
  onAarCreated?: () => void;
}

type FilterTab = "active" | "upcoming" | "completed" | "all";

export function SquadronEventsHub({ cmdrName, onAarCreated }: SquadronEventsHubProps) {
  const activeShip = useAppStore((s) => s.snapshot?.pilot.shipType ?? null);
  const currentSystem = useAppStore((s) => s.snapshot?.pilot.currentSystem ?? "HIP 88323");

  const [events, setEvents] = useState<SquadronEventFull[]>([]);
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<EventPresetTemplate>(SQUADRON_EVENT_PRESETS[0]);

  const [title, setTitle] = useState(SQUADRON_EVENT_PRESETS[0].defaultTitle);
  const [brief, setBrief] = useState(SQUADRON_EVENT_PRESETS[0].defaultBrief);
  const [stagingSystem, setStagingSystem] = useState(currentSystem);
  const [startsAt, setStartsAt] = useState(() => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 16));
  const [waypointText, setWaypointText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await listSquadronEventsFull(null);
      setEvents(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    void listen("squadron-events://updated", () => {
      void load();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [load]);

  const applyPreset = (preset: EventPresetTemplate) => {
    setSelectedPreset(preset);
    setTitle(preset.defaultTitle);
    setBrief(preset.defaultBrief);
    setComposerOpen(true);
  };

  const handleCreate = async () => {
    if (!title.trim()) {
      setErr("Event title is required.");
      return;
    }
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const waypoints: EventWaypoint[] = waypointText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((sys, idx) => ({
          seq: idx + 1,
          label: `WP${idx + 1}`,
          systemName: sys,
        }));

      const isoStart = startsAt.includes("T") ? `${startsAt}:00Z` : new Date().toISOString();
      await upsertSquadronEventFull({
        title: title.trim(),
        eventKind: selectedPreset.eventKind,
        division: selectedPreset.division,
        hostCmdr: cmdrName,
        status: "scheduled",
        stagingSystem: stagingSystem.trim() || null,
        brief: brief.trim(),
        startsAt: isoStart,
        modules: selectedPreset.modules,
        roleSlots: selectedPreset.roleSlots,
        waypoints,
      });
      setComposerOpen(false);
      setWaypointText("");
      setNotice(`Scheduled '${title.trim()}'.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const visibleEvents = useMemo(() => {
    return events.filter((ev) => {
      if (filterTab === "active") return ev.status === "live";
      if (filterTab === "upcoming") return ev.status === "scheduled" || ev.status === "draft";
      if (filterTab === "completed") return ev.status === "completed" || ev.status === "cancelled";
      return true;
    });
  }, [events, filterTab]);

  return (
    <div className="space-y-4 font-mono-tabular">
      {/* Quick-Create Domain Preset Strip */}
      <section className="relic-panel relic-hud-frame p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Calendar className="w-4 h-4 text-accent-hi" />
            <span>Dynamic Cross-Domain Squadron Events</span>
          </div>
          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-caption text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 cursor-pointer"
          >
            {composerOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{composerOpen ? "Close Composer" : "New Event"}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SQUADRON_EVENT_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => applyPreset(preset)}
              className={`px-2.5 py-1 border text-micro uppercase cursor-pointer transition-colors ${
                composerOpen && selectedPreset.key === preset.key
                  ? "border-accent bg-accent/18 text-accent-hi"
                  : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong"
              }`}
            >
              + {preset.label}
            </button>
          ))}
        </div>

        {composerOpen && (
          <div className="border-t border-hairline pt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-caption">
            <div className="space-y-1">
              <label className="text-micro uppercase text-ink-secondary block">Event Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
              />
            </div>
            <div className="space-y-1">
              <label className="text-micro uppercase text-ink-secondary block">
                Staging System &amp; Start (UTC)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={stagingSystem}
                  onChange={(e) => setStagingSystem(e.target.value)}
                  placeholder="HIP 88323"
                  className="flex-1 px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
                />
                <input
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="px-2 py-1.5 bg-surface-canvas border border-hairline text-ink"
                />
              </div>
            </div>
            <div className="space-y-1 md:col-span-2">
              <label className="text-micro uppercase text-ink-secondary block">Brief</label>
              <textarea
                rows={2}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
              />
            </div>
            {selectedPreset.key === "expedition" && (
              <div className="space-y-1 md:col-span-2">
                <label className="text-micro uppercase text-ink-secondary block">
                  Ordered Waypoint Systems (one system per line)
                </label>
                <textarea
                  rows={3}
                  value={waypointText}
                  onChange={(e) => setWaypointText(e.target.value)}
                  placeholder={"HIP 88323\nCalifornia Sector BV-Y c7\nMic Turner Base"}
                  className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
                />
              </div>
            )}
            <div className="md:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-3 py-1.5 border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCreate()}
                className="px-3 py-1.5 border border-accent bg-accent/18 text-accent-hi hover:bg-accent/28 cursor-pointer disabled:opacity-40"
              >
                Schedule Event
              </button>
            </div>
          </div>
        )}

        {notice && <div className="text-caption text-status-complete">{notice}</div>}
        {err && <div className="text-caption text-status-critical">{err}</div>}
      </section>

      {/* Filter Strip */}
      <div className="flex items-center gap-1.5 text-micro uppercase">
        {(["all", "active", "upcoming", "completed"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilterTab(tab)}
            className={`px-2.5 py-1 border cursor-pointer ${
              filterTab === tab
                ? "border-accent bg-accent/18 text-accent-hi"
                : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Event Roster */}
      {visibleEvents.length === 0 ? (
        <div className="relic-panel p-6 text-caption text-ink-tertiary">
          No squadron events in this filter. Pick a quick preset above to launch a Hauling Convoy,
          Mining Wing, Engineering Sprint, Trade Loop, or Waypoint Expedition.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleEvents.map((ev) => {
            const roleFills = computeRoleSlotFill(ev);
            return (
              <article
                key={ev.id}
                className="relic-panel relic-hud-frame p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-micro uppercase">
                      <span className="text-accent-hi">{ev.code}</span>
                      <span
                        className={`px-1.5 py-0.2 border ${
                          ev.status === "live"
                            ? "border-status-active/60 bg-status-active/15 text-status-active"
                            : ev.status === "completed"
                              ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                              : "border-hairline text-ink-secondary"
                        }`}
                      >
                        {ev.status}
                      </span>
                      <span className="text-ink-tertiary">
                        Host: CMDR {ev.hostCmdr} · {ev.startsAt.slice(0, 16)}Z
                      </span>
                      {ev.stagingSystem && (
                        <span className="text-ink-secondary">· Staging: {ev.stagingSystem}</span>
                      )}
                    </div>
                    <h3 className="text-sm font-display font-semibold text-ink">{ev.title}</h3>
                    {ev.brief && <p className="text-caption text-ink-secondary">{ev.brief}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {ev.status === "scheduled" && (
                      <button
                        type="button"
                        onClick={async () => {
                          await setSquadronEventStatus(ev.id, "live", false);
                          await load();
                        }}
                        className="px-2 py-1 border border-status-active/60 bg-status-active/15 text-micro uppercase text-status-active inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Go Live</span>
                      </button>
                    )}
                    {ev.status === "live" && (
                      <button
                        type="button"
                        onClick={async () => {
                          await setSquadronEventStatus(ev.id, "completed", true);
                          setNotice(`Concluded '${ev.title}' and drafted Flight Chronicle AAR.`);
                          onAarCreated?.();
                          await load();
                        }}
                        className="px-2 py-1 border border-status-complete/60 bg-status-complete/15 text-micro uppercase text-status-complete inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Conclude &amp; Draft AAR</span>
                      </button>
                    )}
                    <DiscordDispatchButton
                      title={`${ev.code}: ${ev.title}`}
                      description={`${ev.brief}\nStaging: ${ev.stagingSystem ?? "HIP 88323"} · Start: ${ev.startsAt}`}
                      feedKind="manual_ops"
                      buttonLabel="Discord"
                    />
                  </div>
                </div>

                {/* Live Module Progress Bars */}
                {ev.moduleProgress.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {ev.moduleProgress.map((mp) => {
                      const pct = Math.min(100, Math.round((mp.totalProgress / Math.max(1, mp.goalAmount)) * 100));
                      return (
                        <div
                          key={mp.moduleId}
                          className="border border-hairline bg-surface-canvas px-3 py-2 space-y-1"
                        >
                          <div className="flex items-center justify-between text-micro">
                            <span className="uppercase text-ink">{mp.label}</span>
                            <span className="text-accent-hi">
                              {mp.totalProgress.toLocaleString()} / {mp.goalAmount.toLocaleString()} {mp.unit} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 bg-surface-inset overflow-hidden">
                            <div
                              className="h-full bg-accent transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Wing Role Slots & RSVP */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline/70 text-micro">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-ink-secondary uppercase">
                      <Users className="w-3 h-3" />
                      <span>Going: {ev.goingCount}</span>
                    </span>
                    {roleFills.map((rf) => (
                      <button
                        key={rf.slotId}
                        type="button"
                        onClick={async () => {
                          await setSquadronEventSignup(ev.id, "going", rf.slotId, activeShip);
                          await load();
                        }}
                        className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:border-accent hover:text-ink cursor-pointer"
                        title={`RSVP Going as ${rf.label}${activeShip ? ` (${activeShip})` : ""}`}
                      >
                        {rf.label}: {rf.filled}/{rf.target}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(["going", "tentative", "declined"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={async () => {
                          await setSquadronEventSignup(ev.id, st, ev.roleSlots[0]?.slotId ?? null, activeShip);
                          await load();
                        }}
                        className={`px-2 py-0.5 border uppercase cursor-pointer ${
                          ev.rsvpStatus === st
                            ? "border-accent bg-accent/18 text-accent-hi"
                            : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Expedition Waypoint Check-In Ladder */}
                {ev.waypoints.length > 0 && (
                  <div className="pt-2 border-t border-hairline/70 space-y-1.5">
                    <div className="text-micro uppercase text-ink-secondary flex items-center gap-1">
                      <Compass className="w-3 h-3 text-accent-hi" />
                      <span>Expedition Waypoints ({ev.waypoints.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ev.waypoints.map((wp) => {
                        const count = ev.checkins.filter((c) => c.waypointSeq === wp.seq).length;
                        return (
                          <button
                            key={wp.seq}
                            type="button"
                            onClick={async () => {
                              await recordExpeditionCheckin(ev.id, wp.seq, "manual");
                              await load();
                            }}
                            className="px-2 py-1 border border-hairline bg-surface-canvas text-micro text-ink hover:border-accent inline-flex items-center gap-1.5 cursor-pointer"
                            title="Click to log waypoint check-in"
                          >
                            <Flag className="w-3 h-3 text-accent-hi" />
                            <span>
                              {wp.label}: {wp.systemName}
                            </span>
                            <span className="text-ink-tertiary">({count})</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
