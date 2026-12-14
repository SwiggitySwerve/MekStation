/**
 * Tab Manager Store
 *
 * Manages tab lifecycle without containing unit data.
 * - Tab IDs and ordering
 * - Active tab selection
 * - Tab open/close/reorder operations
 *
 * Unit data is stored separately in individual unit stores.
 *
 * @spec openspec/specs/unit-store-architecture/spec.md
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import { releaseCapitalShipView } from '@/services/units/unitLoaderService/capitalShipViewRegistry';
import { getStoreForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { parseTechBase, TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';
import { isValidUUID, generateUUID } from '@/utils/uuid';

import {
  createAndRegisterUnit,
  getUnitStore,
  duplicateUnit,
  hydrateOrCreateUnit,
} from './unitStoreRegistry';

// =============================================================================
// Types
// =============================================================================

/**
 * Tab metadata (stored in TabManager, not in unit store)
 */
export interface TabInfo {
  /** Unit ID (matches unit store ID) */
  readonly id: string;
  /** Display name (cached from unit store for tab rendering) */
  name: string;
  /** Tonnage (cached for tab display) */
  readonly tonnage: number;
  /** Tech base (cached for tab display) */
  readonly techBase: TechBase;
  /** Unit type (defaults to BATTLEMECH for backwards compatibility) */
  readonly unitType: UnitType;
  /** Last active sub-tab for this unit (structure, armor, etc.) */
  lastSubTab?: string;
}

/**
 * Template for creating new units
 */
export interface UnitTemplate {
  readonly id: string;
  readonly name: string;
  readonly tonnage: number;
  readonly techBase: TechBase;
  readonly walkMP: number;
}

/**
 * Default unit templates
 */
export const UNIT_TEMPLATES: readonly UnitTemplate[] = [
  {
    id: 'light',
    name: 'Light Mech',
    tonnage: 25,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 8,
  },
  {
    id: 'medium',
    name: 'Medium Mech',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 5,
  },
  {
    id: 'heavy',
    name: 'Heavy Mech',
    tonnage: 70,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 4,
  },
  {
    id: 'assault',
    name: 'Assault Mech',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 3,
  },
];

// =============================================================================
// Store Interface
// =============================================================================

/**
 * Tab Manager state
 */
export interface TabManagerState {
  // ==========================================================================
  // State
  // ==========================================================================

  /** Ordered list of tab info */
  tabs: TabInfo[];

  /** Currently active tab ID */
  activeTabId: string | null;

  /** Loading state (for hydration) */
  isLoading: boolean;

  /** New tab modal state */
  isNewTabModalOpen: boolean;

  // ==========================================================================
  // Tab Actions
  // ==========================================================================

  /** Create a new tab from template */
  createTab: (template: UnitTemplate, customName?: string) => string;

  /** Duplicate an existing tab */
  duplicateTab: (tabId: string) => string | null;

  /** Close a tab */
  closeTab: (tabId: string) => void;

  /** Select a tab */
  selectTab: (tabId: string) => void;

  /** Rename a tab */
  renameTab: (tabId: string, name: string) => void;

  /** Reorder tabs */
  reorderTabs: (fromIndex: number, toIndex: number) => void;

  /** Add a tab directly (for loaded units with pre-existing store) */
  addTab: (
    tabInfo: Omit<TabInfo, 'tonnage' | 'techBase' | 'unitType'> & {
      tonnage?: number;
      techBase?: TechBase;
      unitType?: UnitType;
    },
  ) => void;

  /** Update the last active sub-tab for a unit */
  setLastSubTab: (tabId: string, subTab: string) => void;

  /** Get the last active sub-tab for a unit */
  getLastSubTab: (tabId: string) => string | undefined;

  // ==========================================================================
  // Modal Actions
  // ==========================================================================

  openNewTabModal: () => void;
  closeNewTabModal: () => void;

  // ==========================================================================
  // Helpers
  // ==========================================================================

  getActiveTab: () => TabInfo | null;
  setLoading: (loading: boolean) => void;
}

// =============================================================================
// Tab ID Validation
// =============================================================================

/**
 * Result of tab sanitization
 */
interface SanitizeResult {
  tabs: TabInfo[];
  activeTabId: string | null;
  repaired: number;
}

/**
 * Sanitize tabs on hydration to ensure all tabs have valid UUIDs.
 *
 * This handles edge cases where:
 * - Cached data has tabs with missing IDs
 * - Cached data has tabs with invalid (non-UUID) IDs
 * - Cached data has legacy tech-base aliases
 * - Migration from older data formats
 *
 * @param tabs - Array of tabs from localStorage
 * @param activeTabId - Current active tab ID
 * @returns Sanitized tabs and potentially updated activeTabId
 */
