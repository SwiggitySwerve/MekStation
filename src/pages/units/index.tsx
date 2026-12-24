import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ViewMode } from '@/components/ui';
import type {
  FilterState,
  UnitEntry,
  UnitSelection,
} from '@/pages-modules/units/list.types';

import {
  Button,
  buttonClasses,
  EmptyState,
  PageError,
  PageLayout,
  LoadingState,
  PaginationButtons,
} from '@/components/ui';
import { UnitFolderBar } from '@/components/units/folders/UnitFolderBar';
import {
  UNIT_IMPORTED_EVENT,
  UnitImportDialog,
} from '@/components/units/UnitImportDialog';
import { UnitSelectionBar } from '@/components/units/UnitSelectionBar';
import { ITEMS_PER_PAGE } from '@/pages-modules/units/list.constants';
import { filterUnits } from '@/pages-modules/units/list.filter';
import {
  FilterPanel,
  FilterToolbar,
} from '@/pages-modules/units/list.filterControls';
import {
  UnitCardListView,
  UnitGridView,
  UnitTableView,
} from '@/pages-modules/units/list.views';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';

const EMPTY_FILTERS: FilterState = {
  search: '',
  unitType: '',
  techBase: '',
  rulesLevel: '',
  weightClass: '',
};

interface UnitResultsProps {
  readonly selection: UnitSelection;
  readonly units: UnitEntry[];
  /** The open folder, or the unfiled view, holds no design. */
  readonly folderEmpty: boolean;
  readonly displayedUnits: UnitEntry[];
  readonly viewMode: ViewMode;
  readonly onClearFilters: () => void;
}

const NO_SELECTION: ReadonlySet<string> = new Set();

const VIEWS = {
  grid: UnitGridView,
  list: UnitCardListView,
  table: UnitTableView,
};

function UnitResults({
  selection,
  units,
  folderEmpty,
  displayedUnits,
  viewMode,
  onClearFilters,
}: UnitResultsProps): React.ReactElement {
  if (units.length === 0) {
    return (
      <EmptyState
        title="No units yet"
        message="Create a unit in the customizer or import a unit file."
      />
    );
  }

  if (folderEmpty) {
    return (
      <EmptyState
        title="No designs here"
        message="Choose All Designs to see everything. Select designs there to add them to a folder."
      />
    );
  }

  if (displayedUnits.length === 0) {
    return (
      <EmptyState
        title="No units found"
        message="Try adjusting your filters or search terms."
        action={
          <Button variant="secondary" onClick={onClearFilters}>
            Clear Filters
          </Button>
        }
      />
    );
  }

  const View = VIEWS[viewMode];
  return <View units={displayedUnits} selection={selection} />;
}

export default function CustomUnitsListPage(): React.ReactElement {
  const [importOpen, setImportOpen] = useState(false);
  const [units, setUnits] = useState<UnitEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [selectedIds, setSelectedIds] = useState(NO_SELECTION);
  /** The designs of the chosen folder view; null shows all of them. */
  const [folderIds, setFolderIds] = useState<ReadonlySet<string> | null>(null);

  const activeFilterCount = [
    filters.unitType,
    filters.techBase,
    filters.rulesLevel,
    filters.weightClass,
  ].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  useEffect(() => {
    async function fetchUnits() {
      try {
        const response = await fetch('/api/units/custom');
        const data = (await response.json()) as {
          units?: UnitEntry[];
          error?: string;
        };

        if (data.units) {
          setUnits(data.units);
        } else {
          setError(data.error || 'Failed to load units');
        }
      } catch {
        setError('Failed to connect to server');
      } finally {
        setLoading(false);
      }
    }

    fetchUnits();
  }, []);

  const refreshUnits = useCallback(() => {
    void customUnitApiService
      .list()
      .then((entries) => setUnits([...entries]))
      .catch(() =>
        setError(
          'Unit imported, but the library could not refresh. Reload to retry.',
        ),
      );
  }, []);
  useEffect(() => {
    window.addEventListener(UNIT_IMPORTED_EVENT, refreshUnits);
    return () => window.removeEventListener(UNIT_IMPORTED_EVENT, refreshUnits);
  }, [refreshUnits]);

  const folderUnits = useMemo(
    () => (folderIds ? units.filter((unit) => folderIds.has(unit.id)) : units),
    [units, folderIds],
  );
  const filteredUnits = useMemo(
    () => filterUnits(folderUnits, filters),
    [folderUnits, filters],
  );
  useEffect(() => {
    setCurrentPage(1);
  }, [folderUnits, filters]);

  const totalPages = Math.ceil(filteredUnits.length / ITEMS_PER_PAGE);
  const displayedUnits = filteredUnits.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );

  const handleFilterChange = <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const clearFilters = () => setFilters(EMPTY_FILTERS);

  if (loading) {
    return <LoadingState fullPage message="Loading your units..." />;
  }

  if (error) {
    return <PageError title="Error Loading Units" message={error} />;
  }

  return (
    <PageLayout
      title="My Units"
      subtitle={
        filteredUnits.length < folderUnits.length
          ? `${filteredUnits.length} of ${folderUnits.length} designs match.`
          : 'Open a design to check or edit it.'
      }
      maxWidth="wide"
      headerContent={
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setImportOpen(true)}>Import Unit</Button>
          <Link
            prefetch={false}
            href="/customizer"
            className={buttonClasses('primary')}
          >
            Create Unit
          </Link>
        </div>
      }
    >
      <FilterToolbar
        viewMode={viewMode}
        filters={filters}
        showFilters={showFilters}
        hasActiveFilters={hasActiveFilters}
        activeFilterCount={activeFilterCount}
        onViewModeChange={setViewMode}
        onFilterChange={handleFilterChange}
        onToggleFilters={() => setShowFilters(!showFilters)}
      />
      {importOpen && (
        <UnitImportDialog
          onClose={() => setImportOpen(false)}
          onImported={refreshUnits}
        />
      )}

      {showFilters && (
        <FilterPanel
          filters={filters}
          hasActiveFilters={hasActiveFilters}
          onFilterChange={handleFilterChange}
          onClearFilters={clearFilters}
        />
      )}

      {units.length > 0 && (
        <UnitFolderBar
          unitIds={units.map((unit) => unit.id)}
          selectedIds={selectedIds}
          onFilterChange={setFolderIds}
        />
      )}

      <UnitSelectionBar
        units={units}
        matching={filteredUnits}
        selectedIds={selectedIds}
        onChange={setSelectedIds}
      />

      <UnitResults
        selection={{ selectedIds, onChange: setSelectedIds }}
        units={units}
        folderEmpty={folderUnits.length === 0}
        displayedUnits={displayedUnits}
        viewMode={viewMode}
        onClearFilters={clearFilters}
      />

      {totalPages > 1 && (
        <div className="mt-4">
          <PaginationButtons
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </div>
      )}
    </PageLayout>
  );
}
