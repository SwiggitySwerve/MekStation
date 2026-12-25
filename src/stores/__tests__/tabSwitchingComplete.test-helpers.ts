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

import { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import { getUnitStore, hasUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { TechBase } from '@/types/enums/TechBase';

import {
  createMultiUnitScenario,
  createMockUnitWithData,
  simulateTabSwitch,
  simulateSubTabNavigation,
  expectActiveTab,
  expectTabCount,
  ALL_VALID_SUB_TABS,
  COMMON_SUB_TABS,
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
  // Sub-tab URL Synchronization Tests
  // ===========================================================================
  describe('Sub-tab URL Synchronization', () => {
    it('should have lastSubTab undefined by default for new units', () => {
      const tabId = createMockUnitWithData({ name: 'New Unit' });

      const lastSubTab = useTabManagerStore.getState().getLastSubTab(tabId);
      expect(lastSubTab).toBeUndefined();
    });

    it('should preserve lastSubTab for each unit independently when switching', () => {
      // Create two units with different sub-tabs
      const unit1Id = createMockUnitWithData({
        name: 'Unit 1',
        lastSubTab: 'armor',
      });
      const unit2Id = createMockUnitWithData({
        name: 'Unit 2',
        lastSubTab: 'preview',
      });

      // Verify initial state
      expect(useTabManagerStore.getState().getLastSubTab(unit1Id)).toBe(
        'armor',
      );
      expect(useTabManagerStore.getState().getLastSubTab(unit2Id)).toBe(
        'preview',
      );

      // Switch to unit 1
      simulateTabSwitch(unit2Id, unit1Id);
      expectActiveTab(unit1Id);

      // Both should still have their own lastSubTab
      expect(useTabManagerStore.getState().getLastSubTab(unit1Id)).toBe(
        'armor',
      );
      expect(useTabManagerStore.getState().getLastSubTab(unit2Id)).toBe(
        'preview',
      );

      // Switch back to unit 2
      simulateTabSwitch(unit1Id, unit2Id);
      expectActiveTab(unit2Id);

      // Both should still preserve their lastSubTab
      expect(useTabManagerStore.getState().getLastSubTab(unit1Id)).toBe(
        'armor',
      );
      expect(useTabManagerStore.getState().getLastSubTab(unit2Id)).toBe(
        'preview',
      );
    });
  });

  // ===========================================================================
  // Sub-tab State Preservation Tests
  // ===========================================================================
  describe('Sub-tab State Preservation', () => {
    it('should handle all valid sub-tab types', () => {
      const tabId = createMockUnitWithData({ name: 'Test Unit' });

      // Test each valid sub-tab type
      ALL_VALID_SUB_TABS.forEach((subTab) => {
        simulateSubTabNavigation(tabId, subTab);
        expect(useTabManagerStore.getState().getLastSubTab(tabId)).toBe(subTab);
      });
    });

    it('should not affect other units when updating one unit lastSubTab', () => {
      const unit1Id = createMockUnitWithData({
        name: 'Unit 1',
        lastSubTab: 'structure',
      });
      const unit2Id = createMockUnitWithData({
        name: 'Unit 2',
        lastSubTab: 'armor',
      });
      const unit3Id = createMockUnitWithData({
        name: 'Unit 3',
        lastSubTab: 'preview',
      });

      // Update unit 2's sub-tab
      simulateSubTabNavigation(unit2Id, 'equipment');

      // Others should be unchanged
      expect(useTabManagerStore.getState().getLastSubTab(unit1Id)).toBe(
        'structure',
      );
      expect(useTabManagerStore.getState().getLastSubTab(unit2Id)).toBe(
        'equipment',
      );
      expect(useTabManagerStore.getState().getLastSubTab(unit3Id)).toBe(
        'preview',
      );
    });
  });

  // ===========================================================================
  // Data Integrity During Tab Switches
  // ===========================================================================
  describe('Data Integrity During Tab Switches', () => {
    describe('Unit Store Integrity', () => {
      it('should preserve unit names after switching', () => {
        const unit1Id = createMockUnitWithData({ name: 'Atlas AS7-D' });
        const unit2Id = createMockUnitWithData({ name: 'Locust LCT-1V' });

        // Switch multiple times
        simulateTabSwitch(unit1Id, unit2Id);
        simulateTabSwitch(unit2Id, unit1Id);
        simulateTabSwitch(unit1Id, unit2Id);

        // Names should be preserved in both tab info and unit store
        const tabs = useTabManagerStore.getState().tabs;
        expect(tabs.find((t) => t.id === unit1Id)?.name).toBe('Atlas AS7-D');
        expect(tabs.find((t) => t.id === unit2Id)?.name).toBe('Locust LCT-1V');

        expect(getUnitStore(unit1Id)?.getState().name).toBe('Atlas AS7-D');
        expect(getUnitStore(unit2Id)?.getState().name).toBe('Locust LCT-1V');
      });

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

      it('should maintain tab order after switching', () => {
        const unit1 = createMockUnitWithData({ name: 'First' });
        const unit2 = createMockUnitWithData({ name: 'Second' });
        const unit3 = createMockUnitWithData({ name: 'Third' });

        const originalOrder = [unit1, unit2, unit3];

        // Switch tabs in random order
        simulateTabSwitch(unit3, unit1);
        simulateTabSwitch(unit1, unit3);
        simulateTabSwitch(unit3, unit2);
        simulateTabSwitch(unit2, unit1);

        // Order should be preserved
        const tabs = useTabManagerStore.getState().tabs;
        tabs.forEach((tab, index) => {
          expect(tab.id).toBe(originalOrder[index]);
        });
      });
    });
  });

  // ===========================================================================
  // Edge Cases and Stress Tests
  // ===========================================================================
  describe('Edge Cases and Stress Tests', () => {
    it('should handle rapid consecutive tab switches (10+ in 1 second)', () => {
      const scenario = createMultiUnitScenario(5);

      // Set unique sub-tabs
      const subTabs: CustomizerTabId[] = [
        'overview',
        'structure',
        'armor',
        'equipment',
        'criticals',
      ];
      act(() => {
        scenario.tabIds.forEach((id, i) => {
          useTabManagerStore.getState().setLastSubTab(id, subTabs[i]);
        });
      });

      // Rapid switching (more than 10 times)
      act(() => {
        for (let i = 0; i < 20; i++) {
          const targetIndex = Math.floor(Math.random() * 5);
          useTabManagerStore.getState().selectTab(scenario.tabIds[targetIndex]);
        }
      });

      // All sub-tabs should still be preserved
      scenario.tabIds.forEach((id, i) => {
        expect(useTabManagerStore.getState().getLastSubTab(id)).toBe(
          subTabs[i],
        );
      });

      // All stores should still exist
      scenario.tabIds.forEach((id) => {
        expect(hasUnitStore(id)).toBe(true);
      });

      scenario.cleanup();
    });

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

    it('should handle getLastSubTab for non-existent tab gracefully', () => {
      const result = useTabManagerStore
        .getState()
        .getLastSubTab('non-existent-id');
      expect(result).toBeUndefined();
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

    it('should handle closing and reopening tabs with lastSubTab', () => {
      const unit1Id = createMockUnitWithData({
        name: 'Unit 1',
        lastSubTab: 'preview',
      });
      const unit2Id = createMockUnitWithData({
        name: 'Unit 2',
        lastSubTab: 'armor',
      });

      // Close unit 1
      act(() => {
        useTabManagerStore.getState().closeTab(unit1Id);
      });

      // Unit 2's lastSubTab should be unaffected
      expect(useTabManagerStore.getState().getLastSubTab(unit2Id)).toBe(
        'armor',
      );
      expectTabCount(1);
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

    it('should handle switching between many unit types (stress test)', () => {
      // Create 10 units of varying tonnages
      const tabIds: string[] = [];
      const tonnages = [20, 25, 30, 45, 50, 55, 70, 75, 85, 100];

      act(() => {
        tonnages.forEach((tonnage, i) => {
          const id = createMockUnitWithData({
            name: `Unit ${tonnage}T`,
            tonnage,
            lastSubTab: COMMON_SUB_TABS[i % COMMON_SUB_TABS.length],
          });
          tabIds.push(id);
        });
      });

      // Switch through all tabs
      act(() => {
        tabIds.forEach((id) => {
          useTabManagerStore.getState().selectTab(id);
        });
      });

      // Verify all data is preserved
      expectTabCount(10);
      tabIds.forEach((id, i) => {
        expect(hasUnitStore(id)).toBe(true);
        expect(getUnitStore(id)?.getState().tonnage).toBe(tonnages[i]);
        expect(useTabManagerStore.getState().getLastSubTab(id)).toBe(
          COMMON_SUB_TABS[i % COMMON_SUB_TABS.length],
        );
      });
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
