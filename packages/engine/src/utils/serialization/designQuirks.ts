/**
 * The one owner of a design's quirks. A BattleMech's unit quirks are the file's
 * until the player edits them. A weapon's quirks sit on its mount, so they
 * follow the weapon when it moves, and a save re-keys them from where the
 * mount then is, as MegaMekLab does (MegaMek Mek.java:5241-5247,
 * Entity.java:19096-19110). A vehicle or aircraft editor holds its file's
 * lists: unit quirks are edited, weapon quirks are only carried to the save.
 */
import type { IUnitContract } from '@/types/contracts';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type {
  ICarriedQuirks,
  IUnitQuirkActions,
} from '@/types/unit/CarriedQuirks';
import type { UnitState } from '@/unit-editor/unitState';

import { mapLocation } from '@/services/conversion/LocationMappings';
import { MTF_LOCATION_CODES } from '@/services/conversion/MTFParser.mapping';
import {
  getTechHintFromToken,
  resolveEquipmentId,
} from '@/services/units/unitLoaderService/equipmentResolution';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { modifiedPatch } from '@/unit-editor/unitStoreIdentityActions';
import { mountedCriticalName } from '@/utils/construction/equipmentBVCatalogData';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { nativeQuirkId } from '@/utils/gameplay/quirkModifiers/catalog';
import { itemAt } from '@/utils/indexed';

import { parseNativeWeaponQuirkKey } from './weaponQuirkParsing';

type ISourceQuirks = Pick<IUnitContract, 'quirks' | 'weaponQuirks'>;
type QuirkState = Pick<
  UnitState,
  'quirks' | 'namedWeaponQuirks' | 'equipment' | 'bvContext'
>;
type UnitQuirkList = Pick<UnitState, 'quirks' | 'bvContext'>;

/**
 * Whether `name`, as a unit file spells a weapon, is this mount. The name owns
 * its side, independent of any unit or mount mode: a CL-prefixed or
 * Clan-marked name is the Clan item, any other name the Inner Sphere item.
 * MegaMek also requires a weapon or club (Entity.java:17284-17287); the
 * catalog's categories cannot express that, so only ammunition is excluded.
 */
function isWeapon(name: string, mount: IMountedEquipmentInstance): boolean {
  const clan = getTechHintFromToken(name) === 'clan';
  return (
    mount.category !== EquipmentCategory.AMMUNITION &&
    resolveEquipmentId(
      name,
      clan ? TechBase.CLAN : TechBase.INNER_SPHERE,
      clan ? TechBaseMode.CLAN : TechBaseMode.INNER_SPHERE,
      undefined,
    ).resolvedId === mount.equipmentId
  );
}

/** Whether the mount has the critical slot that a native key names. */
function holdsCell(
  mount: IMountedEquipmentInstance,
  location: string,
  slot: number,
): boolean {
  const named = mapLocation(location);
  return getSlotParts(mount).some(
    (part) => part.location === named && part.slots.includes(slot),
  );
}

/**
 * Copies of the lists a vehicle or aircraft design has, for loading, copying
 * and saving it. An empty list has no key, so a design without quirks saves
 * and fingerprints as it did before editors held them.
 */
export function carriedQuirkFacts({
  quirks,
  weaponQuirks,
}: ICarriedQuirks): ISourceQuirks {
  const weapons = Object.entries(weaponQuirks ?? {});
  return {
    ...(quirks?.length ? { quirks: [...quirks] } : {}),
    ...(weapons.length > 0
      ? {
          weaponQuirks: Object.fromEntries(
            weapons.map(([key, ids]) => [key, [...ids]]),
          ),
        }
      : {}),
  };
}

/** The unit's quirks: the player's list, or else the loaded file's. */
export function unitQuirkIds(state: UnitQuirkList): readonly string[] {
  const source = state.bvContext?.source as ISourceQuirks | undefined;
  return state.quirks ?? source?.quirks ?? [];
}

/**
 * Puts a unit file's weapon quirks on their mounts. `namedWeaponQuirks` marks a
 * state that has them, so an edited draft keeps its edits. A state without a
 * loaded source also takes the unit quirks.
 */
