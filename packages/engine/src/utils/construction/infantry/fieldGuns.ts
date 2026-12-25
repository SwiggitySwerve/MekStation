/**
 * Infantry Field Gun Catalog and Crew Logic
 *
 * Approved field gun list per TechManual. A field gun is a mech-scale
 * weapon towed on a cart and crewed by platoon members. Crew members
 * do NOT fire personal weapons while operating the gun.
 *
 * Field guns are only available to Foot and Motorized platoons.
 */

import type {
  IFieldGunCatalogEntry,
  IInfantryFieldGun,
} from '@/types/unit/InfantryInterfaces';

import {
  isNativeMegaMekWeaponMount,
  isVariableCatalogWeight,
} from '../catalogWeight';
import { getEquipmentEntry } from '../equipmentBVResolver';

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

/**
 * Weapons approved for field gun deployment.
 * crewRequired follows TW table (heavier weapons need more crew).
 * Field guns do not consume unit construction tonnage: the gun is deployed or
 * towed. `tonnage` is the deployed weapon's, for reference.
 */
export const FIELD_GUN_CATALOG: readonly IFieldGunCatalogEntry[] = [
  {
    id: 'mg',
    name: 'Machine Gun',
    tonnage: 0.5,
    crewRequired: 2,
    defaultAmmoRounds: 200,
    ammoName: 'IS Ammo MG - Full',
  },
  {
    id: 'flamer',
    name: 'Flamer',
    tonnage: 1,
    crewRequired: 2,
    defaultAmmoRounds: 0,
  },
  {
    id: 'ac2',
    name: 'Autocannon/2',
    tonnage: 6,
    crewRequired: 2,
    defaultAmmoRounds: 45,
    ammoName: 'IS Ammo AC/2',
  },
  {
    id: 'ac5',
    name: 'Autocannon/5',
    tonnage: 8,
    crewRequired: 3,
    defaultAmmoRounds: 20,
    ammoName: 'IS Ammo AC/5',
  },
  {
    id: 'ac10',
    name: 'Autocannon/10',
    tonnage: 12,
    crewRequired: 4,
    defaultAmmoRounds: 10,
    ammoName: 'IS Ammo AC/10',
  },
  {
    id: 'ac20',
    name: 'Autocannon/20',
    tonnage: 14,
    crewRequired: 5,
    defaultAmmoRounds: 5,
    ammoName: 'IS Ammo AC/20',
  },
  {
    id: 'lrm5',
    name: 'LRM 5',
    tonnage: 2,
    crewRequired: 2,
    defaultAmmoRounds: 24,
    ammoName: 'IS Ammo LRM-5',
  },
  {
    id: 'lrm10',
    name: 'LRM 10',
    tonnage: 5,
    crewRequired: 3,
    defaultAmmoRounds: 12,
    ammoName: 'IS Ammo LRM-10',
  },
  {
    id: 'lrm15',
    name: 'LRM 15',
    tonnage: 7,
    crewRequired: 3,
    defaultAmmoRounds: 8,
    ammoName: 'IS Ammo LRM-15',
  },
  {
    id: 'lrm20',
    name: 'LRM 20',
    tonnage: 10,
    crewRequired: 4,
    defaultAmmoRounds: 6,
    ammoName: 'IS Ammo LRM-20',
  },
  {
    id: 'srm2',
    name: 'SRM 2',
    tonnage: 1,
    crewRequired: 2,
    defaultAmmoRounds: 50,
    ammoName: 'IS Ammo SRM-2',
  },
  {
    id: 'srm4',
    name: 'SRM 4',
    tonnage: 2,
    crewRequired: 2,
    defaultAmmoRounds: 25,
    ammoName: 'IS Ammo SRM-4',
  },
  {
    id: 'srm6',
    name: 'SRM 6',
    tonnage: 3,
    crewRequired: 3,
    defaultAmmoRounds: 15,
    ammoName: 'IS Ammo SRM-6',
  },
] as const;

/**
 * Find a field gun catalog entry by equipment ID.
 * Returns undefined if the ID is not in the approved list.
 */
export function findFieldGunById(
  id: string,
): IFieldGunCatalogEntry | undefined {
  return FIELD_GUN_CATALOG.find((g) => g.id === id);
}

/**
 * Resolve a mounted `FIELD_GUNS` row against the 13-entry approved editor
 * catalog (`FIELD_GUN_CATALOG`).
 */
export function findFieldGunCatalogEntry(
  mount: IFieldGunMountRef,
): IFieldGunCatalogEntry | undefined {
  const item = lookupMountedEquipmentEntry(mount);
  if (item?.shotsPerTon !== undefined) return undefined;
  return FIELD_GUN_CATALOG.find(
    (g) =>
      (mount.name !== undefined && g.name === mount.name) ||
      (mount.id !== undefined && g.id === mount.id) ||
      (item !== undefined && getEquipmentEntry(g.name)?.id === item.id),
  );
}

/**
 * Single-owner field-weapon identity and crew resolution for a mounted
 * `FIELD_GUNS` equipment row (approved editor catalog guns plus native
 * MegaMek field guns and field artillery).
 *
 * Returns `undefined` for ammunition, non-weapon equipment, or unresolved rows
 * so callers preserve them untouched and fail closed on unknown items.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `BLKInfantryFile.java:229` (`loadEquipment(..., LOC_FIELD_GUNS)`)
 * - `ConvInfantry.java:2066-2068` (`isFieldWeapon`: `WeaponType` at `LOC_FIELD_GUNS`)
 * - `TestInfantry.java:276-299,361-363` (`fieldGunCrewRequirement = Math.max(2, ceil(tonnage))`)
 */
export function resolveMountedFieldGunEntry(
  mount: IFieldGunMountRef,
): IFieldGunCatalogEntry | undefined {
  const catalogEntry = findFieldGunCatalogEntry(mount);
  if (catalogEntry) return catalogEntry;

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
    crewRequired: Math.max(2, Math.ceil(item.weight)),
    defaultAmmoRounds: 0,
  };
}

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
 * Return the crew count derived from the approved field-gun catalog.
 */
export function deriveFieldGunCrewCount(weaponId: string): number | undefined {
  return findFieldGunById(weaponId)?.crewRequired;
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

/**
 * Sum all crew slots used by a list of field guns.
 * A platoon may carry multiple guns but crew counts accumulate.
 */
export function totalFieldGunCrew(guns: readonly IInfantryFieldGun[]): number {
  return guns.reduce((sum, g) => sum + g.crewCount, 0);
}
