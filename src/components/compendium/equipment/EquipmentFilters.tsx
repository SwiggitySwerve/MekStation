/**
 * Equipment Filters Panel Component
 */
import { Button, Select } from '@/components/ui';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';

import {
  CATEGORY_OPTIONS,
  TECH_BASE_OPTIONS,
  RULES_LEVEL_OPTIONS,
} from './equipment.constants';

interface FilterState {
  search: string;
  category: EquipmentCategory | '';
  techBase: TechBase | '';
  rulesLevel: RulesLevel | '';
}

interface EquipmentFiltersProps {
  filters: FilterState;
  onFilterChange: <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
}

export function EquipmentFilters({
  filters,
  onFilterChange,
  onClearFilters,
  hasActiveFilters,
}: EquipmentFiltersProps): React.ReactElement {
  return (
    <div className="bg-surface-base/40 border-edge-box animate-fadeIn rounded-control mb-4 border p-3">
      <div className="grid grid-cols-2 items-center gap-3 lg:grid-cols-4">
        <Select
          value={filters.category}
          onChange={(e) =>
            onFilterChange('category', e.target.value as EquipmentCategory | '')
          }
          options={CATEGORY_OPTIONS}
          placeholder="Category"
          aria-label="Filter by category"
        />
        <Select
          value={filters.techBase}
          onChange={(e) =>
            onFilterChange('techBase', e.target.value as TechBase | '')
          }
          options={TECH_BASE_OPTIONS}
          placeholder="Tech Base"
          aria-label="Filter by tech base"
        />
        <Select
          value={filters.rulesLevel}
          onChange={(e) =>
            onFilterChange('rulesLevel', e.target.value as RulesLevel | '')
          }
          options={RULES_LEVEL_OPTIONS}
          placeholder="Rules Level"
          aria-label="Filter by rules level"
        />
        {hasActiveFilters && (
          <Button
            variant="ghost"
            onClick={onClearFilters}
            className="quiet-start justify-self-start"
          >
            Clear All
          </Button>
        )}
      </div>
    </div>
  );
}
