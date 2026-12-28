import type { EquipmentCatalogEntry, RawCatalogFile } from './types';
/**
 * Equipment BV Resolver - Catalog Loading
 *
 * Loads and caches equipment catalog data from bundled JSON files.
 * Provides initialization and reset functions for testing and browser contexts.
 */

import capitalBVFacts from '../capital-bv.json';
import { isNativeMegaMekMiscAmmoId } from '../catalogWeight';
import { resolveRegistryId } from '../equipmentBVCatalogData';
import {
  AMMUNITION_CATALOG_FILES,
  ELECTRONICS_CATALOG_FILES,
  MISCELLANEOUS_CATALOG_FILES,
  NAME_MAPPINGS_DATA,
  WEAPON_CATALOG_FILES,
} from '../equipmentBVCatalogData';
import {
  createTrackedNameMappings,
  type ITrackedNameMappingsHandle,
  lowerMappingEntries,
  TrackedEquipmentCatalog,
  TrackedLowerMappings,
} from './catalogTracking';
import {
  BV_MOUNT_QUALIFIERS,
  BV_MOUNT_MARKERS,
  BV_AMMO_QUANTITY,
} from './normalizationPatterns';

let equipmentDependencyRevision = 0;

function bumpEquipmentDependencyRevision(): void {
  equipmentDependencyRevision += 1;
}

/**
 * Single passive revision owner for all mutable equipment/ammunition catalogs
 * and alias maps. Reading this revision never triggers lazy catalog loading.
 */
export function getEquipmentDependencyRevision(): number {
  return equipmentDependencyRevision;
}

let catalogCache: TrackedEquipmentCatalog | null = null;

/** Memoize a derived index only for catalogs whose mutations we can observe. */
export function createCatalogIndex<T>(
  build: (entries: ReadonlyMap<string, EquipmentCatalogEntry>) => T,
) {
  const cache = new WeakMap<
    TrackedEquipmentCatalog,
    { revision: number; index: T }
  >();
  return (catalog: Map<string, EquipmentCatalogEntry>): T => {
    if (!(catalog instanceof TrackedEquipmentCatalog)) return build(catalog);
    const cached = cache.get(catalog);
    if (cached?.revision === catalog.revision) return cached.index;
    const index = build(catalog);
    cache.set(catalog, { revision: catalog.revision, index });
    return index;
  };
}

// Real catalogs use a few thousand short names. Long, untrusted tokens are
// computed every time so they cannot grow the memo.
const MAX_MEMO_IDS = 8192;
const MAX_MEMO_ID_LENGTH = 128;

/**
 * Remember a lookup that depends only on its id and the tracked catalogs and
 * alias maps. Every remembered answer is dropped when the dependency revision
 * changes, and an answer computed across a change is never remembered.
 */
export function memoizeEquipmentLookup<T>(
  compute: (equipmentId: string) => T,
): (equipmentId: string) => T {
  const answers = new Map<string, { readonly value: T }>();
  let answersRevision = equipmentDependencyRevision;
  return (equipmentId) => {
    const revision = equipmentDependencyRevision;
    if (answersRevision !== revision) {
      answers.clear();
      answersRevision = revision;
    }
    const known = answers.get(equipmentId);
    if (known) return known.value;
    const value = compute(equipmentId);
    if (
      equipmentId.length <= MAX_MEMO_ID_LENGTH &&
      equipmentDependencyRevision === revision
    ) {
      if (answers.size >= MAX_MEMO_IDS) answers.clear();
      answers.set(equipmentId, { value });
    }
    return value;
  };
}

let ammunitionCache: TrackedEquipmentCatalog | null = null;
let nameMappingsHandle: ITrackedNameMappingsHandle | null = null;
let lowerMappingsCache: TrackedLowerMappings | null = null;
const loggedUnresolvable = new Set<string>();

