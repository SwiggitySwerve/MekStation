/** @spec openspec/specs/force-management/spec.md */
import type { IUnitIndexEntry } from '@/services/common/types';
import type { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { getEquipmentDependencyRevision } from '@/utils/construction/equipmentBV/catalogLoader';

function assertServerRuntime(): void {
  const isJestRuntime =
    typeof process !== 'undefined' &&
    (process.env.NODE_ENV === 'test' ||
      process.env.JEST_WORKER_ID !== undefined);

  if (typeof window !== 'undefined' && !isJestRuntime) {
    throw new Error(
      'ForceRepository.bvCache.server is server-only and cannot be imported into a browser bundle.',
    );
  }
}

assertServerRuntime();

const DEFAULT_MAX_ASSIGNED_ENTRIES = 128;
const DEFAULT_MAX_CATALOG_ENTRIES = 128;
const DEFAULT_MAX_BUCKET_BYTES = 2 * 1024 * 1024;

interface IBoundedBVEntry {
  readonly scope: string;
  readonly content: string;
  readonly contentBytes: number;
  readonly bv: number;
  readonly family?: UnitFamily;
}

function isCacheablePositiveBV(bv: unknown): bv is number {
  return typeof bv === 'number' && Number.isFinite(bv) && bv > 0;
}

function isPlainJsonValue(value: unknown, seen: Set<object>): boolean {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && !Object.is(value, -0);
  }
  if (typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length > 0) {
      return false;
    }
    const ownNames = Object.getOwnPropertyNames(value);
    if (ownNames.length !== value.length + 1) {
      return false;
    }
    seen.add(value);
    for (let i = 0; i < value.length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, i);
      if (
        !descriptor ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined ||
        !descriptor.enumerable
      ) {
        seen.delete(value);
        return false;
      }
      if (!isPlainJsonValue(descriptor.value, seen)) {
        seen.delete(value);
        return false;
      }
    }
    seen.delete(value);
    return true;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return false;
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    return false;
  }

  seen.add(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      !descriptor ||
      descriptor.get !== undefined ||
      descriptor.set !== undefined ||
      !descriptor.enumerable
    ) {
      seen.delete(value);
      return false;
    }
    if (!isPlainJsonValue(descriptor.value, seen)) {
      seen.delete(value);
      return false;
    }
  }
  seen.delete(value);
  return true;
}

/**
 * Losslessly serialize a live JS design object only when every reachable node is
 * a plain, acyclic JSON data value (no getters, symbols, custom prototypes,
 * undefined, NaN, Infinity, -0, or sparse/augmented arrays). Returns null to
 * force live uncached evaluation whenever content cannot be proven pure JSON.
 */
export function serializeValidatedPlainJson(value: unknown): string | null {
  if (!isPlainJsonValue(value, new Set<object>())) {
    return null;
  }
  return JSON.stringify(value);
}

class BoundedContentBVCache {
  private readonly entries = new Map<string, IBoundedBVEntry>();
  private totalContentBytes = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxContentBytes: number,
  ) {}

  get(scope: string, content: string): number | undefined {
    const key = `${scope}\0${content}`;
    const entry = this.entries.get(key);
    if (!entry || entry.scope !== scope || entry.content !== content) {
      return undefined;
    }
    // Refresh LRU order on verified full-equality hit.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.bv;
  }

  set(scope: string, content: string, bv: number, family?: UnitFamily): void {
    if (!isCacheablePositiveBV(bv)) {
      return;
    }
    const contentBytes = Buffer.byteLength(content, 'utf8');
    if (contentBytes > this.maxContentBytes) {
      return;
    }
    const key = `${scope}\0${content}`;
    const existing = this.entries.get(key);
    if (existing) {
      this.totalContentBytes -= existing.contentBytes;
      this.entries.delete(key);
    }
    while (
      this.entries.size >= this.maxEntries ||
      this.totalContentBytes + contentBytes > this.maxContentBytes
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) {
        this.totalContentBytes -= oldest.contentBytes;
      }
    }
    this.entries.set(key, { scope, content, contentBytes, bv, family });
    this.totalContentBytes += contentBytes;
  }

  evictFamily(family: UnitFamily): void {
    for (const [key, entry] of this.entries) {
      if (entry.family === family) {
        this.totalContentBytes -= entry.contentBytes;
        this.entries.delete(key);
      }
    }
  }

  clear(): void {
    this.entries.clear();
    this.totalContentBytes = 0;
  }
}

export class ForceUnitBVCache {
  private readonly assignedCache = new BoundedContentBVCache(
    DEFAULT_MAX_ASSIGNED_ENTRIES,
    DEFAULT_MAX_BUCKET_BYTES,
  );

  private readonly catalogCache = new BoundedContentBVCache(
    DEFAULT_MAX_CATALOG_ENTRIES,
    DEFAULT_MAX_BUCKET_BYTES,
  );

  private equipmentRevision: number | null = null;
  private catalogInstance: NodeCanonicalUnitService | null = null;
  private readonly catalogFamilyIndexes = new Map<
    UnitFamily,
    readonly IUnitIndexEntry[]
  >();

  private syncEquipmentRevision(): number {
    const current = getEquipmentDependencyRevision();
    if (this.equipmentRevision !== current) {
      this.assignedCache.clear();
      this.catalogCache.clear();
      this.equipmentRevision = current;
    }
    return current;
  }

  private syncCatalogContext(
    catalog: NodeCanonicalUnitService,
    family: UnitFamily,
    index: readonly IUnitIndexEntry[],
  ): void {
    if (this.catalogInstance !== catalog) {
      this.catalogCache.clear();
      this.catalogFamilyIndexes.clear();
      this.catalogInstance = catalog;
    }
    if (this.catalogFamilyIndexes.get(family) !== index) {
      this.catalogCache.evictFamily(family);
      this.catalogFamilyIndexes.set(family, index);
    }
  }

  getAssignedBV(scope: string, exactJson: string): number | undefined {
    this.syncEquipmentRevision();
    return this.assignedCache.get(scope, exactJson);
  }

  setAssignedBV(
    scope: string,
    exactJson: string,
    bv: number,
    expectedRevision?: number,
  ): void {
    const currentRevision = this.syncEquipmentRevision();
    if (
      expectedRevision !== undefined &&
      currentRevision !== expectedRevision
    ) {
      return;
    }
    this.assignedCache.set(scope, exactJson, bv);
  }

  getCatalogBV(
    catalog: NodeCanonicalUnitService,
    family: UnitFamily,
    index: readonly IUnitIndexEntry[],
    scope: string,
    exactJson: string,
  ): number | undefined {
    this.syncEquipmentRevision();
    this.syncCatalogContext(catalog, family, index);
    return this.catalogCache.get(scope, exactJson);
  }

  setCatalogBV(
    catalog: NodeCanonicalUnitService,
    family: UnitFamily,
    index: readonly IUnitIndexEntry[],
    scope: string,
    exactJson: string,
    bv: number,
    expectedRevision?: number,
  ): void {
    const currentRevision = this.syncEquipmentRevision();
    if (
      expectedRevision !== undefined &&
      currentRevision !== expectedRevision
    ) {
      return;
    }
    this.syncCatalogContext(catalog, family, index);
    this.catalogCache.set(scope, exactJson, bv, family);
  }

  clear(): void {
    this.assignedCache.clear();
    this.catalogCache.clear();
    this.equipmentRevision = null;
    this.catalogInstance = null;
    this.catalogFamilyIndexes.clear();
  }
}
