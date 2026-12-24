import {
  bareMountId,
  retiredEquipment,
} from '@/utils/construction/equipmentBV/sourceLookupAliases';

const renamed = (item: unknown): unknown => {
  if (!item || typeof item !== 'object' || !('equipmentId' in item))
    return item;
  const id = item.equipmentId;
  if (typeof id !== 'string') return item;
  const retired = retiredEquipment(id);
  if (!retired) return item;
  const equipmentId = bareMountId(retired.id, retired.isAmmo);
  return equipmentId === id ? item : { ...item, equipmentId };
};

/**
 * An unsaved draft keeps its mounts as they were stored, so one may hold the
 * id of a retired catalog record. Returns the draft with today's ids, except
 * where only the old one says that the mount is ammunition.
 */
export function withCurrentEquipmentIds<T extends object>(draft: T): T {
  const equipment = (draft as { equipment?: unknown }).equipment;
  return Array.isArray(equipment)
    ? { ...draft, equipment: equipment.map(renamed) }
    : draft;
}
