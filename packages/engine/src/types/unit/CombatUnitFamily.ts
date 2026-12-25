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
      'This unit family is not supported in combat. Pick a BattleMech, vehicle, aerospace unit, infantry platoon or battle armor squad; capital ships are read-only.',
    );
}

/** A unit the player may own but no battle can use yet. */
export class UnsupportedBattleUnitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedBattleUnitError';
  }
}

/**
 * Why a campaign or hosted battle cannot use a unit of this family, or
 * undefined. No battle fields a family that is for look-up only.
 */
export function familyBattleRefusal(
  name: string,
  family: UnitFamily | undefined,
): string | undefined {
  return isLookUpOnlyFamily(family)
    ? `${name}: ${LOOK_UP_ONLY_REFUSAL}`
    : undefined;
}

/** Whether a campaign can field a unit of this family. */
export function campaignFieldsFamily(family: UnitFamily | undefined): boolean {
  return family !== undefined && isSkirmishFamily(family);
}

/** Refuses a unit where `familyBattleRefusal` gives a reason. */
export function assertFamilyCanBattle(
  ...unit: Parameters<typeof familyBattleRefusal>
): void {
  const refusal = familyBattleRefusal(...unit);
  if (refusal) throw new UnsupportedBattleUnitError(refusal);
}

/**
 * Refuses a unit that would die where the air is too thin to breathe (MegaMek
 * 48fcb2f64 PlanetaryConditions.java:623); `reason` says why it would.
 */
export function assertSurvivesVacuum(
  name: string,
  reason: string | undefined,
  atmosphere?: string,
): void {
  if (!reason || (atmosphere !== 'trace' && atmosphere !== 'vacuum')) return;
  throw new UnsupportedBattleUnitError(
    `${name} cannot fight in vacuum or trace air: ${reason}. Choose another unit, or thicker air.`,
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
