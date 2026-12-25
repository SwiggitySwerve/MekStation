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

interface IPlasmaShot {
  readonly id: string;
  readonly name: string;
  readonly damage: number;
}

/** Fixed points and dice of a hit on a target without a heat scale. */
function burn(weapon: IPlasmaShot): { points: number; dice: number } | null {
  if (isPlasmaCannon(weapon.id, weapon.name)) return { points: 0, dice: 3 };
  if (isPlasmaRifle(weapon.id, weapon.name))
    return { points: weapon.damage, dice: 2 };
  return null;
}

/**
 * What such a hit does to woods or a building: all its points, twice over;
 * undefined for any other weapon (PlasmaRifleHandler.java:224-273,
 * PlasmaCannonHandler.java:323-368).
 */
export function plasmaTerrainDamage(
  weapon: IPlasmaShot,
  d6: D6Roller,
): number | undefined {
  const roll = burn(weapon);
  if (!roll) return undefined;
  let points = roll.points;
  for (let die = 0; die < roll.dice; die++) points += d6();
  return points * 2;
}

/** What such a hit does on average; undefined for any other weapon. */
export function averagePlasmaDamage(weapon: IPlasmaShot): number | undefined {
  const roll = burn(weapon);
  return roll ? roll.points + roll.dice * 3.5 : undefined;
}

/** The groups a burning hit lands in; undefined for any other hit. */
export function plasmaDamageGroups(
  weapon: IPlasmaShot,
  target: Target,
  d6: D6Roller,
): readonly number[] | undefined {
  if (tracksHeat(target)) return undefined;
  const roll = burn(weapon);
  if (!roll) return undefined;
  let points = roll.points;
  for (let die = 0; die < roll.dice; die++) points += d6();
  if (target.combatState?.kind === 'platoon') return [points];
  return Array.from({ length: Math.ceil(points / 5) }, (_, group) =>
    Math.min(5, points - group * 5),
  );
}