function handleNameMappingsMutated(): void {
  lowerMappingsCache?.deactivate();
  lowerMappingsCache = null;
  bumpEquipmentDependencyRevision();
}

function catalogRanges(raw: unknown): Pick<EquipmentCatalogEntry, 'ranges'> {
  if (typeof raw !== 'object' || raw === null) return {};
  const { minimum, short, medium, long } = raw as Record<string, unknown>;
  return typeof minimum === 'number' &&
    typeof short === 'number' &&
    typeof medium === 'number' &&
    typeof long === 'number'
    ? { ranges: Object.freeze({ minimum, short, medium, long }) }
    : {};
}

function toCatalogEntry(
  item: Record<string, unknown>,
): EquipmentCatalogEntry | null {
  if (
    typeof item.id !== 'string' ||
    typeof item.name !== 'string' ||
    typeof item.category !== 'string' ||
    typeof item.techBase !== 'string'
  ) {
    return null;
  }

  return {
    id: item.id,
    name: item.name,
    category: item.category,
    techBase: item.techBase,
    battleValue: typeof item.battleValue === 'number' ? item.battleValue : 0,
    heat: typeof item.heat === 'number' ? item.heat : undefined,
    weight: typeof item.weight === 'number' ? item.weight : undefined,
    criticalSlots:
      typeof item.criticalSlots === 'number' ? item.criticalSlots : undefined,
    special: Array.isArray(item.special)
      ? Object.freeze(
          item.special.filter(
            (value): value is string => typeof value === 'string',
          ),
        )
      : undefined,
    variableEquipmentId:
      typeof item.variableEquipmentId === 'string'
        ? item.variableEquipmentId
        : undefined,
    subType: typeof item.subType === 'string' ? item.subType : undefined,
    shotsPerTon:
      typeof item.shotsPerTon === 'number' ? item.shotsPerTon : undefined,
    damage:
      typeof item.damage === 'number' || typeof item.damage === 'string'
        ? item.damage
        : undefined,
    ...catalogRanges(item.ranges),
    ...(typeof item.kgPerShot === 'number'
      ? { kgPerShot: item.kgPerShot }
      : {}),
    ...(typeof item.rulesLevel === 'string'
      ? { rulesLevel: item.rulesLevel }
      : {}),
    ...(typeof item.introductionYear === 'number'
      ? { introductionYear: item.introductionYear }
      : {}),
    ...(typeof item.extinctionYear === 'number'
      ? { extinctionYear: item.extinctionYear }
      : {}),
    ...(typeof item.reintroductionYear === 'number'
      ? { reintroductionYear: item.reintroductionYear }
      : {}),
    ...(typeof item.clanIntroductionYear === 'number' ||
    item.clanIntroductionYear === null
      ? { clanIntroductionYear: item.clanIntroductionYear }
      : {}),
    ...(Array.isArray(item.allowedUnitTypes)
      ? {
          allowedUnitTypes: Object.freeze(
            item.allowedUnitTypes.filter(
              (value): value is string => typeof value === 'string',
            ),
          ),
        }
      : {}),
  };
}

function appendCatalogFile(
  catalog: TrackedEquipmentCatalog,
  file: RawCatalogFile,
  overwriteExisting: boolean,
): void {
  if (!Array.isArray(file.items)) {
    return;
  }

  for (const item of file.items) {
    const normalized = toCatalogEntry(item);
    if (!normalized) {
      continue;
    }
    if (!overwriteExisting && catalog.has(normalized.id)) {
      continue;
    }
    catalog.setLoaded(normalized.id, normalized);
  }
}

export function loadNameMappings(): Record<string, string> {
  if (nameMappingsHandle) return nameMappingsHandle.mappings;

  // NAME_MAPPINGS_DATA is already validated as NameMappingsSource via
  // parseNameMappings at module load (see equipmentBVCatalogData.ts).
  const mappings: Record<string, string> = {};
  for (const [key, value] of Object.entries(NAME_MAPPINGS_DATA)) {
    if (key === '$schema') {
      continue;
    }
    if (typeof value === 'string') {
      mappings[key] = value;
    }
  }

  nameMappingsHandle = createTrackedNameMappings(
    mappings,
    handleNameMappingsMutated,
  );
  return nameMappingsHandle.mappings;
}

