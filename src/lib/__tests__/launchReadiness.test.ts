import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { NETWORK_IPC_COMMANDS, slowIpcThresholdMs } from "../ipc";

const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("Plan 88 — Squadron v1.0 Launch Readiness & Multi-User Polish", () => {
  it("M88.1: pins Dashboard above the NavRail scroll region and disambiguates icons & labels", () => {
    const nav = src("src/components/shell/NavRail.tsx");
    const pinnedIdx = nav.indexOf("renderNavButton(DASHBOARD_ITEM)");
    const scrollNavIdx = nav.indexOf('overflow-y-auto min-h-0"');
    expect(pinnedIdx).toBeGreaterThan(-1);
    expect(scrollNavIdx).toBeGreaterThan(pinnedIdx);

    expect(nav).toContain('{ id: "galaxy", label: "Galactic Map", icon: Telescope }');
    expect(nav).toContain('{ id: "planetary", label: "Planetary", icon: MapPin }');
    expect(nav).toContain('{ id: "economy", label: "System Economy", icon: Building2 }');
    expect(nav).toContain('{ id: "comms", label: "Comms", icon: MessageSquareLock }');
    expect(nav).toContain('aria-label="Squadron"');
  });

  it("M88.2: ships bundled cloud onboarding banner & in-app Architect Member Approvals", () => {
    const welcome = src("src/components/shell/WelcomeSignInModal.tsx");
    expect(welcome).toContain("YKE Technologies Cloud Ready");
    expect(welcome).toContain("showCustomServer");

    const squadron = src("src/components/social/SquadronPage.tsx");
    expect(squadron).toContain("<MemberApprovalsPanel");
    expect(squadron).toContain("Sync Cloud");
  });

  it("M88.3: enforces 0014-grade RLS in 0015_squadron_roleplay.sql and private-by-default log uploads", () => {
    const sql = src("supabase/migrations/0015_squadron_roleplay.sql");
    expect(sql).toContain("REVOKE ALL ON TABLE");
    expect(sql).toContain("FROM anon;");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("(SELECT auth.uid())");
    expect(sql).toContain("public.is_approved_ytec_member()");
    expect(sql).toContain("public.is_ytec_architect()");

    const syncRs = src("src-tauri/src/sync/ytec_client.rs");
    expect(syncRs).toContain("if !session.approved || !entry.squadron_shared");
  });

  it("M88.5: separates local (500ms) and network (4000ms) slow-IPC thresholds to prevent log spam", () => {
    expect(NETWORK_IPC_COMMANDS.has("sync_live_presence")).toBe(true);
    expect(NETWORK_IPC_COMMANDS.has("sync_global_state")).toBe(true);
    expect(slowIpcThresholdMs("sync_live_presence")).toBe(4000);
    expect(slowIpcThresholdMs("get_system_snapshot")).toBe(500);
  });
});
