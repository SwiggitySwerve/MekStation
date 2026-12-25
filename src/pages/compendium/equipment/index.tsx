/**
 * Equipment Browser Page (Compendium Section)
 * Browse and search the equipment catalog with filtering and multiple view modes.
 * Inspired by COMP/CON's efficient, compact UI layout.
 *
 * Uses centralized colors from @/utils/colors/equipmentColors.ts
 */
import { useEffect, useState, useCallback } from 'react';

import type { ViewMode } from '@/components/ui';

import { CompendiumLayout } from '@/components/compendium';
import { ITEMS_PER_PAGE } from '@/components/compendium/equipment/equipment.constants';
import { EquipmentFilters } from '@/components/compendium/equipment/EquipmentFilters';
import {
  EquipmentGridView,
  EquipmentListView,
  EquipmentTableView,
  type EquipmentEntry,
} from '@/components/compendium/equipment/EquipmentViews';
import { FiltersButton } from '@/components/shared/FiltersButton';
import {
  LoadingState,
  PageError,
  Button,
  PaginationButtons,
  SearchField,
  EmptyState,
  ViewModeToggle,
} from '@/components/ui';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { isOfTechBase } from '@/utils/equipment/equipmentTechSide';
import { plural } from '@/utils/formatting/plural';

interface FilterState {
  search: string;
  category: EquipmentCategory | '';
  techBase: TechBase | '';
  rulesLevel: RulesLevel | '';
}

const EMPTY_FILTERS: FilterState = {
  search: '',
  category: '',
  techBase: '',
  rulesLevel: '',
};

function filterEquipment(
  equipment: readonly EquipmentEntry[],
  filters: FilterState,
): EquipmentEntry[] {
  const searchLower = filters.search.toLowerCase();

  return equipment.filter((eq) => {
    if (
      searchLower &&
      !eq.name.toLowerCase().includes(searchLower) &&
      !eq.id.toLowerCase().includes(searchLower)
    ) {
      return false;
    }
    if (filters.category && eq.category !== filters.category) return false;
    if (
      filters.techBase &&
      !(
        eq.techBase &&
        isOfTechBase({ ...eq, techBase: eq.techBase }, filters.techBase)
      )
    ) {
      return false;
    }
    if (filters.rulesLevel && eq.rulesLevel !== filters.rulesLevel) {
      return false;
    }
    return true;
  });
}

function countActiveFilters(filters: FilterState): number {
  return [filters.category, filters.techBase, filters.rulesLevel].filter(
    Boolean,
  ).length;
}

function EquipmentHeaderActions({
  viewMode,
  onViewModeChange,
  filters,
  onFilterChange,
  showFilters,
  onToggleFilters,
  activeFilterCount,
}: {
  readonly viewMode: ViewMode;
  readonly onViewModeChange: (mode: ViewMode) => void;
  readonly filters: FilterState;
  readonly onFilterChange: <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => void;
  readonly showFilters: boolean;
  readonly onToggleFilters: () => void;
  readonly activeFilterCount: number;
}): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ViewModeToggle mode={viewMode} onChange={onViewModeChange} />

      {/* On a phone the search box takes its own line under the buttons. */}
      <div className="order-last w-full sm:order-none sm:w-64">
        <SearchField
          label="Search equipment"
          value={filters.search}
          onChange={(value) => onFilterChange('search', value)}
        />
      </div>

      <FiltersButton
        open={showFilters}
        count={activeFilterCount}
        onToggle={onToggleFilters}
      />
    </div>
  );
}

function EquipmentResults({
  displayedEquipment,
  viewMode,
  onClearFilters,
}: {
  readonly displayedEquipment: EquipmentEntry[];
  readonly viewMode: ViewMode;
  readonly onClearFilters: () => void;
}): React.ReactElement {
  if (displayedEquipment.length === 0) {
    return (
      <EmptyState
        title="No equipment found"
        action={
          <Button variant="secondary" onClick={onClearFilters}>
            Clear Filters
          </Button>
        }
      />
    );
  }

  if (viewMode === 'grid') {
    return <EquipmentGridView equipment={displayedEquipment} />;
  }

  if (viewMode === 'list') {
    return <EquipmentListView equipment={displayedEquipment} />;
  }

  return <EquipmentTableView equipment={displayedEquipment} />;
}

export default function EquipmentListPage(): React.ReactElement {
  const [equipment, setEquipment] = useState<EquipmentEntry[]>([]);
  const [filteredEquipment, setFilteredEquipment] = useState<EquipmentEntry[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);

  const activeFilterCount = countActiveFilters(filters);
  const hasActiveFilters = activeFilterCount > 0;

  // Fetch equipment on mount
  useEffect(() => {
    async function fetchEquipment() {
      try {
        const response = await fetch('/api/equipment/catalog');
        const data = (await response.json()) as {
          success: boolean;
          data?: EquipmentEntry[];
          error?: string;
        };

        if (data.success) {
          setEquipment(data.data || []);
          setFilteredEquipment(data.data || []);
        } else {
          setError(data.error || 'Failed to load equipment');
        }
      } catch {
        setError('Failed to connect to server');
      } finally {
        setLoading(false);
      }
    }

    fetchEquipment();
  }, []);

  // Apply filters
  const applyFilters = useCallback(() => {
    setFilteredEquipment(filterEquipment(equipment, filters));
    setCurrentPage(1);
  }, [equipment, filters]);

  useEffect(() => {
    applyFilters();
  }, [applyFilters]);

  // Pagination
  const totalPages = Math.ceil(filteredEquipment.length / ITEMS_PER_PAGE);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const displayedEquipment = filteredEquipment.slice(
    startIndex,
    startIndex + ITEMS_PER_PAGE,
  );

  const handleFilterChange = <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
  };

  if (loading) {
    return <LoadingState fullPage message="Loading equipment catalog..." />;
  }

  if (error) {
    return (
      <PageError
        title="Error Loading Equipment"
        message={error}
        backLink="/compendium"
        backLabel="Back to Compendium"
      />
    );
  }

  const headerActions = (
    <EquipmentHeaderActions
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      filters={filters}
      onFilterChange={handleFilterChange}
      showFilters={showFilters}
      onToggleFilters={() => setShowFilters(!showFilters)}
      activeFilterCount={activeFilterCount}
    />
  );

  return (
    <CompendiumLayout
      title="Equipment Catalog"
      subtitle={plural(filteredEquipment.length, 'item')}
      breadcrumbs={[{ label: 'Equipment' }]}
      headerActions={headerActions}
      maxWidth="wide"
    >
      {/* Collapsible Filter Panel */}
      {showFilters && (
        <EquipmentFilters
          filters={filters}
          onFilterChange={handleFilterChange}
          onClearFilters={clearFilters}
          hasActiveFilters={!!hasActiveFilters}
        />
      )}

      <EquipmentResults
        displayedEquipment={displayedEquipment}
        viewMode={viewMode}
        onClearFilters={clearFilters}
      />

      {/* Pagination - Compact */}
      {totalPages > 1 && (
        <div className="mt-4">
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
