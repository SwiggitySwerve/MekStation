import type { IUnitGameState } from '@/types/gameplay';

/** Atmosphere.java:47-49: lighter than thin air. */
export function airTooThin(
  unit: Pick<IUnitGameState, 'airConditions'>,
): boolean {
  const atmosphere = unit.airConditions?.atmosphere;
  return atmosphere === 'trace' || atmosphere === 'vacuum';
}

/** TWDamageManager.java:2206-2214: what a battle armor trooper takes. */
export function thinAirDamage(
  unit: Pick<IUnitGameState, 'airConditions'>,
  damage: number,
): number {
  return airTooThin(unit) ? damage * 2 : damage;
}
