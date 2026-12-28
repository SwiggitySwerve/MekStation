import React from 'react';

import type { VehicleState } from '@/unit-editor/vehicleState';

import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { VehicleTurretTab } from '../VehicleTurretTab';

export const make = (overrides: Partial<VehicleState> = {}) =>
  createVehicleStore({
    ...createDefaultVehicleState({
      name: 'Figures',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
    ...overrides,
  });

export const tree = (store: ReturnType<typeof make>) => (
  <VehicleStoreContext.Provider value={store}>
    <VehicleTurretTab />
  </VehicleStoreContext.Provider>
);
