import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, Trash2 } from "lucide-react";
import { APP_EVENT_CATEGORIES } from "../../lib/notifications/events";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";

export function NotificationBell() {
  const isDev = import.meta.env.DEV;
  const [open, setOpen] = useState(false);
  const [delayArmed, setDelayArmed] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const history = useToastStore((s) => s.history);
  const unreadCount = useToastStore((s) => s.unreadCount);
  const mutedCategories = useToastStore((s) => s.mutedCategories);
  const markAllRead = useToastStore((s) => s.markAllRead);
  const clearHistory = useToastStore((s) => s.clearHistory);
  const toggleCategoryMute = useToastStore((s) => s.toggleCategoryMute);
  const pushSimpleToast = useToastStore((s) => s.pushSimpleToast);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);

  useEffect(() => {
    if (!open) return;
    const onDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) markAllRead();
  };

  return (
    <div ref={rootRef} className="relative mr-2">
      <button
        type="button"
        onClick={handleToggle}
        title="Colony Event Notifications & Category Filters"
        aria-label="Event notifications"
        className={`relative p-1.5 border transition-colors cursor-pointer ${
          open
            ? "border-accent/60 bg-accent/15 text-accent-hi"
            : "border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60"
        }`}
      >
        <Bell className="w-3.5 h-3.5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-1 rounded-full bg-accent text-action-ink text-micro font-mono-tabular font-bold flex items-center justify-center">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed top-12 right-4 z-[70] w-96 max-w-[calc(100vw-2rem)] bg-surface-panel border border-line-strong shadow-[0_16px_40px_rgba(0,0,0,0.7)]">
          <div className="px-3.5 py-2.5 border-b border-hairline flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-3.5 h-3.5 text-accent-hi" />
              <span className="text-xs font-display font-semibold text-ink">
                Event Feed
              </span>
              <span className="text-micro font-mono-tabular text-ink-tertiary">
                ({history.length})
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-micro font-mono-tabular">
              {isDev && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      pushSimpleToast({
                        title: "Colony Telemetry Check",
                        detail:
                          "In-app toast verified. Click to dismiss or hover to pause.",
                        severity: "info",
                        durationMs: 4500,
                        dedupeKey: `dev:test:${Date.now()}`,
                      })
                    }
                    className="px-2 py-0.5 border border-accent/45 bg-accent/10 text-accent-hi hover:bg-accent/20 cursor-pointer"
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    disabled={delayArmed}
                    title="Fires a test alert in 3 seconds so you can Alt-Tab into Elite Dangerous and verify the Windows toast overlay"
                    onClick={() => {
                      setDelayArmed(true);
                      window.setTimeout(() => {
                        setDelayArmed(false);
                        pushSimpleToast({
                          title: "Delayed Alt-Tab Check",
                          detail:
                            "Fired 3s later. Surfaces as a Windows toast when unfocused.",
                          severity: "success",
                          durationMs: 5000,
                          dedupeKey: `dev:test3s:${Date.now()}`,
                        });
                      }, 3000);
                    }}
                    className="px-2 py-0.5 border border-status-complete/45 bg-status-complete/10 text-status-complete hover:bg-status-complete/20 disabled:opacity-50 cursor-pointer"
                  >
                    {delayArmed ? "3s..." : "Test 3s"}
                  </button>
                </>
              )}
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={clearHistory}
                  title="Clear notification history"
                  className="p-1 border border-hairline text-ink-secondary hover:text-status-warning hover:border-status-critical/50 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Category Mute Toggles */}
          <div className="px-3.5 py-2 border-b border-hairline bg-surface-inset space-y-1.5">
            <div className="text-micro font-mono-tabular uppercase tracking-wider text-ink-tertiary">
              Active Channels (click to mute)
            </div>
            <div className="flex flex-wrap gap-1">
              {APP_EVENT_CATEGORIES.map((c) => {
                const muted = mutedCategories.includes(c.category);
                return (
                  <button
                    key={c.category}
                    type="button"
                    onClick={() => toggleCategoryMute(c.category)}
                    title={c.description}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-micro font-mono-tabular border cursor-pointer transition-colors ${
                      muted
                        ? "border-hairline bg-surface-canvas text-ink-tertiary line-through"
                        : "border-line-strong bg-surface-elevated text-ink hover:border-accent/60"
                    }`}
                  >
                    {muted && <BellOff className="w-2.5 h-2.5" />}
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recent Events List */}
          <div className="max-h-72 overflow-y-auto divide-y divide-hairline">
            {history.length === 0 ? (
              <div className="px-3.5 py-6 text-center text-xs text-ink-tertiary">
                No colony events captured yet. New depots, completions, wars,
                BGS shifts, and carrier jumps appear here automatically.
              </div>
            ) : (
              history.map((evt) => (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => {
                    if (evt.actionBodyId != null) {
                      setSelectedBodyId(evt.actionBodyId);
                    }
                    if (evt.actionView) {
                      setActiveView(evt.actionView);
                    }
                    setOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-surface-hover transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption font-display font-medium text-ink truncate">
                      {evt.title}
                    </span>
                    <span className="text-micro font-mono-tabular uppercase text-ink-tertiary shrink-0">
                      {new Date(evt.createdAtMs).toISOString().slice(11, 19)} UTC
                    </span>
                  </div>
                  <p className="text-caption text-ink-secondary leading-snug mt-0.5">
                    {evt.detail}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
