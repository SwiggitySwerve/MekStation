/**
 * useLiveMovementAnimations — tweens moves the local player did not commit.
 *
 * The player's own commit enqueues its tween in the store; AI turns and other
 * writers only append `MovementDeclared` events, so those units used to jump
 * straight to their destination. This hook reads new `MovementDeclared` events
 * and enqueues the same movement animation for them. It only writes the
 * animation queue, never session state, and never delays a command:
 * - its animations do not hold phase advance, and an animation that does (the
 *   player's own commit) drops any of them it conflicts with;
 * - a move is tweened only if it can start at once, so a token never waits in
 *   the queue drawn at its destination; otherwise it snaps, as before;
 * - every animation has a watchdog that completes it if no token runs it.
 *
 * Fog: visibility is known per unit, not per hex, so a move is tweened only
 * when the viewer could see the unit both before and after it. A unit that
 * comes out of (or goes into) fog snaps, so its hidden origin and route are
 * never drawn.
 */

import { useEffect, useRef } from 'react';

import type {
  IGameEvent,
  IUnitToken,
  MovementAnimationMode,
} from '@/types/gameplay';

import { retold } from '@/components/gameplay/effects/pastEvents';
import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import {
  canStartImmediately,
  movementAnimationIdFor,
  useAnimationQueue,
  type TacticalAnimation,
} from '@/stores/useAnimationQueue';
import { GameEventType, MovementType } from '@/types/gameplay';
import {
  declarationOf,
  movementAsMade,
} from '@/utils/gameplay/movement/movementAsMade';

import { durationForPath } from './useMovementTween';

/** Running movement animations per map beyond which new moves snap. */
export const MAX_PENDING_LIVE_MOVES = 3;
/** Slack past the tween's own duration before the watchdog completes it. */
export const LIVE_MOVE_WATCHDOG_SLACK_MS = 1500;

const MODE_BY_TYPE: Readonly<Partial<Record<string, MovementAnimationMode>>> = {
  [MovementType.Walk]: MovementType.Walk,
  [MovementType.Run]: MovementType.Run,
  [MovementType.Jump]: MovementType.Jump,
};

function visibilityByUnit(tokens: readonly IUnitToken[]): Map<string, boolean> {
  return new Map(
    tokens.map((token) => [token.unitId, isTokenVisibleToViewer(token)]),
  );
}

/**
 * For a move that stopped in mid-way, told after its declaration was already
 * animating: drops that tween and returns the declaration to redraw. A tween
 * that has finished is left alone, and the token snaps to the state.
 */
function lateInterruption(
  events: readonly IGameEvent[],
  event: IGameEvent,
  fresh: ReadonlySet<string>,
): IGameEvent | undefined {
  if (event.type !== GameEventType.MovementInterrupted) return undefined;
  const declared = declarationOf(events, event);
  if (!declared || fresh.has(declared.id)) return undefined;
  const queue = useAnimationQueue.getState();
  const id = movementAnimationIdFor(declared.id);
  if (![...queue.active, ...queue.queue].some((entry) => entry.id === id)) {
    return undefined;
  }
  queue.complete(id);
  return declared;
}

export function useLiveMovementAnimations({
  events,
  tokens,
  mapId,
}: {
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
  readonly mapId: string;
}): void {
  const reducedMotion = usePrefersReducedMotion();
  const seenRef = useRef<{
    mapId: string;
    ids: Set<string>;
    events: readonly IGameEvent[];
    visible: Map<string, boolean>;
  } | null>(null);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const [animationId, timer] of timers) {
        clearTimeout(timer);
        useAnimationQueue.getState().complete(animationId);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (seenRef.current?.mapId !== mapId) {
      // A new session: the old one's tweens are moot, and everything already
      // in this log is history.
      for (const [animationId, timer] of timersRef.current) {
        clearTimeout(timer);
        useAnimationQueue.getState().complete(animationId);
      }
      timersRef.current.clear();
      seenRef.current = {
        mapId,
        ids: new Set(events.map((event) => event.id)),
        events,
        visible: visibilityByUnit(tokens),
      };
      return;
    }
    const seen = seenRef.current.ids;
    retold(seenRef.current.events, events)?.past.forEach((id) => seen.add(id));
    seenRef.current.events = events;
    const wasVisible = seenRef.current.visible;
    seenRef.current.visible = visibilityByUnit(tokens);
    const tokenById = new Map(tokens.map((token) => [token.unitId, token]));

    const fresh = new Set<string>();
    for (const event of events) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      fresh.add(event.id);
      if (reducedMotion) continue;
      const declared =
        event.type === GameEventType.MovementDeclared
          ? event
          : lateInterruption(events, event, fresh);
      if (!declared) continue;
      const payload = movementAsMade(events, declared);
      const token = tokenById.get(payload.unitId);
      if (
        !token ||
        !isTokenVisibleToViewer(token) ||
        wasVisible.get(payload.unitId) !== true
      ) {
        continue;
      }
      const mode = payload.mode ?? MODE_BY_TYPE[payload.movementType];
      const path = payload.path ?? [payload.from, payload.to];
      if (!mode || path.length <= 1) continue;

      const animationId = movementAnimationIdFor(event.id);
      const queue = useAnimationQueue.getState();
      if (
        [...queue.active, ...queue.queue].some(
          (animation) => animation.id === animationId,
        )
      ) {
        continue;
      }
      const runningMoves = queue.active.filter(
        (animation) =>
          animation.mapId === mapId && animation.kind === 'movement',
      ).length;
      if (runningMoves >= MAX_PENDING_LIVE_MOVES) continue;
      const animation: TacticalAnimation = {
        id: animationId,
        mapId,
        unitId: payload.unitId,
        kind: 'movement',
        path,
        occupiedHexes: path,
        mode,
        finalFacing: payload.facing,
        eventSequence: event.sequence,
        holdsPhaseAdvance: false,
      };
      if (!canStartImmediately(queue, animation)) continue;

      queue.enqueue(animation);
      const timer = setTimeout(
        () => {
          timersRef.current.delete(animationId);
          useAnimationQueue.getState().complete(animationId);
        },
        durationForPath(path, mode) + LIVE_MOVE_WATCHDOG_SLACK_MS,
      );
      timersRef.current.set(animationId, timer);
    }
  }, [events, mapId, reducedMotion, tokens]);
}
