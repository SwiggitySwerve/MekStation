/** Stock picker identity, tonnage, search and pagination.
 */
import type { IUnitIndexEntry } from '@/services/core/types';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { isSkirmishFamily } from '@/types/unit/CombatUnitFamily';
import { formatUnitReference } from '@/types/unit/UnitIndex';
import { isVehicleUnitType } from '@/utils/construction/vehicle/weightClass';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { mapWeightClass } from '@/utils/unit/unitClassNames';

import { modelBody } from './miniatureAssets/catalog';

export type TonnageFilter = 'all' | 'light' | 'medium' | 'heavy' | 'assault';

const TONNAGE_FILTERS: Record<TonnageFilter, (tonnage: number) => boolean> = {
  all: () => true,
  light: (tonnage) => tonnage <= 35,
  medium: (tonnage) => tonnage > 35 && tonnage <= 55,
  heavy: (tonnage) => tonnage > 55 && tonnage <= 75,
  assault: (tonnage) => tonnage > 75,
};

/**
 * Vehicles filter by their index class, which the index mapper takes from the
 * vehicle owner (3.2.9; support size needs the motion type the row carries).
 * Other units keep the Mek tonnage bands.
 */
function matchesTonnageFilter(
  entry: IUnitIndexEntry,
  filter: TonnageFilter,
): boolean {
  // The filter is hidden for these families, so an old choice is ignored.
  if (entry.family === 'protomechs' || infantryKind({ unitType: entry.family }))
    return true;
  if (filter === 'all' || !isVehicleUnitType(entry.unitType)) {
    return TONNAGE_FILTERS[filter](entry.tonnage);
  }
  return mapWeightClass(entry.weightClass).toLowerCase() === filter;
}

export function toSelection(entry: IUnitIndexEntry): ISkirmishUnitSelection {
  const designation = `${entry.chassis} ${entry.variant}`.trim();
  return {
    unitId: formatUnitReference(entry.id, entry.family),
    designation:
      entry.family &&
      entry.family !== 'battlemechs' &&
      !infantryKind({ unitType: entry.family })
        ? `${designation} (${entry.family})`
        : designation,
    tonnage: entry.tonnage,
    bv: entry.bv ?? 0,
    pilot: null,
  };
}

/** Most catalog matches the picker lists at once. */
export const CATALOG_RESULT_LIMIT = 50;

/** One page of matching units, plus how many matched before pagination. */
export interface ICatalogFilterResult {
  readonly entries: readonly IUnitIndexEntry[];
  readonly total: number;
  readonly page: number;
}

export function bodyForRow(
  entry: IUnitIndexEntry,
): ReturnType<typeof modelBody> {
  return (entry.family ?? 'battlemechs') === 'battlemechs'
    ? modelBody(entry.id, entry.tonnage)
    : undefined;
}
export function filterCatalog({
  catalog,
  selectedUnits,
  searchQuery,
  tonnageFilter,
  modelsOnly,
  page = 0,
}: {
  readonly catalog: readonly IUnitIndexEntry[];
  readonly selectedUnits: readonly ISkirmishUnitSelection[];
  readonly searchQuery: string;
  readonly tonnageFilter: TonnageFilter;
  readonly modelsOnly?: boolean;
  readonly page?: number;
}): ICatalogFilterResult {
  const selectedIds = new Set(selectedUnits.map((unit) => unit.unitId));
  const query = searchQuery.trim().toLowerCase();

  const matches = catalog
    .filter((entry) => isSkirmishFamily(entry.family))
    .filter((entry) => !modelsOnly || bodyForRow(entry))
    .filter(
      (entry) => !selectedIds.has(formatUnitReference(entry.id, entry.family)),
    )
    .filter((entry) => matchesSearch(entry, query))
    .filter((entry) => matchesTonnageFilter(entry, tonnageFilter));
  const lastPage = Math.max(
    0,
    Math.ceil(matches.length / CATALOG_RESULT_LIMIT) - 1,
  );
  const current = modelsOnly ? Math.min(page, lastPage) : 0;
  const start = current * CATALOG_RESULT_LIMIT;
  return {
    entries: matches.slice(start, start + CATALOG_RESULT_LIMIT),
    page: current,
    total: matches.length,
  };
}

function matchesSearch(entry: IUnitIndexEntry, query: string): boolean {
  if (!query) return true;
  return (
    entry.name.toLowerCase().includes(query) ||
    entry.chassis.toLowerCase().includes(query) ||
    entry.variant.toLowerCase().includes(query)
  );
}