function sanitizeTabsOnHydration(
  tabs: (TabInfo | null)[] | undefined,
  activeTabId: string | null,
): SanitizeResult {
  if (!tabs || !Array.isArray(tabs)) {
    return { tabs: [], activeTabId: null, repaired: 0 };
  }

  let repaired = 0;
  const idMap = new Map<string, string>(); // oldId -> newId for active tab tracking

  const validTabs = tabs.filter((tab): tab is TabInfo => {
    if (tab === null) {
      repaired++;
      return false;
    }
    return true;
  });

  const sanitizedTabs = validTabs.map((tab): TabInfo => {
    const techBase = parseTechBase(tab.techBase);

    // Check if ID is missing or invalid
    if (!tab.id || !isValidUUID(tab.id)) {
      const oldId = tab.id || '(missing)';
      const newId = generateUUID();
      idMap.set(oldId, newId);
      repaired++;

      logger.warn(
        `[TabManager] Repaired invalid tab ID: "${oldId}" -> "${newId}" for tab "${tab.name}"`,
      );

      return {
        ...tab,
        id: newId,
        techBase,
        unitType: tab.unitType ?? UnitType.BATTLEMECH,
      };
    }

    if (techBase !== tab.techBase) {
      repaired++;
    }

    // Ensure unitType is present (backwards compatibility)
    return {
      ...tab,
      techBase,
      unitType: tab.unitType ?? UnitType.BATTLEMECH,
    };
  });

  // Update activeTabId if it was repaired
  let newActiveTabId = sanitizedTabs.length === 0 ? null : activeTabId;

  // Check if activeTabId needs to be updated
  // Note: empty string is treated as a value that needs repair
  if (activeTabId !== null && idMap.has(activeTabId)) {
    // The activeTabId was in a tab that got repaired
    newActiveTabId = idMap.get(activeTabId) ?? null;
  } else if (
    activeTabId !== null &&
    (activeTabId === '' || !isValidUUID(activeTabId))
  ) {
    // Active tab ID is invalid but wasn't in the tabs - reset to first tab
    newActiveTabId = sanitizedTabs[0]?.id ?? null;
    logger.warn(
      `[TabManager] Active tab ID "${activeTabId || '(empty)'}" is invalid, resetting to "${newActiveTabId}"`,
    );
  }

  if (repaired > 0) {
    logger.warn(`[TabManager] Repaired ${repaired} tab(s) during hydration`);
  }

  return {
    tabs: sanitizedTabs,
    activeTabId: newActiveTabId,
    repaired,
  };
}

/**
 * Hydrate the mech store for a BattleMech tab. Other families' editor shells
 * hydrate their own stores, so a non-mech tab never gets a mech store.
 */
function hydrateMechTabStore(tab: TabInfo): void {
  if (getStoreForUnitType(tab.unitType) !== 'battlemech') return;
  hydrateOrCreateUnit(tab.id, {
    name: tab.name,
    tonnage: tab.tonnage,
    techBase: tab.techBase,
  });
}

// =============================================================================
// Store Implementation
// =============================================================================

/**
 * Tab manager store with localStorage persistence
 */
