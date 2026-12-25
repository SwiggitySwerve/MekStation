import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';

import { groupCriticalSlotNoticeEntries } from '../criticalSlotNoticeGroups';
import {
  loader,
  read,
  markerCellsOf,
  save,
  savedCell,
} from './criticalSlotMarkerResidual.test-helpers';
import { legacyCriticalSlots } from './criticalSlotSave.test-support';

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
