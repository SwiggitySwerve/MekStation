/**
 * Fatigue as MekHQ keeps it, on only while `useFatigue` is set. People gain it
 * in battle and lose it each Monday. Line numbers are at e7adc2c;
 * `Fatigue.java` is in `mekhq/campaign/personnel/turnoverAndRetention`.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  EXPERIENCE_RANK,
  experienceRank,
} from '@/lib/campaign/personnel/supportSkills';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { selectActiveContracts } from '../campaignCommandSelectors';

/** `Person.java:214,219`. */
const FATIGUE_CAP = 30;
/** `CampaignOption.java:769-770`. */
const DEFAULT_FATIGUE_RATE = 1;

/** The names of `Fatigue.java:199-236`, least tired first. */
export type FatigueLevel = 'tired' | 'fatigued' | 'exhausted' | 'critical';

const LEVELS: readonly (readonly [number, FatigueLevel])[] = [
  [17, 'critical'],
  [12, 'exhausted'],
  [9, 'fatigued'],
  [5, 'tired'],
];

/** Whether people tire here, and how many points one battle adds. */
export function fatigueOptions({ options }: Pick<ICampaign, 'options'>): {
  readonly useFatigue: boolean;
  readonly fatigueRate: number;
} {
  return {
    useFatigue: options.useFatigue === true,
    fatigueRate: options.fatigueRate ?? DEFAULT_FATIGUE_RATE,
  };
}

const clampFatigue = (value: number) =>
  Math.min(FATIGUE_CAP, Math.max(0, value));

/**
 * What Glass Jaw and Toughness make of a battle's fatigue
 * (`Person.java:2849-2881`). That method also reads Fit and Unfit, which this
 * app does not record.
 */
function fatigueMultiplier({ traits }: ICampaignRosterEntry): number {
  const sum = 1 + (traits?.glassJaw ? 1 : 0) - (traits?.toughness ? 1 : 0);
  return sum === 0 ? 0.5 : sum;
}

/**
 * Someone's fatigue after a battle they fought: `rate` for each wound taken in
 * it, unscaled (`InjurySPAUtility.java:102-106`, on by default through
 * `useInjuryFatigue`), and, for a survivor, `rate` scaled by their traits and
 * at least 1 (`ResolveScenarioTracker.java:2275-2277`, `Person.java:2804-2814`).
 */
export function fatigueAfterBattle(
  entry: ICampaignRosterEntry,
  rate: number,
  newWounds: number,
  killed: boolean,
): number {
  const hurt = clampFatigue((entry.fatigue ?? 0) + rate * newWounds);
  if (killed || rate <= 0) return hurt;
  return clampFatigue(
    hurt + Math.max(1, Math.floor(rate * fatigueMultiplier(entry))),
  );
}

/**
 * The fatigue that counts: veterans feel 1 point less and elites 2
 * (`Fatigue.java:368-385,400-403`). MekHQ also takes 2 off Clan personnel and
 * adds Dobrowski Syndrome and permanent implant fatigue; this app records
 * none of those for a person.
 */
export function effectiveFatigue(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
): number {
  const rank = experienceRank(entry, pilot);
  const relief = Math.max(
    0,
    rank - EXPERIENCE_RANK[MarketExperienceLevel.REGULAR],
  );
  return clampFatigue(entry.fatigue ?? 0) - relief;
}

export function fatigueLevel(effective: number): FatigueLevel | null {
  return LEVELS.find(([from]) => effective >= from)?.[1] ?? null;
}

/** `Fatigue.java:280-282`. */
export function fatigueTurnoverModifier(effective: number): number {
  return Math.min(3, Math.max(0, Math.trunc((effective - 1) / 4) - 1));
}

/** The wording of MekHQ `Fatigue.properties` (e7adc2c). */
const NEWS: Readonly<Record<FatigueLevel, string>> = {
  tired: 'is tired and in need of a break.',
  fatigued: 'is badly fatigued and in need of rest.',
  exhausted: 'is exhausted and in desperate need of rest.',
  critical:
    'is critically fatigued and should be immediately removed from active duty.',
};

/** The day report's sentence for someone who is at least tired, else null. */
export function fatigueNewsText(
  entry: ICampaignRosterEntry,
  pilot: IPilot | null,
): string | null {
  const level = fatigueLevel(effectiveFatigue(entry, pilot));
  return level && `${entry.pilotName} ${NEWS[level]}`;
}

/**
 * The points everyone loses on a Monday (`Fatigue.java:423-437`): 1, 1 more
 * with no active contract, and 1 more unless the company is on contract and
 * not in transit (`CampaignNewDayManager.java:1018-1020`). MekHQ gives that
 * last point on contract too when field kitchens feed everyone, and the second
 * one to people on leave; this app has neither field kitchens nor leave.
 */
export function weeklyFatigueRecovery(campaign: ICampaign): number {
  if (selectActiveContracts(campaign).length === 0) return 3;
  const inTransit =
    campaign.arrivesOn !== undefined &&
    campaign.currentDate < new Date(campaign.arrivesOn);
  return inTransit ? 2 : 1;
}
