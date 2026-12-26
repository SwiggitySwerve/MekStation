import type { IHexGrid, IUnitGameState } from '@/types/gameplay';

import type { PhysicalAttackType } from './types';

import { computePushDisplacement } from './displacementOutcomeValidation';
import {
  BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE,
  isValidDisplacement,
} from './displacementValidationCore';

/** Whether a push can move its target; true for other attacks or without a grid. */
export function physicalAttackPushDestinationValid(options: {
  readonly attackType: PhysicalAttackType;
  readonly grid?: IHexGrid;
  readonly target: IUnitGameState;
  readonly attackerFacing: IUnitGameState['facing'];
}): boolean {
  if (options.attackType !== 'push' || !options.grid) return true;
  return isValidDisplacement(
    options.grid,
    computePushDisplacement(options.target.position, options.attackerFacing),
    {
      excludeUnitId: options.target.id,
      source: options.target.position,
      maxElevationChange: BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE,
    },
  );
}
