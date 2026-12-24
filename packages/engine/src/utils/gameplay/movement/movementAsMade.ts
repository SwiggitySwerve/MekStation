/**
 * A declared move as the unit really made it. A check failed on the way records
 * `MovementInterrupted` after the declaration, and screens that draw the route
 * have to end it there.
 */
import {
  GameEventType,
  type IGameEvent,
  type IHexCoordinate,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IMovementStep,
} from '@/types/gameplay';

import { coordToKey } from '../hexMath';

/**
 * The interruption that cut `declared` short, when the log holds one. A 'Mech
 * that slides after its fall has two; the last holds the whole route.
 */
export function interruptionOf(
  events: readonly IGameEvent[],
  declared: IGameEvent,
): IMovementInterruptedPayload | undefined {
  const { unitId } = declared.payload as IMovementDeclaredPayload;
  let ended: IMovementInterruptedPayload | undefined;
  for (const event of events) {
    if (event.turn !== declared.turn || event.sequence <= declared.sequence)
      continue;
    if (
      event.type !== GameEventType.MovementDeclared &&
      event.type !== GameEventType.MovementInterrupted
    )
      continue;
    const payload = event.payload as IMovementInterruptedPayload;
    if (payload.unitId !== unitId) continue;
    // A later declaration of the same unit ends the search.
    if (event.type === GameEventType.MovementDeclared) return ended;
    ended = payload;
  }
  return ended;
}

/** The declaration this interruption cut short. */
export function declarationOf(
  events: readonly IGameEvent[],
  interrupted: IGameEvent,
): IGameEvent | undefined {
  const { unitId } = interrupted.payload as IMovementInterruptedPayload;
  return events.findLast(
    (event) =>
      event.type === GameEventType.MovementDeclared &&
      event.turn === interrupted.turn &&
      event.sequence < interrupted.sequence &&
      (event.payload as IMovementDeclaredPayload).unitId === unitId,
  );
}

/** The steps taken along `path`; undefined when it leaves the declared route. */
function stepsAlong(
  steps: readonly IMovementStep[],
  path: readonly IHexCoordinate[],
): readonly IMovementStep[] | undefined {
  let entered = 0;
  for (const [index, step] of steps.entries()) {
    if (step.kind !== 'forward' && step.kind !== 'lateral') continue;
    const hex = path[entered + 1];
    if (!hex) return steps.slice(0, index);
    if (coordToKey(hex) !== coordToKey(step.to)) return undefined;
    entered += 1;
  }
  return entered === path.length - 1 ? steps : undefined;
}

/**
 * The declared payload with its destination, facing, route and steps ending
 * where the move stopped; the payload itself when nothing stopped it. A unit
 * that came to rest off its route keeps no steps, only the route.
 */
export function movementAsMade(
  events: readonly IGameEvent[],
  declared: IGameEvent,
): IMovementDeclaredPayload {
  const payload = declared.payload as IMovementDeclaredPayload;
  const ended = interruptionOf(events, declared);
  if (!ended) return payload;
  const last = ended.path[ended.path.length - 1] ?? payload.from;
  const onRoute = coordToKey(last) === coordToKey(ended.at);
  return {
    ...payload,
    to: ended.at,
    facing: ended.facing,
    hexesMoved: ended.hexesMoved,
    path: onRoute ? ended.path : [...ended.path, ended.at],
    steps:
      onRoute && payload.steps
        ? stepsAlong(payload.steps, ended.path)
        : undefined,
  };
}
