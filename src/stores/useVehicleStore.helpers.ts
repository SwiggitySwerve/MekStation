import type { WeightClass } from '@/types/enums/WeightClass';

import { getVehicleWeightClass } from '@/utils/construction/vehicle/weightClass';

import type { VehicleState } from './vehicleState';

export { computeFlankMP as calculateFlankMP } from '@/utils/construction/vehicle/engine';

/** The editor never stores the class (3.2.7); it reads the one owner. */
export function selectVehicleWeightClass(
  state: Pick<VehicleState, 'tonnage' | 'unitType' | 'motionType'>,
): WeightClass {
  return getVehicleWeightClass(state.tonnage, state.unitType, state.motionType);
}
