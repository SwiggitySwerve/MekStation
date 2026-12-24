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

function renderLive(
  initial: readonly IGameEvent[],
  tokens: readonly IUnitToken[],
) {
  const view = renderHook(
    (props: {
      events: readonly IGameEvent[];
      tokens: readonly IUnitToken[];
      mapId: string;
    }) => useLiveMovementAnimations(props),
    { initialProps: { events: initial, tokens, mapId: MAP_ID } },
  );
  return {
    ...view,
    rerender: (next: {
      events: readonly IGameEvent[];
      tokens?: readonly IUnitToken[];
      mapId?: string;
    }) =>
      view.rerender({
        events: next.events,
        tokens: next.tokens ?? tokens,
        mapId: next.mapId ?? MAP_ID,
      }),
  };
}

function laneMove(sequence: number, unitId: string, lane: number) {
  return moveEvent(sequence, unitId, {
    from: { q: 0, r: lane },
    to: { q: 2, r: lane },
    path: [
      { q: 0, r: lane },
      { q: 1, r: lane },
      { q: 2, r: lane },
    ],
  });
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
      events: units.map((unit, i) => laneMove(i + 1, unit.unitId, i * 2)),
    });
    expect(queued()).toHaveLength(MAX_PENDING_LIVE_MOVES);
  });

  it('does not draw the hidden origin of a unit that comes out of fog', () => {
    const { rerender } = renderLive(
      [],
      [token('ai-1', { fogStatus: 'lastKnown' })],
    );
    rerender({ events: [moveEvent(1, 'ai-1')], tokens: [token('ai-1')] });
    expect(queued()).toEqual([]);
  });

  it('does not draw the route of a unit that goes into fog', () => {
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({
      events: [moveEvent(1, 'ai-1')],
      tokens: [token('ai-1', { fogStatus: 'lastKnown' })],
    });
    expect(queued()).toEqual([]);
  });

  it('tweens a unit seen before and after the move', () => {
    const { rerender } = renderLive(
      [],
      [token('ai-1', { fogStatus: 'visible' })],
    );
    rerender({
      events: [moveEvent(1, 'ai-1')],
      tokens: [token('ai-1', { fogStatus: 'visible' })],
    });
    expect(queued().map((animation) => animation.id)).toEqual([
      'movement-evt-1',
    ]);
  });

  it('snaps instead of queueing, so a token is never drawn at its destination while it waits', () => {
    const { rerender } = renderLive([], [token('ai-1'), token('ai-2')]);
    useAnimationQueue.getState().enqueue({
      id: 'movement-own',
      mapId: MAP_ID,
      unitId: 'me',
      kind: 'movement',
      path: [
        { q: 1, r: 0 },
        { q: 1, r: 1 },
      ],
    });
    // ai-1 crosses the running move's hexes; ai-2 is clear of them.
    rerender({ events: [moveEvent(1, 'ai-1'), laneMove(2, 'ai-2', 4)] });

    const { active, queue } = useAnimationQueue.getState();
    expect(queue).toEqual([]);
    expect(active.map((animation) => animation.id)).toEqual([
      'movement-own',
      'movement-evt-2',
    ]);
  });

  it('gives way to the player commit, so the phase waits only for the commit', () => {
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({ events: [moveEvent(1, 'ai-1')] });

    useAnimationQueue.getState().enqueue({
      id: 'movement-own',
      mapId: MAP_ID,
      unitId: 'me',
      kind: 'movement',
      path: [
        { q: 2, r: 0 },
        { q: 3, r: 0 },
      ],
    });

    const { active, queue } = useAnimationQueue.getState();
    expect(queue).toEqual([]);
    expect(active.map((animation) => animation.id)).toEqual(['movement-own']);
    useAnimationQueue.getState().complete('movement-own');
    expect(useAnimationQueue.getState().isActive).toBe(false);
  });

  it('drops the old session tweens and replays nothing when the session changes mid-tween', () => {
    const { rerender } = renderLive([], [token('ai-1')]);
    rerender({ events: [moveEvent(1, 'ai-1')] });
    expect(useAnimationQueue.getState().isActive).toBe(true);

    rerender({ events: [moveEvent(7, 'ai-1')], mapId: 'session-2' });

    expect(useAnimationQueue.getState().isActive).toBe(false);
    expect(hasPhaseHoldingAnimation(useAnimationQueue.getState())).toBe(false);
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

describe('a move that stopped on the way', () => {
  const stopped = {
    id: 'evt-2',
    sequence: 2,
    type: GameEventType.MovementInterrupted,
    payload: {
      unitId: 'bot',
      cause: 'fall',
      at: { q: 1, r: 0 },
      facing: Facing.South,
      hexesMoved: 1,
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    },
  } as unknown as IGameEvent;

  const routes = () => {
    const queue = useAnimationQueue.getState();
    return [...queue.active, ...queue.queue].map((entry) =>
      entry.kind === 'movement' ? entry.path : [],
    );
  };

  beforeEach(() => {
    mockReducedMotion.mockReturnValue(false);
    useAnimationQueue.getState().reset();
  });

  it.each([
    ['with its declaration', false],
    ['after its declaration, as a hosted match sends it', true],
  ])('tweens only as far as the unit got when told %s', (_label, apart) => {
    const view = renderLive([], [token('bot')]);
    const declared = moveEvent(1, 'bot');
    if (apart) act(() => view.rerender({ events: [declared] }));
    act(() => view.rerender({ events: [declared, stopped] }));

    expect(routes()).toEqual([
      [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    ]);
    view.unmount();
  });
});
