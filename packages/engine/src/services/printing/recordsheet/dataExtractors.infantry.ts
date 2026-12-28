/**
 * Infantry Record Sheet Data Extractor
 *
 * Produces IInfantryRecordSheetData from the infantry construction shape while
 * preserving support for the smaller test fixture shape.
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

import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import {
  ammoGroup,
  fieldArtilleryKind,
  findFieldGunById,
  resolveMountedFieldGunEntry,
} from '@/utils/construction/infantry/fieldGuns';
import {
  isInfantrySourceAmmo,
  platoonFieldGunLines,
  unknownFieldGunLines,
} from '@/utils/construction/infantry/infantrySourceMounts';
import {
  resolveInfantryWeapon,
  UnresolvedInfantryWeaponError,
  type IResolvedInfantryWeapon,
} from '@/utils/construction/infantry/infantryWeaponResolver';

import type { IBaseRecordSheetUnitConfig } from './types';

import { extractHeader } from './dataExtractors';
import { mapSimpleRecordSheetEquipment } from './simpleEquipmentMapper';

type InfantryWeaponObjectInput = Partial<IInfantryWeaponSheet> & {
  readonly id?: string;
  readonly weaponId?: string;
};

type InfantryWeaponInput = string | InfantryWeaponObjectInput;

type InfantrySecondaryWeaponInput = Partial<IInfantrySecondaryWeaponSheet> & {
  readonly id?: string;
  readonly weaponId?: string;
};

type InfantryFieldGunInput = Partial<IInfantryFieldGunSheet> &
  Partial<IFieldGun> &
  Partial<IInfantryFieldGun> & {
    readonly equipmentId?: string;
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
  /** The unit's equipment rows; the field gun lines are read from them. */
  readonly equipment?: readonly {
    readonly id?: string;
    readonly name?: string;
    readonly location?: string;
  }[];
  /** Total troopers in the platoon. */
  platoonSize?: number;
  /** Construction composition. */
  platoonComposition?: IPlatoonComposition;
  /** Movement mode. */
  motiveType?: string;
  /** Store-facing motive field. */
  infantryMotive?: string;
  movement?: IInfantryRecordSheetData['movement'];
  /** Armor kit field. */
  armorKit?: string;
  /** Primary weapon name, catalog id, or sheet-ready payload. */
  primaryWeapon?: InfantryWeaponInput;
  primaryWeaponId?: string;
  /** Secondary weapon name/catalog id from the infantry store. */
  secondaryWeapon?: string;
  secondaryWeaponId?: string;
  secondaryWeaponCount?: number;
  /** Sheet-ready secondary weapon payloads. */
  secondaryWeapons?: readonly InfantrySecondaryWeaponInput[];
  /** Single field gun block. */
  fieldGun?: InfantryFieldGunInput;
  /** The infantry store keeps mounted field guns as an array. */
  fieldGuns?: readonly InfantryFieldGunInput[];
  /** The ammunition bins mounted with the field guns, by name. */
  fieldGunBins?: readonly string[];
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
  catalog = findWeapon(raw, id),
): IInfantryWeaponSheet {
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
  const sheet = (
    raw: InfantryWeaponInput | undefined,
    id: string | undefined,
    ratio: number | undefined,
    count: number | undefined,
  ) => {
    const found = findWeapon(raw, id);
    return {
      ...buildWeaponSheet(raw, id, 'Secondary', found),
      perTrooperRatio: ratio ?? editorOf(found)?.secondaryRatio ?? 4,
      count,
    };
  };

  if (unit.secondaryWeapons && unit.secondaryWeapons.length > 0) {
    return unit.secondaryWeapons.map((raw) =>
      sheet(raw, raw.id ?? raw.weaponId, raw.perTrooperRatio, raw.count),
    );
  }

  if (!unit.secondaryWeapon && !unit.secondaryWeaponId) return [];

  return [
    sheet(
      unit.secondaryWeapon,
      unit.secondaryWeaponId,
      undefined,
      unit.secondaryWeaponCount,
    ),
  ];
}

