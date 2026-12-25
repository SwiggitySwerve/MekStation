import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import { STANDARD_SRCS_ID } from './roboticControl';
import { resolveVehicleVariableMass } from './vehicle/variableEquipmentMass';

/** 'Mech items whose weight follows from the unit's tonnage alone. */
const SIZED_BY_TONNAGE: ReadonlySet<string> = new Set([
  STANDARD_SRCS_ID,
  'droneoperatingsystem',
  'boobytrap',
]);

/** One installation for the whole 'Mech (MiscType.java:660-666, 48fcb2f64). */
export const mechSealingWeight = (tonnage: number): number =>
  ceilToHalfTon(tonnage / 10);

/** The mount at the weight that a unit of this tonnage gives it. The 10 t cargo
 * container takes the default one slot (Mounted.java:138), which the catalog
 * leaves open. */
export function sizeByUnitTonnage(
  item: IMountedEquipmentInstance,
  tonnage: number | undefined,
): IMountedEquipmentInstance {
  if (item.equipmentId === 'cargo-container-10-tons')
    return { ...item, criticalSlots: 1 };
  if (item.equipmentId === 'environmental-sealing-mech' && tonnage)
    return { ...item, weight: mechSealingWeight(tonnage) };
  if (tonnage === undefined || !SIZED_BY_TONNAGE.has(item.equipmentId))
    return item;
  const weight = resolveVehicleVariableMass(
    { id: item.equipmentId },
    item.equipmentId,
    { tonnage, isSupportVehicle: false },
  );
  return weight === undefined ? item : { ...item, weight };
}
