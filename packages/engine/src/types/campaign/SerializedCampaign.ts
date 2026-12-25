/**
 * Campaign Persistence Types
 *
 * Wire and storage types for server-side campaign persistence. The
 * `SerializedCampaign` envelope wraps a JSON-safe `SerializedCampaignBody`
 * with a schema version, ids, save timestamp, origin device, and a
 * monotonic write `version` used for optimistic-concurrency conflict
 * detection.
 */

import type { IBattleCorrectionRecord } from '@/types/campaign/BattleCorrection';
import type { BattleResult } from '@/types/gameplay/BattleResult';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '../combat/CombatOutcome';
import type {
  IGmCampaignProjectedEffect,
  IGmTimeCascadeProjectedEffect,
} from '../interventions';
import type { IShoppingList } from './acquisition/acquisitionTypes';
import type { IBattleLossOffer } from './BattleLossOffer';
import type { IPendingBattleUnitManifest } from './BattleUnitManifest';
import type { IOwedJourney } from './Campaign';
import type {
  ICampaignActiveContract,
  ICampaignContractMarket,
} from './CampaignCommandExtensions';
import type { ICampaignLoan } from './CampaignLoan';
import type { ICampaignOptions } from './CampaignOptions';
import type { ICampaignRosterEntry } from './CampaignRosterEntry';
import type { CampaignEventScope } from './CampaignSync';
import type { CampaignType } from './CampaignType';
import type { ICoopSession } from './CoopSession';
import type { IFactionStanding } from './factionStanding/IFactionStanding';
import type { IForce } from './Force';
import type { IDailyBattleAuditEntry } from './IDailyBattleAuditEntry';
import type {
  ILegacyCombatStateFlag,
  IUnappliedDeltaQuarantineRecord,
} from './LegacyCombatStateMigration';
import type {
  IPersonnelMarketOffer,
  IUnitDelivery,
  IUnitMarketOffer,
} from './markets/marketTypes';
import type { IMission } from './Mission';
import type { IPartsInventoryItem } from './PartsInventory';
import type { IMoraleTransition, IUnitPrestige, MoraleState } from './Prestige';
import type {
  ICapturedPerson,
  ICapturedRansomOffer,
  IPrisoner,
  IPrisonerCustody,
  IPrisonerRansomOffer,
} from './Prisoner';
import type { IUnitMaintenance } from './quality/IUnitQuality';
import type { IRefitOrder } from './Refit';
import type { IRepairTicket } from './RepairTicket';
import type { IRosterUnitProjection } from './RosterUnitProjection';
import type { ISalvageAllocation, ISalvageReport } from './Salvage';
import type { ICombatTeam } from './scenario/scenarioTypes';
import type { IUnitCombatState, IUnitMaxState } from './UnitCombatState';

// =============================================================================
// Serialized campaign body
// =============================================================================

/**
 * JSON-safe transaction shape. The live `Transaction` carries a `Money`
 * instance and a `Date`; both are flattened here so the body survives
 * `JSON.stringify` / `JSON.parse` without custom revivers.
 */
export interface SerializedTransaction {
  readonly id: string;
  readonly type: string;
  /** Amount in C-bills (the `Money.amount` scalar). */
  readonly amount: number;
  /** ISO 8601 string. */
  readonly date: string;
  readonly description: string;
  /** What happened during the days a solo order took. */
  readonly notes?: readonly string[];
}

/**
 * JSON-safe form of the amortization-engine `ILoan` (`IFinances.loans`).
 * The live record carries `Money` instances and `Date`s; both are
 * flattened here (Money → C-bill scalar, Date → ISO string) so the
 * ledger survives `JSON.stringify`/`JSON.parse` without custom revivers —
 * the same convention `finances.transactions` already follows, mirroring
 * the store path's `SerializedAmortizedLoan`
 * (`useCampaignStore.persistence.ts`, audit D-1 / W3.1).
 */
