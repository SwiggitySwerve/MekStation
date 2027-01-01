import type { AirTaint } from '@/types/gameplay/EnvironmentalConditions';

import {
  isLookUpOnlyFamily,
  LOOK_UP_ONLY_REFUSAL,
  parseUnitReference,
  type UnitFamily,
} from './UnitIndex';

/** Families a Quick Game or an encounter can field. */
export const SKIRMISH_UNIT_FAMILIES = [
  'battlemechs',
  'vehicles',
  'aerospace',
  'infantry',
  'battlearmor',
  'protomechs',
] as const;

export function isSkirmishFamily(family: UnitFamily = 'battlemechs'): boolean {
  return SKIRMISH_UNIT_FAMILIES.some((supported) => supported === family);
}

/**
 * The fault of one design: its saved copy cannot be used, or it is of a family
 * or type no battle knows. A library or catalog that cannot be read is not
 * this, nor is a look-up-only family, which has its own refusal. The name stays
 * `Error`: the solo campaign route answers by it.
 */
export class UnitDesignError extends Error {}

/** Throws for a family no battle can field. */
export function assertCombatFamily(family?: UnitFamily): void {
  if (isLookUpOnlyFamily(family)) throw new Error(LOOK_UP_ONLY_REFUSAL);
  if (!isSkirmishFamily(family)) {
    throw new UnitDesignError(`Unsupported combat unit family: ${family}`);
  }
}

export function assertSkirmishUnitReference(reference: string): void {
  const { family } = parseUnitReference(reference);
  if (isLookUpOnlyFamily(family)) assertCombatFamily(family);
  if (!isSkirmishFamily(family))
    throw new Error(
      'This unit family is not supported in combat. Pick a BattleMech, vehicle, aerospace unit, infantry platoon, battle armor squad or ProtoMech; capital ships are read-only.',
    );
}

/** A unit the player may own but no battle can use yet. */
export class UnsupportedBattleUnitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedBattleUnitError';
  }
}

/** A campaign cannot repair or replace a ProtoMech yet. */
const NO_CAMPAIGN_REFUSAL = 'ProtoMechs cannot fight in a campaign.';

/**
 * Why no battle can use a unit of this family, or undefined: it is for look-up
 * only.
 */
export function familyBattleRefusal(
  name: string,
  family: UnitFamily | undefined,
): string | undefined {
  return isLookUpOnlyFamily(family)
    ? `${name}: ${LOOK_UP_ONLY_REFUSAL}`
    : undefined;
}

/** Why a campaign cannot use a unit of this family, or undefined. */
export function familyCampaignRefusal(
  name: string,
  family: UnitFamily | undefined,
): string | undefined {
  return family === 'protomechs'
    ? `${name}: ${NO_CAMPAIGN_REFUSAL}`
    : familyBattleRefusal(name, family);
}

/** Whether a campaign can field a unit of this family. */
export function campaignFieldsFamily(family: UnitFamily | undefined): boolean {
  return (
    family !== undefined &&
    isSkirmishFamily(family) &&
    !familyCampaignRefusal('', family)
  );
}

/** Refuses a unit where `familyBattleRefusal` gives a reason. */
export function assertFamilyCanBattle(
  ...unit: Parameters<typeof familyBattleRefusal>
): void {
  const refusal = familyBattleRefusal(...unit);
  if (refusal) throw new UnsupportedBattleUnitError(refusal);
}

/** Refuses a unit where `familyCampaignRefusal` gives a reason. */
export function assertFamilyInCampaign(
  ...unit: Parameters<typeof familyCampaignRefusal>
): void {
  const refusal = familyCampaignRefusal(...unit);
  if (refusal) throw new UnsupportedBattleUnitError(refusal);
}

/** Air too thin for any lung or engine: MegaMek's vacuum and trace. */
export function isAirless(atmosphere: string | undefined): boolean {
  return atmosphere === 'trace' || atmosphere === 'vacuum';
}

/** What of the air a design would die in, each with why it would. */
export interface IAirDoom {
  /** In vacuum or trace air. */
  readonly vacuumDoom?: string;
  /** In air at least this bad. */
  readonly taintDoom?: { readonly from: AirTaint; readonly why: string };
  /** In extreme heat or cold, or in both. */
  readonly temperatureDoom?: {
    readonly heat?: true;
    readonly cold?: true;
    readonly why: string;
  };
}

/** The battle's air as far as a unit may die in it. */
export interface IBattleAir {
  readonly atmosphere?: string;
  readonly taint?: AirTaint;
  readonly temperature?: string;
}

const extremeOf = ({ temperature }: IBattleAir): 'heat' | 'cold' | undefined =>
  temperature === 'extreme_heat'
    ? 'heat'
    : temperature === 'extreme_cold'
      ? 'cold'
      : undefined;

/** Whether some unit would die in this air. */
export const isHarmfulAir = (air: IBattleAir): boolean =>
  air.taint !== undefined ||
  isAirless(air.atmosphere) ||
  extremeOf(air) !== undefined;

/**
 * Why a unit cannot fight in this air, or undefined when it can (MegaMek
 * 48fcb2f64 PlanetaryConditions.java:622-693). MegaMek destroys such a unit at
 * the end of the first turn; here it is not sent.
 */
export function airRefusal(
  { vacuumDoom, taintDoom, temperatureDoom }: IAirDoom,
  air: IBattleAir = {},
): string | undefined {
  const { atmosphere, taint } = air;
  const extreme = extremeOf(air);
  if (vacuumDoom && isAirless(atmosphere))
    return `cannot fight in vacuum or trace air: ${vacuumDoom}`;
  if (taintDoom && (taint === 'toxic' || taint === taintDoom.from))
    return `cannot fight in ${taint} air: ${taintDoom.why}`;
  if (extreme && temperatureDoom?.[extreme])
    return `cannot fight in extreme ${extreme}: ${temperatureDoom.why}`;
  return undefined;
}

/** Refuses a unit where `airRefusal` gives a reason. */
export function assertSurvivesAir(
  name: string,
  doom: IAirDoom,
  air?: IBattleAir,
): void {
  const why = airRefusal(doom, air);
  if (why)
    throw new UnsupportedBattleUnitError(
      `${name} ${why}. Choose another unit${isAirless(air?.atmosphere) ? ', or thicker air' : air && extremeOf(air) ? ', or a normal temperature' : ''}.`,
    );
}
