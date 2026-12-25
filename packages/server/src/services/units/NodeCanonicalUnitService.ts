/**
 * NodeCanonicalUnitService
 *
 * Node-side (fs-based) implementation of ICanonicalUnitService.
 * Reads catalog units directly from disk using `fs.readFileSync`, bypassing
 * the fetch-based singleton (`getCanonicalUnitService()`), which routes through
 * Next.js / browser infrastructure that is unavailable in bare Node scripts.
 *
 * Design choice — Option A (separate factory, no singleton swap):
 *   This file exports `getNodeCanonicalUnitService()` as a standalone factory.
 *   The fetch-based singleton in `CanonicalUnitService.ts` is left completely
 *   untouched. CLI consumers (Phase 5 swarm runner) explicitly import this
 *   factory; browser/Next.js code never touches it.
 *   If `NODE_CATALOG_LOADER=fs` env flag is preferred in Phase 5, Phase 5 can
 *   wire this service at its entry point — no global swap needed.
 *
 * Loader pattern lifted from `scripts/validate-units/validate-bv.ts:4648-5193`.
 */

import * as fs from 'fs';
import * as path from 'path';

import type {
  IUnitIndexEntry,
  IUnitQueryCriteria,
} from '@/services/core/types';

import {
  MISSING_FAMILY_TTL_MS,
  UNIT_CACHE_LIMIT,
  type ICanonicalUnitService,
  type IFullUnit,
} from '@/services/units/CanonicalUnitService';
import {
  mapRawIndexRows,
  type RawUnitIndexEntry,
  withPublishedModel,
} from '@/services/units/unitIndexMapper';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import {
  indexFamilies,
  parseUnitReference,
  unitFamilyKey,
  type UnitFamily,
  type UnitIndexOptions,
  type UnitLookupOptions,
} from '@/types/unit/UnitIndex';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';
import { RecentCache } from '@/utils/recentCache';
import { unitTechLabel } from '@/utils/unit/unitTechLabel';

import {
  NodeCatalogBVEnricher,
  STORED_BATTLE_VALUES,
  type UnitBVCalculator,
} from './nodeCatalogBV';

const isJestRuntime =
  typeof process !== 'undefined' &&
  (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined);

if (typeof window !== 'undefined' && !isJestRuntime) {
  throw new Error(
    'NodeCanonicalUnitService is server-only and cannot be imported into a browser bundle.',
  );
}

// =============================================================================
// Raw index shapes (matches the on-disk index.json format)
// =============================================================================

type RawIndexUnit = RawUnitIndexEntry;

/**
 * Top-level shape of `public/data/units/battlemechs/index.json`.
 */
interface RawIndexFile {
  version: string;
  generatedAt: string;
  totalUnits: number;
  units: RawIndexUnit[];
}

export interface NodeCanonicalUnitServiceOptions {
  readonly bvReportPath?: string;
  readonly bvChunkSize?: number;
  readonly calculateBV?: UnitBVCalculator;
}

export interface GetIndexWithBVOptions extends UnitIndexOptions {
  readonly bvReportPath?: string;
}

export interface GetIndexEntryOptions extends UnitLookupOptions {
  /**
   * Optional raw family index array already read from `getIndexSync`.
   * Uses `entryIndex` only when `rawIndex` is the exact cached array for that
   * family; otherwise scans `rawIndex` so mocked or replaced arrays never read
   * stale entries.
   */
  readonly rawIndex?: readonly IUnitIndexEntry[];
}

// =============================================================================
// NodeCanonicalUnitService
// =============================================================================

/**
 * Synchronous, fs-based catalog reader.
 *
 * Lifecycle:
 *   - Index and unit JSONs are loaded lazily on first access.
 *   - The parsed index is kept for the lifetime of the service instance. Of the
 *     full units only the `UNIT_CACHE_LIMIT` last used are kept, so battle
 *     values for the whole catalog do not leave every unit in memory.
 *   - No top-level side effects — nothing is read at import time.
 *
 * Thread safety: this is a single-threaded Node service; no locking is needed.
 */
export class NodeCanonicalUnitService implements ICanonicalUnitService {
  private readonly projectRoot: string;

  /**
   * Base directory for catalog data files, resolved at construction time so
   * every unit load uses a consistent absolute path rooted at cwd.
   */
  private readonly baseDir: string;

  private readonly defaultBVReportPath?: string;

  /** Cached parsed index entries (null = not yet loaded). */
  private indexCache = new Map<UnitFamily, IUnitIndexEntry[]>();

