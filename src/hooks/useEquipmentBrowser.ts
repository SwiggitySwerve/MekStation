/**
 * useEquipmentBrowser Hook
 *
 * Provides equipment browsing functionality with filtering,
 * sorting, and pagination.
 *
 * Automatically syncs with the active unit's year and tech base
 * for availability filtering.
 *
 * Uses JSON-based equipment loading with fallback to hardcoded constants.
 *
 * @spec openspec/specs/equipment-browser/spec.md
 */

import { useEffect, useMemo, useCallback, useContext, useState } from 'react';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { useEquipmentSelector, SortColumn } from '@/stores/useEquipmentStore';
import { UnitStoreContext } from '@/stores/useUnitStore';
import { VehicleStoreContext } from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';

/**
 * Equipment browser state and actions
 */
export interface EquipmentBrowserState {
  // Data
  readonly equipment: readonly IEquipmentItem[];
  readonly filteredEquipment: readonly IEquipmentItem[];
  readonly paginatedEquipment: readonly IEquipmentItem[];
  readonly isLoading: boolean;
  readonly error: string | null;

  // Unit context
  readonly unitYear: number | null;
  readonly unitTechBase: TechBase | null;

  // Pagination
  readonly currentPage: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly totalItems: number;

  // Filters
  readonly search: string;
  readonly techBaseFilter: TechBase | null;
  readonly categoryFilter: EquipmentCategory | null;
  readonly activeCategories: Set<EquipmentCategory>;
  readonly showAllCategories: boolean;
  readonly hidePrototype: boolean;
  readonly hideOneShot: boolean;
  readonly hideUnavailable: boolean;
  readonly hideAmmoWithoutWeapon: boolean;

  // Sort
  readonly sortColumn: SortColumn;
  readonly sortDirection: 'asc' | 'desc';

  // Filter actions
  readonly setSearch: (search: string) => void;
  readonly setTechBaseFilter: (techBase: TechBase | null) => void;
  readonly setCategoryFilter: (category: EquipmentCategory | null) => void;
  /** Select category - exclusive by default, multi-select with Ctrl+click */
  readonly selectCategory: (
    category: EquipmentCategory,
    isMultiSelect: boolean,
  ) => void;
  readonly showAll: () => void;
  readonly toggleHidePrototype: () => void;
  readonly toggleHideOneShot: () => void;
  readonly toggleHideUnavailable: () => void;
  readonly toggleHideAmmoWithoutWeapon: () => void;
  readonly clearFilters: () => void;

  // Pagination actions
  readonly setPage: (page: number) => void;
  readonly setPageSize: (size: number) => void;
  readonly goToFirstPage: () => void;
  readonly goToLastPage: () => void;
  readonly goToPreviousPage: () => void;
  readonly goToNextPage: () => void;

  // Sort actions
  readonly setSort: (column: SortColumn) => void;

  // Utility
  readonly refresh: () => void;
}

/**
 * Hook to safely get unit store values if within a unit context
 *
 * INTENTIONAL DESIGN: This hook does NOT throw when used outside a provider context.
 * The equipment browser can function standalone (for browsing equipment) or within
 * a unit context (for availability filtering based on year/tech base).
 *
 * Supports both BattleMech (UnitStoreContext) and Vehicle (VehicleStoreContext).
 * Uses subscription pattern to avoid conditional hook calls.
 *
 * Returns null values when no context is available - this is expected behavior.
 */
