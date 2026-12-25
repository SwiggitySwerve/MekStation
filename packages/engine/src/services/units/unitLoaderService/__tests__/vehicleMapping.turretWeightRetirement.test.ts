import { Era } from '@/types/temporal/Era';
import { vehicleEditorSchema } from '@/types/unit/VehicleSerialization';
import { getSecondaryVehicleTurretConfiguration } from '@/utils/construction/vehicle/equipmentMounts';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { mapToVehicleState } from '../vehicleMapping';
import {
  base,
  config,
} from './vehicleMapping.turretWeightRetirement.test-helpers';

// Saved editor facts: live crew is null (unknown) without the catalog, and
// saves omit unknown crew.
const savedEditor = () => ({ ...base(), crewSize: undefined, mounts: [] });

it('saves and reopens independent turret configuration without cached weight', () => {
  const state = {
    ...base(),
    turret: { ...config },
    secondaryTurret: { ...config },
  };
  const saved = serializeCustomVehicleState(state, {
    id: 'weightless-turret',
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
  expect(saved.vehicleEditor.turret).toEqual(config);
  expect(saved.vehicleEditor.secondaryTurret).toEqual(config);
  const reopened = mapToVehicleState(saved);
  expect(reopened.turret).toEqual(config);
  expect(reopened.secondaryTurret).toEqual(config);
  expect(reopened.baseChassisTurretWeight).toBe(state.baseChassisTurretWeight);
  expect(reopened.baseChassisSecondaryTurretWeight).toBe(
    state.baseChassisSecondaryTurretWeight,
  );
});

it('continues accepting valid saved legacy turret objects', () => {
  const editor = {
    ...savedEditor(),
    turret: { ...config, currentWeight: 42 },
    secondaryTurret: null,
  };
  expect(vehicleEditorSchema.safeParse(editor).success).toBe(true);
});

it.each([
  { ...config, type: 'invalid' },
  { ...config, rotationArc: -1 },
])('keeps invalid live configuration rejected', (turret) => {
  expect(
    vehicleEditorSchema.safeParse({
      ...savedEditor(),
      turret,
      secondaryTurret: null,
    }).success,
  ).toBe(false);
});

it.each([0, 42, -1, 'stale', NaN])(
  'ignores legacy saved currentWeight %s while keeping live turret facts',
  (legacy) => {
    const state = base();
    const saved = serializeCustomVehicleState(state, {
      id: 'legacy-weight',
      chassis: state.chassis,
      variant: state.model,
      era: Era.DARK_AGE,
    });
    const reopened = mapToVehicleState({
      ...saved,
      vehicleEditor: {
        ...saved.vehicleEditor,
        turret: { ...config, currentWeight: legacy },
        secondaryTurret: { ...config, currentWeight: legacy },
      },
    });
    expect(reopened.turret).toEqual(config);
    expect(reopened.secondaryTurret).toEqual(config);
  },
);

it('projects only live facts into a separate imported secondary configuration', () => {
  const legacy = { ...config, currentWeight: 42 };
  expect(
    getSecondaryVehicleTurretConfiguration(legacy, { 'Turret 2': 0 }),
  ).toEqual(config);
});
