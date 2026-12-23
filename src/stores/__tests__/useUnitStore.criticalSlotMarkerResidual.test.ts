import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  loader,
  read,
  markerCellsOf,
  save,
  savedCell,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotMarkerResidual.test-helpers';
import { sourceOnly } from '@/services/units/unitLoaderService/__tests__/criticalSlotSave.test-support';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { clearAllStores } from '@/stores/unitStoreRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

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
