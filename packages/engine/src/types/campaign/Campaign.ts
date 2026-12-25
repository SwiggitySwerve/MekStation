/**
 * Campaign Aggregate - Root entity for campaign management
 *
 * Aggregates personnel, forces, missions, and finances into a single
 * campaign entity. References MekStation units via their IDs (does not
 * duplicate unit data).
 *
 * @module campaign/Campaign
 */

import type { IBattleCorrectionRecord } from '@/types/campaign/BattleCorrection';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '../combat/CombatOutcome';
import type { IGmCampaignProjectedEffect } from '../interventions/GmCampaignInterventionTypes';
import type { IGmTimeCascadeProjectedEffect } from '../interventions/GmTimeCascadeInterventionTypes';
import type { IShoppingList } from './acquisition/acquisitionTypes';
import type { IBattleLossOffer } from './BattleLossOffer';
import type { IPendingBattleUnitManifest } from './BattleUnitManifest';
import type { ICampaignOptions } from './CampaignOptions';
import type { ICoopSession } from './CoopSession';
import type { IFactionStanding } from './factionStanding/IFactionStanding';
import type { IFinances } from './IFinances';
import type {
  ILegacyCombatStateFlag,
  IUnappliedDeltaQuarantineRecord,
} from './LegacyCombatStateMigration';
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
import type { ISalvageAllocation, ISalvageReport } from './Salvage';
import type { ICombatTeam } from './scenario/scenarioTypes';
import type { IUnitCombatState, IUnitMaxState } from './UnitCombatState';

import { campaignDateFrom, DEFAULT_CAMPAIGN_START } from './campaignStart';
import { CampaignType } from './CampaignType';
import { createDefaultCampaignOptions } from './createDefaultCampaignOptions';
import { MissionStatus } from './enums';
import { type IForce, getAllUnits as getForceUnits } from './Force';
import { type IMission, type IContract, createContract } from './Mission';
import { Money } from './Money';

// Re-export Mission types for backwards compatibility
export type { IMission, IContract };
export { createContract };
export type { ICampaignOptions, TurnoverFrequency } from './CampaignOptions';
export { createDefaultCampaignOptions } from './createDefaultCampaignOptions';

// =============================================================================
// Campaign Interface
// =============================================================================

/**
 * A journey a co-op host's clock made before its work was done: `days` days
 * from `departs` (ISO date) to `systemId`, the fee not paid yet.
 */
export interface IOwedJourney {
  readonly systemId: string;
  readonly departs: string;
  readonly days: number;
}

/**
 * Root campaign aggregate entity.
 *
 * The campaign is the top-level entity that owns all other campaign entities:
 * - Forces (Map<string, IForce>)
 * - Missions (Map<string, IMission>)
 * - Finances (IFinances)
 *
 * Personnel state is owned by `useCampaignRosterStore` (the canonical
 * source of truth as of `wire-iperson-hard-cutover` PR4). The legacy
 * `personnel` map was removed in PR4 — every read/write path now goes
 * through the roster store.
 *
 * Units are referenced by ID (string[]) in forces, not duplicated here.
 * Unit data lives in MekStation's unit stores.
 *
 * @example
 * const campaign: ICampaign = {
 *   id: 'campaign-001',
 *   name: "Wolf's Dragoons",
 *   currentDate: new Date('3025-01-01'),
 *   factionId: 'mercenary',
 *   forces: new Map(),
 *   rootForceId: 'force-root',
 *   missions: new Map(),
 *   finances: { transactions: [], balance: Money.ZERO },
 *   options: createDefaultCampaignOptions(),
 *   createdAt: '2026-01-26T10:00:00Z',
 *   updatedAt: '2026-01-26T10:00:00Z',
 * };
 */
export interface ICampaign {
  /** Unique identifier */
  readonly id: string;

  /** Campaign name */
  readonly name: string;

  /** Current in-game date */
  readonly currentDate: Date;

  /** Player's faction ID (e.g., 'davion', 'steiner', 'mercenary') */
  readonly factionId: string;

  /** All forces in the campaign (hierarchical tree) */
  readonly forces: Map<string, IForce>;

  /** ID of the root force (top of hierarchy) */
  readonly rootForceId: string;

  /** All missions in the campaign */
  readonly missions: Map<string, IMission>;