export function withDesignQuirks<T extends QuirkState>(
  state: T,
  source: unknown,
): T {
  const { quirks, weaponQuirks } = (source ?? {}) as ISourceQuirks;
  const unit =
    !state.bvContext && quirks && !state.quirks
      ? { ...state, quirks: [...quirks] }
      : state;
  if (!weaponQuirks || state.namedWeaponQuirks) return unit;
  const equipment = [...state.equipment];
  const named: Record<string, readonly string[]> = {};
  for (const [key, ids] of Object.entries(weaponQuirks)) {
    const native = parseNativeWeaponQuirkKey(key);
    if (!native) {
      named[key] = ids;
      continue;
    }
    const at = equipment.findIndex(
      (mount) =>
        holdsCell(mount, native.location, native.slot) &&
        isWeapon(native.weapon, mount),
    );
    // An entry that names no mounted weapon is dropped, as MegaMek drops it.
    if (at < 0) continue;
    const mount = itemAt(equipment, at);
    equipment[at] = {
      ...mount,
      weaponQuirks: {
        ids: [...(mount.weaponQuirks?.ids ?? []), ...ids],
        weapon: native.weapon,
        equipmentId: mount.equipmentId,
        key,
      },
    };
  }
  return { ...unit, equipment, namedWeaponQuirks: named };
}

/**
 * The file's weapon quirks whose weapon the unit still mounts, for the families
 * whose mounts do not carry quirks. A key is kept when any mount is that
 * weapon, by resolved catalog id or by name; its location is not checked.
 * A battle armor mount's qualifiers (`ISBAMediumLaser:DWP`) are not part of
 * its name: MegaMek writes a quirk under the bare internal name
 * (BLKFile.java:836-849, MegaMek 48fcb2f64).
 */
