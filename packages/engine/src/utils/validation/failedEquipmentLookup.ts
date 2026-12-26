/**
 * Pure source-equipment identity lookup for failed-equipment validation.
 *
 * Composes existing MekStation catalog and alias owners in strict read-only
 * order WITHOUT `normalizeEquipmentId`'s destructive `-\d+` / `^\d+-` or
 * cross-loader qualifier stripping, matching MegaMek's exact lookup semantics:
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - equipment/EquipmentType.java:860-911 (`EquipmentType.get(key, techBase)`)
 * - equipment/MiscType.java:12207-12212 (`CLDetachableWeaponPack` lookup name)
 * - loaders/BLKFile.java:248-250,328-333,453-456 (`getEquipmentType` + prefix fallback)
 * - loaders/MtfFile.java:1210-1212,1231 (`getEquipmentType` vs unqualified `nocrit:`)
 */

import type { EquipmentCatalogEntry } from '@/utils/construction/equipmentBV/types';

import { MEGAMEKLAB_TYPE_MAP } from '@/services/conversion/EquipmentNameResolverMappings';
import { resolveStaticEquipmentAlias } from '@/services/equipment/aliases/static';
import { getCriticalSlotMarker } from '@/services/units/unitLoaderService/criticalSlotGrid';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';
import { isBattleArmorNeuralInterface } from '@/utils/construction/battlearmor/battleArmorMounts';
import {
  createCatalogIndex,
  getOrBuildLowerMappings,
  isAmmunitionEquipmentId,
  loadAmmunitionCatalog,
  loadEquipmentCatalog,
  loadNameMappings,
} from '@/utils/construction/equipmentBV/catalogLoader';
import { patternCandidates } from '@/utils/construction/equipmentBV/normalization';
import {
  ABBREVIATION_MAP,
  AMMUNITION_NORMALIZATION_PATTERNS,
  DIRECT_ALIAS_MAP,
  NORMALIZATION_PATTERNS,
} from '@/utils/construction/equipmentBV/normalizationPatterns';
import { nativeIdentityId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import {
  AMMUNITION_CATALOG_FILES,
  WEAPON_CATALOG_FILES,
  resolveRegistryId,
  techRouteId,
} from '@/utils/construction/equipmentBVCatalogData';
import {
  ammunitionIdOfMegaMekName,
  equipmentIdOfMegaMekName,
} from '@/utils/construction/megaMekNames';
import { isProtoEDPArmorMount } from '@/utils/construction/protomech/armorType';
import { getProtoAmmo } from '@/utils/construction/protomech/protoMechAmmo';

import {
  resolvePinnedAmmoCapabilityMutator,
  resolvePinnedNativeEquipment,
} from './failedEquipmentNativeRules';

export type SourceEquipmentKind = 'weapon' | 'ammo' | 'misc';

export type SourceLookupFamily =
  | 'blk-standard'
  | 'ba'
  | 'protomek'
  | 'mtf-crit'
  | 'mtf-nocrit';

export interface ISourceEquipmentLookupContext {
  readonly family: SourceLookupFamily;
  readonly isClan: boolean;
  readonly isMixedTech: boolean;
  /** Optional BLK loader `prefix + equipName` fallback (`"Clan "` or `"IS "`). */
  readonly fallbackPrefix?: 'Clan ' | 'IS ';
  /** Hint when the loader parsed an ammo shot/count qualifier on this line. */
  readonly preferAmmo?: boolean;
}

export interface IResolvedSourceEquipment {
  readonly id: string;
  readonly kind: SourceEquipmentKind;
}

const WEAPON_CATALOG_IDS = new Set<string>(
  WEAPON_CATALOG_FILES.flatMap((file) => file.items ?? [])
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string'),
);

const AMMO_CATALOG_IDS = new Set<string>(
  AMMUNITION_CATALOG_FILES.flatMap((file) => file.items ?? [])
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string'),
);

const WEAPON_CATEGORIES = new Set([
  'Ballistic',
  'Energy',
  'Missile',
  'Physical',
  'Artillery',
]);

const LOWER_MEGAMEKLAB_TYPE_MAP = new Map<string, string>(
  Object.entries(MEGAMEKLAB_TYPE_MAP).map(([key, value]) => [
    key.toLowerCase(),
    value,
  ]),
);

const LOWER_UNLOCATED_MTF_EQUIPMENT = new Map<string, string>(
  Object.entries(vocabulary.unlocatedEquipment).map(([id, name]) => [
    name.toLowerCase(),
    id,
  ]),
);

const getCatalogNameIndex = createCatalogIndex((catalog) => {
  const byName = new Map<string, EquipmentCatalogEntry>();
  for (const entry of catalog.values()) {
    const key = entry.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, entry);
  }
  return byName;
});

