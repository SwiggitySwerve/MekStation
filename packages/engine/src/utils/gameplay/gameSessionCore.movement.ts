import type {
  Facing,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import { GamePhase, LockState, MovementType } from '@/types/gameplay';

import { swarmHostId } from './battlearmor/swarm';
import { demolitionBlockedReason } from './demolitionState';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  type IMovementDeclaredEventOptions,
} from './gameEvents';
import { assertActiveUnit } from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import {
  mayMoveOnAfterFall,
  orderOfTheTurn,
} from './movement/movingOnAfterFall';
import { canDeclareGroundRoute } from './movement/occupancy';

export interface IDeclareMovementOptions extends IMovementDeclaredEventOptions {
  /** Server or local engine input for occupancy. Never copied into an event. */
  readonly movementByUnit?: ReadonlyMap<string, IMovementCapability>;
  /** The board, so occupancy sees how deep each hex is. Never copied either. */
  readonly grid?: IHexGrid;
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
  if (unit.cameOffHost) {
    throw new Error('Infantry that came off its host does nothing more');
  }
  const working = demolitionBlockedReason(unit);
  if (working) throw new Error(working);
  const { movementByUnit, grid, ...eventOptions } = options ?? {};
  if (
    !canDeclareGroundRoute(
      session.currentState,
      unit,
      to,
      movementType === MovementType.Jump,
      path,
      movementByUnit,
      grid,
    )
  ) {
    throw new Error('Movement route is occupied');
  }
  const sequence = session.events.length;
  const { turn } = session.currentState;
  const { heatGenerated: heatAdded, ...ofTheTurn } = orderOfTheTurn(
    session,
    unit,
    {
      heatGenerated,
      hexesMoved: eventOptions.hexesMoved,
      standFailed:
        eventOptions.standUpAttempt && !eventOptions.standUpSucceeded,
    },
  );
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
    heatAdded,
    path,
    { ...eventOptions, ...ofTheTurn },
  );

  return appendEvent(session, event);
};

/**
 * End the unit's movement, unless a fall leaves it free to move on. Appends the
 * lock without the active-unit check: a fall may have put the unit out.
 */
export function lockMovementUnlessMovingOn(
  session: IGameSession,
  unitId: string,
  capability: IMovementCapability | null | undefined,
): IGameSession {
  const unit = session.currentState.units[unitId];
  if (
    unit?.lockState === LockState.Locked ||
    mayMoveOnAfterFall(unit, capability, session.config.optionalRules)
  ) {
    return session;
  }
  return appendEvent(
    session,
    createMovementLockedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      unitId,
    ),
  );
}
