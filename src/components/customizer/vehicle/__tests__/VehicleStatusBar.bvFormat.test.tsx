import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { VehicleStatusBar } from '../VehicleStatusBar';

jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () =>
    jest
      .requireActual('@/__tests__/helpers/equipmentRegistryHook.test-helpers')
      .equipmentRegistryHookResult('ready'),
}));
// A four-digit BV, so the readout's thousands separator is visible.
jest.mock('@/utils/construction/vehicle/vehicleBVAdapter', () => ({
  ...jest.requireActual('@/utils/construction/vehicle/vehicleBVAdapter'),
  computeVehicleBVFromState: () => ({
    final: 1234,
    defensive: 600,
    offensive: 634,
  }),
}));

const tree = (compact: boolean) => (
  <VehicleStoreContext.Provider
    value={createVehicleStore(
      createDefaultVehicleState({
        name: 'BV Format',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
    )}
  >
    <VehicleStatusBar compact={compact} />
  </VehicleStoreContext.Provider>
);

it('shows a four-digit vehicle BV with a thousands separator in the full bar', () => {
  render(tree(false));
  const bv = screen.getByTestId('vehicle-bv-status-item');
  expect(bv).toHaveTextContent('1,234');
  expect(bv).toHaveTextContent('600D / 634O');
});

it('shows a four-digit vehicle BV with a thousands separator in the compact bar', () => {
  render(tree(true));
  expect(screen.getByText('BV 1,234')).toHaveAttribute('title', 'Battle Value');
});
