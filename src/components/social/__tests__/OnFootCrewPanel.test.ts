import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  OnFootCrewLedgerView,
  resolveSuitDisplayName,
} from "../OnFootCrewPanel";
import type { OnFootCrewLedger } from "../../../lib/types";

const SAMPLE_LEDGER: OnFootCrewLedger = {
  crew: [
    {
      crewId: 167647169,
      name: "Carly Holloway",
      role: "Active",
      status: "active",
      firstSeenAt: "2026-12-13T07:08:58Z",
      lastSeenAt: "2026-12-27T14:21:13Z",
      firedAt: null,
      wagesPaidTotal: 21071957,
      wagePaymentCount: 178,
      wageEventCount: 394,
      lastWageAt: "2026-12-14T14:02:10Z",
    },
    {
      crewId: 171937664,
      name: "Judith Mayer",
      role: null,
      status: "fired",
      firstSeenAt: "2026-12-13T07:08:58Z",
      lastSeenAt: "2026-12-27T14:21:13Z",
      firedAt: "2026-12-27T14:21:13Z",
      wagesPaidTotal: 8471924,
      wagePaymentCount: 152,
      wageEventCount: 332,
      lastWageAt: "2026-12-26T18:00:00Z",
    },
  ],
  totalWagesPaid: 29543881,
  suitLoadouts: [
    {
      loadoutId: 4293000001,
      loadoutName: "Imhotep",
      suitId: 1728315100075429,
      suitName: "explorationsuit_class1",
      suitNameLocalised: "$ExplorationSuit_Class1_Name;",
      suitDisplayName: "explorationsuit_class1",
      suitMods: ["suit_improvedjumpassist"],
      modules: [
        {
          slotName: "SecondaryWeapon",
          suitModuleId: 1755433095258949,
          moduleName: "wpn_s_pistol_laser_sauto",
          moduleNameLocalised: "TK Zenith",
          displayName: "TK Zenith",
          class: 3,
          weaponMods: [],
        },
      ],
      lastEvent: "SuitLoadout",
      updatedAt: "2026-12-18T10:00:00Z",
      isCurrent: false,
    },
    {
      loadoutId: 4293000002,
      loadoutName: "PACIS LATOR",
      suitId: 1728315100075430,
      suitName: "tacticalsuit_class3",
      suitNameLocalised: "Dominator Suit",
      suitDisplayName: "Dominator Suit",
      suitMods: [],
      modules: [
        {
          slotName: "PrimaryWeapon1",
          suitModuleId: 1755433095258950,
          moduleName: "wpn_m_assaultrifle_laser_fauto",
          moduleNameLocalised: "TK Aphelion",
          displayName: "TK Aphelion",
          class: 3,
          weaponMods: ["weapon_suppression_pressurised", "weapon_backpackreloading"],
        },
      ],
      lastEvent: "SwitchSuitLoadout",
      updatedAt: "2026-12-19T12:00:00Z",
      isCurrent: true,
    },
  ],
  currentSuitLoadoutId: 4293000002,
  backpack: {
    timestamp: "2026-12-19T12:00:00Z",
    items: [],
    components: [],
    consumables: [
      {
        name: "healthpack",
        nameLocalised: "Medkit",
        displayName: "Medkit",
        ownerId: 0,
        count: 1,
      },
      {
        name: "energycell",
        nameLocalised: "Energy Cell",
        displayName: "Energy Cell",
        ownerId: 0,
        count: 3,
      },
    ],
    data: [],
  },
  backfillDone: true,
};

describe("Plan 60: OnFootCrewPanel", () => {
  it("falls back to SuitName when SuitName_Localised starts with $", () => {
    expect(
      resolveSuitDisplayName("explorationsuit_class1", "$ExplorationSuit_Class1_Name;"),
    ).toBe("explorationsuit_class1");
    expect(resolveSuitDisplayName("flightsuit", "Flight Suit")).toBe("Flight Suit");
    expect(resolveSuitDisplayName("tacticalsuit_class3", null)).toBe("tacticalsuit_class3");
  });

  it("renders crew wage totals, fired status, suit loadouts, current badge, and consumables", () => {
    const html = renderToStaticMarkup(
      createElement(OnFootCrewLedgerView, { ledger: SAMPLE_LEDGER }),
    );
    expect(html).toContain("Carly Holloway");
    expect(html).toContain("21,071,957 cr");
    expect(html).toContain("178");
    expect(html).toContain("Judith Mayer");
    expect(html).toContain("Fired");
    expect(html).toContain("8,471,924 cr");
    expect(html).toContain("29,543,881 cr");

    expect(html).toContain("Imhotep");
    expect(html).toContain("explorationsuit_class1");
    expect(html).not.toContain("$ExplorationSuit_Class1_Name;");
    expect(html).toContain("improvedjumpassist");
    expect(html).toContain("TK Zenith");
    expect(html).toContain("PACIS LATOR");
    expect(html).toContain("Current");
    expect(html).toContain("TK Aphelion");
    expect(html).toContain("G3");
    expect(html).toContain("suppression pressurised");

    expect(html).toContain("Consumables (2)");
    expect(html).toContain("Medkit");
    expect(html).toContain("Energy Cell");
    expect(html).not.toContain("Items (");
    expect(html).not.toContain("Components (");
    expect(html).not.toContain("Data (");
  });

  it("surfaces load errors visibly with role=alert", () => {
    const html = renderToStaticMarkup(
      createElement(OnFootCrewLedgerView, {
        ledger: SAMPLE_LEDGER,
        error: "Failed to load On-Foot Kit & Crew Ledger: db locked",
      }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("db locked");
  });
});
