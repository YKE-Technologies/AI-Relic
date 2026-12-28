import { useCallback, useEffect, useState } from "react";
import {
  approveNadirAdapter,
  clearNadirSleepBriefs,
  getNadirMoonshotStatus,
  previewNadirRouter,
  rebuildNadirMemoryGraph,
  rollbackNadirAdapters,
  setNadirMoonshotPrefs,
  type NadirMoonshotPrefs,
  type NadirMoonshotStatus,
  type NadirRouterDecision,
} from "../../lib/ipc";
import { ALLOWED_SPEC_TYPES } from "../../lib/relic/moonshotSynthesis";

/**
 * Plan 34 — Moonshot panel (Settings → AI Core).
 * Rendered by the caller inside <AiGate>, and only while Nadir is enabled.
 * Shows what Nadir prepared while idle, the associative memory graph, the micro-LoRA
 * adapter gate, and the optional cockpit-speed flags. Everything stays on this machine.
 */
export function NadirMoonshotPanel() {
  const [status, setStatus] = useState<NadirMoonshotStatus | null>(null);
  const [routerPrompt, setRouterPrompt] = useState("");
  const [router, setRouter] = useState<NadirRouterDecision | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getNadirMoonshotStatus());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (fn: () => Promise<NadirMoonshotStatus | null>, ok: string) => {
    setErr(null);
    setMsg(null);
    try {
      const next = await fn();
      if (next) setStatus(next);
      else await refresh();
      setMsg(ok);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const btn = "px-2 py-1 border border-hairline text-ink-secondary hover:text-ink uppercase cursor-pointer";
  const prefs = status?.prefs;

  const toggle = (key: keyof NadirMoonshotPrefs, label: string, hint: string) => {
    if (!prefs) return null;
    const on = Boolean(prefs[key]);
    return (
      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={on}
          onChange={() =>
            void run(
              () => setNadirMoonshotPrefs({ ...prefs, [key]: !on }),
              label + (on ? " turned off." : " turned on.")
            )
          }
        />
        <span>
          <span className="text-ink uppercase">{label}</span>
          <span className="block text-ink-muted leading-relaxed">{hint}</span>
        </span>
      </label>
    );
  };

  const now = Date.now();

  return (
    <div className="relic-panel relic-hud-frame p-3 space-y-3 text-caption bg-surface-panel">
      <div className="uppercase tracking-[0.14em] text-ink">Moonshot · Idle Briefs, Associative Memory &amp; Adapters</div>

      <div className="space-y-2">
        {toggle(
          "sleepEnabled",
          "Sleep-time compute",
          "While idle (game closed or docked, Plan 29 budget permitting) Nadir prepares short briefs. Any commander request preempts it. Briefs with unverified figures are discarded."
        )}
        {toggle(
          "graphMemoryEnabled",
          "Associative graph memory",
          "Links remembered episodes to lore entities and recalls related memories across hops."
        )}
        {toggle(
          "loraRoutingEnabled",
          "Micro-LoRA routing",
          "Routes each request to approved specialty adapters. Applies on the next sidecar start. No adapters are used until approved."
        )}
        {toggle(
          "speculativeEnabled",
          "N-gram speculative decoding",
          "Experimental cockpit-speed option, applied on the next sidecar start. Enable only if a local benchmark shows a gain."
        )}
        {prefs?.speculativeEnabled && (
          <div className="flex flex-wrap gap-1 pl-5">
            {ALLOWED_SPEC_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => void run(() => setNadirMoonshotPrefs({ ...prefs, specType: t }), "Speculative mode set to " + t + ".")}
                className={
                  "px-2 py-1 border uppercase cursor-pointer " +
                  (prefs.specType === t ? "border-accent/60 bg-accent/15 text-accent-hi" : "border-hairline text-ink-secondary")
                }
              >
                {t}
              </button>
            ))}
          </div>
        )}
        {toggle(
          "prefixCacheEnabled",
          "Static-prefix cache reuse",
          "Lets the sidecar reuse the unchanged prompt prefix between turns. Applies on the next sidecar start."
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="uppercase tracking-[0.12em] text-ink-secondary">
            Idle briefs ({status?.briefs.length ?? 0})
          </span>
          <div className="flex gap-1">
            <button type="button" className={btn} onClick={() => void refresh()}>
              Refresh
            </button>
            <button type="button" className={btn} onClick={() => void run(() => clearNadirSleepBriefs(), "Idle briefs cleared.")}>
              Clear briefs
            </button>
          </div>
        </div>
        {status && (
          <div className="text-ink-muted">
            Last idle check: {status.daemon.lastResult || "none yet"} · passes {status.daemon.passesCompleted} · written{" "}
            {status.daemon.briefsWritten} · rejected {status.daemon.briefsRejected} · preempted {status.daemon.preemptions}
            {status.sleepInFlight ? " · working now" : ""}
          </div>
        )}
        {status && status.briefs.length > 0 && (
          <ul className="max-h-40 overflow-y-auto space-y-1 border border-hairline p-2">
            {status.briefs.map((b) => {
              const fresh = b.verified && Date.parse(b.expiresAt) > now && (!status.currentStateHash || b.stateHash === status.currentStateHash);
              return (
                <li key={b.id} className="flex items-start gap-2">
                  <span className="text-ink-muted shrink-0 w-20">{b.ts.slice(0, 10)}</span>
                  <span className={"shrink-0 w-16 uppercase " + (fresh ? "text-accent" : "text-ink-muted")}>
                    {fresh ? "fresh" : "stale"}
                  </span>
                  <span className="flex-1 text-ink">{b.content}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="uppercase tracking-[0.12em] text-ink-secondary">Associative memory graph</span>
          <button type="button" className={btn} onClick={() => void run(() => rebuildNadirMemoryGraph(), "Memory graph rebuilt.")}>
            Rebuild links
          </button>
        </div>
        {status && (
          <div className="text-ink-muted">
            {status.graph.nodes} nodes · {status.graph.edges} links · {status.graph.episodeLinks} episode-to-lore links
            {status.graph.consolidatedAt ? " · rebuilt " + status.graph.consolidatedAt.slice(0, 16).replace("T", " ") : ""}
          </div>
        )}
        <p className="text-ink-muted leading-relaxed">Clearing episodic memory above also clears these links and idle briefs.</p>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="uppercase tracking-[0.12em] text-ink-secondary">Micro-LoRA adapters</span>
          {status?.adapters.some((a) => a.approved) && (
            <button type="button" className={btn} onClick={() => void run(() => rollbackNadirAdapters(), "All adapters un-approved. Base model on next start.")}>
              Roll back adapters
            </button>
          )}
        </div>
        {!status || status.adapters.length === 0 ? (
          <div className="text-ink-muted">No adapters in relic_core\adapters. Overnight self-play runs place candidates there.</div>
        ) : (
          <ul className="space-y-1 border border-hairline p-2">
            {status.adapters.map((a) => (
              <li key={a.specialty + a.file} className="flex items-center gap-2">
                <span className="text-accent w-16 uppercase">{a.specialty}</span>
                <span className="text-ink flex-1 truncate">{a.file}</span>
                <span className="text-ink-muted">{a.reason}</span>
                <button
                  type="button"
                  className={btn}
                  disabled={a.approved || !a.checksumMatches || !a.baseMatches}
                  onClick={() => void run(() => approveNadirAdapter(a.specialty), "Adapter approved. Loads on the next sidecar start.")}
                >
                  Approve
                </button>
              </li>
            ))}
          </ul>
        )}
        {status && status.loadedAdapterSpecialties.length > 0 && (
          <div className="text-ink-muted">Loaded at last start: {status.loadedAdapterSpecialties.join(", ")}</div>
        )}
        <div className="flex gap-1">
          <input
            value={routerPrompt}
            onChange={(e) => setRouterPrompt(e.target.value)}
            placeholder="Preview router decision for a prompt"
            className="flex-1 bg-surface-canvas border border-hairline px-1 text-ink"
          />
          <button
            type="button"
            className={btn}
            onClick={() => {
              previewNadirRouter(routerPrompt)
                .then(setRouter)
                .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
            }}
          >
            Preview
          </button>
        </div>
        {router && (
          <div className="text-ink-secondary">
            Specialty <span className="text-ink">{router.specialty}</span> · intent {router.intent} ·{" "}
            {router.scales.map(([s, v]) => s + " " + v).join(" · ")}
          </div>
        )}
        {status && status.routerLog.length > 0 && (
          <ul className="text-ink-muted space-y-0.5">
            {status.routerLog.slice(0, 5).map((r, i) => (
              <li key={i}>
                {r.ts.slice(11, 19)} · {r.specialty} ({r.intent}) · {r.applied ? "scales applied" : "base model"}
              </li>
            ))}
          </ul>
        )}
      </div>

      {msg && <div className="text-accent">{msg}</div>}
      {err && <div className="text-ink-secondary">{err}</div>}
    </div>
  );
}
