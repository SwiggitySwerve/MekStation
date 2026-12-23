/**
 * One maintenance check of a unit, after MekHQ e7adc2c6f Maintenance.java:
 * 548-690. MekHQ checks each part; a campaign here keeps one quality for the
 * whole unit, so it makes one check. Damage from a very bad check is left out.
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
  const die = (): number => Math.floor(random() * 6) + 1;
  const targetNumber = maintenanceTarget(input);
  const roll = die() + die();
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
