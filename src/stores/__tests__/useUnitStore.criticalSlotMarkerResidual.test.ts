import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  loader,
  read,
  markerCellsOf,
  save,
  savedCell,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotMarkerResidual.test-helpers';
import {
  draftBeforeFrameSlots,
  sourceOnly,
} from '@/services/units/unitLoaderService/__tests__/criticalSlotSave.test-support';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { getUnitEditHistory } from '@/stores/unit/unitEditHistory';
import { clearAllStores } from '@/stores/unitStoreRegistry';
import { createUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  TechBaseComponent,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { fillUnhittableSlots } from '@/utils/construction/slotOperations';
import { createFrameSlots, isFrameSlotId } from '@/utils/equipment/frameSlots';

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
describe.each([
  ['placed slots', (state: UnitState) => state],
  ['read-only cells of an older draft', draftBeforeFrameSlots],
])(
  'a type change removes only its own markers: Hermes HER-1S, %s',
  (_name, convert) => {
    const HERMES = '2-star-league/advanced/Hermes HER-1S';
    const open = () => {
      const source = read(HERMES);
      const store = createUnitStore(
        convert(loader.mapToUnitState(source, false)),
      );
      const armor = markerCellsOf(source, 'IS Ferro-Fibrous');
      const structure = markerCellsOf(source, 'IS Endo Steel');
      expect([armor.length, structure.length]).toEqual([14, 14]);
      expect(store.getState().unrecoveredCriticalSlots).toEqual([]);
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
  },
);

describe('the number of placed slots stays what the type needs: Hermes HER-1S', () => {
  const open = () => {
    const state = loader.mapToUnitState(
      read('2-star-league/advanced/Hermes HER-1S'),
      false,
    );
    const store = createUnitStore(state);
    const slots = (name: string) =>
      store.getState().equipment.filter((item) => item.name === name);
    const placed = () =>
      store
        .getState()
        .equipment.filter(
          (item) => isFrameSlotId(item.equipmentId) && item.slots?.length,
        ).length;
    return { store, slots, placed };
  };

  it('through Reset, Auto-Fill and Undo', () => {
    const { store, slots, placed } = open();
    expect(store.getState().isModified).toBe(false);
    expect(placed()).toBe(28);
    const history = getUnitEditHistory(store);
    store.getState().resetEquipmentLocations();
    expect(placed()).toBe(0);
    history.getState().undo();
    expect(placed()).toBe(28);
    expect(history.getState().canUndo).toBe(false);
    history.getState().redo();
    expect(placed()).toBe(0);
    expect(slots('Endo Steel (IS)')).toHaveLength(14);
    expect(slots('Ferro-Fibrous (IS)')).toHaveLength(14);

    const unit = store.getState();
    const { assignments, unassigned } = fillUnhittableSlots(
      unit.equipment,
      unit.engineType,
      unit.engineRating,
      unit.gyroType,
      unit.configuration,
      unit.armActuators,
      unit.cockpitType,
    );
    expect(unassigned).toEqual([]);
    unit.bulkUpdateEquipmentLocations(assignments);
    expect(placed()).toBe(28);

    while (history.getState().canUndo) history.getState().undo();
    expect(placed()).toBe(28);
    expect(store.getState().isModified).toBe(false);
  });

  it.each([
    [
      'the whole tech base',
      (store: ReturnType<typeof createUnitStore>) => {
        store.getState().setTechBaseMode(TechBaseMode.CLAN);
      },
    ],
    [
      'the structure and armor tech base',
      (store: ReturnType<typeof createUnitStore>) => {
        store.getState().setTechBaseMode(TechBaseMode.MIXED);
        store
          .getState()
          .setComponentTechBase(TechBaseComponent.CHASSIS, TechBase.CLAN);
        store
          .getState()
          .setComponentTechBase(TechBaseComponent.ARMOR, TechBase.CLAN);
      },
    ],
  ])('through a change of %s', (_name, change) => {
    const { store } = open();
    const before = store.getState();
    change(store);
    const after = store.getState();
    expect(after.internalStructureType).not.toBe(before.internalStructureType);
    expect(after.armorType).not.toBe(before.armorType);
    const ids = (items: readonly { readonly equipmentId: string }[]) =>
      items
        .map((item) => item.equipmentId)
        .filter(isFrameSlotId)
        .sort();
    expect(ids(after.equipment)).toEqual(
      ids([
        ...createFrameSlots('armor-marker', after),
        ...createFrameSlots('structure-marker', after),
      ]),
    );
  });

  it('through another type and back', () => {
    const { store, slots } = open();
    store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);
    expect(slots('Heavy Ferro-Fibrous')).toHaveLength(21);
    expect(slots('Ferro-Fibrous (IS)')).toHaveLength(0);
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    store
      .getState()
      .setInternalStructureType(InternalStructureType.ENDO_COMPOSITE);
    expect(slots('Ferro-Fibrous (IS)')).toHaveLength(14);
    expect(slots('Endo-Composite')).toHaveLength(7);
    expect(slots('Endo Steel (IS)')).toHaveLength(0);
  });
});
