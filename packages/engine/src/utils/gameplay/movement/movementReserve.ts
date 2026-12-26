import type { IUnitGameState } from '@/types/gameplay';

import {
  pendingAltitudeControlMovementCost,
  type IPendingAltitudeControlMovementCost,
} from './altitudeControlAccounting';
import {
  pendingConversionMovementCost,
  type IPendingConversionMovementCost,
} from './conversionAccounting';
import { mpSpentBeforeFall } from './movingOnAfterFall';

/**
 * The MP a ground move cannot spend on hexes: standing up, a pending
 * conversion or altitude change, and what the move had used when it was cut
 * short.
 */
export function movementReserve(
  unit: IUnitGameState,
  standingCost: number,
): {
  readonly pendingConversion: IPendingConversionMovementCost;
  readonly pendingAltitudeControl: IPendingAltitudeControlMovementCost;
  readonly reservedCost: number;
} {
  const pendingConversion = pendingConversionMovementCost(unit);
  const pendingAltitudeControl = pendingAltitudeControlMovementCost(unit);
  return {
    pendingConversion,
    pendingAltitudeControl,
    reservedCost:
      standingCost +
      pendingConversion.mpCost +
      pendingAltitudeControl.mpCost +
      mpSpentBeforeFall(unit),
  };
}