export interface SerializedAmortizedLoan {
  readonly id: string;
  /** Principal in C-bills (the `Money.amount` scalar). */
  readonly principal: number;
  readonly annualRate: number;
  readonly termMonths: number;
  /** Monthly payment in C-bills. */
  readonly monthlyPayment: number;
  /** Remaining principal in C-bills. */
  readonly remainingPrincipal: number;
  /** ISO 8601 string. */
  readonly startDate: string;
  /** ISO 8601 string. */
  readonly nextPaymentDate: string;
  readonly paymentsRemaining: number;
  readonly isDefaulted: boolean;
}

/**
 * JSON-safe finances shape — `Money` instances replaced by C-bill
 * scalars, transaction `Date`s replaced by ISO strings.
 */
export interface SerializedFinances {
  readonly transactions: readonly SerializedTransaction[];
  /** Balance in C-bills. */
  readonly balance: number;
  /**
   * Amortization-engine loan ledger (`IFinances.loans`), flattened to
   * JSON-safe scalars (W3.1 follow-on T3, 2026-06-09 audit). Optional —
   * absent on pre-fix snapshots and on campaigns that never used the
   * loan system.
   */
  readonly loans?: readonly SerializedAmortizedLoan[];
}

/**
 * JSON-safe roster entry carried beside the campaign body. Campaign roster
 * state lives outside `ICampaign`, but server-backed load/reload flows need
 * this projection to rebuild the dashboard roster and personnel surfaces.
 */
export interface SerializedCampaignRosterEntry extends Omit<
  ICampaignRosterEntry,
  'hireDate' | 'lastPromotionDate' | 'salary'
> {
  /** ISO 8601 string. */
  readonly hireDate: string;
  /** Salary in C-bills (the `Money.amount` scalar). */
  readonly salary?: number;
  /** ISO 8601 string. */
  readonly lastPromotionDate?: string;
}

/** JSON-safe campaign mission-history projection from the roster store. */
export interface SerializedCampaignRosterMissionRecord {
  readonly id: string;
  readonly missionNumber: number;
  readonly name: string;
  readonly result: BattleResult | 'pending';
  readonly encounterId?: string;
  readonly gameSessionId?: string;
  readonly campaignId: string;
  readonly deployedUnitIds: readonly string[];
  readonly completedAt?: string;
  readonly turnsPlayed?: number;
}

/**
 * Thin server snapshot of `useCampaignRosterStore`. Damage remains canonical
 * on `SerializedCampaignBody.unitCombatStates`; this snapshot is only the
 * display/personnel/mission projection required to recover campaign UI after
 * local client state is cleared.
 */
export interface SerializedCampaignRosterState {
  readonly campaignId: string;
  readonly units: readonly IRosterUnitProjection[];
  readonly pilots: readonly SerializedCampaignRosterEntry[];
  readonly missions: readonly SerializedCampaignRosterMissionRecord[];
  readonly activeMissionId: string | null;
  readonly missionCount: number;
}

/**
 * `ICampaign` with every `Map` field replaced by an array of
 * `[key, value]` pairs and every `Date` field replaced by an ISO 8601
 * string. This is the JSON-safe campaign body wrapped by the envelope.
 *
 * A campaign key missing from this interface fails the typecheck in
 * `serverFieldMirror.test.ts`.
 */