function useUnitContextValues(catalog: readonly IEquipmentItem[]): {
  year: number | null;
  techBase: TechBase | null;
  weaponIds: readonly string[];
} {
  const unitStore = useContext(UnitStoreContext);
  const vehicleStore = useContext(VehicleStoreContext);
  const [values, setValues] = useState<{
    year: number | null;
    techBase: TechBase | null;
    weaponIds: readonly string[];
  }>({
    year: null,
    techBase: null,
    weaponIds: [],
  });

  useEffect(() => {
    const source = unitStore ?? vehicleStore;
    if (!source) {
      setValues({ year: null, techBase: null, weaponIds: [] });
      return;
    }
    const project = () => {
      const state = source.getState();
      return {
        year: state.year,
        techBase: state.techBase,
        weaponIds: state.equipment
          .filter((eq) =>
            'category' in eq
              ? isWeaponCategory(eq.category)
              : catalog.some(
                  (item) =>
                    item.id === eq.equipmentId &&
                    isWeaponCategory(item.category),
                ),
          )
          .map((eq) => eq.equipmentId),
      };
    };
    let previous = source.getState();
    setValues(project());
    return source.subscribe(() => {
      const state = source.getState();
      if (
        state.year === previous.year &&
        state.techBase === previous.techBase &&
        state.equipment === previous.equipment
      )
        return;
      previous = state;
      setValues(project());
    });
  }, [unitStore, vehicleStore, catalog]);

  return values;
}

export interface EquipmentBrowserOptions {
  readonly unitType?: UnitType;
  /**
   * Restricts the catalog before paging and totals, for editors whose unit
   * family accepts only part of it. Pass a stable function (module level or
   * memoized); callers that pass none see the whole catalog.
   */
  readonly catalogFilter?: (item: IEquipmentItem) => boolean;
}

/**
 * Hook for equipment browser functionality
 */
