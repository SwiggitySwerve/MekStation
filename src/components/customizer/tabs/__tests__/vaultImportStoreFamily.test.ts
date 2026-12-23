import type { IExportableUnit, IImportSource } from '@/types/vault';

import { getCustomizerDescriptor } from '@/components/customizer/shared/customizerTypeRegistry';
import {
  clearAllAerospaceStores,
  getAerospaceStore,
} from '@/stores/aerospaceStoreRegistry';
import {
  clearAllBattleArmorStores,
  getBattleArmorStore,
} from '@/stores/battleArmorStoreRegistry';
import {
  clearAllInfantryStores,
  getInfantryStore,
} from '@/stores/infantryStoreRegistry';
import {
  clearAllProtoMechStores,
  getProtoMechStore,
} from '@/stores/protoMechStoreRegistry';
import {
  clearAllStores,
  getStoreCount,
  getUnitStore,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import {
  clearAllVehicleStores,
  getVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { createDefaultBattleArmorState } from '@/unit-editor/battleArmorState';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { createDefaultProtoMechState } from '@/unit-editor/protoMechState';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { createUnitImportHandlers } from '../useMultiUnitTabsController.helpers';

const SOURCE: IImportSource = {
  author: {
    displayName: 'Test Commander',
    publicKey: 'test-public-key',
    friendCode: 'TEST-1234',
  },
  importedAt: '2026-12-10T00:00:00.000Z',
  originalId: 'bundle-item',
};

const base = { name: 'Imported', tonnage: 50, techBase: TechBase.CLAN };

/** A vault item carries editor state through JSON, as a signed bundle does. */
function vaultItem(state: { name: string; unitType: string }): IExportableUnit {
  return {
    id: 'bundle-item',
    name: state.name,
    chassis: state.name,
    model: '',
    data: JSON.parse(JSON.stringify(state)) as unknown,
  };
}

/** Import through the real tab manager and return the tab it opened. */
async function importItem(item: IExportableUnit) {
  const newId = await createUnitImportHandlers(
    [],
    useTabManagerStore.getState().addTab,
  ).save(item, SOURCE);
  return {
    newId,
    tabs: useTabManagerStore.getState().tabs,
    tab: useTabManagerStore.getState().tabs.find((t) => t.id === newId),
  };
}

const NON_MECH_FAMILIES = [
  {
    family: 'vehicle',
    state: () =>
      createDefaultVehicleState({ ...base, name: 'Demolisher', tonnage: 80 }),
    getStore: getVehicleStore,
    editor: 'Vehicle',
  },
  {
    family: 'aerospace',
    state: () =>
      createDefaultAerospaceState({ ...base, name: 'Sabre', tonnage: 25 }),
    getStore: getAerospaceStore,
    editor: 'Aerospace',
  },
  {
    family: 'battle armor',
    state: () => createDefaultBattleArmorState({ ...base, name: 'Elemental' }),
    getStore: getBattleArmorStore,
    editor: 'BattleArmor',
  },
  {
    family: 'infantry',
    state: () => createDefaultInfantryState({ ...base, name: 'Foot Platoon' }),
    getStore: getInfantryStore,
    editor: 'Infantry',
  },
  {
    family: 'protomech',
    state: () =>
      createDefaultProtoMechState({ ...base, name: 'Minotaur', tonnage: 9 }),
    getStore: getProtoMechStore,
    editor: 'ProtoMech',
  },
] as const;

function clearEveryFamily(): void {
  clearAllStores(true);
  clearAllVehicleStores(true);
  clearAllAerospaceStores(true);
  clearAllBattleArmorStores(true);
  clearAllInfantryStores(true);
  clearAllProtoMechStores(true);
}

describe('vault import opens each unit in its own family store (W2.2-vaultimportstore)', () => {
  beforeEach(() => {
    localStorage.clear();
    clearEveryFamily();
    useTabManagerStore.setState({ tabs: [], activeTabId: null });
  });
  afterEach(() => {
    clearEveryFamily();
    localStorage.clear();
  });

  it.each(NON_MECH_FAMILIES)(
    'imports a $family into its family store, with no mech store and the $editor editor',
    async ({ state, getStore, editor }) => {
      const imported = state();

      const { newId, tabs, tab } = await importItem(vaultItem(imported));

      expect(newId).not.toBe(imported.id);
      expect(getUnitStore(newId)).toBeUndefined();
      expect(getStoreCount()).toBe(0);
      const store = getStore(newId);
      expect(store?.getState()).toMatchObject({
        id: newId,
        name: imported.name,
        unitType: imported.unitType,
        isModified: false,
      });
      expect(tabs).toHaveLength(1);
      expect(tab).toMatchObject({
        id: newId,
        name: imported.name,
        unitType: imported.unitType,
      });
      expect(useTabManagerStore.getState().activeTabId).toBe(newId);
      expect(getCustomizerDescriptor(tab!.unitType).label).toBe(editor);
    },
  );

  it('still imports a BattleMech into a mech store and the BattleMech editor', async () => {
    const imported = createDefaultUnitState({ ...base, name: 'Atlas AS7-D' });

    const { newId, tab } = await importItem(vaultItem(imported));

    expect(getUnitStore(newId)?.getState()).toMatchObject({
      id: newId,
      name: 'Atlas AS7-D',
      isModified: false,
    });
    expect(tab).toMatchObject({ id: newId, unitType: UnitType.BATTLEMECH });
    expect(getCustomizerDescriptor(tab!.unitType).label).toBe('BattleMech');
  });

  it('opens an old bundle item with no unit type as a BattleMech', async () => {
    const { unitType: _unitType, ...legacy } = createDefaultUnitState({
      ...base,
      name: 'Old Bundle Mech',
    });

    const { newId, tab } = await importItem({
      id: 'bundle-item',
      name: legacy.name,
      chassis: legacy.name,
      model: '',
      data: JSON.parse(JSON.stringify(legacy)) as unknown,
    });

    expect(getUnitStore(newId)?.getState()).toMatchObject({
      id: newId,
      name: 'Old Bundle Mech',
      unitType: UnitType.BATTLEMECH,
    });
    expect(tab).toMatchObject({ id: newId, unitType: UnitType.BATTLEMECH });
  });

  // Catalog spellings the family table admits, which the editor picker does
  // not know: opening them would fall back to the BattleMech editor.
  it.each(['SupportVehicle', 'BattleArmor', 'BATTLEARMOR', 'SmallCraft'])(
    'rejects a %s item instead of opening it in the BattleMech editor',
    async (unitType) => {
      await expect(
        importItem(vaultItem({ ...createDefaultUnitState(base), unitType })),
      ).rejects.toThrow(unitType);

      expect(getStoreCount()).toBe(0);
      expect(useTabManagerStore.getState().tabs).toEqual([]);
    },
  );

  it.each([UnitType.DROPSHIP, 'Hovercraft Thing'])(
    'rejects a %s item instead of opening it as a mech',
    async (unitType) => {
      await expect(
        importItem(vaultItem({ ...createDefaultUnitState(base), unitType })),
      ).rejects.toThrow(unitType);

      expect(getStoreCount()).toBe(0);
      expect(useTabManagerStore.getState().tabs).toEqual([]);
    },
  );
});
