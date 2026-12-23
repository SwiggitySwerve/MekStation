import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';

export function mapTechBase(tb: TechBase): 'IS' | 'Clan' | 'Mixed' {
  switch (tb) {
    case TechBase.CLAN:
      return 'Clan';
    case TechBase.INNER_SPHERE:
    default:
      return 'IS';
  }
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
