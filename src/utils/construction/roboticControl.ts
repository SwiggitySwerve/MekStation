import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { roundSupportComponentWeight } from './vehicle/supportRounding';

export const STANDARD_SRCS_ID = 'smartroboticcontrolsystem';

/** MegaMek 48fcb2f64 MiscType.java:745-767,5161-5170. Standard non-aerospace
 * SRCS uses 5% of chassis mass. All sub-10 t units are exempt, including
 * small support vehicles that would otherwise round to the kilogram. */
export function standardRoboticControlWeight(tonnage: number): number {
  return tonnage < 10
    ? 0
    : roundSupportComponentWeight(tonnage / 20, tonnage, false);
}

export function sizeRoboticControl(
  item: IMountedEquipmentInstance,
  tonnage: number | undefined,
): IMountedEquipmentInstance {
  if (item.equipmentId !== STANDARD_SRCS_ID || tonnage === undefined)
    return item;
  return { ...item, weight: standardRoboticControlWeight(tonnage) };
}
