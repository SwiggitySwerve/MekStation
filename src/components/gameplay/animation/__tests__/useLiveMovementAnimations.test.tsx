import { act, renderHook } from '@testing-library/react';

import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import {
  LIVE_MOVE_WATCHDOG_SLACK_MS,
  MAX_PENDING_LIVE_MOVES,
  useLiveMovementAnimations,
} from '@/components/gameplay/animation/useLiveMovementAnimations';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import {
  hasPhaseHoldingAnimation,
  useAnimationQueue,
} from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(),
}));

const mockReducedMotion = usePrefersReducedMotion as jest.MockedFunction<
  typeof usePrefersReducedMotion
>;

const MAP_ID = 'session-1';

function moveEvent(
  sequence: number,
  unitId: string,
  overrides: Record<string, unknown> = {},
): IGameEvent {
  return {
    id: `evt-${sequence}`,
    sequence,
    type: GameEventType.MovementDeclared,
    payload: {
      unitId,
      from: { q: 0, r: 0 },
      to: { q: 2, r: 0 },
      facing: Facing.South,
      movementType: MovementType.Walk,
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
        { q: 2, r: 0 },
      ],
      mpUsed: 2,
      heatGenerated: 1,
      ...overrides,
    },
  } as unknown as IGameEvent;
}

function token(unitId: string, overrides: Partial<IUnitToken> = {}) {
  return {
    unitId,
    side: GameSide.Opponent,
    ...overrides,
  } as IUnitToken;
}

function renderLive(initial: readonly IGameEvent[], tokens: IUnitToken[]) {
  return renderHook(
    ({ events }) =>
      useLiveMovementAnimations({ events, tokens, mapId: MAP_ID }),
    { initialProps: { events: initial } },
  );
}

const queued = () => {
  const { active, queue } = useAnimationQueue.getState();
  return [...active, ...queue];
};

describe('useLiveMovementAnimations', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReducedMotion.mockReturnValue(false);
    useAnimationQueue.getState().reset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not replay moves already in the log when the board mounts', () => {
    renderLive([moveEvent(1, 'ai-1')], [token('ai-1')]);
    expect(queued()).toEqual([]);
  });

  it('tweens a new opponent move along its declared path', () => {
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({ events: [moveEvent(1, 'ai-1')] });

    expect(queued()).toEqual([
      expect.objectContaining({
        id: 'movement-evt-1',
        mapId: MAP_ID,
        unitId: 'ai-1',
        kind: 'movement',
        mode: MovementType.Walk,
        finalFacing: Facing.South,
        eventSequence: 1,
        path: [
          { q: 0, r: 0 },
          { q: 1, r: 0 },
          { q: 2, r: 0 },
        ],
      }),
    ]);
  });

  it('never delays the player phase advance for an AI move', () => {
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({ events: [moveEvent(1, 'ai-1')] });
    expect(useAnimationQueue.getState().isActive).toBe(true);
    expect(hasPhaseHoldingAnimation(useAnimationQueue.getState())).toBe(false);

    // The player's own committed move still holds the advance, as before.
    useAnimationQueue.getState().enqueue({
      id: 'movement-own',
      mapId: MAP_ID,
      unitId: 'me',
      kind: 'movement',
      path: [
        { q: 5, r: 5 },
        { q: 5, r: 6 },
      ],
    });
    expect(hasPhaseHoldingAnimation(useAnimationQueue.getState())).toBe(true);
  });

  it('never queues a move the player commit already queued', () => {
    const { rerender } = renderLive(
      [],
      [token('me', { side: GameSide.Player })],
    );
    useAnimationQueue.getState().enqueue({
      id: 'movement-evt-1',
      mapId: MAP_ID,
      unitId: 'me',
      kind: 'movement',
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    });
    rerender({ events: [moveEvent(1, 'me')] });
    expect(queued().map((animation) => animation.id)).toEqual([
      'movement-evt-1',
    ]);
  });

  it('does not reveal a fogged unit by animating its path', () => {
    const { rerender } = renderLive(
      [],
      [
        token('ai-1', { fogStatus: 'hidden' }),
        token('ai-2', { fogStatus: 'lastKnown' }),
      ],
    );
    rerender({ events: [moveEvent(1, 'ai-1'), moveEvent(2, 'ai-2')] });
    expect(queued()).toEqual([]);
  });

  it('queues nothing under reduced motion', () => {
    mockReducedMotion.mockReturnValue(true);
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({ events: [moveEvent(1, 'ai-1')] });
    expect(queued()).toEqual([]);
  });

  it('falls back to a from/to glide when the event carries no path', () => {
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({
      events: [
        moveEvent(1, 'ai-1', {
          path: undefined,
          movementType: MovementType.Run,
        }),
      ],
    });
    expect(queued()[0]).toMatchObject({
      path: [
        { q: 0, r: 0 },
        { q: 2, r: 0 },
      ],
      mode: MovementType.Run,
    });
  });

  it('lets a long AI turn snap once the backlog is full', () => {
    const units = Array.from({ length: MAX_PENDING_LIVE_MOVES + 2 }, (_, i) =>
      token(`ai-${i}`),
    );
    const { rerender } = renderLive([], units);
    rerender({
      events: units.map((unit, i) => moveEvent(i + 1, unit.unitId)),
    });
    expect(queued()).toHaveLength(MAX_PENDING_LIVE_MOVES);
  });

  it('completes an animation no token ran, so the event hold cannot stall', () => {
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({ events: [moveEvent(1, 'ai-1')] });
    expect(useAnimationQueue.getState().isActive).toBe(true);

    act(() => {
      // Two walk segments of 300 ms, plus slack.
      jest.advanceTimersByTime(600 + LIVE_MOVE_WATCHDOG_SLACK_MS);
    });
    expect(useAnimationQueue.getState().isActive).toBe(false);
  });

  it('completes its pending animations when the board unmounts', () => {
    const { rerender, unmount } = renderLive([], [token('ai-1')]);
    rerender({ events: [moveEvent(1, 'ai-1')] });
    unmount();
    expect(useAnimationQueue.getState().isActive).toBe(false);
  });
});
