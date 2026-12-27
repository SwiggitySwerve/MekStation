import type { FiringArc } from '@/types/gameplay';

import { canFireFromArc } from './firingArcs';

export interface IWeaponMountArcProfile {
  readonly mountingArc?: FiringArc;
  readonly mountingArcs?: readonly FiringArc[];
}

export function representedWeaponMountArcs(
  weapon: IWeaponMountArcProfile,
): readonly FiringArc[] | undefined {
  if (weapon.mountingArcs !== undefined) return weapon.mountingArcs;
  if (weapon.mountingArc !== undefined) return [weapon.mountingArc];
  return undefined;
}

/**
 * A weapon without arc data covers every arc. A mount can cover several: an arm
 * covers the front and its own side (MegaMek `Mek.getWeaponArc`), and an
 * unlocked vehicle sponson does the same.
 */
export function weaponMountCoversTargetArc(
  weapon: IWeaponMountArcProfile,
  targetArc: FiringArc | null | undefined,
): boolean {
  if (!targetArc) return false;

  const arcs = representedWeaponMountArcs(weapon);
  if (arcs === undefined) return true;

  return arcs.some((arc) => canFireFromArc(arc, targetArc));
}
