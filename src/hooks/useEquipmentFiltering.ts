import { useMemo } from 'react';

import { OTHER_CATEGORIES } from '@/components/customizer/equipment/equipmentConstants';
import { EquipmentCategory } from '@/types/equipment';

/** The equipment of one category tab; "Other" holds several categories. */
export function useEquipmentFiltering<
  T extends { readonly category: EquipmentCategory },
>(equipment: T[], activeCategory: EquipmentCategory | 'ALL'): T[] {
  return useMemo(() => {
    if (activeCategory === 'ALL') return equipment;
    if (activeCategory === EquipmentCategory.MISC_EQUIPMENT) {
      return equipment.filter((item) =>
        OTHER_CATEGORIES.includes(item.category),
      );
    }
    return equipment.filter((item) => item.category === activeCategory);
  }, [equipment, activeCategory]);
}