/** One entry per kind of gun, each with its own count and figures. */
function resolveFieldGuns(
  unit: IInfantryUnitConfig,
  platoonSize: number,
): readonly IInfantryFieldGunSheet[] {
  // A gun the catalog lacks may stand only among the equipment rows; it prints
  // by name, without figures.
  const { guns: lines } = platoonFieldGunLines(unit);
  const given = (unit.fieldGuns ?? []).filter(
    ({ name }) =>
      name === undefined || !isInfantrySourceAmmo({ id: name, name }),
  );
  const listed = [
    ...given,
    ...unknownFieldGunLines(lines)
      .filter((line) => !given.some(({ name }) => name === line))
      .map((name): InfantryFieldGunInput => ({ name, weaponId: name })),
  ];
  const kinds = new Map<
    string | undefined,
    [InfantryFieldGunInput, ...InfantryFieldGunInput[]]
  >();
  for (const gun of unit.fieldGun ? [unit.fieldGun] : listed) {
    const weaponId = gun.weaponId ?? gun.equipmentId;
    const kind = kinds.get(weaponId);
    if (kind) kind.push(gun);
    else kinds.set(weaponId, [gun]);
  }

  // `:Shots6#` marks a part-full bin (BLKFile.java:279-287).
  const shots = (bin: string): number =>
    Number(
      /:Shots(\d+)#/i.exec(bin)?.[1] ??
        getEquipmentEntry(bin)?.shotsPerTon ??
        0,
    );

  return Array.from(kinds, ([weaponId, guns]) => {
    const [gun] = guns;
    const catalog = weaponId ? findFieldGunById(weaponId) : undefined;
    const name = gun.name ?? catalog?.name ?? weaponId ?? 'Field Gun';
    const [figures] = mapSimpleRecordSheetEquipment(
      [{ name, equipmentId: weaponId, location: '' }],
      'small-unit',
    );
    const mount = { id: weaponId, name };
    const entry = resolveMountedFieldGunEntry(mount);
    // A piece's ranges are map sheets and print as they are
    // (PrintInfantry.java:419-421, MegaMekLab 62bf19360382).
    const range = (value: number | string | undefined): number | undefined =>
      typeof value === 'number' ? value : undefined;
    // PrintInfantry.writeFieldGuns (MegaMekLab 62bf19360382).
    const kind = fieldArtilleryKind(mount);
    const code = kind === 'cannon' ? '[DB,AE]' : '[AE,S,F]';
    const group = ammoGroup(mount);
    return {
      // The name a player knows the gun by; a file holds MegaMek's.
      name: entry?.label ?? name,
      count:
        gun.count ??
        (listed.length > 0
          ? guns.length
          : Math.max(1, Math.floor(platoonSize / 7))),
      damage:
        gun.damage ??
        (kind && figures ? `${figures.damage} ${code}` : figures?.damage) ??
        '-',
      // An unknown range stays absent, not 0.
      minimumRange: gun.minimumRange ?? range(figures?.minimum),
      shortRange: gun.shortRange ?? range(figures?.short),
      mediumRange: gun.mediumRange ?? range(figures?.medium),
      longRange: gun.longRange ?? range(figures?.long),
      // A gun the catalog lacks has no bins to count.
      ammoRounds:
        unit.fieldGunBins && entry
          ? unit.fieldGunBins
              .filter((bin) => ammoGroup({ name: bin }) === group)
              .reduce((sum, bin) => sum + shots(bin), 0)
          : (gun.ammoRounds ?? catalog?.defaultAmmoRounds),
      crew: entry?.crewRequired,
    };
  });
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
    fieldGuns: resolveFieldGuns(unit, platoonSize),
    specialization,
    antiMechTraining,
    gunnery: unit.gunnery ?? 5,
    antiMech: unit.antiMech ?? 6,
    specialAbilities,
  };
}
