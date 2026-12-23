/**
 * Plasma weapons heat a target that tracks heat (targetHeat.ts) and burn any
 * other, in groups of five or in one lump on infantry: a Clan Plasma Cannon
 * for 3D6 points, a Plasma Rifle for 2D6 besides its own damage (MegaMek
 * 48fcb2f64a1b, PlasmaCannonHandler.java:256-309, PlasmaRifleHandler.java:147-206).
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

export function isPlasmaRifle(weaponId: string, weaponName: string): boolean {
  return /plasma[ -]rifle\b/i.test(weaponTypeText(weaponId, weaponName));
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

/** The groups a burning hit lands in; undefined for any other hit. */
export function plasmaDamageGroups(
  weapon: {
    readonly id: string;
    readonly name: string;
    readonly damage: number;
  },
  target: Target,
  d6: D6Roller,
): readonly number[] | undefined {
  if (tracksHeat(target)) return undefined;
  let points: number;
  if (isPlasmaCannon(weapon.id, weapon.name)) points = d6() + d6() + d6();
  else if (isPlasmaRifle(weapon.id, weapon.name))
    points = weapon.damage + d6() + d6();
  else return undefined;
  if (target.combatState?.kind === 'platoon') return [points];
  return Array.from({ length: Math.ceil(points / 5) }, (_, group) =>
    Math.min(5, points - group * 5),
  );
}