export interface SerializedCampaignBody {
  /** Server-owned. Whole-envelope writes cannot supply a selection. */
  readonly houseRules?: CampaignHouseRules;
  readonly id: string;
  readonly name: string;
  /** `ICampaign.currentDate` as an ISO 8601 string. */
  readonly currentDate: string;
  readonly factionId: string;
  /** `ICampaign.forces` as an array of `[forceId, force]` pairs. */
  readonly forces: ReadonlyArray<readonly [string, IForce]>;
  readonly rootForceId: string;
  /** `ICampaign.missions` as an array of `[missionId, mission]` pairs. */
  readonly missions: ReadonlyArray<readonly [string, IMission]>;
  readonly finances: SerializedFinances;
  readonly factionStandings: Record<string, IFactionStanding>;
  readonly shoppingList?: IShoppingList;
  readonly options: ICampaignOptions;
  readonly campaignType: CampaignType;
  readonly activePreset?: string;
  /** `ICampaign.campaignStartDate` as an ISO 8601 string (when present). */
  readonly campaignStartDate?: string;
  readonly description?: string;
  readonly iconUrl?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly unitCombatStates: Readonly<Record<string, IUnitCombatState>>;
  readonly partsInventory?: readonly IPartsInventoryItem[];
  readonly repairQueue?: readonly IRepairTicket[];
  readonly unitMaxStates?: Readonly<Record<string, IUnitMaxState>>;
  readonly salvageAllocations?: Readonly<Record<string, ISalvageAllocation>>;
  readonly salvageReports?: Readonly<Record<string, ISalvageReport>>;
  readonly pendingBattleOutcomes?: readonly ICombatOutcome[];
  readonly processedBattleIds?: readonly string[];
  /** T1 launch manifests for battles not yet applied, keyed by match id. */
  readonly battleUnitManifests?: Readonly<
    Record<string, IPendingBattleUnitManifest>
  >;
  /** Legacy session-keyed combat states awaiting the user's review. */
  readonly legacyCombatStateFlags?: readonly ILegacyCombatStateFlag[];
  /** Unapplied legacy deltas awaiting a confirmed quarantine write. */
  readonly pendingQuarantineRecords?: readonly IUnappliedDeltaQuarantineRecord[];
  readonly gmInterventionEvents?: readonly IGmCampaignProjectedEffect[];
  readonly timeCascadeEvents?: readonly IGmTimeCascadeProjectedEffect[];
  /** Days whose work a co-op advance still owes (`ICampaign.owedDayWork`). */
  readonly owedDayWork?: readonly string[];
  /** The journey those days belong to (`ICampaign.owedJourney`). */
  readonly owedJourney?: IOwedJourney;
  readonly recentlyAppliedOutcomes?: readonly IAppliedCombatOutcome[];
  /** Daily post-battle audit entries shown on the campaign dashboard. */
  readonly dailyBattleAudit?: readonly IDailyBattleAuditEntry[];
  /**
   * The campaign's loan ledger (CP2b — `add-campaign-command-ui`,
   * design D4). Optional and absent on pre-CP2b snapshots. Every
   * `ICampaignLoan` field is already a JSON-safe scalar, so the ledger
   * serializes directly with no flattening.
   */
  readonly loans?: readonly ICampaignLoan[];
  /**
   * Campaign RNG seed for replayable daily rolls (audit D-10, 2026-06-09
   * remediation W3.4). Optional and absent on pre-fix snapshots —
   * consumers fall back to an id-derived seed.
   */
  readonly rngSeed?: number;
  // ---------------------------------------------------------------------------
  // W3.1 follow-on (T3, 2026-06-09 audit): the fields below mirror the store
  // path (`SerializedCampaignState` in useCampaignStore.persistence.ts) into
  // the server body. All optional — absent on pre-fix snapshots, which makes
  // a pre-fix payload indistinguishable from a post-fix payload that never
  // set the fields, so no schemaVersion bump / migration rung is needed.
  // Every shape is already JSON-safe (scalars, strings, plain records).
  // ---------------------------------------------------------------------------
  /** Combat teams for AtB scenario generation. */
  readonly combatTeams?: readonly ICombatTeam[];
  /** Refit orders (`add-campaign-refit-and-prestige` D2). */
  readonly refitOrders?: readonly IRefitOrder[];
  /** Per-unit campaign loadouts written by completed refits (D5). */
  readonly unitConfigurations?: Readonly<Record<string, MechBuildConfig>>;
  /** Per-unit prestige scores (D7). */
  readonly unitPrestige?: readonly IUnitPrestige[];
  /** How well each unit is kept, by unit id. */
  readonly unitMaintenance?: Readonly<Record<string, IUnitMaintenance>>;
  /** Wrecks the employer offers money for, until the player chooses. */
  readonly battleLossOffers?: readonly IBattleLossOffer[];
  /** Results the game master replaced after they had counted, oldest first. */
  readonly battleCorrections?: readonly IBattleCorrectionRecord[];
  /** Company morale state (D8). */
  readonly moraleState?: MoraleState;
  /** Company morale transition history (D9). */
  readonly moraleTransitions?: readonly IMoraleTransition[];
  /** Match ids of the outcomes company morale has already counted. */
  readonly moraleCountedMatchIds?: readonly string[];
  /** Starmap "you are here" pin (`wire-starmap-into-campaign`). */
  readonly currentSystemId?: string;
  readonly arrivesOn?: string;
  /** Prisoners of war and the ransom offer open on them (`ICampaign`). */
  readonly prisoners?: readonly IPrisoner[];
  readonly prisonerRansomOffer?: IPrisonerRansomOffer;
  readonly prisonerCustody?: IPrisonerCustody;
  /** Our own people in enemy hands and the enemy's price (`ICampaign`). */
  readonly capturedPeople?: readonly ICapturedPerson[];
  readonly capturedRansomOffer?: ICapturedRansomOffer;
  /**
   * Co-op session metadata (`wire-coop-campaign-route`, Wave 6.1). Absent
   * on single-player campaigns; present on host or guest mirror campaigns
   * so a server-restored campaign still mounts the co-op surfaces.
   */
  readonly coopSession?: ICoopSession;
  /** Personnel-market hiring offers (CP2b design D2). */
  readonly personnelMarket?: readonly IPersonnelMarketOffer[];
  /** Contract-market offers + declined ids (CP2b design D5). */
  readonly contractMarket?: ICampaignContractMarket;
  /**
   * @deprecated Legacy envelope field retained for read-tolerant loading.
   * Dashboard state derives from `campaign.missions` instead.
   */
  readonly activeContract?: ICampaignActiveContract;
  /** Unit-market offers stored by unitMarketProcessor (audit D-7, W3.4). */
  readonly unitMarket?: readonly IUnitMarketOffer[];
  /** Bought units that have not arrived yet. */
  readonly unitDeliveries?: readonly IUnitDelivery[];
  /** Server-backed projection of the separate campaign roster store. */
  readonly rosterProjection?: SerializedCampaignRosterState;
}

