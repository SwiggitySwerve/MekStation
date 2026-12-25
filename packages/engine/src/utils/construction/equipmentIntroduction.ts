/**
 * Shared equipment introduction-year validation owner.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - TestEntity.java:1487-1512,1612-1622
 * - TestXMLOption.java:85-86,202-205
 * - MiscType.java:4979-5030,6232-6265 (F_BATTLEMEK_NIU vs F_DNI_COCKPIT_MOD & F_EI_INTERFACE)
 * - EquipmentTypeLookup.java:172,174
 * - TechAdvancement.java:691-698,784-792
 */

import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { itemAt } from '@/utils/indexed';

import type { IUnitTechnologyIdentity } from './unitTechnology';

import { isBattleArmorNeuralInterface } from './battlearmor/battleArmorMounts';
import {
  isAmmunitionEquipmentId,
  loadEquipmentCatalog,
} from './equipmentBV/catalogLoader';
import { BV_MOUNT_MARKERS } from './equipmentBV/normalizationPatterns';
import { resolveRegistryId, techRouteId } from './equipmentBVCatalogData';
import { getEquipmentEntry } from './equipmentBVResolver';
import {
  INTRO_YEAR_MARGIN,
  isExplicitValidationYear,
  isIntroducedByValidationYear,
  omniIntroductionErrors,
  resolveValidationYears,
  selectEffectiveValidationYear,
} from './validationYear';

export {
  INTRO_YEAR_MARGIN,
  isExplicitValidationYear,
  isIntroducedByValidationYear,
  omniIntroductionErrors,
  resolveValidationYears,
};

export type EquipmentTechSide = 'INNER_SPHERE' | 'CLAN' | 'BOTH';

export interface IUnitTechSide {
  readonly clan: boolean;
  readonly mixed: boolean;
}

/** Structural equipment record compatible with `EquipmentCatalogEntry` and `IEquipmentItem`. */
export interface IIntroYearEquipmentRecord {
  readonly id: string;
  readonly name: string;
  readonly techBase: string;
  readonly category?: string;
  readonly introductionYear?: number;
  /** Optional explicit IS-side date when a source owns distinct side dates. */
  readonly isIntroductionYear?: number;
  /**
   * Clan-side date of an item whose sides differ; `introductionYear` is then
   * the Inner Sphere's. Null: MegaMek gives the Clans no date, so no year
   * check refuses the item in a Clan design.
   */
  readonly clanIntroductionYear?: number | null;
}

export interface IEquipmentIntroViolation {
  readonly id: string;
  readonly name: string;
  readonly introductionYear: number;
  readonly message: string;
}

type EquipmentIntroYearInput =
  | {
      readonly years: readonly number[];
      readonly unitYear?: undefined;
      readonly originalBuildYear?: undefined;
      readonly validationYear?: undefined;
      readonly campaignYear?: undefined;
    }
  | {
      readonly years?: undefined;
      readonly unitYear: number;
      readonly originalBuildYear?: number;
      readonly validationYear?: number;
      readonly campaignYear?: number;
    };

type EquipmentIntroTechInput =
  | {
      readonly clan: boolean;
      readonly mixed: boolean;
      readonly technology?: undefined;
    }
  | {
      readonly technology: Pick<
        IUnitTechnologyIdentity,
        'chassisTechBase' | 'isMixedTech'
      >;
      readonly clan?: undefined;
      readonly mixed?: undefined;
    };

export type IEquipmentIntroductionSource = EquipmentIntroYearInput &
  EquipmentIntroTechInput & {
    readonly equipment: readonly string[];
    readonly margin?: number;
    readonly resolve?: (name: string) => IIntroYearEquipmentRecord | undefined;
  };

const MOUNT_MARKER_PREFIX = new RegExp(BV_MOUNT_MARKERS.source, 'i');

// Exact canonical IDs for MiscType.createEIInterface() (MiscType.java:6232-6265;
// EquipmentTypeLookup.java:174). Registry lookup names also resolve via resolveRegistryId.
const EI_INTERFACE_REGISTRY_ID = 'eiinterface-registry';
const EI_INTERFACE_EXACT_IDS: ReadonlySet<string> = new Set([
  EI_INTERFACE_REGISTRY_ID,
  'eiinterface',
  'ei-interface',
]);

// Exact native identities for MiscType.createDNICockpitModification()
// (MiscType.java:5008-5030; EquipmentTypeLookup.java:172; name-mappings.json:1171-1172,1814).
// Explicitly excludes BABattleMechNIU (F_BATTLEMEK_NIU, MiscType.java:4979-5000).
const DNI_COCKPIT_MOD_EXACT_KEYS: ReadonlySet<string> = new Set([
  'dnicockpitmodification',
  'dni-cockpit-modification',
  'direct neural interface cockpit modification',
  'direct neural interface cockpit modification [is]',
  'is direct neural interface cockpit modification',
  'direct-neural-interface-cockpit-modification',
]);

