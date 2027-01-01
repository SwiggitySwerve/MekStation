import { useEffect } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import type {
  Facing,
  IHexCoordinate,
  MovementAnimationMode,
} from '@/types/gameplay';

export type TacticalAnimationKind = 'movement' | 'effect';

export interface TacticalAnimation {
  readonly id: string;
  readonly mapId: string;
  readonly unitId?: string;
  readonly kind?: TacticalAnimationKind;
  readonly path?: readonly IHexCoordinate[];
  readonly occupiedHexes?: readonly IHexCoordinate[];
  readonly mode?: MovementAnimationMode;
  readonly initialFacing?: Facing;
  readonly finalFacing?: Facing;
  readonly eventSequence?: number;
  /** Of a move: the event it plays. The battle log waits for it. */
  readonly eventId?: string;
  /**
   * False for purely visual playback of moves the local player did not
   * command (AI turns): phase advance does not wait for it.
   */
  readonly holdsPhaseAdvance?: boolean;
  readonly onComplete?: () => void;
}

export type AnimationCompleteCallback = (animation: TacticalAnimation) => void;

interface AnimationQueueState {
  readonly queue: readonly TacticalAnimation[];
  readonly active: readonly TacticalAnimation[];
  readonly isActive: boolean;
  enqueue: (animation: TacticalAnimation) => string;
  /**
   * Adds the animations in order with one update. The lists of a map end as if
   * `enqueue` had taken its animations one by one, which holds only for
   * animations the phase waits for: a cosmetic tween could yield to a later one.
   */
  enqueueAll: (
    animations: readonly (TacticalAnimation & {
      readonly holdsPhaseAdvance?: true;
    })[],
  ) => void;
  complete: (animationId: string) => void;
  onComplete: (callback: AnimationCompleteCallback) => () => void;
  onReset: (callback: () => void) => () => void;
  reset: () => void;
}

const completeListeners = new Set<AnimationCompleteCallback>();
const resetListeners = new Set<() => void>();

const emptyState = {
  queue: [],
  active: [],
  isActive: false,
} satisfies Pick<AnimationQueueState, 'active' | 'isActive' | 'queue'>;

export const useAnimationQueue = create<AnimationQueueState>((set, get) => ({
  ...emptyState,
  enqueue: (animation) => {
    set((state) => withAdded(state, [cloneAnimation(animation)]));
    return animation.id;
  },
  enqueueAll: (animations) => {
    if (animations.length === 0) return;
    set((state) => withAdded(state, animations.map(cloneAnimation)));
  },
  complete: (animationId) => {
    const completed =
      get().active.find((animation) => animation.id === animationId) ?? null;

    set((state) => {
      const remainingActive = state.active.filter((animation) => {
        return animation.id !== animationId;
      });

      if (!completed) {
        return withActivity({
          active: remainingActive,
          queue: state.queue.filter(
            (animation) => animation.id !== animationId,
          ),
        });
      }

      return withActivity(
        promoteQueuedAnimations(state.queue, remainingActive),
      );
    });

    if (!completed) return;

    completed.onComplete?.();
    for (const listener of Array.from(completeListeners)) {
      listener(completed);
    }
  },
  onComplete: (callback) => {
    completeListeners.add(callback);
    return () => {
      completeListeners.delete(callback);
    };
  },
  onReset: (callback) => {
    resetListeners.add(callback);
    return () => {
      resetListeners.delete(callback);
    };
  },
  reset: () => {
    const listeners = Array.from(resetListeners);
    resetListeners.clear();
    completeListeners.clear();
    set(emptyState);
    for (const listener of listeners) {
      listener();
    }
  },
}));

/**
 * The moves that run (`active`) or wait (`queue`), for a screen that renders
 * when one starts or ends. The list stays the same while only shots come and
 * go, so a shot does not render that screen.
 */
export function useMovementAnimations(
  list: 'active' | 'queue',
): readonly TacticalAnimation[] {
  return useAnimationQueue(
    useShallow((state) =>
      state[list].filter((animation) => animation.kind !== 'effect'),
    ),
  );
}

/**
 * Ends what `mapId` plays or holds back once its map closes or turns to another
 * battle. No token is left to run those, and one that never ends would hold
 * every later phase, in any battle. Every map that draws tokens calls this.
 */
