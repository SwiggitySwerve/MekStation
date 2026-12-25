/**
 * The rounds the editor shows on an added field gun are the platoon's: in the
 * save, in its Battle Value and in a battle. InfantryBVCalculator.java:233-237,
 * BLKFile.java:279-287,361-364 (48fcb2f64).
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { parseCustomCombatDefinition } from '@/services/units/customCombatDefinition';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';

import {
  catalog,
  opened,
  rows,
  saveAndReopen,
} from './infantryFieldGunEdits.test-helpers';

const added = (id: string, rounds?: number) => {
  const entry = findFieldGunById(id);
  if (!entry) throw new Error(`no field gun ${id}`);
  return buildFieldGun(entry, rounds);
};

const platoon = (id: string, rounds?: number) => ({
  ...createDefaultInfantryState(),
  fieldGuns: [added(id, rounds)],
});

/** A save from before the rounds were listed among its equipment. */
function olderSave(stored: IUnitContract): IUnitContract {
  return UnitContract.parse({
    ...stored,
    equipment: stored.equipment?.filter((row) => !/ammo/i.test(row.name ?? '')),
  });
}

const roundsInBattle = (definition: IUnitContract) =>
  Object.values(
    adaptUnitFromData(definition as unknown as IFullUnit)?.ammo ?? {},
  );

// MegaMek's Battle Value of the exported platoon, bins of LRM-5: 24 rounds.
describe.each([
  ['ac5', undefined, 91, [20]],
  ['ac20', undefined, 157, [5]],
  ['lrm20', undefined, 159, [6]],
  ['mg', undefined, 52, [200]],
  ['lrm5', undefined, 76, [24]],
  ['lrm5', 30, 79, [30]],
  ['lrm5', 0, 73, [0]],
  ['flamer', undefined, 52, []],
])('%s with %s rounds', (id, rounds, bv, inBattle) => {
  const state = platoon(id, rounds);
  const { stored, reopened } = saveAndReopen(state);

  it('has the Battle Value of MegaMek in the editor and the save', () => {
    expect(computeInfantryStateBV(state).final).toBe(bv);
    expect(computeInfantryStateBV(reopened).final).toBe(bv);
    expect(calculateUnitBV(stored)).toBe(bv);
  });

  it('starts a battle with them', () => {
    expect(roundsInBattle(stored)).toEqual(inBattle);
  });

  it('has both in a save from before', () => {
    const older = olderSave(stored);
    expect(calculateUnitBV(older)).toBe(bv);
    expect(roundsInBattle(older)).toEqual(inBattle);
    expect(computeInfantryStateBV(opened(older)).final).toBe(bv);
  });

  it('opens and saves again unchanged', () => {
    expect(reopened.fieldGuns).toEqual(state.fieldGuns);
    expect(saveAndReopen(reopened).stored.equipment).toEqual(stored.equipment);
  });
});

it('hands the rounds of an older save to a new battle, not to a recorded one', () => {
  const id = 'custom-field-gun-point';
  const older = olderSave(saveAndReopen(platoon('ac5')).stored);
  const ammo = (definition: unknown) => {
    const copy = parseCustomCombatDefinition(definition, id);
    const equipment = copy && 'equipment' in copy ? copy.equipment : [];
    return (equipment as readonly { name?: string }[]).filter(({ name }) =>
      /ammo/i.test(name ?? ''),
    );
  };
  expect(ammo(older)).toHaveLength(1);
  // A battle records the platoon without the editor's settings.
  const { smallUnitEditor: _editor, ...recorded } = older;
  expect(ammo(recorded)).toHaveLength(0);
});

it('adds the bins of an added gun to those of a catalog platoon once', () => {
  const state = opened(catalog);
  const edited = { ...state, fieldGuns: [...state.fieldGuns, added('ac2')] };
  const { stored, reopened } = saveAndReopen(edited);
  expect(stored.equipment?.slice(0, rows.length)).toEqual(rows);
  expect(stored.equipment?.slice(rows.length).map(({ name }) => name)).toEqual([
    'Autocannon/2',
    'IS Ammo AC/2',
  ]);
  expect(saveAndReopen(reopened).stored.equipment).toEqual(stored.equipment);
});