function classifyCatalogEntry(
  entry: EquipmentCatalogEntry,
  fromAmmoCatalog: boolean,
  preferAmmo: boolean,
): SourceEquipmentKind {
  if (fromAmmoCatalog) return 'ammo';
  if (preferAmmo && AMMO_CATALOG_IDS.has(entry.id)) return 'ammo';
  if (WEAPON_CATALOG_IDS.has(entry.id)) return 'weapon';
  if (AMMO_CATALOG_IDS.has(entry.id)) return 'ammo';
  if (WEAPON_CATEGORIES.has(entry.category)) return 'weapon';
  if (entry.category === 'Ammunition') return 'ammo';
  return 'misc';
}

function lookupCatalogById(
  id: string | undefined,
  equipmentCatalog: Map<string, EquipmentCatalogEntry>,
  ammoCatalog: Map<string, EquipmentCatalogEntry>,
  preferAmmo: boolean,
): IResolvedSourceEquipment | undefined {
  if (!id) return undefined;
  if (preferAmmo) {
    const ammo = ammoCatalog.get(id);
    if (ammo) return { id: ammo.id, kind: 'ammo' };
  }
  const equip = equipmentCatalog.get(id);
  if (equip) {
    return {
      id: equip.id,
      kind: classifyCatalogEntry(equip, false, preferAmmo),
    };
  }
  const ammo = ammoCatalog.get(id);
  return ammo ? { id: ammo.id, kind: 'ammo' } : undefined;
}

