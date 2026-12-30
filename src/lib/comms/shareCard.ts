import { sendChannelMessage } from "../ipc";
import type { NavSection } from "../types";
import { useToastStore } from "../../store/toastStore";

export interface ShareOpsCardInput {
  roomId?: string;
  tag: string;
  title: string;
  summary: string;
  jumpView: NavSection;
}

const JUMP_LABELS: Partial<Record<NavSection, string>> = {
  dashboard: "Dashboard",
  map3d: "3D Map",
  orrery2d: "2D Orrery",
  planetary: "Planetary",
  planning: "Planning",
  hauling: "Hauling",
  construction: "Hauling",
  missions: "Missions",
  passengers: "Passengers",
  trade: "Trade Desk",
  mining: "Mining",
  engineering: "Engineering",
  carriers: "Carriers",
  economy: "System Overview",
  factions: "System Factions",
  territory: "Territory",
  archive: "Lore Archive",
  commodities: "Commodities",
  comms: "Forums",
  gallery: "Gallery",
};

export function labelForJumpView(view: NavSection, systemName?: string): string {
  if (view === "factions" && systemName?.trim()) {
    return `${systemName.trim()} Factions`;
  }
  return JUMP_LABELS[view] ?? view;
}

export async function shareOpsCardToComms(
  input: ShareOpsCardInput
): Promise<void> {
  const room = input.roomId ?? "channel:colony-ops";
  const body = `[${input.tag.toUpperCase()}] ${input.title}\n${input.summary}\n[JUMP:${input.jumpView}]`;
  await sendChannelMessage(room, "channel", body);
  useToastStore.getState().pushSimpleToast({
    title: "Shared to Comms",
    detail: `Posted "${input.title}" to ${room.replace("channel:", "#")}.`,
    severity: "success",
    durationMs: 2800,
  });
}

export function extractJumpTag(text: string): {
  cleanText: string;
  jumpView: NavSection | null;
} {
  const match = text.match(/\[JUMP:([a-z0-9_]+)\]\s*$/i);
  if (!match) {
    return { cleanText: text, jumpView: null };
  }
  const view = match[1].toLowerCase() as NavSection;
  const cleanText = text.slice(0, match.index).trimEnd();
  return { cleanText, jumpView: view };
}
