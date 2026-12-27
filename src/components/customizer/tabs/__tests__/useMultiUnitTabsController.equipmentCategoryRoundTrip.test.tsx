import { act, renderHook } from '@testing-library/react';

import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import {
  parseUnit,
  unitLoaderService,
} from '@/services/units/unitLoaderService';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { clearAllStores } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { UnitContract } from '@/types/contracts';
import { EquipmentCategory } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { UnitState } from '@/unit-editor/unitState';
import { isFrameSlotId } from '@/utils/equipment/frameSlots';

import { open, registerUnitLibrary } from './unitLibraryTabs.test-support';

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

const library = registerUnitLibrary();

function mountFacts(state: UnitState) {
  return state.equipment
    .map((item) =>
      JSON.stringify([
        item.equipmentId,
        item.techBase,
        item.category,
        item.location ?? null,
        item.isRearMounted,
        item.slots ?? null,
        item.splitSlots ?? null,
        item.name,
        item.weight,
        item.criticalSlots,
        item.heat,
      ]),
    )
    .sort();
}

async function roundTrip(id: string, legacy: boolean, unallocated = false) {
  const store = await open(id, 'canonical');
  if (unallocated) {
    const lookup = getEquipmentLookupService();
    const mounts = [false, true].map((isAmmo, index) => {
      const definition = lookup.getMountedById('mrm-20', isAmmo);
      if (!definition) throw new Error('Missing shared-ID MRM fixture');
      return createMountedEquipment(definition, `mount-${index}`);
    });
    store.setState({ equipment: mounts, bvContext: undefined });
  }
  const loaded = store.getState();
  const expected = mountFacts(loaded);
  // A placed Endo Steel or Ferro-Fibrous slot is saved as its cell alone.
  const listed = loaded.equipment.filter(
    (item) => !isFrameSlotId(item.equipmentId),
  );
  const hook = renderHook(() =>
    useDialogHandlers(jest.fn(), jest.fn(), (tabId) =>
      useTabManagerStore.getState().tabs.find((tab) => tab.id === tabId),
    ),
  );
  act(() => hook.result.current.openSaveDialog(loaded.id));
  expect(hook.result.current.saveDialog.isOpen).toBe(true);
  await act(async () => {
    await hook.result.current.handleSaveDialogSave(
      loaded.chassis,
      `category-${id}`,
    );
  });
  hook.unmount();
  if (!library.savedId) throw new Error('The dialog did not save a unit');
  let record = library.repository.getById(library.savedId);
  if (!record) throw new Error('Missing saved SQLite record');
  let definition = UnitContract.parse(JSON.parse(record.data));
  if (!isDefinitionForFamily('battlemechs', definition))
    throw new Error('Expected a mech');
  if (legacy) {
    const legacyDefinition = {
      ...definition,
      equipment: definition.equipment.map((item) => {
        const copy = { ...item };
        delete copy.isAmmo;
        return copy;
      }),
    };
    const created = library.repository.create({
      chassis: record.chassis,
      variant: `${record.variant}-legacy`,
      data: legacyDefinition,
    });
    if (!created.success) throw new Error(created.error.message);
    library.savedId = created.data.id;
    record = library.repository.getById(library.savedId);
    if (!record) throw new Error('Missing legacy SQLite record');
    definition = UnitContract.parse(JSON.parse(record.data));
    if (!isDefinitionForFamily('battlemechs', definition))
      throw new Error('Expected legacy mech');
    expect(
      definition.equipment.every((item) => item.isAmmo === undefined),
    ).toBe(true);
  } else {
    const savedEquipment = definition.equipment;
    listed.forEach((item, index) => {
      if (savedEquipment[index].isAmmo !== undefined)
        expect(savedEquipment[index].isAmmo).toBe(
          item.category === EquipmentCategory.AMMUNITION,
        );
    });
    if (unallocated)
      expect(savedEquipment.map((item) => item.isAmmo)).toEqual([
        undefined,
        true,
      ]);
  }
  expect(definition.equipment.map((item) => item.id).sort()).toEqual(
    listed.map((item) => item.equipmentId).sort(),
  );
  const savedState = unitLoaderService.mapToUnitState(
    parseUnit(definition),
    false,
  );
  expect(mountFacts(savedState)).toEqual(expected);
  expect(mountFacts(store.getState())).toEqual(expected);
  clearAllStores(true);
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  const reopened = (await open(library.savedId, 'custom', id)).getState();
  expect(mountFacts(reopened)).toEqual(expected);
}

it.each([
  'shadow-hawk-c',
  'alpha-wolf-a',
  'o-bakemono-obk-m11',
  'daishi-b',
  'highlander-hgn-732-colleen',
])(
  'preserves %s mount identity/category/placement through SQLite',
  async (id) => {
    await roundTrip(id, false);
  },
);

it.each([
  'shadow-hawk-c',
  'o-bakemono-obk-m11',
  'daishi-b',
  'highlander-hgn-732-colleen',
])('recovers absent legacy markers from %s saved placements', async (id) => {
  await roundTrip(id, true);
});

it('distinguishes unallocated shared-ID ammo and weapon through SQLite without a source grid', async () => {
  await roundTrip('warhammer-whm-6r', false, true);
});
