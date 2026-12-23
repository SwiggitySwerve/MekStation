/**
 * Pure (non-IO) helpers for `bvCatalogPrewarmer`.
 *
 * Keeps family-qualified identity resolution, BV validity checks, explicit
 * report parsing, source attribution, and index-entry enrichment decoupled
 * from filesystem reads.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:103-120` (`getBVCalculator` family dispatch)
 *   - `battlevalue/BVCalculator.java:190-194` (`calculateBaseBV` base unit BV)
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` legitimate zero BV)
 */

import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

export {
  buildBVReportLookupFromJson,
  buildBVReportLookupFromReport,
  lookupReportedBV,
  normalizeValidBV,
  parseBVReportJson,
  resolveCatalogEntryIdentity,
  resolveExplicitReportPath,
  type BVReportEntry,
  type BVReportFile,
  type ResolvedCatalogEntryIdentity,
} from '@/services/units/catalogBVReport';

export type PrewarmSource = 'cache' | 'report' | 'fallback' | 'mixed';

export function getPrewarmSource(
  reportHits: number,
  fallbackHits: number,
): PrewarmSource {
  if (reportHits > 0 && fallbackHits > 0) return 'mixed';
  if (reportHits > 0) return 'report';
  return 'fallback';
}

export function applyPrewarmedBV(
  entry: IUnitIndexEntry,
  bv: number | undefined,
): IUnitIndexEntry {
  if (bv !== undefined) {
    return { ...entry, bv };
  }
  const { bv: _unavailable, ...withoutBV } = entry;
  return withoutBV;
}
