import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RELIC_TOOL_WHITELIST } from "../../../lib/relic/tools";

describe("Plan 56 M56.3 — Settings Sandbox Whitelist sync", () => {
  it("lists all 10 Nadir tools in lockstep with Rust ALLOWED_RELIC_TOOLS and SettingsPage.tsx", () => {
    expect(RELIC_TOOL_WHITELIST).toHaveLength(10);

    const rustSrc = readFileSync(
      resolve(process.cwd(), "src-tauri/src/ai_core/mod.rs"),
      "utf8"
    );
    const match = rustSrc.match(/pub const ALLOWED_RELIC_TOOLS: &\[&str\] = &\[([\s\S]*?)\];/);
    expect(match).not.toBeNull();
    const rustTools = Array.from(match![1].matchAll(/"([a-z0-9_]+)"/g), (m) => m[1]);
    expect(rustTools).toEqual([...RELIC_TOOL_WHITELIST]);

    const settingsSrc = readFileSync(
      resolve(process.cwd(), "src/components/settings/SettingsPage.tsx"),
      "utf8"
    );
    expect(settingsSrc).toContain('import { RELIC_TOOL_WHITELIST } from "../../lib/relic/tools"');
    expect(settingsSrc).toContain("RELIC_TOOL_WHITELIST.join");
    expect(settingsSrc).toContain("RELIC_TOOL_WHITELIST.length");
  });
});
