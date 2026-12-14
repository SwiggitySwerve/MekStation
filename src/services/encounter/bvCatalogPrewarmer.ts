/**
 * BV Catalog Prewarmer
 *
 * On-disk catalog index files (`public/data/units/<family>/index.json`) do not
 * store precomputed Battle Values — BV is computed from live canonical unit
 * definitions through the shared `calculateUnitBV()` owner.
 *
 * Resolution strategy
 * -------------------
 * Default (automatic prewarming):
 *   Loads each entry's family-qualified canonical definition via
 *   `catalogService.getById(id, { family })` and computes current BV via
 *   `calculateUnitBV()`. Implicit disk reports (`validation-output/...`) and
 *   disk BV caches are never read automatically.
 *
 * Explicit report override (`options.bvReportPath`):
 *   When a caller explicitly passes `options.bvReportPath`, valid non-negative
 *   report entries (keyed by `family:id`, with bare ids scoped to `battlemechs`)
 *   satisfy matching catalog entries, and uncovered entries fall back to live
 *   `calculateUnitBV()`.
 *
 * Value semantics:
 *   - Legitimate `0` BV is preserved and counted as populated.
 *   - Missing definitions (`null`) and non-finite / negative values leave `bv`
 *     unavailable (`undefined`, omitted) and are counted as skipped.
 *   - Calculation and service errors propagate instead of recording `0`.
 *
 * @see openspec/changes/archive/2026-05-06-add-encounter-swarm-harness/design.md D2
 * @see src/utils/construction/bvAdapter.ts (shared BV owner)
 * @see src/services/encounter/randomForceGenerator.ts (consumer)
 */

import * as fs from 'fs';

import type { IUnitIndexEntry } from '../../types/unit/UnitIndex';
import type { ICanonicalUnitService } from '../units/CanonicalUnitService';

import { calculateUnitBV } from '../../utils/construction/bvAdapter';
import {
  applyPrewarmedBV,
  buildBVReportLookupFromJson,
  getPrewarmSource,
  normalizeValidBV,
  resolveCatalogEntryIdentity,
  resolveExplicitReportPath,
  type PrewarmSource,
  type ResolvedCatalogEntryIdentity,
} from './bvCatalogPrewarmer.helpers';

// =============================================================================
// Public API
// =============================================================================

export interface PrewarmOptions {
  /** @deprecated Disk BV caches are ignored; retained for call compatibility. */
  readonly cacheFilePath?: string;
  /** Explicit BV report path override; automatic prewarming never reads disk reports. */
  readonly bvReportPath?: string;
  /** @deprecated Disk BV caching has been removed. */
  readonly skipCache?: boolean;
  /** Progress callback fired every `progressEveryN` units processed. */
  readonly onProgress?: (processed: number, total: number) => void;
  /** Progress reporting cadence. Default 500. */
  readonly progressEveryN?: number;
}

export interface PrewarmResult {
  /** The original catalog enriched with `bv` populated where computable. */
  readonly catalog: IUnitIndexEntry[];
  /** Number of entries that received a valid BV (including legitimate 0). */
  readonly populated: number;
  /** Number of entries whose BV was unavailable (missing definition or invalid value). */
  readonly skipped: number;
  /** True when the result came from the on-disk cache. */
  readonly fromCache: boolean;
  /** Source attribution for telemetry: 'cache' | 'report' | 'fallback' | 'mixed'. */
  readonly source: PrewarmSource;
}

/**
 * Enrich the catalog index with computed BV values.
 *
 * Resolution order:
 *   1. If `options.bvReportPath` is explicitly provided, match catalog entries
 *      against family-qualified report entries (`family:id`, bare ids in
 *      `battlemechs`).
 *   2. For automatic prewarming or entries not covered by an explicit report,
 *      load the family-qualified definition via `catalogService.getById` and
 *      compute current BV via `calculateUnitBV`. Missing definitions or invalid
 *      values leave `bv` unavailable (`undefined`); calculation failures
 *      propagate to the caller.
 *
 * Derived totals are never persisted to disk caches.
 *
 * @param catalog - The raw index entries from `ICanonicalUnitService.getIndex()`.
 *                  New entry copies are returned, never mutating the input array.
 * @param catalogService - Service used to load each unit's family-qualified
 *                         definition for live `calculateUnitBV` computation.
 * @param _catalogVersion - Retained for caller compatibility (disk caches removed).
 * @param options - Optional explicit report override and progress callbacks.
 */
export async function prewarmCatalogBV(
  catalog: readonly IUnitIndexEntry[],
  catalogService: ICanonicalUnitService,
  _catalogVersion: string,
  options: PrewarmOptions = {},
): Promise<PrewarmResult> {
  const explicitReportPath = resolveExplicitReportPath(options.bvReportPath);
  const reportLookup =
    explicitReportPath !== undefined
      ? tryReadBVReportLookup(explicitReportPath)
      : new Map<string, number>();

  const computedByKey = new Map<string, number | undefined>();
  const progressEveryN = options.progressEveryN ?? 500;
  const enriched: IUnitIndexEntry[] = [];
  let populated = 0;
  let skipped = 0;
  let reportHits = 0;
  let fallbackHits = 0;

  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
    const identity = resolveCatalogEntryIdentity(entry);
    let bv: number | undefined;

    if (reportLookup.has(identity.key)) {
      bv = reportLookup.get(identity.key);
      reportHits++;
    } else {
      if (computedByKey.has(identity.key)) {
        bv = computedByKey.get(identity.key);
      } else {
        bv = await computeBVForEntry(identity, catalogService);
        computedByKey.set(identity.key, bv);
      }
      if (bv !== undefined) {
        fallbackHits++;
      }
    }

    enriched.push(applyPrewarmedBV(entry, bv));

    if (bv !== undefined) {
      populated++;
    } else {
      skipped++;
    }

    if (
      options.onProgress &&
      ((i + 1) % progressEveryN === 0 || i === catalog.length - 1)
    ) {
      options.onProgress(i + 1, catalog.length);
    }
  }

  return {
    catalog: enriched,
    populated,
    skipped,
    fromCache: false,
    source: getPrewarmSource(reportHits, fallbackHits),
  };
}

// =============================================================================
// Internals
// =============================================================================

/**
 * Compute BV through the shared owner using a family-qualified definition.
 * Absent definitions or invalid non-finite/negative values return `undefined`
 * (unavailable); thrown lookup and calculation failures remain visible.
 */
async function computeBVForEntry(
  identity: ResolvedCatalogEntryIdentity,
  catalogService: ICanonicalUnitService,
): Promise<number | undefined> {
  const fullUnit = await catalogService.getById(identity.id, {
    family: identity.family,
  });
  if (fullUnit === null) return undefined;
  return normalizeValidBV(calculateUnitBV(fullUnit));
}

/**
 * Read an explicitly requested BV validation report. Returns an empty lookup on
 * any miss (file missing, parse error, schema mismatch) so the caller falls
 * back to live per-entry `calculateUnitBV` computation.
 */
function tryReadBVReportLookup(
  reportPath: string,
): ReadonlyMap<string, number> {
  try {
    if (!fs.existsSync(reportPath)) {
      return new Map<string, number>();
    }
    return buildBVReportLookupFromJson(fs.readFileSync(reportPath, 'utf-8'));
  } catch {
    return new Map<string, number>();
  }
}