export function useEndAnimationsWithMap(mapId: string): void {
  useEffect(
    () => () => {
      const { active, queue, complete } = useAnimationQueue.getState();
      // The waiting ones first, so that none of them starts.
      for (const animation of [...queue, ...active])
        if (animation.mapId === mapId) complete(animation.id);
    },
    [mapId],
  );
}

/** The lists with `added` at the end of the queue, and what can start started. */
function withAdded(
  state: Pick<AnimationQueueState, 'active' | 'queue'>,
  added: readonly TacticalAnimation[],
): Pick<AnimationQueueState, 'active' | 'isActive' | 'queue'> {
  // A cosmetic tween (holdsPhaseAdvance: false) never makes an animation
  // the phase waits on queue behind it: it is dropped, and its token
  // snaps to the position the state already holds.
  const stays = (other: TacticalAnimation): boolean =>
    other.holdsPhaseAdvance !== false ||
    !added.some(
      (animation) =>
        animation.holdsPhaseAdvance !== false && conflicts(animation, other),
    );
  return withActivity(
    promoteQueuedAnimations(
      [...state.queue.filter(stays), ...added],
      state.active.filter(stays),
    ),
  );
}

function promoteQueuedAnimations(
  queue: readonly TacticalAnimation[],
  active: readonly TacticalAnimation[],
): Pick<AnimationQueueState, 'active' | 'queue'> {
  const nextActive = [...active];
  const nextQueue: TacticalAnimation[] = [];
  const blockedMaps = new Set<string>();

  for (const animation of queue) {
    if (blockedMaps.has(animation.mapId)) {
      nextQueue.push(animation);
      continue;
    }

    if (canStart(animation, nextActive)) {
      nextActive.push(animation);
      continue;
    }

    blockedMaps.add(animation.mapId);
    nextQueue.push(animation);
  }

  return { active: nextActive, queue: nextQueue };
}

function canStart(
  candidate: TacticalAnimation,
  active: readonly TacticalAnimation[],
): boolean {
  return !active.some((animation) => conflicts(candidate, animation));
}

function conflicts(
  candidate: TacticalAnimation,
  animation: TacticalAnimation,
): boolean {
  if (animation.mapId !== candidate.mapId) return false;
  if (candidate.unitId !== undefined && animation.unitId === candidate.unitId) {
    return true;
  }
  return overlapsHexes(candidate, animation);
}

/** Would `candidate` start right away if enqueued now (nothing to wait behind)? */
export function canStartImmediately(
  state: Pick<AnimationQueueState, 'active' | 'queue'>,
  candidate: TacticalAnimation,
): boolean {
  return (
    !state.queue.some((animation) => animation.mapId === candidate.mapId) &&
    canStart(candidate, state.active)
  );
}

function overlapsHexes(
  candidate: TacticalAnimation,
  active: TacticalAnimation,
): boolean {
  const candidateHexes = hexesForAnimation(candidate);
  if (candidateHexes.length === 0) return false;

  const activeKeys = new Set(hexesForAnimation(active).map(hexKey));
  return candidateHexes.some((hex) => activeKeys.has(hexKey(hex)));
}

function hexesForAnimation(
  animation: TacticalAnimation,
): readonly IHexCoordinate[] {
  return animation.occupiedHexes ?? animation.path ?? [];
}

function withActivity(
  state: Pick<AnimationQueueState, 'active' | 'queue'>,
): Pick<AnimationQueueState, 'active' | 'isActive' | 'queue'> {
  return {
    ...state,
    isActive: state.active.length > 0 || state.queue.length > 0,
  };
}

function cloneAnimation(animation: TacticalAnimation): TacticalAnimation {
  return {
    ...animation,
    path: animation.path?.map(copyHex),
    occupiedHexes: animation.occupiedHexes?.map(copyHex),
  };
}

/**
 * Queue id of the tween for one movement event. The live board and the store's
 * commit path share it, so a player commit is never queued twice.
 */
export function movementAnimationIdFor(eventId: string): string {
  return `movement-${eventId}`;
}

/** Is any queued or running animation one a phase advance must wait for? */
export function hasPhaseHoldingAnimation(
  state: Pick<AnimationQueueState, 'active' | 'queue'>,
): boolean {
  return [...state.active, ...state.queue].some(
    (animation) => animation.holdsPhaseAdvance !== false,
  );
}

function copyHex(hex: IHexCoordinate): IHexCoordinate {
  return { q: hex.q, r: hex.r };
}

function hexKey(hex: IHexCoordinate): string {
  return `${hex.q},${hex.r}`;
}
