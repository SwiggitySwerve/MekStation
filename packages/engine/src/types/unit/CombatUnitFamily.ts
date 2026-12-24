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

/** Neither a campaign nor a hosted match can carry a ProtoMech yet. */
const SKIRMISH_ONLY_REFUSAL = 'ProtoMechs can only fight in a skirmish.';

/**
 * Why a campaign or hosted battle cannot use a unit of this family, or
 * undefined. No battle fields a family that is for look-up only, and a ProtoMech
 * fights in skirmishes only.
 */
export function familyBattleRefusal(
  name: string,
  family: UnitFamily | undefined,
): string | undefined {
  if (family === 'protomechs') return `${name}: ${SKIRMISH_ONLY_REFUSAL}`;
  return isLookUpOnlyFamily(family)
    ? `${name}: ${LOOK_UP_ONLY_REFUSAL}`
    : undefined;
}

/** Whether a campaign can field a unit of this family. */
export function campaignFieldsFamily(family: UnitFamily | undefined): boolean {
  return (
    family !== undefined &&
    isSkirmishFamily(family) &&
    !familyBattleRefusal('', family)
  );
}

/** Refuses a unit where `familyBattleRefusal` gives a reason. */
export function assertFamilyCanBattle(
  ...unit: Parameters<typeof familyBattleRefusal>
): void {
  const refusal = familyBattleRefusal(...unit);
  if (refusal) throw new UnsupportedBattleUnitError(refusal);
}

/**
 * Refuses an infantry platoon in a battle of extreme heat or cold: MegaMek
 * dooms conventional infantry there without protective kits, which platoons
 * here do not have (48fcb2f64 PlanetaryConditions.java:642,
 * ConvInfantry.java:1209-1215).
 */
export function assertPlatoonCanFight(
  name: string,
  temperature?: string,
): void {
  if (temperature === undefined || temperature === 'normal') return;
  throw new UnsupportedBattleUnitError(
    `${name} is an infantry platoon, which cannot fight in extreme heat or cold. Choose another unit, or a normal temperature.`,
  );
}
