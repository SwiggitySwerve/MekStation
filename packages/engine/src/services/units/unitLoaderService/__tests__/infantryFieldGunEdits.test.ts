import {
  computeInfantryStateBV,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';
import {
  FIELD_GUN_CATALOG,
  buildFieldGun,
} from '@/utils/construction/infantry/fieldGuns';

import {
  type Mount,
  catalog,
  rows,
  troopers,
  authored,
  opened,
  saveAndReopen,
  expectSavedAs,
} from './infantryFieldGunEdits.test-helpers';

const ac5Rows = rows.filter((row) => row.location === 'FIELD_GUNS');
const ac2Rows: Mount[] = [
  { id: 'autocannon-2', name: 'Autocannon/2', location: 'FIELD_GUNS' },
  { id: 'is-ammo-ac-2', name: 'IS Ammo AC/2', location: 'FIELD_GUNS' },
];

/** The row of an added gun's bin, spelled as in a unit file. */
const bin = (name: string): Mount => ({
  id: name,
  name,
  location: 'FIELD_GUNS',
});

function gun(id: string) {
  const entry = FIELD_GUN_CATALOG.find((g) => g.id === id);
  if (!entry) throw new Error(`no field gun ${id}`);
  return buildFieldGun(entry);
}

it('prices the catalog AC/5 point with its three guns and bins', () => {
  const bv = computeInfantryStateBV(opened(catalog));
  expect(bv.final).toBe(254);
  expect(opened(catalog).fieldGuns.map((g) => g.weaponId)).toEqual([
    'ac5',
    'ac5',
    'ac5',
  ]);
});

it('removes one gun type and keeps the other type with its bin untouched', () => {
  const source = authored([...rows, ...ac2Rows]);
  const state = opened(source);
  expect(state.fieldGuns.map((g) => g.weaponId)).toEqual([
    'ac5',
    'ac5',
    'ac5',
    'ac2',
  ]);
  const edited = {
    ...state,
    fieldGuns: state.fieldGuns.filter((g) => g.weaponId !== 'ac5'),
  };
  const { stored } = expectSavedAs(edited, [...troopers, ...ac2Rows]);
  // Kept rows are the source rows, not rebuilt ones.
  expect(stored.equipment?.[1]).toEqual(source.equipment?.[7]);
});

it('adds a gun and its bin as bare rows without inventing mount metadata', () => {
  const state = opened(catalog);
  const edited = { ...state, fieldGuns: [...state.fieldGuns, gun('ac2')] };
  // A type the source never named takes the equipment catalog id.
  expectSavedAs(edited, [
    ...rows,
    { id: 'ac-2', name: 'Autocannon/2', location: 'FIELD_GUNS' },
    bin('IS Ammo AC/2'),
  ]);
});

it('adds another gun of an existing type and keeps the existing bins', () => {
  const state = opened(catalog);
  const edited = { ...state, fieldGuns: [...state.fieldGuns, gun('ac5')] };
  expectSavedAs(edited, [
    ...rows,
    { id: 'autocannon-5', name: 'Autocannon/5', location: 'FIELD_GUNS' },
    bin('IS Ammo AC/5'),
  ]);
});

it('keeps the catalog installations on an unedited save', () => {
  const state = opened(catalog);
  const { stored } = saveAndReopen(state);
  expect(stored.equipment).toEqual(rows);
  expect(stored.fieldGuns).toEqual(catalog.fieldGuns);
  expect(ac5Rows).toHaveLength(6);
});

it('writes the installation on a new design without a library source', () => {
  const state = { ...createDefaultInfantryState(), fieldGuns: [gun('ac2')] };
  const { stored, reopened } = saveAndReopen(state);
  expect(stored.equipment).toEqual([
    expect.objectContaining({
      id: 'ac-2',
      name: 'Autocannon/2',
      location: 'FIELD_GUNS',
    }),
    bin('IS Ammo AC/2'),
  ]);
  expect(reopened.fieldGuns).toEqual(state.fieldGuns);
  expect(computeInfantryStateBV(reopened)).toEqual(
    computeInfantryStateBV(state),
  );
  expect(saveAndReopen(reopened).stored.equipment).toEqual(stored.equipment);
});
