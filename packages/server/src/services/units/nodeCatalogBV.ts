/**
 * Node-only catalog Battle Value (BV) enrichment helper.
 *
 * Single computation owner behind both synchronous (`getIndexSyncWithBV`) and
 * chunked asynchronous (`getIndexWithBV`) catalog enrichment in
 * `NodeCanonicalUnitService`.
 *
 * - Computes live BV through family-qualified `getByIdSync`: `calculateUnitBV`
 *   for every family a battle or force can use, `calculateLookUpUnitBV` for the
 *   look-up only families, which stay out of `calculateUnitBV`.
 * - Preserves valid `0` BV and emits `undefined` (unavailable) for invalid or
 *   unresolved definitions, overwriting any stale index BV without mutating
 *   the raw index.
 * - Caches live results by unit and family until the equipment revision changes
 *   or `clear()` runs. Concurrent requests share each family's pending work,
 *   which yields between chunks to keep the Node event loop responsive.
 * - A built server first reads the values this same code worked out during the
 *   build (`storeBattleValues.ts`). Its catalog files never change, and a unit
 *   without a stored value is still calculated. `npm run start:server` reads the
 *   same values. The development server does not: its code and catalog change
 *   while it runs, and stored values would then be wrong without a sign.
 * - Preserves explicit custom `bvReportPath` callers while retiring automatic
 *   `scripts/data-migration/megamek-bv-cache.json` reads.
 */

import * as fs from 'fs';

import type { IUnitIndexEntry } from '@/services/core/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import {
  buildBVReportLookupFromJson,
  isValidCatalogBV,
  lookupReportedBV,
  normalizeValidBV,
  resolveCatalogEntryIdentity,
  resolveExplicitReportPath,
} from '@/services/units/catalogBVReport';
import {
  isLookUpOnlyFamily,
  type UnitFamily,
  type UnitLookupOptions,
} from '@/types/unit/UnitIndex';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { getEquipmentDependencyRevision } from '@/utils/construction/equipmentBV/catalogLoader';
import {
  calculateLookUpUnitBV,
  type ILookUpUnitBVFacts,
} from '@/utils/construction/lookUpUnitBV';

const isJestRuntime =
  typeof process !== 'undefined' &&
  (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined);

if (typeof window !== 'undefined' && !isJestRuntime) {
  throw new Error(
    'nodeCatalogBV is server-only and cannot be imported into a browser bundle.',
  );
}

export type UnitDefinitionLookup = (
  id: string,
  options: UnitLookupOptions,
) => IFullUnit | null;

export type UnitBVCalculator = (source: unknown) => number;

export type ChunkYielder = () => Promise<void>;

export interface NodeCatalogBVEnricherOptions {
  readonly chunkSize?: number;
  readonly calculateBV?: UnitBVCalculator;
  readonly yieldChunk?: ChunkYielder;
  /** The values stored for this code and catalog; the file may not exist. */
  readonly storedValuesPath?: string;
}

/** Written into the root of a built server's image by `storeBattleValues.ts`. */
export const STORED_BATTLE_VALUES = 'battle-values.json';

const DEFAULT_BV_CHUNK_SIZE = 32;
// An entry can take much longer than its neighbors. Check elapsed time at
// unit boundaries so unrelated requests get a turn during a cold catalog load.
const ASYNC_BV_SLICE_MS = 8;

export { isValidCatalogBV };

function normalizeChunkSize(chunkSize?: number): number {
  if (
    typeof chunkSize === 'number' &&
    Number.isFinite(chunkSize) &&
    chunkSize >= 1
  ) {
    return Math.floor(chunkSize);
  }
  return DEFAULT_BV_CHUNK_SIZE;
}

