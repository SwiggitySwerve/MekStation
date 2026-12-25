import type {
  IGameState,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import {
  applyBreakGrappleResolution,
  applyGrappleResolution,
} from '@/utils/gameplay/gameState/physicalAttackResolution';

export function applyGrappleState(
  state: IGameState,
  attackerId: string,
  targetId: string,
): IGameState {
  return {
    ...state,
    units: applyGrappleResolution(state.units, { attackerId, targetId }),
  };
}

export function applyBreakGrappleState(options: {
  readonly state: IGameState;
  readonly attackerId: string;
  readonly targetId: string;
  readonly displacements: IPhysicalAttackResolvedPayload['displacements'];
}): IGameState {
  const { state, ...grapple } = options;
  return {
    ...state,
    units: applyBreakGrappleResolution(state.units, grapple),
  };
}
