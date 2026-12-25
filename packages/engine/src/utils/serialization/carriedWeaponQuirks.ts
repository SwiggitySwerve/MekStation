import type {
  AerospaceLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
/**
 * Weapon quirks of a vehicle or aircraft design. In the editor they sit on the
 * mount, so they move and leave with it; a file and a stored draft hold them
 * under `LOCATION:SLOT:WEAPON`, the slot counting the items of that location
 * in the order the file lists them (BLKFile.java:225-230 and 836-849,
 * MegaMek 48fcb2f64).
 */
import type { IMountedWeaponQuirks } from '@/types/equipment/MountedEquipment';
import type {
  ICarriedQuirkActions,
  ICarriedQuirks,
} from '@/types/unit/CarriedQuirks';

import { aerospaceContractArc } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { modifiedPatch } from '@/unit-editor/unitStoreIdentityActions';
import {
  getAerospaceEquipmentLocationAbbr,
  getVehicleEquipmentLocationAbbr,
} from '@/utils/equipment/equipmentLocations';
import { nativeQuirkId } from '@/utils/gameplay/quirkModifiers/catalog';

import {
  addUnitQuirk,
  carriedQuirkFacts,
  mountedWeaponQuirks,
  removeUnitQuirk,
  weaponToken,
} from './designQuirks';
import { parseNativeWeaponQuirkKey } from './weaponQuirkParsing';

interface IQuirkMount {
  readonly id: string;
  readonly equipmentId: string;
  readonly name: string;
  readonly location: string;
  readonly isAmmo?: boolean;
  readonly weaponQuirks?: IMountedWeaponQuirks;
}

/** `weaponQuirks` holds only the entries that sit on no mount. */
interface ICarrier<M extends IQuirkMount = IQuirkMount> extends ICarriedQuirks {
  readonly unitType: UnitType;
  readonly equipment: readonly M[];
  readonly secondaryTurret?: unknown;
}

function locationCode(state: ICarrier, location: string): string {
  const aircraft =
    state.unitType === UnitType.AEROSPACE ||
    state.unitType === UnitType.CONVENTIONAL_FIGHTER ||
    state.unitType === UnitType.SMALL_CRAFT;
  return aircraft
    ? getAerospaceEquipmentLocationAbbr(
        aerospaceContractArc(
          location as AerospaceLocation,
          state.unitType === UnitType.SMALL_CRAFT,
        ),
      )
    : getVehicleEquipmentLocationAbbr(
        location as VehicleLocation,
        Boolean(state.secondaryTurret),
      );
}

/** Each mount's `LOCATION:SLOT`, in mount order. */
function mountCells(state: ICarrier): readonly string[] {
  const used: Record<string, number> = {};
  return state.equipment.map(({ location }) => {
    const code = locationCode(state, location);
    const slot = used[code] ?? 0;
    used[code] = slot + 1;
    return `${code}:${slot}`;
  });
}

const isNamed = (name: string, mount: IQuirkMount): boolean =>
  !mount.isAmmo && mountedWeaponQuirks({ [name]: [] }, [mount]) !== undefined;

/** The quirks a mount holds; another item put in the mount has none. */
const heldBy = (mount: IQuirkMount): IMountedWeaponQuirks | undefined =>
  mount.weaponQuirks?.equipmentId === mount.equipmentId
    ? mount.weaponQuirks
    : undefined;

/**
 * Moves each entry that names a weapon in its location and slot onto that
 * mount. An entry under a plain name, or whose cell holds something else, stays
 * in `weaponQuirks` as it was.
 */
export function attachWeaponQuirks<M extends IQuirkMount>(
  state: ICarrier<M>,
): { equipment: M[]; weaponQuirks: ICarriedQuirks['weaponQuirks'] } {
  const equipment = [...state.equipment];
  const cells = mountCells(state);
  const left: Record<string, readonly string[]> = {};
  for (const [key, ids] of Object.entries(state.weaponQuirks ?? {})) {
    const native = parseNativeWeaponQuirkKey(key);
    const at = native ? cells.indexOf(`${native.location}:${native.slot}`) : -1;
    const mount = equipment[at];
    if (!native || !mount || heldBy(mount) || !isNamed(native.weapon, mount)) {
      left[key] = ids;
      continue;
    }
    equipment[at] = {
      ...mount,
      weaponQuirks: {
        ids: [...ids],
        weapon: native.weapon,
        equipmentId: mount.equipmentId,
      },
    };
  }
  return {
    equipment,
    weaponQuirks: Object.keys(left).length > 0 ? left : undefined,
  };
}

/** The entries on no mount, kept while the design still mounts that weapon. */
export function unplacedWeaponQuirks(
  state: Pick<ICarrier, 'weaponQuirks' | 'equipment'>,
): ICarriedQuirks['weaponQuirks'] {
  return mountedWeaponQuirks(
    state.weaponQuirks,
    state.equipment.filter((mount) => !mount.isAmmo),
  );
}

/** The `quirks` and `weaponQuirks` a save, a draft or a sheet holds. */
export function carriedDesignQuirks(
  state: ICarrier,
): ReturnType<typeof carriedQuirkFacts> {
  const cells = mountCells(state);
  const placed = state.equipment.flatMap((mount, at) => {
    const held = heldBy(mount);
    return held ? [[`${cells[at]}:${held.weapon}`, held.ids] as const] : [];
  });
  return carriedQuirkFacts({
    quirks: state.quirks,
    weaponQuirks: {
      ...unplacedWeaponQuirks(state),
      ...Object.fromEntries(placed),
    },
  });
}

/** A vehicle or aircraft draft as stored: the quirks back in their map. */
export function storedQuirkMounts<M extends IQuirkMount>(
  state: ICarrier<M>,
): ReturnType<typeof carriedQuirkFacts> & { equipment: M[] } {
  return {
    equipment: state.equipment.map(
      ({ weaponQuirks: _, ...mount }) => mount as M,
    ),
    ...carriedDesignQuirks(state),
  };
}

/**
 * Reads a stored draft over a new store. The stored map is the whole one, so
 * without it the design has no weapon quirks.
 */
export function mergeCarriedDraft<TState extends ICarrier>(
  persisted: unknown,
  current: TState,
): TState {
  if (!persisted) return current;
  const draft = persisted as Partial<TState>;
  const merged = { ...current, ...draft, weaponQuirks: draft.weaponQuirks };
  return { ...merged, ...attachWeaponQuirks(merged) };
}

function addWeaponQuirk<M extends IQuirkMount>(
  state: ICarrier<M>,
  mountId: string,
  catalogId: string,
) {
  return {
    equipment: state.equipment.map((mount) => {
      if (mount.id !== mountId) return mount;
      const held = heldBy(mount);
      return {
        ...mount,
        weaponQuirks: {
          ids: [...(held?.ids ?? []), nativeQuirkId(catalogId)],
          weapon: held?.weapon ?? weaponToken(mount),
          equipmentId: mount.equipmentId,
        },
      };
    }),
  };
}

/** `owner` is a mount's id, or the key of an entry on no mount. */
function removeWeaponQuirk<M extends IQuirkMount>(
  state: ICarrier<M>,
  owner: string,
  index: number,
) {
  const without = (ids: readonly string[]) =>
    ids.filter((_, at) => at !== index);
  const named = { ...state.weaponQuirks };
  if (named[owner]) {
    const left = without(named[owner]);
    if (left.length > 0) named[owner] = left;
    else delete named[owner];
  }
  return {
    weaponQuirks: Object.keys(named).length > 0 ? named : undefined,
    equipment: state.equipment.map((mount) => {
      if (mount.id !== owner || !mount.weaponQuirks) return mount;
      const ids = without(mount.weaponQuirks.ids);
      return {
        ...mount,
        weaponQuirks:
          ids.length > 0 ? { ...mount.weaponQuirks, ids } : undefined,
      };
    }),
  };
}

/** The quirk edits of the vehicle and aircraft stores. */
export function createCarriedQuirkActions<
  TState extends ICarrier & Parameters<typeof addUnitQuirk>[0],
>(
  set: (partial: (state: TState) => Partial<TState>) => void,
): ICarriedQuirkActions {
  const edit = (change: (state: TState) => object) =>
    set((state) => modifiedPatch(change(state)) as Partial<TState>);
  return {
    addQuirk: (catalogId: string) =>
      edit((state) => addUnitQuirk(state, catalogId)),
    removeQuirk: (index: number) =>
      edit((state) => removeUnitQuirk(state, index)),
    addWeaponQuirk: (mountId: string, catalogId: string) =>
      edit((state) => addWeaponQuirk(state, mountId, catalogId)),
    removeWeaponQuirk: (owner: string, index: number) =>
      edit((state) => removeWeaponQuirk(state, owner, index)),
  };
}
