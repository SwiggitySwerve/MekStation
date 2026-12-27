import {
  create,
  createStore,
  useStore,
  type StateCreator,
  type StoreApi,
} from 'zustand';

import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, IEquipmentItem } from '@/types/equipment';

import {
  filterEquipment,
  updateEquipmentCategories,
} from './useEquipmentStore.filters';

/**
 * Sort direction
 */
export type SortDirection = 'asc' | 'desc';

/**
 * Sortable columns
 */
export type SortColumn =
  | 'name'
  | 'category'
  | 'techBase'
  | 'weight'
  | 'criticalSlots'
  | 'damage'
  | 'heat';

/**
 * Unit context for equipment filtering
 * These values come from the active unit and are used for availability filtering
 */
export interface UnitContext {
  /** The unit's year (used for availability filtering) */
  readonly unitYear: number | null;
  /** The unit's tech base (used for compatibility filtering) */
  readonly unitTechBase: TechBase | null;
  /** The unit's mounted weapon IDs (used for ammo filtering) */
  readonly unitWeaponIds: readonly string[];
}

/**
 * Equipment filter state
 */
export interface EquipmentFilters {
  /** Text search query */
  readonly search: string;
  /** Tech base filter (null = all) */
  readonly techBase: TechBase | null;
  /** Active categories for toggle filter (empty = show all) */
  readonly activeCategories: Set<EquipmentCategory>;
  /** Show all categories (overrides activeCategories) */
  readonly showAllCategories: boolean;
  /** Hide prototype equipment */
  readonly hidePrototype: boolean;
  /** Hide one-shot equipment */
  readonly hideOneShot: boolean;
  /** Hide unavailable equipment (filters by unit year and tech base) */
  readonly hideUnavailable: boolean;
  /** Hide ammunition that doesn't have a matching weapon on the unit */
  readonly hideAmmoWithoutWeapon: boolean;
}

/**
 * Pagination state
 */
export interface PaginationState {
  readonly currentPage: number;
  readonly pageSize: number;
  readonly totalItems: number;
}

/**
 * Sort state
 */
export interface SortState {
  readonly column: SortColumn;
  readonly direction: SortDirection;
}

/**
 * Equipment store state
 */
export interface EquipmentStoreState {
  // Data
  equipment: IEquipmentItem[];
  isLoading: boolean;
  error: string | null;

  // Unit context (from active unit)
  unitContext: UnitContext;

  // Filters
  filters: EquipmentFilters;

  // Pagination
  pagination: PaginationState;

  // Sorting
  sort: SortState;

  // Actions
  setEquipment: (equipment: IEquipmentItem[]) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;

  // Unit context actions
  setUnitContext: (
    year: number | null,
    techBase: TechBase | null,
    weaponIds?: readonly string[],
  ) => void;

  // Filter actions
  setSearch: (search: string) => void;
  setTechBaseFilter: (techBase: TechBase | null) => void;
  /**
   * Handle category click - exclusive select by default, toggle if isMultiSelect is true (Ctrl+click)
   */
  selectCategory: (category: EquipmentCategory, isMultiSelect: boolean) => void;
  showAllCategories: () => void;
  toggleHidePrototype: () => void;
  toggleHideOneShot: () => void;
  toggleHideUnavailable: () => void;
  toggleHideAmmoWithoutWeapon: () => void;
  clearFilters: () => void;

  // Pagination actions
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;

  // Sort actions
  setSort: (column: SortColumn) => void;

  // Computed
  /** Optional caller-local candidates; the shared inventory is never replaced. */
  getFilteredEquipment: (
    candidates?: readonly IEquipmentItem[],
  ) => IEquipmentItem[];
}

/**
 * Default unit context
 */
const DEFAULT_UNIT_CONTEXT: UnitContext = {
  unitYear: null,
  unitTechBase: null,
  unitWeaponIds: [],
};

/**
 * Default filter state
 */
const DEFAULT_FILTERS: EquipmentFilters = {
  search: '',
  techBase: null,
  activeCategories: new Set<EquipmentCategory>(),
  showAllCategories: true,
  hidePrototype: false,
  hideOneShot: false,
  hideUnavailable: true, // Default to hiding unavailable
  hideAmmoWithoutWeapon: false, // Default to showing all ammo
};

/**
 * Default pagination state
 */
const DEFAULT_PAGINATION: PaginationState = {
  currentPage: 1,
  pageSize: 25,
  totalItems: 0,
};

/**
 * Default sort state
 */
const DEFAULT_SORT: SortState = {
  column: 'name',
  direction: 'asc',
};

/** A filter change, which returns the list to its first page. */
const changeFilters = (
  state: EquipmentStoreState,
  change: Partial<EquipmentFilters>,
) => ({
  filters: { ...state.filters, ...change },
  pagination: { ...state.pagination, currentPage: 1 },
});

