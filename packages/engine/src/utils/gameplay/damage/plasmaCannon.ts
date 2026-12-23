/**
 * The Clan Plasma Cannon heats a target that tracks heat and burns any other:
 * 3D6 points in groups of five, or in one lump on infantry
 * (MegaMek 48fcb2f64a1b, PlasmaCannonHandler.java:256-309).
 */
import type { IUnitGameState } from '@/types/gameplay';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { D6Roller } from '../diceTypes';

import { isDropShipUnit } from '../unitFootprint';
import { weaponTypeText } from '../weaponTypeText';

type Target = Pick<IUnitGameState, 'combatState' | 'unitType'>;

export function isPlasmaCannon(weaponId: string, weaponName: string): boolean {
  return /plasma[ -]cannon\b/i.test(weaponTypeText(weaponId, weaponName));
}

/** Mek.java:2451, Aero.java:1004, ConvFighter.java:89, Dropship.java:138. */
export function tracksHeat(unit: Target): boolean {
  const kind = unit.combatState?.kind;
  if (kind === 'aero') {
    return (
      unit.unitType !== UnitType.CONVENTIONAL_FIGHTER && !isDropShipUnit(unit)
    );
  }
  return kind === undefined;
}

/** The groups this hit lands in; undefined when it does no damage of its own. */
export function plasmaCannonDamageGroups(
  weapon: { readonly id: string; readonly name: string },
  target: Target,
  d6: D6Roller,
): readonly number[] | undefined {
  if (!isPlasmaCannon(weapon.id, weapon.name) || tracksHeat(target)) {
    return undefined;
  }
  const points = d6() + d6() + d6();
  if (target.combatState?.kind === 'platoon') return [points];
  return Array.from({ length: Math.ceil(points / 5) }, (_, group) =>
    Math.min(5, points - group * 5),
  );
}
