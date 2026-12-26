/**
 * Canonical Units Browser Page (Compendium Section)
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
  type SortColumn,
  type SortState,
} from '@/components/compendium/units/units.helpers';
import {
  UnitsFilters,
  type FilterState,
} from '@/components/compendium/units/UnitsFilters';
import { UnitsTable } from '@/components/compendium/units/UnitsTable';
import {
  EmptyState,
  Notice,
  PageError,
  PaginationButtons,
  Select,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { useAddressFilters } from '@/hooks/useAddressFilters';
import { unitListHref } from '@/pages-modules/units/unitListHref';
import { IUnitEntry } from '@/types/pages';
import { isUnitFamily, UNIT_FAMILIES } from '@/types/unit/UnitIndex';
import { battleValueInRange } from '@/utils/battleValueList';
import { loadJson, untilAnswered } from '@/utils/loadJson';
import { unitNameIncludes } from '@/utils/unit/composeUnitName';

/** A gun emplacement has no weight, class or Battle Value to show. */
const EMPLACEMENT_BLANKS: readonly SortColumn[] = [
  'tonnage',
  'weightClass',
  'bv',
];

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
  const numericFilters = numericFilterValues(filters);

  return units.filter(
    (unit) =>
      unitNameIncludes(unit, filters.search) &&
      unitMatchesSelectFilters(unit, filters) &&
      unitMatchesNumericFilters(unit, numericFilters),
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
      className="text-text-theme-secondary flex items-center justify-center gap-3 py-8 text-sm"
    >
      <AppIcon name="loader" className="text-accent animate-spin" />
      <p>Loading unit database...</p>
    </div>
  );
}

/** One catalog request; rejects with the message the page shows. */
async function fetchCatalog(
  url: string,
  signal: AbortSignal,
): Promise<IUnitEntry[]> {
  const { data } = await loadJson<{ data?: IUnitEntry[] }>(
    'The units could not be loaded',
    url,
    { signal },
  );
  return data ?? [];
}

export default function CanonicalUnitsListPage(): React.ReactElement {
  const router = useRouter();
  const family = router.query.family ?? 'battlemechs';
  const [loadedUnits, setLoadedUnits] = useState<IUnitEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Counts the requests; Try Again starts another one. */
  const [attempt, setAttempt] = useState(0);
  const [bvStatus, setBvStatus] = useState<BattleValueStatus>('pending');
  const [currentPage, setCurrentPage] = useState(1);
  const [filters, setFilters] = useAddressFilters(
    EMPTY_FILTERS,
    unitListHref(family),
  );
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
    let settled = false;
    let hasRows = false;
    const showRows = (rows: IUnitEntry[]) => {
      hasRows = true;
      setError(null);
      setLoadedUnits(rows);
    };
    const load = (url: string) =>
      untilAnswered(
        () => fetchCatalog(url, signal),
        (sentence) => {
          if (!hasRows) setError(sentence);
        },
        signal,
      );
    const index = load(
      `/api/catalog?${familyQuery ? `${familyQuery}&` : ''}includeBV=false`,
    ).catch(() => null);
    const full = load(`/api/catalog${familyQuery ? `?${familyQuery}` : ''}`);
    void index.then((rows) => {
      if (rows && !settled && !signal.aborted) showRows(rows);
    });
    full.then(
      (rows) => {
        if (signal.aborted) return;
        settled = true;
        showRows(rows);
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
  }, [family, router.isReady, attempt]);

  const loading = loadedUnits === null;
  const units = loadedUnits ?? EMPTY_UNITS;

  const hiddenColumns = useMemo<readonly SortColumn[]>(() => {
    const oneType = units.every((unit) => unit.unitType === units[0].unitType);
    return [
      ...(oneType ? (['unitType'] as const) : []),
      ...(family === 'gunemplacements' ? EMPLACEMENT_BLANKS : []),
    ];
  }, [units, family]);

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

  if (error) {
    return (
      <PageError
        title="Error Loading Units"
        message={error}
        backLink="/compendium"
        backLabel="Back to Compendium"
        onRetry={
          isUnitFamily(family) ? () => setAttempt(attempt + 1) : undefined
        }
      />
    );
  }

  return (
    <CompendiumLayout
      title="Unit Database"
      subtitle="Canonical units from all eras"
      breadcrumbs={[{ label: 'Units' }]}
      maxWidth="full"
    >
      <UnitsFilters
        filters={filters}
        onFilterChange={handleFilterChange}
        onClearFilters={clearFilters}
        showAdvancedFilters={showAdvancedFilters}
        onToggleAdvancedFilters={() =>
          setShowAdvancedFilters(!showAdvancedFilters)
        }
        counts={
          loading
            ? null
            : {
                displayed: displayedUnits.length,
                filtered: filteredUnits.length,
                total: units.length,
              }
        }
      >
        <Select
          aria-label="Unit Family"
          value={typeof family === 'string' ? family : ''}
          onChange={(event) =>
            void router.push(`/compendium/units?family=${event.target.value}`)
          }
          options={UNIT_FAMILIES.map((value) => ({
            value,
            label: UNIT_FAMILY_LABELS[value],
          }))}
        />
      </UnitsFilters>

      {!loading && bvStatus !== 'ready' && (
        <Notice
          tone={bvStatus === 'pending' ? 'info' : 'warning'}
          className="mb-3"
        >
          {bvStatus === 'pending'
            ? 'Battle Value is still loading. A Battle Value filter leaves out units until their value arrives.'
            : 'Battle Value could not be loaded. A Battle Value filter leaves these units out. Reload the page to try again.'}
        </Notice>
      )}

      {loading ? (
        <UnitsLoadingStatus />
      ) : units.length === 0 ? (
        <EmptyState title="No units are available in this family yet." />
      ) : (
        <UnitsTable
          units={displayedUnits}
          sort={sort}
          onSort={handleSort}
          bvPending={bvStatus === 'pending'}
          hiddenColumns={hiddenColumns}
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
