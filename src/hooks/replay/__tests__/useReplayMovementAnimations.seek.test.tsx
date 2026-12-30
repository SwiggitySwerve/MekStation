/**
 * A seek passes many moves at once. They join the queue in one update: each
 * update copies the waiting list, so one per step grows with its square.
 */
import { Facing, type IGameEvent, type IMovementStep } from '@/types/gameplay';

import {
  cleanupReplayAnimationTest,
  Harness,
  makeLegacyMovementEvent,
  makeMovementEvent,
  render,
  resetReplayAnimationTest,
  useAnimationQueue,
} from './useReplayMovementAnimations.test-helpers';

beforeEach(resetReplayAnimationTest);
afterEach(cleanupReplayAnimationTest);

const UNITS = ['player-1', 'player-2', 'opponent-1'];

/**
 * Three units on rows of their own walk a hex, turn after turn. They start
 * together, until the last unit also turns in place and has to wait for itself.
 */
function walks(turns: number): readonly IGameEvent[] {
  return Array.from({ length: turns * UNITS.length }, (_, index) => {
    const turn = Math.floor(index / UNITS.length) + 1;
    const r = (index % UNITS.length) * 3;
    const at = { q: turn, r };
    const unitId = UNITS[index % UNITS.length];
    const steps: readonly IMovementStep[] = [
      {
        kind: 'forward',
        index: 0,
        direction: 'forward',
        from: { q: turn - 1, r },
        to: at,
        mpCost: 1,
        terrainEntered: 'clear',
        elevationDelta: 0,
      },
      ...(unitId === UNITS[2]
        ? [
            {
              kind: 'turn' as const,
              index: 1,
              at,
              fromFacing: Facing.North,
              toFacing: Facing.Northeast,
              mpCost: 1,
            },
          ]
        : []),
    ];
    return { ...makeMovementEvent(index + 1, unitId, steps), turn };
  });
}

const listed = () => {
  const { active, queue, isActive } = useAnimationQueue.getState();
  return { active, queue, isActive };
};

/** The queue after the cursor has gone through these places. */
function queueAfter(
  events: readonly IGameEvent[],
  cursors: readonly number[],
): ReturnType<typeof listed> {
  resetReplayAnimationTest();
  const view = render(<Harness events={events} currentSequence={0} />);
  for (const cursor of cursors)
    view.rerender(<Harness events={events} currentSequence={cursor} />);
  const after = listed();
  view.unmount();
  return after;
}

it('adds all the moves a seek passes in one queue update', () => {
  const events = walks(20);
  const { rerender } = render(<Harness events={events} currentSequence={0} />);
  const told = jest.fn();
  const stop = useAnimationQueue.subscribe(told);

  rerender(<Harness events={events} currentSequence={events.length} />);

  stop();
  const { active, queue } = listed();
  // Of each turn: three walks and the last unit's turn in place.
  expect(active.length + queue.length).toBe(20 * 4);
  expect(told).toHaveBeenCalledTimes(1);
});

it('queues a seek as the same moves passed one event at a time', () => {
  const events = [
    ...walks(6),
    makeLegacyMovementEvent(19, 'player-1', { q: 6, r: 0 }, { q: 9, r: 0 }),
  ];
  const stepped = queueAfter(
    events,
    events.map(({ sequence }) => sequence),
  );

  expect(stepped.queue.length).toBeGreaterThan(0);
  expect(stepped.active.length).toBeGreaterThan(1);
  expect(queueAfter(events, [events.length])).toEqual(stepped);
  // From where the cursor stands, behind the moves that already wait.
  expect(queueAfter(events, [7, events.length])).toEqual(stepped);
});
