/**
 * The Cowl quirk: three points in front of the head's armor, spent once a
 * battle, against every hit but one from straight ahead (MegaMek 48fcb2f64
 * Mek.java:302,473-484, TWDamageManager.java:896-909).
 */
import type { IHexCoordinate, IUnitGameState } from '@/types/gameplay';

import { AXIAL_DIRECTION_DELTAS } from '@/types/gameplay';

import { hexAdd, hexDistance, hexEquals, hexScale } from '../hexMath';
import { UNIT_QUIRK_IDS, hasQuirk } from '../quirkModifiers/catalog';

const COWL_ARMOR = 3;

/** The attacker stands in the line of hexes the torso faces. */
function isStraightAhead(
  unit: Pick<IUnitGameState, 'position' | 'facing' | 'secondaryFacing'>,
  attacker: IHexCoordinate,
): boolean {
  const distance = hexDistance(unit.position, attacker);
  return (
    distance > 0 &&
    hexEquals(
      hexAdd(
        unit.position,
        hexScale(
          AXIAL_DIRECTION_DELTAS[unit.secondaryFacing ?? unit.facing],
          distance,
        ),
      ),
      attacker,
    )
  );
}

/** What the cowl can still stop of a hit from there; from nobody, all of it. */
export function cowlArmorAgainst(
  unit: IUnitGameState,
  attacker?: IHexCoordinate,
): { readonly cowlArmor?: number } {
  if (
    !hasQuirk(unit.unitQuirks ?? [], UNIT_QUIRK_IDS.COWL) ||
    (attacker && isStraightAhead(unit, attacker))
  )
    return {};
  return { cowlArmor: Math.max(0, COWL_ARMOR - (unit.cowlDamage ?? 0)) };
}

/** The unit's spent cowl after these hits; nothing when they missed it. */
export function addCowlDamage(
  unit: Pick<IUnitGameState, 'cowlDamage'>,
  hits: readonly { readonly cowlDamage?: number }[],
): Pick<IUnitGameState, 'cowlDamage'> {
  const stopped = hits.reduce((sum, hit) => sum + (hit.cowlDamage ?? 0), 0);
  return stopped > 0 ? { cowlDamage: (unit.cowlDamage ?? 0) + stopped } : {};
}
