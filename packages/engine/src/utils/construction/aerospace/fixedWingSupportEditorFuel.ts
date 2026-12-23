/**
 * The native point count survives every pricing edit except a switch to
 * a fuel-exempt configuration. MegaMekLab 62bf1936 SVStructureTab.java:400-417,
 * 477-574,866-923, MegaMek 48fcb2f64 FixedWingSupport.java:169-196.
 */
import {
  roundToHalfTon,
  roundWeightToNearestKg,
} from '@/utils/physical/weightUtils';

import type { AerospaceEditorMassState } from './editorMassTypes';

import { isSmallSupportVehicle } from '../vehicle/engine';
import {
  equipmentHasPropChassisMod,
  fixedWingSupportFuelMetrics,
  resolveFwsEditorEngineCode,
} from './fixedWingSupportFuel';
import { isFwsFuelPointCount } from './fixedWingSupportInputs';
import { fuelPointsForRate } from './fuelCalculations';

type FuelState = Pick<
  AerospaceEditorMassState,
  | 'engineType'
  | 'aerospaceEngineType'
  | 'engineTechRating'
  | 'equipment'
  | 'motionType'
  | 'tonnage'
  | 'fuelPoints'
>;

export function fwsEditorFuelMetrics(
  state: FuelState,
): ReturnType<typeof fixedWingSupportFuelMetrics> {
  return fixedWingSupportFuelMetrics({
    tonnage: state.tonnage,
    fuelPoints: state.fuelPoints,
    engineTechRating: state.engineTechRating,
    engineCode: resolveFwsEditorEngineCode(state),
    hasPropChassisMod: equipmentHasPropChassisMod(state.equipment),
    isAirship: state.motionType.toLowerCase() === 'airship',
  });
}

export function reconcileFwsEditorFuel(state: FuelState): {
  readonly fuelPoints: number;
  readonly fuelTons: number | undefined;
} {
  const { kgPerPoint, fuelTons } = fwsEditorFuelMetrics(state);
  return { fuelPoints: kgPerPoint === 0 ? 0 : state.fuelPoints, fuelTons };
}

/**
 * Only an explicit mass edit uses Aero.setFuelTonnage. A native half-ton
 * bucket can contain many distinct counts, so re-entering the displayed
 * mass must not replace the count with the largest one that fits.
 */
export function fwsFuelPointsForMassEdit(
  state: FuelState,
  tons: number,
): number | undefined {
  if (!Number.isFinite(tons) || tons < 0) return undefined;
  const { kgPerPoint, fuelTons } = fwsEditorFuelMetrics(state);
  if (kgPerPoint === undefined || kgPerPoint === 0 || fuelTons === tons)
    return undefined;
  const allocation = isSmallSupportVehicle(state.tonnage)
    ? roundWeightToNearestKg(tons)
    : roundToHalfTon(tons);
  const points = fuelPointsForRate(allocation, 1000 / kgPerPoint);
  return isFwsFuelPointCount(points) ? points : undefined;
}
