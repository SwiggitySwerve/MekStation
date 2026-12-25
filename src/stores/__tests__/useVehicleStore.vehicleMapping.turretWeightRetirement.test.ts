import {
  base,
  config,
} from '@/services/units/unitLoaderService/__tests__/vehicleMapping.turretWeightRetirement.test-helpers';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { TurretType } from '@/types/unit/VehicleInterfaces';

it('projects only live configuration facts when editing legacy turret objects', () => {
  const legacy = { ...config, rotationArc: 180, currentWeight: 42 };
  const store = createVehicleStore({
    ...base(),
    turret: legacy,
    secondaryTurret: legacy,
  });
  store.getState().setTurretType(TurretType.DUAL);
  store.getState().setSecondaryTurretType(TurretType.SINGLE);
  expect(store.getState().turret).toEqual({
    type: TurretType.DUAL,
    rotationArc: 180,
  });
  expect(store.getState().secondaryTurret).toEqual({
    type: TurretType.SINGLE,
    rotationArc: 180,
  });
});
