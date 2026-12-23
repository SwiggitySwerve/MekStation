/**
 * InfantryCustomizer & InfantryStatusBar carrying-weight display tests.
 *
 * Verifies that the editor status bar shows live pinned carrying weight
 * (`TestInfantry.getWeight`) and surfaces an honest `Unavailable` status with
 * cause tooltip when carrying weight cannot be computed.
 */

jest.mock('jspdf', () => ({
  jsPDF: jest.fn().mockImplementation(() => ({
    addImage: jest.fn(),
    save: jest.fn(),
  })),
}));

import { act, render, screen } from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';

import { InfantryCustomizer } from '../InfantryCustomizer';
import { InfantryStatusBar } from '../InfantryStatusBar';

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

    // 28 Foot troopers × 0.085 = 2.38 -> 2.5 t (shown in both customizer header & build status bar)
    expect(screen.getByText('Transport Wt')).toBeInTheDocument();
    expect(screen.getAllByText('2.5 t')).toHaveLength(2);

    // Armor kit adds zero transport mass (TestInfantry.java:580-666).
    act(() => {
      store.getState().setArmorKit(InfantryArmorKit.FLAK);
    });
    expect(screen.getAllByText('2.5 t')).toHaveLength(2);

    // Switching to Motorized (default 28 × 0.195 = 5.46 -> 5.5 t) updates live.
    act(() => {
      store.getState().setInfantryMotive(InfantryMotive.MOTORIZED);
    });
    expect(screen.getAllByText('5.5 t')).toHaveLength(2);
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
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toHaveTextContent(/^Transport WtUnavailable$/);
    expect(statuses[1]).toHaveTextContent(/^Transport Wt: Unavailable$/);
  });

  it('renders carrying weight or Unavailable on InfantryStatusBar when provided', () => {
    const { rerender } = render(
      <InfantryStatusBar
        platoonStrength={8}
        groundMP={1}
        jumpMP={0}
        fieldGuns={[]}
        armorKit={InfantryArmorKit.NONE}
        carryingWeight={{
          available: true,
          weightExact: 1.5000000000000002,
          weightRounded: 1.5,
          weightDesign: 2,
          carryingTons: 1.5,
          armorPoints: 0,
          terms: {},
        }}
      />,
    );
    expect(screen.getByText('1.5 t')).toBeInTheDocument();

    rerender(
      <InfantryStatusBar
        platoonStrength={8}
        groundMP={1}
        jumpMP={0}
        fieldGuns={[]}
        armorKit={InfantryArmorKit.NONE}
        carryingWeight={{
          available: false,
          reason: 'Missing Beast mount declaration',
        }}
      />,
    );
    expect(
      screen.getByTitle('Missing Beast mount declaration'),
    ).toHaveTextContent('Transport Wt: Unavailable');
  });
});