export function mountedWeaponQuirks(
  weaponQuirks: ICarriedQuirks['weaponQuirks'],
  mounts: readonly { readonly equipmentId: string; readonly name: string }[],
): ICarriedQuirks['weaponQuirks'] {
  const plain = (name: string) =>
    itemAt(name.split(':', 1), 0)
      .replace(/^(IS|CL|Clan )/, '')
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase();
  const kept = Object.entries(weaponQuirks ?? {}).filter(([key]) => {
    const name = parseNativeWeaponQuirkKey(key)?.weapon ?? key;
    const clan = getTechHintFromToken(name) === 'clan';
    const id = resolveEquipmentId(
      name,
      clan ? TechBase.CLAN : TechBase.INNER_SPHERE,
      clan ? TechBaseMode.CLAN : TechBaseMode.INNER_SPHERE,
      undefined,
    ).resolvedId;
    return mounts.some(
      (mount) =>
        mount.equipmentId.split(':', 1)[0] === id ||
        // A save names the mount for display; its id is the file's name.
        mount.equipmentId.toLowerCase() === name.toLowerCase() ||
        plain(mount.name) === plain(name) ||
        plain(mount.equipmentId) === plain(name),
    );
  });
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** The file's quirk fields, keeping only weapons the unit still mounts. */
export function mountedSourceQuirks(
  source: ICarriedQuirks | undefined,
  mounts: Parameters<typeof mountedWeaponQuirks>[1],
): ISourceQuirks {
  return carriedQuirkFacts({
    quirks: source?.quirks,
    weaponQuirks: mountedWeaponQuirks(source?.weaponQuirks, mounts),
  });
}

/** The name a unit file gives a mount, checked against the reader above. */
function weaponToken(mount: IMountedEquipmentInstance): string {
  const compact = mount.name.replace(/\s+/g, '');
  const names = [
    mountedCriticalName(mount.name, mount.equipmentId, true),
    mount.name,
    `CL${compact}`,
    `Clan ${mount.name}`,
    `IS${compact}`,
  ];
  return names.find((name) => isWeapon(name, mount)) ?? mount.name;
}

/** `LOCATION:SLOT:WEAPON`; undefined while the mount is not placed. */
function weaponKey(mount: IMountedEquipmentInstance): string | undefined {
  const { key, weapon } = mount.weaponQuirks!;
  const read = key ? parseNativeWeaponQuirkKey(key) : undefined;
  if (read && holdsCell(mount, read.location, read.slot)) return key;
  const slot = mount.slots?.[0];
  const code = Object.keys(MTF_LOCATION_CODES).find(
    (candidate) => mapLocation(candidate) === mount.location,
  );
  return code === undefined || slot === undefined
    ? undefined
    : `${code}:${slot}:${weapon}`;
}

/** The `quirks` and `weaponQuirks` a save writes. */
export function designQuirkFacts(state: QuirkState): ISourceQuirks {
  const weaponQuirks: Record<string, string[]> = {};
  for (const mount of state.equipment) {
    const given = mount.weaponQuirks;
    // Another item put in the same mount does not inherit the quirk.
    if (!given || given.equipmentId !== mount.equipmentId) continue;
    const key = weaponKey(mount);
    if (key) weaponQuirks[key] = [...given.ids];
  }
  // A name key has no slot and stays while any mount is that weapon.
  for (const [name, ids] of Object.entries(state.namedWeaponQuirks ?? {})) {
    if (state.equipment.some((mount) => isWeapon(name, mount)))
      weaponQuirks[name] = [...ids];
  }
  const quirks = unitQuirkIds(state);
  return {
    ...(quirks.length > 0 ? { quirks: [...quirks] } : {}),
    ...(Object.keys(weaponQuirks).length > 0 ? { weaponQuirks } : {}),
  };
}

export function addUnitQuirk(
  state: UnitQuirkList,
  catalogId: string,
): Pick<UnitState, 'quirks'> {
  return { quirks: [...unitQuirkIds(state), nativeQuirkId(catalogId)] };
}

export function removeUnitQuirk(
  state: UnitQuirkList,
  index: number,
): Pick<UnitState, 'quirks'> {
  const left = unitQuirkIds(state).filter((_, at) => at !== index);
  const source = state.bvContext?.source as ISourceQuirks | undefined;
  // An emptied list must still overrule a file that has quirks.
  return { quirks: left.length > 0 || source?.quirks ? left : undefined };
}

/** The unit quirk edits of the vehicle and aircraft stores. */
export function createUnitQuirkActions<TState extends UnitQuirkList>(
  set: (partial: (state: TState) => Partial<TState>) => void,
): IUnitQuirkActions {
  return {
    addQuirk: (catalogId) =>
      set(
        (state) =>
          modifiedPatch(addUnitQuirk(state, catalogId)) as Partial<TState>,
      ),
    removeQuirk: (index) =>
      set(
        (state) =>
          modifiedPatch(removeUnitQuirk(state, index)) as Partial<TState>,
      ),
  };
}

export function addWeaponQuirk(
  state: QuirkState,
  instanceId: string,
  catalogId: string,
): Pick<UnitState, 'namedWeaponQuirks' | 'equipment'> {
  return {
    namedWeaponQuirks: state.namedWeaponQuirks ?? {},
    equipment: state.equipment.map((mount) => {
      if (mount.instanceId !== instanceId) return mount;
      const given =
        mount.weaponQuirks?.equipmentId === mount.equipmentId
          ? mount.weaponQuirks
          : undefined;
      return {
        ...mount,
        weaponQuirks: {
          ids: [...(given?.ids ?? []), nativeQuirkId(catalogId)],
          weapon: given?.weapon ?? weaponToken(mount),
          equipmentId: mount.equipmentId,
          key: given?.key,
        },
      };
    }),
  };
}

/** `owner` is a mount's instance id, or the name of a name-keyed entry. */
export function removeWeaponQuirk(
  state: QuirkState,
  owner: string,
  index: number,
): Pick<UnitState, 'namedWeaponQuirks' | 'equipment'> {
  const without = (ids: readonly string[]) =>
    ids.filter((_, at) => at !== index);
  const named = { ...state.namedWeaponQuirks };
  if (named[owner]) {
    const left = without(named[owner]);
    if (left.length > 0) named[owner] = left;
    else delete named[owner];
  }
  return {
    namedWeaponQuirks: named,
    equipment: state.equipment.map((mount) => {
      if (mount.instanceId !== owner || !mount.weaponQuirks) return mount;
      const ids = without(mount.weaponQuirks.ids);
      return {
        ...mount,
        weaponQuirks:
          ids.length > 0 ? { ...mount.weaponQuirks, ids } : undefined,
      };
    }),
  };
}
