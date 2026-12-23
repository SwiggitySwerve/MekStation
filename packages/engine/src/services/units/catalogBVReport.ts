/**
 * Pure, browser-safe shared owner for catalog Battle Value (BV) normalization,
 * explicit report-path normalization, family-qualified identity resolution,
 * and explicit BV report parsing/lookup.
 *
 * Consumed by both `NodeCatalogBVEnricher` (`packages/server/src/services/units/nodeCatalogBV.ts`)
 * and `bvCatalogPrewarmer` (`packages/server/src/services/encounter/bvCatalogPrewarmer.ts`) so
 * both callers enforce identical non-negative BV rules and family-scoped report
 * matching while keeping their own missing-report fallbacks and caching models.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:103-120` (`getBVCalculator` family dispatch)
 *   - `battlevalue/BVCalculator.java:190-194` (`calculateBaseBV` base unit BV)
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` legitimate zero BV)
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/battle-value-system/spec.md
 */

import {
  isUnitFamily,
  parseUnitReference,
  unitFamilyKey,
  type IUnitIndexEntry,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { toKnownNonNegativeStat } from '@/types/unit/UnitReference';

import { getFamilyForUnitType } from './unitLoaderService/definitionTypes';

export interface BVReportEntry {
  readonly unitId: string;
  readonly calculatedBV: number | null;
  readonly family?: UnitFamily;
}

export interface BVReportFile {
  readonly allResults: readonly BVReportEntry[];
}

export interface ResolvedCatalogEntryIdentity {
  readonly id: string;
  readonly family: UnitFamily;
  readonly key: string;
}

export type CatalogEntryIdentityInput = Pick<
  IUnitIndexEntry,
  'id' | 'family'
> & {
  readonly unitType?: IUnitIndexEntry['unitType'];
};

/**
 * Accept finite non-negative BV values (including legitimate `0`, normalizing
 * `-0` to `0`). Missing, negative, non-finite, or non-numeric values return
 * `undefined` so unavailable entries are never coerced to `0`.
 */
export function normalizeValidBV(value: unknown): number | undefined {
  return toKnownNonNegativeStat(value) ?? undefined;
}

/**
 * Type-guard predicate matching `normalizeValidBV` for finite non-negative BV.
 */
export function isValidCatalogBV(value: unknown): value is number {
  return normalizeValidBV(value) !== undefined;
}

/**
 * Return a trimmed explicit report path override, or `undefined` when absent or
 * blank so automatic callers never implicitly read disk reports.
 */
export function resolveExplicitReportPath(
  bvReportPath?: string,
): string | undefined {
  if (typeof bvReportPath !== 'string') return undefined;
  const trimmed = bvReportPath.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Resolve a catalog index entry to its canonical bare id, unit family, and
 * collision-free `family:id` lookup key.
 */
export function resolveCatalogEntryIdentity(
  entry: CatalogEntryIdentityInput,
  fallbackFamily?: UnitFamily,
): ResolvedCatalogEntryIdentity {
  const parsed = parseUnitReference(entry.id, entry.family);
  const family =
    parsed.family ??
    (entry.unitType !== undefined
      ? getFamilyForUnitType(entry.unitType)
      : undefined) ??
    fallbackFamily ??
    'battlemechs';
  return {
    id: parsed.id,
    family,
    key: unitFamilyKey(parsed.id, family),
  };
}

/**
 * Parse raw explicit BV report JSON into a validated `BVReportFile` shell,
 * returning `null` on syntax errors or schema mismatches.
 */
export function parseBVReportJson(rawJson: string): BVReportFile | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray((parsed as { allResults?: unknown }).allResults)
    ) {
      return null;
    }
    return parsed as BVReportFile;
  } catch {
    return null;
  }
}

/**
 * Parse an explicitly requested BV report into a family-qualified lookup map.
 * Bare `unitId` entries belong to `battlemechs` (matching `UNIT_REFERENCE_RULES.md`)
 * so they never leak onto duplicate ids in other families, and non-mech rows
 * (qualified `family:id` or explicit `family` field) never leak onto BattleMechs.
 */
export function buildBVReportLookupFromReport(
  report: BVReportFile | null | undefined,
): ReadonlyMap<string, number> {
  const bvByFamilyKey = new Map<string, number>();
  if (!report || !Array.isArray(report.allResults)) {
    return bvByFamilyKey;
  }

  for (const entry of report.allResults) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.unitId !== 'string' ||
      entry.unitId.trim().length === 0
    ) {
      continue;
    }
    if (entry.family !== undefined && !isUnitFamily(entry.family)) {
      continue;
    }
    const validBV = normalizeValidBV(entry.calculatedBV);
    if (validBV === undefined) {
      continue;
    }
    try {
      const parsed = parseUnitReference(entry.unitId, entry.family);
      if (parsed.id.trim().length === 0) {
        continue;
      }
      bvByFamilyKey.set(unitFamilyKey(parsed.id, parsed.family), validBV);
    } catch {
      // Ignore report rows with malformed or conflicting family qualifiers.
    }
  }
  return bvByFamilyKey;
}

/**
 * Parse raw explicit BV report JSON directly into a family-qualified lookup map.
 */
export function buildBVReportLookupFromJson(
  rawJson: string,
): ReadonlyMap<string, number> {
  return buildBVReportLookupFromReport(parseBVReportJson(rawJson));
}

/**
 * Look up a catalog entry's reported BV from a family-qualified report lookup.
 */
export function lookupReportedBV(
  reportLookup: ReadonlyMap<string, number>,
  entry: CatalogEntryIdentityInput,
  fallbackFamily?: UnitFamily,
): number | undefined {
  const identity = resolveCatalogEntryIdentity(entry, fallbackFamily);
  return reportLookup.get(identity.key);
}
