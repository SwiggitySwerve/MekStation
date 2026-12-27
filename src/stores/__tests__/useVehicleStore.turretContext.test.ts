import { TechBase } from '@/types/enums/TechBase';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import {
  clearAllVehicleStores,
  createAndRegisterVehicle,
  hydrateOrCreateVehicle,
} from '../vehicleStoreRegistry';

const options = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Explicit turret context',
  tonnage: 60,
  techBase: TechBase.INNER_SPHERE,
  isOmni: true,
  baseChassisTurretWeight: 0.5,
  baseChassisSecondaryTurretWeight: 0,
};
const turret = { type: TurretType.SINGLE, rotationArc: 360 };
beforeEach(() => {
  clearAllVehicleStores();
  localStorage.clear();
});
afterEach(() => clearAllVehicleStores());

it('creates explicit Omni context without deriving installation from allowances', () => {
  expect(createDefaultVehicleState(options)).toMatchObject({
    isOmni: true,
    baseChassisTurretWeight: 0.5,
    baseChassisSecondaryTurretWeight: 0,
    turret: null,
    secondaryTurret: null,
  });
});

it('saves and reopens assigned zero independently of secondary installation', () => {
  const store = createAndRegisterVehicle(options);
  store.setState(options);
  store.getState().setTurretType(TurretType.SINGLE);
  const raw = localStorage.getItem(`megamek-vehicle-${options.id}`);
  if (raw === null) throw new Error('context was not persisted');
  const saved: unknown = JSON.parse(raw);
  expect(saved).toMatchObject({
    state: {
      isOmni: true,
      baseChassisTurretWeight: 0.5,
      baseChassisSecondaryTurretWeight: 0,
      secondaryTurret: null,
    },
  });
  clearAllVehicleStores();
  expect(
    hydrateOrCreateVehicle(options.id, {
      name: 'Fallback without context',
      tonnage: 60,
      techBase: options.techBase,
    }).getState(),
  ).toMatchObject({
    isOmni: true,
    baseChassisTurretWeight: 0.5,
    baseChassisSecondaryTurretWeight: 0,
    turret,
    secondaryTurret: null,
  });
});

it('does not reinterpret legacy saved capacity as an assigned Omni allowance', () => {
  const legacy = createDefaultVehicleState({ ...options, isOmni: false });
  localStorage.setItem(
    `megamek-vehicle-${options.id}`,
    JSON.stringify({
      state: {
        ...legacy,
        baseChassisTurretWeight: undefined,
        baseChassisSecondaryTurretWeight: undefined,
        turret: { ...turret, maxWeight: 99, currentWeight: 42 },
      },
      version: 0,
    }),
  );
  const restored = hydrateOrCreateVehicle(options.id, {
    name: options.name,
    tonnage: 60,
    techBase: options.techBase,
  }).getState();
  expect(restored).toMatchObject({
    isOmni: false,
    turret: { maxWeight: 99, currentWeight: 42 },
  });
  expect(restored.baseChassisTurretWeight).toBeUndefined();
  expect(restored.baseChassisSecondaryTurretWeight).toBeUndefined();
});
