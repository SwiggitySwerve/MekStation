/**
 * Contract Events System
 *
 * What can happen on a contract each month: enemy morale moves, a battle is
 * offered or a month's pay changes. `contractEventsProcessor` applies it. The
 * list and the odds are our own rule: MekHQ at the pin has no such events.
 *
 * @module campaign/contracts/contractEvents
 */

import { itemAt } from '@/utils/indexed';

/** Random number generator function type. Returns [0, 1). */
export type RandomFn = () => number;

// =============================================================================
// Contract Event Types
// =============================================================================

/**
 * The event types that can occur during active contracts.
 */
export enum ContractEventType {
  /** Bonus payment for exceeding expectations */
  BONUS_ROLL = 'bonus_roll',
  /** Special scenario triggered by contract conditions */
  SPECIAL_SCENARIO = 'special_scenario',
  /** Civil disturbance requiring additional security */
  CIVIL_DISTURBANCE = 'civil_disturbance',
  /** Full rebellion breaks out */
  REBELLION = 'rebellion',
  /** Employer betrayal — multiple sub-types */
  BETRAYAL = 'betrayal',
  /** Treacherous ambush or double-cross */
  TREACHERY = 'treachery',
  /** Friendly reinforcements arrive */
  REINFORCEMENTS = 'reinforcements',
  /** Large-scale battle event */
  BIG_BATTLE = 'big_battle',
}

// =============================================================================
// Betrayal Sub-Types
// =============================================================================

/**
 * Sub-types of betrayal events.
 */
export enum BetrayalSubType {
  /** Employer feeds false intelligence */
  FALSE_INTEL = 'false_intel',
  /** Employer redirects reinforcements */
  REDIRECT_REINFORCEMENTS = 'redirect_reinforcements',
  /** Employer leaks position to enemy */
  POSITION_LEAKED = 'position_leaked',
  /** Employer sets up ambush */
  AMBUSH_SETUP = 'ambush_setup',
  /** Full contract breach by employer */
  CONTRACT_BREACH = 'contract_breach',
}

// =============================================================================
// Event Effect Types
// =============================================================================

/**
 * Union type for contract event effects.
 */
export type ContractEventEffect =
  | { readonly type: 'morale_change'; readonly value: number }
  | { readonly type: 'scenario_trigger'; readonly scenarioType: string }
  | { readonly type: 'payment_modifier'; readonly multiplier: number };

// =============================================================================
// Contract Event Interface
// =============================================================================

/**
 * A contract event that has occurred.
 */
export interface IContractEvent {
  /** Event type */
  readonly type: ContractEventType;
  /** Betrayal sub-type (only if type is BETRAYAL) */
  readonly betrayalSubType?: BetrayalSubType;
  /** Human-readable description */
  readonly description: string;
  /** Gameplay effects of the event */
  readonly effects: readonly ContractEventEffect[];
}

// =============================================================================
// Event Definitions
// =============================================================================

/**
 * Create a contract event with standard effects for each type.
 */
function createEventByType(
  type: ContractEventType,
  random: RandomFn,
): IContractEvent {
  if (type === ContractEventType.BETRAYAL) {
    const subTypes = Object.values(BetrayalSubType);
    const subType = itemAt(subTypes, Math.floor(random() * subTypes.length));
    return createBetrayalEvent(subType);
  }

  return CONTRACT_EVENT_DEFINITIONS[type];
}

const CONTRACT_EVENT_DEFINITIONS: Record<
  Exclude<ContractEventType, ContractEventType.BETRAYAL>,
  IContractEvent