/**
 * Equipment store for managing equipment browser state
 */
const equipmentState: StateCreator<EquipmentStoreState> = (set, get) => ({
  // Initial state
  equipment: [],
  isLoading: false,
  error: null,
  unitContext: DEFAULT_UNIT_CONTEXT,
  filters: DEFAULT_FILTERS,
  pagination: DEFAULT_PAGINATION,
  sort: DEFAULT_SORT,

  // Data actions
  setEquipment: (equipment) =>
    set({
      equipment,
      pagination: {
        ...get().pagination,
        currentPage: 1,
        totalItems: equipment.length,
      },
    }),

  setLoading: (loading) => set({ isLoading: loading }),

  setError: (error) => set({ error }),

  // Unit context actions
  setUnitContext: (year, techBase, weaponIds = []) =>
    set((state) => {
      const previous = state.unitContext;
      if (
        previous.unitYear === year &&
        previous.unitTechBase === techBase &&
        previous.unitWeaponIds.length === weaponIds.length &&
        previous.unitWeaponIds.every((id, index) => id === weaponIds[index])
      )
        return state;
      return {
        unitContext: {
          unitYear: year,
          unitTechBase: techBase,
          unitWeaponIds: weaponIds,
        },
        pagination:
          previous.unitYear === year && previous.unitTechBase === techBase
            ? state.pagination
            : { ...state.pagination, currentPage: 1 },
      };
    }),

  // Filter actions
  setSearch: (search) => set((state) => changeFilters(state, { search })),

  setTechBaseFilter: (techBase) =>
    set((state) => changeFilters(state, { techBase })),

  selectCategory: (category, isMultiSelect) =>
    set((state) => {
      const activeCategories = updateEquipmentCategories(
        state.filters.activeCategories,
        category,
        isMultiSelect,
      );
      return changeFilters(state, {
        activeCategories,
        showAllCategories: activeCategories.size === 0,
      });
    }),

  showAllCategories: () =>
    set((state) =>
      changeFilters(state, {
        activeCategories: new Set<EquipmentCategory>(),
        showAllCategories: true,
      }),
    ),

  toggleHidePrototype: () =>
    set((state) =>
      changeFilters(state, { hidePrototype: !state.filters.hidePrototype }),
    ),

  toggleHideOneShot: () =>
    set((state) =>
      changeFilters(state, { hideOneShot: !state.filters.hideOneShot }),
    ),

  toggleHideUnavailable: () =>
    set((state) =>
      changeFilters(state, { hideUnavailable: !state.filters.hideUnavailable }),
    ),

  toggleHideAmmoWithoutWeapon: () =>
    set((state) =>
      changeFilters(state, {
        hideAmmoWithoutWeapon: !state.filters.hideAmmoWithoutWeapon,
      }),
    ),

  clearFilters: () =>
    set({
      filters: {
        ...DEFAULT_FILTERS,
        activeCategories: new Set<EquipmentCategory>(),
      },
      pagination: { ...get().pagination, currentPage: 1 },
    }),

  // Pagination actions
  setPage: (page) =>
    set((state) => ({
      pagination: { ...state.pagination, currentPage: page },
    })),

  setPageSize: (size) =>
    set((state) => ({
      pagination: { ...state.pagination, pageSize: size, currentPage: 1 },
    })),

  // Sort actions
  setSort: (column) =>
    set((state) => ({
      sort: {
        column,
        direction:
          state.sort.column === column && state.sort.direction === 'asc'
            ? 'desc'
            : 'asc',
      },
      pagination: { ...state.pagination, currentPage: 1 },
    })),

  // Computed - get filtered equipment
  getFilteredEquipment: (candidates) => {
    const { equipment, filters, sort, unitContext } = get();
    return filterEquipment(candidates ?? equipment, filters, unitContext, sort);
  },
});

export const useEquipmentStore = create(equipmentState);

// Editors keep their browsing state for the lifetime of their store, including
// across tab remounts. A reopened design gets a fresh store, even with the same ID.
// The inventory and its loading state always come from useEquipmentStore.
const editorViews = new WeakMap<object, StoreApi<EquipmentStoreState>>();

function equipmentView(owner: object): StoreApi<EquipmentStoreState> {
  const existing = editorViews.get(owner);
  if (existing) return existing;
  const view = createStore(equipmentState);
  editorViews.set(owner, view);
  return view;
}

export function useEquipmentSelector<T>(
  selector: (state: EquipmentStoreState) => T,
  owner?: object,
): T {
  return useStore(owner ? equipmentView(owner) : useEquipmentStore, selector);
}
