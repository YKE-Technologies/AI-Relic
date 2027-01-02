import { invokeTracked, isTauriRuntime } from "./client";

export interface BarnacleSiteRecord {
  siteId: string;
  systemName: string;
  bodyName: string;
  nebulaRegion: string;
  morphology: "classic_barnacle" | "barnacle_matrix" | string;
  bodyType: string;
  surfaceTempK: number | null;
  gravityG: number | null;
  atmosphereType: string | null;
  volcanismType: string | null;
  latitudeDeg: number | null;
  longitudeDeg: number | null;
  spikes7d: number;
  metaAlloys7d: number;
  lastStatus: "active" | "stressed" | "depleted" | "recovering" | string;
  lastReportedAt: string | null;
  reportCount: number;
}

export interface LogBarnacleReportInput {
  siteId: string;
  spikesHarvested: number;
  metaAlloysYielded: number;
  reportedStatus: "active" | "stressed" | "depleted" | "recovering";
  notes?: string;
}

export async function listBarnacleSites(): Promise<BarnacleSiteRecord[]> {
  if (!isTauriRuntime()) return [];
  return invokeTracked<BarnacleSiteRecord[]>("list_barnacle_sites");
}

export async function logBarnacleHarvestReport(
  input: LogBarnacleReportInput
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeTracked("log_barnacle_harvest_report", { input });
}
