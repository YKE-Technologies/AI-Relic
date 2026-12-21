import type { ConstructionPlanItem } from "./trailblazers/planner";

export type DataLayer = "local" | "global";

export type NavSection =
  | "dashboard"
  | "orrery2d"
  | "map3d"
  | "planetary"
  | "construction"
  | "mining"
  | "commodities"
  | "carriers"
  | "factions"
  | "territory"
  | "economy"
  | "galnet"
  | "beacons"
  | "codex"
  | "archive"
  | "relic"
  | "comms"
  | "gallery"
  | "roster"
  | "profile"
  | "settings";

export type FusionThermalMode = "standby" | "sync_lock" | "thermal_alert";

export interface RingInfo {
  name: string;
  ringType: string;
  innerRadiusM: number;
  outerRadiusM: number;
  massMt: number | null;
}

export interface CompositionEntry {
  name: string;
  percent: number;
}

export interface MaterialEntry {
  name: string;
  percent: number;
}

export interface SurfaceSignalEntry {
  name: string;
  count: number;
}

export interface RingHotspotEntry {
  ringName: string;
  name: string;
  count: number;
}

export interface SurfacePoi {
  poiKey: string;
  bodyId: number;
  poiName: string;
  category: string;
  latitudeDeg: number | null;
  longitudeDeg: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  sightingsCount: number;
  distinctDays: number;
}

export interface LandingPads {
  large: number;
  medium: number;
  small: number;
}

export interface StationEconomyShare {
  name: string;
  proportion: number;
}

export interface StationInfo {
  marketId: number;
  bodyId?: number | null;
  name: string;
  stationType: string;
  controllingFaction: string | null;
  primaryEconomy: string | null;
  economies?: StationEconomyShare[];
  services?: string[];
  distanceToArrivalLs: number | null;
  landingPads: LandingPads | null;
  state: string | null;
  latitudeDeg?: number | null;
  longitudeDeg?: number | null;
  source?: string;
  updatedAt?: string | null;
}

export interface FactionStateEntry {
  state: string;
  trend: number | null;
}

export interface MinorFactionStatus {
  name: string;
  influence: number;
  factionState: string;
  government: string;
  allegiance: string;
  happiness: string | null;
  activeStates: string[];
  pendingStates: FactionStateEntry[];
  recoveringStates: FactionStateEntry[];
  isControlling: boolean;
  squadronFaction: boolean;
}

export interface ConflictSide {
  name: string;
  stake: string;
  wonDays: number;
}

export interface SystemConflict {
  warType: string;
  status: string;
  faction1: ConflictSide;
  faction2: ConflictSide;
}

export interface SystemBgsSnapshot {
  recordedAt: string;
  dayKey: string;
  population: number;
  allegiance: string;
  government: string;
  security: string;
  economy: string;
  secondEconomy: string | null;
  controllingFaction: string | null;
  factions: MinorFactionStatus[];
  conflicts: SystemConflict[];
}

export interface SystemSignal {
  signalKey: string;
  bodyId?: number | null;
  signalName: string;
  signalType: string | null;
  isStation: boolean;
  updatedAt: string;
}

export interface PublicAssetsSyncSummary {
  spanshStations: number;
  ardentStations: number;
  stationsUpserted: number;
  bodiesMatched: number;
  syncedAt: string;
  warnings: string[];
}

export interface DepotResource {
  symbol: string;
  name: string;
  required: number;
  provided: number;
  payment: number;
}

export interface ActiveDepot {
  marketId: number;
  bodyId: number | null;
  planId: string | null;
  buildType?: string | null;
  stationName: string;
  progress: number;
  complete: boolean;
  failed: boolean;
  resources: DepotResource[];
  sourceCmdr: string | null;
  updatedAt: string;
}

export interface CargoItem {
  symbol: string;
  name: string;
  count: number;
  stolen: number;
}

export interface CarrierCargoItem {
  symbol: string;
  name: string;
  qty: number;
  forSale: number;
  buyOrder: number;
}