const CANONICAL_EQUIPMENT_TECH_SIDES: Readonly<
  Record<string, EquipmentTechSide>
> = {
  inner_sphere: 'INNER_SPHERE',
  'inner sphere': 'INNER_SPHERE',
  is: 'INNER_SPHERE',
  clan: 'CLAN',
  both: 'BOTH',
  all: 'BOTH',
};

/**
 * Strips mount location/qualifier suffixes and `(R)`/`(B)`/`r-`/`b-` prefixes
 * while preserving direct catalog IDs such as `b-pod`
 * (aligned with `equipmentBV/normalization.ts:146-148`).
 */
export function stripEquipmentMountDecorators(raw: string): string {
  const base = itemAt(raw.split(':'), 0).trim();
  if (!base) return '';
  if (loadEquipmentCatalog().has(base.toLowerCase())) {
    return base;
  }
  return base.replace(MOUNT_MARKER_PREFIX, '').trim();
}

/** Bridges `IUnitTechnologyIdentity` (`unitTechnology.ts`) to `{ clan, mixed }`. */
export function unitTechSideFromIdentity(
  identity: Pick<IUnitTechnologyIdentity, 'chassisTechBase' | 'isMixedTech'>,
): IUnitTechSide {
  return {
    clan: identity.chassisTechBase === TechBase.CLAN,
    mixed: identity.isMixedTech,
  };
}

/** Exact classification of catalog or domain enum tech bases without loose regexes. */
export function classifyEquipmentTechBase(
  techBase: string,
): EquipmentTechSide | undefined {
  const key = techBase.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(
    CANONICAL_EQUIPMENT_TECH_SIDES,
    key,
  )
    ? CANONICAL_EQUIPMENT_TECH_SIDES[key]
    : undefined;
}

/**
 * True when an equipment item has an applicable introduction date on the
 * unit's tech side (`TestEntity.java:1500-1503`; `TechAdvancement.java:691-698,784-792`):
 * - Mixed-tech units evaluate IS, Clan, and BOTH items.
 * - Single-tech units evaluate their own side and BOTH (`TechBase.ALL`) items,
 *   skipping opposite-side single-tech items (whose side date is `DATE_NONE`).
 */
export function appliesToUnitTechSide(
  equipmentTechBase: string,
  unit: IUnitTechSide,
): boolean {
  const side = classifyEquipmentTechBase(equipmentTechBase);
  if (!side) return false;
  if (unit.mixed) return true;
  if (side === 'BOTH') return true;
  return (side === 'CLAN') === unit.clan;
}

/**
 * Resolves the effective introduction year of an equipment entry for a unit's
 * tech side (`TestEntity.java:1500-1503`; `TechAdvancement.java:691-698,784-792`).
 * Returns `undefined` when the item has no date on the unit's side.
 */
export function resolveEquipmentIntroYear(
  entry: IIntroYearEquipmentRecord,
  unit: IUnitTechSide,
): number | undefined {
  if (
    entry.isIntroductionYear !== undefined ||
    entry.clanIntroductionYear !== undefined
  ) {
    const innerSphereYear =
      entry.isIntroductionYear ??
      (classifyEquipmentTechBase(entry.techBase) === 'BOTH'
        ? entry.introductionYear
        : undefined);
    if (unit.mixed) {
      const candidates = [innerSphereYear, entry.clanIntroductionYear].filter(
        (year): year is number => isExplicitValidationYear(year),
      );
      return candidates.length > 0 ? Math.min(...candidates) : undefined;
    }
    const sideDate = unit.clan ? entry.clanIntroductionYear : innerSphereYear;
    return isExplicitValidationYear(sideDate) ? sideDate : undefined;
  }

  if (!appliesToUnitTechSide(entry.techBase, unit)) return undefined;
  if (
    entry.introductionYear === undefined ||
    !Number.isFinite(entry.introductionYear)
  ) {
    return undefined;
  }
  return entry.introductionYear;
}

/**
 * True for retrofittable EI Interface (`F_EI_INTERFACE`) and DNI Cockpit
 * Modification (`F_DNI_COCKPIT_MOD`) exempt from intro-year checks
 * (`TestEntity.java:1493-1498`; `MiscType.java:4979-5030,6232-6265`).
 *
 * Uses exact native identity owners (`resolveRegistryId`,
 * `isBattleArmorNeuralInterface`) so `BABattleMechNIU` (`F_BATTLEMEK_NIU`) is
 * never mis-exempted despite its conflated legacy catalog display name.
 */