  /** Campaign finances */
  readonly finances: IFinances;

  /** Faction standings (regard tracking) */
  readonly factionStandings: Record<string, IFactionStanding>;

  /** Shopping list for acquisition system */
  readonly shoppingList?: IShoppingList;

  /** Combat teams for AtB scenario generation (optional) */
  readonly combatTeams?: readonly ICombatTeam[];

  /** Campaign options */
  readonly options: ICampaignOptions;

  /** Campaign type classification */
  readonly campaignType: CampaignType;

  /** Active preset used at creation (optional, existing campaigns default to CUSTOM) */
  readonly activePreset?: string;

  /** Campaign start date (when campaign was created in-game) */
  readonly campaignStartDate?: Date;

  /** Campaign description (optional) */
  readonly description?: string;

  /** Campaign icon/logo URL (optional) */
  readonly iconUrl?: string;

  /** Creation timestamp (ISO 8601) */
  readonly createdAt: string;

  /** Last update timestamp (ISO 8601) */
  readonly updatedAt: string;

  /**
   * Canonical post-deploy combat state per unit, keyed by unitId.
   * Populated by createInitialCombatState at first deploy, updated by
   * postBattleProcessor, reset by repair completion. Absent entry means
   * the unit has not yet been deployed (or its combat state was reset
   * post-repair).
   */
  readonly unitCombatStates: Readonly<Record<string, IUnitCombatState>>;

  /** Shared warehouse of owned parts from salvage, acquisition, and manual fixes. */
  readonly partsInventory?: readonly IPartsInventoryItem[];

  /** Repair queue generated after combat and drained by the repair-progress processor. */
  readonly repairQueue?: readonly IRepairTicket[];

  /** Full-health reference snapshots used to clamp repair completion. */
  readonly unitMaxStates?: Readonly<Record<string, IUnitMaxState>>;

  /** Salvage allocations awaiting or reflecting player accept/decline decisions. */
  readonly salvageAllocations?: Readonly<Record<string, ISalvageAllocation>>;

  /** UI/report summaries for generated salvage allocations. */
  readonly salvageReports?: Readonly<Record<string, ISalvageReport>>;

  /** Battle outcomes still awaiting campaign application. */
  readonly pendingBattleOutcomes?: readonly ICombatOutcome[];

  /** Battle ids already applied to campaign state. */
  readonly processedBattleIds?: readonly string[];

  /**
   * T1 launch manifests for battles not yet applied, keyed by match id:
   * which roster unit each player session unit is. Written when the
   * session is created; moved onto the applied outcome record when
   * `postBattleProcessor` applies the battle.
   */
  readonly battleUnitManifests?: Readonly<
    Record<string, IPendingBattleUnitManifest>
  >;

  /**
   * Session-keyed combat states from older saves that the legacy migration
   * could not attribute to a roster unit. Shown on the dashboard until the
   * user dismisses them; the original states live outside the payload.
   */
  readonly legacyCombatStateFlags?: readonly ILegacyCombatStateFlag[];

  /**
   * Unapplied legacy deltas (carrying the delta itself) whose device-local
   * quarantine write is not confirmed yet. Released only once the write
   * resolved; independent of `recentlyAppliedOutcomes` and of the flags,
   * so neither pruning nor dismissing can lose a delta.
   */
  readonly pendingQuarantineRecords?: readonly IUnappliedDeltaQuarantineRecord[];

  /**
   * Approved GM campaign intervention effects retained for audit/replay
   * surfaces. The player-facing action log projects only public summaries;
   * GM-only metadata stays in the intervention/action ledger records.
   */
  readonly gmInterventionEvents?: readonly IGmCampaignProjectedEffect[];

  /**
   * Approved GM time-cascade effects retained for audit/replay surfaces.
   * Player projections expose only the public summary; GM-private metadata
   * stays in intervention/action ledger records.
   */
  readonly timeCascadeEvents?: readonly IGmTimeCascadeProjectedEffect[];

  /**
   * Days (ISO dates, oldest first) a co-op host's clock left before their
   * work was done (owedDayWork). Absent when none is owed.
   */
  readonly owedDayWork?: readonly string[];

  /** The journey the owed days from `departs` belong to (owedDayWork). */
  readonly owedJourney?: IOwedJourney;

