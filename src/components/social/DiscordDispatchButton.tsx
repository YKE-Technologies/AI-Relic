import { useState } from "react";
import { Radio, Send, X } from "lucide-react";
import {
  listDiscordRoutes,
  sanitizeDiscordPreview,
  triggerDiscordRelay,
  type DiscordFeedKind,
  type DiscordRouteDto,
} from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";
import { RoleGate } from "../auth/RoleGate";

export interface DiscordDispatchButtonProps {
  title: string;
  description: string;
  feedKind?: DiscordFeedKind;
  footer?: string;
  buttonLabel?: string;
}

/**
 * Plan 89 M89.5 — Compact Architect-only preview-before-send Discord dispatch button.
 * Hidden automatically in Local-Only Mode or for non-Architect roles.
 */
export function DiscordDispatchButton({
  title,
  description,
  feedKind = "manual_ops",
  footer = "YKE Network · Squadron Dispatch",
  buttonLabel = "Discord",
}: DiscordDispatchButtonProps) {
  const authStatus = useAppStore((s) => s.authStatus);
  const localOnly = useAppStore((s) => s.snapshot?.localOnlyMode ?? true);
  const signedIn = Boolean(authStatus?.ytec.signedIn && authStatus?.ytec.approved);

  const [open, setOpen] = useState(false);
  const [routes, setRoutes] = useState<DiscordRouteDto[]>([]);
  const [routeId, setRouteId] = useState<string>("");
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (localOnly || !signedIn) return null;

  const openPreview = async () => {
    setOpen(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const snap = await listDiscordRoutes();
      const internal = snap.routes.filter((r) => r.audience === "ytec_internal");
      setRoutes(internal);
      if (internal[0]) setRouteId(internal[0].id);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSend = async () => {
    if (!routeId) {
      setErrorMsg("Select a target YTEC Internal route first.");
      return;
    }
    setSending(true);
    setErrorMsg(null);
    try {
      await triggerDiscordRelay("manual_dispatch", routeId, {
        title: sanitizeDiscordPreview(title),
        description: sanitizeDiscordPreview(description),
        footer,
        feed_kind: feedKind,
      });
      setStatusMsg("Dispatched to Discord Relay.");
      setTimeout(() => setOpen(false), 900);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <RoleGate allow={["admin", "architect"]}>
      <div className="relative inline-block">
        <button
          type="button"
          onClick={() => void openPreview()}
          className="px-2 py-1 border border-hairline bg-surface-canvas text-micro font-mono-tabular uppercase text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1 cursor-pointer"
          title="Preview and dispatch to YTEC Discord Relay"
        >
          <Radio className="w-3 h-3" />
          <span>{buttonLabel}</span>
        </button>

        {open && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
            <div className="w-full max-w-md border border-line-strong bg-surface-panel p-4 space-y-3 font-mono-tabular shadow-xl">
              <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2">
                <span className="text-xs uppercase tracking-wider text-ink font-semibold">
                  Confirm Discord Relay Dispatch
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-micro uppercase text-ink-secondary block">
                  Target Route (YTEC Internal Only)
                </label>
                <select
                  value={routeId}
                  onChange={(e) => setRouteId(e.target.value)}
                  className="w-full px-2 py-1.5 bg-surface-canvas border border-hairline text-caption text-ink"
                >
                  {routes.length === 0 && <option value="">No internal routes available</option>}
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label} ({r.slug})
                    </option>
                  ))}
                </select>
              </div>

              <div className="border-l-2 border-accent bg-surface-canvas p-3 space-y-1">
                <div className="text-xs font-semibold text-ink">
                  {sanitizeDiscordPreview(title)}
                </div>
                <p className="text-caption text-ink-secondary whitespace-pre-wrap">
                  {sanitizeDiscordPreview(description)}
                </p>
                <div className="text-micro text-ink-tertiary pt-1">{footer}</div>
              </div>

              {statusMsg && <div className="text-caption text-status-complete">{statusMsg}</div>}
              {errorMsg && <div className="text-caption text-status-critical">{errorMsg}</div>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="px-3 py-1.5 border border-hairline text-caption text-ink-secondary hover:text-ink cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sending || !routeId}
                  onClick={() => void handleSend()}
                  className="px-3 py-1.5 border border-accent bg-accent/18 text-caption text-accent-hi hover:bg-accent/28 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Send className="w-3 h-3" />
                  <span>{sending ? "Sending..." : "Send Dispatch"}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </RoleGate>
  );
}
