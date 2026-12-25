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
  const overrules =
    Object.keys(named).length > 0 || state.librarySource?.weaponQuirks;
  return { weaponQuirks: overrules ? named : undefined };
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
