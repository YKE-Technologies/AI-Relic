import { Cloud, Compass, WifiOff, X } from "lucide-react";
import { useAppStore } from "../../store/appStore";
import { isWelcomeDismissed } from "./WelcomeSignInModal";

export const FIRST_RUN_GUIDE_DISMISSED_KEY = "airelic.firstRunGuideDismissed.v1";

export function isFirstRunGuideDismissed(): boolean {
  try {
    return window.localStorage.getItem(FIRST_RUN_GUIDE_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissFirstRunGuide(): void {
  try {
    window.localStorage.setItem(FIRST_RUN_GUIDE_DISMISSED_KEY, "1");
  } catch {
    // ignore
  }
}

export function resetFirstRunGuideDismissed(): void {
  try {
    window.localStorage.removeItem(FIRST_RUN_GUIDE_DISMISSED_KEY);
  } catch {
    // ignore
  }
}

export function shouldShowFirstRunGuide(opts: {
  authLoaded: boolean;
  signedIn: boolean;
  welcomeDismissed: boolean;
  signInModalOpen: boolean;
  guideDismissed: boolean;
}): boolean {
  if (!opts.authLoaded || opts.signInModalOpen || opts.guideDismissed) {
    return false;
  }
  return opts.signedIn || opts.welcomeDismissed;
}

export function FirstRunGuideView({ onDismiss }: { onDismiss: () => void }) {
  return (
    <section
      role="region"
      aria-label="Getting started guide"
      className="mx-5 mt-3 shrink-0 relic-panel relic-hud-frame border border-accent/40 bg-surface-panel px-4 py-3 font-mono-tabular"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <Compass className="w-4 h-4 text-accent-hi shrink-0" />
          <span>Getting Started with YKE Network</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss getting started guide"
          className="inline-flex items-center gap-1 px-2 py-0.5 border border-hairline bg-surface-canvas text-caption uppercase text-ink-secondary hover:text-ink hover:border-accent/60 cursor-pointer shrink-0"
        >
          <span>Dismiss</span>
          <X className="w-3 h-3" />
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-caption font-sans">
        <div className="bg-surface-canvas border border-hairline px-3 py-2 space-y-1">
          <div className="flex items-center gap-1.5 font-mono-tabular uppercase tracking-wider text-status-complete">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>Works offline (Local-Only Mode)</span>
          </div>
          <p className="text-ink-secondary leading-relaxed">
            Local journals, maps, fleet, mining, and construction planning.
          </p>
        </div>

        <div className="bg-surface-canvas border border-hairline px-3 py-2 space-y-1">
          <div className="flex items-center gap-1.5 font-mono-tabular uppercase tracking-wider text-accent-hi">
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span>Needs a signed-in, approved account</span>
          </div>
          <p className="text-ink-secondary leading-relaxed">
            Shared squadron sync, encrypted Comms, and live carrier staging.
          </p>
        </div>
      </div>
    </section>
  );
}

export function FirstRunGuideCard() {
  const authStatus = useAppStore((s) => s.authStatus);
  const signInModalOpen = useAppStore((s) => s.signInModalOpen);
  const firstRunGuideDismissed = useAppStore((s) => s.firstRunGuideDismissed);
  const dismissFirstRunGuideCard = useAppStore((s) => s.dismissFirstRunGuideCard);

  const visible = shouldShowFirstRunGuide({
    authLoaded: Boolean(authStatus),
    signedIn: Boolean(authStatus?.ytec.signedIn),
    welcomeDismissed: isWelcomeDismissed(),
    signInModalOpen,
    guideDismissed: firstRunGuideDismissed,
  });

  if (!visible) return null;
  return <FirstRunGuideView onDismiss={dismissFirstRunGuideCard} />;
}