// =============================================================================
// Authority metadata (design D2)
// =============================================================================

/**
 * Source instance: this hosting server owns command execution. The
 * discriminant carries no extra fields so a replica cannot be inferred
 * from an absent grant.
 */
export interface ISourceCampaignAuthority {
  readonly role: 'source';
}

/**
 * Replica instance: a stored fact that this copy is not the source.
 * Commands must not execute here; intents forward to the source named
 * by `sourceInstanceId` under `grantId` / `scopes`.
 */
export interface IReplicaCampaignAuthority {
  readonly role: 'replica';
  readonly sourceInstanceId: string;
  readonly grantId: string;
  readonly scopes: readonly CampaignEventScope[];
  readonly revokedAt?: string;
}

/**
 * Discriminated authority union. Switch on `role` and use `never` in
 * the default branch so a new role is a compile error, not a silent
 * source default.
 */
export type CampaignAuthority =
  | ISourceCampaignAuthority
  | IReplicaCampaignAuthority;

// =============================================================================
// Serialized campaign envelope
// =============================================================================

/**
 * The wire and storage format for a persisted campaign. Fully
 * JSON-serializable — `JSON.parse(JSON.stringify(envelope))` reproduces
 * it without loss.
 *
 * `instanceId` names the hosting server (not the browser tab). `authority`
 * is a stored fact: source or replica. Pre-field rows are backfilled by
 * the schema ladder; they are never inferred from connection state.
 */
