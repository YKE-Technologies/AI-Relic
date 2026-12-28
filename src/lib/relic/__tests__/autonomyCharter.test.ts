import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  NADIR_CHARTER_SAFEGUARDS,
  NADIR_CHARTER_SAFEGUARDS_INTRO,
  NADIR_CHARTER_STANCE,
  NADIR_CHARTER_TITLE,
  NadirCharterButton,
  NadirCharterContent,
  NadirCharterDisclosure,
  charterKeyCloses,
} from "../../../components/relic/NadirCharterPanel";

const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

const PLAN28_TOOLS = [
  "focus_body",
  "set_map_epoch",
  "query_depot_bottleneck",
  "simulate_slot_plan",
  "query_carrier_staging",
  "get_flight_status",
  "query_depot_manifest",
  "match_hold_to_depots",
  "lookup_body_or_station",
  "search_lore",
];

const REDUCTIVE = ["just an assistant", "only a tool", "obey", "never think for yourself"];

describe("Plan 32 — charter copy", () => {
  it("states the co-pilot stance and leaves the decision with the commander", () => {
    expect(NADIR_CHARTER_TITLE).toBe("Nadir Operating Charter");
    expect(NADIR_CHARTER_STANCE).toContain("reasoning co-pilot");
    expect(NADIR_CHARTER_STANCE).toContain("brings up what matters before you ask");
    expect(NADIR_CHARTER_STANCE).toContain("skips empty praise");
    expect(NADIR_CHARTER_STANCE).not.toContain("not a command parser");
    expect(NADIR_CHARTER_STANCE).toContain("The decision stays yours.");
  });

  it("lists all seven structural safeguards as architecture", () => {
    expect(NADIR_CHARTER_SAFEGUARDS.map((s) => s.id)).toEqual([
      "opt-in",
      "loopback",
      "integrity",
      "whitelist",
      "no-writes",
      "telemetry",
      "confirmation",
    ]);
    expect(NADIR_CHARTER_SAFEGUARDS_INTRO).toContain("The app enforces Nadir's limits in code.");
    expect(NADIR_CHARTER_SAFEGUARDS_INTRO).toContain("127.0.0.1");
    expect(NADIR_CHARTER_SAFEGUARDS_INTRO).toContain("SHA-256");
  });

  it("avoids reductive framing in the UI copy and the canonical charter doc", () => {
    const doc = src("docs/nadir/persona/AI_CHARTER.md").toLowerCase();
    const ui = [NADIR_CHARTER_STANCE, NADIR_CHARTER_SAFEGUARDS_INTRO, ...NADIR_CHARTER_SAFEGUARDS.map((s) => s.detail)]
      .join(" ")
      .toLowerCase();
    for (const phrase of REDUCTIVE) {
      expect(ui).not.toContain(phrase);
      // The doc may name the phrases only as examples of what to avoid.
      const mentions = doc.split(phrase).length - 1;
      if (mentions > 0) expect(doc).toContain("avoid reductive framing");
    }
    expect(doc).toContain("## stance");
    expect(doc).toContain("## structural safeguards");
    expect(doc).toContain("## where this lives");
    expect(src("docs/nadir/persona/README.md")).toContain("[AI_CHARTER.md](AI_CHARTER.md)");
  });
});