export interface FleetCarrier {
  marketId: number;
  callsign: string;
  name: string | null;
  carrierType: string;
  ownerCmdr: string | null;
  currentSystem: string | null;
  parkedBodyId: number | null;
  tritium: number | null;
  totalCapacity: number | null;
  cargoUsed: number | null;
  freeSpace: number | null;
  cargo: CarrierCargoItem[];
  source: string;
  updatedAt: string;
}

export interface PilotState {
  cmdrName: string | null;
  shipType: string | null;
  shipName: string | null;
  shipIdent: string | null;
  currentSystem: string | null;
  currentSystemAddress: number | null;
  currentBodyId: number | null;
  currentBodyName: string | null;
  docked: boolean;
  dockedStation: string | null;
  dockedMarketId: number | null;
  cargoCount: number;
  cargo: CargoItem[];
  updatedAt: string | null;
}

export interface JournalStatus {
  watching: boolean;
  directoryExists: boolean;
  journalPathLabel: string;
  filesTracked: number;
  lastEventAt: string | null;
  lastError: string | null;
}

export interface SystemBody {
  bodyId: number;
  name: string;
  bodyType: "Star" | "Planet" | "Barycentre" | string;
  subType: string | null;
  parentId: number;
  parentType: string;
  distanceToArrivalLs: number | null;
  radiusM: number | null;
  mass: number | null;
  massUnit: string | null;
  surfaceTempK: number | null;
  gravityG: number | null;
  landable: boolean;
  atmosphereType: string | null;
  volcanismType: string | null;
  semiMajorAxisM: number | null;
  eccentricity: number;
  inclinationRad: number;
  periapsisRad: number;
  ascendingNodeRad: number;
  meanAnomalyRad: number;
  orbitalPeriodS: number | null;
  rotationPeriodS: number | null;
  axialTiltRad: number | null;
  epochUtc: number;
  rings: RingInfo[];
  composition?: CompositionEntry[];
  materials?: MaterialEntry[];
  surfaceSignals?: SurfaceSignalEntry[];
  surfaceGenuses?: string[];
  ringHotspots?: RingHotspotEntry[];
  orbitalSlots: number | null;
  surfaceSlots: number | null;
  source: string;
}

export interface CommoditySourceResult {
  systemName: string;
  stationName: string;
  stationType: string;
  distanceLy: number;
  distanceToArrivalLs: number;
  maxPadSize: string;
  supply: number;
  buyPrice: number;
  updatedAt: string;
}

export interface FrontierAuthStatus {
  linked: boolean;
  clientIdConfigured: boolean;
  lastRefreshAt: string | null;
  nextAllowedManualSecs: number;
  nextAllowedAutoSecs: number;
}

export interface YtecAuthStatus {
  signedIn: boolean;
  configured: boolean;
  approved: boolean;
  role: string;
  cmdrName: string | null;
  discordHandle: string | null;
  supabaseUrl: string | null;
}

export interface YtecEmailSignUpResult {
  status: "signed_in" | "pending_approval" | "confirm_email" | string;
  userId: string | null;
  message: string;
  authStatus: YtecAuthStatus | null;
}

export interface AuthStatusBundle {
  frontier: FrontierAuthStatus;
  ytec: YtecAuthStatus;
  lastGlobalSyncAt: string | null;
}

export interface SyncSummary {
  plansPulled: number;
  depotsPulled: number;
  carriersPulled: number;
  claimsPulled: number;
  syncedAt: string;
}

export interface AiCoreStatus {
  enabled: boolean;
  running: boolean;
  starting?: boolean;
  boundEndpoint: string | null;
  computeMode: "cpu" | "vulkan" | string;
  binaryPresent: boolean;
  modelPresent: boolean;
  vaultPresent?: boolean;
  binaryVerified: boolean;
  modelVerified: boolean;
  lastError: string | null;
  accountUserId?: string;
  pinnedBinarySha256?: string;
  pinnedModelSha256?: string;
}

export interface RelicToolProposal {
  tool: string;
  args: Record<string, unknown>;
}

