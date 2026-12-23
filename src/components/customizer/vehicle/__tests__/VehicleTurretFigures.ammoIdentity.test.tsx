import { render, screen, within } from '@testing-library/react';
import * as fs from 'fs';
import * as path from 'path';
import React from 'react';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  createVehicleStore,
  VehicleStoreContext,
} from '@/stores/useVehicleStore';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { VehicleTurretTab } from '../VehicleTurretTab';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

// 4a-1 review round 3 (S2): the turret panel weighs mounts through the shared
// resolver, so ammunition that shares its launcher's id (mrm-20: ammo 1 t,
// launcher 7 t) is weighed as ammunition, as the status bar weighs it.
it('weighs turret MRM 20 ammo as ammunition, not as its 7 t launcher', () => {
  const store = createVehicleStore(
    createDefaultVehicleState({
      name: 'Ammo identity',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
  store.getState().setTurretType(TurretType.SINGLE);
  store.setState({
    equipment: [
      {
        id: 'rounds',
        equipmentId: 'mrm-20',
        isAmmo: true,
        name: 'MRM 20 Ammo',
        location: VehicleLocation.TURRET,
        isTurretMounted: true,
        isRearMounted: false,
        isSponsonMounted: false,
      },
    ],
  });
  render(
    <VehicleStoreContext.Provider value={store}>
      <VehicleTurretTab />
    </VehicleStoreContext.Provider>,
  );
  const panel = within(
    screen.getByRole('region', { name: 'Primary Turret Figures' }),
  );
  expect(
    panel.getByText('Mounted Equipment').nextElementSibling,
  ).toHaveTextContent('1.0 t');
});
