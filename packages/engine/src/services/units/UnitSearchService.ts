/**
 * Unit Search Service
 *
 * MiniSearch-powered full-text search across all units.
 *
 * @spec openspec/specs/unit-services/spec.md
 */

import MiniSearch from 'minisearch';

import {
  isUnitFamily,
  matchesUnitFamily,
  parseUnitReference,
  unitFamilyKey,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

import { IUnitIndexEntry, ISearchOptions } from '../common/types';
import { getCanonicalUnitService } from './CanonicalUnitService';
import { customUnitApiService } from './CustomUnitApiService';
import { getFamilyForUnitType } from './unitLoaderService/definitionTypes';

function assertValidLookupFamily(family: UnitFamily | undefined): void {
  if (family !== undefined && !isUnitFamily(family)) {
    throw new Error(`Invalid unit family: ${String(family)}`);
  }
}

function assertValidFamilyFilter(family: UnitFamily | 'all' | undefined): void {
  if (family !== undefined && family !== 'all' && !isUnitFamily(family)) {
    throw new Error(`Invalid unit family: ${String(family)}`);
  }
}

function resolveEntryReference(
  entry: {
    readonly id: string;
    readonly family?: unknown;
    readonly unitType?: unknown;
  },
  options: { readonly rejectUnitTypeConflict?: boolean } = {},
): Pick<IUnitIndexEntry, 'id' | 'family'> {
  let explicitFamily: UnitFamily | undefined;
  if (entry.family !== undefined) {
    if (!isUnitFamily(entry.family)) {
      throw new Error(
        `Invalid unit family for "${entry.id}": ${String(entry.family)}`,
      );
    }
    explicitFamily = entry.family;
  }

  const unitTypeFamily =
    typeof entry.unitType === 'string' && entry.unitType.trim().length > 0
      ? getFamilyForUnitType(entry.unitType)
      : undefined;

  if (
    options.rejectUnitTypeConflict &&
    explicitFamily !== undefined &&
    unitTypeFamily !== undefined &&
    explicitFamily !== unitTypeFamily
  ) {
    throw new Error(
      `Unit "${entry.id}" family "${explicitFamily}" conflicts with unitType "${String(entry.unitType)}" (${unitTypeFamily})`,
    );
  }

  const parsed = parseUnitReference(entry.id, explicitFamily ?? unitTypeFamily);
  return {
    id: parsed.id,
    ...(parsed.family && parsed.family !== 'battlemechs'
      ? { family: parsed.family }
      : {}),
  };
}

function resolveOptionalBV(bv: unknown, unitKey: string): number | undefined {
  if (bv === undefined) {
    return undefined;
  }
  if (typeof bv !== 'number' || !Number.isFinite(bv) || bv < 0) {
    throw new Error(`Invalid BV for unit ${unitKey}: ${String(bv)}`);
  }
  return bv === 0 ? 0 : bv;
}

function normalizeIndexEntry(
  unit: IUnitIndexEntry,
  options: { readonly rejectUnitTypeConflict?: boolean } = {},
): IUnitIndexEntry {
  const reference = resolveEntryReference(unit, options);
  const key = unitFamilyKey(reference.id, reference.family);
  const bv = resolveOptionalBV(unit.bv, key);
  const needsUpdate =
    reference.id !== unit.id ||
    reference.family !== unit.family ||
    bv !== unit.bv;
  if (!needsUpdate) {
    return unit;
  }
  const normalized: IUnitIndexEntry = {
    ...unit,
    id: reference.id,
    ...(reference.family ? { family: reference.family } : {}),
    ...(bv !== undefined ? { bv } : {}),
  };
  if (reference.family === undefined && 'family' in normalized) {
    const rest = { ...normalized };
    delete (rest as { family?: UnitFamily }).family;
    return rest;
  }
  return normalized;
}

/**
 * Unit search service interface
 */
export interface IUnitSearchService {
  initialize(): Promise<void>;
  getAllUnits(family?: UnitFamily | 'all'): readonly IUnitIndexEntry[];
  getUnitById(id: string, family?: UnitFamily): IUnitIndexEntry | undefined;
  search(query: string, options?: ISearchOptions): IUnitIndexEntry[];
  addToIndex(unit: IUnitIndexEntry): void;
  removeFromIndex(id: string, family?: UnitFamily): void;
  rebuildIndex(): Promise<void>;
}

/**
 * Unit Search Service implementation
 */
export class UnitSearchService implements IUnitSearchService {
  private searchIndex: MiniSearch<IUnitIndexEntry> | null = null;
  private allUnits: Map<string, IUnitIndexEntry> = new Map();
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  /**
   * Initialize the search index.
   *
   * Concurrent callers share ONE in-flight initialization. Without this
   * guard, two overlapping calls (e.g. React StrictMode running a mount
   * effect twice) each created a MiniSearch instance and both `addAll`'d
   * the full unit list onto whichever instance won the `this.searchIndex`
   * assignment — MiniSearch then threw "duplicate ID <first-unit>"
   * (e2e triage RC16, force.spec dev-overlay interception).
   */
  initialize = async (): Promise<void> => {
    if (this.initialized) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this.doInitialize();
    try {
      await this.initPromise;
    } finally {
      // Clear the latch so a future rebuildIndex() can re-run init.
      this.initPromise = null;
    }
  };

  /**
   * The actual index build — only ever one in flight (see initialize()).
   */
  private async doInitialize(): Promise<void> {
    // Build the full index locally and commit atomically so failed or in-flight
    // loads never leak partial canonical state.
    const nextSearchIndex = new MiniSearch<IUnitIndexEntry>({
      extractField: (unit, field) =>
        field === 'id'
          ? unitFamilyKey(unit.id, unit.family)
          : unit[field as keyof IUnitIndexEntry],
      fields: ['name', 'chassis', 'variant'],
      storeFields: [
        'name',
        'chassis',
        'variant',
        'tonnage',
        'techBase',
        'era',
        'weightClass',
        'unitType',
        'filePath',
      ],
      searchOptions: {
        boost: { name: 2, chassis: 1.5 },
        fuzzy: 0.2,
        prefix: true,
      },
    });
    const nextAllUnits = new Map<string, IUnitIndexEntry>();

    // Load canonical units
    const canonicalUnits = await getCanonicalUnitService().getIndex({
      family: 'all',
    });
    for (const unit of canonicalUnits) {
      const normalized = normalizeIndexEntry(unit);
      nextAllUnits.set(
        unitFamilyKey(normalized.id, normalized.family),
        normalized,
      );
    }

    // Load custom units from API
    const customUnits = await customUnitApiService.list();
    for (const customUnit of customUnits) {
      const customEntry = customUnit as typeof customUnit & {
        readonly family?: unknown;
        readonly bv?: unknown;
      };
      const reference = resolveEntryReference(
        {
          id: customEntry.id,
          family: customEntry.family,
          unitType: customEntry.unitType,
        },
        { rejectUnitTypeConflict: true },
      );
      const key = unitFamilyKey(reference.id, reference.family);
      const bv = resolveOptionalBV(customEntry.bv, key);

      // Transform custom unit to IUnitIndexEntry format while preserving family identity
      const unit: IUnitIndexEntry = {
        ...(reference.family ? { family: reference.family } : {}),
        id: reference.id,
        name: `${customUnit.chassis} ${customUnit.variant}`,
        chassis: customUnit.chassis,
        variant: customUnit.variant,
        tonnage: customUnit.tonnage,
        techBase: customUnit.techBase,
        era: customUnit.era,
        weightClass: customUnit.weightClass,
        unitType: customUnit.unitType as IUnitIndexEntry['unitType'],
        filePath: '', // Custom units don't have file paths
        ...(bv !== undefined ? { bv } : {}),
      };
      nextAllUnits.set(key, unit);
    }

    // Add all to search index and commit atomically
    nextSearchIndex.addAll(Array.from(nextAllUnits.values()));
    this.searchIndex = nextSearchIndex;
    this.allUnits = nextAllUnits;
    this.initialized = true;
  }

  /**
   * Return the complete canonical and custom unit index after initialization.
   * The map is populated incrementally while initialization runs, so callers
   * must not observe it until the full merged index is ready.
   */
  getAllUnits = (family?: UnitFamily | 'all'): readonly IUnitIndexEntry[] => {
    assertValidFamilyFilter(family);
    if (!this.initialized) {
      return [];
    }

    return Array.from(this.allUnits.values()).filter((unit) =>
      matchesUnitFamily(unit, family),
    );
  };

  /**
   * Resolve one entry from the complete canonical and custom unit index.
   */
  getUnitById = (
    id: string,
    family?: UnitFamily,
  ): IUnitIndexEntry | undefined => {
    assertValidLookupFamily(family);
    const reference = parseUnitReference(id, family);
    if (!this.initialized) {
      return undefined;
    }

    return this.allUnits.get(unitFamilyKey(reference.id, reference.family));
  };

  /**
   * Search units by query string
   */
  search = (query: string, options?: ISearchOptions): IUnitIndexEntry[] => {
    assertValidFamilyFilter(options?.family);
    if (!this.initialized || !this.searchIndex) {
      return [];
    }

    const searchOptions = {
      fuzzy: options?.fuzzy ?? 0.2,
      prefix: true,
      fields: options?.fields as string[] | undefined,
    };

    const results = this.searchIndex.search(query, searchOptions);

    let units = results
      .map((result) => this.allUnits.get(result.id))
      .filter(
        (unit): unit is IUnitIndexEntry =>
          unit !== undefined && matchesUnitFamily(unit, options?.family),
      );

    if (options?.limit !== undefined) {
      units = units.slice(0, options.limit);
    }

    return units;
  };

  /**
   * Add a unit to the search index
   */
  addToIndex = (unit: IUnitIndexEntry): void => {
    const normalized = normalizeIndexEntry(unit, {
      rejectUnitTypeConflict: true,
    });
    if (!this.initialized || !this.searchIndex) {
      return;
    }

    // Remove if exists (for updates)
    const key = unitFamilyKey(normalized.id, normalized.family);
    if (this.allUnits.has(key)) {
      this.searchIndex.discard(key);
    }

    this.allUnits.set(key, normalized);
    this.searchIndex.add(normalized);
  };

  /**
   * Remove a unit from the search index
   */
  removeFromIndex = (id: string, family?: UnitFamily): void => {
    assertValidLookupFamily(family);
    const reference = parseUnitReference(id, family);
    const key = unitFamilyKey(reference.id, reference.family);
    if (!this.initialized || !this.searchIndex || !this.allUnits.has(key)) {
      return;
    }

    this.searchIndex.discard(key);
    this.allUnits.delete(key);
  };

  /**
   * Rebuild the entire search index
   */
  rebuildIndex = async (): Promise<void> => {
    this.initialized = false;
    this.searchIndex = null;
    this.allUnits.clear();
    await this.initialize();
  };
}

// Singleton instance
export const unitSearchService = new UnitSearchService();
