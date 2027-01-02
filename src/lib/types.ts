import type { ConstructionPlanItem } from "./trailblazers/planner";

export type DataLayer = "local" | "global";

export type NavSection =
  | "dashboard"
  | "missions"
  | "passengers"
  | "trade"
  | "galaxy"
  | "orrery2d"
  | "map3d"
  | "planetary"
  | "planning"
  | "hauling"
  | "construction"
  | "field_manual"
  | "mining"
  | "engineering"
  | "xenobiology"
  | "commodities"
  | "carriers"
  | "factions"
  | "territory"
  | "economy"
  | "archive"
  | "timeline"
  | "galnet"
  | "codex"
  | "beacons"
  | "field_logs"
  | "wiki"
  | "corporations"
  | "npc_encounters"
  | "relic"
  | "comms"
  | "gallery"
  | "squadron"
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

export interface MultiCommodityQueryItem {
  name: string;
  minSupply: number;
}

export interface StationCommodityStock {
  name: string;
  supply: number;
  buyPrice: number;
}

export interface MultiCommoditySourceResult {
  systemName: string;
  stationName: string;
  stationType: string;
  distanceLy: number;
  distanceToArrivalLs: number;
  maxPadSize: string;
  updatedAt: string;
  ageHours: number | null;
  matchedCount: number;
  requestedCount: number;
  commodities: StationCommodityStock[];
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
  // Plan 29 resource budget (optional: absent on older backends)
  idleUnloaded?: boolean;
  manuallyStopped?: boolean;
  runtimeState?: string;
  logicalCores?: number;
  threadCap?: number;
  threadCapOverride?: number | null;
  idleUnloadMinutes?: number;
  vramFloorMib?: number;
  effectiveComputeMode?: string | null;
  computeDecisionReason?: string | null;
  inFlightQueries?: number;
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
  /** Plan 25: Plan 29 cancel epoch observed when the query started (echoed to the tool-result follow-up). */
  cancelEpoch?: number | null;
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

export interface E2eeKeyBackupStatus {
  hasRemoteBackup: boolean;
  remotePubkeyB64: string | null;
  remoteFingerprint: string | null;
  localPubkeyB64: string;
  localFingerprint: string;
  matchesLocal: boolean;
  updatedAt: string | null;
}

export interface VoiceIceServerConfig {
  urls: string[];
  username?: string | null;
  credential?: string | null;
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
    }
  | {
      kind: "poll";
      question: string;
      options: string[];
    }
  | {
      kind: "wing_beacon";
      cmdrName: string;
      shipType: string;
      systemName: string;
      bodyId?: number | null;
      locationLabel: string;
      cargoSummary: string;
      objective: string;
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
  deliveryState?: "sent" | "pending" | "failed" | string;
  deliveryError?: string | null;
  attachment: CommsAttachment | null;
  createdAt: string;
}

export type CommsReactionKey =
  | "ack"
  | "salute"
  | "hauling"
  | "boost"
  | "alert"
  | "star"
  | "thumbs_up"
  | "caution";

export interface CommsReactionDto {
  messageId: string;
  userId: string;
  cmdrName: string;
  reactionKey: CommsReactionKey | string;
  createdAt: string;
}

export interface CommsRoomBundle {
  messages: CommsMessageDto[];
  safetyNumber: string | null;
  voiceWingUrl: string | null;
  channelKeyEpoch?: number | null;
  channelKeyFingerprint?: string | null;
  pendingOutboxCount?: number;
}

export interface SquadronChannelKeyInfo {
  epoch: number;
  fingerprint: string;
  wrappedMembers: number;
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
  systemAddress?: number | null;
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

/** Plan 80 (M80.1): local-only active in-game wing state from journal events. */
export interface ActiveWingState {
  inWing: boolean;
  members: string[];
  pendingInvites: string[];
  updatedAt?: string | null;
}

export interface LiveTelemetrySnapshot {
  selfAnchor: PilotKinematicAnchor | null;
  remoteAnchors: PilotKinematicAnchor[];
  privacyMode: TelemetryPrivacyMode | string;
  paceFactor: number;
  /** Plan 35 M35.3a — own-ship Status.json flags for the Layer 1 ship voice. */
  shipVoice?: import("./audio/shipVoice").ShipVoiceFlags;
  shipVoiceEvents?: import("./audio/shipVoice").ShipVoiceJournalEvent[];
  shipVoiceSeq?: number;
  /** Plan 49 - live cockpit readout from Status.json (local only). */
  cockpit?: CockpitStatus | null;
  /** Plan 80 - local-only in-game wing state (WingJoin/WingAdd/WingLeave/WingInvite). */
  activeWing?: ActiveWingState | null;
}

/** Plan 49 - Status.json cockpit fields. 'pips' are raw half-pips [SYS, ENG, WEP] (8 = 4 pips). */
export interface CockpitStatus {
  pips?: [number, number, number] | null;
  fireGroup?: number | null;
  guiFocus?: number | null;
  legalState?: string | null;
  balance?: number | null;
  cargo?: number | null;
  statusTimestamp?: string | null;
}

// Plan 49: Live Cockpit & Incident Log
export interface CockpitIncidentRow {
  id: number;
  timestamp: string;
  lastTimestamp: string;
  kind: string;
  systemName?: string | null;
  bodyName?: string | null;
  stationName?: string | null;
  detail: Record<string, unknown>;
  repeatCount: number;
  severity: "low" | "medium" | "high" | string;
  lowPriority: boolean;
}

export interface CockpitIncidentFeed {
  incidents: CockpitIncidentRow[];
  totalInRange: number;
  hiddenLowPriority: number;
  backfillDone: boolean;
}

export interface CockpitIncidentQuery {
  since?: string | null;
  kind?: string | null;
  includeLowPriority?: boolean;
  limit?: number | null;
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

export interface ColonyRegion {
  id: string;
  name: string;
  colorHex: string;
  anchorSystemName: string;
  description: string;
  isCustom: boolean;
  sortOrder: number;
  systemCount: number;
  hydratedCount: number;
  totalPopulation: number;
  centerLy: [number, number, number];
  distFromHomeLy: number;
  updatedAt: string;
}

export interface BulkControlledImportSummary {
  totalSystems: number;
  newlyAdded: number;
  regionsCount: number;
  byFaction: Record<string, number>;
}

export interface RegionHydrationSummary {
  regionId: string;
  hydratedNow: number;
  remainingUnhydrated: number;
  failed: number;
}

export interface ManagedSystem {
  systemAddress: number;
  name: string;
  starPosLy: [number, number, number];
  overseenFaction: string;
  isHome: boolean;
  bodyCount: number;
  regionId?: string | null;
  controlStatus?: string;
  population?: number;
  primaryEconomy?: string;
  hydrated?: boolean;
  adoptedAt: string;
}

export interface PilotActivityTotalsRow {
  userId: string;
  windowKey: string;
  cmdrName: string;
  colonyTons: number;
  colonyDeliveries: number;
  colonyBuiltSlots: number;
  miningRefinedTons: number;
  miningRawCollected: number;
  miningCoresCracked: number;
  missionsActive: number;
  missionsCompleted: number;
  missionsFailed: number;
  missionsAbandoned: number;
  missionsRewardCredits: number;
  missionsDonatedCredits: number;
  tradeBoughtTons: number;
  tradeSoldTons: number;
  tradeRealizedPnlCredits: number;
  lastActivityAt?: string | null;
  updatedAt: string;
}

export interface SquadronCollectiveTotals {
  windowKey: string;
  pilotCount: number;
  colonyTons: number;
  colonyDeliveries: number;
  colonyBuiltSlots: number;
  miningRefinedTons: number;
  miningRawCollected: number;
  miningCoresCracked: number;
  missionsActive: number;
  missionsCompleted: number;
  missionsFailed: number;
  missionsAbandoned: number;
  missionsRewardCredits: number;
  missionsDonatedCredits: number;
  tradeBoughtTons: number;
  tradeSoldTons: number;
  tradeRealizedPnlCredits: number;
  byPilot: PilotActivityTotalsRow[];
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
  managedSystems?: ManagedSystem[];
  colonyRegions?: ColonyRegion[];
  /**
   * Plan 39 F2: set only by set_active_system when the on-demand Spansh import
   * failed but cached bodies exist. The switch still succeeds; the overlay shows this with Retry.
   */
  importWarning?: string | null;
  /** Plan 42: current plotted route (NavRoute.json + route events). Null/absent when no route is plotted. */
  navRoute?: NavRouteSnapshot | null;
  /** Stage 2 Collective YTEC Database: cross-pilot aggregated totals across approved squadron members. */
  squadronTotals?: SquadronCollectiveTotals | null;
}

/** Plan 42: one plotted hop from NavRoute.json. starPos is Elite left-handed galactic LY [x, y, z]. */
export interface NavRouteHop {
  starSystem: string;
  systemAddress: number;
  starPos: [number, number, number];
  starClass: string;
}

export interface NavRouteTarget {
  name: string;
  systemAddress?: number | null;
  starClass?: string | null;
}

/** Plan 42: current plotted route view from the Rust snapshot (camelCase). */
export interface NavRouteSnapshot {
  active: boolean;
  hops: NavRouteHop[];
  plottedAt?: string | null;
  nextTarget?: NavRouteTarget | null;
  nextStarClass?: string | null;
  nextScoopable: boolean;
  remainingJumps?: number | null;
  destination?: string | null;
  destinationStarClass?: string | null;
  pendingJump?: NavRouteTarget | null;
  lastJumpDist?: number | null;
  lastFuelUsed?: number | null;
  updatedAt?: string | null;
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

export interface ControlBridgeStatus {
  available: boolean;
  enabled: boolean;
  running: boolean;
  endpoint: string | null;
  port: number;
  bearerToken: string;
  lastError: string | null;
  accountUserId: string;
  discoveryFilePath: string;
  startedAt: string | null;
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
  source: "codex" | "galnet" | "beacon" | "field_log" | "cg" | "registry" | "wiki";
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
  wikiCount?: number;
  resolvedAlias?: string | null;
  hits: CrossRefHit[];
}

export interface WikiArticleSummary {
  slug: string;
  title: string;
  category: string;
  tier: "lore" | "reference" | string;
  summary: string;
  sourceUrl: string;
  license: string;
  wordCount: number;
  contributorCount: number;
}

export interface WikiCategoryCount {
  category: string;
  count: number;
}

export interface WikiIndexBundle {
  totalArticles: number;
  loreCount: number;
  referenceCount: number;
  categories: WikiCategoryCount[];
  articles: WikiArticleSummary[];
}

export interface WikiReferenceLink {
  label: string;
  url: string;
}

export interface WikiLinkedArticle {
  slug: string;
  title: string;
  category: string;
}

export interface WikiArticleDetail {
  slug: string;
  title: string;
  category: string;
  tier: "lore" | "reference" | string;
  summary: string;
  body: string;
  tags: string[];
  contributors: string[];
  references: WikiReferenceLink[];
  sourceUrl: string;
  license: string;
  wordCount: number;
  outboundLinks: WikiLinkedArticle[];
  inboundLinks: WikiLinkedArticle[];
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
  overseenFaction: string;
  overseenRole: "primary" | "secondary" | "allied" | "watch" | string;
  updatedAt: string;
}

export interface SquadronProfile {
  id: string;
  tag: string;
  name: string;
  homeSystemAddress: number;
  homeSystemName: string;
  allegiance: string;
  description: string;
  updatedAt: string;
}

export type SquadronFactionRole = "primary" | "secondary" | "allied" | "watch";

export interface SquadronFaction {
  id: string;
  squadronId: string;
  factionName: string;
  role: SquadronFactionRole | string;
  accentHex: string;
  notes: string;
  isActive: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface SquadronOverview {
  squadron: SquadronProfile;
  factions: SquadronFaction[];
  canEdit: boolean;
  memberRole: string;
}

export interface DynamicSystemBodySummary {
  bodyId: number;
  name: string;
  bodyType: string;
  subType: string;
  distanceToArrivalLs: number;
  landable: boolean;
  gravityG: number | null;
  surfaceTempK: number | null;
  atmosphere: string | null;
  volcanism: string | null;
  ringCount: number;
  bioSignals: number;
  geoSignals: number;
}

export interface DynamicSystemStationSummary {
  name: string;
  stationType: string;
  controllingFaction: string;
  primaryEconomy: string;
  distanceToArrivalLs: number | null;
  largePads: number;
  mediumPads: number;
  source: string;
}

export interface DynamicSystemFactionSummary {
  name: string;
  influence: number;
  state: string;
  government: string;
  allegiance: string;
  isControlling: boolean;
  overseenRole: string | null;
}

export interface DynamicSystemProbeResult {
  systemAddress: number;
  name: string;
  coordsLy: [number, number, number];
  distFromHip88323Ly: number;
  population: number;
  allegiance: string;
  government: string;
  security: string;
  primaryEconomy: string;
  secondaryEconomy: string;
  controllingFaction: string;
  starCount: number;
  planetCount: number;
  landableCount: number;
  ringedCount: number;
  bioSignalTotal: number;
  geoSignalTotal: number;
  maxDistanceLs: number;
  bodies: DynamicSystemBodySummary[];
  stations: DynamicSystemStationSummary[];
  factions: DynamicSystemFactionSummary[];
  sourceNotes: string[];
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

export interface DisplayInfo {
  fingerprint: string;
  name: string;
  isPrimary: boolean;
  physicalWidth: number;
  physicalHeight: number;
  positionX: number;
  positionY: number;
  scaleFactor: number;
  workAreaWidth: number;
  workAreaHeight: number;
}

export type UiDensityMode = "standard" | "compact" | "tablet-hud";
export type TableLayoutMode = "auto" | "proportional" | "full";
export type NavRailMode = "auto" | "expanded" | "collapsed";

export interface DisplayProfile {
  zoom: number;
  density: UiDensityMode;
  tableLayout: TableLayoutMode;
  hideCompletedRows: boolean;
  navRail: NavRailMode;
  compactTitleBar: boolean;
}

// ---------------------------------------------------------------------------
// Plan 41: Global NPC Ship Encounter Registry
// ---------------------------------------------------------------------------

export interface NpcEncounter {
  encounterId: string;
  npcKey: string;
  npcKind: "named_npc" | "role_npc" | string;
  pilotNameToken: string;
  npcName: string;
  pilotRank: string | null;
  ship: string | null;
  shipLocalised: string | null;
  faction: string | null;
  legalStatus: string | null;
  bounty: number;
  maxScanStage: number;
  scanCount: number;
  observerUserId: string | null;
  observerCmdr: string;
  systemName: string | null;
  systemAddress: number | null;
  bodyName: string | null;
  bodyId: number | null;
  stationName: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  outcome: string | null;
  bountyReward: number | null;
  commsLines: string[];
  source: "local" | "global_ytec" | string;
  syncState: "pending" | "synced" | "held" | string;
  /** Plan 58: identity-proven count of Died incidents naming this NPC as killer. */
  killedCommanderCount?: number;
  /** Plan 58: timestamps of Died incidents naming this NPC as killer. */
  killedCommanderAt?: string[];
}

export interface NpcEncounterFilter {
  query?: string | null;
  npcName?: string | null;
  system?: string | null;
  commander?: string | null;
  faction?: string | null;
  ship?: string | null;
  rank?: string | null;
  from?: string | null;
  to?: string | null;
  includeRoleNpcs?: boolean | null;
}

export interface NpcDossier {
  npcName: string;
  npcKeys: string[];
  sightings: number;
  distinctCommanders: number;
  distinctSystems: number;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  ships: string[];
  factions: string[];
  timeline: NpcEncounter[];
  /** Plan 58: identity-proven count of Died incidents naming this NPC as killer. */
  killedCommanderCount?: number;
  /** Plan 58: timestamps of Died incidents naming this NPC as killer. */
  killedCommanderAt?: string[];
}

export interface NpcRegistryPrefs {
  share: boolean;
  includeRoleNpcs: boolean;
  cooldownMin: number;
  localOnlyMode: boolean;
  backfillDone: boolean;
  unknownTokenCount: number;
  lastPullAt: string | null;
}

export interface NpcSyncResult {
  uploaded: number;
  pulled: number;
  uploadAllowed: boolean;
  pullAllowed: boolean;
  throttled: boolean;
  message: string;
  prefs: NpcRegistryPrefs;
}

// ---------------------------------------------------------------------------
// Plan 43: Ship Hangar & Stored Modules registry
// ---------------------------------------------------------------------------

/** One fitted module from a ship's last Loadout, with ModulesInfo.json Power merged for the current ship. */
export interface HangarFittedModule {
  slot: string;
  item: string;
  on?: boolean | null;
  priority?: number | null;
  power?: number | null;
  health?: number | null;
  value?: number | null;
  engineered: boolean;
  blueprintName?: string | null;
  engineer?: string | null;
  level?: number | null;
  quality?: number | null;
  experimentalEffect?: string | null;
  /** Raw Loadout Engineering block (PascalCase journal keys), kept for Plan 47. */
  engineering?: Record<string, unknown> | null;
}

export type HangarShipState = "current" | "stored" | "in_transit" | "sold";

export interface HangarShip {
  shipId: number;
  shipType: string;
  shipTypeLocalised?: string | null;
  shipName?: string | null;
  shipIdent?: string | null;
  locationSystem?: string | null;
  locationStation?: string | null;
  locationMarketId?: number | null;
  state: HangarShipState | string;
  maxJumpRange?: number | null;
  cargoCapacity?: number | null;
  rebuy?: number | null;
  hullValue?: number | null;
  modulesValue?: number | null;
  unladenMass?: number | null;
  shipValue?: number | null;
  modules: HangarFittedModule[];
  engineeredModuleCount: number;
  loadoutAt?: string | null;
  transferArrivalAt?: string | null;
  updatedAt: string;
}

export interface HangarStoredModule {
  storageKey: string;
  storageSlot?: number | null;
  item: string;
  itemLocalised?: string | null;
  starSystem?: string | null;
  stationName?: string | null;
  marketId?: number | null;
  blueprintName?: string | null;
  level?: number | null;
  quality?: number | null;
  engineered: boolean;
  buyPrice?: number | null;
  inTransit: boolean;
  hot: boolean;
  transferArrivalAt?: string | null;
  updatedAt: string;
}

export interface HangarSummary {
  ships: HangarShip[];
  storedModules: HangarStoredModule[];
  currentShipId?: number | null;
  backfillDone: boolean;
}

// ---------------------------------------------------------------------------
// Plan 44: BGS Mission Influence Ledger (local SQLite only)
// ---------------------------------------------------------------------------

export type MissionLedgerWindow = "24h" | "7d" | "30d" | "all";
export type MissionStatus = "active" | "complete" | "failed" | "abandoned";

export interface MissionLedgerFilter {
  window?: MissionLedgerWindow | null;
  faction?: string | null;
  /** System name or numeric SystemAddress. */
  system?: string | null;
  status?: MissionStatus | null;
}

/** Count of raw journal pushes at one step ("+", "++", "+++", "+++++", "-", ...). */
export interface StepCount {
  step: string;
  count: number;
}

export interface InfluenceTally {
  faction: string;
  systemAddress?: number | null;
  systemName?: string | null;
  pushes: number;
  positiveSteps: StepCount[];
  negativeSteps: StepCount[];
  /** Sum of step lengths, negatives subtracted. An estimate, not an influence percentage. */
  estimatedWeight: number;
}

export interface ReputationTally {
  faction: string;
  pushes: number;
  positiveSteps: StepCount[];
  negativeSteps: StepCount[];
  estimatedWeight: number;
}

export interface MissionEffect {
  faction: string;
  systemAddress?: number | null;
  systemName?: string | null;
  influence?: string | null;
  influenceTrend?: string | null;
  reputation?: string | null;
  reputationTrend?: string | null;
}

export interface MissionMaterialReward {
  name: string;
  localisedName?: string | null;
  category?: string | null;
  categoryLocalised?: string | null;
  count: number;
}

export interface MissionCommodityReward {
  name: string;
  localisedName?: string | null;
  count: number;
}

/** Plan 76 M76.6: flat local per-pilot mission counts and totals. */
export interface PilotMissionSummary {
  activeCount: number;
  completedCount: number;
  failedCount: number;
  abandonedCount: number;
  totalRewardCredits: number;
  totalDonatedCredits: number;
}

export interface MissionRecord {
  /** Decimal text: the colonisation placeholder id exceeds JavaScript's safe integer range. */
  missionId: string;
  name?: string | null;
  localisedName?: string | null;
  faction?: string | null;
  targetFaction?: string | null;
  influence?: string | null;
  reputation?: string | null;
  destinationSystem?: string | null;
  destinationStation?: string | null;
  commodity?: string | null;
  commodityCount?: number | null;
  reward?: number | null;
  donation?: string | null;
  donated?: number | null;
  materialsReward?: MissionMaterialReward[];
  commodityReward?: MissionCommodityReward[];
  passengerMission?: boolean | null;
  squadronVisible?: boolean | null;
  expiry?: string | null;
  wing: boolean;
  status: MissionStatus | string;
  acceptedAt?: string | null;
  closedAt?: string | null;
  originSystem?: string | null;
  originSystemAddress?: number | null;
  cargoUpdateType?: string | null;
  cargoCollected?: number | null;
  cargoDelivered?: number | null;
  cargoTotal?: number | null;
  cargoProgress?: number | null;
  cargoUpdatedAt?: string | null;
  effects: MissionEffect[];
}

export interface LedgerSystemOption {
  systemAddress: number;
  name?: string | null;
}

export interface MissionLedger {
  window: MissionLedgerWindow | string;
  since?: string | null;
  influenceTallies: InfluenceTally[];
  reputationTallies: ReputationTally[];
  activeMissions: MissionRecord[];
  recentCompletions: MissionRecord[];
  missions: MissionRecord[];
  factions: string[];
  systems: LedgerSystemOption[];
  totalMissions: number;
  completedMissions: number;
  completionsInWindow: number;
  backfillDone: boolean;
  summary?: PilotMissionSummary;
  squadronVisibleMaster?: boolean;
}

// ---------------------------------------------------------------------------
// Plan 78: Unified Corporation Contribution, Rewards & Promotions (local-first)
// ---------------------------------------------------------------------------

export interface CorporationSharingSettings {
  colonization: boolean;
  mining: boolean;
  missions: boolean;
  payouts: boolean;
  missionsMasterVisible: boolean;
}

export interface CorporationSharingPatch {
  colonization?: boolean;
  mining?: boolean;
  missions?: boolean;
  payouts?: boolean;
}

export interface LocalContributionSummary {
  colonyTons: number;
  colonyDeliveries: number;
  colonyBuiltSlots: number;
  miningRefinedTons: number;
  miningRawCollected: number;
  miningCoresCracked: number;
  missionsActive: number;
  missionsCompleted: number;
  missionsFailed: number;
  missionsAbandoned: number;
  missionsRewardCredits: number;
  missionsDonatedCredits: number;
  lastContributionAt?: string | null;
}

export interface SharedContributionPreview {
  anyShared: boolean;
  colonyTons?: number | null;
  colonyDeliveries?: number | null;
  miningRefinedTons?: number | null;
  miningCoresCracked?: number | null;
  missionsCompleted?: number | null;
  missionsRewardCredits?: number | null;
  missionsDonatedCredits?: number | null;
}

export interface CorpPromotionRecord {
  id: string;
  targetCmdr: string;
  fromRank?: string | null;
  toRank: string;
  note?: string | null;
  recordedBy: string;
  recordedAt: string;
}

export interface CorpRecognitionRecord {
  id: string;
  targetCmdr: string;
  title: string;
  periodLabel?: string | null;
  note?: string | null;
  recordedBy: string;
  recordedAt: string;
}

export interface CorpObjectiveRecord {
  id: string;
  title: string;
  activity: "colonization" | "mining" | "missions" | string;
  targetAmount: number;
  unit: string;
  deadline?: string | null;
  optedIn: boolean;
  currentProgress: number;
  createdBy: string;
  createdAt: string;
}

export interface CorporationOverview {
  window: MissionLedgerWindow | string;
  since?: string | null;
  localCmdrName?: string | null;
  inGameSquadronName?: string | null;
  inGameSquadronRankName?: string | null;
  inGameSquadronRankLevel?: number | null;
  localSummary: LocalContributionSummary;
  sharedPreview: SharedContributionPreview;
  sharing: CorporationSharingSettings;
  promotions: CorpPromotionRecord[];
  recognitions: CorpRecognitionRecord[];
  objectives: CorpObjectiveRecord[];
}


// ---------------------------------------------------------------------------
// Plan 45: Colonization Timeline
// ---------------------------------------------------------------------------

export type ColonizationMilestoneKind =
  | "claim"
  | "beacon"
  | "depot_first_seen"
  | "depot_complete"
  | "depot_failed";

export interface ColonizationMilestone {
  kind: ColonizationMilestoneKind | string;
  timestamp: string;
  marketId?: number | null;
  stationName?: string | null;
  systemName?: string | null;
  systemAddress?: number | null;
}

export interface DepotTimeline {
  marketId: number;
  stationName?: string | null;
  buildType?: string | null;
  progress: number;
  complete: boolean;
  failed: boolean;
  firstSeenAt?: string | null;
  completedAt?: string | null;
  failedAt?: string | null;
  contributedTons: number;
  contributionCount: number;
}

export interface DailyContribution {
  day: string;
  commoditySymbol: string;
  commodityName: string;
  amount: number;
  contributionCount: number;
}

export interface CommodityContributionTotal {
  commoditySymbol: string;
  commodityName: string;
  amount: number;
  contributionCount: number;
}

export interface ColonyTimeline {
  systemAddress?: number | null;
  systemName?: string | null;
  claimAt?: string | null;
  /** False when the colony has depot activity but no claim event in the journals. */
  claimKnown: boolean;
  beaconAt?: string | null;
  firstDepotAt?: string | null;
  completedAt?: string | null;
  milestones: ColonizationMilestone[];
  depots: DepotTimeline[];
  dailyContributions: DailyContribution[];
  commodityTotals: CommodityContributionTotal[];
  contributedTons: number;
}

export interface SquadronBankSnapshot {
  recordedAt: string;
  commoditiesDeposited?: number | null;
  creditsDeposited?: number | null;
  colonisationContributionHigh?: number | null;
}

/** Plan 39 hook: claimed system with its claim date. */
export interface ClaimedSystem {
  systemAddress?: number | null;
  systemName?: string | null;
  claimedAt: string;
}

export interface ColonizationTimeline {
  colonies: ColonyTimeline[];
  bankSnapshots: SquadronBankSnapshot[];
  claimedSystems: ClaimedSystem[];
  backfillDone: boolean;
}

// ---------------------------------------------------------------------------
// Plan 46: Commander Career Dashboard
// ---------------------------------------------------------------------------

export interface CareerField {
  key: string;
  label: string;
  value?: number | null;
  text?: string | null;
  /** "cr" | "ly" | "s" | "" */
  unit: string;
  delta?: number | null;
}

export interface CareerCategory {
  key: string;
  label: string;
  /** "primary" headline categories, "minor" collapsed group (D4). */
  group: string;
  fields: CareerField[];
}

export interface CareerRank {
  key: string;
  label: string;
  rank?: number | null;
  rankName: string;
  progress?: number | null;
  rankDelta?: number | null;
  progressDelta?: number | null;
}

export interface CareerReputation {
  key: string;
  value?: number | null;
  delta?: number | null;
}

export interface CareerSquadron {
  squadronName?: string | null;
  squadronId?: number | null;
  currentRank?: number | null;
  currentRankName?: string | null;
  recordedAt?: string | null;
}

export interface CareerHeadline {
  systemsVisited?: number | null;
  systemsVisitedDelta?: number | null;
  distanceTravelledLy?: number | null;
  distanceTravelledLyDelta?: number | null;
  exobiologySpecies?: number | null;
  exobiologySpeciesDelta?: number | null;
}

export interface CareerBankSnapshot {
  recordedAt: string;
  creditsDeposited?: number | null;
  commoditiesDeposited?: number | null;
}

export interface CareerSummary {
  hasData: boolean;
  /** "previous_session" (D2) or "since". */
  baseline: string;
  baselineAt?: string | null;
  latestStatisticsAt?: string | null;
  firstStatisticsAt?: string | null;
  sessionCount: number;
  snapshotCounts: Record<string, number>;
  headline: CareerHeadline;
  categories: CareerCategory[];
  ranks: CareerRank[];
  reputation: CareerReputation[];
  squadron?: CareerSquadron | null;
  squadronBankLatest?: CareerBankSnapshot | null;
  backfillDone: boolean;
}

// ---------------------------------------------------------------------------
// Plan 47: Engineering Bench
// ---------------------------------------------------------------------------

export interface EngineerProgressRow {
  engineerId: number;
  engineer: string;
  /** "Known" | "Invited" | "Unlocked" */
  progress?: string | null;
  rank?: number | null;
  rankProgress?: number | null;
  updatedAt: string;
}

export interface EngineeringMaterialLine {
  name: string;
  nameLocalised?: string | null;
  count?: number | null;
}

/** Modifier values may be numbers or strings; render them as given. */
export interface EngineeringModifier {
  label: string;
  labelLocalised?: string | null;
  value?: number | string | boolean | null;
  originalValue?: number | string | boolean | null;
  lessIsGood?: boolean | null;
  valueStr?: string | null;
}

export interface EngineeringCraftRow {
  id: number;
  timestamp: string;
  engineer?: string | null;
  blueprintName: string;
  level?: number | null;
  quality?: number | null;
  module: string;
  slot: string;
  ingredients: EngineeringMaterialLine[];
  modifiers: EngineeringModifier[];
  experimentalEffect?: string | null;
}

export interface SynthesisRow {
  id: number;
  timestamp: string;
  name: string;
  materials: EngineeringMaterialLine[];
}

export interface EngineeringHistory {
  crafts: EngineeringCraftRow[];
  synthesis: SynthesisRow[];
  backfillDone: boolean;
}

export interface EngineeredModuleRow {
  key: string;
  /** "fitted" | "stored" */
  source: string;
  item: string;
  itemLocalised?: string | null;
  slot?: string | null;
  blueprintName?: string | null;
  engineer?: string | null;
  level?: number | null;
  quality?: number | null;
  experimentalEffect?: string | null;
  modifiers: EngineeringModifier[];
  shipId?: number | null;
  shipName?: string | null;
  shipType?: string | null;
  shipState?: string | null;
  locationSystem?: string | null;
  locationStation?: string | null;
  inTransit: boolean;
  locationLabel: string;
}

export interface EngineeredModules {
  modules: EngineeredModuleRow[];
  fittedCount: number;
  storedCount: number;
}

// ---------------------------------------------------------------------------
// Plan 48: Station Outfitting & Shipyard Catalogue
// ---------------------------------------------------------------------------

export interface StationModuleHit {
  marketId: number;
  stationName?: string | null;
  starSystem?: string | null;
  symbol: string;
  label: string;
  buyPrice: number;
  snapshotAt?: string | null;
  ageDays?: number | null;
  stale: boolean;
}

export interface StationShipHit {
  marketId: number;
  stationName?: string | null;
  starSystem?: string | null;
  symbol: string;
  label: string;
  shipPrice: number;
  snapshotAt?: string | null;
  ageDays?: number | null;
  stale: boolean;
}

export interface StationModuleSearch {
  stationsCached: number;
  totalMatches: number;
  truncated: boolean;
  results: StationModuleHit[];
}

export interface StationShipSearch {
  stationsCached: number;
  totalMatches: number;
  truncated: boolean;
  results: StationShipHit[];
}

export interface StationCatalogFilter {
  query?: string;
  station?: string;
  system?: string;
}

// Plan 59: Squadron/Fleet Carrier jump schedule & countdown.
export type CarrierJumpStatus =
  | "scheduled"
  | "completed"
  | "superseded"
  | "cancelled";

export interface CarrierJumpScheduleEntry {
  carrierId: number;
  carrierType: string | null;
  destinationSystem: string | null;
  destinationSystemAddress: number | null;
  destinationBody: string | null;
  destinationBodyId: number | null;
  requestedAt: string;
  departureTime: string;
  status: CarrierJumpStatus;
  completedAt: string | null;
}

// Plan 60: On-Foot Kit & Hired Crew Wages Ledger on Profile.
export type NpcCrewStatus = "active" | "fired" | "unknown";

export interface NpcCrewMember {
  crewId: number;
  name: string;
  role: string | null;
  status: NpcCrewStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  firedAt: string | null;
  wagesPaidTotal: number;
  wagePaymentCount: number;
  wageEventCount: number;
  lastWageAt: string | null;
}

export interface SuitLoadoutModule {
  slotName: string;
  suitModuleId: number | null;
  moduleName: string;
  moduleNameLocalised: string | null;
  displayName: string;
  class: number | null;
  weaponMods: string[];
}

export interface SuitLoadoutEntry {
  loadoutId: number;
  loadoutName: string;
  suitId: number;
  suitName: string;
  suitNameLocalised: string | null;
  suitDisplayName: string;
  suitMods: string[];
  modules: SuitLoadoutModule[];
  lastEvent: string;
  updatedAt: string;
  isCurrent: boolean;
}

export interface BackpackItem {
  name: string;
  nameLocalised: string | null;
  displayName: string;
  ownerId: number | null;
  count: number;
}

export interface BackpackSnapshot {
  timestamp: string;
  items: BackpackItem[];
  components: BackpackItem[];
  consumables: BackpackItem[];
  data: BackpackItem[];
}

export interface OnFootCrewLedger {
  crew: NpcCrewMember[];
  totalWagesPaid: number;
  suitLoadouts: SuitLoadoutEntry[];
  currentSuitLoadoutId: number | null;
  backpack: BackpackSnapshot | null;
  backfillDone: boolean;
}

export interface CostCategoryTotal {
  category: string;
  total: number;
  count: number;
}

export interface CostEventRow {
  id: number;
  timestamp: string;
  category: string;
  amount: number;
  faction: string | null;
  detail: string | null;
}

export interface CostOfMistakesSnapshot {
  mistakesTotal: number;
  finesPaidTotal: number;
  finesPaidCount: number;
  bountiesPaidTotal: number;
  bountiesPaidCount: number;
  rebuyTotal: number;
  rebuyCount: number;
  finesAssessedTotal: number;
  finesAssessedCount: number;
  serviceTotal: number;
  refuelTotal: number;
  refuelCount: number;
  repairTotal: number;
  repairCount: number;
  ammoTotal: number;
  ammoCount: number;
  dronesTotal: number;
  dronesCount: number;
  srvRestockTotal: number;
  srvRestockCount: number;
  categories: CostCategoryTotal[];
  recentEvents: CostEventRow[];
  backfillDone: boolean;
}

// ---------------------------------------------------------------------------
// Plan 82: FinTech Trade Desk, Commodity Treasury & Regional Macro Planner
// ---------------------------------------------------------------------------

export interface TradeMarketQuote {
  marketId: number;
  systemName: string;
  stationName: string;
  stationType: string;
  padSize: string;
  distanceLs: number | null;
  posLy: [number, number, number] | null;
  symbol: string;
  name: string;
  buyPrice: number;
  sellPrice: number;
  meanPrice: number;
  stock: number;
  demand: number;
  stockBracket: number;
  demandBracket: number;
  producer: boolean;
  consumer: boolean;
  updatedAt: string;
}

export interface MarketTickRecord {
  marketId: number;
  symbol: string;
  buyPrice: number;
  sellPrice: number;
  stock: number;
  demand: number;
  recordedAt: string;
}

export interface TradeMarketBook {
  stationCount: number;
  quotes: TradeMarketQuote[];
  ticks: MarketTickRecord[];
}

export interface CommodityCostBasisRow {
  symbol: string;
  name: string;
  boughtTons: number;
  boughtCredits: number;
  soldTons: number;
  soldCredits: number;
  weightedAvgBuyCr: number;
  weightedAvgSellCr: number;
  realizedPnlCredits: number;
  openPositionTons: number;
  carrierStockTons: number;
}

export interface CommodityTreasurySnapshot {
  commodities: CommodityCostBasisRow[];
  totalBoughtCredits: number;
  totalSoldCredits: number;
  totalRealizedPnlCredits: number;
  carrierWeeklyUpkeepCredits: number;
  totalCarrierCargoTons: number;
  tradeEventCount: number;
}

// ---------------------------------------------------------------------------
// Plan 87: YKE Technologies Corporate Initiatives, Flight Chronicles & Events
// ---------------------------------------------------------------------------

export interface SquadronInitiative {
  id: string;
  code: string;
  title: string;
  narrativeBrief: string;
  division: string;
  sponsorFaction: string;
  activityKind: string;
  targetSystem?: string | null;
  targetCommodity?: string | null;
  targetAmount: number;
  unit: string;
  autoProgress: number;
  remoteContribProgress?: number;
  manualProgress: number;
  totalProgress: number;
  synced?: boolean;
  status: string;
  startsAt?: string | null;
  endsAt?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSquadronInitiativeInput {
  id?: string | null;
  code?: string | null;
  title: string;
  narrativeBrief?: string | null;
  division?: string | null;
  sponsorFaction?: string | null;
  activityKind: string;
  targetSystem?: string | null;
  targetCommodity?: string | null;
  targetAmount: number;
  unit?: string | null;
  manualProgress?: number | null;
  status?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  createdBy?: string | null;
}

export interface FlightLogEntry {
  id: string;
  entryKind: string;
  title: string;
  body: string;
  cmdrName: string;
  division: string;
  systemName?: string | null;
  bodyName?: string | null;
  shipName?: string | null;
  tags: string[];
  screenshotPath?: string | null;
  initiativeId?: string | null;
  pinned: boolean;
  squadronShared: boolean;
  synced?: boolean;
  loggedAt: string;
  createdAt: string;
}

export interface CreateFlightLogInput {
  entryKind?: string | null;
  title: string;
  body: string;
  cmdrName?: string | null;
  division?: string | null;
  systemName?: string | null;
  bodyName?: string | null;
  shipName?: string | null;
  tags?: string[] | null;
  screenshotPath?: string | null;
  initiativeId?: string | null;
  pinned?: boolean | null;
  squadronShared?: boolean | null;
  loggedAt?: string | null;
}

export interface UpdateFlightLogPatch {
  id: string;
  title?: string | null;
  body?: string | null;
  division?: string | null;
  pinned?: boolean | null;
  squadronShared?: boolean | null;
}

export interface SquadronEventRecord {
  id: string;
  title: string;
  eventKind: string;
  division: string;
  hostCmdr: string;
  stagingSystem?: string | null;
  stagingStation?: string | null;
  brief: string;
  startsAt: string;
  rsvpStatus: string;
  goingCount?: number;
  tentativeCount?: number;
  synced?: boolean;
  initiativeId?: string | null;
  createdAt: string;
}

export interface UpsertSquadronEventInput {
  id?: string | null;
  title: string;
  eventKind?: string | null;
  division?: string | null;
  hostCmdr?: string | null;
  stagingSystem?: string | null;
  stagingStation?: string | null;
  brief?: string | null;
  startsAt: string;
  rsvpStatus?: string | null;
  initiativeId?: string | null;
}

export interface SquadronRoleplayBundle {
  initiatives: SquadronInitiative[];
  flightLogs: FlightLogEntry[];
  events: SquadronEventRecord[];
  activeInitiativeCount: number;
  pinnedLogCount: number;
}
