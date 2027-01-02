import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  CheckCircle2,
  Dna,
  Flame,
  Microscope,
  Plus,
  RefreshCw,
} from "lucide-react";
import {
  isTauriRuntime,
  listBarnacleSites,
  logBarnacleHarvestReport,
  type BarnacleSiteRecord,
} from "../../lib/ipc";
import {
  BARNACLE_MATRIX_ENVELOPE,
  CLASSIC_BARNACLE_ENVELOPE,
  evaluateBodyBarnacleViability,
  type BarnacleMorphology,
} from "../../lib/science/barnacleViability";
import { useAppStore } from "../../store/appStore";

type XenoSubTab = "viability" | "depletion" | "envelope";

const STATUS_BADGE: Record<string, string> = {
  active: "border-status-complete/60 bg-status-complete/15 text-status-complete",
  stressed: "border-status-active/60 bg-status-active/15 text-status-active",
  depleted: "border-status-critical/60 bg-status-critical/15 text-status-critical",
  recovering: "border-accent/60 bg-accent/15 text-accent-hi",
};

const CANONN_BODY_HIST = [
  { label: "Icy body", count: 27, pct: 60 },
  { label: "Rocky body", count: 8, pct: 18 },
  { label: "High metal content world", count: 5, pct: 11 },
  { label: "Rocky Ice world", count: 5, pct: 11 },
];

const CANONN_ATMO_HIST = [
  { label: "Thin Argon", count: 10 },
  { label: "Thin Neon", count: 9 },
  { label: "Thin Neon-rich", count: 8 },
  { label: "Thin Ammonia", count: 6 },
  { label: "Thin Carbon dioxide", count: 3 },
  { label: "Thin Methane", count: 3 },
  { label: "Thin Sulphur dioxide", count: 3 },
  { label: "Thin Nitrogen / Oxygen / Water", count: 3 },
];

