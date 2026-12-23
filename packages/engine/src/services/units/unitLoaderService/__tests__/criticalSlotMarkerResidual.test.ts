import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { clearAllStores } from '@/stores/unitStoreRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { Era } from '@/types/temporal/Era';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { getCriticalSlotsForLocation } from '../criticalSlotEquipment';
import { groupCriticalSlotNoticeEntries } from '../criticalSlotNoticeGroups';
import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';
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
afterEach(() => {
  clearAllStores();
  localStorage.clear();
});

const loader = new UnitLoaderService();
const read = (file: string) =>
  parseUnit(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
        'utf8',
      ),
    ),
  );
const markerCellsOf = (
  source: ReturnType<typeof read>,
  token: string,
): IUnrecoveredCriticalSlot[] =>
  Object.values(MechLocation).flatMap((location) =>
    (getCriticalSlotsForLocation(source.criticalSlots, location) ?? []).flatMap(
      (text, slot) => (text === token ? [{ text, location, slot }] : []),
    ),
  );
const save = (state: UnitState) =>
  serializeCustomUnitState(state, {
    id: 'marker-evidence',
    chassis: state.chassis,
    variant: state.model,
    era: Era.LATE_SUCCESSION_WARS,
  });
const savedCell = (
  saved: ReturnType<typeof save>,
  { location, slot }: IUnrecoveredCriticalSlot,
) => getCriticalSlotsForLocation(saved.criticalSlots, location)?.[slot] ?? null;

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

// Hermes HER-1S carries Ferro-Fibrous armor and Endo Steel structure markers.
// Changing one type removes only that type's old markers (spec: "A placement
// is readable but not editable").
describe('a type change removes only its own source markers: Hermes HER-1S', () => {
  const HERMES = '2-star-league/advanced/Hermes HER-1S';
  const open = () => {
    const source = read(HERMES);
    const store = createUnitStore(loader.mapToUnitState(source, false));
    const armor = markerCellsOf(source, 'IS Ferro-Fibrous');
    const structure = markerCellsOf(source, 'IS Endo Steel');
    expect([armor.length, structure.length]).toEqual([14, 14]);
    expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
    expect(sourceOnly(store.getState())).toEqual(
      expect.arrayContaining([...armor, ...structure]),
    );
    return { store, armor, structure };
  };

  it('keeps both marker sets through an unedited save', () => {
    const { store, armor, structure } = open();
    const saved = save(store.getState());
    for (const cell of [...armor, ...structure])
      expect(savedCell(saved, cell)).toBe(cell.text);
  });

  it('drops only the structure markers when the structure type changes', () => {
    const { store, armor, structure } = open();
    store.getState().setInternalStructureType(InternalStructureType.STANDARD);
    const saved = save(store.getState());
    for (const cell of structure) expect(savedCell(saved, cell)).toBeNull();
    for (const cell of armor) expect(savedCell(saved, cell)).toBe(cell.text);
    const reopened = loader.mapToUnitState(parseUnit(saved), false);
    expect(sourceOnly(reopened).map((cell) => cell.text)).not.toContain(
      'IS Endo Steel',
    );
  });

  it('drops only the armor markers when the armor type changes', () => {
    const { store, armor, structure } = open();
    store.getState().setArmorType(ArmorTypeEnum.STANDARD);
    const saved = save(store.getState());
    for (const cell of armor) expect(savedCell(saved, cell)).toBeNull();
    for (const cell of structure)
      expect(savedCell(saved, cell)).toBe(cell.text);
    const reopened = loader.mapToUnitState(parseUnit(saved), false);
    expect(sourceOnly(reopened).map((cell) => cell.text)).not.toContain(
      'IS Ferro-Fibrous',
    );
  });
});
