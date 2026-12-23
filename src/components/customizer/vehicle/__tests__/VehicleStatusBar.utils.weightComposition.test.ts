import { computeVehicleWeightBreakdown as facade } from '@/components/customizer/vehicle/VehicleStatusBar.utils';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  computeVehicleWeightBreakdown,
  type VehicleWeightState,
} from '@/utils/construction/vehicle/weightComposition';

it('preserves the facade and every support composition output', () => {
  const state: VehicleWeightState = {
    ...createDefaultVehicleState({
      name: 'Characterization',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
    unitType: UnitType.SUPPORT_VEHICLE,
    engineRating: 25,
    armorTonnage: 0,
    turret: null,
  };
  const result = computeVehicleWeightBreakdown(state, () => undefined);
  expect(facade(state, () => undefined)).toEqual(result);
  // Every support engine goes through Engine.getWeightEngine's support branch
  // (Engine.java:396-404): tracked medium 0.013 x (4 + 4^2) x D multiplier 1 x
  // 50 t = 13 t. The rating field (25) plays no part.
  expect(result).toEqual({
    engine: 13,
    controls: 0,
    lift: 0,
    structure: 7.5,
    armor: 0,
    equipment: 0,
    turret: 0,
    secondaryTurret: 0,
    powerAmplifiers: 0,
    heatSinks: 0,
    turretEquipment: 0,
    secondaryTurretEquipment: 0,
    turretMounted: 0,
    energyWeapons: 0,
    exact: 20.5,
    verifierRounded: null,
    remaining: 29.5,
    secondaryTurretMounted: 0,
    primaryAllowanceOverloaded: false,
    secondaryAllowanceOverloaded: false,
    unresolvedMountIds: [],
    issues: [],
    isComplete: true,
  });
});
