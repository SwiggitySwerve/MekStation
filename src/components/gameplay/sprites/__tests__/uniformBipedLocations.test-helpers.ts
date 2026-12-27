import type { BipedPipLocation, PipLocationState } from '@/types/gameplay';

/** Build a biped location record where every location has the same state. */
export function uniformBipedLocations(
  state: PipLocationState,
): Record<BipedPipLocation, PipLocationState> {
  return {
    head: state,
    centerTorso: state,
    leftTorso: state,
    rightTorso: state,
    leftArm: state,
    rightArm: state,
    leftLeg: state,
    rightLeg: state,
  };
}
