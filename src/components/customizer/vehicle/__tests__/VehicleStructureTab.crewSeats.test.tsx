import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { VehicleStructureTab } from '../VehicleStructureTab';

function mount(
  patch: Partial<ReturnType<typeof createDefaultVehicleState>> = {},
  readOnly = false,
) {
  const store = createVehicleStore({
    ...createDefaultVehicleState({
      name: 'Seats',
      tonnage: 20,
      techBase: TechBase.INNER_SPHERE,
    }),
    ...patch,
  });
  render(
    <VehicleStoreContext.Provider value={store}>
      <VehicleStructureTab readOnly={readOnly} />
    </VehicleStoreContext.Provider>,
  );
  return store;
}
const seats = () => screen.getByLabelText('Extra Crew Seats');
const crew = () => screen.getByTestId('vehicle-crew-size');

it('adds a seat to the vehicle and to its crew', () => {
  const store = mount();
  expect(crew()).toHaveTextContent('2');
  fireEvent.click(
    screen.getByRole('button', { name: 'Increase Extra Crew Seats' }),
  );
  expect(store.getState().extraCrewSeats).toBe(1);
  expect(seats()).toHaveValue(1);
  expect(crew()).toHaveTextContent('3');
  expect(screen.getByText('with 1 extra')).toBeInTheDocument();
});

it('stops at the most seats the vehicle has room for', () => {
  const store = mount();
  // 5 + 20 t / 5 item slots
  fireEvent.change(seats(), { target: { value: '50' } });
  // The limit is applied when the player leaves the field.
  fireEvent.blur(seats());
  expect(store.getState().extraCrewSeats).toBe(9);
  expect(seats()).toHaveValue(9);
  expect(
    screen.getByRole('button', { name: 'Increase Extra Crew Seats' }),
  ).toBeDisabled();
});

it('says when a lighter vehicle no longer has room for its seats', () => {
  mount({ extraCrewSeats: 12 });
  expect(screen.getByRole('alert')).toHaveTextContent(
    '12 seats, but this vehicle may have at most 9',
  );
});

it('is not offered to a support vehicle', () => {
  mount({ unitType: UnitType.SUPPORT_VEHICLE });
  expect(screen.queryByLabelText('Extra Crew Seats')).not.toBeInTheDocument();
});

it('cannot be changed while the vehicle is read-only', () => {
  mount({}, true);
  expect(seats()).toBeDisabled();
});
