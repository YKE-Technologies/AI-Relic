import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Plan 67: Roster declutter & telemetry relocation", () => {
  const root = resolve(process.cwd(), "src");
  const rosterSrc = readFileSync(
    resolve(root, "components/social/ProfileRosterPage.tsx"),
    "utf8"
  );
  const haulingSrc = readFileSync(
    resolve(root, "components/construction/HaulingTab.tsx"),
    "utf8"
  );
  const ledgerSrc = readFileSync(
    resolve(root, "components/construction/ColonyHaulageLedgerPanel.tsx"),
    "utf8"
  );
  const telemetrySrc = readFileSync(
    resolve(root, "components/social/CareerTelemetryStrip.tsx"),
    "utf8"
  );

  it("removes career telemetry and haulage ledger from Roster while preserving shift clocks and HOME CARRIER", () => {
    expect(rosterSrc).not.toContain("Multi-Discipline Career Telemetry");
    expect(rosterSrc).not.toContain("Colony Haulage Ledger");
    expect(rosterSrc).not.toContain("getHaulerStats");
    expect(rosterSrc).not.toContain("getMultiDisciplineStats");
    expect(rosterSrc).toContain("Squadron Shift Clocks:");
    expect(rosterSrc).toContain("HOME CARRIER");
  });

  it("renders CareerTelemetryStrip on Profile above CareerDashboardPanel", () => {
    expect(rosterSrc).toContain("<CareerTelemetryStrip");
    expect(telemetrySrc).toContain("Multi-Discipline Career Telemetry");
    const stripIdx = rosterSrc.indexOf("<CareerTelemetryStrip");
    const careerIdx = rosterSrc.indexOf("<CareerDashboardPanel");
    expect(stripIdx).toBeGreaterThan(-1);
    expect(careerIdx).toBeGreaterThan(stripIdx);
  });

  it("renders ColonyHaulageLedgerPanel on Construction -> Hauling with dynamic system name", () => {
    expect(haulingSrc).toContain("<ColonyHaulageLedgerPanel");
    expect(ledgerSrc).toContain("{systemName} Colony Haulage Ledger");
    expect(ledgerSrc).not.toContain("HIP 88323");
  });
});
