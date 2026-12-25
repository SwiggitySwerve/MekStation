/**
 * Mission and Contract entities for campaign management
 *
 * Missions are containers for scenarios (battles). Contracts extend missions
 * with employer, payment terms, and salvage/command rights.
 *
 * Based on MekHQ Mission.java and Contract.java, simplified for MVP.
 *
 * @module campaign/Mission
 */

import type { IContractBattle } from './ContractBattle';
import type { IContractLifecycleState } from './ContractLifecycleRules';
import type { IContractTerms } from './contracts/contractTerms';
import type { AtBContractType } from './contracts/contractTypes';
import type { AtBMoraleLevel } from './scenario/scenarioTypes';

import { MissionStatus } from './enums/MissionStatus';
import { type IPaymentTerms, createDefaultPaymentTerms } from './PaymentTerms';

// =============================================================================
// Salvage Rights
// =============================================================================

/**
 * Salvage rights determine how battlefield salvage is divided.
 *
 * - None: No salvage rights (employer keeps all)
 * - Exchange: Unit can exchange salvage for cash at a percentage
 * - Integrated: Unit keeps a percentage of salvage directly
 */
export type SalvageRights = 'None' | 'Exchange' | 'Integrated';

// =============================================================================
// Command Rights
// =============================================================================

/**
 * Command rights determine who controls tactical decisions.
 *
 * - Independent: Unit has full tactical autonomy
 * - House: Employer provides strategic direction, unit handles tactics
 * - Liaison: A liaison officer coordinates with the employer
 * - Integrated: Unit is fully integrated into employer's command structure
 */
export type CommandRights = 'Independent' | 'House' | 'Liaison' | 'Integrated';

// =============================================================================
// Mission Interface
// =============================================================================

/**
 * Base mission interface.
 *
 * A mission is a container for one or more scenarios (battles).
 * It tracks the overall objective, location, and status.
 *
 * @example
 * const mission: IMission = {
 *   id: 'mission-001',
 *   name: 'Raid on Hesperus II',
 *   status: MissionStatus.ACTIVE,
 *   type: 'mission',
 *   systemId: 'hesperus-ii',
 *   scenarioIds: ['scenario-001', 'scenario-002'],
 *   description: 'Raid enemy supply depot on Hesperus II',
 *   briefing: 'Intelligence reports a lightly defended supply depot...',
 *   startDate: '3025-06-15',
 *   createdAt: '2026-01-26T10:00:00Z',
 *   updatedAt: '2026-01-26T10:00:00Z',
 * };
 */
export interface IMission {
  /** Unique identifier */
  readonly id: string;

  /** Mission name */
  readonly name: string;

  /** Current mission status */
  readonly status: MissionStatus;

  /** Discriminator field: 'mission' or 'contract' */
  readonly type: 'mission' | 'contract';

  /** Planet/system where mission takes place */
  readonly systemId: string;

  /** IDs of scenarios belonging to this mission */
  readonly scenarioIds: readonly string[];

  /** Mission description (optional) */
  readonly description?: string;

  /** Mission briefing text (optional) */
  readonly briefing?: string;

  /** Mission start date as ISO date string (optional, e.g., '3025-06-15') */
  readonly startDate?: string;

  /** Mission end date as ISO date string (optional) */
  readonly endDate?: string;

  /** Creation timestamp (ISO 8601) */
  readonly createdAt: string;

  /** Last update timestamp (ISO 8601) */
  readonly updatedAt: string;
}

// =============================================================================
// Contract Interface
// =============================================================================

/**
 * Contract interface extending Mission with employer and payment details.
 *
 * A contract is a mission with formal terms: who hired you, who you're
 * fighting, how much you get paid, and what rights you have.
 *
 * @example
 * const contract: IContract = {
 *   ...baseMission,
 *   type: 'contract',
 *   employerId: 'davion',
 *   targetId: 'liao',
 *   paymentTerms: createDefaultPaymentTerms(),
 *   salvageRights: 'Integrated',
 *   commandRights: 'Independent',
 * };
 */
export interface IContract extends IMission {
  /** Absent/1 is legacy: the first decided battle ends the contract. */
  readonly lifecycleRulesVersion?: number;
  readonly lifecycle?: IContractLifecycleState;

  /** Discriminator: always 'contract' */
  readonly type: 'contract';

  /** Faction ID of the employer (who hired you) */
  readonly employerId: string;

  /** Faction ID of the target (who you're fighting) */
  readonly targetId: string;

  /** Financial terms of the contract */
  readonly paymentTerms: IPaymentTerms;

  /** Salvage rights: None, Exchange, or Integrated */
  readonly salvageRights: SalvageRights;

  /**
   * Numeric mercenary share of salvage (0–100). Optional override layered
   * on top of `salvageRights`, so contracts can express granular splits
   * like 35% mercenary that the legacy enum can't represent. When omitted,
   * the salvage engine derives a percent from `salvageRights`:
   * `None → 0`, `Exchange → 50`, `Integrated → 50`. With `Exchange` the
   * share is paid in cash.
   */
  readonly salvagePercent?: number;

  /**
   * Whether the battlefield is in territory hostile to the employer.
   * Used by the salvage engine to halve the mercenary award when the
   * player withdraws (`endReason = WITHDRAWAL`). Optional; defaults to
   * `false` when undefined.
   */
  readonly hostileTerritory?: boolean;