  /** Applied outcomes retained for current morale/windowed processors. */
  readonly recentlyAppliedOutcomes?: readonly IAppliedCombatOutcome[];

  /**
   * Refit orders for owned campaign units (`add-campaign-refit-and-prestige`,
   * design D2). Optional — absent on campaigns created before the change;
   * defaults to an empty list. Refit processors narrow when they read.
   */
  readonly refitOrders?: readonly IRefitOrder[];

  /**
   * Per-unit campaign configuration, keyed by unitId
   * (`add-campaign-refit-and-prestige`, design D5). The refit day
   * processor writes a unit's completed `targetConfiguration` here when a
   * refit finishes — this is the unit's current campaign loadout. Optional
   * and absent on pre-change campaigns.
   */
  readonly unitConfigurations?: Readonly<Record<string, MechBuildConfig>>;

  /**
   * Per-unit prestige scores (`add-campaign-refit-and-prestige`, design D7).
   * Optional — absent on pre-change campaigns; defaults to an empty list.
   */
  readonly unitPrestige?: readonly IUnitPrestige[];

  /** How well each unit is kept, by unit id. Absent means standard quality. */
  readonly unitMaintenance?: Readonly<Record<string, IUnitMaintenance>>;
  /** Wrecks the employer offers money for, until the player chooses. */
  readonly battleLossOffers?: readonly IBattleLossOffer[];
  /** Results the game master replaced after they had counted, oldest first. */
  readonly battleCorrections?: readonly IBattleCorrectionRecord[];

  /**
   * Company morale state (`add-campaign-refit-and-prestige`, design D8).
   * Optional — absent on pre-change campaigns; defaults to
   * `MoraleState.Steady`.
   */
  readonly moraleState?: MoraleState;

  /**
   * Ordered company-morale transition history, oldest first
   * (`add-campaign-refit-and-prestige`, design D9). Optional — defaults to
   * an empty list.
   */
  readonly moraleTransitions?: readonly IMoraleTransition[];

  /**
   * Match ids of the battle outcomes company morale has already counted, so a
   * victory or defeat moves morale once instead of on each of the 31 days it
   * stays in `recentlyAppliedOutcomes`. Holds exactly the ids of the outcomes
   * still in that window after the last morale evaluation. Optional — absent
   * on older campaigns, where the in-window outcomes are counted once on the
   * first evaluation after loading.
   */
  readonly moraleCountedMatchIds?: readonly string[];

  /**
   * Co-op session metadata (`wire-coop-campaign-route`, Wave 6.1).
   *
   * Absent (the `undefined` case) means single-player — every co-op
   * surface in the campaign page tree SHALL skip render in that case.
   * Present means a shared co-op campaign; `coopSession.mode` decides
   * whether the local user sees host (`HostGmReviewSurface`) or guest
   * (`GuestProposalSurface` overlays) surfaces.
   */
  readonly coopSession?: ICoopSession;

  /**
   * Campaign RNG seed (audit D-10, 2026-06-09 remediation W3.4).
   *
   * Stamped once at campaign creation and persisted with the campaign.
   * Daily processors derive their outcome rolls from per-(seed, day,
   * processor) streams via `lib/campaign/utils/campaignRng` so campaign
   * days are replayable. OPTIONAL for backward compatibility — legacy
   * campaigns without the field fall back to an id-derived seed.
   */
  readonly rngSeed?: number;

  /**
   * Current star-system location (`wire-starmap-into-campaign`, Wave 6.4).
   *
   * The player's "you are here" pin on the starmap. The field is OPTIONAL
   * for backward compatibility — a legacy campaign without the field is
   * treated as stationed at `'terra'` by all UI surfaces (the canonical
   * default). Updated EXCLUSIVELY via the `useCampaignStore.travelToSystem`
   * action so the activity-log entry and seed-dataset validation
   * invariants are enforced together.
   */
  readonly currentSystemId?: string;

  /** ISO date the company reaches `currentSystemId`, set on departure. */
  readonly arrivesOn?: string;

  /** Enemy pilots held as prisoners of war. Absent when none. */
  readonly prisoners?: readonly IPrisoner[];

