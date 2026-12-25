/** Calculations shared by the construction and validation services. */
import type { IEditableMech } from './editableMech.types';

/**
 * Extract jump MP from equipment
 */
export function extractJumpMP(mech: IEditableMech): number {
  return mech.equipment.filter((eq) =>
    eq.equipmentId.toLowerCase().includes('jump-jet'),
  ).length;
}
