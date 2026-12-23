/**
 * Canonical Units Browser Page (Compendium Section)
 * @spec openspec/specs/compendium-browser/spec.md (Unit Browser Filtering)
 * Browse and search the canonical unit database with filtering and sorting.
 */
import { useRouter } from 'next/router';
import { useEffect, useState, useMemo } from 'react';

import { CompendiumLayout } from '@/components/compendium';
import {
  ITEMS_PER_PAGE,
  UNIT_FAMILY_LABELS,
} from '@/components/compendium/units/units.constants';
import {
  sortUnits,
  unitMatchesSelectFilters,
  type SortState,
} from '@/components/compendium/units/units.helpers';
import {
  UnitsFilters,
  type FilterState,
} from '@/components/compendium/units/UnitsFilters';
import { UnitsTable } from '@/components/compendium/units/UnitsTable';
import { PageError, PaginationButtons } from '@/components/ui';
import { IUnitEntry } from '@/types/pages';
import { isUnitFamily, UNIT_FAMILIES } from '@/types/unit/UnitIndex';
import { battleValueInRange } from '@/utils/battleValueList';

const EMPTY_FILTERS: FilterState = {
  search: '',
  techBase: '',
  weightClass: '',
  rulesLevel: '',
  yearMin: '',
  yearMax: '',
  tonnageMin: '',
  tonnageMax: '',
  bvMin: '',
  bvMax: '',
};