export function loadEquipmentCatalog(): Map<string, EquipmentCatalogEntry> {
  if (catalogCache) return catalogCache;

  const catalog = new TrackedEquipmentCatalog(bumpEquipmentDependencyRevision);

  for (const file of WEAPON_CATALOG_FILES) {
    appendCatalogFile(catalog, file, true);
  }

  for (const file of ELECTRONICS_CATALOG_FILES) {
    appendCatalogFile(catalog, file, false);
  }

  for (const file of MISCELLANEOUS_CATALOG_FILES) {
    appendCatalogFile(catalog, file, false);
  }

  catalog.activate();
  catalogCache = catalog;
  return catalog;
}

export function resetCatalogCache(): void {
  catalogCache?.deactivate();
  ammunitionCache?.deactivate();
  nameMappingsHandle?.deactivate();
  lowerMappingsCache?.deactivate();
  catalogCache = null;
  ammunitionCache = null;
  nameMappingsHandle = null;
  lowerMappingsCache = null;
  loggedUnresolvable.clear();
  bumpEquipmentDependencyRevision();
}

export function initializeCatalog(
  entries: EquipmentCatalogEntry[],
  nameMappings?: Record<string, string>,
  ammunitionEntries: EquipmentCatalogEntry[] = [],
): void {
  catalogCache?.deactivate();
  ammunitionCache?.deactivate();
  nameMappingsHandle?.deactivate();
  lowerMappingsCache?.deactivate();

  const nextCatalog = new TrackedEquipmentCatalog(
    bumpEquipmentDependencyRevision,
  );
  // Explicit generic entries keep precedence over ammunition with the same ID.
  for (const entry of entries) {
    nextCatalog.set(entry.id, entry);
  }
  nextCatalog.activate();
  catalogCache = nextCatalog;

  const nextAmmunition = new TrackedEquipmentCatalog(
    bumpEquipmentDependencyRevision,
  );
  for (const entry of ammunitionEntries) {
    nextAmmunition.set(entry.id, entry);
  }
  nextAmmunition.activate();
  ammunitionCache = nextAmmunition;

  // An omitted mapping set restores built-in aliases, never a previous caller's.
  // Copy caller-provided mappings so caller objects are never mutated.
  nameMappingsHandle =
    nameMappings !== undefined
      ? createTrackedNameMappings(
          { ...nameMappings },
          handleNameMappingsMutated,
        )
      : null;
  lowerMappingsCache = null;
  bumpEquipmentDependencyRevision();
}

export function loadAmmunitionCatalog(): Map<string, EquipmentCatalogEntry> {
  if (ammunitionCache) return ammunitionCache;

  const catalog = new TrackedEquipmentCatalog(bumpEquipmentDependencyRevision);
  for (const file of AMMUNITION_CATALOG_FILES) {
    appendCatalogFile(catalog, file, false);
  }
  catalog.activate();
  ammunitionCache = catalog;
  return catalog;
}

/** Ammo and weapons can share an ID (for example mrm-20) in the source files. */
export const isAmmunitionEquipmentId = memoizeEquipmentLookup(
  (equipmentId): boolean => {
    const registryId = resolveRegistryId(
      equipmentId
        .toLowerCase()
        .trim()
        .replace(BV_MOUNT_QUALIFIERS, '')
        .replace(BV_MOUNT_MARKERS, '')
        .replace(BV_AMMO_QUANTITY, ''),
    );
    // MegaMek 48fcb2f64, AmmoType.java:10714-10944 lists Narc/iNarc pod
    // bins. MiscType.java:4871-4886 uses "Pods" for A-Pods as well.
    return (
      /ammo/i.test(equipmentId) ||
      (registryId !== undefined && loadAmmunitionCatalog().has(registryId)) ||
      /narc[ -]*(?:(?:beacon|explosive|ecm|haywire|nemesis)[ -]*)?pods\b/i.test(
        equipmentId,
      )
    );
  },
);

