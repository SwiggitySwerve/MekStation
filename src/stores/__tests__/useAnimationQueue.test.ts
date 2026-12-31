import type { IHexCoordinate } from '@/types/gameplay';

import { useAnimationQueue } from '@/stores/useAnimationQueue';

function movement(
  id: string,
  unitId: string,
  path: readonly IHexCoordinate[],
  mapId = 'map-1',
) {
  return {
    id,
    mapId,
    unitId,
    kind: 'movement' as const,
    path,
  };
}

describe('useAnimationQueue', () => {
  beforeEach(() => {
    useAnimationQueue.getState().reset();
  });

  afterEach(() => {
    useAnimationQueue.getState().reset();
  });

  it('runs conflicting same-map animations in FIFO order', () => {
    useAnimationQueue
      .getState()
      .enqueue(movement('move-a', 'unit-a', [{ q: 0, r: 0 }]));
    useAnimationQueue
      .getState()
      .enqueue(movement('move-b', 'unit-b', [{ q: 0, r: 0 }]));

    expect(useAnimationQueue.getState().active.map((item) => item.id)).toEqual([
      'move-a',
    ]);
    expect(useAnimationQueue.getState().queue.map((item) => item.id)).toEqual([
      'move-b',
    ]);
    expect(useAnimationQueue.getState().isActive).toBe(true);

    useAnimationQueue.getState().complete('move-a');

    expect(useAnimationQueue.getState().active.map((item) => item.id)).toEqual([
      'move-b',
    ]);
    expect(useAnimationQueue.getState().queue).toHaveLength(0);
  });

  it('allows concurrent per-unit animations when paths do not overlap', () => {
    useAnimationQueue
      .getState()
      .enqueue(movement('move-a', 'unit-a', [{ q: 0, r: 0 }]));
    useAnimationQueue
      .getState()
      .enqueue(movement('move-b', 'unit-b', [{ q: 4, r: -2 }]));

    expect(useAnimationQueue.getState().active.map((item) => item.id)).toEqual([
      'move-a',
      'move-b',
    ]);
    expect(useAnimationQueue.getState().queue).toHaveLength(0);
  });

  it('does not run two animations for the same unit concurrently', () => {
    useAnimationQueue
      .getState()
      .enqueue(movement('move-a', 'unit-a', [{ q: 0, r: 0 }]));
    useAnimationQueue
      .getState()
      .enqueue(movement('move-b', 'unit-a', [{ q: 4, r: -2 }]));

    expect(useAnimationQueue.getState().active.map((item) => item.id)).toEqual([
      'move-a',
    ]);
    expect(useAnimationQueue.getState().queue.map((item) => item.id)).toEqual([
      'move-b',
    ]);
  });

  it('fires subscribed completion callbacks', () => {
    const storeComplete = jest.fn();
    const unsubscribe = useAnimationQueue.getState().onComplete(storeComplete);

    useAnimationQueue
      .getState()
      .enqueue(movement('move-a', 'unit-a', [{ q: 0, r: 0 }]));
    useAnimationQueue.getState().complete('move-a');
    unsubscribe();

    expect(storeComplete).toHaveBeenCalledTimes(1);
    expect(storeComplete).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'move-a' }),
    );
    expect(useAnimationQueue.getState().isActive).toBe(false);
  });

  it('notifies reset subscribers without completing abandoned animations', () => {
    const completed = jest.fn();
    const reset = jest.fn(() => {
      expect(useAnimationQueue.getState().isActive).toBe(false);
    });
    useAnimationQueue
      .getState()
      .enqueue(movement('abandoned', 'unit-a', [{ q: 0, r: 0 }]));
    useAnimationQueue.getState().onComplete(completed);
    useAnimationQueue.getState().onReset(reset);

    useAnimationQueue.getState().reset();
    useAnimationQueue.getState().complete('abandoned');
    useAnimationQueue.getState().reset();

    expect(reset).toHaveBeenCalledTimes(1);
    expect(completed).not.toHaveBeenCalled();
    expect(useAnimationQueue.getState().active).toEqual([]);
    expect(useAnimationQueue.getState().queue).toEqual([]);
  });

  it('allows cancelling a pending reset subscription', () => {
    const reset = jest.fn();
    const unsubscribe = useAnimationQueue.getState().onReset(reset);

    unsubscribe();
    useAnimationQueue.getState().reset();

    expect(reset).not.toHaveBeenCalled();
  });

  it.each<[string, readonly string[]]>([
    ['an empty queue', []],
    ['moves that run and wait', ['a0', 'a1', 'b4']],
    ['cosmetic tweens that run and wait', ['~a0', '~b0', '~c4', 'd9', '~d8']],
  ])('adds many at once as one by one, onto %s', (_before, before) => {
    // A name is the unit and its hex; ~ marks a cosmetic tween.
    const named = (name: string, index: number) => {
      const [unit, q] = name.replace('~', '');
      return movement(`${name}-${index}`, unit, [{ q: Number(q), r: 0 }]);
    };
    const added = ['e6', 'b0', 'c5', 'e7', 'd1', 'f4', 'a2'].map(
      (name, index) => ({
        ...named(name, index + 10),
        mapId: name === 'f4' ? 'map-2' : 'map-1',
      }),
    );
    const after = (add: () => void) => {
      const { reset, enqueue } = useAnimationQueue.getState();
      reset();
      before.forEach((name, index) =>
        enqueue({
          ...named(name, index),
          holdsPhaseAdvance: !name.startsWith('~'),
        }),
      );
      const told = jest.fn();
      const stop = useAnimationQueue.subscribe(told);
      add();
      stop();
      const { active, queue, isActive } = useAnimationQueue.getState();
      return {
        lists: { active, queue, isActive },
        told: told.mock.calls.length,
      };
    };

    const single = after(() =>
      added.forEach((move) => useAnimationQueue.getState().enqueue(move)),
    );
    const together = after(() =>
      useAnimationQueue.getState().enqueueAll(added),
    );

    expect(together.lists).toEqual(single.lists);
    expect(single.told).toBe(added.length);
    expect(together.told).toBe(1);
  });
});
