/**
 * The maintenance checks of a unit, after MekHQ e7adc2c6f Maintenance.java:
 * 545-690. MekHQ rolls once for each part, which moves that part's quality and
 * may damage it. A campaign here keeps one quality for the whole unit, so one
 * roll (`checkMaintenance`) moves the quality, and each part makes its own
 * roll only for damage (`partCheckDamage`), against the same target number
 * and at the quality the unit had before the check.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  PartQuality,
  QUALITY_TN_MODIFIER,
  degradeQuality,
  getQualityLetter,
  improveQuality,
} from '@/types/campaign/quality/PartQuality';

import { roll2d6 } from '../utils/campaignDice';

/** Nobody works on it (Maintenance.java:697). */
export const UNMAINTAINED_TARGET = 10;

/** MAINTENANCE_BONUS (CampaignOption.java:103), for a save without the number. */
const MAINTENANCE_BONUS = -1;

/** The campaign options a check reads. */
export type MaintenanceCheckOptions = Pick<
  ICampaignOptions,
  | 'maintenanceCheckModifier'
  | 'maintenanceByQuality'
  | 'qualityNamesReversed'
  | 'defaultMaintenanceTime'
>;

/**
 * The margin at which quality rises, and the one below which it falls. Best
 * quality cannot rise and the worst cannot fall.
 */
const MARGINS: Readonly<
  Record<PartQuality, { readonly rise: number; readonly fall: number }>
> = {
  [PartQuality.A]: { rise: 4, fall: -Infinity },
  [PartQuality.B]: { rise: 4, fall: -5 },
  [PartQuality.C]: { rise: 5, fall: -4 },
  [PartQuality.D]: { rise: 5, fall: -3 },
  [PartQuality.E]: { rise: 6, fall: -2 },
  [PartQuality.F]: { rise: Infinity, fall: -2 },
};

/**
 * The damage below each margin, the worst first (Maintenance.java:580-659,
 * without the milder unofficial rule). Four points destroy the part.
 */
const DAMAGE: Readonly<
  Record<PartQuality, readonly (readonly [below: number, points: number])[]>
> = {
  [PartQuality.A]: [
    [-6, 4],
    [-4, 3],
    [-3, 2],
    [-1, 1],
  ],
  [PartQuality.B]: [
    [-6, 2],
    [-2, 1],
  ],
  [PartQuality.C]: [
    [-6, 2],
    [-3, 1],
  ],
  [PartQuality.D]: [[-4, 1]],
  [PartQuality.E]: [[-5, 1]],
  [PartQuality.F]: [[-6, 1]],
};

/**
 * The same under the milder unofficial rule (Maintenance.java:594, 605, 620,
 * 632, 643 and 654): only quality A is damaged, one point below -6.
 */
const GENTLE_DAMAGE: typeof DAMAGE = {
  [PartQuality.A]: [[-6, 1]],
  [PartQuality.B]: [],
  [PartQuality.C]: [],
  [PartQuality.D]: [],
  [PartQuality.E]: [],
  [PartQuality.F]: [],
};

/** What a check at this margin breaks, in points; 0 for most checks. */
export function maintenanceDamage(
  quality: PartQuality,
  margin: number,
  gentle = false,
): number {
  const table = gentle ? GENTLE_DAMAGE : DAMAGE;
  return table[quality].find(([below]) => margin < below)?.[1] ?? 0;
}

export interface IMaintenanceCheckInput {
  readonly quality: PartQuality;
  /** The technician's skill number; absent when nobody had time. */
  readonly techSkill?: number;
  /** The skill is the workshop's own, not a hired technician's. */
  readonly inShift?: boolean;
  /** The campaign could not pay for its maintenance. */
  readonly unpaid: boolean;
  /** The sum of the unit's quirk modifiers. */
  readonly quirkModifier?: number;
  /** Where the unit is worked on (`repairSite.ts`). */
  readonly site?: IMaintenanceModifier;
  /** What the planet adds, one part for each condition (`planetWork.ts`). */
  readonly planet?: readonly IMaintenanceModifier[];
  /** The faction's era modifier (`eraCheckModifier`). */
  readonly eraModifier?: number;
  readonly options?: MaintenanceCheckOptions;
}

export interface IMaintenanceCheckResult {
  readonly roll: number;
  readonly targetNumber: number;
  readonly quality: PartQuality;
}

export function twoDice(random: () => number): number {
  return roll2d6(random);
}

/** The damage one part's own roll does it, in points; 0 for most rolls. */
export function partCheckDamage(
  quality: PartQuality,
  targetNumber: number,
  random: () => number,
  gentle?: boolean,
): number {
  return maintenanceDamage(quality, twoDice(random) - targetNumber, gentle);
}

/** One named part of the number a check needs. */
export interface IMaintenanceModifier {
  readonly name: string;
  readonly modifier: number;
}

/**
 * The parts of the target number other than quirks, by name: the skill first,
 * then whatever else is not 0.
 */
export function maintenanceModifiers({
  quality,
  techSkill,
  inShift,
  unpaid,
  site,
  planet = [],
  eraModifier,
  options,
}: IMaintenanceCheckInput): readonly IMaintenanceModifier[] {
  const skill =
    techSkill === undefined
      ? { name: 'Nobody working on it', modifier: UNMAINTAINED_TARGET }
      : {
          name: inShift ? 'Workshop skill' : 'Technician skill',
          modifier: techSkill,
        };
  const others = [
    {
      name: 'Campaign maintenance modifier',
      modifier: options?.maintenanceCheckModifier ?? MAINTENANCE_BONUS,
    },
    {
      name: `Quality ${getQualityLetter(quality, options?.qualityNamesReversed)}`,
      // Part.java:1265: quality counts only with USE_QUALITY_MAINTENANCE.
      modifier:
        options?.maintenanceByQuality === false
          ? 0
          : QUALITY_TN_MODIFIER[quality],
    },
    { name: 'Maintenance not paid', modifier: unpaid ? 1 : 0 },
    ...(site ? [site] : []),
    ...planet,
    { name: 'Era', modifier: eraModifier ?? 0 },
    {
      // Maintenance.java:755-759: only somebody working on it takes longer.
      name: 'Extra time',
      modifier:
        techSkill === undefined
          ? 0
          : 1 - (options?.defaultMaintenanceTime ?? 1),
    },
  ];
  return [skill, ...others.filter(({ modifier }) => modifier !== 0)];
}

/** The number two dice must reach: every named part and the quirks. */
export function maintenanceTarget(input: IMaintenanceCheckInput): number {
  return maintenanceModifiers(input).reduce(
    (sum, { modifier }) => sum + modifier,
    input.quirkModifier ?? 0,
  );
}

export function checkMaintenance(
  input: IMaintenanceCheckInput,
  random: () => number,
): IMaintenanceCheckResult {
  const targetNumber = maintenanceTarget(input);
  const roll = twoDice(random);
  const margin = roll - targetNumber;
  const { rise, fall } = MARGINS[input.quality];
  return {
    roll,
    targetNumber,
    quality:
      margin >= rise
        ? improveQuality(input.quality)
        : margin < fall
          ? degradeQuality(input.quality)
          : input.quality,
  };
}
