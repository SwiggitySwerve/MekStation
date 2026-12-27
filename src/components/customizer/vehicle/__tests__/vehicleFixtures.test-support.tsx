import { render } from '@testing-library/react';
import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { readCanonicalVehicle } from '@/services/units/unitLoaderService/__tests__/vehicleCatalog.test-helpers';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';

/** A shipped vehicle file from public/data/units/vehicles, as editor state. */
export function loadCanonicalVehicle(file: string) {
  return mapToVehicleState(readCanonicalVehicle(file));
}

/** Renders `ui` with the store and a confirmation scope taken from that store. */
export function renderWithStore(
  store: ReturnType<typeof createVehicleStore>,
  ui: React.ReactNode,
) {
  const state = store.getState();
  return render(
    <CustomizerConfirmationProvider
      scope={{ unitId: state.id, unitType: state.unitType }}
    >
      <VehicleStoreContext.Provider value={store}>
        {ui}
      </VehicleStoreContext.Provider>
    </CustomizerConfirmationProvider>,
  );
}
