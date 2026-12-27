import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { resetSQLiteService } from '@/services/persistence/SQLiteService';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { getTotalVehicleArmor } from '@/utils/construction/vehicle/armor';

import { VehicleArmorTab } from '../VehicleArmorTab';
import { loadCanonicalVehicle } from './vehicleFixtures.test-support';
import {
  reopenThroughSqlite,
  vehiclePanelTree,
} from './vehiclePanel.test-support';

afterEach(() => {
  resetSQLiteService();
  localStorage.clear();
});

describe('catalog vehicle subtype panels', () => {
  it('renders and edits all six Burke sides, then preserves their actual SQLite save', () => {
    const store = createVehicleStore(
      loadCanonicalVehicle('Burke II Superheavy Tank.json'),
    );
    render(vehiclePanelTree(store, <VehicleArmorTab />));
    const diagram = within(screen.getByTestId('vehicle-armor-diagram'));
    expect(
      diagram.getByTestId('vehicle-six-side-armor-diagram'),
    ).toBeInTheDocument();
    const sides = [
      ['Front', 22],
      ['Front Right', 14],
      ['Front Left', 14],
      ['Rear Right', 14],
      ['Rear Left', 14],
      ['Rear', 11],
    ] as const;
    expect(
      getTotalVehicleArmor(store.getState().armorAllocation, true, false),
    ).toBe(107);
    expect(
      within(screen.getByTestId('vehicle-armor-summary')).getByText('Allocated')
        .nextElementSibling,
    ).toHaveTextContent('107');
    for (const [label, value] of sides) {
      const input = screen.getByRole('spinbutton', {
        name: label + ' armor allocation',
      });
      expect(input).toHaveValue(value);
      act(() =>
        fireEvent.change(input, { target: { value: String(value - 1) } }),
      );
      expect(input).toHaveValue(value - 1);
    }
    const loaded = reopenThroughSqlite(store);
    for (const [label, value] of sides)
      expect(loaded.armorAllocation[label]).toBe(value - 1);
    expect(getTotalVehicleArmor(loaded.armorAllocation, true, false)).toBe(101);
    expect(
      screen.queryByRole('spinbutton', {
        name: 'Left Side armor allocation',
      }),
    ).not.toBeInTheDocument();
  });
  it('binds rear and front turret identities independently and preserves both saved values', () => {
    const store = createVehicleStore(
      loadCanonicalVehicle('Arrow IV Assault Vehicle.json'),
    );
    render(vehiclePanelTree(store, <VehicleArmorTab />));
    const diagram = within(screen.getByTestId('vehicle-armor-diagram'));
    const rear = screen.getByRole('spinbutton', {
      name: 'Rear Turret armor allocation',
    });
    const front = screen.getByRole('spinbutton', {
      name: 'Front Turret armor allocation',
    });
    expect(rear).toHaveValue(52);
    expect(front).toHaveValue(32);
    expect(
      diagram
        .getByLabelText(/^Rear Turret armor:/)
        .querySelector('.text-amber-400'),
    ).not.toBeNull();
    expect(
      diagram
        .getByLabelText(/^Front Turret armor:/)
        .querySelector('.text-orange-400'),
    ).not.toBeNull();
    act(() => fireEvent.change(rear, { target: { value: '17' } }));
    act(() => fireEvent.change(front, { target: { value: '16' } }));
    const loaded = reopenThroughSqlite(store);
    expect(loaded.armorAllocation.Turret).toBe(17);
    expect(loaded.armorAllocation['Turret 2']).toBe(16);
    expect(getTotalVehicleArmor(loaded.armorAllocation, true, true)).toBe(216);
    expect(
      diagram.getByLabelText('Front Turret armor: 16'),
    ).toBeInTheDocument();
  });
});
