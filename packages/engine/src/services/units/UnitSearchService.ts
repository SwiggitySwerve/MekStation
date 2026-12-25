/**
 * Unit Search Service
 *
 * One list of every canonical and custom unit, looked up by family and id.
 */

import type { ICustomUnitIndexEntry } from '@/types/persistence/UnitPersistence';

import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import {
  formatUnitReference,
  isUnitFamily,
  matchesUnitFamily,
  parseUnitReference,
  unitFamilyKey,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { isAtHomeDoor } from '@/utils/browserPage';
import { loadTogether, sharePending } from '@/utils/loadTogether';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { IUnitIndexEntry } from '../core/types';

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

function normalizeIndexEntry(unit: IUnitIndexEntry): IUnitIndexEntry {
  const reference = resolveEntryReference(unit);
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

/** A saved design as the unit list shows it, with its family. */
function customIndexEntry(customUnit: ICustomUnitIndexEntry): IUnitIndexEntry {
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
  const bv = resolveOptionalBV(
    customEntry.bv,
    unitFamilyKey(reference.id, reference.family),
  );
  return {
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
}

/** What a force shows of a unit. */
export type UnitLabel = Pick<IUnitIndexEntry, 'name' | 'tonnage' | 'bv'>;

const listSavedDesigns = sharePending(() => customUnitApiService.list());

/** One stock unit from its own file, or undefined when the catalog has none. */
const readStockLabel = sharePending(
  async (ref: string): Promise<UnitLabel | undefined> => {
    if (isCustomCombatReference(ref)) return undefined;
    const { id, family = 'battlemechs' } = parseUnitReference(ref);
    const response = await fetch(
      `/api/units?id=${encodeURIComponent(id)}&family=${family}`,
    );
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { data } = (await response.json()) as {
      data?: { chassis?: unknown; model?: unknown; tonnage?: number };
    };
    if (typeof data?.chassis !== 'string' || typeof data.model !== 'string')
      throw new Error(`Invalid unit data for ${ref}`);
    return {
      name: composeUnitName(data.chassis, data.model),
      // Infantry has no tonnage in its file and 0 in the list.
      tonnage: data.tonnage ?? 0,
    };
  },
);

/** The units alone, without the lists; undefined when one of them is unknown. */
async function readLabels(
  refs: readonly string[],
): Promise<ReadonlyMap<string, UnitLabel> | undefined> {
  const labels = new Map<string, UnitLabel>();
  const stock = await loadTogether(refs, readStockLabel);
  for (const [index, ref] of refs.entries()) {
    const label = stock[index];
    if (label) labels.set(ref, label);
  }
  if (labels.size < refs.length)
    for (const saved of await listSavedDesigns()) {
      const unit = customIndexEntry(saved);
      const ref = formatUnitReference(unit.id, unit.family);
      if (refs.includes(ref)) labels.set(ref, unit);
    }
  return labels.size === refs.length ? labels : undefined;
}

/**
 * Unit Search Service implementation
 */
export class UnitSearchService {
  private allUnits: Map<string, IUnitIndexEntry> = new Map();
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  /**
   * Load the index. Concurrent callers share one in-flight load (React
   * StrictMode runs a mount effect twice), so the units are fetched once.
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
   * The actual load — only ever one in flight (see initialize()).
   */
  private async doInitialize(): Promise<void> {
    // Build the full map locally and commit it at the end so failed or in-flight
    // loads never leak partial canonical state.
    const nextAllUnits = new Map<string, IUnitIndexEntry>();

    // Load canonical units. Strict, so a family that fails to load rejects
    // this run and the next initialize() tries again.
    const canonicalUnits = await getCanonicalUnitService().getIndex({
      family: 'all',
      strict: true,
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
      const unit = customIndexEntry(customUnit);
      nextAllUnits.set(unitFamilyKey(unit.id, unit.family), unit);
    }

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
   * Every unit there is, or, when that list cannot be read completely, the
   * stock units that can be.
   */
  listUnits = async (): Promise<{
    readonly units: readonly IUnitIndexEntry[];
    readonly complete: boolean;
  }> => {
    try {
      await this.initialize();
      return { units: this.getAllUnits('all'), complete: true };
    } catch {
      const units = await getCanonicalUnitService().getIndex({ family: 'all' });
      return { units, complete: false };
    }
  };

  /**
   * What a force shows of these units, by normalized reference; unknown ones
   * are left out. Reads only these units, and every list when one of them is
   * unknown. A home door lets its guests read only the lists (homeDoorCampaign.ts).
   */
  getLabels = async (
    refs: readonly string[],
  ): Promise<ReadonlyMap<string, UnitLabel>> => {
    if (!this.initialized && !isAtHomeDoor()) {
      const labels = await readLabels(refs).catch(() => undefined);
      if (labels) return labels;
    }
    const wanted = new Set(refs);
    const { units } = await this.listUnits();
    return new Map(
      units
        .map(
          (unit) => [formatUnitReference(unit.id, unit.family), unit] as const,
        )
        .filter(([ref]) => wanted.has(ref)),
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
   * Load the index again from scratch
   */
  rebuildIndex = async (): Promise<void> => {
    this.initialized = false;
    this.allUnits.clear();
    await this.initialize();
  };
}

// Singleton instance
export const unitSearchService = new UnitSearchService();
