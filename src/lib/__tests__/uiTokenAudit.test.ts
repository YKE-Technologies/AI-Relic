import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === "__tests__") continue;
      walkTsx(p, out);
    } else if (ent.name.endsWith(".tsx")) {
      out.push(p);
    }
  }
  return out;
}

const TW_HEX_RE =
  /(?:^|[\s"'\`])(?:[a-z0-9_-]+:)*(?:bg|text|border|border-[trblxy]|divide|ring|accent|from|to|via|fill|stroke)-\[#[0-9a-fA-F]{3,8}\](?:\/\d+)?/g;
const TEXT_PX_RE = /text-\[\d+(?:\.\d+)?px\]/g;

describe("Plan 74 M74.6: Universal UI token & typography static audit", () => {
  const root = resolve(process.cwd(), "src");
  const files = [...walkTsx(join(root, "components")), join(root, "App.tsx")];

  it("has zero raw Tailwind arbitrary hex color classes across all components and App.tsx", () => {
    const violations: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const matches = src.match(TW_HEX_RE);
      if (matches && matches.length > 0) {
        violations.push(`${relative(root, f)}: ${matches.slice(0, 3).join(", ")} (${matches.length})`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("has zero arbitrary text-[Npx] font-size classes (including sub-10px) across all components and App.tsx", () => {
    const violations: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const matches = src.match(TEXT_PX_RE);
      if (matches && matches.length > 0) {
        violations.push(`${relative(root, f)}: ${matches.slice(0, 3).join(", ")} (${matches.length})`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("has retired legacy !important hex-remap rules from src/styles/tokens.css (D8) and has no decorative starfields (D10)", () => {
    const css = readFileSync(join(root, "styles/tokens.css"), "utf8");
    expect(css).not.toMatch(/html\[data-relic-theme\]\s+\.bg-\\\[\\#07080B\\\]/);
    expect(css).not.toMatch(/html\[data-ui-palette\]:not\(\[data-ui-palette="fusion"\]\)\s+\.bg-\\\[\\#07080B\\\]/);
    expect(css.toLowerCase()).not.toContain("starfield");
  });

  it("Plan 85 M85.1: prevents hardcoded paletteSpec.barClass/textClass leaks and hardcoded scrollbar hex", () => {
    const leaks: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      if (/\b(barClass|textClass|getPaletteSpec)\b/.test(src)) {
        leaks.push(relative(root, f));
      }
    }
    expect(leaks).toEqual([]);

    const css = readFileSync(join(root, "styles/tokens.css"), "utf8");
    expect(css).toContain("scrollbar-color: var(--relic-border) var(--relic-void);");
    expect(css).not.toContain("scrollbar-color: #242936 #090a0d;");
  });
});