  /** First entry per id for each loaded family, built with `indexCache`. */
  private readonly entryIndex = new Map<
    UnitFamily,
    ReadonlyMap<string, IUnitIndexEntry>
  >();

  /** Families whose index file is absent (ENOENT), with the absence's expiry. */
  private readonly missingFamilies = new Map<UnitFamily, number>();

  /** Cached version stamp from the index file (populated when index loads). */
  private indexVersionCache: string | null = null;

  /** The full units last used, so repeated getById calls do not read the disk. */
  private readonly unitCache = new RecentCache<IFullUnit>(UNIT_CACHE_LIMIT);

  private readonly bvEnricher: NodeCatalogBVEnricher;

  constructor(
    /** Override base directory for testing; defaults to `process.cwd()`. */
    baseDir?: string,
    options: NodeCanonicalUnitServiceOptions = {},
  ) {
    // Resolve once so all subsequent reads use a stable absolute path.
    // Hydration explicitly ships public catalogs; tracing a dynamic project
    // root would also copy unrelated checkout contents.
    this.projectRoot = path.resolve(
      /* turbopackIgnore: true */ baseDir ?? process.cwd(),
    );
    this.baseDir = path.resolve(this.projectRoot, 'public/data/units');
    this.defaultBVReportPath = options.bvReportPath;
    this.bvEnricher = new NodeCatalogBVEnricher({
      chunkSize: options.bvChunkSize,
      calculateBV: options.calculateBV,
      // `npm run start:server` names its own file (build-api-server.mjs).
      storedValuesPath:
        process.env.STORED_BATTLE_VALUES_FILE ??
        path.join(this.projectRoot, STORED_BATTLE_VALUES),
    });
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Load and cache the raw index file from disk.
   * Called lazily by the first public method that needs index data.
   * Subsequent calls return the cached version immediately.
   */
  private loadRawIndex(family: UnitFamily): IUnitIndexEntry[] {
    const cached = this.indexCache.get(family);
    if (cached) return cached;
    const missingUntil = this.missingFamilies.get(family);
    if (missingUntil !== undefined) {
      if (Date.now() < missingUntil) return [];
      this.missingFamilies.delete(family);
    }
    let contents: string;
    try {
      contents = fs.readFileSync(
        path.join(this.baseDir, family, 'index.json'),
        'utf-8',
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.missingFamilies.set(family, Date.now() + MISSING_FAMILY_TTL_MS);
        return [];
      }
      throw error;
    }
    const rawFile = JSON.parse(contents) as RawIndexFile;
    if (!rawFile || !Array.isArray(rawFile.units))
      throw new Error('Canonical source index is invalid');
    const entries = mapRawIndexRows(rawFile.units, family);
    this.indexCache.set(family, entries);
    const byId = new Map<string, IUnitIndexEntry>();
    for (const entry of entries) {
      if (!byId.has(entry.id)) byId.set(entry.id, entry);
    }
    this.entryIndex.set(family, byId);
    if (family === 'battlemechs')
      this.indexVersionCache = rawFile.version ?? 'unknown';
    return entries;
  }

  private resolveExplicitBVReportPath(
    overridePath?: string,
  ): string | undefined {
    const reportPath = overridePath ?? this.defaultBVReportPath;
    if (reportPath === undefined) return undefined;
    return path.isAbsolute(reportPath)
      ? reportPath
      : path.resolve(this.projectRoot, reportPath);
  }

  private loadRawIndexForOptions(
    family: UnitFamily,
    strict?: boolean,
  ): readonly IUnitIndexEntry[] {
    try {
      return this.loadRawIndex(family);
    } catch (error) {
      if (strict) throw error;
      return [];
    }
  }

  private lookupLoadedIndexEntry(
    family: UnitFamily,
    id: string,
    strict?: boolean,
  ): IUnitIndexEntry | undefined {
    this.loadRawIndexForOptions(family, strict);
    return this.entryIndex.get(family)?.get(id);
  }

  private readonly lookupUnitForBV = (
    id: string,
    options: UnitLookupOptions,
  ): IFullUnit | null => this.getByIdSync(id, options);

  // ---------------------------------------------------------------------------
  // ICanonicalUnitService implementation
  // ---------------------------------------------------------------------------

  getIndexSync = (
    options: UnitIndexOptions = {},
  ): readonly IUnitIndexEntry[] => {
    const indexes = indexFamilies(options).map((family) =>
      this.loadRawIndexForOptions(family, options.strict),
    );
    return indexes.length === 1 ? itemAt(indexes, 0) : indexes.flat();
  };

  getIndexEntrySync = (
    referenceId: string,
    options: GetIndexEntryOptions = {},
  ): IUnitIndexEntry | undefined => {
    const { id, family: referenceFamily } = parseUnitReference(
      referenceId,
      options.family,
    );
    const family = referenceFamily ?? 'battlemechs';
    if (options.rawIndex !== undefined) {
      if (options.rawIndex === this.indexCache.get(family)) {
        return this.entryIndex.get(family)?.get(id);
      }
      if (options.rawIndex.length === 0) {
        return undefined;
      }
      return options.rawIndex.find((entry) => entry.id === id);
    }
    return this.lookupLoadedIndexEntry(family, id, options.strict);
  };

  getIndexSyncWithBV = (
    options: GetIndexWithBVOptions = {},
  ): readonly IUnitIndexEntry[] => {
    const families = indexFamilies(options);
    const reportPath = this.resolveExplicitBVReportPath(options.bvReportPath);
    const results = families.map((family) => {
      const raw = this.loadRawIndexForOptions(family, options.strict);
      return reportPath !== undefined
        ? this.bvEnricher.enrichFamilyWithReport(family, raw, reportPath)
        : this.bvEnricher.enrichFamilyLiveSync(
            family,
            raw,
            this.lookupUnitForBV,
          );
    });
    return results.length === 1 ? itemAt(results, 0) : results.flat();
  };

  getIndexWithBV = async (
    options: GetIndexWithBVOptions = {},
  ): Promise<readonly IUnitIndexEntry[]> => {
    const families = indexFamilies(options);
    const reportPath = this.resolveExplicitBVReportPath(options.bvReportPath);
    const rawByFamily = families.map((family) => ({
      family,
      raw: this.loadRawIndexForOptions(family, options.strict),
    }));
    if (reportPath !== undefined) {
      const results = rawByFamily.map(({ family, raw }) =>
        this.bvEnricher.enrichFamilyWithReport(family, raw, reportPath),
      );
      return results.length === 1 ? itemAt(results, 0) : results.flat();
    }
    const results: Array<readonly IUnitIndexEntry[]> = [];
    for (const { family, raw } of rawByFamily) {
      results.push(
        await this.bvEnricher.enrichFamilyLiveAsync(
          family,
          raw,
          this.lookupUnitForBV,
        ),
      );
    }
    return results.length === 1 ? itemAt(results, 0) : results.flat();
  };

  /**
   * Return all index entries. Loads and caches the index on first call.
   */
  getIndex = async (
    options: UnitIndexOptions = {},
  ): Promise<readonly IUnitIndexEntry[]> => {
    return this.getIndexSync(options);
  };

  /**
   * Return the version stamp from the catalog index file.
   * Used as a cache key by `bvCatalogPrewarmer` so the BV cache invalidates
   * automatically when the catalog regenerates with a new version.
   */
  getCatalogVersion = (): string => {
    if (this.indexVersionCache === null) {
      try {
        this.loadRawIndex('battlemechs');
      } catch (error) {
        logger.warn(
          'Canonical mech index is unreadable; version unknown',
          error,
        );
      }
    }
    return this.indexVersionCache ?? 'unknown';
  };

  /**
   * Load a single unit by id.
   * Resolves the file path from the raw index entry, reads + parses the JSON,
   * and caches the result in `unitCache` for subsequent calls.
   *
   * Returns null when the unit id is not found in the index. File read and
   * JSON errors return null for tolerant batch callers and propagate for
   * strict callers, matching the browser service's source-read boundary.
   *
   * Boundary validation (`validation-patterns` — Zod Schema Validation at I/O
   * Boundaries): unit JSON is a bundled data file, so a *schema* violation is
   * a build/data bug, not a user condition. Once the file is read and JSON-
   * parsed successfully, it is validated through the generated `UnitContract`
   * via `parseUnit`; a schema mismatch throws a `UnitContractParseError`
   * naming the offending field path, failing loud at the loader boundary
   * instead of corrupting downstream domain code with a malformed unit.
   */
  getByIdSync = (
    referenceId: string,
    options: UnitLookupOptions = {},
  ): IFullUnit | null => {
    const { id, family: referenceFamily } = parseUnitReference(
      referenceId,
      options.family,
    );
    const key = unitFamilyKey(id, referenceFamily);
    const cached = this.unitCache.get(key);
    if (cached) return cached;

    const family = referenceFamily ?? 'battlemechs';
    const entry = this.lookupLoadedIndexEntry(family, id, options.strict);
    if (!entry) {
      return null;
    }

    // Resolve the file path against the catalog base directory.
    // pattern: scripts/validate-units/validate-bv.ts:5173 `path.join(basePath, iu.path)`
    const unitFilePath = path.join(this.projectRoot, 'public', entry.filePath);

    // An indexed source failure must remain distinguishable from an absent ID
    // for strict readers. Tolerant batch callers can still skip that source.
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(fs.readFileSync(unitFilePath, 'utf-8'));
    } catch (error) {
      if (options.strict) throw error;
      return null;
    }

    // Validate the on-disk shape against `UnitContract`. `parseUnit` throws a
    // `UnitContractParseError` naming the offending field path on a schema
    // mismatch — the bundled-data "fail loud" boundary behaviour.
    parseUnit(parsedJson, entry.filePath);

    // The validated value is structurally an `IFullUnit` (the contract is a
    // permissive superset of the index shape, and `IFullUnit` carries a
    // `[key: string]: unknown` catchall). Keep the original parsed object,
    // not the schema's output, so no field coercion changes the data.
    const unit = withPublishedModel(parsedJson as IFullUnit);

    // Cache and return the parsed unit.
    this.unitCache.set(key, unit);
    return unit;
  };