export const useTabManagerStore = create<TabManagerState>()(
  persist(
    (set, get) => ({
      // Initial state
      tabs: [],
      activeTabId: null,
      isLoading: true,
      isNewTabModalOpen: false,

      // =======================================================================
      // Tab Actions
      // =======================================================================

      createTab: (template, customName) => {
        const name = customName ?? 'Mek';

        // Create unit store in registry
        const store = createAndRegisterUnit({
          name,
          tonnage: template.tonnage,
          techBase: template.techBase,
          walkMP: template.walkMP,
        });

        const unitState = store.getState();
        const tabInfo: TabInfo = {
          id: unitState.id,
          name: unitState.name,
          tonnage: unitState.tonnage,
          techBase: unitState.techBase,
          unitType: UnitType.BATTLEMECH,
        };

        set((state) => ({
          tabs: [...state.tabs, tabInfo],
          activeTabId: unitState.id,
          isNewTabModalOpen: false,
        }));

        return unitState.id;
      },

      duplicateTab: (tabId) => {
        const store = duplicateUnit(tabId);
        if (!store) return null;

        const unitState = store.getState();
        const originalTab = get().tabs.find((t) => t.id === tabId);
        const tabInfo: TabInfo = {
          id: unitState.id,
          name: unitState.name,
          tonnage: unitState.tonnage,
          techBase: unitState.techBase,
          unitType: originalTab?.unitType ?? UnitType.BATTLEMECH,
        };

        set((state) => ({
          tabs: [...state.tabs, tabInfo],
          activeTabId: unitState.id,
        }));

        return unitState.id;
      },

      closeTab: (tabId) => {
        set((state) => {
          const tabIndex = state.tabs.findIndex((t) => t.id === tabId);
          if (tabIndex === -1) return state;

          // Read-only capital views have no browser draft to retain.
          releaseCapitalShipView(tabId);

          const newTabs = state.tabs.filter((t) => t.id !== tabId);

          // Select adjacent tab if closing active tab, or null if no tabs left
          let newActiveId = state.activeTabId;
          if (state.activeTabId === tabId) {
            if (newTabs.length === 0) {
              newActiveId = null;
            } else {
              const newIndex = Math.min(tabIndex, newTabs.length - 1);
              newActiveId = newTabs[newIndex]?.id ?? null;
            }
          }

          return {
            tabs: newTabs,
            activeTabId: newActiveId,
          };
        });
      },

      selectTab: (tabId) => {
        // Ensure the unit store is hydrated when selecting
        const state = get();
        const tab = state.tabs.find((t) => t.id === tabId);
        if (tab) hydrateMechTabStore(tab);

        set({ activeTabId: tabId });
      },

      renameTab: (tabId, name) => {
        // Update tab info
        set((state) => ({
          tabs: state.tabs.map((tab) =>
            tab.id === tabId ? { ...tab, name } : tab,
          ),
        }));

        // Also update unit store
        const store = getUnitStore(tabId);
        if (store) {
          store.getState().setName(name);
        }
      },

      reorderTabs: (fromIndex, toIndex) => {
        set((state) => {
          const newTabs = [...state.tabs];
          const [removed] = newTabs.splice(fromIndex, 1);
          newTabs.splice(toIndex, 0, removed);
          return { tabs: newTabs };
        });
      },

      addTab: (tabInfo) => {
        // Get unit store to fill in missing info
        const unitStore = getUnitStore(tabInfo.id);
        const unitState = unitStore?.getState();

        const fullTabInfo: TabInfo = {
          id: tabInfo.id,
          name: tabInfo.name,
          tonnage: tabInfo.tonnage ?? unitState?.tonnage ?? 50,
          techBase:
            tabInfo.techBase ?? unitState?.techBase ?? TechBase.INNER_SPHERE,
          unitType: tabInfo.unitType ?? UnitType.BATTLEMECH,
        };

        set((state) => ({
          tabs: [...state.tabs, fullTabInfo],
          activeTabId: tabInfo.id,
        }));
      },

      setLastSubTab: (tabId, subTab) => {
        set((state) => ({
          tabs: state.tabs.map((tab) =>
            tab.id === tabId ? { ...tab, lastSubTab: subTab } : tab,
          ),
        }));
      },

      getLastSubTab: (tabId) => {
        const state = get();
        const tab = state.tabs.find((t) => t.id === tabId);
        return tab?.lastSubTab;
      },

      // =======================================================================
      // Modal Actions
      // =======================================================================

      openNewTabModal: () => set({ isNewTabModalOpen: true }),
      closeNewTabModal: () => set({ isNewTabModalOpen: false }),

      // =======================================================================
      // Helpers
      // =======================================================================

      getActiveTab: () => {
        const state = get();
        // Defensive check for hydration race condition
        if (!state.tabs || !Array.isArray(state.tabs)) {
          return null;
        }
        return state.tabs.find((t) => t.id === state.activeTabId) ?? null;
      },

      setLoading: (loading) => set({ isLoading: loading }),
    }),
    {
      name: 'megamek-tab-manager',
      storage: createJSONStorage(() => clientSafeStorage),
      skipHydration: true, // Manually hydrate after client mount
      partialize: (state) => ({
        tabs: state.tabs,
        activeTabId: state.activeTabId,
      }),
      onRehydrateStorage: () => (state, error) => {
        let hydrationFailed = false;
        try {
          if (error) throw error;
          if (!state) return;

          // Sanitize tabs to ensure all have valid UUIDs
          const { tabs: sanitizedTabs, activeTabId: sanitizedActiveId } =
            sanitizeTabsOnHydration(state.tabs, state.activeTabId);

          useTabManagerStore.setState({
            tabs: sanitizedTabs,
            activeTabId: sanitizedActiveId,
          });

          // Hydrate the active unit store if there is one
          const activeTab = sanitizedTabs.find(
            (t) => t.id === sanitizedActiveId,
          );
          if (activeTab) {
            try {
              hydrateMechTabStore(activeTab);
            } catch (error) {
              logger.error(
                `[TabManager] Error hydrating active unit "${activeTab.id}":`,
                error,
              );
              useTabManagerStore.setState({ activeTabId: null });
            }
          }
        } catch (error) {
          hydrationFailed = true;
          logger.error('[TabManager] Error during rehydration:', error);
          useTabManagerStore.setState({ tabs: [], activeTabId: null });
        } finally {
          try {
            useTabManagerStore.getState().setLoading(false);
          } finally {
            // Loading updates also persist. Remove the failed snapshot last.
            if (hydrationFailed) useTabManagerStore.persist.clearStorage();
          }
        }
      },
    },
  ),
);
