import type { IEquipmentItem } from '@/types/equipment';

import { RulesLevel, TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

export function makeItem(
  id: string,
  weight: number,
  category: EquipmentCategory = EquipmentCategory.ENERGY_WEAPON,
  heat = 0,
): IEquipmentItem {
  return {
    id,
    name: id,
    category,
    weight,
    heat,
    criticalSlots: 1,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3025,
    costCBills: 1000,
    battleValue: 1,
  };
}

export const SUPPORT_LASER = makeItem('support-laser', 0.015);

export const SMALL_LASER_A = makeItem('small-laser-a', 0.1);

export const SMALL_LASER_B = makeItem('small-laser-b', 0.2);

export const MEDIUM_LASER = makeItem(
  'medium-laser',
  1,
  EquipmentCategory.ENERGY_WEAPON,
  3,
);

export function makeCatalogResolver(items: readonly IEquipmentItem[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  return (id: string) => byId.get(id);
}
