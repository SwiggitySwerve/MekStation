/**
 * Infantry Record Sheet Data Extractor
 *
 * Produces IInfantryRecordSheetData from the Wave 1 infantry construction
 * shape while preserving support for the smaller test fixture shape.
 */

import type {
  IInfantryFieldGunSheet,
  IInfantryPlatoonCompositionSheet,
  IInfantryRecordSheetData,
  IInfantrySecondaryWeaponSheet,
  IInfantryWeaponSheet,
  IRecordSheetSPAEntry,
  InfantryRecordSheetMotiveType,
} from '@/types/printing';
import type {
  IFieldGun,
  IInfantryFieldGun,
  IPlatoonComposition,
} from '@/types/unit/InfantryInterfaces';

import { findFieldGunById } from '@/utils/construction/infantry/fieldGuns';
import {
  resolveInfantryWeapon,
  UnresolvedInfantryWeaponError,
  type IResolvedInfantryWeapon,
} from '@/utils/construction/infantry/infantryWeaponResolver';

import type { IBaseRecordSheetUnitConfig } from './types';

import { extractHeader } from './dataExtractors';

type InfantryWeaponInput =
  | string
  | (Partial<IInfantryWeaponSheet> & {
      readonly id?: string;
      readonly weaponId?: string;
    });

type InfantrySecondaryWeaponInput = Partial<IInfantrySecondaryWeaponSheet> & {
  readonly id?: string;
  readonly weaponId?: string;
};

type InfantryFieldGunInput =
  | (Partial<IInfantryFieldGunSheet> &
      Partial<IFieldGun> &
      Partial<IInfantryFieldGun> & {
        readonly equipmentId?: string;
      })
  | undefined;

type InfantryWeaponObjectInput = Partial<IInfantryWeaponSheet> & {
  readonly id?: string;
  readonly weaponId?: string;
};

type InfantryWeaponCatalogEntry = IResolvedInfantryWeapon | undefined;

const MOTIVE_TYPE_BY_HINT: ReadonlyMap<string, InfantryRecordSheetMotiveType> =
  new Map([
    ['motorized', 'Motorized'],
    ['jump', 'Jump'],
    ['beast', 'Beast'],
    ['mechanized', 'Mechanized'],
    ['mechanizedtracked', 'Mechanized'],
    ['mechanizedwheeled', 'Mechanized'],
    ['mechanizedhover', 'Mechanized'],
    ['mechanizedvtol', 'Mechanized'],
  ]);

/** Infantry-specific unit config fields. */
export interface IInfantryUnitConfig extends IBaseRecordSheetUnitConfig {
  /** Total troopers in the platoon. */
  platoonSize?: number;
  /** Wave 1 construction composition. */
  platoonComposition?: IPlatoonComposition;
  /** Movement mode. */
  motiveType?: string;
  /** Store-facing Wave 1 motive field. */
  infantryMotive?: string;
  movement?: IInfantryRecordSheetData['movement'];
  /** Wave 1 armor kit field. */
  armorKit?: string;
  /** Primary weapon name, catalog id, or sheet-ready payload. */
  primaryWeapon?: InfantryWeaponInput;
  primaryWeaponId?: string;
  /** Secondary weapon name/catalog id from the Wave 1 store. */
  secondaryWeapon?: string;
  secondaryWeaponId?: string;
  secondaryWeaponCount?: number;
  /** Sheet-ready secondary weapon payloads. */
  secondaryWeapons?: readonly InfantrySecondaryWeaponInput[];
  /** Single field gun block. */
  fieldGun?: InfantryFieldGunInput;
  /** Wave 1 store keeps mounted field guns as an array. */
  fieldGuns?: readonly InfantryFieldGunInput[];
  /** Specialization badge string (anti-mech, marine, scuba, mountain, xct). */
  specialization?: string;
  antiMechTraining?: boolean;
  hasAntiMechTraining?: boolean;
  /** Gunnery skill (default 5). */
  gunnery?: number;
  /** Anti-mech skill (default 6). */
  antiMech?: number;
}

