import { TurretType } from '@/types/unit/VehicleInterfaces';

import { mapToVehicleState } from '../vehicleMapping';
import fixtures from './fixtures/vehicles.pinned.json';

export const base = () =>
  mapToVehicleState(
    fixtures.rows.find((row) => row.kind === 'dual turret')!.definition,
  );
export const config = { type: TurretType.SINGLE, rotationArc: 360 };