export interface RelicQueryReply {
  reply: string;
  thinking?: string | null;
  toolCall: RelicToolProposal | null;
  mode: string;
  turnId?: string | null;
}

export type RelicTurnRating = "good" | "off_voice" | "hallucination" | "bad";

export interface RelicChatEntry {
  id: string;
  role: "user" | "relic";
  text: string;
  thinking?: string;
  toolTag?: string;
  modeTag?: string;
  turnId?: string;
  rating?: RelicTurnRating;
  ts: string;
}

export interface E2eeIdentityInfo {
  publicKeyB64: string;
  fingerprint: string;
  storedInKeyring: boolean;
}

export type CommsAttachment =
  | {
      kind: "body";
      bodyId: number;
      name: string;
      subType?: string | null;
    }
  | {
      kind: "depot";
      marketId: number;
      stationName: string;
      progress: number;
      topShortage?: string;
    }
  | {
      kind: "carrier";
      marketId: number;
      callsign: string;
      name?: string | null;
      parkedBody?: string;
      cargoSummary?: string;
    }
  | {
      kind: "screenshot";
      dataUrl: string;
      fileName: string;
      width: number;
      height: number;
      bodyId?: number | null;
      bodyName?: string | null;
      systemName?: string | null;
      latitudeDeg?: number | null;
      longitudeDeg?: number | null;
      altitudeM?: number | null;
      shipType?: string | null;
      capturedAt?: string | null;
    };

export interface CommsMessageDto {
  id: string;
  roomId: string;
  roomKind: "channel" | "depot" | "dm" | string;
  senderId: string;
  senderCmdr: string;
  senderHandle: string | null;
  recipientId: string | null;
  text: string;
  encrypted: boolean;
  decryptionFailed: boolean;
  attachment: CommsAttachment | null;
  createdAt: string;
}

export interface CommsRoomBundle {
  messages: CommsMessageDto[];
  safetyNumber: string | null;
  voiceWingUrl: string | null;
}

export interface LatLonAlt {
  bodyId: number | null;
  bodyName: string;
  latitudeDeg: number;
  longitudeDeg: number;
  altitudeM: number;
  headingDeg: number | null;
  planetRadiusM: number | null;
}

export type PilotFlightMode =
  | "docked"
  | "surface_or_orbital"
  | "glide"
  | "normal_space"
  | "supercruise_transit"
  | "deep_space_sc"
  | "offline";

export type PilotConfidenceTier = "exact" | "estimated" | "sector_only";
export type TelemetryPrivacyMode = "off" | "docked_only" | "live_telemetry";

export interface PilotKinematicAnchor {
  userId: string;
  cmdrName: string;
  handle: string | null;
  shipType: string | null;
  isSelf: boolean;
  inHip88323: boolean;
  mode: PilotFlightMode | string;
  confidence: PilotConfidenceTier | string;
  originBodyId: number | null;
  originStationName: string | null;
  destBodyId: number | null;
  destName: string | null;
  departedAtUtc: number;
  scoActive: boolean;
  fuelBurnRateTps: number;
  latLonAlt: LatLonAlt | null;
  paceFactor: number;
  privacyMode: TelemetryPrivacyMode | string;
  updatedAt: string;
}

export interface LiveTelemetrySnapshot {
  selfAnchor: PilotKinematicAnchor | null;
  remoteAnchors: PilotKinematicAnchor[];
  privacyMode: TelemetryPrivacyMode | string;
  paceFactor: number;
}

export interface HaulerClaimItem {
  claimId: string;
  depotMarketId: number;
  commoditySymbol: string;
  cmdrName: string;
  ownerUserId?: string | null;
  claimedTons: number;
  expiresAt: string;
  createdAt: string;
}

