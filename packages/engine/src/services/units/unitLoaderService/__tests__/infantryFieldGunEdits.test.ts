import fs from 'fs';

import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  FIELD_GUN_CATALOG,
  buildFieldGun,
} from '@/utils/construction/infantry/fieldGuns';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

type Mount = Pick<
  NonNullable<IUnitContract['equipment']>[number],
  'id' | 'name' | 'location'
>;

const catalog = UnitContract.parse(
  JSON.parse(
    fs.readFileSync(
      'public/data/units/infantry/clan-field-gun-point-motorized-ac5-basic.json',
      'utf8',
    ),
  ),
);
const rows = catalog.equipment ?? [];
const troopers = rows.filter((row) => row.location === 'TROOPERS');
const ac5Rows = rows.filter((row) => row.location === 'FIELD_GUNS');
const ac2Rows: Mount[] = [
  { id: 'autocannon-2', name: 'Autocannon/2', location: 'FIELD_GUNS' },
  { id: 'is-ammo-ac-2', name: 'IS Ammo AC/2', location: 'FIELD_GUNS' },
];

/** A catalog record carrying these installations instead of its own. */
function authored(equipment: Mount[]): IUnitContract {
  return UnitContract.parse({ ...catalog, equipment });
}

function opened(definition: IUnitContract): InfantryState {
  const config = mapInfantryDefinition(definition);
  return { ...createDefaultInfantryState(config), ...config };
}

const identity = {
  id: 'custom-field-gun-point',
  chassis: 'Edited Field Gun Point',
  variant: 'Edit',
  era: Era.DARK_AGE,
};

/** Save, store as JSON, and reopen the stored record as the loader does. */
function saveAndReopen(state: InfantryState) {
  const stored = UnitContract.parse(
    JSON.parse(JSON.stringify(serializeCustomSmallUnitState(state, identity))),
  );
  return { stored, reopened: opened(stored) };
}

function gun(id: string) {
  const entry = FIELD_GUN_CATALOG.find((g) => g.id === id);
  if (!entry) throw new Error(`no field gun ${id}`);
  return buildFieldGun(entry);
}

/**
 * The edited design must save, price and reopen exactly as the same design
 * authored with those installations: equipment rows, live BV, BV of the
 * stored record, and an unedited resave.
 */
function expectSavedAs(edited: InfantryState, expected: Mount[]) {
  const oracle = authored(expected);
  const oracleBV = computeInfantryStateBV(opened(oracle));
  expect(computeInfantryStateBV(edited)).toEqual(oracleBV);

  const { stored, reopened } = saveAndReopen(edited);
  // Contract admission supplies the same defaults to both records.
  expect(stored.equipment).toEqual(oracle.equipment);
  expect(stored.equipment).toHaveLength(expected.length);
  expect(computeInfantryStateBV(reopened)).toEqual(oracleBV);
  expect(calculateUnitBV(stored)).toBe(oracleBV.final);
  expect(reopened.fieldGuns).toEqual(edited.fieldGuns);

  const again = saveAndReopen(reopened);
  expect(again.stored.equipment).toEqual(oracle.equipment);
  expect(again.stored.fieldGuns).toEqual(stored.fieldGuns);
  expect(calculateUnitBV(again.stored)).toBe(oracleBV.final);
  return { stored, oracleBV };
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

it('removes the AC/5 guns and their bins from live BV, the stored design and cold reopen', () => {
  const store = createInfantryStore(opened(catalog));
  const before = store.getState().bvBreakdown!;
  store.getState().removeFieldGun('ac5');
  const edited = store.getState();
  expect(edited.fieldGuns).toEqual([]);
  expect(edited.bvBreakdown!.fieldGunBV).toBe(0);
  expect(edited.bvBreakdown!.final).toBeLessThan(before.final);

  const { stored, oracleBV } = expectSavedAs(edited, troopers);
  expect(edited.bvBreakdown).toEqual(oracleBV);
  // The duplicate top-level list follows the installations it mirrors.
  expect(stored.fieldGuns ?? []).toEqual([]);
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

it('adds a gun as a bare row without inventing ammunition or mount metadata', () => {
  const state = opened(catalog);
  const edited = { ...state, fieldGuns: [...state.fieldGuns, gun('ac2')] };
  // A type the source never named takes the equipment catalog id.
  expectSavedAs(edited, [
    ...rows,
    { id: 'ac-2', name: 'Autocannon/2', location: 'FIELD_GUNS' },
  ]);
});

it('adds another gun of an existing type and keeps the existing bins', () => {
  const state = opened(catalog);
  const edited = { ...state, fieldGuns: [...state.fieldGuns, gun('ac5')] };
  expectSavedAs(edited, [
    ...rows,
    { id: 'autocannon-5', name: 'Autocannon/5', location: 'FIELD_GUNS' },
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
  ]);
  expect(reopened.fieldGuns).toEqual(state.fieldGuns);
  expect(computeInfantryStateBV(reopened)).toEqual(
    computeInfantryStateBV(state),
  );
  expect(saveAndReopen(reopened).stored.equipment).toEqual(stored.equipment);
});
