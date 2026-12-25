import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { STANDARD_SRCS_ID } from './roboticControl';
import { resolveVehicleVariableMass } from './vehicle/variableEquipmentMass';

/** 'Mech items whose weight follows from the unit's tonnage alone. */
const SIZED_BY_TONNAGE: ReadonlySet<string> = new Set([
  STANDARD_SRCS_ID,
  'droneoperatingsystem',
  'boobytrap',
]);

/** The mount at the weight that a unit of this tonnage gives it. */
export function sizeByUnitTonnage(
  item: IMountedEquipmentInstance,
  tonnage: number | undefined,
): IMountedEquipmentInstance {
  if (tonnage === undefined || !SIZED_BY_TONNAGE.has(item.equipmentId))
    return item;
  const weight = resolveVehicleVariableMass(
    { id: item.equipmentId },
    item.equipmentId,
    { tonnage, isSupportVehicle: false },
  );
  return weight === undefined ? item : { ...item, weight };
}
