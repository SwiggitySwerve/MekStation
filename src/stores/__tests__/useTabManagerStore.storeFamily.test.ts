import type { TabInfo } from '@/stores/useTabManagerStore';

import {
  clearAllStores,
  getUnitStore,
  hasUnitStore,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const MECH_ID = '550e8400-e29b-41d4-a716-446655440010';
const OTHER_ID = '550e8400-e29b-41d4-a716-446655440011';

function tab(id: string, name: string, unitType: UnitType): TabInfo {
  return { id, name, tonnage: 50, techBase: TechBase.INNER_SPHERE, unitType };
}

const mechTab = tab(MECH_ID, 'Atlas AS7-D', UnitType.BATTLEMECH);

// Every unit type whose editor owns a non-mech store (or no store at all).
const NON_MECH_TYPES = [
  UnitType.VEHICLE,
  UnitType.VTOL,
  UnitType.SUPPORT_VEHICLE,
  UnitType.AEROSPACE,
  UnitType.CONVENTIONAL_FIGHTER,
  UnitType.SMALL_CRAFT,
  UnitType.DROPSHIP,
  UnitType.BATTLE_ARMOR,
  UnitType.INFANTRY,
  UnitType.PROTOMECH,
];

describe('useTabManagerStore picks the store family from the tab (W2.2-selecttabmech)', () => {
  beforeEach(() => {
    localStorage.clear();
    clearAllStores(true);
    useTabManagerStore.setState({
      tabs: [],
      activeTabId: null,
      isLoading: false,
      isNewTabModalOpen: false,
    });
  });
  afterEach(() => {
    clearAllStores(true);
    localStorage.clear();
  });

  it.each(NON_MECH_TYPES)(
    'selectTab gives a %s tab no mech store, across a mech tab switch',
    (unitType) => {
      const other = tab(OTHER_ID, 'Demolisher', unitType);
      useTabManagerStore.setState({
        tabs: [mechTab, other],
        activeTabId: MECH_ID,
      });
      const { selectTab } = useTabManagerStore.getState();

      selectTab(OTHER_ID);
      selectTab(MECH_ID);
      selectTab(OTHER_ID);

      expect(useTabManagerStore.getState().activeTabId).toBe(OTHER_ID);
      expect(hasUnitStore(OTHER_ID)).toBe(false);
      expect(getUnitStore(MECH_ID)?.getState().name).toBe('Atlas AS7-D');
    },
  );

  it.each([UnitType.BATTLEMECH, UnitType.OMNIMECH, UnitType.INDUSTRIALMECH])(
    'selectTab still hydrates the mech store for a %s tab',
    (unitType) => {
      useTabManagerStore.setState({
        tabs: [tab(OTHER_ID, 'Mek', unitType)],
        activeTabId: null,
      });

      useTabManagerStore.getState().selectTab(OTHER_ID);

      expect(getUnitStore(OTHER_ID)?.getState().name).toBe('Mek');
    },
  );

  it.each(NON_MECH_TYPES)(
    'rehydration gives an active %s tab no mech store',
    async (unitType) => {
      localStorage.setItem(
        'megamek-tab-manager',
        JSON.stringify({
          state: {
            tabs: [mechTab, tab(OTHER_ID, 'Demolisher', unitType)],
            activeTabId: OTHER_ID,
          },
          version: 0,
        }),
      );

      await useTabManagerStore.persist.rehydrate();

      expect(useTabManagerStore.getState()).toMatchObject({
        activeTabId: OTHER_ID,
        isLoading: false,
      });
      expect(hasUnitStore(OTHER_ID)).toBe(false);
    },
  );
});
