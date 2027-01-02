import { describe, expect, it } from "vitest";
import {
  ASSIGNABLE_ROLES,
  formatRoleLabel,
  hasYtecCapability,
  isAdminRole,
  isArchitectOrAbove,
  isModeratorOrAbove,
  isStaffRole,
  normalizeYtecRole,
} from "../roles";
import { extractGalacticYearFromMeta } from "../../../components/archive/TimelineView";

describe("Plan 102 — 4-Tier RBAC & Unified Chronological Timeline", () => {
  it("normalizes all 4 canonical assignable roles plus pending/guest fallbacks", () => {
    expect(ASSIGNABLE_ROLES).toEqual(["admin", "moderator", "architect", "hauler"]);
    expect(normalizeYtecRole("ADMIN")).toBe("admin");
    expect(normalizeYtecRole("mod")).toBe("moderator");
    expect(normalizeYtecRole("local-architect")).toBe("architect");
    expect(normalizeYtecRole("member")).toBe("hauler");
    expect(normalizeYtecRole("pending (hauler)")).toBe("pending");
    expect(normalizeYtecRole(null)).toBe("guest");
    expect(formatRoleLabel("admin")).toBe("Administrator");
    expect(formatRoleLabel("moderator")).toBe("Moderator");
  });

  it("enforces strict capability separation across admin, moderator, architect, and hauler", () => {
    // Admin retains every privilege across the platform
    expect(isAdminRole("admin", true)).toBe(true);
    expect(hasYtecCapability("manage_roles", "admin", true)).toBe(true);
    expect(hasYtecCapability("upload_global_media", "admin", true)).toBe(true);
    expect(hasYtecCapability("approve_members", "admin", true)).toBe(true);
    expect(hasYtecCapability("edit_global_plans", "admin", true)).toBe(true);
    expect(hasYtecCapability("rotate_channel_keys", "admin", true)).toBe(true);

    // Moderator can curate lore media & approve haulers, but cannot assign roles or edit global colony plans
    expect(isModeratorOrAbove("moderator", true)).toBe(true);
    expect(isStaffRole("moderator", true)).toBe(true);
    expect(hasYtecCapability("upload_global_media", "moderator", true)).toBe(true);
    expect(hasYtecCapability("approve_members", "moderator", true)).toBe(true);
    expect(hasYtecCapability("moderate_comms", "moderator", true)).toBe(true);
    expect(hasYtecCapability("manage_roles", "moderator", true)).toBe(false);
    expect(hasYtecCapability("edit_global_plans", "moderator", true)).toBe(false);

    // Architect edits colony plans & rotates E2EE keys, but cannot manage roles or upload global lore media
    expect(isArchitectOrAbove("architect", true)).toBe(true);
    expect(hasYtecCapability("edit_global_plans", "architect", true)).toBe(true);
    expect(hasYtecCapability("rotate_channel_keys", "architect", true)).toBe(true);
    expect(hasYtecCapability("approve_members", "architect", true)).toBe(true);
    expect(hasYtecCapability("manage_roles", "architect", true)).toBe(false);
    expect(hasYtecCapability("upload_global_media", "architect", true)).toBe(false);

    // Standard pilots and unapproved accounts receive zero privileged capabilities
    expect(hasYtecCapability("approve_members", "hauler", true)).toBe(false);
    expect(hasYtecCapability("upload_global_media", "hauler", true)).toBe(false);
    expect(hasYtecCapability("manage_roles", "admin", false)).toBe(false);
    expect(hasYtecCapability("upload_global_media", "moderator", false)).toBe(false);
  });

  it("extracts galactic years cleanly for unified Timeline cross-ref plotting", () => {
    expect(extractGalacticYearFromMeta("30 NOV 3309")).toBe(3309);
    expect(extractGalacticYearFromMeta("GalNet Dispatch // 14 AUG 3312")).toBe(3312);
    expect(extractGalacticYearFromMeta("3303-3305")).toBe(3305);
    expect(extractGalacticYearFromMeta("2044")).toBe(2044);
    expect(extractGalacticYearFromMeta("Tourist Beacon")).toBeNull();
    expect(extractGalacticYearFromMeta("Part 1")).toBeNull();
  });
});
