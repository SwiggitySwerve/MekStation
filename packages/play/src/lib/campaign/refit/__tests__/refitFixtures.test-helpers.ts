import type { UnitState } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { createDefaultUnitState } from '@/unit-editor/unitState';

type Item = UnitState['equipment'][number];

/** A one-slot, one-ton Inner Sphere mount; an energy weapon unless `more` says. */
export const mount = (
  id: string,
  name: string,
  location: MechLocation,
  slot: number,
  more: Partial<Item> = {},
): Item => ({
  ...createMountedEquipment(
    {
      id,
      name,
      category: EquipmentCategory.ENERGY_WEAPON,
      weight: 1,
      criticalSlots: 1,
      heat: 3,
      techBase: TechBase.INNER_SPHERE,
    } as IEquipmentItem,
    `${id}-${location}-${slot}`,
  ),
  location,
  slots: [slot],
  ...more,
});

/** 50 tons, engine 250. */
export const testDesign = (): UnitState =>
  createDefaultUnitState({
    id: 'unit',
    name: 'Test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 5,
  });
