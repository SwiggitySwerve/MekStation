/**
 * Quirks of a battle armor, infantry or ProtoMech design. Until the player
 * edits them they are the loaded file's; an edited list is the whole one, so an
 * emptied list stays empty.
 */
import type {
  ICarriedQuirks,
  ISmallUnitQuirkActions,
} from '@/types/unit/CarriedQuirks';

import { modifiedPatch } from '@/unit-editor/unitStoreIdentityActions';

import { addUnitQuirk, removeUnitQuirk } from './designQuirks';
import { parseNativeWeaponQuirkKey } from './weaponQuirkParsing';

interface ISmallUnit extends ICarriedQuirks {
  readonly librarySource?: ICarriedQuirks;
}

export function smallUnitQuirks(state: ISmallUnit): ICarriedQuirks {
  return {
    quirks: state.quirks ?? state.librarySource?.quirks,
    weaponQuirks: state.weaponQuirks ?? state.librarySource?.weaponQuirks,
  };
}

/** The list the unit quirk edits of `designQuirks` start from. */
const unitList = (state: ISmallUnit) => ({
  quirks: [...(smallUnitQuirks(state).quirks ?? [])],
});

function removeWeaponQuirk(state: ISmallUnit, key: string, index: number) {
  const named = { ...smallUnitQuirks(state).weaponQuirks };
  const left = (named[key] ?? []).filter((_, at) => at !== index);
  if (left.length > 0) named[key] = left;
  else delete named[key];
  return { weaponQuirks: overruling(state, named) };
}

/** An emptied map must still overrule a file that has weapon quirks. */
function overruling(
  state: ISmallUnit,
  named: NonNullable<ICarriedQuirks['weaponQuirks']>,
): ICarriedQuirks['weaponQuirks'] {
  return Object.keys(named).length > 0 || state.librarySource?.weaponQuirks
    ? named
    : undefined;
}

interface IFileMount {
  readonly id: string;
  readonly unitLocation?: string;
}

/**
 * The weapon quirks after the mounts change from `state.equipment` to `next`:
 * an entry leaves with its weapon and otherwise takes the slot the weapon has
 * now. A slot counts the items of one file location in order
 * (BLKFile.java:836-849, MegaMek 48fcb2f64). An entry on no mount stays.
 */
export function weaponQuirksAfterMounts(
  state: ISmallUnit & { readonly equipment: readonly IFileMount[] },
  next: readonly IFileMount[],
): ICarriedQuirks {
  const { weaponQuirks } = smallUnitQuirks(state);
  if (!weaponQuirks) return {};
  const kept = Object.entries(weaponQuirks).flatMap(([key, ids]) => {
    const native = parseNativeWeaponQuirkKey(key);
    const inPlace = (mount: IFileMount) =>
      mount.unitLocation === native?.location;
    const owner = native && state.equipment.filter(inPlace)[native.slot];
    if (!owner) return [[key, ids] as const];
    const slot = next.filter(inPlace).findIndex(({ id }) => id === owner.id);
    return slot < 0
      ? []
      : [[`${native.location}:${slot}:${native.weapon}`, ids] as const];
  });
  return { weaponQuirks: overruling(state, Object.fromEntries(kept)) };
}

/** The quirk edits of the three small-unit stores. */
export function createSmallUnitQuirkActions<TState extends ISmallUnit>(
  set: (partial: (state: TState) => Partial<TState>) => void,
): ISmallUnitQuirkActions {
  const edit = (change: (state: TState) => object) =>
    set((state) => modifiedPatch(change(state)) as Partial<TState>);
  return {
    addQuirk: (catalogId) =>
      edit((state) => addUnitQuirk(unitList(state), catalogId)),
    removeQuirk: (index) =>
      edit((state) => {
        const { quirks } = removeUnitQuirk(unitList(state), index);
        // An emptied list must still overrule a file that has quirks.
        return {
          quirks: quirks ?? (state.librarySource?.quirks ? [] : undefined),
        };
      }),
    removeWeaponQuirk: (key, index) =>
      edit((state) => removeWeaponQuirk(state, key, index)),
  };
}