function defaultYieldChunk(): Promise<void> {
  if (typeof setImmediate === 'function') {
    return new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function readBVReportLookup(bvReportPath: string): ReadonlyMap<string, number> {
  const explicitReportPath = resolveExplicitReportPath(bvReportPath);
  if (explicitReportPath === undefined) {
    return new Map<string, number>();
  }
  try {
    if (!fs.existsSync(explicitReportPath)) {
      return new Map<string, number>();
    }
    return buildBVReportLookupFromJson(
      fs.readFileSync(explicitReportPath, 'utf-8'),
    );
  } catch {
    // Graceful fallback: a missing or malformed explicit report leaves raw
    // index BV values untouched instead of failing the caller.
    return new Map<string, number>();
  }
}

/** Unavailable, never partial, while an item of the unit has no known value. */
function lookUpBV(unit: ILookUpUnitBVFacts): number | undefined {
  const value = calculateLookUpUnitBV(unit);
  return 'bv' in value ? value.bv : undefined;
}

/** The build's values by `family:id`, or none outside a built server. */
function readStoredValues(
  file: string | undefined,
): ReadonlyMap<string, unknown> {
  if (file === undefined || !fs.existsSync(file)) return new Map();
  const stored: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
  return new Map(Object.entries(stored ?? {}));
}

interface CachedEnrichedFamily {
  readonly raw: readonly IUnitIndexEntry[];
  readonly enriched: IUnitIndexEntry[];
}

interface InFlightEnrichedFamily {
  readonly raw: readonly IUnitIndexEntry[];
  readonly token: object;
  readonly promise: Promise<IUnitIndexEntry[]>;
}

export class NodeCatalogBVEnricher {
  private readonly chunkSize: number;
  private readonly calculateBV: UnitBVCalculator;
  private readonly yieldChunk: ChunkYielder;
  private readonly storedValuesPath?: string;

  /** Read once, by the first unit that needs a value. */
  private storedValues?: ReadonlyMap<string, unknown>;

  /** Per-(family, id) live BV cache; `undefined` caches unavailable units too. */
  private readonly liveBVCache = new Map<string, number | undefined>();

  /** Per-family enriched live catalog arrays keyed to their exact raw index. */
  private readonly liveFamilyCache = new Map<
    UnitFamily,
    CachedEnrichedFamily
  >();

  /** In-flight cold async loads per family for concurrent deduplication. */
  private readonly inFlightLiveFamily = new Map<
    UnitFamily,
    InFlightEnrichedFamily
  >();

  /** Explicit custom `bvReportPath` parsed lookup cache. */
  private readonly reportLookupCache = new Map<
    string,
    ReadonlyMap<string, number>
  >();

  /** Explicit custom `bvReportPath` enriched family arrays. */
  private readonly reportIndexCache = new Map<string, CachedEnrichedFamily>();

  /** Incremented on `clear()` or equipment revision changes so stale in-flight work cannot pollute caches. */
  private cacheGeneration = 0;

  /** Last observed passive equipment dependency revision for live BV caches. */
  private equipmentRevision: number = getEquipmentDependencyRevision();

  constructor(options: NodeCatalogBVEnricherOptions = {}) {
    this.chunkSize = normalizeChunkSize(options.chunkSize);
    this.calculateBV = options.calculateBV ?? calculateUnitBV;
    this.yieldChunk = options.yieldChunk ?? defaultYieldChunk;
    this.storedValuesPath = options.storedValuesPath;
  }

  private syncEquipmentDependency(): number {
    const currentRevision = getEquipmentDependencyRevision();
    if (this.equipmentRevision !== currentRevision) {
      this.cacheGeneration += 1;
      this.liveBVCache.clear();
      this.liveFamilyCache.clear();
      this.inFlightLiveFamily.clear();
      this.equipmentRevision = currentRevision;
    }
    return currentRevision;
  }

  private isCurrentLiveGeneration(
    generation: number,
    equipmentRevision: number,
  ): boolean {
    return (
      this.cacheGeneration === generation &&
      getEquipmentDependencyRevision() === equipmentRevision
    );
  }

  private resolveEntryLiveBV(
    family: UnitFamily,
    entry: IUnitIndexEntry,
    getByIdSync: UnitDefinitionLookup,
    generation: number,
    equipmentRevision: number,
  ): { readonly bv: number | undefined; readonly computed: boolean } {
    const identity = resolveCatalogEntryIdentity(entry, family);
    if (
      this.isCurrentLiveGeneration(generation, equipmentRevision) &&
      this.liveBVCache.has(identity.key)
    ) {
      return { bv: this.liveBVCache.get(identity.key), computed: false };
    }

    this.storedValues ??= readStoredValues(this.storedValuesPath);
    const stored = this.storedValues.get(identity.key);
    if (isValidCatalogBV(stored)) return { bv: stored, computed: false };

    let bv: number | undefined;
    try {
      const definition = getByIdSync(identity.id, { family: identity.family });
      if (definition !== null) {
        bv = normalizeValidBV(
          isLookUpOnlyFamily(family)
            ? lookUpBV(definition as ILookUpUnitBVFacts)
            : this.calculateBV(definition),
        );
      }
    } catch {
      bv = undefined;
    }

    if (this.isCurrentLiveGeneration(generation, equipmentRevision)) {
      this.liveBVCache.set(identity.key, bv);
    }
    return { bv, computed: true };
  }

  private getReportLookup(bvReportPath: string): ReadonlyMap<string, number> {
    const cached = this.reportLookupCache.get(bvReportPath);
    if (cached) return cached;
    const lookup = readBVReportLookup(bvReportPath);
    this.reportLookupCache.set(bvReportPath, lookup);
    return lookup;
  }

  enrichFamilyLiveSync(
    family: UnitFamily,
    raw: readonly IUnitIndexEntry[],
    getByIdSync: UnitDefinitionLookup,
  ): readonly IUnitIndexEntry[] {
    if (raw.length === 0) return raw;
    const equipmentRevision = this.syncEquipmentDependency();
    const cached = this.liveFamilyCache.get(family);
    if (cached && cached.raw === raw) return cached.enriched;

    const generation = this.cacheGeneration;
    const enriched: IUnitIndexEntry[] = new Array(raw.length);
    for (const [i, entry] of raw.entries()) {
      const { bv } = this.resolveEntryLiveBV(
        family,
        entry,
        getByIdSync,
        generation,
        equipmentRevision,
      );
      enriched[i] = { ...entry, bv };
    }

    if (this.isCurrentLiveGeneration(generation, equipmentRevision)) {
      this.liveFamilyCache.set(family, { raw, enriched });
    }
    return enriched;
  }

  enrichFamilyLiveAsync(
    family: UnitFamily,
    raw: readonly IUnitIndexEntry[],
    getByIdSync: UnitDefinitionLookup,
  ): Promise<readonly IUnitIndexEntry[]> {
    if (raw.length === 0) return Promise.resolve(raw);
    const equipmentRevision = this.syncEquipmentDependency();
    const cached = this.liveFamilyCache.get(family);
    if (cached && cached.raw === raw) return Promise.resolve(cached.enriched);

    const inFlight = this.inFlightLiveFamily.get(family);
    if (inFlight && inFlight.raw === raw) return inFlight.promise;

    const generation = this.cacheGeneration;
    const token = {};
    let settled = false;
    const promise = (async (): Promise<IUnitIndexEntry[]> => {
      try {
        const enriched: IUnitIndexEntry[] = new Array(raw.length);
        let computedInChunk = 0;
        let deadline = performance.now() + ASYNC_BV_SLICE_MS;

        for (const [i, entry] of raw.entries()) {
          const { bv, computed } = this.resolveEntryLiveBV(
            family,
            entry,
            getByIdSync,
            generation,
            equipmentRevision,
          );
          enriched[i] = { ...entry, bv };
          if (!computed) continue;
          computedInChunk += 1;
          if (
            i + 1 < raw.length &&
            (computedInChunk >= this.chunkSize || performance.now() >= deadline)
          ) {
            computedInChunk = 0;
            await this.yieldChunk();
            deadline = performance.now() + ASYNC_BV_SLICE_MS;
          }
        }

        if (this.isCurrentLiveGeneration(generation, equipmentRevision)) {
          const existing = this.liveFamilyCache.get(family);
          if (existing && existing.raw === raw) {
            return existing.enriched;
          }
          this.liveFamilyCache.set(family, { raw, enriched });
        }
        return enriched;
      } finally {
        settled = true;
        const current = this.inFlightLiveFamily.get(family);
        if (current && current.token === token) {
          this.inFlightLiveFamily.delete(family);
        }
      }
    })();

    if (!settled) {
      this.inFlightLiveFamily.set(family, { raw, token, promise });
    }
    return promise;
  }

  enrichFamilyWithReport(
    family: UnitFamily,
    raw: readonly IUnitIndexEntry[],
    bvReportPath: string,
  ): readonly IUnitIndexEntry[] {
    if (raw.length === 0) return raw;
    const explicitReportPath = resolveExplicitReportPath(bvReportPath);
    if (explicitReportPath === undefined) {
      return raw.map((entry): IUnitIndexEntry => ({ ...entry }));
    }
    const cacheKey = `${family}:report:${explicitReportPath}`;
    const cached = this.reportIndexCache.get(cacheKey);
    if (cached && cached.raw === raw) return cached.enriched;

    const reportLookup = this.getReportLookup(explicitReportPath);
    const enriched = raw.map((entry): IUnitIndexEntry => {
      const reportBV = lookupReportedBV(reportLookup, entry, family);
      return {
        ...entry,
        bv: reportBV ?? entry.bv,
      };
    });

    this.reportIndexCache.set(cacheKey, { raw, enriched });
    return enriched;
  }

  clear(): void {
    this.cacheGeneration += 1;
    this.equipmentRevision = getEquipmentDependencyRevision();
    this.liveBVCache.clear();
    this.liveFamilyCache.clear();
    this.inFlightLiveFamily.clear();
    this.reportLookupCache.clear();
    this.reportIndexCache.clear();
  }
}
