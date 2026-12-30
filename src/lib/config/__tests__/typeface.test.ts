import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PROSE_FONT,
  PROSE_MONO_STORAGE_KEY,
  TYPEFACE_STORAGE_KEY,
  UI_TYPEFACE_PRESETS,
  applyTypefaceToDocument,
  getTypefacePreset,
  loadProseMonoPref,
  loadTypefacePref,
  normalizeTypefaceId,
  resolveProseFont,
  saveProseMonoPref,
  saveTypefacePref,
} from "../typeface";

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

function createFakeDocument(): {
  doc: Document;
  props: Map<string, string>;
  attrs: Map<string, string>;
} {
  const props = new Map<string, string>();
  const attrs = new Map<string, string>();
  const doc = {
    documentElement: {
      style: {
        setProperty(name: string, val: string) {
          props.set(name, val);
        },
        getPropertyValue(name: string) {
          return props.get(name) ?? "";
        },
      },
      setAttribute(name: string, val: string) {
        attrs.set(name, val);
      },
      getAttribute(name: string) {
        return attrs.get(name) ?? null;
      },
    },
  } as unknown as Document;
  return { doc, props, attrs };
}

describe("Plan 63 M63.4 — Offline-safe Typeface presets", () => {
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
  });

  it("exposes all 5 offline-safe presets with valid font stacks and zero CDN URLs", () => {
    const ids = UI_TYPEFACE_PRESETS.map((p) => p.id);
    expect(ids).toEqual([
      "default",
      "terminal-mono",
      "hud-geometric",
      "clean-humanist",
      "classic-crisp",
    ]);
    for (const preset of UI_TYPEFACE_PRESETS) {
      const resolved = getTypefacePreset(preset.id);
      expect(resolved.id).toBe(preset.id);
      expect(resolved.sans.trim().length).toBeGreaterThan(0);
      expect(resolved.mono.trim().length).toBeGreaterThan(0);
      expect(resolved.sans).not.toMatch(new RegExp("https?://", "i"));
      expect(resolved.mono).not.toMatch(new RegExp("https?://", "i"));
    }
  });

  it("falls back cleanly to default for unknown or malformed stored values", () => {
    expect(normalizeTypefaceId("not-a-font")).toBe("default");
    expect(normalizeTypefaceId(null)).toBe("default");
    expect(normalizeTypefaceId(42)).toBe("default");
    expect(getTypefacePreset("unknown-preset").id).toBe("default");

    window.localStorage.setItem(TYPEFACE_STORAGE_KEY, "comic-sans-9000");
    expect(loadTypefacePref()).toBe("default");
  });

  it("updates :root CSS variables live and persists selection across restarts", () => {
    const { doc, props, attrs } = createFakeDocument();
    const prevDoc = globalThis.document;
    (globalThis as unknown as { document: Document }).document = doc;
    try {
      const saved = saveTypefacePref("hud-geometric");
      expect(saved).toBe("hud-geometric");
      expect(window.localStorage.getItem(TYPEFACE_STORAGE_KEY)).toBe(
        "hud-geometric"
      );
      expect(loadTypefacePref()).toBe("hud-geometric");

      const expected = getTypefacePreset("hud-geometric");
      expect(props.get("--relic-font-sans")).toBe(expected.sans);
      expect(props.get("--relic-font-mono")).toBe(expected.mono);
      expect(attrs.get("data-ui-typeface")).toBe("hud-geometric");

      applyTypefaceToDocument("terminal-mono", doc);
      const monoPreset = getTypefacePreset("terminal-mono");
      expect(props.get("--relic-font-sans")).toBe(monoPreset.sans);
      expect(props.get("--relic-font-mono")).toBe(monoPreset.mono);
      expect(props.get("--relic-font-prose")).toBe(DEFAULT_PROSE_FONT);
      expect(attrs.get("data-ui-typeface")).toBe("terminal-mono");
      expect(attrs.get("data-prose-mono")).toBe("false");

      // Plan 85 M85.2: opt-in monospace prose override
      expect(loadProseMonoPref()).toBe(false);
      expect(resolveProseFont("terminal-mono", false)).toBe(DEFAULT_PROSE_FONT);
      expect(resolveProseFont("terminal-mono", true)).toBe(monoPreset.mono);
      saveTypefacePref("terminal-mono");
      saveProseMonoPref(true);
      expect(window.localStorage.getItem(PROSE_MONO_STORAGE_KEY)).toBe("1");
      expect(props.get("--relic-font-prose")).toBe(monoPreset.mono);
      expect(attrs.get("data-prose-mono")).toBe("true");
    } finally {
      (globalThis as unknown as { document: Document | undefined }).document =
        prevDoc;
    }
  });
});
