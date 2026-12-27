/** Wiring tests for the VehicleTurretTab secondary turret and weight note. */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  ITurretConfiguration,
  TurretType,
} from '@/types/unit/VehicleInterfaces';
import { type VehicleState } from '@/unit-editor/vehicleState';

import { make, tree } from './VehicleTurretTab.test-support';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: true }),
}));
const setHasSecondaryTurret = jest.fn();
const setSecondaryTurretType = jest.fn();

function turretConfig(
  type: TurretType = TurretType.SINGLE,
): ITurretConfiguration {
  return { type, rotationArc: 360 };
}

function renderWithState(overrides: Partial<VehicleState> = {}) {
  const store = make({ turret: turretConfig(), ...overrides });
  store.setState({ setHasSecondaryTurret, setSecondaryTurretType });
  return render(tree(store));
}

beforeEach(() => {
  setHasSecondaryTurret.mockClear();
  setSecondaryTurretType.mockClear();
});

describe('VehicleTurretTab — secondary turret', () => {
  it('hides the secondary turret toggle when there is no primary turret', () => {
    renderWithState({ turret: null });
    expect(
      screen.queryByTestId('vehicle-secondary-turret-toggle'),
    ).not.toBeInTheDocument();
  });

  it('hides the secondary turret toggle for a VTOL (chin turrets only)', () => {
    renderWithState({ motionType: GroundMotionType.VTOL });
    expect(
      screen.queryByTestId('vehicle-secondary-turret-toggle'),
    ).not.toBeInTheDocument();
  });

  it('dispatches setHasSecondaryTurret when the toggle is clicked', () => {
    renderWithState();
    fireEvent.click(screen.getByTestId('vehicle-secondary-turret-toggle'));
    expect(setHasSecondaryTurret).toHaveBeenCalledWith(true);
  });

  it('shows the secondary-turret-type select and dispatches setSecondaryTurretType', () => {
    renderWithState({ secondaryTurret: turretConfig(TurretType.SINGLE) });
    const select = screen.getByTestId('vehicle-secondary-turret-type');
    expect(select).toBeInTheDocument();
    fireEvent.change(select, { target: { value: TurretType.DUAL } });
    expect(setSecondaryTurretType).toHaveBeenCalledWith(TurretType.DUAL);
  });

  it('hides the secondary-turret-type select when no secondary turret is set', () => {
    renderWithState();
    expect(
      screen.queryByTestId('vehicle-secondary-turret-type'),
    ).not.toBeInTheDocument();
  });
});

describe('VehicleTurretTab — no capacity cap', () => {
  it("states that only the vehicle's available weight limits the turret", () => {
    renderWithState();
    expect(screen.getByText('Turret Weight')).toBeInTheDocument();
    expect(
      screen.getByText(/limited only by the vehicle's available weight/),
    ).toBeInTheDocument();
  });
});