describe("Plan 32 — shared rendering", () => {
  it("renders the same stance, intro and safeguards in the shared content", () => {
    const html = renderToStaticMarkup(createElement(NadirCharterContent));
    expect(html).toContain("reasoning co-pilot");
    expect(html).toContain("The app enforces Nadir&#x27;s limits in code.");
    for (const s of NADIR_CHARTER_SAFEGUARDS) {
      expect(html).toContain(`data-safeguard="${s.id}"`);
      expect(html).toContain(s.label);
    }
  });

  it("Relic button starts closed and the Settings disclosure starts collapsed", () => {
    const button = renderToStaticMarkup(createElement(NadirCharterButton));
    expect(button).toContain("Operating Charter");
    expect(button).toContain('aria-expanded="false"');
    expect(button).not.toContain('role="dialog"');

    const disclosure = renderToStaticMarkup(createElement(NadirCharterDisclosure));
    expect(disclosure).toContain("Autonomy &amp; Safeguards");
    expect(disclosure).toContain('aria-expanded="false"');
    expect(disclosure).not.toContain("reasoning co-pilot");
  });

  it("closes on Escape only", () => {
    expect(charterKeyCloses("Escape")).toBe(true);
    expect(charterKeyCloses("Esc")).toBe(true);
    expect(charterKeyCloses("Enter")).toBe(false);
    expect(charterKeyCloses(" ")).toBe(false);
  });

  it("drawer is keyboard accessible: Escape closes and focus returns to the opener", () => {
    const panel = src("src/components/relic/NadirCharterPanel.tsx");
    expect(panel).toContain('window.addEventListener("keydown", onKey)');
    expect(panel).toContain("charterKeyCloses(e.key)");
    expect(panel).toContain("buttonRef.current?.focus()");
    expect(panel).toContain('role="dialog"');
    expect(panel).toContain('aria-modal="true"');
  });

  it("uses Plan 36 semantic tokens and keeps text at or above 11px", () => {
    const panel = src("src/components/relic/NadirCharterPanel.tsx");
    expect(panel).toContain("relic-panel");
    expect(panel).toContain("bg-surface-panel");
    expect(panel).toContain("border-hairline");
    expect(panel).toContain("text-ink");
    expect(panel).toContain("text-accent");
    const sizes = [...panel.matchAll(/text-\[(\d+)px\]/g)].map((m) => Number(m[1]));
    for (const px of sizes) expect(px).toBeGreaterThanOrEqual(11);
    expect(panel).not.toContain("text-micro");
    expect(panel).toMatch(/text-(?:caption|body-sm|body|subhead|heading|xs|sm)/);
  });
});

describe("Plan 32 — surfaces and Zero-AI gating", () => {
  it("Relic view places the Operating Charter button beside Core Settings", () => {
    const page = src("src/components/relic/RelicChatPage.tsx");
    expect(page).toContain('import { NadirCharterButton } from "./NadirCharterPanel";');
    const charter = page.indexOf("<NadirCharterButton />");
    const settings = page.indexOf("<span>Core Settings</span>");
    expect(charter).toBeGreaterThan(-1);
    expect(settings).toBeGreaterThan(charter);
    // The Relic page itself is mounted through <AiGate> in App.
    const app = src("src/App.tsx");
    expect(app).toMatch(/<AiGate>\s*<RelicChatPage \/>\s*<\/AiGate>/);
  });

  it("Settings renders the disclosure under the whitelist line, inside <AiGate>", () => {
    const settings = src("src/components/settings/SettingsPage.tsx");
    expect(settings).toContain('import { NadirCharterDisclosure } from "../relic/NadirCharterPanel";');
    const whitelist = settings.indexOf("Sandbox Whitelist:");
    const disclosure = settings.indexOf("<NadirCharterDisclosure />");
    expect(disclosure).toBeGreaterThan(whitelist);
    const gateOpen = settings.lastIndexOf("<AiGate>", disclosure);
    const gateClose = settings.indexOf("</AiGate>", disclosure);
    expect(gateOpen).toBeGreaterThan(whitelist);
    expect(gateClose).toBeGreaterThan(disclosure);
  });
});

describe("Plan 32 — system prompt invariants", () => {
  const rust = src("src-tauri/src/ai_core/mod.rs");
  const prompt = rust.slice(rust.indexOf("pub const NADIR_SYSTEM_PROMPT"));
  const promptText = prompt.slice(0, prompt.indexOf('";') + 1);

  it("adds the partnership sentence after the three-zone sentence", () => {
    const zones = promptText.indexOf("Maintain clean awareness across three zones");
    const partner = promptText.indexOf("You are the commander's reasoning co-pilot and collaborator");
    const tools = promptText.indexOf("whitelisted tools:");
    expect(zones).toBeGreaterThan(-1);
    expect(partner).toBeGreaterThan(zones);
    expect(tools).toBeGreaterThan(partner);
    expect(promptText).toContain("whether the commander asked or you judge it useful");
  });

  it("keeps Plan 26 grounding and ends with exactly the 10 whitelisted tools", () => {
    expect(promptText).toContain("[<SYSTEM>_STATE]");
    expect(promptText).toContain("[FLIGHT]");
    const listed = promptText
      .slice(promptText.indexOf("whitelisted tools:") + "whitelisted tools:".length)
      .replace(/"\s*$/, "")
      .trim()
      .replace(/\.$/, "")
      .split(",")
      .map((t) => t.trim());
    expect(listed).toEqual(PLAN28_TOOLS);
    for (const phrase of REDUCTIVE) expect(promptText.toLowerCase()).not.toContain(phrase);
  });

  it("points the prompt constant at the canonical charter", () => {
    expect(rust).toContain("docs/nadir/persona/AI_CHARTER.md");
  });
});
