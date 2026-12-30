/**
 * useReplayMovementAnimations - side-effect adapter that drives
 * `useAnimationQueue` from a replay event log + scrubber cursor.
 *
 * The pure replay projection keeps token positions correct at every cursor;
 * this hook queues the visual transition between cursors.
 */

import { useEffect, useRef } from 'react';

import type {
  IGameEvent,
  IMovementDeclaredPayload,
  IMovementStep,
  MovementAnimationMode,
} from '@/types/gameplay';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { Facing, GameEventType, MovementType } from '@/types/gameplay';
import { movementAsMade } from '@/utils/gameplay/movement/movementAsMade';

export interface IUseReplayMovementAnimationsOptions {
  /** Stable replay surface identifier, e.g. `replay` or `quickgame-replay`. */
  readonly mapId: string;
}

type PathMovementStep = Extract<
  IMovementStep,
  { readonly kind: 'forward' | 'lateral' | 'jump' }
>;

type TurnMovementStep = Extract<IMovementStep, { readonly kind: 'turn' }>;

interface ReplayMovementAnimation {
  readonly id: string;
  readonly mapId: string;
  readonly unitId: string;
  readonly kind: 'movement';
  readonly path?: readonly [
    IMovementDeclaredPayload['from'],
    IMovementDeclaredPayload['to'],
  ];
  readonly occupiedHexes?: readonly [
    IMovementDeclaredPayload['from'],
    IMovementDeclaredPayload['to'],
  ];
  readonly mode?: MovementAnimationMode;
  readonly initialFacing?: Facing;
  readonly finalFacing?: Facing;
  readonly eventSequence: number;
}

const MOVEMENT_ANIMATION_MODE_BY_TYPE: Readonly<
  Partial<Record<MovementType, MovementAnimationMode>>
> = {
  [MovementType.Walk]: MovementType.Walk,
  [MovementType.Run]: MovementType.Run,
  [MovementType.Jump]: MovementType.Jump,
};

export function useReplayMovementAnimations(
  events: readonly IGameEvent[],
  currentSequence: number,
  opts: IUseReplayMovementAnimationsOptions,
): void {
  const reducedMotion = usePrefersReducedMotion();
  const prevCursorRef = useRef<number>(-1);

  useEffect(() => {
    if (reducedMotion) {
      prevCursorRef.current = currentSequence;
      return;
    }

    const prev = prevCursorRef.current;
    const next = currentSequence;

    if (next < prev) {
      useAnimationQueue.getState().reset();
      prevCursorRef.current = next;
      return;
    }

    if (next === prev) return;

    const passed: ReplayMovementAnimation[] = [];
    for (const event of events) {
      if (event.type !== GameEventType.MovementDeclared) continue;
      if (event.sequence <= prev) continue;
      if (event.sequence > next) break;

      const payload = movementAsMade(events, event);
      passed.push(...animationsForMovement(event, payload, opts.mapId));
    }
    // One update for the whole change: every update copies the waiting list,
    // and a long recording has thousands of steps.
    useAnimationQueue.getState().enqueueAll(passed);

    prevCursorRef.current = next;
    // Reconnect dependencies are intentionally cursor-driven. See the
    // original spec notes: callers pass a stable replay event list and map id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSequence, opts.mapId, reducedMotion]);
}

/** One animation per step of the move, or one for a move without steps. */
function animationsForMovement(
  event: IGameEvent,
  payload: IMovementDeclaredPayload,
  mapId: string,
): readonly ReplayMovementAnimation[] {
  if (payload.steps === undefined || payload.steps.length === 0)
    return [fallbackAnimationForEvent(event, payload, mapId)];

  const animations: ReplayMovementAnimation[] = [];
  let runningFacing: Facing | undefined;
  for (const step of payload.steps) {
    const animation = animationForStep(
      step,
      payload,
      event,
      mapId,
      runningFacing,
    );
    if (animation === null) continue;

    if (animation.finalFacing !== undefined) {
      runningFacing = animation.finalFacing;
    }

    animations.push(animation);
  }
  return animations;
}

function fallbackAnimationForEvent(
  event: IGameEvent,
  payload: IMovementDeclaredPayload,
  mapId: string,
): ReplayMovementAnimation {
  const mode = movementAnimationModeForType(payload.movementType);
  return {
    id: `replay-movement-${event.id}-fallback`,
    mapId,
    unitId: payload.unitId,
    kind: 'movement',
    path: [payload.from, payload.to],
    occupiedHexes: [payload.from, payload.to],
    ...(mode !== null ? { mode } : {}),
    finalFacing: payload.facing,
    eventSequence: event.sequence,
  };
}

function animationForStep(
  step: IMovementStep,
  payload: IMovementDeclaredPayload,
  event: IGameEvent,
  mapId: string,
  runningFacing: Facing | undefined,
): ReplayMovementAnimation | null {
  const id = `replay-movement-${event.id}-${step.index}`;

  if (
    step.kind === 'forward' ||
    step.kind === 'lateral' ||
    step.kind === 'jump'
  ) {
    return animationForPathStep(step, payload, event, mapId, id);
  }
  if (step.kind === 'turn') {
    return animationForTurnStep(step, payload, event, mapId, id, runningFacing);
  }
  return null;
}

function animationForPathStep(
  step: PathMovementStep,
  payload: IMovementDeclaredPayload,
  event: IGameEvent,
  mapId: string,
  id: string,
): ReplayMovementAnimation {
  const mode =
    step.kind === 'jump'
      ? MovementType.Jump
      : movementAnimationModeForType(payload.movementType);
  return {
    id,
    mapId,
    unitId: payload.unitId,
    kind: 'movement',
    path: [step.from, step.to],
    occupiedHexes: [step.from, step.to],
    ...(mode !== null ? { mode } : {}),
    eventSequence: event.sequence,
  };
}

function animationForTurnStep(
  step: TurnMovementStep,
  payload: IMovementDeclaredPayload,
  event: IGameEvent,
  mapId: string,
  id: string,
  runningFacing: Facing | undefined,
): ReplayMovementAnimation {
  return {
    id,
    mapId,
    unitId: payload.unitId,
    kind: 'movement',
    initialFacing: runningFacing ?? step.fromFacing,
    finalFacing: step.toFacing,
    eventSequence: event.sequence,
  };
}

function movementAnimationModeForType(
  movementType: MovementType,
): MovementAnimationMode | null {
  return MOVEMENT_ANIMATION_MODE_BY_TYPE[movementType] ?? null;
}
