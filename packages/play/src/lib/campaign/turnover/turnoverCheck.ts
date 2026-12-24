import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isRosterPilotDeparted } from '@/lib/campaign/personnel/statusRules';
import { isOfficer } from '@/lib/campaign/ranks/rankService';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import { monthlySalary } from '@/lib/finances/salaryService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { Money } from '@/types/campaign/Money';

import type { TurnoverModifierResult } from './modifiers/types';

import { TURNOVER_MODIFIER_REGISTRY } from './modifierRegistry';
import {
  ageOn,
  getInjuryModifier,
  isInUnfinishedBattle,
  isUnderContract,
  monthsOfService,
  RETIREMENT_AGE,
} from './modifiers';

export type RandomFn = () => number;

const DEFAULT_PAYOUT_MULTIPLIER = 12;
const DESERTION_THRESHOLD = 4;
/** MekHQ CampaignOption.java:747-756 (e7adc2c): months paid to someone who
 * leaves, and how much of a month each year served adds, in percent. */
const LEAVING_MONTHS = 3;
const SERVICE_BONUS_PERCENT = 10;

export interface TurnoverCheckResult {
  readonly personId: string;
  readonly personName: string;
  readonly roll: number;
  readonly targetNumber: number;
  readonly modifiers: readonly TurnoverModifierResult[];
  readonly passed: boolean;
  readonly departureType: 'retired' | 'deserted' | null;
  readonly payout: Money;
}

export interface TurnoverReport {
  readonly results: readonly TurnoverCheckResult[];
  readonly totalChecked: number;
  readonly totalDepartures: number;
  readonly totalPayout: Money;
}

export function roll2d6(random: RandomFn): number {
  return Math.floor(random() * 6) + 1 + Math.floor(random() * 6) + 1;
}

/**
 * Months of salary paid to someone who retires. At retirement age or with a
 * permanent injury: turnoverPayoutMultiplier months. Otherwise the months set
 * for officers or for everyone else, plus, with the service bonus on, the
 * bonus percent of a month for every full year served. MekHQ
 * `RetirementDefectionTracker.getPayoutOrBonusValue` (e7adc2c).
 */
function payoutMonths(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  campaign: ICampaign,
): number {
  const { options } = campaign;
  const age = ageOn(entry, pilot, campaign);
  if (
    (age !== null && age >= RETIREMENT_AGE) ||
    getInjuryModifier(entry, pilot) > 0
  )
    return options.turnoverPayoutMultiplier ?? DEFAULT_PAYOUT_MULTIPLIER;
  const months = isOfficer(entry, campaignRankSystem(options.rankSystemCode))
    ? (options.payoutMonthsOfficer ?? LEAVING_MONTHS)
    : (options.payoutMonthsOthers ?? LEAVING_MONTHS);
  if (options.payoutServiceBonus === false) return months;
  const years = Math.floor(monthsOfService(entry, campaign) / 12);
  const percent = options.payoutServiceBonusPercent ?? SERVICE_BONUS_PERCENT;
  return months + years * (percent / 100);
}

/**
 * Determines whether a roster entry is eligible for a turnover check.
 *
 * Only `Active` entries without departure markers are checked. All other
 * statuses are skipped. The commander-immunity option bypasses the check for unit
 * commanders.
 *
 * NPC behavior: PROCESS — departure rolls apply to NPCs and PCs alike.
 */
function isEligibleForCheck(
  entry: ICampaignRosterEntry,
  _pilot: IPilot | null,
  campaign: ICampaign,
): boolean {
  // Only active entries receive a turnover check
  if (entry.status !== CampaignPilotStatus.Active) return false;
  if (isRosterPilotDeparted(entry)) return false;
  // `RetirementDefectionTracker.java:277` (e7adc2c).
  if (entry.isBondsman) return false;

  // Commander immunity: skip the check for the unit commander when the option
  // is enabled; `isCommander` lives on the roster entry.
  if (entry.isCommander && campaign.options.turnoverCommanderImmune)
    return false;

  return true;
}

function calculateModifiers(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  campaign: ICampaign,
  roster: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): TurnoverModifierResult[] {
  return TURNOVER_MODIFIER_REGISTRY.filter(
    (definition) => definition.appliesTo?.(campaign) ?? true,
  ).map((definition) => ({
    modifierId: definition.id,
    displayName: definition.displayName,
    value: definition.evaluate(entry, pilot, campaign, roster, pilots),
  }));
}

/**
 * Builds a skipped (passed) result for an ineligible entry.
 *
 * Uses `entry.pilotId` and `entry.pilotName` directly.
 */
