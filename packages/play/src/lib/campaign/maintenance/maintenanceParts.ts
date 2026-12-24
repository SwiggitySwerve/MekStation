/**
 * The mounted items of a design that maintenance checks one by one. MekHQ
 * e7adc2c6f Unit.java:4743-4770 makes a part of every mounted item that can be
 * hit, and AmmoBin.java:902 gives ammunition no check. A critical layout lists
 * slots, so the slots of one item are joined here.
 *
 * Engine, gyro, cockpit, sensor, life support and actuator slots are left out:
 * MekHQ checks those too, but no campaign check breaks them here yet.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IUnitMountedPart } from '@/types/campaign/UnitCombatState';
import type { ICriticalSlotEntry } from '@/utils/gameplay/criticalHitResolution';

import { isUnhittableEquipmentName } from '@/services/printing/recordsheet/equipmentUtils';
import {
  getHeatSinkDefinition,
  HeatSinkType,
} from '@/types/construction/HeatSinkType';

const CHECKED: readonly string[] = [
  'weapon',
  'equipment',
  'heat_sink',
  'jump_jet',
] satisfies readonly IUnitMountedPart['componentType'][];

/** CASE and endo-composite (MegaMek MiscType.java:4717, 9874). */
const ALSO_UNHITTABLE = /^(?:IS|CL|Clan)? ?CASE|Endo-Composite/i;

/** The most slots of one name that are still one item. */
function slotsPerItem({
  componentType,
  componentName,
}: ICriticalSlotEntry): number {
  if (componentType === 'jump_jet')
    return componentName.includes('Improved') ? 2 : 1;
  if (componentType !== 'heat_sink') return Number.POSITIVE_INFINITY;
  const type = componentName.includes('Laser')
    ? HeatSinkType.LASER
    : !componentName.includes('Double')
      ? HeatSinkType.SINGLE
      : /^(?:CL|Clan)/.test(componentName)
        ? HeatSinkType.DOUBLE_CLAN
        : HeatSinkType.DOUBLE_IS;
  return getHeatSinkDefinition(type)?.criticalSlots ?? 1;
}

export function mountedPartsOf(
  manifest: IAdaptedUnit['criticalSlotManifest'],
): readonly IUnitMountedPart[] {
  const parts: IUnitMountedPart[] = [];
  const weapons = new Set<string>();
  for (const [location, slots] of Object.entries(manifest ?? {})) {
    let open: (IUnitMountedPart & { slotCount: number }) | undefined;
    for (const slot of [...slots].sort((a, b) => a.slotIndex - b.slotIndex)) {
      const { slotIndex, componentName, weaponId } = slot;
      if (
        !CHECKED.includes(slot.componentType) ||
        isUnhittableEquipmentName(componentName) ||
        ALSO_UNHITTABLE.test(componentName)
      )
        continue;
      // A weapon's id names it, wherever its slots are.
      if (weaponId !== undefined) {
        if (weapons.has(weaponId)) continue;
        weapons.add(weaponId);
      } else if (
        open?.location === location &&
        open.componentName === componentName &&
        open.slotIndex + open.slotCount === slotIndex &&
        open.slotCount < slotsPerItem(slot)
      ) {
        open.slotCount += 1;
        continue;
      }
      open = {
        location,
        slotIndex,
        slotCount: 1,
        componentType: slot.componentType as IUnitMountedPart['componentType'],
        componentName,
        ...(weaponId !== undefined && { weaponId }),
        ...(slot.linkedCriticalWeaponId !== undefined && {
          linkedCriticalWeaponId: slot.linkedCriticalWeaponId,
        }),
        ...(slot.linkedCriticalWeaponName !== undefined && {
          linkedCriticalWeaponName: slot.linkedCriticalWeaponName,
        }),
      };
      parts.push(open);
    }
  }
  return parts;
}
