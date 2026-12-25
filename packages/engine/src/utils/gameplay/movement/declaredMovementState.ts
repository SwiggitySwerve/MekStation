/**
 * State shared by a committed move and its replay. Movement ends any
 * previous torso twist. Costs, heat and posture belong to their own phases.
 */
import {
  MovementType,
  type IMovementDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay';

import { flownCombatState } from '../aerospace/flightState';
import { withPodRounds } from '../aerospace/podWeapons';
import { turretFacingAfterChassisTurn } from '../vehicleFiringArc';
import { hasPoorPerformance } from './poorPerformance';
import {
  movementStepsUseBackwardMovement,
  movementStepsUseMechanicalJumpBooster,
} from './stepPredicates';

type Move = Pick<
  IMovementDeclaredPayload,
  | 'to'
  | 'path'
  | 'flight'
  | 'takeOff'
  | 'landing'
  | 'facing'
  | 'movementType'
  | 'mpUsed'
  | 'conversionStepCount'
  | 'hexesMoved'
  | 'steps'
  | 'backward'
  | 'backwardHexes'
>;

type DeclaredMovementState = Pick<
  IUnitGameState,
  | 'position'
  | 'facing'
  | 'secondaryFacing'
  | 'torsoTwist'
  | 'movementThisTurn'
  | 'hexesMovedThisTurn'
  | 'movedBackwardThisTurn'
  | 'usedMechanicalJumpBoosterThisTurn'
  | 'isEvading'
  | 'evasionBonus'
  | 'sprintedThisTurn'
  | 'convertedThisTurn'
  | 'movementMpThisTurn'
> &
  Partial<Pick<IUnitGameState, 'ammoState' | 'combatState'>>;

export function declaredMovementState(
  payload: Move,
  unit: IUnitGameState,
): DeclaredMovementState {
  const isEvading = payload.movementType === MovementType.Evade;
  const flown = flownCombatState(payload, unit);
  return {
    position: payload.to,
    facing: payload.facing,
    secondaryFacing: turretFacingAfterChassisTurn(unit, payload.facing),
    torsoTwist: undefined,
    movementThisTurn: payload.movementType,
    hexesMovedThisTurn: payload.hexesMoved ?? payload.mpUsed,
    movedBackwardThisTurn:
      payload.backward === true ||
      payload.backwardHexes !== undefined ||
      movementStepsUseBackwardMovement(payload.steps),
    usedMechanicalJumpBoosterThisTurn: movementStepsUseMechanicalJumpBooster(
      payload.steps,
    ),
    isEvading,
    evasionBonus: isEvading ? 1 : undefined,
    sprintedThisTurn: payload.movementType === MovementType.Sprint,
    ...(payload.conversionStepCount ? { convertedThisTurn: true } : {}),
    ...flown,
    ...(payload.flight?.bombs
      ? { ammoState: withPodRounds({ ...unit, ...flown }).ammoState }
      : {}),
    ...(hasPoorPerformance(unit) ? { movementMpThisTurn: payload.mpUsed } : {}),
  };
}
