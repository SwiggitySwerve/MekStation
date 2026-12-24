/**
 * InfantryCustomizer carrying-weight display tests.
 *
 * Verifies that the editor status bar shows live pinned carrying weight
 * (`TestInfantry.getWeight`) and surfaces an honest `Unavailable` status with
 * cause tooltip when carrying weight cannot be computed.
 */

import { act, render, screen, within } from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';

import { InfantryCustomizer } from '../InfantryCustomizer';

describe('InfantryCustomizer carrying weight status', () => {
  it('displays live TestInfantry carrying weight and updates on motive changes (armor kit adds 0 t)', () => {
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

    // 28 Foot troopers × 0.085 = 2.38 -> 2.5 t. `getByText` also proves the
    // figure is shown once, in the statistics strip.
    const stats = screen.getByRole('group', { name: 'Unit statistics' });
    const weight = within(stats).getByText('Transport Wt').parentElement;
    expect(screen.getByText('2.5 t').parentElement).toBe(weight);

    // Armor kit adds zero transport mass (TestInfantry.java:580-666).
    act(() => {
      store.getState().setArmorKit(InfantryArmorKit.FLAK);
    });
    expect(screen.getByText('2.5 t').parentElement).toBe(weight);

    // Switching to Motorized (default 28 × 0.195 = 5.46 -> 5.5 t) updates live.
    act(() => {
      store.getState().setInfantryMotive(InfantryMotive.MOTORIZED);
    });
    expect(screen.getByText('5.5 t').parentElement).toBe(weight);
  });

  it('displays Unavailable with cause tooltip when beast mount or field gun is unresolved', () => {
    const store = createInfantryStore({
      ...createDefaultInfantryState({ chassis: 'Broken Beast Platoon' }),
      motionType: SquadMotionType.BEAST,
      beastMount: undefined,
    });
    render(
      <CustomizerConfirmationProvider
        scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
      >
        <InfantryCustomizer store={store} initialTab="platoon" />
      </CustomizerConfirmationProvider>,
    );

    const statuses = screen.getAllByTitle(/beast mount/i);
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveTextContent(/^Transport WtUnavailable$/);
  });
});
