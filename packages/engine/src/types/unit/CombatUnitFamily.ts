import { SuperHeavyVehicleLocation } from '@/types/construction/UnitLocation';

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
 * undefined. No battle fields a family that is for look-up only. A campaign,
 * co-op missions included, carries a unit's state to its next battle and does
 * not do that yet for troopers.
 */
export function familyBattleRefusal(
  name: string,
  battle: 'campaign' | 'hosted',
  family: UnitFamily | undefined,
): string | undefined {
  if (isLookUpOnlyFamily(family)) return `${name}: ${LOOK_UP_ONLY_REFUSAL}`;
  return battle === 'campaign' &&
    (family === 'infantry' || family === 'battlearmor')
    ? `${name} is infantry, and campaign battles cannot use infantry or battle armor yet. Choose another unit, or play it in a Quick Game, an encounter or a hosted match.`
    : undefined;
}

/** Whether a campaign can field a unit of this family. */
export function campaignFieldsFamily(family: UnitFamily | undefined): boolean {
  return (
    family !== undefined &&
    isSkirmishFamily(family) &&
    familyBattleRefusal('', 'campaign', family) === undefined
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
