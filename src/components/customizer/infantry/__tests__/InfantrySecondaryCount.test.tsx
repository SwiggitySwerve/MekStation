/**
 * Secondary weapon count stays savable and explicit when the squad changes.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import {
  createInfantryStore,
  InfantryStoreContext,
} from '@/stores/useInfantryStore';
import { UnitContract } from '@/types/contracts';
import { InfantrySpecialization } from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';

import { InfantryPlatoonTab } from '../InfantryPlatoonTab';
import { InfantrySecondaryWeaponsTab } from '../InfantrySecondaryWeaponsTab';

type Store = ReturnType<typeof createInfantryStore>;

function freshPlatoon(): Store {
  return createInfantryStore(
    createDefaultInfantryState({ chassis: 'Rifle Platoon' }),
  );
}

function importedPlatoon(): Store {
  const doc = UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        path.join(
          'public/data/units',
          'infantry/aa-jump-infantry-292nd-league-regulars.json',
        ),
        'utf8',
      ),
    ),
  );
  const config = mapInfantryDefinition(doc);
  return createInfantryStore({
    ...createDefaultInfantryState(config),
    ...config,
  });
}

function renderTab(store: Store) {
  render(
    <InfantryStoreContext.Provider value={store}>
      <InfantryPlatoonTab />
      <InfantrySecondaryWeaponsTab />
    </InfantryStoreContext.Provider>,
  );
}

const change = (el: HTMLElement, value: string) =>
  fireEvent.change(el, { target: { value } });
const size = () => screen.getByRole('spinbutton', { name: 'Troopers / Squad' });
const secondary = () =>
  screen.getByRole('combobox', {
    name: 'Secondary Weapon (Optional)',
  }) as HTMLSelectElement;

beforeEach(() => localStorage.clear());

test('a secondary pick whose default would be 0 per squad is refused with its reason', () => {
  const store = freshPlatoon();
  renderTab(store);
  change(size(), '3');
  expect(store.getState().platoonComposition.troopersPerSquad).toBe(3);
  change(secondary(), 'inf-srm2');
  // 0 per squad cannot be saved: BLK export and library reopen drop it.
  expect(store.getState().secondaryWeapon).toBeUndefined();
  expect(store.getState().secondaryWeaponCount).toBe(0);
  expect(secondary().value).toBe('');
  const reason = screen.getByText(
    /SRM Launcher needs at least 4 troopers per squad/,
  );
  expect(secondary().getAttribute('aria-describedby')).toBe(reason.id);
  expect(screen.queryByText(/per squad$/)).toBeNull();
  // A savable pick clears the refusal.
  change(size(), '4');
  change(secondary(), 'inf-srm2');
  expect(store.getState().secondaryWeaponCount).toBe(1);
  expect(screen.queryByText(/needs at least/)).toBeNull();
});

test('resizing keeps the stored count and says when it differs from the editor default', () => {
  const store = freshPlatoon();
  renderTab(store);
  change(size(), '7');
  change(secondary(), 'inf-srm2');
  expect(store.getState().secondaryWeaponCount).toBe(1);
  expect(screen.queryByText(/editor default/)).toBeNull();
  change(size(), '10');
  expect(store.getState().platoonComposition.troopersPerSquad).toBe(10);
  expect(store.getState().secondaryWeaponCount).toBe(1);
  expect(
    screen.getByText(/editor default for 10 troopers per squad is 2/),
  ).toBeTruthy();
  change(size(), '3');
  expect(store.getState().platoonComposition.troopersPerSquad).toBe(3);
  expect(store.getState().secondaryWeaponCount).toBe(1);
  expect(
    screen.getByText(/editor default for 3 troopers per squad is 0/),
  ).toBeTruthy();
});

test('a squad smaller than its secondary count is refused with its reason', () => {
  // MegaMek 48fcb2f64 TestInfantry.java:191-210: each secondary weapon needs
  // at least one trooper of the squad.
  const store = freshPlatoon();
  renderTab(store);
  change(size(), '8');
  change(secondary(), 'inf-srm2');
  expect(store.getState().secondaryWeaponCount).toBe(2);
  change(size(), '1');
  expect(store.getState().platoonComposition.troopersPerSquad).toBe(8);
  expect(store.getState().secondaryWeaponCount).toBe(2);
  const reason = screen.getByText(/Troopers \/ Squad cannot be fewer than 2/);
  expect(size().getAttribute('aria-describedby')).toBe(reason.id);
  change(size(), '2');
  expect(store.getState().platoonComposition.troopersPerSquad).toBe(2);
  expect(screen.queryByText(/cannot be fewer than/)).toBeNull();
});

test('a new pick is capped at the validator maximum per squad', () => {
  // MegaMek 48fcb2f64 TestInfantry.java:185-189,365-394: a foot platoon with
  // no specialization carries at most 2 secondary weapons per squad.
  const store = freshPlatoon();
  renderTab(store);
  change(size(), '7');
  change(secondary(), 'inf-support-heavy-mg');
  expect(store.getState().secondaryWeapon).toBe('Support Heavy MG');
  expect(store.getState().secondaryWeaponCount).toBe(2);
  expect(screen.getByText('2 per squad')).toBeTruthy();
  expect(screen.queryByText(/editor default/)).toBeNull();
  change(size(), '10');
  expect(store.getState().secondaryWeaponCount).toBe(2);
  expect(screen.queryByText(/editor default/)).toBeNull();
});

test('a pick is refused when the platoon allows no secondary weapons', () => {
  // TestInfantry.java:379-381 at 48fcb2f64: combat engineers carry none.
  const store = freshPlatoon();
  store.setState({ specialization: InfantrySpecialization.ENGINEER });
  renderTab(store);
  change(secondary(), 'inf-srm2');
  expect(store.getState().secondaryWeapon).toBeUndefined();
  expect(store.getState().secondaryWeaponCount).toBe(0);
  const reason = screen.getByText(
    /This platoon allows no secondary weapons \(maximum 0 per squad/,
  );
  expect(secondary().getAttribute('aria-describedby')).toBe(reason.id);
});

test('a stored count above the maximum is kept and the note states the capped default', () => {
  const store = freshPlatoon();
  store.setState({
    platoonComposition: { squads: 4, troopersPerSquad: 7 },
    secondaryWeapon: 'Support Heavy MG',
    secondaryWeaponId: 'inf-support-heavy-mg',
    secondaryWeaponCount: 3,
  });
  renderTab(store);
  expect(store.getState().secondaryWeaponCount).toBe(3);
  expect(screen.getByText('3 per squad')).toBeTruthy();
  expect(
    screen.getByText(
      /editor default for 7 troopers per squad is 2 \(maximum 2 per squad\)/,
    ),
  ).toBeTruthy();
});

test('an imported explicit count is kept exactly through a resize', () => {
  const store = importedPlatoon();
  renderTab(store);
  expect(store.getState().secondaryWeaponCount).toBe(2);
  change(size(), '5');
  expect(store.getState().platoonComposition.troopersPerSquad).toBe(5);
  expect(store.getState().secondaryWeaponCount).toBe(2);
  expect(screen.getByText('2 per squad')).toBeTruthy();
  change(size(), '1');
  expect(store.getState().platoonComposition.troopersPerSquad).toBe(5);
  expect(store.getState().secondaryWeaponCount).toBe(2);
});
