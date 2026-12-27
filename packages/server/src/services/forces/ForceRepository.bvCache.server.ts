import { hash } from 'node:crypto';

import type { IUnitIndexEntry } from '@/services/core/types';
import type { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { getEquipmentDependencyRevision } from '@/utils/construction/equipmentBV/catalogLoader';
import { RecentCache } from '@/utils/recentCache';

// A list reads its units in the same order every time, so a limit below the
// number of different units drops each value just before it is needed again.
// Only a digest is kept per value: a full cache holds a few MB.
const MAX_ENTRIES = 16_384;

function isCacheablePositiveBV(bv: unknown): bv is number {
  return typeof bv === 'number' && Number.isFinite(bv) && bv > 0;
}

/** Battle Values by scope and the SHA-256 of the exact content they came from. */
class ContentBVCache {
  private readonly values: RecentCache<number>;

  constructor(maxEntries: number) {
    this.values = new RecentCache<number>(maxEntries);
  }

  get(scope: string, content: string): number | undefined {
    return this.values.get(contentKey(scope, content));
  }

  set(scope: string, content: string, bv: number): void {
    if (isCacheablePositiveBV(bv)) {
      this.values.set(contentKey(scope, content), bv);
    }
  }

  clear(): void {
    this.values.clear();
  }
}

function contentKey(scope: string, content: string): string {
  return `${scope}\0${hash('sha256', content)}`;
}

interface ICatalogFamilyValues {
  readonly index: readonly IUnitIndexEntry[];
  readonly values: ContentBVCache;
}

export class ForceUnitBVCache {
  /** Designs stored as JSON: saved designs and campaign units as built. */
  private readonly designCache: ContentBVCache;
  private readonly catalogFamilies = new Map<
    UnitFamily,
    ICatalogFamilyValues
  >();

  private equipmentRevision: number | null = null;
  private catalogInstance: NodeCanonicalUnitService | null = null;

  constructor(private readonly maxEntries: number = MAX_ENTRIES) {
    this.designCache = new ContentBVCache(maxEntries);
  }

  private syncEquipmentRevision(): number {
    const current = getEquipmentDependencyRevision();
    if (this.equipmentRevision !== current) {
      this.designCache.clear();
      this.catalogFamilies.clear();
      this.equipmentRevision = current;
    }
    return current;
  }

  /** The family's values, empty again after a new catalog or index. */
  private catalogValues(
    catalog: NodeCanonicalUnitService,
    family: UnitFamily,
    index: readonly IUnitIndexEntry[],
  ): ContentBVCache {
    if (this.catalogInstance !== catalog) {
      this.catalogFamilies.clear();
      this.catalogInstance = catalog;
    }
    const known = this.catalogFamilies.get(family);
    if (known?.index === index) return known.values;
    const values = new ContentBVCache(this.maxEntries);
    this.catalogFamilies.set(family, { index, values });
    return values;
  }

  getDesignBV(scope: string, exactJson: string): number | undefined {
    this.syncEquipmentRevision();
    return this.designCache.get(scope, exactJson);
  }

  setDesignBV(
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
    this.designCache.set(scope, exactJson, bv);
  }

  getCatalogBV(
    catalog: NodeCanonicalUnitService,
    family: UnitFamily,
    index: readonly IUnitIndexEntry[],
    scope: string,
    exactJson: string,
  ): number | undefined {
    this.syncEquipmentRevision();
    return this.catalogValues(catalog, family, index).get(scope, exactJson);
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
    this.catalogValues(catalog, family, index).set(scope, exactJson, bv);
  }

  clear(): void {
    this.designCache.clear();
    this.catalogFamilies.clear();
    this.equipmentRevision = null;
    this.catalogInstance = null;
  }
}

/** The one cache behind every unit value of the force repository. */
export const unitBVCache = new ForceUnitBVCache();
