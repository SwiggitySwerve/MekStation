import { parseUnitReference, type UnitFamily } from './UnitIndex';

/** Families with construction adapters shared by campaign and skirmish. */
export const SKIRMISH_UNIT_FAMILIES = [
  'battlemechs',
  'vehicles',
  'aerospace',
] as const;

export function isSkirmishFamily(family: UnitFamily = 'battlemechs'): boolean {
  return SKIRMISH_UNIT_FAMILIES.some((supported) => supported === family);
}

export function assertCombatFamily(family?: UnitFamily): void {
  if (!isSkirmishFamily(family)) {
    throw new Error(`Unsupported combat unit family: ${family}`);
  }
}

export function assertSkirmishUnitReference(reference: string): void {
  const { family } = parseUnitReference(reference);
  if (!isSkirmishFamily(family))
    throw new Error(
      'This unit family is not supported in combat. Pick a BattleMech, vehicle or aerospace unit; capital ships are read-only.',
    );
}
