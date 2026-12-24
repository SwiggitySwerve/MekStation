import type { IEquipmentItem } from '@/types/equipment';
import type { UnitType } from '@/types/unit/BattleMechInterfaces';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { techTwinIds } from '@/utils/equipment/equipmentTechSide';

/** Twins per loaded catalog (a reload replaces the array) and unit type. */
const cache = new WeakMap<
  readonly IEquipmentItem[],
  Map<UnitType, readonly IEquipmentItem[]>
>();

function twinsOf(unitType: UnitType): readonly IEquipmentItem[] {
  const lookup = getEquipmentLookupService();
  const catalog = lookup.getAllEquipment();
  const perType = cache.get(catalog) ?? new Map();
  cache.set(catalog, perType);
  let twins = perType.get(unitType);
  if (!twins) {
    const offered = lookup.getBrowserEquipment(unitType);
    const ids = techTwinIds(offered);
    twins = offered.filter((item) => ids.has(item.id));
    perType.set(unitType, twins);
  }
  return twins;
}

/**
 * The catalog record of a mounted item whose name the unit type's list also
 * offers on another technology; undefined when the name alone says which it is.
 * The name is matched too, because a launcher and its ammunition may share an id.
 */
export function mountedTechTwin(
  unitType: UnitType,
  equipmentId: string,
  name: string,
): IEquipmentItem | undefined {
  const id = getEquipmentEntry(equipmentId)?.id ?? equipmentId;
  return twinsOf(unitType).find(
    (item) => (item.id === equipmentId || item.id === id) && item.name === name,
  );
}
