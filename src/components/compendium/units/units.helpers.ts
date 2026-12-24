import { enumWords } from '@/pages-modules/units/unitWords';
import {
  matchesRulesLevelFilter,
  parseRulesLevel,
  RULES_LEVEL_ORDER,
} from '@/types/enums/RulesLevel';
import { IUnitEntry } from '@/types/pages';
import { compareBattleValues } from '@/utils/battleValueList';
import { unitTechLabel } from '@/utils/unit/unitTechLabel';

import type { FilterState } from './UnitsFilters';

import { WEIGHT_CLASS_ORDER, RULES_LEVEL_LABELS } from './units.constants';

export type SortColumn =
  | 'chassis'
  | 'variant'
  | 'tonnage'
  | 'year'
  | 'weightClass'
  | 'techBase'
  | 'unitType'
  | 'rulesLevel'
  | 'bv';

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  column: SortColumn;
  direction: SortDirection;
}

/** undefined means "no value": it sorts last in either direction. */
type SortValue = string | number | undefined;
type SortAccessor = (unit: IUnitEntry) => SortValue;

function rulesLevelSortValue(unit: IUnitEntry): number | undefined {
  const level = parseRulesLevel(unit.rulesLevel);
  return level === undefined ? undefined : RULES_LEVEL_ORDER[level];
}

/** Table label for a stored level: short name, the text in words, or a dash. */
export function rulesLevelLabel(value: string | undefined): string {
  const level = parseRulesLevel(value);
  if (level) return RULES_LEVEL_LABELS[level] ?? level;
  return value ? enumWords(value) : '—';
}

/** The select filters (tech base, weight class, rules level) a unit satisfies. */
export function unitMatchesSelectFilters(
  unit: IUnitEntry,
  filters: FilterState,
): boolean {
  if (filters.techBase && unitTechLabel(unit) !== filters.techBase)
    return false;
  if (filters.weightClass && unit.weightClass !== filters.weightClass) {
    return false;
  }
  return matchesRulesLevelFilter(unit.rulesLevel, filters.rulesLevel);
}

const SORT_ACCESSORS: Record<Exclude<SortColumn, 'bv'>, SortAccessor> = {
  chassis: (unit) => unit.chassis.toLowerCase(),
  variant: (unit) => unit.variant.toLowerCase(),
  tonnage: (unit) => unit.tonnage,
  year: (unit) => unit.year ?? 9999,
  weightClass: (unit) => WEIGHT_CLASS_ORDER[unit.weightClass] ?? 99,
  techBase: unitTechLabel,
  unitType: (unit) => unit.unitType,
  rulesLevel: rulesLevelSortValue,
};

export function sortUnits(units: IUnitEntry[], sort: SortState): IUnitEntry[] {
  const { column, direction } = sort;
  if (column === 'bv') {
    return [...units].sort((a, b) =>
      compareBattleValues(a.bv, b.bv, direction),
    );
  }
  const accessor = SORT_ACCESSORS[column];
  const multiplier = sort.direction === 'asc' ? 1 : -1;

  return [...units].sort((a, b) =>
    compareSortValues(accessor(a), accessor(b), multiplier),
  );
}

function compareSortValues(
  aValue: SortValue,
  bValue: SortValue,
  multiplier: number,
): number {
  if (aValue === undefined) return bValue === undefined ? 0 : 1;
  if (bValue === undefined) return -1;
  if (aValue < bValue) return -1 * multiplier;
  if (aValue > bValue) return 1 * multiplier;
  return 0;
}