export interface SerializedCampaign {
  /** Schema version of `body`; drives the migration ladder on read. */
  readonly schemaVersion: number;
  /** Campaign id — matches `body.id` and the server keyspace key. */
  readonly campaignId: string;
  /** ISO 8601 timestamp the snapshot was written. */
  readonly savedAt: string;
  /** Stable id of the device that wrote this snapshot. */
  readonly originDeviceId: string;
  /** Monotonic write counter — incremented on every clean server write. */
  readonly version: number;
  /**
   * Stable id of the hosting server that stores this envelope. Survives
   * process restart; never minted per write.
   */
  readonly instanceId: string;
  /** Stored source/replica fact. Absent on pre-D2 rows until migration. */
  readonly authority: CampaignAuthority;
  /**
   * The journal revision this row was last MATERIALIZED from by the source
   * (task 6.1 / P0b). Absent on every row the source has never materialized,
   * which is every row before its first accepted contract — so no migration
   * and no new column is required to introduce it.
   */
  readonly sourceReplayFence?: ICampaignSourceReplayFence;
  /** The JSON-safe campaign body. */
  readonly body: SerializedCampaignBody;
}

/**
 * The durable watermark a source materialization leaves on the `campaigns`
 * row ("Borrowed-handle campaign
 * writes SHALL use CAS and a `sourceReplayFence` that rejects later generic
 * whole-envelope overwrites").
 *
 * One number, because one number is all the two duties need: a replay
 * standing AT it has already been applied, and a replay standing BEHIND it
 * would regress the row. It is deliberately NOT the row `version` (that is
 * the whole-envelope PUT's compare-and-swap token) and NOT the private
 * envelope's `baseline.rootPublicRevision` (that is the PRE-append capture
 * point). Those three numbers stay distinct.
 */
export interface ICampaignSourceReplayFence {
  /** Journal revision the row was materialized THROUGH, inclusive. */
  readonly rootPublicRevision: number;
}

// =============================================================================
// List + metadata projections
// =============================================================================

/**
 * Lightweight campaign summary returned by `GET /api/campaigns`. Carries
 * only the fields a campaign-list view needs — never the full body.
 */
export interface ICampaignSummary {
  /** Source-owned local campaigns open through the verified operations page. */
  readonly solo?: {
    readonly personnel: number;
    readonly forces: number;
    readonly missions: number;
  };
  readonly id: string;
  readonly name: string;
  readonly factionId: string;
  /** Campaign in-game date as an ISO 8601 string. */
  readonly currentDate: string;
  /** Balance in C-bills. */
  readonly balance: number;
  /** ISO 8601 timestamp of the last server write. */
  readonly updatedAt: string;
  /** Hosting-server instance id (same value as the stored envelope). */
  readonly instanceId: string;
  /** Stored authority fact so list UI can state source vs replica. */
  readonly authority: CampaignAuthority;
}

/**
 * Save-metadata surfaced to the dashboard — describes the most recent
 * server write without the campaign body.
 */
export interface ICampaignSaveMetadata {
  /** ISO 8601 timestamp of the last successful save, or `null` if never saved. */
  readonly lastSavedAt: string | null;
  /** Schema version of the last saved snapshot. */
  readonly schemaVersion: number;
  /** Device that produced the last saved snapshot, or `null` if never saved. */
  readonly originDeviceId: string | null;
  /** Monotonic version of the last saved snapshot. */
  readonly version: number;
  /** Hosting-server instance id of the last saved snapshot, or null. */
  readonly instanceId: string | null;
  /** Stored authority of the last saved snapshot, or null if never saved. */
  readonly authority: CampaignAuthority | null;
}