function normalizeMotive(
  raw: string | undefined,
): InfantryRecordSheetMotiveType {
  return (
    MOTIVE_TYPE_BY_HINT.get((raw ?? 'Foot').trim().toLowerCase()) ?? 'Foot'
  );
}

function buildComposition(
  unit: IInfantryUnitConfig,
): IInfantryPlatoonCompositionSheet {
  if (unit.platoonComposition) {
    return {
      squads: unit.platoonComposition.squads,
      troopersPerSquad: unit.platoonComposition.troopersPerSquad,
    };
  }

  return {
    squads: 1,
    troopersPerSquad: unit.platoonSize ?? 28,
  };
}

function platoonSizeFromComposition(
  composition: IInfantryPlatoonCompositionSheet,
  fallback: number | undefined,
): number {
  return fallback ?? composition.squads * composition.troopersPerSquad;
}

/**
 * No reference at all is no weapon. A reference the resolver refuses comes
 * back as its named error, so the sheet can mark the field instead of failing.
 */
function findWeapon(
  raw: InfantryWeaponInput | undefined,
  id?: string,
): InfantryWeaponCatalogEntry | UnresolvedInfantryWeaponError {
  const explicitId =
    id ??
    (typeof raw === 'object' && raw !== null
      ? (raw.id ?? raw.weaponId)
      : undefined);
  const name = typeof raw === 'string' ? raw : raw?.name;
  if (!explicitId && !name) return undefined;
  try {
    return resolveInfantryWeapon({ id: explicitId, name });
  } catch (error) {
    if (error instanceof UnresolvedInfantryWeaponError) return error;
    throw error;
  }
}

/** Editor facts of a resolved weapon; none for a catalog or unresolved one. */
function editorOf(
  found: ReturnType<typeof findWeapon>,
): IResolvedInfantryWeapon['editor'] {
  return found instanceof UnresolvedInfantryWeaponError
    ? undefined
    : found?.editor;
}

function buildWeaponSheet(
  raw: InfantryWeaponInput | undefined,
  id: string | undefined,
  fallbackName: string,
): IInfantryWeaponSheet {
  const catalog = findWeapon(raw, id);
  if (catalog instanceof UnresolvedInfantryWeaponError) {
    const { reference } = catalog;
    return {
      name: reference.name || reference.id || fallbackName,
      damage: '-',
      unresolved: catalog.message,
    };
  }
  const objectRaw = weaponObjectInput(raw);

  return {
    name: resolveWeaponName(raw, objectRaw, catalog, fallbackName),
    damage: resolveWeaponDamage(objectRaw, catalog),
    infantryDamage: resolveInfantryDamage(objectRaw, catalog),
    minimumRange: objectRaw?.minimumRange ?? catalog?.minimumRange ?? 0,
    shortRange: objectRaw?.shortRange ?? catalog?.shortRange ?? 0,
    mediumRange: objectRaw?.mediumRange ?? catalog?.mediumRange ?? 0,
    longRange: objectRaw?.longRange ?? catalog?.longRange ?? 0,
    ammoType: objectRaw?.ammoType ?? catalog?.editor?.ammoType,
    heat: objectRaw?.heat ?? catalog?.editor?.heat,
    special: objectRaw?.special ?? catalog?.editor?.special,
  };
}

function weaponObjectInput(
  raw: InfantryWeaponInput | undefined,
): InfantryWeaponObjectInput | undefined {
  return typeof raw === 'object' && raw !== null ? raw : undefined;
}

function resolveWeaponName(
  raw: InfantryWeaponInput | undefined,
  objectRaw: InfantryWeaponObjectInput | undefined,
  catalog: InfantryWeaponCatalogEntry,
  fallbackName: string,
): string {
  const rawName = typeof raw === 'string' ? raw : undefined;
  return objectRaw?.name ?? catalog?.name ?? rawName ?? fallbackName;
}

function resolveWeaponDamage(
  objectRaw: InfantryWeaponObjectInput | undefined,
  catalog: InfantryWeaponCatalogEntry,
): string {
  const rawDamage = objectRaw?.damage;
  return rawDamage !== undefined
    ? String(rawDamage)
    : catalog?.editor
      ? `1/${catalog.editor.damageDivisor}`
      : '-';
}

