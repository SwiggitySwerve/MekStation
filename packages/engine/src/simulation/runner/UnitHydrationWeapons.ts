import type { IWeaponData } from '@/engine/types';

import { resolveCatalogDamage } from '@/services/equipment/catalogWeaponDamage';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import { autocannonFiringModes } from '@/utils/gameplay/autocannonModes';
import { mmlFiringModes } from '@/utils/gameplay/mmlRounds';

import type { IWeapon, IWeaponFiringModes } from '../ai/types';
import type { ICatalogWeaponStats } from './UnitHydrationTypes';

import { buildWeaponLookupFromCatalogFiles } from './UnitHydrationCatalogLookup';

/** A catalog weapon as combat reads it. */
export function weaponDataFromCatalog(stats: ICatalogWeaponStats): IWeaponData {
  return {
    id: stats.id,
    name: stats.name,
    shortRange: stats.ranges.short,
    mediumRange: stats.ranges.medium,
    longRange: stats.ranges.long,
    ...(stats.ranges.extreme !== undefined
      ? { extremeRange: stats.ranges.extreme }
      : {}),
    damage: resolveCatalogDamage(stats.damage, stats.id),
    heat: stats.heat,
    minRange: stats.ranges.minimum,
    ammoPerTon: stats.ammoPerTon ?? -1,
    destroyed: false,
  };
}

/** One catalog weapon on its own, mounted on no unit. */
export function toAIWeapon(
  stats: ICatalogWeaponStats,
  mountIndex: number,
): IWeapon {
  const data = weaponDataFromCatalog(stats);
  const firingModes = buildCatalogFiringModes(stats, data.damage);
  return {
    ...data,
    id: `${stats.id}-${mountIndex}`,
    ...(firingModes ? { firingModes } : {}),
  };
}

const catalogWeaponStats =
  buildWeaponLookupFromCatalogFiles(WEAPON_CATALOG_FILES);

/** The rates of fire and ammunition modes a simulated battle resolves. */
export function withCatalogFiringModes(weapon: IWeapon): IWeapon {
  const stats = catalogWeaponStats(weapon.ammoWeaponType ?? weapon.id);
  const firingModes = stats && buildCatalogFiringModes(stats, weapon.damage);
  return firingModes ? { ...weapon, firingModes } : weapon;
}

function buildCatalogFiringModes(
  catalogWeapon: ICatalogWeaponStats,
  damage: number,
): IWeaponFiringModes | undefined {
  return (
    autocannonFiringModes({ ...catalogWeapon, damage }) ??
    mmlFiringModes({
      ...catalogWeapon,
      damage,
      longRange: catalogWeapon.ranges.long,
    })
  );
}