export function isRetrofittableIntroExemptEquipment(
  rawEquipmentId: string,
  resolvedEntry?: Pick<IIntroYearEquipmentRecord, 'id'>,
): boolean {
  const baseName = stripEquipmentMountDecorators(rawEquipmentId);
  const lowerBase = baseName.toLowerCase();

  // BABattleMechNIU carries F_BATTLEMEK_NIU, not F_DNI_COCKPIT_MOD (MiscType.java:4989).
  if (
    isBattleArmorNeuralInterface(baseName) ||
    lowerBase === 'babattlemechniu'
  ) {
    return false;
  }

  if (
    resolveRegistryId(baseName) === EI_INTERFACE_REGISTRY_ID ||
    EI_INTERFACE_EXACT_IDS.has(lowerBase) ||
    DNI_COCKPIT_MOD_EXACT_KEYS.has(lowerBase)
  ) {
    return true;
  }

  const entryId = resolvedEntry?.id?.trim().toLowerCase();
  if (!entryId) return false;
  return (
    EI_INTERFACE_EXACT_IDS.has(entryId) ||
    DNI_COCKPIT_MOD_EXACT_KEYS.has(entryId)
  );
}

/**
 * True when an equipment mount or resolved entry is ammunition excluded from
 * `TestEntity.hasIncorrectIntroYear` (`TestEntity.java:1490`: `nextE instanceof AmmoType`).
 * Delegates to `isAmmunitionEquipmentId` (`equipmentBV/catalogLoader.ts:193-208`)
 * and `EquipmentCategory.AMMUNITION`.
 */
export function isAmmoExcludedFromIntroYear(
  rawEquipmentId: string,
  resolvedEntry?: Pick<IIntroYearEquipmentRecord, 'category'>,
): boolean {
  if (resolvedEntry?.category === EquipmentCategory.AMMUNITION) {
    return true;
  }
  const baseName = stripEquipmentMountDecorators(rawEquipmentId);
  if (!baseName) return false;
  return isAmmunitionEquipmentId(baseName);
}

function resolveSourceYears(
  source: EquipmentIntroYearInput,
): readonly number[] {
  if (source.years !== undefined) {
    return source.years;
  }
  return resolveValidationYears(
    source.unitYear,
    source.originalBuildYear,
    selectEffectiveValidationYear({
      validationYear: source.validationYear,
      campaignYear: source.campaignYear,
    }),
  );
}

function resolveSourceTechSide(source: EquipmentIntroTechInput): IUnitTechSide {
  if (source.technology !== undefined) {
    return unitTechSideFromIdentity(source.technology);
  }
  return { clan: source.clan, mixed: source.mixed };
}

/**
 * Evaluates equipment introduction years and returns structured violations
 * (`TestEntity.java:1487-1512,1612-1622`).
 */
export function checkEquipmentIntroductionYears(
  source: IEquipmentIntroductionSource,
): IEquipmentIntroViolation[] {
  const years = resolveSourceYears(source);
  const unitTech = resolveSourceTechSide(source);
  const margin = source.margin ?? INTRO_YEAR_MARGIN;
  const resolve =
    source.resolve ??
    ((name: string) =>
      getEquipmentEntry(techRouteId(name, unitTech.clan) ?? name));

  const violations: IEquipmentIntroViolation[] = [];
  const seen = new Set<string>();

  for (const raw of source.equipment) {
    const name = stripEquipmentMountDecorators(raw);
    if (!name) continue;
    if (isAmmoExcludedFromIntroYear(name)) continue;
    if (isRetrofittableIntroExemptEquipment(name)) continue;

    const entry = resolve(name);
    if (!entry) continue;
    if (isAmmoExcludedFromIntroYear(name, entry)) continue;
    if (isRetrofittableIntroExemptEquipment(name, entry)) continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);

    const intro = resolveEquipmentIntroYear(entry, unitTech);
    if (intro === undefined) continue;
    if (!isIntroducedByValidationYear(intro, years, margin)) {
      violations.push({
        id: entry.id,
        name: entry.name,
        introductionYear: intro,
        message: `${entry.name} has intro date of ${intro}`,
      });
    }
  }

  return violations;
}

/**
 * Shared equipment introduction-year error messages (`TestEntity.java:1487-1512`).
 * Preserves full backward compatibility with `{ equipment, years, clan, mixed, resolve? }`.
 */
export function equipmentIntroductionErrors(
  source: IEquipmentIntroductionSource,
): string[] {
  return checkEquipmentIntroductionYears(source).map((v) => v.message);
}