function lookupOwnRecord(
  record: Readonly<Record<string, string>>,
  key: string,
): string | undefined {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

function lookupAnchoredPatterns(
  value: string,
  patterns: ReadonlyArray<readonly [RegExp, string]>,
  catalog: Map<string, EquipmentCatalogEntry>,
  fromAmmoCatalog: boolean,
  preferAmmo: boolean,
): IResolvedSourceEquipment | undefined {
  for (const candidate of patternCandidates(value, patterns)) {
    const entry = catalog.get(candidate);
    if (entry) {
      return {
        id: entry.id,
        kind: classifyCatalogEntry(entry, fromAmmoCatalog, preferAmmo),
      };
    }
  }
  return undefined;
}

function lookupFamilyOwner(
  trimmed: string,
  lower: string,
  family: SourceLookupFamily,
): IResolvedSourceEquipment | undefined {
  if (family === 'ba') {
    if (isBattleArmorNeuralInterface(trimmed)) {
      return { id: 'babattlemechniu', kind: 'misc' };
    }
    // MiscType.java:12212 (48fcb2f64): CLDetachableWeaponPack is a lookup name
    // of ISDetachableWeaponPack (also listed in battlearmor/sourceEquipmentMass.ts:65-68).
    if (lower === 'cldetachableweaponpack') {
      return { id: 'detachable-weapon-pack', kind: 'misc' };
    }
  } else if (family === 'protomek') {
    if (getProtoAmmo(trimmed) !== undefined) return { id: lower, kind: 'ammo' };
    if (isProtoEDPArmorMount(trimmed)) {
      return { id: 'clan-electric-discharge-protomech', kind: 'misc' };
    }
  } else if (family === 'mtf-crit') {
    if (getCriticalSlotMarker(trimmed) !== undefined) {
      return { id: lower, kind: 'misc' };
    }
  } else if (family === 'mtf-nocrit') {
    const unlocatedId = LOWER_UNLOCATED_MTF_EQUIPMENT.get(lower);
    if (unlocatedId) return { id: unlocatedId, kind: 'misc' };
  }
  return undefined;
}

function lookupExactCandidate(
  candidate: string,
  context: ISourceEquipmentLookupContext,
  equipmentCatalog: Map<string, EquipmentCatalogEntry>,
  ammoCatalog: Map<string, EquipmentCatalogEntry>,
  preferAmmo: boolean,
  allowCapabilityMutator = true,
): IResolvedSourceEquipment | undefined {
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const byId = (id: string | undefined, ammo = preferAmmo) =>
    lookupCatalogById(id, equipmentCatalog, ammoCatalog, ammo);

  // 1-4. Tech-routed, Java registry, native corrections, direct catalog ID
  const lowerMappings = getOrBuildLowerMappings(loadNameMappings());
  const exactIdHit =
    (!context.isMixedTech
      ? byId(techRouteId(trimmed, context.isClan))
      : undefined) ??
    byId(resolveRegistryId(trimmed)) ??
    byId(nativeIdentityId(trimmed)) ??
    byId(lower);
  if (exactIdHit) return exactIdHit;

  // 4a. The name an export writes, one item on every unit.
  const exportedHit =
    byId(equipmentIdOfMegaMekName(trimmed), false) ??
    byId(ammunitionIdOfMegaMekName(trimmed), true);
  if (exportedHit) return exportedHit;

  // 4b. Exact catalog display name (EquipmentType.java:888-896)
  const ammoNameIndex = getCatalogNameIndex(ammoCatalog);
  const equipNameIndex = getCatalogNameIndex(equipmentCatalog);
  if (preferAmmo) {
    const ammoByName = ammoNameIndex.get(lower);
    if (ammoByName) return { id: ammoByName.id, kind: 'ammo' };
  }
  const equipByName = equipNameIndex.get(lower);
  if (equipByName) {
    return {
      id: equipByName.id,
      kind: classifyCatalogEntry(equipByName, false, preferAmmo),
    };
  }
  const ammoByNameFallback = ammoNameIndex.get(lower);
  if (ammoByNameFallback) return { id: ammoByNameFallback.id, kind: 'ammo' };

  // 5-8. Exact name-mappings, DIRECT_ALIAS_MAP, ABBREVIATION_MAP, MEGAMEKLAB_TYPE_MAP, static aliases
  const exactAliasHit =
    byId(lowerMappings.get(lower)) ??
    byId(lookupOwnRecord(DIRECT_ALIAS_MAP, lower)) ??
    byId(lookupOwnRecord(ABBREVIATION_MAP, lower)) ??
    byId(LOWER_MEGAMEKLAB_TYPE_MAP.get(lower)) ??
    (!/^\d+-/.test(lower)
      ? byId(resolveStaticEquipmentAlias(lower.replace(/\s+/g, '-')))
      : undefined);
  if (exactAliasHit) return exactAliasHit;

  // 9. Anchored pattern owners WITHOUT destructive `-\d+` / `^\d+-` or cross-loader stripping
  if (preferAmmo) {
    const ammoToken = lower.replace(/\s*-\s*/g, '-').replace(/[\s/]+/g, '-');
    const ammoHit =
      byId(ammoToken, true) ??
      byId(lookupOwnRecord(DIRECT_ALIAS_MAP, ammoToken), true) ??
      lookupAnchoredPatterns(
        ammoToken,
        AMMUNITION_NORMALIZATION_PATTERNS,
        ammoCatalog,
        true,
        true,
      );
    if (ammoHit) return ammoHit;

    const nativeAmmoHit = resolvePinnedNativeEquipment(
      lower,
      equipmentCatalog,
      ammoCatalog,
      true,
    );
    if (nativeAmmoHit) return nativeAmmoHit;

    if (allowCapabilityMutator) {
      const mutatorHit = resolvePinnedAmmoCapabilityMutator(lower, (baseName) =>
        lookupExactCandidate(
          baseName,
          context,
          equipmentCatalog,
          ammoCatalog,
          true,
          false,
        ),
      );
      if (mutatorHit) return mutatorHit;
    }
  } else {
    const noSpaces = lower.replace(/\s+/g, '');
    const hyphenated = noSpaces.replace(/([a-z])(\d)/g, '$1-$2');
    const compactHit =
      byId(noSpaces, false) ??
      byId(hyphenated, false) ??
      byId(lookupOwnRecord(DIRECT_ALIAS_MAP, noSpaces), false) ??
      lookupAnchoredPatterns(
        noSpaces,
        NORMALIZATION_PATTERNS,
        equipmentCatalog,
        false,
        false,
      );
    if (compactHit) return compactHit;

    // Catalog IDs omit MegaMek's IS/CL internal-name prefix (e.g. CLHAG20 -> hag-20,
    // ISHeadTurret -> headturret, CLCASE -> case). Never strip arbitrary prefixes or `-\d+`.
    if (/^(?:is|cl)-?/.test(noSpaces)) {
      const bare = noSpaces.replace(/^(?:is|cl)-?/, '');
      const bareHyphen = bare.replace(/([a-z])(\d)/g, '$1-$2');
      const prefixedHit =
        (noSpaces.startsWith('cl')
          ? (byId(`clan-${bare}`, false) ?? byId(`clan-${bareHyphen}`, false))
          : undefined) ??
        byId(bare, false) ??
        byId(bareHyphen, false) ??
        byId(lowerMappings.get(bare), false) ??
        byId(lookupOwnRecord(DIRECT_ALIAS_MAP, bare), false) ??
        lookupAnchoredPatterns(
          bare,
          NORMALIZATION_PATTERNS,
          equipmentCatalog,
          false,
          false,
        );
      if (prefixedHit) return prefixedHit;
    }

    const nativeMiscHit = resolvePinnedNativeEquipment(
      lower,
      equipmentCatalog,
      ammoCatalog,
      false,
    );
    if (nativeMiscHit) return nativeMiscHit;
  }

  return lookupFamilyOwner(trimmed, lower, context.family);
}

/**
 * Resolve a loader-stripped source equipment name to its catalog identity and
 * kind (`weapon | ammo | misc`), or `undefined` if unknown.
 *
 * Reproduces `EquipmentType.get(key, techBase)` (`EquipmentType.java:873-911`)
 * plus optional BLK `prefix + equipName` fallback (`BLKFile.java:330-333,454-456`).
 */
export function resolveSourceEquipmentIdentity(
  equipName: string,
  context: ISourceEquipmentLookupContext,
): IResolvedSourceEquipment | undefined {
  const trimmed = equipName.trim();
  if (!trimmed) return undefined;

  const equipmentCatalog = loadEquipmentCatalog();
  const ammoCatalog = loadAmmunitionCatalog();
  const preferAmmo =
    context.preferAmmo === true || isAmmunitionEquipmentId(trimmed);
  const lower = trimmed.toLowerCase();

  // EquipmentType.java:881-887: non-mixed tech qualifies bare keys with techBase first.
  if (
    !context.isMixedTech &&
    !lower.startsWith('clan ') &&
    !lower.startsWith('is ')
  ) {
    const qualified = `${context.isClan ? 'Clan ' : 'IS '}${trimmed}`;
    const qualifiedHit = lookupExactCandidate(
      qualified,
      context,
      equipmentCatalog,
      ammoCatalog,
      preferAmmo,
    );
    if (qualifiedHit) return qualifiedHit;
  }

  const directHit = lookupExactCandidate(
    trimmed,
    context,
    equipmentCatalog,
    ammoCatalog,
    preferAmmo,
  );
  if (directHit) return directHit;

  // BLKFile.java:330-333,454-456: try prefix + equipName with techBase=null.
  if (context.fallbackPrefix) {
    return lookupExactCandidate(
      `${context.fallbackPrefix}${trimmed}`,
      { ...context, isMixedTech: true },
      equipmentCatalog,
      ammoCatalog,
      preferAmmo,
    );
  }

  return undefined;
}

/** Pure boolean predicate: true iff `equipName` resolves in the catalog/alias owners. */
export function isKnownSourceEquipment(
  equipName: string,
  context: ISourceEquipmentLookupContext,
): boolean {
  return resolveSourceEquipmentIdentity(equipName, context) !== undefined;
}
