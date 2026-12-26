/**
 * Tech Base Switching Integration Tests
 *
 * End-to-end tests for tech base switching scenarios, verifying that
 * switching between Inner Sphere and Clan correctly:
 * - Filters available components
 * - Replaces incompatible selections
 * - Updates critical slot calculations
 * - Maintains state integrity across stores
 */

import { act } from '@testing-library/react';

import { clearAllStores, getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { UNIT_TEMPLATES } from '@/unit-editor/unitTemplates';

import {
  setupMockLocalStorage,
  expectAllComponentTechBases,
} from './storeTestHelpers';

describe('Tech Base Switching Integration', () => {
  let mockStorage: ReturnType<typeof setupMockLocalStorage>;

  beforeEach(() => {
    mockStorage = setupMockLocalStorage();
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
    mockStorage.cleanup();
  });

  // ===========================================================================
  // Scenario 4: Tab Switching with Different Tech Bases
  // ===========================================================================
  describe('Scenario: Tab Switching with Different Tech Bases', () => {
    it('should maintain separate tech base configurations per tab', () => {
      // Create IS tab
      let isTabId: string = '';
      act(() => {
        isTabId = useTabManagerStore.getState().createTab(UNIT_TEMPLATES[1]); // Medium IS
      });

      // Create Clan tab
      const clanTemplate = { ...UNIT_TEMPLATES[1], techBase: TechBase.CLAN };
      let clanTabId: string = '';
      act(() => {
        clanTabId = useTabManagerStore.getState().createTab(clanTemplate);
      });

      // Modify Clan tab
      const clanStore = getUnitStore(clanTabId);
      act(() => {
        clanStore?.getState().setEngineType(EngineType.XL_CLAN);
      });

      // Switch to IS tab
      act(() => {
        useTabManagerStore.getState().selectTab(isTabId);
      });

      // IS store should be unchanged
      const isStore = getUnitStore(isTabId);
      expect(isStore?.getState().engineType).toBe(EngineType.STANDARD);
      expectAllComponentTechBases(
        isStore!.getState().componentTechBases,
        TechBase.INNER_SPHERE,
      );

      // Switch back to Clan tab - should have changes preserved
      act(() => {
        useTabManagerStore.getState().selectTab(clanTabId);
      });

      expect(clanStore?.getState().engineType).toBe(EngineType.XL_CLAN);
    });

    it('should correctly hydrate tab stores on selection', () => {
      // Create two tabs
      let tab1Id: string = '';
      let tab2Id: string = '';

      act(() => {
        tab1Id = useTabManagerStore.getState().createTab(UNIT_TEMPLATES[0]);
        tab2Id = useTabManagerStore.getState().createTab(UNIT_TEMPLATES[1]);
      });

      // Modify tab1
      const store1 = getUnitStore(tab1Id);
      act(() => {
        store1?.getState().setGyroType(GyroType.COMPACT);
        store1?.getState().setTechBaseMode(TechBaseMode.MIXED);
      });

      // Switch to tab2
      act(() => {
        useTabManagerStore.getState().selectTab(tab2Id);
      });

      // Switch back to tab1
      act(() => {
        useTabManagerStore.getState().selectTab(tab1Id);
      });

      // tab1 should have preserved state
      const rehydratedStore = getUnitStore(tab1Id);
      expect(rehydratedStore?.getState().gyroType).toBe(GyroType.COMPACT);
      expect(rehydratedStore?.getState().techBaseMode).toBe(TechBaseMode.MIXED);
    });
  });
});
