/**
 * useLiveMovementAnimations — tweens moves the local player did not commit.
 *
 * The player's own commit enqueues its tween in the store; AI turns and other
 * writers only append `MovementDeclared` events, so those units used to jump
 * straight to their destination. This hook reads new `MovementDeclared` events
 * and enqueues the same movement animation for them. It only writes the
 * animation queue, never session state, and never delays a command: its
 * animations do not hold phase advance, the backlog is capped, and every
 * animation has a watchdog that completes it if no token runs it.
 */

import { useEffect, useRef } from 'react';

import type {
  IGameEvent,
  IMovementDeclaredPayload,
  IUnitToken,
  MovementAnimationMode,
} from '@/types/gameplay';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { GameEventType, MovementType } from '@/types/gameplay';

import { durationForPath } from './useMovementTween';

/** Pending movement animations per map beyond which new moves snap. */
export const MAX_PENDING_LIVE_MOVES = 3;
/** Slack past the tween's own duration before the watchdog completes it. */
export const LIVE_MOVE_WATCHDOG_SLACK_MS = 1500;

const MODE_BY_TYPE: Readonly<Partial<Record<string, MovementAnimationMode>>> = {
  [MovementType.Walk]: MovementType.Walk,
  [MovementType.Run]: MovementType.Run,
  [MovementType.Jump]: MovementType.Jump,
};

export function liveMovementAnimationId(eventId: string): string {
  // Same id the store's commit path uses, so a player commit is never queued twice.
  return `movement-${eventId}`;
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
  const seenRef = useRef<{ mapId: string; ids: Set<string> } | null>(null);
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
      // First sight of this map: everything already in the log is history.
      seenRef.current = {
        mapId,
        ids: new Set(events.map((event) => event.id)),
      };
      return;
    }
    const seen = seenRef.current.ids;
    const tokenById = new Map(tokens.map((token) => [token.unitId, token]));

    for (const event of events) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      if (reducedMotion || event.type !== GameEventType.MovementDeclared) {
        continue;
      }
      const payload = event.payload as IMovementDeclaredPayload;
      const token = tokenById.get(payload.unitId);
      if (!token || (token.fogStatus && token.fogStatus !== 'visible')) {
        continue;
      }
      const mode = payload.mode ?? MODE_BY_TYPE[payload.movementType];
      const path = payload.path ?? [payload.from, payload.to];
      if (!mode || path.length <= 1) continue;

      const animationId = liveMovementAnimationId(event.id);
      const queue = useAnimationQueue.getState();
      const pending = [...queue.active, ...queue.queue];
      if (pending.some((animation) => animation.id === animationId)) continue;
      const pendingMoves = pending.filter(
        (animation) =>
          animation.mapId === mapId && animation.kind === 'movement',
      );
      if (pendingMoves.length >= MAX_PENDING_LIVE_MOVES) continue;
      // It may run only after every pending move, so budget for all of them.
      const watchdogMs =
        pendingMoves.reduce(
          (total, animation) =>
            total +
            durationForPath(
              animation.path ?? [],
              animation.mode ?? MovementType.Walk,
            ),
          durationForPath(path, mode),
        ) + LIVE_MOVE_WATCHDOG_SLACK_MS;

      queue.enqueue({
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
      });
      const timer = setTimeout(() => {
        timersRef.current.delete(animationId);
        useAnimationQueue.getState().complete(animationId);
      }, watchdogMs);
      timersRef.current.set(animationId, timer);
    }
  }, [events, mapId, reducedMotion, tokens]);
}
