import fs from 'fs';

import { UnitContract, type IUnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  computeInfantryStateBV,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { reopen as opened } from './infantryEditorPersistence.test-helpers';

export type Mount = Pick<
  NonNullable<IUnitContract['equipment']>[number],
  'id' | 'name' | 'location'
>;

export const catalog = UnitContract.parse(
  JSON.parse(
    fs.readFileSync(
      'public/data/units/infantry/clan-field-gun-point-motorized-ac5-basic.json',
      'utf8',
    ),
  ),
);
export const rows = catalog.equipment ?? [];
export const troopers = rows.filter((row) => row.location === 'TROOPERS');

/** A catalog record carrying these installations instead of its own. */
export function authored(equipment: Mount[]): IUnitContract {
  return UnitContract.parse({ ...catalog, equipment });
}

export { opened };

const identity = {
  id: 'custom-field-gun-point',
  chassis: 'Edited Field Gun Point',
  variant: 'Edit',
  era: Era.DARK_AGE,
};

/** Save, store as JSON, and reopen the stored record as the loader does. */
export function saveAndReopen(state: InfantryState) {
  const stored = UnitContract.parse(
    JSON.parse(JSON.stringify(serializeCustomSmallUnitState(state, identity))),
  );
  return { stored, reopened: opened(stored) };
}

/**
 * The edited design must save, price and reopen exactly as the same design
 * authored with those installations: equipment rows, live BV, BV of the
 * stored record, and an unedited resave.
 */
export function expectSavedAs(edited: InfantryState, expected: Mount[]) {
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

/** The catalog field gun `id`, built for a platoon. */
export const added = (id: string, rounds?: number) => {
  const entry = findFieldGunById(id);
  if (!entry) throw new Error(`no field gun ${id}`);
  return buildFieldGun(entry, rounds);
};
