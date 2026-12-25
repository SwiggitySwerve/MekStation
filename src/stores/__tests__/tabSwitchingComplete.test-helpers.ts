/**
 * Tab Switching Complete Test Suite
 *
 * Comprehensive tests for tab switching and sub-tab persistence.
 * This suite ensures that:
 * 1. Each unit maintains its own lastSubTab independently
 * 2. Data integrity is preserved when switching between units
 * 3. Edge cases are handled gracefully
 */

import { act } from '@testing-library/react';

import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { TechBase } from '@/types/enums/TechBase';

import {
  createMultiUnitScenario,
  createMockUnitWithData,
  simulateTabSwitch,
  expectActiveTab,
  expectTabCount,
  setupTabSwitchingTest,
} from './tabSwitchingHelpers';

describe('Tab Switching Complete Test Suite', () => {
  let cleanup: () => void;

  beforeEach(() => {
    const setup = setupTabSwitchingTest();
    cleanup = setup.cleanup;
  });

  afterEach(() => {
    cleanup();
  });

  // ===========================================================================
  // Data Integrity During Tab Switches
  // ===========================================================================
  describe('Data Integrity During Tab Switches', () => {
    describe('Unit Store Integrity', () => {
      it('should preserve tech base after switching', () => {
        // Create IS and Clan units
        const isUnitId = createMockUnitWithData({
          name: 'IS Mech',
          techBase: TechBase.INNER_SPHERE,
        });
        const clanUnitId = createMockUnitWithData({
          name: 'Clan Mech',
          techBase: TechBase.CLAN,
        });

        // Switch between units
        simulateTabSwitch(isUnitId, clanUnitId);
        simulateTabSwitch(clanUnitId, isUnitId);

        // Tech bases should be preserved
        expect(getUnitStore(isUnitId)?.getState().techBase).toBe(
          TechBase.INNER_SPHERE,
        );
        expect(getUnitStore(clanUnitId)?.getState().techBase).toBe(
          TechBase.CLAN,
        );
      });
    });

    describe('Tab Info Integrity', () => {
      it('should preserve all tab metadata after switching', () => {
        const scenario = createMultiUnitScenario(4);

        // Get initial tab state
        const initialTabs = [...useTabManagerStore.getState().tabs];

        // Switch between all tabs
        act(() => {
          scenario.tabIds.forEach((id) => {
            useTabManagerStore.getState().selectTab(id);
          });
        });

        // Tab metadata should be identical
        const finalTabs = useTabManagerStore.getState().tabs;
        expect(finalTabs.length).toBe(initialTabs.length);

        initialTabs.forEach((initialTab, index) => {
          const finalTab = finalTabs[index];
          expect(finalTab.id).toBe(initialTab.id);
          expect(finalTab.name).toBe(initialTab.name);
          expect(finalTab.tonnage).toBe(initialTab.tonnage);
          expect(finalTab.techBase).toBe(initialTab.techBase);
        });

        scenario.cleanup();
      });
    });
  });

  // ===========================================================================
  // Edge Cases and Stress Tests
  // ===========================================================================
  describe('Edge Cases and Stress Tests', () => {
    it('should handle switching to same tab repeatedly', () => {
      const tabId = createMockUnitWithData({
        name: 'Test Unit',
        lastSubTab: 'armor',
      });

      // Select same tab multiple times
      act(() => {
        for (let i = 0; i < 10; i++) {
          useTabManagerStore.getState().selectTab(tabId);
        }
      });

      // State should be unchanged
      expectActiveTab(tabId);
      expect(useTabManagerStore.getState().getLastSubTab(tabId)).toBe('armor');
    });

    it('should handle setLastSubTab for non-existent tab gracefully', () => {
      // Should not throw
      act(() => {
        useTabManagerStore.getState().setLastSubTab('non-existent-id', 'armor');
      });

      // Should still return undefined
      expect(
        useTabManagerStore.getState().getLastSubTab('non-existent-id'),
      ).toBeUndefined();
    });

    it('should preserve lastSubTab when renaming a tab', () => {
      const tabId = createMockUnitWithData({
        name: 'Original Name',
        lastSubTab: 'equipment',
      });

      // Rename the tab
      act(() => {
        useTabManagerStore.getState().renameTab(tabId, 'New Name');
      });

      // lastSubTab should be preserved
      expect(useTabManagerStore.getState().getLastSubTab(tabId)).toBe(
        'equipment',
      );
      expect(useTabManagerStore.getState().tabs[0].name).toBe('New Name');
    });
  });

  // ===========================================================================
  // Integration with Tab Manager Operations
  // ===========================================================================
  describe('Integration with Tab Manager Operations', () => {
    it('should preserve lastSubTab when reordering tabs', () => {
      const unit1 = createMockUnitWithData({
        name: 'First',
        lastSubTab: 'armor',
      });
      const unit2 = createMockUnitWithData({
        name: 'Second',
        lastSubTab: 'preview',
      });
      const unit3 = createMockUnitWithData({
        name: 'Third',
        lastSubTab: 'criticals',
      });

      // Reorder tabs
      act(() => {
        useTabManagerStore.getState().reorderTabs(0, 2);
      });

      // lastSubTabs should be preserved
      expect(useTabManagerStore.getState().getLastSubTab(unit1)).toBe('armor');
      expect(useTabManagerStore.getState().getLastSubTab(unit2)).toBe(
        'preview',
      );
      expect(useTabManagerStore.getState().getLastSubTab(unit3)).toBe(
        'criticals',
      );
    });

    it('should preserve lastSubTab when duplicating a tab', () => {
      const originalId = createMockUnitWithData({
        name: 'Original',
        lastSubTab: 'equipment',
      });

      let duplicateId: string | null = null;
      act(() => {
        duplicateId = useTabManagerStore.getState().duplicateTab(originalId);
      });

      // Original should keep its lastSubTab
      expect(useTabManagerStore.getState().getLastSubTab(originalId)).toBe(
        'equipment',
      );

      // Duplicate starts without a lastSubTab (fresh state)
      // This is expected behavior - the duplicate is a new unit
      expect(duplicateId).not.toBeNull();
    });

    it('should handle closing active tab and switching to adjacent', () => {
      const unit1 = createMockUnitWithData({
        name: 'First',
        lastSubTab: 'armor',
      });
      const unit2 = createMockUnitWithData({
        name: 'Second',
        lastSubTab: 'preview',
      });
      const unit3 = createMockUnitWithData({
        name: 'Third',
        lastSubTab: 'criticals',
      });

      // Select middle tab
      simulateTabSwitch(unit3, unit2);
      expectActiveTab(unit2);

      // Close it
      act(() => {
        useTabManagerStore.getState().closeTab(unit2);
      });

      // Should have selected adjacent tab
      expectTabCount(2);

      // Remaining tabs should preserve their lastSubTab
      expect(useTabManagerStore.getState().getLastSubTab(unit1)).toBe('armor');
      expect(useTabManagerStore.getState().getLastSubTab(unit3)).toBe(
        'criticals',
      );
    });
  });
});
