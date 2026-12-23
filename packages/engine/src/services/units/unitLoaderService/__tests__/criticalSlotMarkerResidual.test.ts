import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';

import { groupCriticalSlotNoticeEntries } from '../criticalSlotNoticeGroups';
import { parseUnit } from '../unitContractAdapter';
import {
  loader,
  read,
  markerCellsOf,
  save,
  savedCell,
} from './criticalSlotMarkerResidual.test-helpers';
import {
  legacyCriticalSlots,
  sourceOnly,
} from './criticalSlotSave.test-support';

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

const GALAHAD = '1-age-of-war/advanced/Galahad GLH-1D';

// Phase 1.2.3a: exact-spelling markers are source-only placements an unedited
// save writes back; they are neither reported as lost nor turned into mounts.
it('keeps Galahad GLH-1D marker cells as source-only placements, absent from equipment and the loss notice', () => {
  const source = read(GALAHAD);
  const markerCells = markerCellsOf(source, 'IS Endo Steel');
  expect(markerCells).toHaveLength(14);
  const state = loader.mapToUnitState(source, true);
  expect(state.unrecoveredCriticalSlots).toEqual([]);
  expect(sourceOnly(state)).toHaveLength(markerCells.length);
  expect(sourceOnly(state)).toEqual(expect.arrayContaining(markerCells));
  expect(
    groupCriticalSlotNoticeEntries(
      state.unrecoveredCriticalSlots ?? [],
      source,
    ),
  ).toEqual([]);
  for (const marker of markerCells) {
    expect(
      state.equipment.some((item) =>
        getSlotParts(item).some(
          (part) =>
            part.location === marker.location &&
            part.slots.includes(marker.slot),
        ),
      ),
    ).toBe(false);
  }
  expect(state.equipment.some((item) => item.name === 'IS Endo Steel')).toBe(
    false,
  );

  const saved = save(state);
  for (const marker of markerCells)
    expect(savedCell(saved, marker)).toBe('IS Endo Steel');
  const reopened = loader.mapToUnitState(parseUnit(saved), false);
  expect(reopened.unrecoveredCriticalSlots).toEqual([]);
  expect(sourceOnly(reopened)).toHaveLength(markerCells.length);
  expect(sourceOnly(reopened)).toEqual(expect.arrayContaining(markerCells));
  expect(reopened.equipment.map((item) => item.equipmentId).sort()).toEqual(
    state.equipment.map((item) => item.equipmentId).sort(),
  );
});

// Without source-only placements (a draft from before 1.2.3a) the same cells
// are the loss the notice lists as placement markers, and a save drops them.
it('lists Galahad GLH-1D markers as lost placement markers when they cannot be kept', () => {
  const source = read(GALAHAD);
  const markerCells = markerCellsOf(source, 'IS Endo Steel');
  const loaded = loader.mapToUnitState(source, true);
  const state = legacyCriticalSlots(loaded);
  expect(state.unrecoveredCriticalSlots).toHaveLength(markerCells.length);
  expect(state.unrecoveredCriticalSlots).toEqual(
    expect.arrayContaining(markerCells),
  );
  const notice = groupCriticalSlotNoticeEntries(
    state.unrecoveredCriticalSlots ?? [],
    source,
  );
  expect(notice).toEqual([
    expect.objectContaining({
      title: 'Placement markers only',
      count: 14,
    }),
  ]);
  expect(
    notice.flatMap((group) => group.kinds.flatMap((kind) => kind.entries)),
  ).toEqual(expect.arrayContaining(markerCells));
  const saved = save(state);
  for (const marker of markerCells) expect(savedCell(saved, marker)).toBeNull();
});
