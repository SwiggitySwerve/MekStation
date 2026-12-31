/** Stock picker identity, tonnage, search and pagination.
 */
import type { IUnitIndexEntry } from '@/services/core/types';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { getUnitIndexWeightClass } from '@/services/units/unitWeightClass';
import { isSkirmishFamily } from '@/types/unit/CombatUnitFamily';
import { formatUnitReference } from '@/types/unit/UnitIndex';
import { isVehicleUnitType } from '@/utils/construction/vehicle/weightClass';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { unitNameIncludes } from '@/utils/unit/composeUnitName';
import { mapWeightClass } from '@/utils/unit/unitClassNames';

import { modelBody } from './miniatureAssets/catalog';

export type TonnageFilter = 'all' | 'light' | 'medium' | 'heavy' | 'assault';

/**
 * Vehicles filter by their index class, which the index mapper takes from the
 * vehicle owner (3.2.9; support size needs the motion type the row carries).
 * Other units keep the Mek tonnage bands.
 */
function matchesTonnageFilter(
  entry: IUnitIndexEntry,
  filter: TonnageFilter,
): boolean {
  if (filter === 'all') return true;
  // The filter is hidden for these families, so an old choice is ignored.
  if (entry.family === 'protomechs' || infantryKind({ unitType: entry.family }))
    return true;
  if (isVehicleUnitType(entry.unitType)) {
    return mapWeightClass(entry.weightClass).toLowerCase() === filter;
  }
  const tonnage = Number(entry.tonnage);
  return (
    !Number.isNaN(tonnage) &&
    getUnitIndexWeightClass(tonnage).toLowerCase() === filter
  );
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
  copies,
  recent = [],
}: {
  readonly catalog: readonly IUnitIndexEntry[];
  readonly selectedUnits: readonly ISkirmishUnitSelection[];
  readonly searchQuery: string;
  readonly tonnageFilter: TonnageFilter;
  readonly modelsOnly?: boolean;
  readonly page?: number;
  /** A side may hold several of one design, so chosen ones stay listed. */
  readonly copies?: boolean;
  /** Unit references listed first, in this order. */
  readonly recent?: readonly string[];
}): ICatalogFilterResult {
  const selectedIds = new Set(
    copies ? [] : selectedUnits.map((unit) => unit.unitId),
  );
  const rank = (entry: IUnitIndexEntry): number => {
    const at = recent.indexOf(formatUnitReference(entry.id, entry.family));
    return at < 0 ? recent.length : at;
  };

  const matches = catalog
    .filter((entry) => isSkirmishFamily(entry.family))
    .filter((entry) => !modelsOnly || bodyForRow(entry))
    .filter(
      (entry) => !selectedIds.has(formatUnitReference(entry.id, entry.family)),
    )
    .filter((entry) => unitNameIncludes(entry, searchQuery))
    .filter((entry) => matchesTonnageFilter(entry, tonnageFilter))
    // A stable sort: the others keep the order of the catalog.
    .sort((a, b) => rank(a) - rank(b));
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

/** The Battle Value of a side; undefined while it is empty or one is unknown. */
export function sideBattleValue(
  units: readonly ISkirmishUnitSelection[],
  known: Readonly<Record<string, number>> = {},
): number | undefined {
  const values = units.map((unit) => unit.bv || (known[unit.unitId] ?? 0));
  return values.length && values.every(Boolean)
    ? values.reduce((sum, value) => sum + value, 0)
    : undefined;
}
