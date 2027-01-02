import type { ReactNode } from "react";
import { useAppStore } from "../../store/appStore";
import {
  hasYtecCapability,
  normalizeYtecRole,
  type YtecAssignableRole,
  type YtecCapability,
} from "../../lib/auth/roles";

export interface RoleGateProps {
  /** Declarative capability gate (preferred). */
  capability?: YtecCapability;
  /** Explicit allow-list of roles (alternative to `capability`). */
  allow?: readonly YtecAssignableRole[];
  /** Require live cloud session (default true). Set false for offline-permitted dev features. */
  requireOnline?: boolean;
  /** Optional fallback when access is not granted. */
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * Plan 102 M102.1 — Declarative Role Visibility Layer.
 *
 * Renders privileged UI (global media uploaders, member approval queues, moderation controls)
 * only for authorized roles while Supabase RLS enforces the identical rules server-side.
 */
export function RoleGate({
  capability,
  allow,
  requireOnline = true,
  fallback = null,
  children,
}: RoleGateProps) {
  const ytec = useAppStore((s) => s.authStatus?.ytec ?? null);
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);

  if (requireOnline && (localOnlyMode || !ytec?.signedIn)) {
    return <>{fallback}</>;
  }

  const approved = Boolean(ytec?.approved);
  const role = ytec?.role ?? "guest";

  if (capability && !hasYtecCapability(capability, role, approved)) {
    return <>{fallback}</>;
  }

  if (allow && allow.length > 0) {
    const norm = normalizeYtecRole(role);
    if (!approved || !allow.includes(norm as YtecAssignableRole)) {
      return <>{fallback}</>;
    }
  }

  return <>{children}</>;
}
