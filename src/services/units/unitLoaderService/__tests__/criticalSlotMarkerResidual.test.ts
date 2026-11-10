import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';

import { getCriticalSlotsForLocation } from '../criticalSlotEquipment';
import { groupCriticalSlotNoticeEntries } from '../criticalSlotNoticeGroups';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

it('recovers Galahad GLH-1D marker cells as one fixed spreadable mount and removes them from the notice', () => {
  const source = parseUnit(
    JSON.parse(
      readFileSync(
        join(
          process.cwd(),
          'public/data/units/battlemechs/1-age-of-war/advanced/Galahad GLH-1D.json',
        ),
        'utf8',
      ),
    ),
  );
  const markerCells = Object.values(MechLocation).flatMap((location) =>
    (getCriticalSlotsForLocation(source.criticalSlots, location) ?? []).flatMap(
      (text, slot) =>
        text === 'IS Endo Steel' ? [{ text, location, slot }] : [],
    ),
  );
  expect(markerCells).toHaveLength(14);
  const state = new UnitLoaderService().mapToUnitState(source, true);
  expect(state.unrecoveredCriticalSlots).toEqual([]);
  expect(
    groupCriticalSlotNoticeEntries(
      state.unrecoveredCriticalSlots ?? [],
      source,
    ),
  ).toEqual([]);
  const mounts = state.equipment.filter(
    (item) => item.name === 'IS Endo Steel',
  );
  expect(mounts).toHaveLength(1);
  expect(mounts[0]).toMatchObject({
    criticalSlots: 14,
    isRemovable: false,
    isOmniPodMounted: false,
  });
  const owned = getSlotParts(mounts[0]).flatMap((part) =>
    part.slots.map((slot) => ({
      text: mounts[0].name,
      location: part.location,
      slot,
    })),
  );
  expect(owned).toHaveLength(14);
  expect(owned).toEqual(expect.arrayContaining(markerCells));
});