export function XenobiologyPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const [subTab, setSubTab] = useState<XenoSubTab>("viability");
  const [morphology, setMorphology] = useState<BarnacleMorphology>("classic_barnacle");
  const [sites, setSites] = useState<BarnacleSiteRecord[]>([]);
  const [loading, setLoading] = useState(false);

  // Harvest report form state
  const [reportSiteId, setReportSiteId] = useState("");
  const [spikes, setSpikes] = useState("6");
  const [alloys, setAlloys] = useState("4");
  const [statusDraft, setStatusDraft] = useState<"active" | "stressed" | "depleted" | "recovering">("active");
  const [notes, setNotes] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const loadSites = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await listBarnacleSites();
      setSites(rows);
      if (rows[0] && !reportSiteId) setReportSiteId(rows[0].siteId);
    } finally {
      setLoading(false);
    }
  }, [reportSiteId]);

  useEffect(() => {
    void loadSites();
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    void listen("barnacles://updated", () => {
      void loadSites();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [loadSites]);

  const activeEnvelope =
    morphology === "barnacle_matrix" ? BARNACLE_MATRIX_ENVELOPE : CLASSIC_BARNACLE_ENVELOPE;

  const landableEvaluations = useMemo(() => {
    const bodies = (snapshot?.bodies ?? []).filter((b) => b.landable);
    return bodies
      .map((b) => ({
        body: b,
        verdict: evaluateBodyBarnacleViability(
          {
            name: b.name,
            bodyType: b.subType ?? b.bodyType,
            landable: b.landable,
            surfaceTempK: b.surfaceTempK ?? null,
            gravityG: b.gravityG ?? null,
            atmosphereType: b.atmosphereType ?? null,
            volcanismType: b.volcanismType ?? null,
            // HIP 88323 is ~420 LY from nearest Barnacle nebula (Pleiades)
            distanceToNearestNebulaLy:
              snapshot?.systemAddress === 560182888811 ? 420 : null,
          },
          activeEnvelope
        ),
      }))
      .sort((a, b) => b.verdict.score - a.verdict.score);
  }, [snapshot, activeEnvelope]);

  const stats = useMemo(() => {
    let viable = 0;
    let tooHot = 0;
    let tooCold = 0;
    for (const row of landableEvaluations) {
      if (row.verdict.viable) viable++;
      if (row.verdict.tooHot) tooHot++;
      if (row.verdict.tooCold) tooCold++;
    }
    return { total: landableEvaluations.length, viable, tooHot, tooCold };
  }, [landableEvaluations]);

  const handleLogReport = async () => {
    if (!reportSiteId) return;
    await logBarnacleHarvestReport({
      siteId: reportSiteId,
      spikesHarvested: Math.max(0, Number(spikes) || 0),
      metaAlloysYielded: Math.max(0, Number(alloys) || 0),
      reportedStatus: statusDraft,
      notes: notes.trim(),
    });
    setNotes("");
    setNotice("Logged Meta-Alloy harvest & depletion observation.");
    await loadSites();
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas font-mono-tabular">
      <header className="border-b border-hairline bg-surface-panel/95 px-5 lg:px-7 pt-3.5 pb-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Dna className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Xenobiology · Thargoid Barnacle Survey &amp; Meta-Alloy Depletion</span>
            </h1>
            <p className="text-caption text-ink-secondary">
              Empirical Canonn habitat envelopes, private Meta-Alloy overharvesting ledger, and{" "}
              {snapshot?.systemName || "HIP 88323"} planetary viability audit.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-micro uppercase">
            {(
              [
                ["viability", `${snapshot?.systemName || "HIP 88323"} Viability (${stats.total})`],
                ["depletion", `Meta-Alloy Ledger (${sites.length})`],
                ["envelope", "Canonn Empirical Data (N=57)"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`px-2.5 py-1 border cursor-pointer ${
                  subTab === id
                    ? "border-accent bg-accent/18 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-5 lg:p-7">
        <div className="max-w-[1440px] mx-auto space-y-4">
          {subTab === "viability" && (
            <>
              <div className="relic-panel relic-hud-frame p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs uppercase tracking-[0.14em] text-ink flex items-center gap-2">
                    <Microscope className="w-4 h-4 text-accent-hi" />
                    <span>
                      {snapshot?.systemName || "HIP 88323"} Verdict ({morphology === "classic_barnacle" ? "Classic Meta-Alloy Barnacle" : "Barnacle Matrix"})
                    </span>
                  </div>
                  <p className="text-caption text-ink-secondary max-w-3xl">
                    {stats.tooHot > 0
                      ? `${stats.tooHot} of ${stats.total} landable worlds exceed the ${activeEnvelope.maxTempK} K thermal ceiling. `
                      : ""}
                    {snapshot?.systemAddress === 560182888811
                      ? "Outer BC-cluster rocky/icy moons sit inside the thermal & gravity window, but HIP 88323 lies ~420 LY outside known Barnacle-bearing nebula corridors (Pleiades/California/Witch Head/Coalsack)."
                      : `${stats.viable} landable worlds score >= 70/100 against the selected habitat envelope.`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-micro uppercase">
                  <button
                    type="button"
                    onClick={() => setMorphology("classic_barnacle")}
                    className={`px-2.5 py-1 border cursor-pointer ${
                      morphology === "classic_barnacle"
                        ? "border-accent bg-accent/18 text-accent-hi"
                        : "border-hairline bg-surface-canvas text-ink-secondary"
                    }`}
                  >
                    Classic (120–500 K)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMorphology("barnacle_matrix")}
                    className={`px-2.5 py-1 border cursor-pointer ${
                      morphology === "barnacle_matrix"
                        ? "border-accent bg-accent/18 text-accent-hi"
                        : "border-hairline bg-surface-canvas text-ink-secondary"
                    }`}
                  >
                    Matrix (Thin Atmo · 0.036–0.63g)
                  </button>
                </div>
              </div>

              <div className="border border-hairline bg-surface-panel overflow-x-auto">
                <table className="w-full text-left border-collapse text-caption">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-inset text-micro uppercase text-ink-secondary">
                      <th className="py-2 px-3">Body</th>
                      <th className="py-2 px-3">Class</th>
                      <th className="py-2 px-3 text-right">Temp</th>
                      <th className="py-2 px-3 text-right">Gravity</th>
                      <th className="py-2 px-3">Atmosphere</th>
                      <th className="py-2 px-3 text-right">Score</th>
                      <th className="py-2 px-3">Assessment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {landableEvaluations.map(({ body, verdict }) => (
                      <tr key={body.bodyId} className="hover:bg-surface-elevated/40">
                        <td className="py-2 px-3 font-semibold text-ink whitespace-nowrap">
                          {body.name}
                        </td>
                        <td className="py-2 px-3 text-ink-secondary whitespace-nowrap">
                          {body.subType ?? body.bodyType}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {body.surfaceTempK != null ? `${Math.round(body.surfaceTempK)} K` : "--"}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {body.gravityG != null
                            ? `${body.gravityG.toFixed(2)} g`
                            : "--"}
                        </td>
                        <td className="py-2 px-3 text-ink-secondary">
                          {body.atmosphereType || "None"}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold">
                          <span
                            className={
                              verdict.viable
                                ? "text-status-complete"
                                : verdict.tooHot
                                  ? "text-status-critical"
                                  : "text-status-active"
                            }
                          >
                            {verdict.score}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-micro text-ink-secondary">
                          {verdict.tooHot ? (
                            <span className="inline-flex items-center gap-1 text-status-critical">
                              <Flame className="w-3 h-3 shrink-0" />
                              <span>{verdict.reasons[0]}</span>
                            </span>
                          ) : verdict.viable ? (
                            <span className="inline-flex items-center gap-1 text-status-complete">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>Within physical envelope</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-ink-secondary">
                              <AlertTriangle className="w-3 h-3 shrink-0 text-status-active" />
                              <span>{verdict.reasons[0] ?? "Marginal"}</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {subTab === "depletion" && (
            <div className="space-y-4">
              <div className="relic-panel relic-hud-frame p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs uppercase tracking-[0.14em] text-ink">
                    Log Meta-Alloy Harvest / Overharvest Observation
                  </span>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void loadSites()}
                    className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-2 text-caption">
                  <select
                    value={reportSiteId}
                    onChange={(e) => setReportSiteId(e.target.value)}
                    className="md:col-span-2 px-2 py-1.5 bg-surface-canvas border border-hairline text-ink"
                  >
                    {sites.map((s) => (
                      <option key={s.siteId} value={s.siteId}>
                        {s.bodyName} ({s.nebulaRegion})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={spikes}
                    onChange={(e) => setSpikes(e.target.value)}
                    placeholder="Spikes harvested"
                    className="px-2 py-1.5 bg-surface-canvas border border-hairline text-ink"
                  />
                  <input
                    type="number"
                    min={0}
                    value={alloys}
                    onChange={(e) => setAlloys(e.target.value)}
                    placeholder="Meta-Alloys yielded"
                    className="px-2 py-1.5 bg-surface-canvas border border-hairline text-ink"
                  />
                  <select
                    value={statusDraft}
                    onChange={(e) =>
                      setStatusDraft(
                        e.target.value as "active" | "stressed" | "depleted" | "recovering"
                      )
                    }
                    className="px-2 py-1.5 bg-surface-canvas border border-hairline text-ink"
                  >
                    <option value="active">Active (Ripe)</option>
                    <option value="stressed">Stressed (Thinning)</option>
                    <option value="depleted">Depleted (Overharvested)</option>
                    <option value="recovering">Recovering</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-caption">
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Field notes (spike regrowth, instance state, CMDR traffic)..."
                    className="flex-1 min-w-[220px] px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => void handleLogReport()}
                    className="px-3 py-1.5 border border-accent bg-accent/18 text-accent-hi hover:bg-accent/28 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Log Observation</span>
                  </button>
                </div>
                {notice && <div className="text-micro text-status-complete">{notice}</div>}
              </div>

              <div className="border border-hairline bg-surface-panel overflow-x-auto">
                <table className="w-full text-left border-collapse text-caption">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-inset text-micro uppercase text-ink-secondary">
                      <th className="py-2 px-3">Site / Body</th>
                      <th className="py-2 px-3">Nebula</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3 text-right">Temp / Grav</th>
                      <th className="py-2 px-3 text-right">7d Spikes</th>
                      <th className="py-2 px-3 text-right">7d Alloys</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {sites.map((s) => (
                      <tr key={s.siteId} className="hover:bg-surface-elevated/40">
                        <td className="py-2 px-3">
                          <div className="font-semibold text-ink">{s.bodyName}</div>
                          <div className="text-micro text-ink-tertiary">
                            {s.latitudeDeg != null && s.longitudeDeg != null
                              ? `${s.latitudeDeg.toFixed(2)}°, ${s.longitudeDeg.toFixed(2)}°`
                              : s.systemName}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-ink-secondary">{s.nebulaRegion}</td>
                        <td className="py-2 px-3 text-ink-secondary">{s.bodyType}</td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {s.surfaceTempK != null ? `${Math.round(s.surfaceTempK)} K` : "--"} ·{" "}
                          {s.gravityG != null ? `${s.gravityG.toFixed(2)} g` : "--"}
                        </td>
                        <td className="py-2 px-3 text-right text-ink">{s.spikes7d}</td>
                        <td className="py-2 px-3 text-right text-accent-hi font-semibold">
                          {s.metaAlloys7d} t
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-1.5 py-0.5 border text-micro uppercase ${
                              STATUS_BADGE[s.lastStatus] ?? STATUS_BADGE.active
                            }`}
                          >
                            {s.lastStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {subTab === "envelope" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="relic-panel relic-hud-frame p-4 space-y-2.5">
                <div className="text-xs uppercase tracking-[0.14em] text-ink">
                  Canonn Barnacle Matrix Body Distribution (N = 57)
                </div>
                <div className="space-y-2 text-caption">
                  {CANONN_BODY_HIST.map((row) => (
                    <div key={row.label} className="space-y-1">
                      <div className="flex justify-between text-micro">
                        <span className="text-ink">{row.label}</span>
                        <span className="text-accent-hi">
                          {row.count} sites ({row.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 bg-surface-inset overflow-hidden">
                        <div className="h-full bg-accent" style={{ width: `${row.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-hairline text-micro text-ink-tertiary">
                  Empirical gravity bounds from `canonn_barnacles_catalog.json`: 0.036 g – 0.629 g
                  (peak cluster 0.33 – 0.43 g).
                </div>
              </section>

              <section className="relic-panel relic-hud-frame p-4 space-y-2.5">
                <div className="text-xs uppercase tracking-[0.14em] text-ink">
                  Confirmed Thin Atmospheres (Canonn Matrix Survey)
                </div>
                <div className="border border-hairline bg-surface-canvas divide-y divide-hairline text-caption">
                  {CANONN_ATMO_HIST.map((a) => (
                    <div key={a.label} className="px-3 py-1.5 flex justify-between">
                      <span className="text-ink-secondary">{a.label}</span>
                      <span className="text-ink font-semibold">{a.count}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
