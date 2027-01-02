/**
 * Plan 102 M102.1 — Canonical 4-Tier YKE Technologies RBAC & Capability Matrix.
 *
 * Mirrors `supabase/migrations/0026_rbac_and_lore_media.sql` RLS helpers
 * (`is_ytec_admin`, `is_ytec_moderator_or_above`, `is_ytec_architect`, `is_ytec_staff`).
 * Frontend visibility layers (`<RoleGate />`) hide privileged controls from standard
 * pilots to reduce clutter; Supabase RLS enforces every write server-side.
 */

export type YtecAssignableRole = "admin" | "moderator" | "architect" | "hauler";
export type YtecRole = YtecAssignableRole | "pending" | "guest";

export type YtecCapability =
  | "manage_roles"
  | "approve_members"
  | "upload_global_media"
  | "moderate_comms"
  | "edit_global_plans"
  | "rotate_channel_keys"
  | "author_survey_guides";

export const ASSIGNABLE_ROLES: readonly YtecAssignableRole[] = [
  "admin",
  "moderator",
  "architect",
  "hauler",
] as const;

export const ROLE_META: Record<
  YtecAssignableRole,
  { label: string; shortLabel: string; summary: string; badgeClass: string }
> = {
  admin: {
    label: "Administrator",
    shortLabel: "ADMIN",
    summary: "Full platform control: role management, member approvals, global Lore media, Comms moderation, and Global colony plans.",
    badgeClass: "border-accent bg-accent/20 text-accent-hi",
  },
  moderator: {
    label: "Moderator",
    shortLabel: "MOD",
    summary: "Approve haulers, moderate Comms/Gallery, and upload/curate global Codex portraits & Lore media.",
    badgeClass: "border-status-complete/65 bg-status-complete/15 text-status-complete",
  },
  architect: {
    label: "Colony Architect",
    shortLabel: "ARCHITECT",
    summary: "Edit Global Trailblazers colony plans, adopted systems/regions, approve haulers, and rotate channel E2EE keys.",
    badgeClass: "border-status-active/65 bg-status-active/15 text-status-active",
  },
  hauler: {
    label: "Squadron Pilot",
    shortLabel: "PILOT",
    summary: "Standard operational cockpit, hauling, comms, voice wing, reactions, and personal flight logs.",
    badgeClass: "border-hairline bg-surface-canvas text-ink-secondary",
  },
};

export function normalizeYtecRole(raw: string | null | undefined): YtecRole {
  const clean = (raw ?? "").trim().toLowerCase();
  if (clean === "admin") return "admin";
  if (clean === "moderator" || clean === "mod") return "moderator";
  if (clean === "architect" || clean === "local-architect") return "architect";
  if (clean === "hauler" || clean === "member") return "hauler";
  if (clean === "pending" || clean.startsWith("pending")) return "pending";
  return "guest";
}

export function isAdminRole(role: string | null | undefined, approved = true): boolean {
  return approved && normalizeYtecRole(role) === "admin";
}

export function isModeratorOrAbove(role: string | null | undefined, approved = true): boolean {
  if (!approved) return false;
  const r = normalizeYtecRole(role);
  return r === "admin" || r === "moderator";
}

export function isArchitectOrAbove(role: string | null | undefined, approved = true): boolean {
  if (!approved) return false;
  const r = normalizeYtecRole(role);
  return r === "admin" || r === "architect";
}

export function isStaffRole(role: string | null | undefined, approved = true): boolean {
  if (!approved) return false;
  const r = normalizeYtecRole(role);
  return r === "admin" || r === "moderator" || r === "architect";
}

export function hasYtecCapability(
  capability: YtecCapability,
  role: string | null | undefined,
  approved: boolean
): boolean {
  if (!approved) return false;
  const r = normalizeYtecRole(role);
  switch (capability) {
    case "manage_roles":
      return r === "admin";
    case "upload_global_media":
      return r === "admin" || r === "moderator";
    case "approve_members":
    case "moderate_comms":
      return r === "admin" || r === "moderator" || r === "architect";
    case "edit_global_plans":
    case "rotate_channel_keys":
    case "author_survey_guides":
      return r === "admin" || r === "architect";
    default:
      return false;
  }
}

export function formatRoleLabel(role: string | null | undefined): string {
  const norm = normalizeYtecRole(role);
  if (norm === "admin" || norm === "moderator" || norm === "architect" || norm === "hauler") {
    return ROLE_META[norm].label;
  }
  if (norm === "pending") return "Pending Approval";
  return "Guest";
}

export function roleBadgeClasses(role: string | null | undefined): string {
  const norm = normalizeYtecRole(role);
  if (norm === "admin" || norm === "moderator" || norm === "architect" || norm === "hauler") {
    return ROLE_META[norm].badgeClass;
  }
  return "border-hairline bg-surface-canvas text-ink-tertiary";
}