export interface UserProfile {
  userId: string;
  authProvider: "local" | "discord_ytec" | string;
  cmdrName: string;
  handle: string | null;
  squadronTitle: string | null;
  timezone: string | null;
  bio: string;
  avatarDataUrl: string | null;
  encryptionPubkey: string | null;
  discordHandle: string | null;
  role: "architect" | "hauler" | "pending" | string;
  approved: boolean;
  shipCargoCapacity: number;
  defaultPadSize: "L" | "M" | string;
  defaultSourcingLy: number;
  homeCarrierMarketId: number | null;
  pinnedCommodities: string[];
  totalDeliveredTons: number;
  updatedAt: string;
}

export interface UserProfilePatch {
  cmdrName?: string;
  handle?: string | null;
  squadronTitle?: string | null;
  timezone?: string | null;
  bio?: string;
  avatarDataUrl?: string | null;
  shipCargoCapacity?: number;
  defaultPadSize?: "L" | "M";
  defaultSourcingLy?: number;
  homeCarrierMarketId?: number | null;
  pinnedCommodities?: string[];
}

export interface SystemSnapshot {
  systemName: string;
  systemAddress: number;
  starPosLy: [number, number, number];
  physicalBodyCount: number;
  activeLayer: DataLayer;
  aiCoreEnabled: boolean;
  localOnlyMode: boolean;
  dbLocationLabel: string;
  bodies: SystemBody[];
  stations: StationInfo[];
  signals: SystemSignal[];
  surfacePois?: SurfacePoi[];
  depots: ActiveDepot[];
  carriers: FleetCarrier[];
  plans: ConstructionPlanItem[];
  claims: HaulerClaimItem[];
  pilot: PilotState;
  activeProfile: UserProfile;
  roster: UserProfile[];
  systemBgs?: SystemBgsSnapshot | null;
  bgsHistory?: SystemBgsSnapshot[];
  publicAssetsSyncedAt?: string | null;
}

export interface DevMcpStatus {
  available: boolean;
  enabled: boolean;
  running: boolean;
  endpoint: string | null;
  port: number;
  bearerToken: string;
  lastError: string | null;
  forumMessageCount: number;
}

export interface DevForumMessage {
  id: string;
  role: "user" | "relic" | "peer";
  sender: string;
  text: string;
  thinking?: string | null;
  ts: string;
}

export interface TouristBeacon {
  beaconId: string;
  name: string;
  systemName: string;
  distanceLs: string;
  beaconSet: string;
  body: string;
}

export interface CodexEntry {
  entryId: string;
  category: string;
  subcategory: string;
  canonicalRef: string;
  title: string;
  yearGalactic: number | null;
  body: string;
}

export interface CrossRefHit {
  id: string;
  source: "codex" | "galnet" | "beacon" | "field_log" | "cg" | "registry";
  title: string;
  subtitle: string;
  dateOrMeta: string;
  body: string;
  titleMatch: boolean;
}

export interface CrossRefSearchResult {
  query: string;
  codexCount: number;
  galnetCount: number;
  beaconCount: number;
  fieldLogCount: number;
  cgCount: number;
  registryCount: number;
  resolvedAlias?: string | null;
  hits: CrossRefHit[];
}

export interface FieldLogEntry {
  logId: string;
  kind: "generation_ship" | "inra_settlement" | "listening_post" | "obelisk" | string;
  seriesId: string;
  seriesTitle: string;
  partNum: number;
  systemName: string;
  dateLabel: string;
  title: string;
  body: string;
}

export interface YtecTerritorySystem {
  systemAddress: number;
  name: string;
  x: number;
  y: number;
  z: number;
  population: number;
  controllingFaction: string;
  ytecControlling: boolean;
  ytecInfluence: number;
  activeState: string;
  conflictState: string;
  updatedAt: string;
}

export interface TimelineEntities {
  persons: string[];
  orgs: string[];
  systems: string[];
  artifacts: string[];
}

export interface TimelineEvent {
  eventId: string;
  yearStart: number;
  monthNum: number;
  dayNum: number;
  dateLabel: string;
  era: string;
  significance: "major_era" | "arc_milestone" | "notable" | string;
  title: string;
  summary: string;
  entities: TimelineEntities;
  sources: string[];
}
