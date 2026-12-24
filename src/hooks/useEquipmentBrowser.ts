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
 */

import { useEffect, useMemo, useCallback, useContext, useRef } from 'react';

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
  readonly viewOwner?: object;
  // Data
  readonly equipment: readonly IEquipmentItem[];
  /** Everything this editor offers, before the filters. */
  readonly candidates: readonly IEquipmentItem[];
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

export interface EquipmentBrowserOptions {
  /** Family editors without a BattleMech or vehicle context supply their store. */
  readonly viewOwner?: object;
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

  const unit = useContext(UnitStoreContext);
  const vehicle = useContext(VehicleStoreContext);
  const source = unit ?? vehicle;
  const viewOwner = source ?? options.viewOwner;
  const { equipment, isLoading, error, setEquipment, setLoading, setError } =
    useEquipmentSelector((state) => state);
  const {
    filters,
    unitContext,
    pagination,
    sort,
    setUnitContext,
    setSearch,
    setTechBaseFilter,
    setCategoryFilter,
    selectCategory,
    showAllCategories,
    toggleHidePrototype,
    toggleHideOneShot,
    toggleHideUnavailable,
    toggleHideAmmoWithoutWeapon,
    clearFilters,
    setPage,
    setPageSize,
    setSort,
    getFilteredEquipment,
  } = useEquipmentSelector((state) => state, viewOwner);

  // Sync directly from the editor. A transient empty context on remount would
  // discard the saved page before the real year and tech base arrive.
  useEffect(() => {
    if (!source) {
      setUnitContext(null, null, []);
      return;
    }
    const sync = () => {
      const state = source.getState();
      const weaponIds = state.equipment
        .filter((eq) =>
          'category' in eq
            ? isWeaponCategory(eq.category)
            : equipment.some(
                (item) =>
                  item.id === eq.equipmentId && isWeaponCategory(item.category),
              ),
        )
        .map((eq) => eq.equipmentId);
      setUnitContext(state.year, state.techBase, weaponIds);
    };
    sync();
    return source.subscribe((state, previous) => {
      if (
        state.year !== previous.year ||
        state.techBase !== previous.techBase ||
        state.equipment !== previous.equipment
      )
        sync();
    });
  }, [source, equipment, setUnitContext]);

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
      const loadResult = lookup.getLoadResult();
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

  const previousView = useRef({ viewOwner, unitType });
  useEffect(() => {
    const previous = previousView.current;
    if (previous.viewOwner === viewOwner && previous.unitType !== unitType) {
      setPage(1);
    }
    previousView.current = { viewOwner, unitType };
  }, [viewOwner, unitType, setPage]);

  // Read the same subscribed context that the store's filter computation uses.
  const filteredEquipment = useMemo(
    () => getFilteredEquipment(candidates),
    // The stable store getter reads these subscribed values internally.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [getFilteredEquipment, equipment, filters, sort, unitContext, candidates],
  );
  const { pageSize } = pagination;
  const totalPages = Math.ceil(filteredEquipment.length / pageSize);
  const currentPage = Math.min(pagination.currentPage, Math.max(1, totalPages));
  const paginatedEquipment = useMemo(
    () =>
      filteredEquipment.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize,
      ),
    [filteredEquipment, currentPage, pageSize],
  );
  useEffect(() => {
    if (
      !isLoading &&
      !error &&
      equipment.length &&
      currentPage !== pagination.currentPage
    ) {
      setPage(currentPage);
    }
  }, [
    currentPage,
    pagination.currentPage,
    equipment,
    isLoading,
    error,
    setPage,
  ]);

  // Pagination helpers
  const goToFirstPage = useCallback(() => setPage(1), [setPage]);
  const goToLastPage = useCallback(
    () => setPage(Math.max(1, totalPages)),
    [setPage, totalPages],
  );
  const goToPreviousPage = useCallback(
    () => setPage(Math.max(1, currentPage - 1)),
    [setPage, currentPage],
  );
  const goToNextPage = useCallback(
    () => setPage(Math.min(Math.max(1, totalPages), currentPage + 1)),
    [setPage, currentPage, totalPages],
  );

  return {
    // Data
    equipment,
    candidates,
    filteredEquipment,
    paginatedEquipment,
    isLoading,
    error,

    // Unit context
    viewOwner,
    unitYear: unitContext.unitYear,
    unitTechBase: unitContext.unitTechBase,

    // Pagination
    currentPage,
    pageSize,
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
