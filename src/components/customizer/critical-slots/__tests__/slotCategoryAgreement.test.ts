import { buildLocationSlots } from '@/components/customizer/tabs/CriticalSlotsTab.slotBuilders';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { MechLocation } from '@/types/construction';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { EquipmentCategory } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { getEquipmentAccentClasses } from '@/utils/colors/equipmentColors';

import { getSlotContentClasses } from '../SlotVisualHelpers';

const accents = (classes: string) =>
  classes
    .split(' ')
    .filter((name) => /^(border-l-.+-\d|ammo-accent)/.test(name));

it('gives every catalog item the same colour in its slot as in the loadout', async () => {
  await getEquipmentLoader().loadOfficialEquipment();
  const items = getEquipmentLookupService().getAllEquipment();
  expect(items.length).toBeGreaterThan(1000);
  const differing = items.flatMap((item) => {
    const mount = {
      ...createMountedEquipment(item, 'mount'),
      location: MechLocation.LEFT_TORSO,
      slots: [0],
    };
    const [slot] = buildLocationSlots(
      MechLocation.LEFT_TORSO,
      EngineType.STANDARD,
      200,
      GyroType.STANDARD,
      [mount],
    );
    const inSlot = getSlotContentClasses(slot);
    const inLoadout = getEquipmentAccentClasses(mount.category, mount.name);
    const striped = inSlot.includes('criticalAmmo');
    return accents(inSlot).join() === accents(inLoadout).join() &&
      striped === (mount.category === EquipmentCategory.AMMUNITION)
      ? []
      : [mount.name];
  });
  expect(differing).toEqual([]);
});