  getById = async (
    id: string,
    options: UnitLookupOptions = {},
  ): Promise<IFullUnit | null> => {
    return this.getByIdSync(id, options);
  };

  /**
   * Bulk load units by id list. Returns only those that resolved successfully.
   */
  getByIds = async (
    ids: string[],
    options: UnitLookupOptions = {},
  ): Promise<IFullUnit[]> => {
    const results: IFullUnit[] = [];
    for (const id of ids) {
      const unit = await this.getById(id, options);
      if (unit !== null) {
        results.push(unit);
      }
    }
    return results;
  };

  /**
   * Filter the index by the given criteria. Mirrors the fetch-based service's
   * query() so Phase 4's random force generator can swap implementations.
   */
  query = async (
    criteria: IUnitQueryCriteria,
  ): Promise<readonly IUnitIndexEntry[]> => {
    let results = await this.getIndex({ family: criteria.family });

    if (criteria.techBase !== undefined) {
      results = results.filter((e) => unitTechLabel(e) === criteria.techBase);
    }
    if (criteria.era !== undefined) {
      results = results.filter((e) => e.era === criteria.era);
    }
    if (criteria.weightClass !== undefined) {
      results = results.filter((e) => e.weightClass === criteria.weightClass);
    }
    if (criteria.unitType !== undefined) {
      results = results.filter((e) => e.unitType === criteria.unitType);
    }
    if (criteria.minTonnage !== undefined) {
      results = results.filter((e) => e.tonnage >= criteria.minTonnage!);
    }
    if (criteria.maxTonnage !== undefined) {
      results = results.filter((e) => e.tonnage <= criteria.maxTonnage!);
    }

    return results;
  };

