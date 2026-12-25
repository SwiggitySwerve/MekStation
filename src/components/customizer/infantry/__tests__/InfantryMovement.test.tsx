/**
 * The movement the infantry editor and its record sheet show: what the battle
 * and the Battle Value use, with the MP the support weapons cost. MegaMek
 * 48fcb2f64, ConvInfantry.java:1134-1142,1749-1757; a platoon with 0 MP walks
 * one hex, MoveStep.java:2580.
 */
import { act, render, screen, within } from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';

import { buildInfantryUnitObject } from '../buildInfantryUnitObject';
import { InfantryCustomizer } from '../InfantryCustomizer';

function openEditor() {
  const store = createInfantryStore(
    createDefaultInfantryState({ chassis: 'Rifle Platoon' }),
  );
  render(
    <CustomizerConfirmationProvider
      scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
    >
      <InfantryCustomizer store={store} initialTab="platoon" />
    </CustomizerConfirmationProvider>,
  );
  const stats = screen.getByRole('group', { name: 'Unit statistics' });
  return {
    store,
    shown: () => ({
      status: within(stats).getByText('Movement').parentElement?.textContent,
      ground: screen.getByText('Ground MP').parentElement?.textContent,
      jump: screen.getByText('Jump MP').parentElement?.textContent,
    }),
  };
}

function carrySupportLasers(
  store: ReturnType<typeof createInfantryStore>,
  count: number,
): void {
  act(() => {
    store.getState().setSecondaryWeapon('Support Laser', 'inf-support-laser');
    store.getState().setSecondaryWeaponCount(count);
  });
}

describe('movement in the infantry editor', () => {
  it('says why a foot platoon with two support weapons a squad has 0 MP', () => {
    const { store, shown } = openEditor();
    expect(shown()).toEqual({
      status: 'Movement1/0J/0U',
      ground: 'Ground MP1',
      jump: 'Jump MP0',
    });

    carrySupportLasers(store, 2);
    expect(shown()).toEqual({
      status: 'Movement0/0J/0U',
      ground:
        'Ground MP0Support weapons cost 1 MP. The platoon can still walk 1 hex a turn.',
      jump: 'Jump MP0',
    });

    carrySupportLasers(store, 1);
    expect(shown().ground).toBe('Ground MP1');
  });

  it.each([
    [InfantryMotive.MOTORIZED, 'Ground MP2Support weapons cost 1 MP.', 0],
    [InfantryMotive.JUMP, 'Ground MP1', 'Jump MP2Support weapons cost 1 MP.'],
  ])('%s shows the MP two support weapons cost', (motive, ground, jump) => {
    const { store, shown } = openEditor();
    act(() => store.getState().setInfantryMotive(motive));
    carrySupportLasers(store, 2);
    expect(shown()).toMatchObject({ ground, jump: jump || 'Jump MP0' });
  });

  it('prints the same movement on the record sheet', () => {
    const { store } = openEditor();
    carrySupportLasers(store, 2);
    expect(buildInfantryUnitObject(store.getState()).movement).toMatchObject({
      groundMP: 0,
      jumpMP: 0,
      umuMP: 0,
    });
  });

  it('keeps the stored movement for a weapon it cannot resolve', () => {
    const { store, shown } = openEditor();
    act(() => {
      store.getState().setSecondaryWeapon('No Such Weapon', 'no-such-weapon');
      store.getState().setSecondaryWeaponCount(2);
    });
    expect(shown().ground).toBe('Ground MP1');
  });
});
