import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';

import type { IUnitTechFields } from './unitTechLabel';

/**
 * The short technology word of a list row. A Mixed row's `techBase` is Inner
 * Sphere, so it takes the whole row, never the `techBase` alone.
 */
export function mapTechBase(unit: IUnitTechFields): 'IS' | 'Clan' | 'Mixed' {
  if (unit.isMixedTech) return 'Mixed';
  return unit.techBase === TechBase.CLAN ? 'Clan' : 'IS';
}

export function mapWeightClass(
  wc: WeightClass,
): 'Light' | 'Medium' | 'Heavy' | 'Assault' {
  switch (wc) {
    case WeightClass.ULTRALIGHT:
    case WeightClass.LIGHT:
    case WeightClass.SMALL_SUPPORT:
      return 'Light';
    case WeightClass.MEDIUM:
    case WeightClass.MEDIUM_SUPPORT:
    case WeightClass.SMALL_CRAFT:
      return 'Medium';
    case WeightClass.HEAVY:
    case WeightClass.LARGE_SUPPORT:
      return 'Heavy';
    case WeightClass.ASSAULT:
    case WeightClass.SUPERHEAVY:
    case WeightClass.SMALL_DROPSHIP:
    case WeightClass.MEDIUM_DROPSHIP:
    case WeightClass.LARGE_DROPSHIP:
    case WeightClass.SMALL_CAPITAL:
    case WeightClass.LARGE_CAPITAL:
      return 'Assault';
  }
}