  /**
   * Clear all caches. Useful in tests that need fresh disk reads.
   */
  clearCache = (): void => {
    this.indexCache.clear();
    this.entryIndex.clear();
    this.missingFamilies.clear();
    this.indexVersionCache = null;
    this.bvEnricher.clear();
    this.unitCache.clear();
  };
}

// =============================================================================
// Factory
// =============================================================================

/** Singleton holder — one instance per process unless overridden. */
let _nodeServiceInstance: NodeCanonicalUnitService | null = null;

/**
 * Return the process-singleton `NodeCanonicalUnitService`.
 *
 * Option A (per design D2): this is a *separate* factory that Node CLI scripts
 * call explicitly. The fetch-based `getCanonicalUnitService()` is NOT replaced.
 * Phase 5 (CLI runner) imports and calls this when running in Node.
 */
export function getNodeCanonicalUnitService(): NodeCanonicalUnitService {
  if (!_nodeServiceInstance) {
    _nodeServiceInstance = new NodeCanonicalUnitService();
  }
  return _nodeServiceInstance;
}

/**
 * Reset the process singleton. Useful in tests that construct the service
 * with a custom `baseDir` and need a fresh instance afterward.
 */
export function resetNodeCanonicalUnitService(): void {
  _nodeServiceInstance = null;
}
