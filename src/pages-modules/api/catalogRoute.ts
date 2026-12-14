/**
 * Catalog API selection and response orchestration.
 *
 * Single authoritative owner for `/api/catalog` query validation, search
 * selection, and full vs. count-only response construction.
 *
 * Exact count equivalence:
 * - `NodeCanonicalUnitService.getIndex({ family })` and
 *   `NodeCanonicalUnitService.getIndexWithBV({ family })` both load the exact
 *   same mapped family index through `loadRawIndexForOptions`, sharing the
 *   same `mapRawIndexRows` row filtering, `indexCache`, `missingFamilies` TTL,
 *   malformed-index fallback, and `clearCache()` invalidation.
 * - `NodeCatalogBVEnricher` maps each raw entry 1-to-1 without adding,
 *   dropping, or altering `name`, `chassis`, or `variant`.
 * - Both full and count-only responses run `selectCatalogEntries` so counts
 *   are always exact while `countOnly=true` skips unit-file reads, BV
 *   calculation, and `data` serialization.
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/api-layer/spec.md
 */

import type { NextApiRequest } from 'next';

import type { ApiDataResponse } from '@/pages-modules/api/routeHelpers';

import {
  getNodeCanonicalUnitService,
  type NodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';
import {
  isUnitFamily,
  type IUnitIndexEntry,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

export type CatalogApiResponse = ApiDataResponse;

export interface ICatalogQuerySelection {
  readonly family: UnitFamily;
  readonly search?: string;
  readonly countOnly: boolean;
}

export type CatalogQueryParseResult =
  | { readonly ok: true; readonly selection: ICatalogQuerySelection }
  | { readonly ok: false; readonly error: string };

export type CatalogIndexService = Pick<
  NodeCanonicalUnitService,
  'getIndex' | 'getIndexWithBV'
>;

export function parseCatalogQuery(
  query: NextApiRequest['query'],
): CatalogQueryParseResult {
  const family = query.family ?? 'battlemechs';
  if (!isUnitFamily(family)) {
    return { ok: false, error: 'Invalid unit family' };
  }

  let countOnly = false;
  if (query.countOnly !== undefined) {
    if (query.countOnly === 'true' || query.countOnly === '1') {
      countOnly = true;
    } else if (query.countOnly === 'false' || query.countOnly === '0') {
      countOnly = false;
    } else {
      return { ok: false, error: 'Invalid countOnly parameter' };
    }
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
    },
  };
}

export function matchesCatalogSearch(
  unit: Pick<IUnitIndexEntry, 'name' | 'chassis' | 'variant'>,
  searchLower: string,
): boolean {
  return (
    unit.name.toLowerCase().includes(searchLower) ||
    unit.chassis.toLowerCase().includes(searchLower) ||
    unit.variant.toLowerCase().includes(searchLower)
  );
}

export function selectCatalogEntries<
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
  if (selection.countOnly) {
    const index = await service.getIndex({ family: selection.family });
    const selected = selectCatalogEntries(index, selection.search);
    return {
      success: true,
      count: selected.length,
    };
  }

  const index = await service.getIndexWithBV({ family: selection.family });
  const selected = selectCatalogEntries(index, selection.search);
  return {
    success: true,
    data: selected,
    count: selected.length,
  };
}
