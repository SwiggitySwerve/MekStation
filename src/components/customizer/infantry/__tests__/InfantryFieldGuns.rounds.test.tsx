import { fireEvent, render, screen } from '@testing-library/react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { addGun } from '@/stores/__tests__/fieldGunEdits.test-helpers';
import {
  createInfantryStore,
  InfantryStoreContext,
} from '@/stores/useInfantryStore';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import {
  buildFieldGun,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';

import { InfantryFieldGunsTab } from '../InfantryFieldGunsTab';

/** The rounds of the gun after typing `typed` in its Ammo field. */
function roundsAfter(gunId: string, typed: string): number | undefined {
  const store = createInfantryStore(createDefaultInfantryState());
  addGun(store, buildFieldGun(findFieldGunById(gunId)!));
  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
    >
      <InfantryStoreContext.Provider value={store}>
        <InfantryFieldGunsTab />
      </InfantryStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
  fireEvent.change(screen.getByLabelText('Ammo'), { target: { value: typed } });
  return store.getState().fieldGuns[0]?.ammoRounds;
}

// MegaMek sets no limit. Every official field gun has one bin; the editor
// stops at ten, as each bin is a line of the unit file.
it.each([
  ['ac20', '50', 50],
  ['ac20', '51', 50],
  ['ac20', '5000', 50],
  ['ac5', '200', 200],
  ['ac5', '7.5', 7],
  ['ac5', '-3', 0],
  ['flamer', '5', 0],
])('an %s with %s rounds typed in gets %i', (gun, typed, rounds) => {
  expect(roundsAfter(gun, typed)).toBe(rounds);
});

it('names the limit at the field', () => {
  roundsAfter('ac20', '5');
  expect(screen.getByLabelText('Ammo')).toHaveAttribute('max', '50');
});
