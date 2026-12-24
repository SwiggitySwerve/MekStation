import { SuperHeavyVehicleLocation } from '@/types/construction/UnitLocation';

import { parseUnitReference, type UnitFamily } from './UnitIndex';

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

const GUN_EMPLACEMENT_REFUSAL =
  'Gun emplacements cannot fight yet: battles do not model a gun on a building. You can view it on its unit page; choose another unit.';

/** Throws for a family no battle can field. */
export function assertCombatFamily(family?: UnitFamily): void {
  if (family === 'gunemplacements') throw new Error(GUN_EMPLACEMENT_REFUSAL);
  if (!isSkirmishFamily(family)) {
    throw new Error(`Unsupported combat unit family: ${family}`);
  }
}

export function assertSkirmishUnitReference(reference: string): void {
  const { family } = parseUnitReference(reference);
  if (family === 'gunemplacements') assertCombatFamily(family);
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
 * undefined. They carry a unit's state to other turns and other players'
 * screens, and neither does that yet for troopers. No battle fields a gun
 * emplacement.
 */
export function familyBattleRefusal(
  name: string,
  battle: 'campaign' | 'hosted',
  family: UnitFamily | undefined,
): string | undefined {
  if (family === 'gunemplacements')
    return `${name}: ${GUN_EMPLACEMENT_REFUSAL}`;
  return family === 'infantry' || family === 'battlearmor'
    ? `${name} is infantry, and ${battle} battles cannot use infantry or battle armor yet. Choose another unit, or play it in a Quick Game or an encounter.`
    : undefined;
}

/** Refuses a unit where `familyBattleRefusal` gives a reason. */
export function assertFamilyCanBattle(
  ...unit: Parameters<typeof familyBattleRefusal>
): void {
  const refusal = familyBattleRefusal(...unit);
  if (refusal) throw new UnsupportedBattleUnitError(refusal);
}

/**
 * Why a battle cannot use this vehicle, or undefined. MegaMek gives superheavy
 * tanks and large support vehicles six armor sides, each with its own attack
 * direction, hit table, firing arc and criticals (SuperHeavyTank.java:134-330,
 * LargeSupportTank.java:122-275, 48fcb2f64). Our battles know four sides, so a
 * hit could not land where it should.
 */
export function vehicleBattleRefusal(
  name: string,
  armor: Readonly<Record<string, number | undefined>> | undefined,
): string | undefined {
  if (armor?.[SuperHeavyVehicleLocation.FRONT_RIGHT] === undefined)
    return undefined;
  return `${name} has six armor sides, and battles cannot use vehicles that large yet. Choose another unit.`;
}

/** Every battle start calls this, so no path meets a half-supported vehicle. */
export function assertVehicleCanBattle(
  name: string,
  armor: Readonly<Record<string, number | undefined>> | undefined,
): void {
  const refusal = vehicleBattleRefusal(name, armor);
  if (refusal) throw new UnsupportedBattleUnitError(refusal);
}
