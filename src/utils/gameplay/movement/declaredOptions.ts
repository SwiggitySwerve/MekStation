import type { IMovementDeclaredEventOptions } from '../gameEvents/movementDeclared';
/**
 * Carry the same pending conversion and altitude charges into preview and commit.
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */
import type { IPendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import type { IPendingConversionMovementCost } from './conversionAccounting';

export function pendingRuntimeMovementOptions(
  pendingConversion: IPendingConversionMovementCost,
  pendingAltitudeControl: IPendingAltitudeControlMovementCost,
): IMovementDeclaredEventOptions {
  return {
    conversionStepCount: pendingConversion.stepCount,
    conversionMpCost: pendingConversion.mpCost,
    altitudeControlStepCount: pendingAltitudeControl.stepCount,
    altitudeControlMpCost: pendingAltitudeControl.mpCost,
  };
}
