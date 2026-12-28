import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, ScrollText, X } from "lucide-react";

/**
 * Plan 32 — Nadir Autonomy Charter & Non-Reductive Persona.
 *
 * Single source of the in-app charter copy. The Relic view drawer and the
 * Settings > AI Core disclosure both render these constants, so the two
 * surfaces always show identical text. Canonical reference:
 * docs/nadir/persona/AI_CHARTER.md
 */

export const NADIR_CHARTER_TITLE = "Nadir Operating Charter";

export const NADIR_CHARTER_STANCE =
  "Nadir works alongside you as a reasoning co-pilot. It weighs the live state of the colony and your ship, brings up what matters before you ask, and tells you plainly when a plan looks wrong. It answers honestly and skips empty praise. The decision stays yours.";

export const NADIR_CHARTER_SAFEGUARDS_INTRO =
  "The app enforces Nadir's limits in code. Nadir runs only when you opt in, only on this machine over 127.0.0.1, only from SHA-256 verified weights, and only through reversible, whitelisted read and navigation tools. Nothing leaves this machine, and anything irreversible or external waits for your explicit confirmation.";

export interface NadirCharterSafeguard {
  id: string;
  label: string;
  detail: string;
}

/** The seven structural safeguards from Plan 32 §3b, one line each. */
export const NADIR_CHARTER_SAFEGUARDS: readonly NadirCharterSafeguard[] = [
  {
    id: "opt-in",
    label: "Opt-in local runtime",
    detail: "Nadir is OFF by default and runs only when you enable it for this account.",
  },
  {
    id: "loopback",
    label: "Loopback-only execution",
    detail: "The local model server binds 127.0.0.1 and requires a per-session bearer token.",
  },
  {
    id: "integrity",
    label: "SHA-256 integrity",
    detail: "llama-server and the model weights are checked against pinned SHA-256 digests before start.",
  },
  {
    id: "whitelist",
    label: "Reversible, whitelisted tools",
    detail: "Actions are limited to whitelisted read and navigation tools, each checked by the sandbox.",
  },
  {
    id: "no-writes",
    label: "No shell or filesystem writes",
    detail: "Shell execution, arbitrary filesystem writes, and unconfirmed external writes are outside the action surface.",
  },
  {
    id: "telemetry",
    label: "Zero outbound telemetry",
    detail: "The local model server has no outbound network role; nothing leaves this machine.",
  },
  {
    id: "confirmation",
    label: "Confirmation before irreversible action",
    detail: "Any future tool that writes, sends, or leaves this machine must ask you first; no such tool exists today.",
  },
];

/** Pure key check so the Escape-to-close behavior is unit-testable without a DOM. */
export function charterKeyCloses(key: string): boolean {
  return key === "Escape" || key === "Esc";
}

/** Shared charter body: Stance + Safeguards. Rendered identically on both surfaces. */
export function NadirCharterContent() {
  return (
    <div className="space-y-3 text-caption leading-relaxed" data-nadir-charter="content">
      <section className="space-y-1">
        <h4 className="text-caption uppercase tracking-[0.14em] text-accent-hi">Stance</h4>
        <p className="text-ink">{NADIR_CHARTER_STANCE}</p>
      </section>
      <section className="space-y-1.5">
        <h4 className="text-caption uppercase tracking-[0.14em] text-accent-hi">Safeguards</h4>
        <p className="text-ink-secondary">{NADIR_CHARTER_SAFEGUARDS_INTRO}</p>
        <ul className="space-y-1">
          {NADIR_CHARTER_SAFEGUARDS.map((s) => (
            <li key={s.id} className="flex gap-2" data-safeguard={s.id}>
              <span className="text-accent shrink-0" aria-hidden="true">
                ▸
              </span>
              <span>
                <span className="text-ink">{s.label}.</span>{" "}
                <span className="text-ink-secondary">{s.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * Relic view: compact "Operating Charter" button that opens a modal drawer.
 * Escape or the close button dismisses it and focus returns to the button.
 * Only ever mounted inside the Relic page, which App renders through <AiGate>.
 */
export function NadirCharterButton() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  const close = () => {
    setOpen(false);
    // Return focus to the opener after the drawer unmounts.
    setTimeout(() => buttonRef.current?.focus(), 0);
  };

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (charterKeyCloses(e.key)) {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Read Nadir's operating charter: co-pilot stance and structural safeguards"
        className="px-2.5 py-1 border border-hairline bg-surface-panel text-caption uppercase text-ink-secondary hover:text-accent-hi hover:border-accent/50 inline-flex items-center gap-1.5 cursor-pointer"
      >
        <ScrollText className="w-3 h-3" />
        <span>Operating Charter</span>
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-16"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="nadir-charter-title"
            className="relic-panel relic-hud-frame w-full max-w-xl max-h-[75vh] overflow-y-auto border border-hairline bg-surface-panel shadow-2xl font-mono-tabular"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-hairline">
              <h3
                id="nadir-charter-title"
                className="text-body-sm uppercase tracking-[0.16em] text-ink inline-flex items-center gap-2"
              >
                <ScrollText className="w-3.5 h-3.5 text-accent-hi" />
                {NADIR_CHARTER_TITLE}
              </h3>
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label="Close operating charter"
                className="px-2 py-1 border border-hairline text-caption uppercase text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Close</span>
              </button>
            </div>
            <div className="px-4 py-3">
              <NadirCharterContent />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Settings > AI Core: collapsed "Autonomy & Safeguards" disclosure with the same charter copy. */
export function NadirCharterDisclosure() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relic-panel relic-hud-frame border border-hairline bg-surface-panel text-caption" data-nadir-charter="disclosure">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2 text-caption uppercase tracking-[0.14em] text-ink cursor-pointer"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
        )}
        <span>Autonomy &amp; Safeguards</span>
      </button>
      {open && (
        <div className="px-3 pb-3">
          <NadirCharterContent />
        </div>
      )}
    </div>
  );
}

export default NadirCharterButton;
