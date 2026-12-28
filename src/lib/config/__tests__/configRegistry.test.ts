import { beforeEach, describe, expect, it } from "vitest";
import {
  CONFIG_REGISTRY,
  SCOPE_LABELS,
  filterConfigRegistry,
  getConfigDescriptor,
  groupConfigByTab,
  readLocalConfigValue,
  resolveConfigKey,
  writeConfigValue,
  writeLocalConfigValue,
} from "../registry";
import { loadAccountUiPrefs } from "../../uiPrefs";
import { TYPEFACE_STORAGE_KEY } from "../typeface";
import { SHIP_VOICE_PREFS_KEY } from "../../audio/shipVoice";
import { STATUS_STRIP_STORAGE_KEY } from "../../telemetry/flightStatus";
import {
  PREFERRED_SYSTEM_MAP_KEY,
  ZOOM_OUT_STEP_UP_KEY,
} from "../../galaxy/mapNav";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("Plan 63 M63.1–M63.3 — Unified Config & Settings Registry", () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    if (typeof window === "undefined") {
      (globalThis as unknown as { window: { localStorage: Storage } }).window = {
        localStorage: storage,
      };
    } else {
      Object.defineProperty(window, "localStorage", {
        value: storage,
        configurable: true,
        writable: true,
      });
    }
    (globalThis as unknown as { localStorage: Storage }).localStorage = storage;
  });

  it("has unique ids and never registers internal flags, caches, or secrets", () => {
    const ids = CONFIG_REGISTRY.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const forbidden of [
      "ytec_supabase_url",
      "ytec_supabase_anon_key",
      "frontier_capi_client_id",
      "career_backfill_v1",
      "journal_cursor",
      "ed_journal_path",
    ]) {
      expect(getConfigDescriptor(forbidden)).toBeUndefined();
    }

    for (const desc of CONFIG_REGISTRY) {
      const key = resolveConfigKey(desc, "discord:alice");
      expect(key.length).toBeGreaterThan(0);
      expect(key).not.toMatch(/anon_key|client_id|backfill/i);
    }
  });

  it("maps registered keys to existing real storage keys without renaming", () => {
    expect(resolveConfigKey(getConfigDescriptor("ui_typeface")!)).toBe(
      TYPEFACE_STORAGE_KEY
    );
    expect(resolveConfigKey(getConfigDescriptor("ship_voice_prefs")!)).toBe(
      SHIP_VOICE_PREFS_KEY
    );
    expect(
      resolveConfigKey(getConfigDescriptor("ui_status_strip_collapsed")!)
    ).toBe(STATUS_STRIP_STORAGE_KEY);
    expect(
      resolveConfigKey(getConfigDescriptor("map_preferred_system_view")!)
    ).toBe(PREFERRED_SYSTEM_MAP_KEY);
    expect(
      resolveConfigKey(getConfigDescriptor("map_zoom_out_step_up")!)
    ).toBe(ZOOM_OUT_STEP_UP_KEY);
    expect(
      resolveConfigKey(getConfigDescriptor("auto_follow_ingame_system")!)
    ).toBe("airelic.navigation.autoFollowSystem.v1");
  });

  it("matches existing defaults on empty storage and reads stored values identically", () => {
    for (const desc of CONFIG_REGISTRY) {
      if (desc.storage === "localStorage") {
        expect(readLocalConfigValue(desc.id, "local:default")).toEqual(
          desc.defaultValue
        );
      }
    }

    // Existing stored value for ui_palette reads identically to loadAccountUiPrefs
    window.localStorage.setItem(
      "ai-relic:ui-prefs:v1:discord:alice",
      JSON.stringify({ palette: "amber", hiddenWorkspaces: ["gallery"] })
    );
    expect(readLocalConfigValue("ui_palette", "discord:alice")).toBe(
      loadAccountUiPrefs("discord:alice").palette
    );
    expect(readLocalConfigValue("ui_hidden_workspaces", "discord:alice")).toEqual(
      loadAccountUiPrefs("discord:alice").hiddenWorkspaces
    );
  });

  it("rejects unknown config ids on read and write", async () => {
    expect(() => readLocalConfigValue("not_a_real_pref")).toThrow(
      /Unknown localStorage config id/
    );
    expect(() => writeLocalConfigValue("not_a_real_pref", true)).toThrow(
      /Unknown localStorage config id/
    );
    await expect(writeConfigValue("not_a_real_pref", true)).rejects.toThrow(
      /Unknown config id/
    );
  });

  it("isolates per-account preferences per user id", () => {
    const aiDesc = getConfigDescriptor("ai_core_enabled")!;
    const cbDesc = getConfigDescriptor("control_bridge_enabled")!;
    expect(resolveConfigKey(aiDesc, "discord:alice")).toBe(
      "ai_core:enabled:discord:alice"
    );
    expect(resolveConfigKey(aiDesc, "discord:bob")).toBe(
      "ai_core:enabled:discord:bob"
    );
    expect(resolveConfigKey(cbDesc, "discord:alice")).toBe(
      "control_bridge:enabled:discord:alice"
    );
    expect(resolveConfigKey(cbDesc, "discord:bob")).toBe(
      "control_bridge:enabled:discord:bob"
    );

    // Local per-account UI prefs stay isolated between Alice and Bob
    writeLocalConfigValue("ui_palette", "contrast", "discord:alice");
    expect(readLocalConfigValue("ui_palette", "discord:alice")).toBe("contrast");
    expect(readLocalConfigValue("ui_palette", "discord:bob")).toBe("fusion");
  });

  it("preserves Zero-AI single master switch and Control Bridge OFF-by-default guardrails", () => {
    const aiMaster = getConfigDescriptor("ai_core_enabled")!;
    expect(aiMaster.defaultValue).toBe(false);
    expect(aiMaster.scope).toBe("account");
    expect(aiMaster.aiGated).toBe(false);

    // There is deliberately only one AI enabled master flag in the registry.
    const aiEnableFlags = CONFIG_REGISTRY.filter((d) =>
      /^ai_core.*enabled$/i.test(d.id)
    );
    expect(aiEnableFlags).toHaveLength(1);

    const bridge = getConfigDescriptor("control_bridge_enabled")!;
    expect(bridge.defaultValue).toBe(false);
    expect(bridge.scope).toBe("account");
  });

  it("supports Settings overview search, tab grouping, AI-gate filtering, and scope labels", () => {
    expect(SCOPE_LABELS.device).toBe("This device");
    expect(SCOPE_LABELS.account).toBe("This account");

    const typefaceHits = filterConfigRegistry("typeface", {
      includeAiTab: true,
      aiEnabled: false,
    });
    expect(typefaceHits.map((e) => e.id)).toContain("ui_typeface");

    // When AI is disabled, aiGated entries (like compute mode) are hidden while master switch remains discoverable.
    const zeroAiEntries = filterConfigRegistry("", {
      includeAiTab: true,
      aiEnabled: false,
    });
    expect(zeroAiEntries.some((e) => e.id === "ai_core_enabled")).toBe(true);
    expect(zeroAiEntries.some((e) => e.id === "ai_core_compute_mode")).toBe(
      false
    );

    const grouped = groupConfigByTab(zeroAiEntries);
    expect(grouped.length).toBeGreaterThanOrEqual(5);
    expect(grouped.some((g) => g.tab === "appearance")).toBe(true);
    expect(grouped.some((g) => g.tab === "diagnostics")).toBe(true);
  });
});
