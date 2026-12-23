import type { IMovementCapability, MovementTravelMode } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import type { UnitMovementType } from './types';

/**
 * True when a declared movement action uses the running gait family
 * (`Run`, `Sprint`, or `Evade`). Kept separate from chassis motive modes so
 * motive-specific vehicles and swimming mechs preserve their terrain mode
 * while still enforcing running-gait legality.
 */
export function isRunningMovementType(
  movementType: MovementType | undefined,
): boolean {
  return (
    movementType === MovementType.Run ||
    movementType === MovementType.Sprint ||
    movementType === MovementType.Evade
  );
}

/**
 * True when a movement step uses a running gait, either via the resolved
 * legged travel mode `'run'` or via `declaredMovementType` for motive-specific
 * modes (e.g. `biped_swim`, `quad_swim`, `tracked`, `wheeled`) or explicit
 * callers.
 */
export function isRunningMovementStep(
  movementType: UnitMovementType,
  declaredMovementType?: MovementType,
): boolean {
  if (movementType === 'jump') return false;
  return movementType === 'run' || isRunningMovementType(declaredMovementType);
}

export function movementModeForPath(
  movementType: MovementType,
  capability?: IMovementCapability | null,
): UnitMovementType {
  if (movementType === MovementType.Jump) return 'jump';
  if (capability?.movementMode && capability.movementMode !== 'walk') {
    return capability.movementMode;
  }
  return isRunningMovementType(movementType) ? 'run' : 'walk';
}

export function movementModeForRange(
  movementType: MovementType,
  capability?: IMovementCapability | null,
): MovementTravelMode {
  return movementModeForPath(movementType, capability);
}
