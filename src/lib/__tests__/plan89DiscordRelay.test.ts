import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isAudienceFeedAllowed,
  sanitizeDiscordPreview,
} from "../ipc/discordRelay";

describe("Plan 89 — YTEC Discord Relay Guardrails", () => {
  it("enforces strict audience isolation for public_partner vs ytec_internal", () => {
    expect(isAudienceFeedAllowed("public_partner", "galnet")).toBe(true);
    expect(isAudienceFeedAllowed("public_partner", "public_press")).toBe(true);
    expect(isAudienceFeedAllowed("public_partner", "hauling_board")).toBe(false);
    expect(isAudienceFeedAllowed("public_partner", "trade_digest")).toBe(false);
    expect(isAudienceFeedAllowed("public_partner", "bgs_digest")).toBe(false);
    expect(isAudienceFeedAllowed("ytec_internal", "hauling_board")).toBe(true);
    expect(isAudienceFeedAllowed("ytec_internal", "manual_ops")).toBe(true);
  });

  it("neutralizes @everyone and @here mass pings in dispatch previews", () => {
    const cleaned = sanitizeDiscordPreview("Alert @everyone and @here: haul steel!");
    expect(cleaned).not.toContain("@everyone");
    expect(cleaned).not.toContain("@here");
    expect(cleaned).toContain("haul steel!");
  });

  it("never embeds raw discord.com/api/webhooks URLs in frontend or Rust client relay code", () => {
    const files = [
      path.resolve(process.cwd(), "src/lib/ipc/discordRelay.ts"),
      path.resolve(process.cwd(), "src/components/settings/DiscordRelayPanel.tsx"),
      path.resolve(process.cwd(), "src/components/social/DiscordDispatchButton.tsx"),
    ];
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      expect(src).not.toMatch(/https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\//i);
    }
  });
});
