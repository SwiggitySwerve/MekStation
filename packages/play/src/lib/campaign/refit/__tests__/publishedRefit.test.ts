/** Published Refits Only: a refit must end in a design of the catalog. */
import type { UnitState } from '@/unit-editor/unitState';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { unitLoaderService } from '@/services/units/unitLoaderService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { createDefaultUnitState } from '@/unit-editor/unitState';

import { loadPublishedDesigns, publishedRefitRefusal } from '../publishedRefit';

const laser = (location: MechLocation, slot: number) => ({
  ...createMountedEquipment(
    {
      id: 'medium-laser',
      name: 'Medium Laser',
      category: EquipmentCategory.ENERGY_WEAPON,
      weight: 1,
      criticalSlots: 1,
      heat: 3,
      techBase: TechBase.INNER_SPHERE,
    } as IEquipmentItem,
    `laser-${location}-${slot}`,
  ),
  location,
  slots: [slot],
});

const design = (...equipment: UnitState['equipment']): UnitState => ({
  ...createDefaultUnitState({
    id: 'unit',
    name: 'Test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 5,
  }),
  chassis: 'Test',
  equipment,
});

const { LEFT_ARM, RIGHT_ARM } = MechLocation;
const published = [design(laser(LEFT_ARM, 4)), design(laser(RIGHT_ARM, 4))];

describe('published refit targets', () => {
  it('takes a design that needs no work to turn a published one into', () => {
    // Another slot of the same location is the same design.
    expect(
      publishedRefitRefusal(design(laser(RIGHT_ARM, 6)), published),
    ).toBeUndefined();
  });

  it('refuses any other design, and one it was not given', () => {
    const both = design(laser(LEFT_ARM, 4), laser(RIGHT_ARM, 4));
    expect(publishedRefitRefusal(both, published)).toBe(
      'This is not a published Test design, so it cannot be ordered.',
    );
    expect(publishedRefitRefusal(undefined, published)).toBeDefined();
  });

  it('loads the catalog designs of the same chassis and weight', async () => {
    const entry = (id: string, chassis: string, tonnage: number) => ({
      id,
      chassis,
      tonnage,
    });
    jest
      .spyOn(getCanonicalUnitService(), 'getIndex')
      .mockResolvedValue([
        entry('a', 'Test', 50),
        entry('heavy', 'Test', 75),
        entry('other', 'Other', 50),
        entry('broken', 'Test', 50),
      ] as never);
    const load = jest
      .spyOn(unitLoaderService, 'loadCanonicalUnit')
      .mockImplementation(async (id) =>
        id === 'a'
          ? { success: true, state: published[0] }
          : { success: false, error: 'unreadable' },
      );
    expect(await loadPublishedDesigns(design())).toEqual([published[0]]);
    expect(load.mock.calls.map(([id]) => id)).toEqual(['a', 'broken']);
  });
});
