import {
  catalog,
  troopers,
  opened,
  expectSavedAs,
} from '@/services/units/unitLoaderService/__tests__/infantryFieldGunEdits.test-helpers';
import { removeGuns } from '@/stores/__tests__/fieldGunEdits.test-helpers';
import { createInfantryStore } from '@/stores/useInfantryStore';

it('removes the AC/5 guns and their bins from live BV, the stored design and cold reopen', () => {
  const store = createInfantryStore(opened(catalog));
  const before = store.getState().bvBreakdown!;
  removeGuns(store, (gun) => gun.equipmentId === 'ac5');
  const edited = store.getState();
  expect(edited.fieldGuns).toEqual([]);
  expect(edited.bvBreakdown!.fieldGunBV).toBe(0);
  expect(edited.bvBreakdown!.final).toBeLessThan(before.final);

  const { stored, oracleBV } = expectSavedAs(edited, troopers);
  expect(edited.bvBreakdown).toEqual(oracleBV);
  // The duplicate top-level list follows the installations it mirrors.
  expect(stored.fieldGuns ?? []).toEqual([]);
});