  /** The ransom offer open on some of them. Absent when none. */
  readonly prisonerRansomOffer?: IPrisonerRansomOffer;

  /** Temporary holding capacity and the matter awaiting an answer. */
  readonly prisonerCustody?: IPrisonerCustody;

  /** The company's own people in enemy hands. Absent when none. */
  readonly capturedPeople?: readonly ICapturedPerson[];

  /** What the enemy asks for some of them. Absent when nothing is offered. */
  readonly capturedRansomOffer?: ICapturedRansomOffer;
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Gets all unit IDs from all forces in the campaign.
 *
 * Traverses the entire force tree and collects all unit IDs.
 * Does not include duplicate IDs.
 *
 * @param campaign - The campaign to query
 * @returns Array of unique unit IDs
 *
 * @example
 * const unitIds = getAllUnits(campaign);
 * logger.debug(`Campaign has ${unitIds.length} units`);
 */
export function getAllUnits(campaign: ICampaign): string[] {
  const unitIds = new Set<string>();

  // Get root force
  const rootForce = campaign.forces.get(campaign.rootForceId);
  if (!rootForce) {
    return [];
  }

  // Collect all units from root force and descendants
  const allUnitIds = getForceUnits(rootForce, campaign.forces);
  allUnitIds.forEach((id) => unitIds.add(id));

  return Array.from(unitIds);
}

/**
 * Gets missions by status.
 *
 * @param campaign - The campaign to query
 * @param status - The status to filter by
 * @returns Array of missions with the given status
 *
 * @example
 * const active = getMissionsByStatus(campaign, MissionStatus.ACTIVE);
 */
export function getMissionsByStatus(
  campaign: ICampaign,
  status: MissionStatus,
): IMission[] {
  return Array.from(campaign.missions.values()).filter(
    (mission) => mission.status === status,
  );
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Creates a new campaign with default values.
 *
 * @param name - Campaign name
 * @param factionId - Player's faction ID
 * @param options - Optional partial campaign options (merged with defaults)
 * @param campaignType - Kind of force
 * @param startDate - First campaign day; 1 January 3025 when not given
 * @returns A new ICampaign instance
 *
 * @example
 * const campaign = createCampaign("Wolf's Dragoons", 'mercenary');
 *
 * @example
 * const campaign = createCampaign("Davion Guards", 'davion', {
 *   startingFunds: 10000000,
 *   salaryMultiplier: 1.5,
 * });
 */
/**
 * Generates a unique ID with timestamp and random component.
 * @param prefix - Prefix for the ID (e.g., 'campaign', 'force')
 * @returns Unique ID string
 */
function generateUniqueId(prefix: string): string {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 9);
  return `${prefix}-${timestamp}-${random}`;
}

export function createCampaign(
  name: string,
  factionId: string,
  options?: Partial<ICampaignOptions>,
  campaignType: CampaignType = CampaignType.MERCENARY,
  startDate: Date = campaignDateFrom(DEFAULT_CAMPAIGN_START),
): ICampaign {
  const now = new Date().toISOString();
  const defaultOptions = createDefaultCampaignOptions();
  const mergedOptions: ICampaignOptions = options
    ? { ...defaultOptions, ...options }
    : defaultOptions;

  // Create root force with unique ID
  const rootForceId = generateUniqueId('force');

  return {
    id: generateUniqueId('campaign'),
    name,
    currentDate: startDate,
    factionId,
    forces: new Map(),
    rootForceId,
    missions: new Map(),
    finances: {
      transactions: [],
      balance: new Money(mergedOptions.startingFunds),
    },
    factionStandings: {},
    shoppingList: { items: [] },
    options: mergedOptions,
    campaignType,
    campaignStartDate: startDate,
    createdAt: now,
    updatedAt: now,
    // Per canonicalize-unit-combat-state PR-A: ICampaign owns the
    // canonical post-deploy combat-state map. Fresh campaigns start
    // empty; createInitialCombatState writes entries on first deploy.
    unitCombatStates: {},
    partsInventory: [],
    // Audit D-10 (2026-06-09, W3.4): the only intentionally random step —
    // every daily outcome roll after creation derives deterministically
    // from this persisted seed (see lib/campaign/utils/campaignRng).
    rngSeed: Math.floor(Math.random() * 0x100000000) >>> 0,
  };
}