function resolveInfantryDamage(
  objectRaw: InfantryWeaponObjectInput | undefined,
  catalog: InfantryWeaponCatalogEntry,
): number {
  return objectRaw?.infantryDamage ?? catalog?.infantryDamage ?? 0;
}

function buildSecondaryWeapons(
  unit: IInfantryUnitConfig,
): readonly IInfantrySecondaryWeaponSheet[] {
  if (unit.secondaryWeapons && unit.secondaryWeapons.length > 0) {
    return unit.secondaryWeapons.map((raw) => {
      const weapon = buildWeaponSheet(raw, raw.id ?? raw.weaponId, 'Secondary');
      const catalog = findWeapon(raw, raw.id ?? raw.weaponId);
      return {
        ...weapon,
        perTrooperRatio:
          raw.perTrooperRatio ?? editorOf(catalog)?.secondaryRatio ?? 4,
        count: raw.count,
      };
    });
  }

  if (!unit.secondaryWeapon && !unit.secondaryWeaponId) return [];

  const weapon = buildWeaponSheet(
    unit.secondaryWeapon,
    unit.secondaryWeaponId,
    'Secondary',
  );
  const catalog = findWeapon(unit.secondaryWeapon, unit.secondaryWeaponId);

  return [
    {
      ...weapon,
      perTrooperRatio: editorOf(catalog)?.secondaryRatio ?? 4,
      count: unit.secondaryWeaponCount,
    },
  ];
}

function resolveFieldGun(
  unit: IInfantryUnitConfig,
  platoonSize: number,
): IInfantryFieldGunSheet | undefined {
  const firstGun = unit.fieldGun ?? unit.fieldGuns?.[0];
  if (!firstGun) return undefined;

  const weaponId = firstGun.weaponId ?? firstGun.equipmentId;
  const catalog = weaponId ? findFieldGunById(weaponId) : undefined;
  const fieldGunCount =
    firstGun.count ??
    (unit.fieldGuns && unit.fieldGuns.length > 0
      ? unit.fieldGuns.length
      : Math.max(1, Math.floor(platoonSize / 7)));

  return {
    name: firstGun.name ?? catalog?.name ?? weaponId ?? 'Field Gun',
    count: fieldGunCount,
    damage: firstGun.damage ?? '-',
    // The editor's field gun carries no ranges; unknown stays absent, not 0.
    minimumRange: firstGun.minimumRange,
    shortRange: firstGun.shortRange,
    mediumRange: firstGun.mediumRange,
    longRange: firstGun.longRange,
    ammoRounds: firstGun.ammoRounds ?? catalog?.defaultAmmoRounds,
  };
}

/**
 * Extract infantry record sheet data.
 */
export function extractInfantryData(
  unit: IInfantryUnitConfig,
  specialAbilities?: readonly IRecordSheetSPAEntry[],
): IInfantryRecordSheetData {
  const platoonComposition = buildComposition(unit);
  const platoonSize = platoonSizeFromComposition(
    platoonComposition,
    unit.platoonSize,
  );
  const antiMechTraining =
    unit.antiMechTraining ?? unit.hasAntiMechTraining ?? false;
  const specialization =
    unit.specialization ?? (antiMechTraining ? 'anti-mech' : undefined);

  return {
    unitType: 'infantry',
    header: extractHeader(unit),
    platoonSize,
    platoonComposition,
    motiveType: normalizeMotive(unit.motiveType ?? unit.infantryMotive),
    movement: unit.movement,
    armorKit: unit.armorKit ?? 'None',
    primaryWeapon: buildWeaponSheet(
      unit.primaryWeapon,
      unit.primaryWeaponId,
      'Rifle',
    ),
    secondaryWeapons: buildSecondaryWeapons(unit),
    fieldGun: resolveFieldGun(unit, platoonSize),
    specialization,
    antiMechTraining,
    gunnery: unit.gunnery ?? 5,
    antiMech: unit.antiMech ?? 6,
    specialAbilities,
  };
}
