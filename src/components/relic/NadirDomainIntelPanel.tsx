import { useCallback, useEffect, useState } from "react";
import {
  activateNadirStagedModel,
  approveNadirStagedModel,
  clearNadirMemory,
  deleteNadirMemoryEpisode,
  getNadirComputeTier,
  getNadirStagedModel,
  listNadirMemory,
  rollbackNadirModel,
  setNadirComputeTier,
  updateNadirMemoryEpisode,
  type NadirComputeTierStatus,
  type NadirMemoryEpisode,
  type NadirStagedModelStatus,
} from "../../lib/ipc";

/**
 * Plan 33 — Domain Intelligence panel (Settings → AI Core).
 * Rendered by the caller inside <AiGate>, so Zero-AI Mode shows none of it.
 * The commander can view, edit, and clear what Nadir remembers, choose the compute tier,
 * and approve / activate / roll back a staged model. Nothing here leaves this machine.
 */
export function NadirDomainIntelPanel() {
  const [episodes, setEpisodes] = useState<NadirMemoryEpisode[]>([]);
  const [tier, setTier] = useState<NadirComputeTierStatus | null>(null);
  const [staged, setStaged] = useState<NadirStagedModelStatus | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [mem, t, s] = await Promise.all([listNadirMemory(), getNadirComputeTier(), getNadirStagedModel()]);
      setEpisodes(mem);
      setTier(t);
      setStaged(s);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await refresh();
      setMsg(ok);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const btn = "px-2 py-1 border border-hairline text-ink-secondary hover:text-ink uppercase cursor-pointer";

  return (
    <div className="relic-panel relic-hud-frame p-3 space-y-3 text-caption bg-surface-panel">
      <div className="uppercase tracking-[0.14em] text-ink">Domain Intelligence · Memory, Compute Tier &amp; Model Gate</div>

      <div className="space-y-1">
        <div className="uppercase tracking-[0.12em] text-ink-secondary">Compute tier</div>
        <div className="flex flex-wrap items-center gap-2">
          {(["reflex", "strategic"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => void run(() => setNadirComputeTier(t), "Compute tier saved.")}
              className={
                "px-2 py-1 border uppercase cursor-pointer " +
                (tier?.requestedTier === t
                  ? "border-accent/60 bg-accent/15 text-accent-hi"
                  : "border-hairline text-ink-secondary")
              }
            >
              {t}
            </button>
          ))}
          {tier && (
            <span className="text-ink-muted">
              Effective: <strong className="text-ink">{tier.effectiveTier.toUpperCase()}</strong> · {tier.reason}
            </span>
          )}
        </div>
        <p className="text-ink-muted leading-relaxed">
          Reflex runs the verified 4B model under the in-game resource budget. Strategic is for deeper
          planning while Elite Dangerous is closed and drops back to Reflex automatically while the game runs.
        </p>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="uppercase tracking-[0.12em] text-ink-secondary">
            Episodic memory ({episodes.length})
          </span>
          <div className="flex gap-1">
            <button type="button" className={btn} onClick={() => void refresh()}>
              Refresh
            </button>
            {confirmClear ? (
              <>
                <button
                  type="button"
                  className="px-2 py-1 border border-accent/60 text-accent-hi uppercase cursor-pointer"
                  onClick={() => {
                    setConfirmClear(false);
                    void run(() => clearNadirMemory(), "Nadir memory cleared.");
                  }}
                >
                  Confirm clear
                </button>
                <button type="button" className={btn} onClick={() => setConfirmClear(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className={btn} onClick={() => setConfirmClear(true)}>
                Clear memory
              </button>
            )}
          </div>
        </div>
        <p className="text-ink-muted leading-relaxed">
          Remembered locally in nadir-memory.sqlite from your Nadir conversations and ratings. Relevant
          entries are recalled as a short [MEMORY] block. Nothing is synced or uploaded.
        </p>
        {episodes.length === 0 ? (
          <div className="text-ink-muted">No memories stored.</div>
        ) : (
          <ul className="max-h-56 overflow-y-auto space-y-1 border border-hairline p-2">
            {episodes.map((ep) => (
              <li key={ep.id} className="flex items-start gap-2">
                <span className="text-ink-muted shrink-0 w-20">{ep.ts.slice(0, 10)}</span>
                <span className="text-accent shrink-0 w-24 truncate">{ep.kind.replace("_", " ")}</span>
                {editingId === ep.id ? (
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    className="flex-1 bg-surface-canvas border border-hairline px-1 text-ink"
                  />
                ) : (
                  <span className="flex-1 text-ink">{ep.summary}</span>
                )}
                {editingId === ep.id ? (
                  <button
                    type="button"
                    className={btn}
                    onClick={() => {
                      const id = ep.id;
                      setEditingId(null);
                      void run(() => updateNadirMemoryEpisode(id, draft), "Memory updated.");
                    }}
                  >
                    Save
                  </button>
                ) : (
                  <button
                    type="button"
                    className={btn}
                    onClick={() => {
                      setEditingId(ep.id);
                      setDraft(ep.summary);
                    }}
                  >
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  className={btn}
                  onClick={() => void run(() => deleteNadirMemoryEpisode(ep.id), "Memory deleted.")}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-1">
        <div className="uppercase tracking-[0.12em] text-ink-secondary">Staged model</div>
        {!staged || !staged.file ? (
          <div className="text-ink-muted">No staged candidate. Overnight runs place candidates in relic_core\nadir_staged.</div>
        ) : (
          <div className="space-y-1 text-ink-secondary">
            <div>
              File: <span className="text-ink">{staged.file}</span> · Checksum{" "}
              <span className={staged.checksumMatches ? "text-accent" : "text-ink"}>
                {staged.checksumMatches ? "matches manifest" : "does not match manifest"}
              </span>{" "}
              · {staged.approved ? "Approved" : "Not approved"}
            </div>
            {staged.baselineScorecard && <div className="text-ink-muted">Baseline: {staged.baselineScorecard}</div>}
            {staged.scorecard && <div className="text-ink-muted">Candidate: {staged.scorecard}</div>}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                className={btn}
                disabled={!staged.checksumMatches || staged.approved}
                onClick={() => void run(() => approveNadirStagedModel(), "Staged model approved.")}
              >
                Approve
              </button>
              <button
                type="button"
                className={btn}
                disabled={!staged.approved || !staged.checksumMatches}
                onClick={() => void run(() => activateNadirStagedModel(), "Staged model activated. It loads on the next Nadir start.")}
              >
                Activate
              </button>
            </div>
          </div>
        )}
        {staged?.rollbackAvailable && (
          <button
            type="button"
            className={btn}
            onClick={() => void run(() => rollbackNadirModel(), "Previous model restored.")}
          >
            Roll back to previous model
          </button>
        )}
        {staged?.activeModelSha256 && (
          <div className="text-ink-muted">Active model SHA-256: {staged.activeModelSha256.slice(0, 12)}…</div>
        )}
      </div>

      {msg && <div className="text-accent">{msg}</div>}
      {err && <div className="text-ink-secondary">{err}</div>}
    </div>
  );
}
