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
      .requireActual('@/hooks/__tests__/equipmentRegistryHook.test-helpers')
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

const tree = () => (
  <VehicleStoreContext.Provider
    value={createVehicleStore(
      createDefaultVehicleState({
        name: 'BV Format',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
    )}
  >
    <VehicleStatusBar />
  </VehicleStoreContext.Provider>
);

it('shows a four-digit vehicle BV with a thousands separator', () => {
  render(tree());
  const bv = screen.getByTestId('vehicle-bv-status-item');
  expect(bv).toHaveTextContent('1,234');
  expect(bv).toHaveTextContent('600D / 634O');
});
