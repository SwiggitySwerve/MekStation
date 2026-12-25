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

/** Throws for a family no battle can field. */
export function assertCombatFamily(family?: UnitFamily): void {
  if (isLookUpOnlyFamily(family)) throw new Error(LOOK_UP_ONLY_REFUSAL);
  if (!isSkirmishFamily(family)) {
    throw new Error(`Unsupported combat unit family: ${family}`);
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
}

/**
 * Why a unit cannot fight in this air, or undefined when it can (MegaMek
 * 48fcb2f64 PlanetaryConditions.java:622-693). MegaMek destroys such a unit at
 * the end of the first turn; here it is not sent.
 */
export function airRefusal(
  { vacuumDoom, taintDoom }: IAirDoom,
  {
    atmosphere,
    taint,
  }: { readonly atmosphere?: string; readonly taint?: AirTaint } = {},
): string | undefined {
  if (vacuumDoom && isAirless(atmosphere))
    return `cannot fight in vacuum or trace air: ${vacuumDoom}`;
  if (taintDoom && (taint === 'toxic' || taint === taintDoom.from))
    return `cannot fight in ${taint} air: ${taintDoom.why}`;
  return undefined;
}

/** Refuses a unit where `airRefusal` gives a reason. */
export function assertSurvivesAir(
  name: string,
  doom: IAirDoom,
  air?: Parameters<typeof airRefusal>[1],
): void {
  const why = airRefusal(doom, air);
  if (why)
    throw new UnsupportedBattleUnitError(
      `${name} ${why}. Choose another unit${isAirless(air?.atmosphere) ? ', or thicker air' : ''}.`,
    );
}

/**
 * Refuses an infantry platoon in a battle of extreme heat or cold: MegaMek
 * dooms conventional infantry there unless its kit or sealed hull withstands
 * that temperature (48fcb2f64 PlanetaryConditions.java:642,
 * ConvInfantry.java:1209-1227).
 */
export function assertPlatoonCanFight(
  name: string,
  temperature?: string,
  protection?: 'heat' | 'cold' | 'both',
): void {
  if (temperature === undefined || temperature === 'normal') return;
  const needed = temperature === 'extreme_heat' ? 'heat' : 'cold';
  if (protection === 'both' || protection === needed) return;
  throw new UnsupportedBattleUnitError(
    `${name} is an infantry platoon without protective gear, so it cannot fight in extreme heat or cold. Choose another unit, or a normal temperature.`,
  );
}