/**
 * Whether a mount is a bin, for a design saved without `isAmmo`: by its id, or
 * by an ammunition record with that id. Where a launcher has the same id, the
 * mount must carry the record's name.
 */
export function isSavedAmmoBin(equipmentId: string, name?: string): boolean {
  if (isAmmunitionEquipmentId(equipmentId)) return true;
  const record = loadAmmunitionCatalog().get(equipmentId);
  return (
    record !== undefined &&
    (record.name === name || !loadEquipmentCatalog().has(equipmentId))
  );
}

/**
 * A saved miscellaneous item can have a native ammunition counterpart.
 * Retain the saved ID in generic lookup. Typed ammunition lookups still
 * select the bin, including its shot count (AmmoType.java:15410-15423).
 */
export function savedMiscAmmoId(equipmentId: string): string | undefined {
  const id = equipmentId
    .toLowerCase()
    .trim()
    .replace(BV_MOUNT_QUALIFIERS, '')
    .replace(BV_MOUNT_MARKERS, '');
  return isNativeMegaMekMiscAmmoId(id) && loadEquipmentCatalog().has(id)
    ? id
    : undefined;
}

export function loadCatalogForEquipmentId(
  equipmentId: string,
): Map<string, EquipmentCatalogEntry> {
  const key = equipmentId.toLowerCase().trim();
  const equipment = loadEquipmentCatalog();
  if (equipment.has(key) || savedMiscAmmoId(key)) return equipment;
  const ammunition = loadAmmunitionCatalog();
  if (ammunition.has(key)) return ammunition;
  return isAmmunitionEquipmentId(equipmentId) ? ammunition : equipment;
}

export function getLoggedUnresolvable(): Set<string> {
  return loggedUnresolvable;
}

export function getCatalogCache(): Map<string, EquipmentCatalogEntry> | null {
  return catalogCache;
}

export function getAmmunitionCatalogCache(): Map<
  string,
  EquipmentCatalogEntry
> | null {
  return ammunitionCache;
}

export function getNameMappingsCache(): Record<string, string> | null {
  return nameMappingsHandle?.mappings ?? null;
}

export function getLowerMappingsCache(): Map<string, string> | null {
  return lowerMappingsCache;
}

/** Build the tracked index once. Loading the source's own aliases is a read. */
export function getOrBuildLowerMappings(
  nameMappings: Record<string, string>,
): Map<string, string> {
  if (lowerMappingsCache) return lowerMappingsCache;
  const index = new TrackedLowerMappings(
    lowerMappingEntries(nameMappings),
    bumpEquipmentDependencyRevision,
  );
  index.activate();
  lowerMappingsCache = index;
  if (nameMappings !== nameMappingsHandle?.mappings)
    bumpEquipmentDependencyRevision();
  return index;
}

export interface ICapitalEquipmentBVFacts {
  readonly isCapital?: boolean;
  readonly isSubCapital?: boolean;
  readonly isScreen?: boolean;
  readonly damageByRange?: readonly number[];
  readonly source: string;
  readonly ammoType: string;
  readonly rackSize: number;
}
const CAPITAL_BV_FACTS: ReadonlyMap<string, ICapitalEquipmentBVFacts> = new Map(
  Object.entries(capitalBVFacts),
);

/** Native capital scale and ammo keys, generated from MegaMek 48fcb2f64. */
export function getCapitalEquipmentBVFacts(
  id: string,
): ICapitalEquipmentBVFacts | undefined {
  return CAPITAL_BV_FACTS.get(id);
}
