/**
 * A platoon built in the editor is priced by the formula library platoons use.
 * Expected values are worked by hand from InfantryBVCalculator.java:65-240 and
 * the weapons' getBV() (MegaMek 48fcb2f64): 28 x 1.5 structure plus
 * 28 x weapon BV x 2 (the anti-Mek repeat) x 0.54 (speed factor for 1 MP).
 */
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { getInfantryWeaponTable } from '@/utils/construction/infantry/weaponTable';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

const platoon = createDefaultInfantryState({ chassis: 'New Platoon' });
const armedWith = (id: string) => {
  const weapon = getInfantryWeaponTable().find((option) => option.id === id);
  if (!weapon) throw new Error(`No editor weapon ${id}`);
  return { ...platoon, primaryWeapon: weapon.name, primaryWeaponId: id };
};

it.each([
  ['inf-rifle', 55], // 42 + 28 x 0.43 x 2 x 0.54 = 55.0
  ['inf-auto-rifle', 90], // 42 + 28 x 1.59 x 2 x 0.54 = 90.1
  ['inf-gyrojet', 74], // 42 + 28 x 1.07 x 2 x 0.54 = 74.4
])('prices a new foot platoon with %s at %i', (id, expected) => {
  expect(platoon.infantryMotive).toBe(InfantryMotive.FOOT);
  expect(computeInfantryStateBV(armedWith(id)).final).toBe(expected);
});

it('counts every weapon the editor offers', () => {
  for (const { id } of getInfantryWeaponTable())
    expect([id, computeInfantryStateBV(armedWith(id)).primaryBV > 0]).toEqual([
      id,
      true,
    ]);
});

it('replaces one rifle per squad with a secondary weapon', () => {
  // 7 squads of 4: 21 rifles and 7 SRM launchers (BV 2.91).
  // 42 + (21 x 0.43 + 7 x 2.91) x 2 x 0.54 = 73.8.
  expect(platoon.platoonComposition).toEqual({
    squads: 7,
    troopersPerSquad: 4,
  });
  const state = {
    ...platoon,
    secondaryWeapon: 'SRM Launcher',
    secondaryWeaponId: 'inf-srm2',
    secondaryWeaponCount: 1,
  };
  expect(computeInfantryStateBV(state).final).toBe(74);
});

it('gives a saved platoon the BV the editor showed', () => {
  const state = armedWith('inf-auto-rifle');
  const saved = serializeCustomSmallUnitState(state, {
    id: 'custom-new-platoon',
    chassis: state.chassis,
    variant: 'Auto-Rifle',
    era: Era.LATE_SUCCESSION_WARS,
  });
  const loaded = UnitContract.parse(JSON.parse(JSON.stringify(saved)));
  expect(calculateUnitBV(loaded)).toBe(90);
});
