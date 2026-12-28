import React from 'react';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { UnitRepository } from '@/services/units/UnitRepository';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { Era } from '@/types/temporal/Era';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

export const vehiclePanelTree = (
  store: ReturnType<typeof createVehicleStore>,
  tab: React.ReactNode,
) => (
  <VehicleStoreContext.Provider value={store}>
    <CustomizerConfirmationProvider
      scope={{
        unitId: store.getState().id,
        unitType: store.getState().unitType,
      }}
    >
      {tab}
    </CustomizerConfirmationProvider>
  </VehicleStoreContext.Provider>
);

/**
 * Saves the store's design to an in-memory SQLite library and maps the stored
 * document back. The caller resets the SQLite service after each test.
 */
export function reopenThroughSqlite(
  store: ReturnType<typeof createVehicleStore>,
) {
  getSQLiteService({ path: ':memory:' }).initialize();
  const state = store.getState();
  const data = serializeCustomVehicleState(state, {
    id: state.id,
    chassis: state.chassis,
    variant: 'Panel Edit',
    era: Era.STAR_LEAGUE,
  });
  if (state.usesBarArmor)
    expect(data.armor).toMatchObject({
      type: 'BAR',
      barRating: state.barRating,
    });
  const repository = new UnitRepository();
  const result = repository.create({
    chassis: state.chassis,
    variant: 'Panel Edit',
    data: { ...data },
  });
  if (!result.success) throw Error(result.error.message);
  const saved = repository.getById(result.data.id);
  if (!saved) throw Error('Missing saved unit');
  return mapToVehicleState(JSON.parse(saved.data));
}
