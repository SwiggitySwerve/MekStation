import type { IWeaponData } from '@/engine/types';

import { resolveCatalogDamage } from '@/services/equipment/catalogWeaponDamage';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';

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

/**
 * The rates of fire and ammunition modes a simulated battle resolves. A
 * player's battle has no way to pick or resolve one yet, so its weapons do
 * not carry them.
 */
export function withCatalogFiringModes(weapon: IWeapon): IWeapon {
  const stats = catalogWeaponStats(weapon.ammoWeaponType ?? weapon.id);
  const firingModes = stats && buildCatalogFiringModes(stats, weapon.damage);
  return firingModes ? { ...weapon, firingModes } : weapon;
}

function catalogText(catalogWeapon: ICatalogWeaponStats): string {
  return [
    catalogWeapon.id,
    catalogWeapon.name,
    catalogWeapon.subType ?? '',
    ...(catalogWeapon.special ?? []),
  ]
    .join(' ')
    .toLowerCase();
}

function buildCatalogFiringModes(
  catalogWeapon: ICatalogWeaponStats,
  damage: number,
): IWeaponFiringModes | undefined {
  const text = catalogText(catalogWeapon);
  if (
    catalogWeapon.subType === 'Autocannon' &&
    /^ac-\d+$/.test(catalogWeapon.id)
  ) {
    return {
      kind: 'rate-of-fire',
      defaultModeId: 'single',
      modes: [
        {
          id: 'single',
          damage,
          heat: catalogWeapon.heat,
          shotsPerTurn: 1,
        },
        {
          id: 'rapid-fire',
          damage: damage * 2,
          heat: catalogWeapon.heat * 2,
          shotsPerTurn: 2,
        },
      ],
    };
  }

  if (text.includes('ultra ac') || /^clan-uac-\d+/.test(catalogWeapon.id)) {
    return {
      kind: 'rate-of-fire',
      defaultModeId: 'single',
      modes: [
        {
          id: 'single',
          damage,
          heat: catalogWeapon.heat,
          shotsPerTurn: 1,
        },
        {
          id: 'double',
          damage: damage * 2,
          heat: catalogWeapon.heat * 2,
          shotsPerTurn: 2,
        },
      ],
    };
  }

  if (text.includes('rotary ac') || /^clan-rac-\d+/.test(catalogWeapon.id)) {
    return {
      kind: 'rate-of-fire',
      defaultModeId: 'rof-1',
      modes: [1, 2, 3, 4, 5, 6].map((shots) => ({
        id: `rof-${shots}`,
        damage: damage * shots,
        heat: catalogWeapon.heat * shots,
        shotsPerTurn: shots,
      })),
    };
  }

  if (text.includes('lb-x ac') || /^clan-lb-\d+-x-ac/.test(catalogWeapon.id)) {
    return {
      kind: 'cluster-slug',
      defaultModeId: 'slug',
      modes: [
        {
          id: 'slug',
          damage,
          heat: catalogWeapon.heat,
          shotsPerTurn: 1,
        },
        {
          id: 'cluster',
          damage,
          heat: catalogWeapon.heat,
          shotsPerTurn: 1,
        },
      ],
    };
  }

  if (catalogWeapon.subType === 'MML' || /\bmml\b/.test(text)) {
    const rackSize = missileCountFromWeaponId(catalogWeapon.id);
    return {
      kind: 'ammo-mode',
      defaultModeId: 'srm',
      modes: [
        {
          id: 'srm',
          damage,
          heat: catalogWeapon.heat,
          shotsPerTurn: 1,
          ammoWeaponType: `mml-${rackSize}-srm`,
        },
        {
          id: 'lrm',
          damage: rackSize,
          heat: catalogWeapon.heat,
          shotsPerTurn: 1,
          ammoWeaponType: `mml-${rackSize}-lrm`,
        },
      ],
    };
  }

  return undefined;
}

function missileCountFromWeaponId(weaponId: string): number {
  const match = weaponId.match(/(\d+)(?!.*\d)/);
  return match ? parseInt(match[1], 10) : 1;
}
