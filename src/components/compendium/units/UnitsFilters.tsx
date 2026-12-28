import { FiltersButton } from '@/components/shared/FiltersButton';
import { Button, Card, Input, SearchField, Select } from '@/components/ui';

import {
  TECH_BASE_OPTIONS,
  WEIGHT_CLASS_OPTIONS,
  RULES_LEVEL_OPTIONS,
} from './units.constants';

export interface FilterState {
  search: string;
  techBase: string;
  weightClass: string;
  rulesLevel: string;
  yearMin: string;
  yearMax: string;
  tonnageMin: string;
  tonnageMax: string;
  bvMin: string;
  bvMax: string;
}

/** The ones behind the Filters button. */
const ADVANCED_FILTERS = [
  'yearMin',
  'yearMax',
  'tonnageMin',
  'tonnageMax',
  'bvMin',
  'bvMax',
] as const;

/** Result counts; null while the catalog is still loading. */
export interface IUnitsResultCounts {
  readonly displayed: number;
  readonly filtered: number;
  readonly total: number;
}

interface UnitsFiltersProps {
  filters: FilterState;
  onFilterChange: (key: keyof FilterState, value: string) => void;
  onClearFilters: () => void;
  showAdvancedFilters: boolean;
  onToggleAdvancedFilters: () => void;
  counts: IUnitsResultCounts | null;
  /** The unit family select, first in the row after the search box. */
  children: React.ReactNode;
}

export function UnitsFilters({
  filters,
  onFilterChange,
  onClearFilters,
  showAdvancedFilters,
  onToggleAdvancedFilters,
  counts,
  children,
}: UnitsFiltersProps): React.ReactElement {
  // A phone keeps these behind the Filters button too, so the list starts higher.
  const folded = showAdvancedFilters
    ? 'max-[22rem]:col-span-2'
    : 'max-md:hidden';
  const advanced = ADVANCED_FILTERS.filter((key) => filters[key]).length;
  return (
    <Card className="mb-6 max-md:mb-3">
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 md:grid-cols-4 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto]">
        <div className="col-span-2 max-md:order-first md:col-span-4 xl:col-span-1">
          <SearchField
            label="Search units"
            placeholder="Search chassis, model, or variant..."
            value={filters.search}
            onChange={(value) => onFilterChange('search', value)}
          />
        </div>

        <div className="max-md:order-first">{children}</div>

        <div className={folded}>
          <Select
            value={filters.techBase}
            onChange={(e) => onFilterChange('techBase', e.target.value)}
            options={TECH_BASE_OPTIONS}
            aria-label="Filter by tech base"
          />
        </div>

        <div className={folded}>
          <Select
            value={filters.weightClass}
            onChange={(e) => onFilterChange('weightClass', e.target.value)}
            options={WEIGHT_CLASS_OPTIONS}
            aria-label="Filter by weight class"
          />
        </div>

        <div className={folded}>
          <Select
            value={filters.rulesLevel}
            onChange={(e) => onFilterChange('rulesLevel', e.target.value)}
            options={RULES_LEVEL_OPTIONS}
            aria-label="Filter by rules level"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 max-md:contents md:col-span-4 xl:col-span-1">
          <FiltersButton
            open={showAdvancedFilters}
            count={advanced}
            phoneCount={
              advanced +
              [
                filters.techBase,
                filters.weightClass,
                filters.rulesLevel,
              ].filter(Boolean).length
            }
            onToggle={onToggleAdvancedFilters}
            className="md:max-xl:quiet-start max-md:order-first max-md:flex-1 xl:flex-1"
          />
          {Object.values(filters).some(Boolean) && (
            <Button onClick={onClearFilters}>Clear</Button>
          )}
        </div>
      </div>

      {showAdvancedFilters && (
        <div className="border-edge-box mt-4 border-t pt-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="text-text-theme-secondary mb-1 block text-sm">
                Design Year
              </label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  placeholder="Min"
                  value={filters.yearMin}
                  onChange={(e) => onFilterChange('yearMin', e.target.value)}
                  className="text-center text-sm"
                  min={2000}
                  max={3150}
                />
                <span className="text-text-theme-muted">–</span>
                <Input
                  type="number"
                  placeholder="Max"
                  value={filters.yearMax}
                  onChange={(e) => onFilterChange('yearMax', e.target.value)}
                  className="text-center text-sm"
                  min={2000}
                  max={3150}
                />
              </div>
            </div>

            <div>
              <label className="text-text-theme-secondary mb-1 block text-sm">
                Tonnage
              </label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  placeholder="Min"
                  value={filters.tonnageMin}
                  onChange={(e) => onFilterChange('tonnageMin', e.target.value)}
                  className="text-center text-sm"
                  min={10}
                  max={200}
                  step={5}
                />
                <span className="text-text-theme-muted">–</span>
                <Input
                  type="number"
                  placeholder="Max"
                  value={filters.tonnageMax}
                  onChange={(e) => onFilterChange('tonnageMax', e.target.value)}
                  className="text-center text-sm"
                  min={10}
                  max={200}
                  step={5}
                />
              </div>
            </div>

            <div>
              <label className="text-text-theme-secondary mb-1 block text-sm">
                Battle Value
              </label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  placeholder="Min"
                  aria-label="Minimum BV"
                  value={filters.bvMin}
                  onChange={(e) => onFilterChange('bvMin', e.target.value)}
                  className="text-center text-sm"
                  min={0}
                  max={5000}
                  step={50}
                />
                <span className="text-text-theme-muted">–</span>
                <Input
                  type="number"
                  placeholder="Max"
                  aria-label="Maximum BV"
                  value={filters.bvMax}
                  onChange={(e) => onFilterChange('bvMax', e.target.value)}
                  className="text-center text-sm"
                  min={0}
                  max={5000}
                  step={50}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {counts && (
        <div className="text-text-theme-secondary mt-4 text-sm max-md:mt-2">
          Showing {counts.displayed} of {counts.filtered.toLocaleString()}{' '}
          results
          {counts.filtered !== counts.total && (
            <span className="text-accent ml-2">
              (filtered from {counts.total.toLocaleString()} total)
            </span>
          )}
        </div>
      )}
    </Card>
  );
}
