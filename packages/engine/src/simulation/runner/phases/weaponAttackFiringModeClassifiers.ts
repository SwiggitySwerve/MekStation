import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

export function isClusterSlugMode(
  weapon: IWeapon,
  mode: IWeaponFiringMode | undefined,
): boolean {
  return weapon.firingModes?.kind === 'cluster-slug' && mode?.id === 'cluster';
}