function createSkippedResult(
  entry: ICampaignRosterEntry,
  _pilot: IPilot | null,
): TurnoverCheckResult {
  return {
    personId: entry.pilotId,
    personName: entry.pilotName,
    roll: 0,
    targetNumber: 0,
    modifiers: [],
    passed: true,
    departureType: null,
    payout: Money.ZERO,
  };
}

/**
 * Runs a single turnover check for a roster entry.
 *
 * Skipped entries (ineligible status, commander immunity) return a passed
 * result with empty modifiers. Eligible entries roll 2d6 against the sum of
 * all applicable modifiers; failing entries receive a departure type (retired
 * or deserted) and — for retirements — a severance payout.
 *
 * Someone who breaks their service contract deserts whatever they roll, unless
 * a permanent injury ends it.
 *
 * Someone out in an unfinished battle is skipped, but their two dice are still
 * drawn, so everyone after them rolls the same.
 *
 * @param entry - The roster entry to check.
 * @param pilot - Resolved vault pilot for the entry, or null for NPCs.
 * @param campaign - Current campaign state (for options + modifiers).
 * @param random - PRNG function (injectable for deterministic testing).
 * @param roster - Everyone in the campaign, for the office they need.
 * @param pilots - Their pilot records, for their experience.
 */
export function checkTurnover(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
  campaign: ICampaign,
  random: RandomFn,
  roster: readonly ICampaignRosterEntry[] = [entry],
  pilots: ReadonlyMap<string, IPilot> = new Map(),
): TurnoverCheckResult {
  if (!isEligibleForCheck(entry, pilot, campaign)) {
    return createSkippedResult(entry, pilot);
  }
  if (isInUnfinishedBattle(entry, campaign)) {
    roll2d6(random);
    return createSkippedResult(entry, pilot);
  }

  const modifiers = calculateModifiers(entry, pilot, campaign, roster, pilots);
  const targetNumber = modifiers.reduce((sum, m) => sum + m.value, 0);
  const diceRoll = roll2d6(random);
  const passed = diceRoll >= targetNumber;

  if (passed) {
    return {
      personId: entry.pilotId,
      personName: entry.pilotName,
      roll: diceRoll,
      targetNumber,
      modifiers,
      passed: true,
      departureType: null,
      payout: Money.ZERO,
    };
  }

  const isDesertion =
    (isUnderContract(entry, campaign) &&
      getInjuryModifier(entry, pilot) === 0) ||
    diceRoll < targetNumber - DESERTION_THRESHOLD;
  const departureType = isDesertion
    ? ('deserted' as const)
    : ('retired' as const);

  const payout = isDesertion
    ? Money.ZERO
    : monthlySalary(entry, pilot, campaign.options).multiply(
        payoutMonths(entry, pilot, campaign),
      );

  return {
    personId: entry.pilotId,
    personName: entry.pilotName,
    roll: diceRoll,
    targetNumber,
    modifiers,
    passed: false,
    departureType,
    payout,
  };
}

/**
 * Runs turnover checks for all roster entries in a campaign.
 *
 * Accepts pre-joined pilot data (`pilotsByPilotId`) built once by the
 * caller via `buildPilotLookup(vault)` — avoids O(N²) vault scans per entry.
 * NPC entries (whose `pilotId` has no vault counterpart) resolve to null.
 *
 * NPC behavior: PROCESS — departure rolls apply to NPCs and PCs alike.
 *
 * @param entries - Roster entries to process (typically `rosterStore.pilots`).
 * @param pilotsByPilotId - Pre-built vault lookup (pilot.id → IPilot).
 * @param campaign - Current campaign state.
 * @param random - PRNG function (injectable for deterministic testing).
 */
export function runTurnoverChecks(
  entries: readonly ICampaignRosterEntry[],
  pilotsByPilotId: ReadonlyMap<string, IPilot>,
  campaign: ICampaign,
  random: RandomFn,
): TurnoverReport {
  const results: TurnoverCheckResult[] = [];

  for (const entry of entries) {
    const pilot = pilotsByPilotId.get(entry.pilotId) ?? null;
    results.push(
      checkTurnover(entry, pilot, campaign, random, entries, pilotsByPilotId),
    );
  }

  const departures = results.filter((r) => !r.passed);
  const totalPayout = departures.reduce(
    (sum, r) => sum.add(r.payout),
    Money.ZERO,
  );

  return {
    results,
    totalChecked: results.filter((r) => r.modifiers.length > 0).length,
    totalDepartures: departures.length,
    totalPayout,
  };
}
