/** The search box, view switch and filters above the Custom Units list. */
import Link from 'next/link';

import type { ViewMode } from '@/components/ui';
import type { FilterState } from '@/pages-modules/units/list.types';

import { FiltersButton } from '@/components/shared/FiltersButton';
import { Button, SearchField, Select, ViewModeToggle } from '@/components/ui';
import {
  UNIT_TYPE_CONFIG,
  WEIGHT_CLASS_CONFIG,
} from '@/pages-modules/units/list.constants';
import { ALL_RULES_LEVELS, RULES_LEVEL_TAGS } from '@/types/enums/RulesLevel';
import { MECH_WEIGHT_CLASSES, WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  UNIT_TECH_LABELS,
  type UnitTechLabel,
} from '@/utils/unit/unitTechLabel';

interface FilterToolbarProps extends Omit<FilterPanelProps, 'onClearFilters'> {
  readonly onImport: () => void;
  readonly viewMode: ViewMode;
  readonly showFilters: boolean;
  readonly activeFilterCount: number;
  readonly onViewModeChange: (mode: ViewMode) => void;
  readonly onToggleFilters: () => void;
}

interface FilterPanelProps {
  readonly filters: FilterState;
  readonly hasActiveFilters: boolean;
  readonly onFilterChange: <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => void;
  readonly onClearFilters: () => void;
}

const unitTypeOptions = Object.values(UnitType).map((ut) => ({
  value: ut,
  label: UNIT_TYPE_CONFIG[ut]?.label ?? ut,
}));

const techBaseOptions = UNIT_TECH_LABELS.map((tb) => ({
  value: tb,
  label: tb,
}));

const rulesLevelOptions = ALL_RULES_LEVELS.map((rl) => ({
  value: RULES_LEVEL_TAGS[rl],
  label: rl,
}));

// Custom units are indexed with mech classes, plus the vehicle owner's support
// classes for support vehicles (UnitRepository), so the aerospace and capital
// classes would match nothing here.
const weightClassOptions = [
  ...MECH_WEIGHT_CLASSES,
  WeightClass.SMALL_SUPPORT,
  WeightClass.MEDIUM_SUPPORT,
  WeightClass.LARGE_SUPPORT,
].map((wc) => ({
  value: wc,
  label: WEIGHT_CLASS_CONFIG[wc]?.label ?? wc,
}));

export function FilterToolbar({
  viewMode,
  filters,
  showFilters,
  activeFilterCount,
  onViewModeChange,
  onFilterChange,
  onToggleFilters,
  onImport,
}: FilterToolbarProps): React.ReactElement {
  return (
    <div className="mb-6 flex min-w-0 flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <ViewModeToggle mode={viewMode} onChange={onViewModeChange} />

        <div className="w-64 max-w-full">
          <SearchField
            label="Search units"
            placeholder="Search units..."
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

      <div className="flex shrink-0 flex-wrap gap-2">
        <Button variant="secondary" onClick={onImport}>
          Import Unit
        </Button>
        <Link href="/customizer">
          <Button variant="primary">Create Unit</Button>
        </Link>
      </div>
    </div>
  );
}

export function FilterPanel({
  filters,
  hasActiveFilters,
  onFilterChange,
  onClearFilters,
}: FilterPanelProps): React.ReactElement {
  return (
    <div className="bg-surface-base/40 border-border-theme-subtle/50 animate-fadeIn mb-4 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={filters.unitType}
          onChange={(e) => onFilterChange('unitType', e.target.value)}
          options={unitTypeOptions}
          placeholder="Unit Type"
          aria-label="Filter by unit type"
          className="w-40"
        />
        <Select
          value={filters.techBase}
          onChange={(e) =>
            onFilterChange('techBase', e.target.value as UnitTechLabel | '')
          }
          options={techBaseOptions}
          placeholder="Tech Base"
          aria-label="Filter by tech base"
          className="w-36"
        />
        <Select
          value={filters.rulesLevel}
          onChange={(e) => onFilterChange('rulesLevel', e.target.value)}
          options={rulesLevelOptions}
          placeholder="Rules Level"
          aria-label="Filter by rules level"
          className="w-36"
        />
        <Select
          value={filters.weightClass}
          onChange={(e) =>
            onFilterChange('weightClass', e.target.value as WeightClass | '')
          }
          options={weightClassOptions}
          placeholder="Weight Class"
          aria-label="Filter by weight class"
          className="w-36"
        />
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={onClearFilters}>
            Clear All
          </Button>
        )}
      </div>
    </div>
  );
}