> = {
  [ContractEventType.BONUS_ROLL]: {
    type: ContractEventType.BONUS_ROLL,
    description: "Employer adds a tenth to this month's pay",
    effects: [{ type: 'payment_modifier', multiplier: 1.1 }],
  },
  [ContractEventType.SPECIAL_SCENARIO]: {
    type: ContractEventType.SPECIAL_SCENARIO,
    description: 'Intelligence reports an opportunity for a special operation',
    effects: [{ type: 'scenario_trigger', scenarioType: 'special_mission' }],
  },
  [ContractEventType.CIVIL_DISTURBANCE]: {
    type: ContractEventType.CIVIL_DISTURBANCE,
    description: 'Civil unrest erupts in the contract area',
    effects: [{ type: 'morale_change', value: 1 }],
  },
  [ContractEventType.REBELLION]: {
    type: ContractEventType.REBELLION,
    description: 'A full-scale rebellion breaks out, complicating operations',
    effects: [
      { type: 'morale_change', value: 2 },
      { type: 'scenario_trigger', scenarioType: 'rebellion_battle' },
    ],
  },
  [ContractEventType.TREACHERY]: {
    type: ContractEventType.TREACHERY,
    description: 'Treacherous forces ambush your unit',
    effects: [
      { type: 'morale_change', value: 1 },
      { type: 'scenario_trigger', scenarioType: 'ambush' },
    ],
  },
  [ContractEventType.REINFORCEMENTS]: {
    type: ContractEventType.REINFORCEMENTS,
    description: 'Friendly reinforcements arrive to assist operations',
    effects: [{ type: 'morale_change', value: -1 }],
  },
  [ContractEventType.BIG_BATTLE]: {
    type: ContractEventType.BIG_BATTLE,
    description: 'A major battle erupts, drawing all available forces',
    effects: [{ type: 'scenario_trigger', scenarioType: 'big_battle' }],
  },
};

/**
 * Create a betrayal event with sub-type specific effects.
 */
function createBetrayalEvent(subType: BetrayalSubType): IContractEvent {
  return {
    ...BETRAYAL_EVENT_DEFINITIONS[subType],
    type: ContractEventType.BETRAYAL as const,
    betrayalSubType: subType,
  };
}

const BETRAYAL_EVENT_DEFINITIONS: Record<
  BetrayalSubType,
  Omit<IContractEvent, 'type' | 'betrayalSubType'>
> = {
  [BetrayalSubType.FALSE_INTEL]: {
    description: 'Employer provided false intelligence',
    effects: [{ type: 'scenario_trigger', scenarioType: 'ambush' }],
  },
  [BetrayalSubType.REDIRECT_REINFORCEMENTS]: {
    description: 'Employer redirected promised reinforcements',
    effects: [{ type: 'morale_change', value: 1 }],
  },
  [BetrayalSubType.POSITION_LEAKED]: {
    description: 'Your position has been leaked to the enemy',
    effects: [
      { type: 'scenario_trigger', scenarioType: 'ambush' },
      { type: 'morale_change', value: 1 },
    ],
  },
  [BetrayalSubType.AMBUSH_SETUP]: {
    description: 'Employer set up an ambush against your forces',
    effects: [
      { type: 'scenario_trigger', scenarioType: 'ambush' },
      { type: 'morale_change', value: 2 },
    ],
  },
  [BetrayalSubType.CONTRACT_BREACH]: {
    description: "Employer holds back half of this month's pay",
    effects: [{ type: 'payment_modifier', multiplier: 0.5 }],
  },
};

// =============================================================================
// Event Checking
// =============================================================================

/** Monthly event check chance (1-in-20, i.e., 5% per event type slot). */
export const EVENT_CHECK_CHANCE = 0.05;

/**
 * Check for monthly contract events.
 * Each event type has a 5% chance of occurring per month.
 * Multiple events can occur in the same month.
 *
 * @param random - Injectable random function
 * @returns Array of events that occurred (may be empty)
 */
export function checkMonthlyEvents(random: RandomFn): IContractEvent[] {
  const events: IContractEvent[] = [];
  const allEventTypes = Object.values(ContractEventType);

  for (const eventType of allEventTypes) {
    if (random() < EVENT_CHECK_CHANCE) {
      events.push(createEventByType(eventType, random));
    }
  }

  return events;
}
