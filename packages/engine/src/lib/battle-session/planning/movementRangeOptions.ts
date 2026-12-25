import type {
  IMovementRangeHex,
  IMovementRangeModeOption,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';
/**
 * One range hex for every way to move there: the best mode leads and the
 * others stay with it as `movementModeOptions`.
 */
import { itemAt } from '@/utils/indexed';

const MOVEMENT_TYPE_PRIORITY: Record<MovementType, number> = {
  [MovementType.Stationary]: 0,
  [MovementType.Walk]: 1,
  [MovementType.Run]: 2,
  [MovementType.Sprint]: 3,
  [MovementType.Evade]: 3,
  [MovementType.Jump]: 3,
};

function compareMovementRangePrimary(
  a: IMovementRangeHex,
  b: IMovementRangeHex,
): number {
  if (a.reachable !== b.reachable) return a.reachable ? -1 : 1;
  const typeDelta =
    MOVEMENT_TYPE_PRIORITY[a.movementType] -
    MOVEMENT_TYPE_PRIORITY[b.movementType];
  if (typeDelta !== 0) return typeDelta;
  if (a.mpCost === b.mpCost) return 0;
  if (!Number.isFinite(a.mpCost)) return 1;
  if (!Number.isFinite(b.mpCost)) return -1;
  return a.mpCost - b.mpCost;
}

export function movementRangeOptionFor(
  movementInfo: IMovementRangeHex,
): IMovementRangeModeOption {
  return {
    movementType: movementInfo.movementType,
    movementMode: movementInfo.movementMode,
    reachable: movementInfo.reachable,
    mpCost: movementInfo.mpCost,
    terrainCost: movementInfo.terrainCost,
    turningCost: movementInfo.turningCost,
    elevationDelta: movementInfo.elevationDelta,
    elevationCost: movementInfo.elevationCost,
    heatGenerated: movementInfo.heatGenerated,
    conversionStepCount: movementInfo.conversionStepCount,
    conversionMpCost: movementInfo.conversionMpCost,
    altitudeControlStepCount: movementInfo.altitudeControlStepCount,
    altitudeControlMpCost: movementInfo.altitudeControlMpCost,
    altitudeControlRequired: movementInfo.altitudeControlRequired,
    altitudeControlMode: movementInfo.altitudeControlMode,
    altitudeControlAltitude: movementInfo.altitudeControlAltitude,
    automaticLandingRequired: movementInfo.automaticLandingRequired,
    automaticLandingReason: movementInfo.automaticLandingReason,
    automaticLandingMode: movementInfo.automaticLandingMode,
    automaticLandingDistance: movementInfo.automaticLandingDistance,
    automaticLandingMinimumDistance:
      movementInfo.automaticLandingMinimumDistance,
    hullDownExitRequired: movementInfo.hullDownExitRequired,
    hullDownExitCost: movementInfo.hullDownExitCost,
    blockedReason: movementInfo.blockedReason,
    movementInvalidReason: movementInfo.movementInvalidReason,
    movementInvalidDetails: movementInfo.movementInvalidDetails,
  };
}

export function withSameHexMovementOptions(
  candidates: readonly IMovementRangeHex[],
): IMovementRangeHex {
  const sorted = [...candidates].sort(compareMovementRangePrimary);
  const primary = itemAt(sorted, 0);
  if (sorted.length === 1) return primary;
  return {
    ...primary,
    movementModeOptions: sorted.map(movementRangeOptionFor),
  };
}
