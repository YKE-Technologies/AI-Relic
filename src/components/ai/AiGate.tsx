import type { ReactNode } from "react";
import { useAppStore } from "../../store/appStore";
import { resolveAiEnabled } from "../../lib/ai/zeroAiMode";

/**
 * Plan 35 M35.1 — single source of truth for "is Nadir enabled?" in non-JSX code
 * (hotkeys, keybind lists, nav item arrays, audio routing).
 */
export function useAiEnabled(): boolean {
  return useAppStore((s) =>
    resolveAiEnabled({ aiCoreStatus: s.aiCoreStatus, snapshot: s.snapshot })
  );
}

export interface AiGateProps {
  children?: ReactNode;
  /** Optional non-AI content rendered while Zero-AI Mode is active. Defaults to nothing. */
  fallback?: ReactNode;
}

/**
 * Plan 35 M35.1 — structural Zero-AI Mode gate. Renders `children` only when the
 * per-account Nadir opt-in is ON; otherwise renders `fallback` (default `null`),
 * so no AI DOM nodes exist and lazy AI children are never mounted or loaded.
 * Every AI-only UI element must render through this wrapper.
 */
export function AiGate({ children, fallback = null }: AiGateProps) {
  const enabled = useAiEnabled();
  return (
    <AiGateView enabled={enabled} fallback={fallback}>
      {children}
    </AiGateView>
  );
}

/** Presentational half of `<AiGate>` with the flag passed explicitly (unit-testable without a DOM). */
export function AiGateView({
  enabled,
  children,
  fallback = null,
}: AiGateProps & { enabled: boolean }) {
  return <>{enabled ? children : fallback}</>;
}

export default AiGate;
