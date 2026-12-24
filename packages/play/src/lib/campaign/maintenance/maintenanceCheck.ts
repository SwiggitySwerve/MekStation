/**
 * The maintenance checks of a unit, after MekHQ e7adc2c6f Maintenance.java:
 * 545-690. MekHQ rolls once for each part, which moves that part's quality and
 * may damage it. A campaign here keeps one quality for the whole unit, so one
 * roll (`checkMaintenance`) moves the quality, and each part makes its own
 * roll only for damage (`partCheckDamage`), against the same target number
 * and at the quality the unit had before the check.
 */
import {
  PartQuality,
  QUALITY_TN_MODIFIER,
  degradeQuality,
  improveQuality,
} from '@/types/campaign/quality/PartQuality';

/** Nobody works on it (Maintenance.java:697). */
export const UNMAINTAINED_TARGET = 10;

/** MAINTENANCE_BONUS, CampaignOption.java: every check is one easier. */
const MAINTENANCE_BONUS = -1;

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

/** What a check at this margin breaks, in points; 0 for most checks. */
export function maintenanceDamage(
  quality: PartQuality,
  margin: number,
): number {
  return DAMAGE[quality].find(([below]) => margin < below)?.[1] ?? 0;
}

export interface IMaintenanceCheckInput {
  readonly quality: PartQuality;
  /** The technician's skill number; absent when nobody had time. */
  readonly techSkill?: number;
  /** The campaign could not pay for its maintenance. */
  readonly unpaid: boolean;
  /** The sum of the unit's quirk modifiers. */
  readonly quirkModifier?: number;
}

export interface IMaintenanceCheckResult {
  readonly roll: number;
  readonly targetNumber: number;
  readonly quality: PartQuality;
}

function twoDice(random: () => number): number {
  const die = (): number => Math.floor(random() * 6) + 1;
  return die() + die();
}

/** The damage one part's own roll does it, in points; 0 for most rolls. */
export function partCheckDamage(
  quality: PartQuality,
  targetNumber: number,
  random: () => number,
): number {
  return maintenanceDamage(quality, twoDice(random) - targetNumber);
}

export function maintenanceTarget({
  quality,
  techSkill,
  unpaid,
  quirkModifier = 0,
}: IMaintenanceCheckInput): number {
  return (
    (techSkill ?? UNMAINTAINED_TARGET) +
    MAINTENANCE_BONUS +
    QUALITY_TN_MODIFIER[quality] +
    (unpaid ? 1 : 0) +
    quirkModifier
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
