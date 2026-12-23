import type { ITurretConfiguration } from '@/types/unit/VehicleInterfaces';
import type { VehicleStore } from '@/unit-editor/vehicleState';

import {
  base,
  config,
} from '@/services/units/unitLoaderService/__tests__/vehicleMapping.turretWeightRetirement.test-helpers';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import * as actions from '@/unit-editor/vehicleActions';

it('retires cached mass and its setter from the public store and action module', () => {
  const store = createVehicleStore(base());
  store.getState().setTurretType(TurretType.SINGLE);
  store.getState().setHasSecondaryTurret(true);
  expect(store.getState()).not.toHaveProperty('setTurretWeight');
  expect(actions).not.toHaveProperty('setTurretWeightLogic');
  expect(store.getState().turret).not.toHaveProperty('currentWeight');
  expect(store.getState().secondaryTurret).not.toHaveProperty('currentWeight');
  // Both declarations are public contracts checked by the root compiler gate.
  const exposesCachedMass: 'currentWeight' extends keyof ITurretConfiguration
    ? true
    : false = false;
  const exposesSetter: 'setTurretWeight' extends keyof VehicleStore
    ? true
    : false = false;
  expect(exposesCachedMass || exposesSetter).toBe(false);
});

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
