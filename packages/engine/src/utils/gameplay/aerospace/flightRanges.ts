/**
 * The ranges of an aircraft's guns while it flies. In the air every weapon has
 * the same brackets, at any target, and no minimum range (MegaMek 48fcb2f64
 * Compute.java:1469-1473, :1546-1555, :1670-1674, WeaponType.java:1152-1157).
 * The last bracket needs no optional rule (Compute.java:1333-1338).
 */
import type { IUnitGameState } from '@/types/gameplay';
import type { AirReach, IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { isInFlight } from './flightStatus';

const [SHORT, MEDIUM, LONG, EXTREME] = [6, 12, 20, 25] as const;

/** The brackets as far as the weapon reaches. */
export function flightRanges(
  reach: AirReach,
): Pick<
  IWeapon,
  'minRange' | 'shortRange' | 'mediumRange' | 'longRange' | 'extremeRange'
> {
  const mediumRange = reach === 'short' ? SHORT : MEDIUM;
  return {
    minRange: 0,
    shortRange: SHORT,
    mediumRange,
    longRange: reach === 'long' || reach === 'extreme' ? LONG : mediumRange,
    extremeRange: reach === 'extreme' ? EXTREME : undefined,
  };
}

const inFlight = new WeakMap<readonly IWeapon[], readonly IWeapon[]>();

/** The guns a unit was built with, as it fires them where it is now. */
export function weaponsWhereItIs(
  built: readonly IWeapon[],
  unit: IUnitGameState | undefined,
): readonly IWeapon[] {
  if (!isInFlight(unit)) return built;
  const known = inFlight.get(built);
  if (known) return known;
  const flying = built.map((weapon) =>
    weapon.airReach
      ? { ...weapon, ...flightRanges(weapon.airReach), inFlight: true }
      : weapon,
  );
  inFlight.set(built, flying);
  return flying;
}