function parseNumericFilter(value: string): number | null {
  if (!value) return null;
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

interface NumericFilterValues {
  readonly minYear: number | null;
  readonly maxYear: number | null;
  readonly minTon: number | null;
  readonly maxTon: number | null;
  readonly minBV: number | null;
  readonly maxBV: number | null;
}

function numericFilterValues(filters: FilterState): NumericFilterValues {
  return {
    minYear: parseNumericFilter(filters.yearMin),
    maxYear: parseNumericFilter(filters.yearMax),
    minTon: parseNumericFilter(filters.tonnageMin),
    maxTon: parseNumericFilter(filters.tonnageMax),
    minBV: parseNumericFilter(filters.bvMin),
    maxBV: parseNumericFilter(filters.bvMax),
  };
}

function unitMatchesSearch(unit: IUnitEntry, searchLower: string): boolean {
  return (
    !searchLower ||
    unit.name.toLowerCase().includes(searchLower) ||
    unit.chassis.toLowerCase().includes(searchLower) ||
    unit.variant.toLowerCase().includes(searchLower)
  );
}

function unitMatchesNumericFilters(
  unit: IUnitEntry,
  values: NumericFilterValues,
): boolean {
  if (values.minYear !== null && (unit.year ?? 0) < values.minYear) {
    return false;
  }
  if (values.maxYear !== null && (unit.year ?? 9999) > values.maxYear) {
    return false;
  }
  if (values.minTon !== null && unit.tonnage < values.minTon) return false;
  if (values.maxTon !== null && unit.tonnage > values.maxTon) return false;
  return battleValueInRange(unit.bv, values.minBV, values.maxBV);
}

function filterUnits(
  units: readonly IUnitEntry[],
  filters: FilterState,
): IUnitEntry[] {
  const searchLower = filters.search.toLowerCase();
  const numericFilters = numericFilterValues(filters);

  return units.filter(
    (unit) =>
      unitMatchesSearch(unit, searchLower) &&
      unitMatchesSelectFilters(unit, filters) &&
      unitMatchesNumericFilters(unit, numericFilters),
  );
}

function hasAdvancedFilterValues(filters: FilterState): boolean {
  return Boolean(
    filters.yearMin ||
    filters.yearMax ||
    filters.tonnageMin ||
    filters.tonnageMax ||
    filters.bvMin ||
    filters.bvMax,
  );
}

function nextSortState(
  sort: SortState,
  column: SortState['column'],
): SortState {
  return {
    column,
    direction:
      sort.column === column && sort.direction === 'asc' ? 'desc' : 'asc',
  };
}

type BattleValueStatus = 'pending' | 'ready' | 'failed';

const EMPTY_UNITS: readonly IUnitEntry[] = [];

/** Results-region placeholder shown while the catalog request is in flight. */
function UnitsLoadingStatus(): React.ReactElement {
  return (
    <div
      role="status"
      aria-label="Loading unit database"
      className="flex flex-col items-center justify-center py-16"
    >
      <div
        aria-hidden="true"
        className="border-accent mb-4 h-10 w-10 animate-spin rounded-full border-4 border-t-transparent"
      />
      <p className="text-text-theme-secondary text-sm">
        Loading unit database...
      </p>
    </div>
  );
}

/** One catalog request; rejects with the message the page shows. */
async function fetchCatalog(
  url: string,
  signal: AbortSignal,
): Promise<IUnitEntry[]> {
  let data: { success: boolean; data?: IUnitEntry[]; error?: string };
  try {
    const response = await fetch(url, { signal });
    data = (await response.json()) as typeof data;
  } catch {
    throw new Error('Failed to connect to server');
  }
  if (!data.success) throw new Error(data.error || 'Failed to load units');
  return data.data || [];
}

export default function CanonicalUnitsListPage(): React.ReactElement {
  const router = useRouter();
  const family = router.query.family ?? 'battlemechs';
  const [loadedUnits, setLoadedUnits] = useState<IUnitEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bvStatus, setBvStatus] = useState<BattleValueStatus>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [sort, setSort] = useState<SortState>({
    column: 'chassis',
    direction: 'asc',
  });

  // Fetch units on mount
  useEffect(() => {
    if (!router.isReady) return;
    if (!isUnitFamily(family)) {
      setError('Invalid unit family');
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setLoadedUnits(null);
    setError(null);
    setBvStatus('pending');
    setCurrentPage(1);

    // The index answers first, so matches show while the server is still
    // calculating Battle Value for the full catalog.
    const familyQuery = family === 'battlemechs' ? '' : `family=${family}`;
    const index = fetchCatalog(
      `/api/catalog?${familyQuery ? `${familyQuery}&` : ''}includeBV=false`,
      signal,
    ).catch(() => null);
    const full = fetchCatalog(
      `/api/catalog${familyQuery ? `?${familyQuery}` : ''}`,
      signal,
    );
    let settled = false;
    void index.then((rows) => {
      if (rows && !settled && !signal.aborted) setLoadedUnits(rows);
    });
    full.then(
      (rows) => {
        if (signal.aborted) return;
        settled = true;
        setLoadedUnits(rows);
        setBvStatus('ready');
      },
      async (reason: Error) => {
        const rows = await index;
        if (signal.aborted) return;
        if (!rows) return setError(reason.message);
        setBvStatus('failed');
      },
    );
    return () => controller.abort();
  }, [family, router.isReady]);

  const loading = loadedUnits === null;
  const units = loadedUnits ?? EMPTY_UNITS;

  const filteredUnits = useMemo(
    () => filterUnits(units, filters),
    [units, filters],
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [filters]);

  const sortedUnits = useMemo(
    () => sortUnits(filteredUnits, sort),
    [filteredUnits, sort],
  );

  const handleSort = (column: SortState['column']) => {
    setSort((prev) => nextSortState(prev, column));
    setCurrentPage(1);
  };

  // Pagination
  const totalPages = Math.ceil(sortedUnits.length / ITEMS_PER_PAGE);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const displayedUnits = sortedUnits.slice(
    startIndex,
    startIndex + ITEMS_PER_PAGE,
  );

  const handleFilterChange = (key: keyof FilterState, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
  };

  // Check if any advanced filters are active
  const hasAdvancedFilters = hasAdvancedFilterValues(filters);

  if (error) {
    return (
      <PageError
        title="Error Loading Units"
        message={error}
        backLink="/compendium"
        backLabel="Back to Compendium"
      />
    );
  }

  return (
    <CompendiumLayout
      title="Unit Database"
      subtitle={
        loading
          ? 'Browse canonical units from all eras'
          : `Browse ${units.length.toLocaleString()} canonical units from all eras`
      }
      breadcrumbs={[{ label: 'Units' }]}
      maxWidth="full"
    >
      <label className="mb-4 block text-sm">
        Unit Family
        <select
          aria-label="Unit Family"
          value={typeof family === 'string' ? family : ''}
          onChange={(event) =>
            void router.push(`/compendium/units?family=${event.target.value}`)
          }
          className="bg-surface-base border-border-theme ml-3 rounded border p-2"
        >
          {UNIT_FAMILIES.map((value) => (
            <option key={value} value={value}>
              {UNIT_FAMILY_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      <UnitsFilters
        filters={filters}
        onFilterChange={handleFilterChange}
        onClearFilters={clearFilters}
        showAdvancedFilters={showAdvancedFilters}
        onToggleAdvancedFilters={() =>
          setShowAdvancedFilters(!showAdvancedFilters)
        }
        hasAdvancedFilters={hasAdvancedFilters}
        counts={
          loading
            ? null
            : {
                displayed: displayedUnits.length,
                filtered: filteredUnits.length,
                total: units.length,
              }
        }
      />

      {!loading && bvStatus !== 'ready' && (
        <p aria-live="polite" className="mb-3 text-sm text-amber-400">
          {bvStatus === 'pending'
            ? 'Battle Value is still loading. A Battle Value filter leaves out units until their value arrives.'
            : 'Battle Value could not be loaded. A Battle Value filter leaves these units out. Reload the page to try again.'}
        </p>
      )}

      {loading ? (
        <UnitsLoadingStatus />
      ) : units.length === 0 ? (
        <p className="text-text-theme-secondary text-sm">
          No units are available in this family yet.
        </p>
      ) : (
        <UnitsTable
          units={displayedUnits}
          sort={sort}
          onSort={handleSort}
          bvPending={bvStatus === 'pending'}
        />
      )}

      {!loading && totalPages > 1 && (
        <div className="mt-6 flex justify-center">
          <PaginationButtons
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </div>
      )}
    </CompendiumLayout>
  );
}
