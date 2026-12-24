import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import {
  BattleArmorStoreContext,
  createNewBattleArmorStore,
} from '@/stores/useBattleArmorStore';
import {
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';

import { BattleArmorCustomizer } from '../BattleArmorCustomizer';
import { BattleArmorSquadTab } from '../BattleArmorSquadTab';
import { BattleArmorStructureTab } from '../BattleArmorStructureTab';

jest.mock('../../equipment/EquipmentBrowser', () => ({
  EquipmentBrowser: () => <div data-testid="mock-equipment-browser" />,
}));

function makeLightStore(weightPerTrooper: number) {
  const store = createNewBattleArmorStore({
    chassis: 'Precision Light BA',
    weightClass: BattleArmorWeightClass.LIGHT,
    squadSize: 4,
  });
  store.setState({ weightPerTrooper });
  return store;
}

/** The Weight/Trooper cell of the statistics strip. */
function trooperWeightCell(): HTMLElement {
  const stats = screen.getByRole('group', { name: 'Unit statistics' });
  return within(stats).getByText('Weight/Trooper').parentElement as HTMLElement;
}

describe('BattleArmor weight readouts — whole-kg policy with measured kg display', () => {
  it('shows 750 kg without error on Light (750 kg max)', () => {
    const store = makeLightStore(750);
    render(
      <BattleArmorStoreContext.Provider value={store}>
        <BattleArmorCustomizer store={store} initialTab="chassis" />
      </BattleArmorStoreContext.Provider>,
    );

    const cell = within(trooperWeightCell());
    const statusValue = cell.getByText('750');
    expect(statusValue).toBeInTheDocument();
    expect(statusValue.className).not.toContain('text-red-400');
    expect(cell.getByText('/ 750 kg')).toBeInTheDocument();
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '750 / 750 kg max',
    );
    expect(
      screen.queryByTestId('ba-trooper-mass-error'),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Weight/Trooper (kg)')).toHaveAttribute(
      'aria-invalid',
      'false',
    );
  });

  it.each([751, 754, 755])(
    'flags %i kg as overweight on Light (750 kg max) while displaying actual measured kg',
    (overweightKg) => {
      const store = makeLightStore(overweightKg);
      render(
        <BattleArmorStoreContext.Provider value={store}>
          <BattleArmorCustomizer store={store} initialTab="chassis" />
        </BattleArmorStoreContext.Provider>,
      );

      const cell = within(trooperWeightCell());
      const statusValue = cell.getByText(String(overweightKg));
      expect(statusValue).toBeInTheDocument();
      expect(statusValue.className).toContain('text-red-400');
      expect(cell.getByText('/ 750 kg')).toBeInTheDocument();

      const alert = screen.getByTestId('ba-trooper-mass-error');
      expect(alert).toHaveAttribute('role', 'alert');
      expect(alert).toHaveTextContent(
        `Light class trooper mass ${overweightKg} kg exceeds maximum 750 kg`,
      );
      expect(screen.getByLabelText('Weight/Trooper (kg)')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
    },
  );

  it('applies strict per-trooper cap without 250 kg squad allowance', () => {
    const store = makeLightStore(950);
    render(
      <BattleArmorStoreContext.Provider value={store}>
        <BattleArmorStructureTab />
      </BattleArmorStoreContext.Provider>,
    );

    expect(screen.getByTestId('ba-trooper-mass-error')).toHaveTextContent(
      'Light class trooper mass 950 kg exceeds maximum 750 kg',
    );
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'fails closed on non-finite trooper mass (%s)',
    (badWeight) => {
      const store = makeLightStore(badWeight);
      render(
        <BattleArmorStoreContext.Provider value={store}>
          <BattleArmorCustomizer store={store} initialTab="chassis" />
        </BattleArmorStoreContext.Provider>,
      );

      const unavailable = screen.getByText('Unavailable');
      expect(unavailable.className).toContain('text-red-400');

      const alert = screen.getByTestId('ba-trooper-mass-error');
      expect(alert).toHaveAttribute('role', 'alert');
      expect(alert).toHaveTextContent(/finite/i);
      expect(screen.getByLabelText('Weight/Trooper (kg)')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
    },
  );

  it('permits real PA(L) (< 400 kg) and 1 kg precision input bounds and rejects empty or zero input without corrupting store', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Ailette Zero-G Exo',
      weightClass: BattleArmorWeightClass.PA_L,
      squadSize: 4,
    });
    store.setState({ weightPerTrooper: 235 });
    render(
      <BattleArmorStoreContext.Provider value={store}>
        <BattleArmorCustomizer store={store} initialTab="chassis" />
      </BattleArmorStoreContext.Provider>,
    );

    const input = screen.getByLabelText('Weight/Trooper (kg)');
    expect(input).toHaveAttribute('min', '1');
    expect(input).toHaveAttribute('step', '1');
    expect(input).toHaveValue(235);
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '235 / 400 kg max',
    );

    // Clearing the input must NOT set weightPerTrooper to 0 or validate as legal
    fireEvent.change(input, { target: { value: '' } });
    expect(store.getState().weightPerTrooper).toBe(235);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('ba-trooper-mass-error')).toHaveAttribute(
      'role',
      'alert',
    );

    // Entering 0 must also fail closed without writing 0 into the store
    fireEvent.change(input, { target: { value: '0' } });
    expect(store.getState().weightPerTrooper).toBe(235);
    expect(input).toHaveAttribute('aria-invalid', 'true');

    // Entering 395 kg (1 kg precision, < 400 kg PA(L)) commits cleanly
    fireEvent.change(input, { target: { value: '395' } });
    expect(store.getState().weightPerTrooper).toBe(395);
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByTestId('ba-trooper-mass-summary')).toHaveTextContent(
      '395 / 400 kg max',
    );
    expect(screen.getByTestId('ba-squad-mass-summary')).toHaveTextContent(
      'Squad: 1.58 t actual / 1.6 t class budget · 4 t transport',
    );
  });

  it('displays explicit honest unavailability reason when live mass reconstruction is impossible', () => {
    const store = createNewBattleArmorStore({
      chassis: 'Limitation Check BA',
      weightClass: BattleArmorWeightClass.LIGHT,
      squadSize: 4,
    });
    store.getState().setLeftManipulator(ManipulatorType.CARGO_LIFTER);

    render(
      <BattleArmorStoreContext.Provider value={store}>
        <BattleArmorCustomizer store={store} initialTab="chassis" />
      </BattleArmorStoreContext.Provider>,
    );

    expect(screen.getByText('Unavailable').className).toContain('text-red-400');
    expect(screen.getByTestId('ba-trooper-mass-error')).toHaveTextContent(
      /Cargo Lifter.*SIZE/i,
    );
    expect(screen.getByTestId('ba-squad-mass-summary')).toHaveTextContent(
      'Squad: mass unavailable / 3 t class budget · 4 t transport',
    );
  });

  it('flags direct zero weightPerTrooper state as an error in customizer and structure tab', () => {
    const store = makeLightStore(0);
    render(
      <BattleArmorStoreContext.Provider value={store}>
        <BattleArmorCustomizer store={store} initialTab="chassis" />
      </BattleArmorStoreContext.Provider>,
    );

    const cell = within(trooperWeightCell());
    const statusValue = cell.getByText('0');
    expect(statusValue.className).toContain('text-red-400');
    expect(cell.getByText('/ 750 kg')).toBeInTheDocument();
    expect(screen.getByTestId('ba-trooper-mass-error')).toHaveAttribute(
      'role',
      'alert',
    );
    expect(screen.getByLabelText('Weight/Trooper (kg)')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it.each([
    [BattleArmorWeightClass.PA_L, 2],
    [BattleArmorWeightClass.LIGHT, 6],
    [BattleArmorWeightClass.MEDIUM, 10],
    [BattleArmorWeightClass.HEAVY, 14],
    [BattleArmorWeightClass.ASSAULT, 18],
  ])(
    'binds BattleArmorSquadTab armor input max to authoritative class cap (%s -> %i)',
    (weightClass, expectedMax) => {
      const store = createNewBattleArmorStore({
        chassis: `${weightClass} Suit`,
        weightClass,
        squadSize: 4,
      });
      render(
        <BattleArmorStoreContext.Provider value={store}>
          <BattleArmorSquadTab />
        </BattleArmorStoreContext.Provider>,
      );

      const armorInput = screen.getByLabelText('Armor/Trooper');
      expect(armorInput).toHaveAttribute('max', String(expectedMax));
    },
  );
});
