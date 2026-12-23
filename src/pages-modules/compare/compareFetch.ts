/** @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md */
import { isValidTechBase } from '@/types/enums/TechBase';
import {
  isUnitFamily,
  matchesUnitFamily,
  type IUnitIndexEntry,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

import { asDict, type Dict } from './compareRecord';

export interface IFetchReply {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export type CompareFetch = (url: string) => Promise<IFetchReply>;

export async function getJson(
  fetchImpl: CompareFetch,
  url: string,
): Promise<{ status: number; ok: boolean; body: Dict | undefined }> {
  const reply = await fetchImpl(url);
  let body: Dict | undefined;
  try {
    body = asDict(await reply.json());
  } catch {
    body = undefined;
  }
  return { status: reply.status, ok: reply.ok, body };
}

export type ComparisonUnit = Pick<
  IUnitIndexEntry,
  'id' | 'name' | 'chassis' | 'family' | 'tonnage' | 'techBase'
>;

function isComparisonUnit(value: unknown): value is ComparisonUnit {
  const row = asDict(value);
  return (
    !!row &&
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.name === 'string' &&
    typeof row.chassis === 'string' &&
    typeof row.tonnage === 'number' &&
    Number.isFinite(row.tonnage) &&
    isValidTechBase(row.techBase) &&
    (row.family === undefined || isUnitFamily(row.family))
  );
}

/** Pickers need only the index. Fetch full unit details after selection. */
export async function loadComparisonCatalog(
  fetchImpl: CompareFetch,
  search?: { readonly term: string; readonly family: UnitFamily },
): Promise<readonly ComparisonUnit[]> {
  const params = new URLSearchParams({ includeBV: 'false' });
  if (search) {
    params.set('search', search.term);
    params.set('family', search.family);
  }
  const { ok, status, body } = await getJson(
    fetchImpl,
    '/api/catalog?' + params,
  );
  if (!ok || body?.success !== true || !Array.isArray(body.data)) {
    throw new Error(`Catalog request failed (${status})`);
  }
  const entries: unknown[] = body.data;
  if (
    !entries.every(isComparisonUnit) ||
    !entries.every((entry) => matchesUnitFamily(entry, search?.family))
  ) {
    throw new Error('Unexpected catalog entry or unit family');
  }
  return entries;
}
