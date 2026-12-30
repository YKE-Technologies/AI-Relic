/**
 * Plan 87 M87.4 — Dev/Lab-only Simulated Squadron Wing Preview.
 *
 * Strictly gated behind `IS_DEV_BRIDGE_BUILD` so zero simulated colleague
 * fixtures ever ship in the main release `.exe`. Lets a solo developer inspect
 * multi-pilot Roster layout, division filters, shift clocks, and live presence
 * indicators without waiting for a second commander to log in.
 */

import { IS_DEV_BRIDGE_BUILD } from "../buildFlags";
import type { PilotKinematicAnchor, UserProfile } from "../types";

export interface DevWingSimulationBundle {
  roster: UserProfile[];
  remoteAnchors: PilotKinematicAnchor[];
}

export function getDevSquadronPreviewBundle(
  enabled: boolean,
  activeSystemName = "HIP 88323",
  activeSystemAddress = 560182888811
): DevWingSimulationBundle {
  if (!IS_DEV_BRIDGE_BUILD || !enabled) {
    return { roster: [], remoteAnchors: [] };
  }

  const nowIso = new Date().toISOString();
  const nowSec = Math.floor(Date.now() / 1000);
  const roster: UserProfile[] = [
    {
      userId: "dev-sim:lyra-vance",
      authProvider: "discord_ytec",
      cmdrName: "Lyra Vance",
      handle: "lyra_xpa",
      discordHandle: "lyra_xpa",
      squadronTitle: "XPA Xenological Survey Lead",
      bio: "Charting peaceful exobiology sanctuaries and monitoring HIP 88536 orbital relays under the Peace is Paramount charter.",
      avatarDataUrl: null,
      timezone: "UTC",
      role: "architect",
      approved: true,
      shipCargoCapacity: 512,
      defaultPadSize: "L",
      defaultSourcingLy: 45,
      homeCarrierMarketId: null,
      pinnedCommodities: ["microcontrollers", "medicaldiagnosticequipment", "tritium"],
      encryptionPubkey: "dev-sim-pubkey-lyra-x25519",
      totalDeliveredTons: 18420,
      updatedAt: nowIso,
    },
    {
      userId: "dev-sim:marcus-kestrel",
      authProvider: "discord_ytec",
      cmdrName: "Marcus Kestrel",
      handle: "kestrel_t9",
      discordHandle: "kestrel_t9",
      squadronTitle: "Trailblazers Heavy Logistics Captain",
      bio: "Running Type-9 and Cutter loops for the Two-Light Accord industrial backbone.",
      avatarDataUrl: null,
      timezone: "PST",
      role: "hauler",
      approved: true,
      shipCargoCapacity: 784,
      defaultPadSize: "L",
      defaultSourcingLy: 35,
      homeCarrierMarketId: null,
      pinnedCommodities: ["steel", "titanium", "cmmcomposite", "aluminium"],
      encryptionPubkey: "dev-sim-pubkey-marcus-x25519",
      totalDeliveredTons: 42160,
      updatedAt: nowIso,
    },
    {
      userId: "dev-sim:sera-okafor",
      authProvider: "discord_ytec",
      cmdrName: "Sera Okafor",
      handle: "okafor_exchange",
      discordHandle: "okafor_exchange",
      squadronTitle: "YTEC Treasury & Exchange Analyst",
      bio: "Balancing Refinery and High-Tech order books across YKE Technologies trade corridors.",
      avatarDataUrl: null,
      timezone: "CET",
      role: "hauler",
      approved: true,
      shipCargoCapacity: 720,
      defaultPadSize: "L",
      defaultSourcingLy: 50,
      homeCarrierMarketId: null,
      pinnedCommodities: ["gold", "silver", "insulatingmembrane"],
      encryptionPubkey: "dev-sim-pubkey-sera-x25519",
      totalDeliveredTons: 12950,
      updatedAt: nowIso,
    },
  ];

  const remoteAnchors: PilotKinematicAnchor[] = [
    {
      userId: "dev-sim:lyra-vance",
      cmdrName: "Lyra Vance",
      handle: "lyra_xpa",
      shipType: "Mandalay",
      isSelf: false,
      systemAddress: 560182888812,
      inHip88323: false,
      mode: "supercruise",
      confidence: "live",
      originBodyId: null,
      originStationName: null,
      destBodyId: 2,
      destName: "HIP 88536 A 2",
      departedAtUtc: nowSec - 120,
      scoActive: false,
      fuelBurnRateTps: 0,
      latLonAlt: null,
      paceFactor: 1,
      privacyMode: "squadron",
      updatedAt: nowIso,
    },
    {
      userId: "dev-sim:marcus-kestrel",
      cmdrName: "Marcus Kestrel",
      handle: "kestrel_t9",
      shipType: "Imperial Cutter",
      isSelf: false,
      systemAddress: activeSystemAddress,
      inHip88323: activeSystemName.toUpperCase() === "HIP 88323",
      mode: "docked",
      confidence: "live",
      originBodyId: 1,
      originStationName: "Evangelisti Reach",
      destBodyId: null,
      destName: null,
      departedAtUtc: nowSec - 60,
      scoActive: false,
      fuelBurnRateTps: 0,
      latLonAlt: null,
      paceFactor: 1,
      privacyMode: "squadron",
      updatedAt: nowIso,
    },
    {
      userId: "dev-sim:sera-okafor",
      cmdrName: "Sera Okafor",
      handle: "okafor_exchange",
      shipType: "Type-9 Heavy",
      isSelf: false,
      systemAddress: activeSystemAddress,
      inHip88323: activeSystemName.toUpperCase() === "HIP 88323",
      mode: "orbital",
      confidence: "live",
      originBodyId: 2,
      originStationName: null,
      destBodyId: 2,
      destName: "Two-Light Orbital Depot",
      departedAtUtc: nowSec - 40,
      scoActive: false,
      fuelBurnRateTps: 0,
      latLonAlt: null,
      paceFactor: 1,
      privacyMode: "squadron",
      updatedAt: nowIso,
    },
  ];

  return { roster, remoteAnchors };
}
