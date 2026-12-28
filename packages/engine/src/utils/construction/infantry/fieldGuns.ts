/**
 * Infantry field guns and field artillery: the guns the editor offers, what a
 * platoon needs to work them, and their ammunition. Any weapon on any motive
 * may be one (TestInfantry.java:276-299, 48fcb2f64); a gun costs a platoon no
 * construction tonnage, and its crew fires no personal weapons.
 */

import type { ITemporalEntity } from '@/types/core/ITemporalEntity';
import type {
  IFieldGunCatalogEntry,
  IInfantryFieldGun,
} from '@/types/unit/InfantryInterfaces';

import { TechBase } from '@/types/enums/TechBase';
import {
  type IEquipmentTechSide,
  sharedTechFlag,
} from '@/utils/equipment/equipmentTechSide';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';

import { getNativeAmmoBVGroup } from '../battleValueAmmo';
import {
  isNativeMegaMekWeaponMount,
  isVariableCatalogWeight,
} from '../catalogWeight';
import { getAmmunitionEntry, getEquipmentEntry } from '../equipmentBVResolver';
import { megaMekEquipmentName } from '../megaMekNames';

export interface IFieldGunMountRef {
  readonly id?: string;
  readonly name?: string;
}

const stripMountShots = (raw: string): string =>
  raw.replace(/:Shots\d+#/i, '').trim();

function lookupMountedEquipmentEntry(mount: IFieldGunMountRef) {
  const cleanName = mount.name ? stripMountShots(mount.name) : undefined;
  const cleanId = mount.id ? stripMountShots(mount.id) : undefined;
  return (
    (cleanName ? getEquipmentEntry(cleanName) : undefined) ??
    (cleanId ? getEquipmentEntry(cleanId) : undefined)
  );
}

/** Troopers who work one gun of this weight (TestInfantry.java:361-363). */
export function fieldGunCrew(tonnage: number): number {
  return Math.max(2, Math.ceil(tonnage));
}

/** A catalog weapon and the ammunition it comes with, under MegaMek's name. */
type GunRow = readonly [catalogId: string, ammoName?: string];

/**
 * The guns MegaMekLab offers that the catalog has, with its standard
 * ammunition; cluster rounds for an LB-X (CIFieldGunTableView.java:151-178,
 * InfantryUtil, MegaMekLab 62bf19360382).
 */
const OFFERED: readonly GunRow[] = [
  ['ac-2', 'IS Ammo AC/2'],
  ['ac-5', 'IS Ammo AC/5'],
  ['ac-10', 'IS Ammo AC/10'],
  ['ac-20', 'IS Ammo AC/20'],
  ['lac-2', 'IS Ammo LAC/2'],
  ['lac-5', 'IS Ammo LAC/5'],
  ['uac-2', 'IS Ultra AC/2 Ammo'],
  ['uac-5', 'IS Ultra AC/5 Ammo'],
  ['uac-10', 'IS Ultra AC/10 Ammo'],
  ['uac-20', 'IS Ultra AC/20 Ammo'],
  ['rac-2', 'ISRotaryAC2 Ammo'],
  ['rac-5', 'ISRotaryAC5 Ammo'],
  ['ultra-ac-2-thb', 'IS Ultra AC/2 Ammo (THB)'],
  ['ultra-ac-10-thb', 'IS Ultra AC/10 Ammo (THB)'],
  ['ultra-ac-20-thb', 'IS Ultra AC/20 Ammo (THB)'],
  ['lb-2-x-ac-thb', 'IS LB 2-X Cluster Ammo (THB)'],
  ['lb-5-x-ac-thb', 'IS LB 5-X Cluster Ammo (THB)'],
  ['lb-20-x-ac-thb', 'IS LB 20-X Cluster Ammo (THB)'],
  ['lac-10', 'IS Ammo LAC/10'],
  ['lac-20', 'IS Ammo LAC/20'],
  ['ac-10i', 'IS Ammo AC/10i'],
  ['ac-15', 'IS Ammo AC/15'],
  ['gac-2', 'IS Ammo GAC/2'],
  ['gac-4', 'IS Ammo GAC/4'],
  ['gac-6', 'IS Ammo GAC/6'],
  ['gac-8', 'IS Ammo GAC/8'],
  ['rail-gun', 'ISRailGun Ammo'],
  ['lb-2-x-ac', 'IS LB 2-X Cluster Ammo'],
  ['lb-5-x-ac', 'IS LB 5-X Cluster Ammo'],
  ['lb-10-x-ac', 'IS LB 10-X Cluster Ammo'],
  ['lb-20-x-ac', 'IS LB 20-X Cluster Ammo'],
  ['hyper-velocity-auto-cannon-2', 'IS Ammo HVAC/2'],
  ['hyper-velocity-auto-cannon-5', 'IS Ammo HVAC/5'],
  ['hyper-velocity-auto-cannon-10', 'IS Ammo HVAC/10'],
  ['rifle-cannon-light', 'IS Ammo Light Rifle'],
  ['rifle-cannon-medium', 'IS Ammo Medium Rifle'],
  ['rifle-cannon-heavy', 'IS Ammo Heavy Rifle'],
  ['gauss-rifle', 'IS Gauss Ammo'],
  ['light-gauss-rifle', 'IS Light Gauss Ammo'],
  ['gaussrifleprototype', 'IS Gauss Ammo'],
  ['sbgr', 'Silver Bullet Gauss Ammo'],
  ['autocannon-2p-registry', 'Primitive Prototype Autocannon/2 Ammo'],
  ['autocannon-5-primitive-registry', 'Primitive Prototype Autocannon/5 Ammo'],
  [
    'autocannon-10-primitive-registry',
    'Primitive Prototype Autocannon/10 Ammo',
  ],
  [
    'autocannon-20-primitive-registry',
    'Primitive Prototype Autocannon/20 Ammo',
  ],
  ['isultraac5prototype-registry', 'IS Ultra AC/5 Ammo'],
  ['islbxac10prototype-registry', 'IS LB 10-X Cluster Ammo'],
  ['clan-uac-2', 'Clan Ultra AC/2 Ammo'],
  ['clan-uac-5', 'Clan Ultra AC/5 Ammo'],
  ['clan-uac-10', 'Clan Ultra AC/10 Ammo'],
  ['clan-uac-20', 'Clan Ultra AC/20 Ammo'],
  ['clan-rac-2', 'CLRotaryAC2 Ammo'],
  ['clan-rac-5', 'CLRotaryAC5 Ammo'],
  ['clan-rac-10', 'CLRotaryAC10 Ammo'],
  ['clan-rac-20', 'CLRotaryAC20 Ammo'],
  ['clan-lb-2-x-ac', 'Clan LB 2-X Cluster Ammo'],
  ['clan-lb-5-x-ac', 'Clan LB 5-X Cluster Ammo'],
  ['clan-lb-10-x-ac', 'Clan LB 10-X Cluster Ammo'],
  ['clan-lb-20-x-ac', 'Clan LB 20-X Cluster Ammo'],
  ['cllbxac2prototype-registry', 'Clan LB 2-X Cluster Ammo'],
  ['cllbxac5prototype-registry', 'Clan LB 5-X Cluster Ammo'],
  ['cllbxac20prototype-registry', 'Clan LB 20-X Cluster Ammo'],
  ['clultraac2prototype-registry', 'Clan Ultra AC/2 Ammo'],
  ['clultraac10prototype-registry', 'Clan Ultra AC/10 Ammo'],
  ['clultraac20prototype-registry', 'Clan Ultra AC/20 Ammo'],
  ['improved-autocannon-2', 'Improved Autocannon/2 Ammo'],
  ['improved-autocannon-5', 'Improved Autocannon/5 Ammo'],
  ['improved-autocannon-10', 'Improved Autocannon/10 Ammo'],
  ['improved-autocannon-20', 'Improved Autocannon/20 Ammo'],
  ['protomechac2', 'Clan ProtoMech AC/2 Ammo'],
  ['protomechac4', 'Clan ProtoMech AC/4 Ammo'],
  ['protomechac8', 'Clan ProtoMech AC/8 Ammo'],
  ['clan-gauss-rifle', 'Clan Gauss Ammo'],
  ['ap-gauss-rifle', 'CLAPGaussRifle Ammo'],
  ['improved-gauss-rifle', 'Improved Gauss Rifle Ammo'],
  ['islongtom-registry', 'ISLongTomAmmo'],
  [
    'isprimitivelongtom-registry',
    'Primitive Prototype Long Tom Artillery Ammo',
  ],
  ['issniper-registry', 'ISSniperAmmo'],
  ['isthumper-registry', 'ISThumperAmmo'],
  ['arrow-iv-launcher', 'ISArrowIVAmmo'],
  ['clan-arrow-iv-launcher', 'CLArrowIVAmmo'],
  ['prototypearrowiv-registry', 'Prototype Arrow IV Ammo'],
  ['long-tom', 'ISLongTomCannonAmmo'],
  ['sniper-cannon', 'ISSniperCannonAmmo'],
  ['thumper-cannon', 'ISThumperCannonAmmo'],
];

/** Guns the editor once offered and MegaMekLab does not: saved platoons carry them. */
const UNLISTED: readonly GunRow[] = [
  ['machine-gun', 'IS Ammo MG - Full'],
  ['flamer'],
  ['lrm-5', 'IS Ammo LRM-5'],
  ['lrm-10', 'IS Ammo LRM-10'],
  ['lrm-15', 'IS Ammo LRM-15'],
  ['lrm-20', 'IS Ammo LRM-20'],
  ['srm-2', 'IS Ammo SRM-2'],
  ['srm-4', 'IS Ammo SRM-4'],
  ['srm-6', 'IS Ammo SRM-6'],
];

/** The ids and names saved platoons hold; any other gun goes by its catalog id. */
const SAVED_AS: Readonly<Record<string, readonly [id: string, name: string]>> =
  {
    'ac-2': ['ac2', 'Autocannon/2'],
    'ac-5': ['ac5', 'Autocannon/5'],
    'ac-10': ['ac10', 'Autocannon/10'],
    'ac-20': ['ac20', 'Autocannon/20'],
    'machine-gun': ['mg', 'Machine Gun'],
    flamer: ['flamer', 'Flamer'],
    'lrm-5': ['lrm5', 'LRM 5'],
    'lrm-10': ['lrm10', 'LRM 10'],
    'lrm-15': ['lrm15', 'LRM 15'],
    'lrm-20': ['lrm20', 'LRM 20'],
    'srm-2': ['srm2', 'SRM 2'],
    'srm-4': ['srm4', 'SRM 4'],
    'srm-6': ['srm6', 'SRM 6'],
  };

const SAVED_IDS = new Set(Object.values(SAVED_AS).map(([id]) => id));

/** Weight and shots per bin come from the catalog. */
function catalogGun([catalogId, ammoName]: GunRow): IFieldGunCatalogEntry {
  const item = getEquipmentEntry(catalogId)!;
  const [id, name] = SAVED_AS[catalogId] ?? [
    catalogId,
    megaMekEquipmentName(catalogId) ?? item.name,
  ];
  return {
    id,
    name,
    label: SAVED_AS[catalogId] ? name : item.name,
    tonnage: item.weight!,
    crewRequired: fieldGunCrew(item.weight!),
    defaultAmmoRounds: ammoName
      ? getAmmunitionEntry(ammoName)!.shotsPerTon!
      : 0,
    ammoName,
  };
}

let offered: readonly IFieldGunCatalogEntry[] | undefined;
let known: readonly IFieldGunCatalogEntry[] | undefined;

/** The guns the editor offers. */
export function offeredFieldGuns(): readonly IFieldGunCatalogEntry[] {
  offered ??= OFFERED.map(catalogGun);
  return offered;
}

/** When and for whom a listed gun is made, read as an equipment list item. */
export function fieldGunAvailability(
  gun: IFieldGunCatalogEntry,
): IEquipmentTechSide &
  Pick<
    ITemporalEntity,
    'introductionYear' | 'extinctionYear' | 'reintroductionYear'
  > {
  const record = getEquipmentEntry(gun.name)!;
  const rawTechBase = String(record.techBase);
  return {
    introductionYear: record.introductionYear!,
    extinctionYear: record.extinctionYear,
    reintroductionYear: record.reintroductionYear,
    techBase: rawTechBase === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE,
    ...sharedTechFlag(rawTechBase),
  };
}

const knownFieldGuns = (): readonly IFieldGunCatalogEntry[] =>
  (known ??= [...offeredFieldGuns(), ...UNLISTED.map(catalogGun)]);

/** A gun the editor knows by id, offered or only carried by a saved platoon. */
export function findFieldGunById(
  id: string,
): IFieldGunCatalogEntry | undefined {
  return knownFieldGuns().find((g) => g.id === id);
}

/** Resolve a mounted `FIELD_GUNS` row against the guns the editor knows. */
export function findFieldGunCatalogEntry(
  mount: IFieldGunMountRef,
): IFieldGunCatalogEntry | undefined {
  const item = lookupMountedEquipmentEntry(mount);
  if (item?.shotsPerTon !== undefined) return undefined;
  return knownFieldGuns().find(
    (g) =>
      (mount.name !== undefined && g.name === mount.name) ||
      (mount.id !== undefined && g.id === mount.id) ||
      (item !== undefined && getEquipmentEntry(g.name)?.id === item.id),
  );
}

/**
 * Single-owner field-weapon identity and crew resolution for a mounted
 * `FIELD_GUNS` equipment row (the guns the editor knows, then any other
 * MegaMek weapon).
 *
 * Returns `undefined` for ammunition, non-weapon equipment, or unresolved rows
 * so callers preserve them untouched and fail closed on unknown items.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `BLKInfantryFile.java:229` (`loadEquipment(..., LOC_FIELD_GUNS)`)
 * - `ConvInfantry.java:2066-2068` (`isFieldWeapon`: `WeaponType` at `LOC_FIELD_GUNS`)
 * - `TestInfantry.java:361-363` (`fieldGunCrewRequirement`)
 */
export function resolveMountedFieldGunEntry(
  mount: IFieldGunMountRef,
): IFieldGunCatalogEntry | undefined {
  const catalogEntry = findFieldGunCatalogEntry(mount);
  if (catalogEntry) {
    // A loaded gun keeps the spelling of its row, so the file gets it back.
    const spelled = mount.name?.trim();
    return spelled && !SAVED_IDS.has(catalogEntry.id)
      ? { ...catalogEntry, name: spelled }
      : catalogEntry;
  }

  const item = lookupMountedEquipmentEntry(mount);
  if (
    !item ||
    item.shotsPerTon !== undefined ||
    !isNativeMegaMekWeaponMount(item) ||
    item.weight === undefined ||
    !Number.isFinite(item.weight) ||
    item.weight < 0 ||
    isVariableCatalogWeight(item)
  ) {
    return undefined;
  }

  const rawName = mount.name?.trim();
  const displayName =
    rawName ||
    (getEquipmentEntry(item.name)?.id === item.id
      ? item.name
      : (mount.id?.trim() ?? item.id));

  return {
    id: item.id,
    name: displayName,
    tonnage: item.weight,
    crewRequired: fieldGunCrew(item.weight),
    defaultAmmoRounds: 0,
  };
}

/** What ties a gun to its bins: MegaMek's type and rack, else the record. */
export const ammoGroup = (mount: IFieldGunMountRef): string | undefined => {
  const name = mount.name ?? mount.id ?? '';
  // A bin has no entry, so it goes by its own name.
  const ammo = resolveMountedFieldGunEntry(mount)?.ammoName ?? name;
  return (
    getNativeAmmoBVGroup(ammo) ??
    getAmmunitionEntry(ammo.replace(/:Shots\d+#/i, ''))?.id
  );
};

/**
 * Canonical field-weapon identity key for a mounted `FIELD_GUNS` row or
 * editor assignment. Single owner shared by installation projection,
 * `infantryEditedEquipment`, and legacy identity reattachment.
 */
export function resolveFieldGunIdentity(
  mount: IFieldGunMountRef,
): string | undefined {
  return resolveMountedFieldGunEntry(mount)?.id;
}

/**
 * Resolve the canonical identity key for a field-gun assignment input,
 * falling back to its literal `weaponId` when outside resolved equipment.
 */
export function resolveFieldGunAssignmentIdentity(gun: {
  readonly weaponId: string;
  readonly name?: string;
}): string {
  return (
    resolveFieldGunIdentity({ id: gun.weaponId, name: gun.name }) ??
    gun.weaponId
  );
}

/** A field artillery piece, an artillery cannon or neither. */
export function fieldArtilleryKind(
  mount: IFieldGunMountRef,
): 'piece' | 'cannon' | undefined {
  const item = lookupMountedEquipmentEntry(mount);
  if (!item) return undefined;
  const shell = artilleryWeapon(item.id, item.name);
  if (shell) return shell.kind === 'cannon' ? 'cannon' : 'piece';
  return item.category === 'Artillery' || item.special?.includes('artillery')
    ? 'piece'
    : undefined;
}

/** A field artillery piece or artillery cannon (TestInfantry.java:309-311). */
export function isFieldArtillery(mount: IFieldGunMountRef): boolean {
  return fieldArtilleryKind(mount) !== undefined;
}

/** What the field gun rules read of one gun. */
export interface IFieldGunRuleFacts {
  readonly type: string;
  readonly crew: number;
  readonly artillery: boolean;
}

/** The facts of an editor gun; the crew comes from its type, not from a save. */
export function fieldGunRuleFacts(gun: {
  readonly weaponId: string;
  readonly name?: string;
  readonly crewCount: number;
}): IFieldGunRuleFacts {
  const mount = { id: gun.weaponId, name: gun.name };
  return {
    type: resolveFieldGunAssignmentIdentity(gun),
    crew: resolveMountedFieldGunEntry(mount)?.crewRequired ?? gun.crewCount,
    artillery: isFieldArtillery(mount),
  };
}

/** What a platoon's field guns must satisfy (TestInfantry.java:276-299). */
export function fieldGunRuleErrors(
  guns: readonly IFieldGunRuleFacts[],
  troopers: number,
): string[] {
  const [first] = guns;
  if (!first) return [];
  const errors: string[] = [];
  if (guns.length > 1 && first.artillery)
    errors.push('Infantry may only use a single field artillery weapon!');
  if (guns.some((gun) => gun.type !== first.type))
    errors.push('All field guns must be of the same type and size!');
  if (guns.reduce((sum, gun) => sum + gun.crew, 0) > troopers)
    errors.push('Insufficient troopers to operate the field guns!');
  return errors;
}

/** The most guns of one type those rules let a platoon have. */
export function maxFieldGuns(
  { crew, artillery }: IFieldGunRuleFacts,
  troopers: number,
): number {
  const worked = Math.floor(troopers / crew);
  return artillery ? Math.min(1, worked) : worked;
}

/**
 * Build an IInfantryFieldGun instance from a catalog entry with default ammo.
 */
export function buildFieldGun(
  entry: IFieldGunCatalogEntry,
  ammoOverride?: number,
): IInfantryFieldGun {
  const ammoRounds = ammoOverride ?? entry.defaultAmmoRounds;
  return {
    weaponId: entry.id,
    crewCount: entry.crewRequired,
    ammoRounds,
    equipmentId: entry.id,
    name: entry.name,
    crew: entry.crewRequired,
  };
}

/**
 * The most rounds the editor gives one added gun: ten full bins. MegaMek sets
 * no limit, but every bin is a line of the unit file.
 */
export function maxFieldGunRounds(weaponId: string): number {
  return 10 * (findFieldGunById(weaponId)?.defaultAmmoRounds ?? 0);
}

/**
 * Why a file cannot hold a design saved with more rounds than the editor gives
 * a gun today: every bin is a line, and the reader stops at too long a list.
 */
export function tooManyFieldGunRounds(state: {
  readonly fieldGuns?: readonly {
    readonly weaponId: string;
    readonly ammoRounds?: number;
  }[];
}): string | undefined {
  const guns = (state.fieldGuns ?? []).flatMap(
    ({ weaponId, ammoRounds = 0 }) => {
      const most = maxFieldGunRounds(weaponId);
      return ammoRounds > most
        ? [
            `${ammoRounds.toLocaleString('en-US')} rounds for the ${findFieldGunById(weaponId)?.name ?? weaponId}; set ${most} or fewer`,
          ]
        : [];
    },
  );
  return guns.length === 0
    ? undefined
    : `A BLK file cannot hold ${guns.join(', or ')} and save again.`;
}

/**
 * The bins a unit file lists for the rounds the editor shows on the guns: full
 * ones, then one with the rest (`:Shots6#`, BLKFile.java:279-287,361-364). A
 * gun from a loaded file shows none; its bins are mounted rows of their own.
 */
export function fieldGunAmmoLines(
  guns: readonly { readonly weaponId: string; readonly ammoRounds?: number }[],
): string[] {
  return guns.flatMap(({ weaponId, ammoRounds = 0 }) => {
    const { ammoName, defaultAmmoRounds: full } =
      findFieldGunById(weaponId) ?? {};
    if (!ammoName || !full || !(ammoRounds > 0)) return [];
    const rest = Math.floor(ammoRounds % full);
    return [
      ...new Array<string>(Math.floor(ammoRounds / full)).fill(ammoName),
      ...(rest > 0 ? [`${ammoName}:Shots${rest}#`] : []),
    ];
  });
}

/**
 * Normalize a legacy store field gun into the current spec-compatible shape.
 */
export function normalizeInfantryFieldGun(
  gun: IInfantryFieldGun,
): IInfantryFieldGun {
  const weaponId = gun.weaponId || gun.equipmentId;
  const crewCount = gun.crewCount || gun.crew;
  const ammoRounds =
    typeof gun.ammoRounds === 'number' ? Math.max(0, gun.ammoRounds) : 0;
  return {
    ...gun,
    weaponId,
    crewCount,
    equipmentId: gun.equipmentId || weaponId,
    crew: gun.crew || crewCount,
    ammoRounds,
  };
}