  /** Command rights: Independent, House, or Integrated */
  readonly commandRights: CommandRights;

  /** AtB morale level for this contract (optional, defaults to STALEMATE) */
  readonly moraleLevel?: AtBMoraleLevel;

  /** AtB contract type (optional) */
  readonly atbContractType?: AtBContractType;

  /**
   * How skilled the enemy is, Ultra-Green 0 to Legendary 6; absent on a
   * contract from before it was rated.
   */
  readonly enemySkill?: number;

  /** The contract whose success led to this one; absent on any other. */
  readonly followUpOf?: string;

  /** Negotiable terms; absent on a contract from before there were any. */
  readonly terms?: IContractTerms;

  /** Weekly battles; absent on a contract signed without them. */
  readonly battles?: readonly IContractBattle[];

  /** Facilities rented until the contract ends; absent when none. */
  readonly rentedFacilities?: IRentedFacilities;
}

/** How many of each facility a contract rents (`RentedFacilitiesData.java`). */
export interface IRentedFacilities {
  readonly hospitalBeds?: number;
  readonly kitchens?: number;
  readonly holdingCells?: number;
}

// =============================================================================
// Helper Functions
// =============================================================================

/** The battles a running contract already counts, by match id. */
export function contractBattleIds(
  mission: IMission | undefined,
): readonly string[] {
  return mission && isContract(mission)
    ? (mission.lifecycle?.results.map(({ matchId }) => matchId) ?? [])
    : [];
}

// =============================================================================
// Type Guards
// =============================================================================

/**
 * Type guard to check if a value is an IMission.
 *
 * @param value - The value to check
 * @returns true if the value is an IMission
 *
 * @example
 * if (isMission(obj)) {
 *   logger.debug(obj.name);
 * }
 */
export function isMission(value: unknown): value is IMission {
  if (typeof value !== 'object' || value === null) return false;
  const mission = value as IMission;
  return (
    typeof mission.id === 'string' &&
    typeof mission.name === 'string' &&
    typeof mission.status === 'string' &&
    (mission.type === 'mission' || mission.type === 'contract') &&
    typeof mission.systemId === 'string' &&
    Array.isArray(mission.scenarioIds) &&
    typeof mission.createdAt === 'string' &&
    typeof mission.updatedAt === 'string'
  );
}

/**
 * Type guard to check if a value is an IContract.
 *
 * @param value - The value to check
 * @returns true if the value is an IContract
 *
 * @example
 * if (isContract(obj)) {
 *   logger.debug(obj.employerId);
 * }
 */
export function isContract(value: unknown): value is IContract {
  if (!isMission(value)) return false;
  const contract = value as IContract;
  return (
    contract.type === 'contract' &&
    typeof contract.employerId === 'string' &&
    typeof contract.targetId === 'string' &&
    typeof contract.paymentTerms === 'object' &&
    contract.paymentTerms !== null &&
    typeof contract.salvageRights === 'string' &&
    typeof contract.commandRights === 'string'
  );
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Creates a new mission with default values.
 *
 * @param params - Mission parameters
 * @returns A new IMission instance
 *
 * @example
 * const mission = createMission({
 *   id: 'mission-001',
 *   name: 'Raid on Hesperus II',
 *   systemId: 'hesperus-ii',
 * });
 */
export function createMission(params: {
  id: string;
  name: string;
  systemId?: string;
  status?: MissionStatus;
  scenarioIds?: string[];
  description?: string;
  briefing?: string;
  startDate?: string;
  endDate?: string;
}): IMission {
  const now = new Date().toISOString();
  return {
    id: params.id,
    name: params.name,
    status: params.status ?? MissionStatus.PENDING,
    type: 'mission',
    systemId: params.systemId ?? 'Unknown System',
    scenarioIds: params.scenarioIds ?? [],
    description: params.description,
    briefing: params.briefing,
    startDate: params.startDate,
    endDate: params.endDate,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Creates a new contract with default values.
 *
 * @param params - Contract parameters
 * @returns A new IContract instance
 *
 * @example
 * const contract = createContract({
 *   id: 'contract-001',
 *   name: 'Garrison Duty',
 *   systemId: 'new-avalon',
 *   employerId: 'davion',
 *   targetId: 'liao',
 * });
 */
export function createContract(params: {
  id: string;
  name: string;
  employerId: string;
  targetId: string;
  systemId?: string;
  status?: MissionStatus;
  scenarioIds?: string[];
  description?: string;
  briefing?: string;
  startDate?: string;
  endDate?: string;
  paymentTerms?: IPaymentTerms;
  salvageRights?: SalvageRights;
  commandRights?: CommandRights;
}): IContract {
  const now = new Date().toISOString();
  return {
    id: params.id,
    name: params.name,
    status: params.status ?? MissionStatus.PENDING,
    type: 'contract',
    systemId: params.systemId ?? 'Unknown System',
    scenarioIds: params.scenarioIds ?? [],
    description: params.description,
    briefing: params.briefing,
    startDate: params.startDate,
    endDate: params.endDate,
    employerId: params.employerId,
    targetId: params.targetId,
    paymentTerms: params.paymentTerms ?? createDefaultPaymentTerms(),
    salvageRights: params.salvageRights ?? 'None',
    commandRights: params.commandRights ?? 'House',
    createdAt: now,
    updatedAt: now,
  };
}
