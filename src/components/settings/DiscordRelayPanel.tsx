import { useCallback, useEffect, useState } from "react";
import { Radio, RefreshCw, Send, ShieldCheck, CheckCircle2, AlertTriangle } from "lucide-react";
import {
  listDiscordRoutes,
  triggerDiscordRelay,
  upsertDiscordRoute,
  type DiscordDispatchDto,
  type DiscordRouteDto,
} from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";
import { RoleGate } from "../auth/RoleGate";

const MODE_LABELS: Record<DiscordRouteDto["deliveryMode"], string> = {
  live_board: "Live Board",
  digest: "Daily Digest",
  event: "Event Alert",
};

export function DiscordRelayPanel() {
  const authStatus = useAppStore((s) => s.authStatus);
  const localOnly = useAppStore((s) => s.snapshot?.localOnlyMode ?? true);
  const signedIn = Boolean(authStatus?.ytec.signedIn && authStatus?.ytec.approved);

  const [routes, setRoutes] = useState<DiscordRouteDto[]>([]);
  const [dispatches, setDispatches] = useState<DiscordDispatchDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (localOnly || !signedIn) return;
    setLoading(true);
    setErr(null);
    try {
      const snap = await listDiscordRoutes();
      setRoutes(snap.routes);
      setDispatches(snap.recentDispatches);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [localOnly, signedIn]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleEnabled = async (route: DiscordRouteDto) => {
    setBusyAction(`toggle:${route.id}`);
    setErr(null);
    setNotice(null);
    try {
      await upsertDiscordRoute({
        id: route.id,
        slug: route.slug,
        label: route.label,
        audience: route.audience,
        feedKind: route.feedKind,
        deliveryMode: route.deliveryMode,
        language: route.language,
        webhookSecretName: route.webhookSecretName,
        mentionRoleId: route.mentionRoleId,
        minIntervalSeconds: route.minIntervalSeconds,
        maxPostsPer24h: route.maxPostsPer24h,
        quietHoursUtc: route.quietHoursUtc,
        enabled: !route.enabled,
      });
      setNotice(`Route ${route.slug} ${!route.enabled ? "enabled" : "paused"}.`);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const runAction = async (
    key: string,
    action: "post_latest_galnet" | "refresh_live_boards" | "run_daily_digest" | "test_route",
    routeId?: string
  ) => {
    setBusyAction(key);
    setErr(null);
    setNotice(null);
    try {
      await triggerDiscordRelay(action, routeId ?? null, null);
      setNotice(`Relay action '${action}' completed.`);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <RoleGate allow={["admin", "architect"]} requireOnline={false}>
      <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Radio className="w-4 h-4 text-accent-hi" />
            <span>YTEC Discord Relay (Server-Side · Plan 89)</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={localOnly || !signedIn || busyAction !== null}
              onClick={() => void runAction("galnet", "post_latest_galnet")}
              className="px-2 py-1 border border-accent/60 bg-accent/15 text-caption text-accent-hi hover:bg-accent/25 cursor-pointer disabled:opacity-40 inline-flex items-center gap-1"
            >
              <Send className="w-3 h-3" />
              <span>Post Latest GalNet Now</span>
            </button>
            <button
              type="button"
              disabled={localOnly || !signedIn || busyAction !== null}
              onClick={() => void runAction("boards", "refresh_live_boards")}
              className="px-2 py-1 border border-hairline bg-surface-canvas text-caption text-ink hover:border-accent/60 cursor-pointer disabled:opacity-40"
            >
              Refresh Live Boards
            </button>
            <button
              type="button"
              disabled={localOnly || !signedIn || loading}
              onClick={() => void refresh()}
              className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer disabled:opacity-40"
              title="Reload Discord Relay routes and health log"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        <p className="text-caption text-ink-secondary leading-relaxed">
          All Discord webhooks remain strictly in server-side Edge Function secrets.{" "}
          <span className="text-ink">public_partner</span> routes are hard-locked to GalNet and
          public press dispatches; internal ops boards edit in place without pinging channels.
        </p>

        {localOnly ? (
          <div className="p-2.5 border border-hairline bg-surface-canvas text-caption text-ink-secondary flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-status-complete shrink-0" />
            <span>
              Local-Only Mode is active. Discord Relay is disabled with zero outbound network calls.
            </span>
          </div>
        ) : !signedIn ? (
          <div className="p-2.5 border border-hairline bg-surface-canvas text-caption text-ink-secondary">
            Sign in with an approved YTEC Architect account above to manage Discord Relay routes.
          </div>
        ) : (
          <>
            {notice && (
              <div className="p-2 border border-status-complete/40 bg-status-complete/10 text-caption text-status-complete flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{notice}</span>
              </div>
            )}
            {err && (
              <div className="p-2 border border-status-critical/50 bg-status-critical/10 text-caption text-status-critical flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{err}</span>
              </div>
            )}

            <div className="border border-hairline divide-y divide-hairline bg-surface-canvas">
              {routes.length === 0 ? (
                <div className="p-3 text-caption text-ink-tertiary">
                  No Discord Relay routes found. Apply migration{" "}
                  <code className="text-ink">0016_discord_relay.sql</code> and configure Edge
                  Function webhook secrets to activate.
                </div>
              ) : (
                routes.map((r) => (
                  <div
                    key={r.id}
                    className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-caption"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-ink font-semibold">{r.label}</span>
                        <span
                          className={`px-1.5 py-0.2 border text-micro uppercase ${
                            r.audience === "public_partner"
                              ? "border-status-complete/50 bg-status-complete/12 text-status-complete"
                              : "border-accent/50 bg-accent/12 text-accent-hi"
                          }`}
                        >
                          {r.audience === "public_partner" ? "Public / Partner" : "YTEC Internal"}
                        </span>
                        <span className="px-1.5 py-0.2 border border-hairline text-micro uppercase text-ink-secondary">
                          {MODE_LABELS[r.deliveryMode]}
                        </span>
                      </div>
                      <div className="text-micro text-ink-tertiary">
                        slug: {r.slug} · secret: {r.webhookSecretName} · cap {r.maxPostsPer24h}/24h
                        {r.lastDispatchedAt ? ` · last ${r.lastDispatchedAt.slice(0, 16)}Z` : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void runAction(`test:${r.id}`, "test_route", r.id)}
                        className="px-2 py-1 border border-hairline text-micro uppercase text-ink-secondary hover:text-ink hover:border-accent cursor-pointer disabled:opacity-40"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void toggleEnabled(r)}
                        className={`px-2 py-1 border text-micro uppercase cursor-pointer disabled:opacity-40 ${
                          r.enabled
                            ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                            : "border-hairline bg-surface-panel text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {r.enabled ? "Enabled" : "Paused"}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {dispatches.length > 0 && (
              <details className="border-t border-hairline pt-2">
                <summary className="text-micro uppercase tracking-wider text-ink-secondary cursor-pointer hover:text-ink">
                  Recent Dispatch Health ({dispatches.length})
                </summary>
                <div className="mt-2 max-h-40 overflow-y-auto border border-hairline divide-y divide-hairline bg-surface-canvas text-micro">
                  {dispatches.slice(0, 15).map((d) => (
                    <div
                      key={d.id}
                      className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                    >
                      <span className="truncate text-ink">
                        <span className="uppercase text-accent-hi mr-1.5">{d.deliveryAction}</span>
                        {d.dedupeKey}
                      </span>
                      <span className="text-ink-tertiary shrink-0">
                        {d.httpStatus ? `HTTP ${d.httpStatus} · ` : ""}
                        {d.createdAt.slice(0, 16)}Z
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </section>
    </RoleGate>
  );
}
