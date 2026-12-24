import type {
  Facing,
  IGameSession,
  IHexCoordinate,
  IMovementCapability,
} from '@/types/gameplay';

import { GamePhase, MovementType } from '@/types/gameplay';

import { swarmHostId } from './battlearmor/swarm';
import {
  createMovementDeclaredEvent,
  type IMovementDeclaredEventOptions,
} from './gameEvents';
import { assertActiveUnit } from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import { canDeclareGroundRoute } from './movement/occupancy';

export interface IDeclareMovementOptions extends IMovementDeclaredEventOptions {
  /** Server or local engine input for occupancy. Never copied into an event. */
  readonly movementByUnit?: ReadonlyMap<string, IMovementCapability>;
}

type DeclareMovement = (
  session: IGameSession,
  unitId: string,
  from: IHexCoordinate,
  to: IHexCoordinate,
  facing: Facing,
  movementType: MovementType,
  mpUsed: number,
  heatGenerated: number,
  path?: readonly IHexCoordinate[],
  options?: IDeclareMovementOptions,
) => IGameSession;

export const declareMovement: DeclareMovement = (...args) => {
  const [
    session,
    unitId,
    from,
    to,
    facing,
    movementType,
    mpUsed,
    heatGenerated,
    path,
    options,
  ] = args;

  if (session.currentState.phase !== GamePhase.Movement) {
    throw new Error('Not in movement phase');
  }

  const unit = session.currentState.units[unitId];
  if (!unit) {
    throw new Error(`Unit ${unitId} not found`);
  }

  assertActiveUnit(session, unitId);
  if (swarmHostId(unit) !== undefined) {
    throw new Error('A swarming squad moves only with its host');
  }
  const { movementByUnit, ...eventOptions } = options ?? {};
  if (
    !canDeclareGroundRoute(
      session.currentState,
      unit,
      to,
      movementType === MovementType.Jump,
      path,
      movementByUnit,
    )
  ) {
    throw new Error('Movement route is occupied');
  }
  const sequence = session.events.length;
  const { turn } = session.currentState;
  const event = createMovementDeclaredEvent(
    session.id,
    sequence,
    turn,
    unitId,
    from,
    to,
    facing,
    movementType,
    mpUsed,
    heatGenerated,
    path,
    eventOptions,
  );

  return appendEvent(session, event);
};