export function useEquipmentBrowser(
  options: EquipmentBrowserOptions = {},
): EquipmentBrowserState {
  const { catalogFilter, unitType } = options;
  const equipment = useEquipmentSelector((state) => state.equipment);
  const isLoading = useEquipmentSelector((state) => state.isLoading);
  const error = useEquipmentSelector((state) => state.error);
  const filters = useEquipmentSelector((state) => state.filters);
  const unitContext = useEquipmentSelector((state) => state.unitContext);
  const pagination = useEquipmentSelector((state) => state.pagination);
  const sort = useEquipmentSelector((state) => state.sort);
  const setEquipment = useEquipmentSelector((state) => state.setEquipment);
  const setLoading = useEquipmentSelector((state) => state.setLoading);
  const setError = useEquipmentSelector((state) => state.setError);
  const setUnitContext = useEquipmentSelector((state) => state.setUnitContext);
  const setSearch = useEquipmentSelector((state) => state.setSearch);
  const setTechBaseFilter = useEquipmentSelector(
    (state) => state.setTechBaseFilter,
  );
  const setCategoryFilter = useEquipmentSelector(
    (state) => state.setCategoryFilter,
  );
  const selectCategory = useEquipmentSelector((state) => state.selectCategory);
  const showAllCategories = useEquipmentSelector(
    (state) => state.showAllCategories,
  );
  const toggleHidePrototype = useEquipmentSelector(
    (state) => state.toggleHidePrototype,
  );
  const toggleHideOneShot = useEquipmentSelector(
    (state) => state.toggleHideOneShot,
  );
  const toggleHideUnavailable = useEquipmentSelector(
    (state) => state.toggleHideUnavailable,
  );
  const toggleHideAmmoWithoutWeapon = useEquipmentSelector(
    (state) => state.toggleHideAmmoWithoutWeapon,
  );
  const clearFilters = useEquipmentSelector((state) => state.clearFilters);
  const setPage = useEquipmentSelector((state) => state.setPage);
  const setPageSize = useEquipmentSelector((state) => state.setPageSize);
  const setSort = useEquipmentSelector((state) => state.setSort);
  const getFilteredEquipment = useEquipmentSelector(
    (state) => state.getFilteredEquipment,
  );

  // Get unit year, tech base, and weapon IDs from unit store context (if available)
  const {
    year: unitYear,
    techBase: unitTechBase,
    weaponIds: unitWeaponIds,
  } = useUnitContextValues(equipment);

  // Sync unit context with equipment store when unit changes
  useEffect(() => {
    setUnitContext(unitYear, unitTechBase, unitWeaponIds);
  }, [unitYear, unitTechBase, unitWeaponIds, setUnitContext]);

  // Load equipment on mount
  useEffect(() => {
    if (equipment.length === 0 && !isLoading) {
      loadEquipment();
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadEquipment = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const lookup = getEquipmentLookupService();
      await lookup.initialize();
      const loadResult = lookup.getLoadResult?.();
      if (loadResult && !loadResult.success) {
        setEquipment([]);
        setError(loadResult.errors[0] || "Can't load equipment catalog data");
        return;
      }
      const items = lookup.getAllEquipment();
      setEquipment(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load equipment');
    } finally {
      setLoading(false);
    }
  }, [setEquipment, setLoading, setError]);

  // The shared store keeps the legacy inventory for standalone consumers. Family
  // candidates stay local, including explicitly admitted lookup-only misc.
  const candidates = useMemo(() => {
    const items =
      unitType === undefined
        ? equipment
        : getEquipmentLookupService().getBrowserEquipment(unitType);
    return catalogFilter ? items.filter(catalogFilter) : items;
  }, [equipment, unitType, catalogFilter]);

  useEffect(() => {
    if (unitType !== undefined) setPage(1);
  }, [unitType, setPage]);

  // Read the same subscribed context that the store's filter computation uses.
  const filteredEquipment = useMemo(
    () => getFilteredEquipment(candidates),
    // The stable store getter reads these subscribed values internally.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [getFilteredEquipment, equipment, filters, sort, unitContext, candidates],
  );
  const paginatedEquipment = useMemo(
    () =>
      filteredEquipment.slice(
        (pagination.currentPage - 1) * pagination.pageSize,
        pagination.currentPage * pagination.pageSize,
      ),
    [filteredEquipment, pagination.currentPage, pagination.pageSize],
  );

  // Total pages calculation
  const totalPages = useMemo(
    () => Math.ceil(filteredEquipment.length / pagination.pageSize),
    [filteredEquipment.length, pagination.pageSize],
  );

  // Pagination helpers
  const goToFirstPage = useCallback(() => setPage(1), [setPage]);
  const goToLastPage = useCallback(
    () => setPage(Math.max(1, totalPages)),
    [setPage, totalPages],
  );
  const goToPreviousPage = useCallback(
    () => setPage(Math.max(1, pagination.currentPage - 1)),
    [setPage, pagination.currentPage],
  );
  const goToNextPage = useCallback(
    () =>
      setPage(Math.min(Math.max(1, totalPages), pagination.currentPage + 1)),
    [setPage, pagination.currentPage, totalPages],
  );

  return {
    // Data
    equipment,
    filteredEquipment,
    paginatedEquipment,
    isLoading,
    error,

    // Unit context
    unitYear,
    unitTechBase,

    // Pagination
    currentPage: pagination.currentPage,
    pageSize: pagination.pageSize,
    totalPages,
    totalItems: filteredEquipment.length,

    // Filters
    search: filters.search,
    techBaseFilter: filters.techBase,
    categoryFilter: filters.category,
    activeCategories: filters.activeCategories,
    showAllCategories: filters.showAllCategories,
    hidePrototype: filters.hidePrototype,
    hideOneShot: filters.hideOneShot,
    hideUnavailable: filters.hideUnavailable,
    hideAmmoWithoutWeapon: filters.hideAmmoWithoutWeapon,

    // Sort
    sortColumn: sort.column,
    sortDirection: sort.direction,

    // Filter actions
    setSearch,
    setTechBaseFilter,
    setCategoryFilter,
    selectCategory,
    showAll: showAllCategories,
    toggleHidePrototype,
    toggleHideOneShot,
    toggleHideUnavailable,
    toggleHideAmmoWithoutWeapon,
    clearFilters,

    // Pagination actions
    setPage,
    setPageSize,
    goToFirstPage,
    goToLastPage,
    goToPreviousPage,
    goToNextPage,

    // Sort actions
    setSort,

    // Utility
    refresh: loadEquipment,
  };
}
