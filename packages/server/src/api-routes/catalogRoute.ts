/**
 * Catalog API selection and response orchestration.
 *
 * Single authoritative owner for `/api/catalog` query validation, search
 * selection, and full, index-only or count-only response construction.
 *
 * Exact count equivalence:
 * - `NodeCanonicalUnitService.getIndex({ family })` and
 *   `NodeCanonicalUnitService.getIndexWithBV({ family })` both load the exact
 *   same mapped family index through `loadRawIndexForOptions`, sharing the
 *   same `mapRawIndexRows` row filtering, `indexCache`, `missingFamilies` TTL,
 *   malformed-index fallback, and `clearCache()` invalidation.
 * - `NodeCatalogBVEnricher` maps each raw entry 1-to-1 without adding,
 *   dropping, or altering `name`, `chassis`, or `variant`.
 * - All responses use `selectCatalogEntries`. Counts and comparison pickers
 *   skip unit-file reads and BV calculation. Counts also omit `data`.
 */

import type { NextApiRequest } from 'next';

import type { ApiDataResponse } from '@/api-routes/routeHelpers';

import {
  getNodeCanonicalUnitService,
  type NodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';
import {
  formatUnitReference,
  isUnitFamily,
  type IUnitIndexEntry,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

export type CatalogApiResponse = ApiDataResponse;

export interface ICatalogQuerySelection {
  readonly family: UnitFamily | 'all';
  readonly search?: string;
  readonly countOnly: boolean;
  readonly includeBV?: boolean;
  /** Only the Battle Values, by unit reference. */
  readonly bvOnly?: boolean;
}

export type CatalogQueryParseResult =
  | { readonly ok: true; readonly selection: ICatalogQuerySelection }
  | { readonly ok: false; readonly error: string };

export type CatalogIndexService = Pick<
  NodeCanonicalUnitService,
  'getIndex' | 'getIndexWithBV'
>;

export function catalogFlag(
  value: string | string[] | undefined,
  fallback: boolean,
): boolean | undefined {
  if (value === undefined) return fallback;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

export function parseCatalogQuery(
  query: NextApiRequest['query'],
): CatalogQueryParseResult {
  const family = query.family ?? 'battlemechs';
  if (family !== 'all' && !isUnitFamily(family)) {
    return { ok: false, error: 'Invalid unit family' };
  }

  const countOnly = catalogFlag(query.countOnly, false);
  if (countOnly === undefined) {
    return { ok: false, error: 'Invalid countOnly parameter' };
  }
  const includeBV = catalogFlag(query.includeBV, true);
  if (includeBV === undefined) {
    return { ok: false, error: 'Invalid includeBV parameter' };
  }
  const bvOnly = catalogFlag(query.bvOnly, false);
  if (bvOnly === undefined) {
    return { ok: false, error: 'Invalid bvOnly parameter' };
  }

  const search =
    typeof query.search === 'string' && query.search.length > 0
      ? query.search
      : undefined;

  return {
    ok: true,
    selection: {
      family,
      ...(search !== undefined && { search }),
      countOnly,
      includeBV,
      ...(bvOnly && { bvOnly }),
    },
  };
}

function matchesCatalogSearch(
  unit: Pick<IUnitIndexEntry, 'name' | 'chassis' | 'variant'>,
  searchLower: string,
): boolean {
  return (
    unit.name.toLowerCase().includes(searchLower) ||
    unit.chassis.toLowerCase().includes(searchLower) ||
    unit.variant.toLowerCase().includes(searchLower)
  );
}

function selectCatalogEntries<
  T extends Pick<IUnitIndexEntry, 'name' | 'chassis' | 'variant'>,
>(entries: readonly T[], search?: string): readonly T[] {
  if (!search) {
    return entries;
  }
  const searchLower = search.toLowerCase();
  return entries.filter((unit) => matchesCatalogSearch(unit, searchLower));
}

export async function readCatalogResponse(
  selection: ICatalogQuerySelection,
  service: CatalogIndexService = getNodeCanonicalUnitService(),
): Promise<CatalogApiResponse> {
  const options = { family: selection.family };
  const index =
    selection.countOnly || (selection.includeBV === false && !selection.bvOnly)
      ? await service.getIndex(options)
      : await service.getIndexWithBV(options);
  // Each shipped family has units. The tolerant loader also returns an empty
  // index for missing or unreadable files. Check it before applying a search.
  if (!selection.countOnly && selection.includeBV === false && !index.length) {
    throw new Error('Catalog index unavailable');
  }
  const selected = selectCatalogEntries(index, selection.search);
  if (selection.countOnly) {
    return { success: true, count: selected.length };
  }
  if (selection.bvOnly) {
    return {
      success: true,
      data: Object.fromEntries(
        selected.flatMap(({ id, family, bv }) =>
          bv === undefined ? [] : [[formatUnitReference(id, family), bv]],
        ),
      ),
      count: selected.length,
    };
  }
  return {
    success: true,
    // A shipped index can carry an older BV. Never present it as a live value.
    data:
      selection.includeBV === false
        ? selected.map(({ bv: _bv, ...entry }) => entry)
        : selected,
    count: selected.length,
  };
}
