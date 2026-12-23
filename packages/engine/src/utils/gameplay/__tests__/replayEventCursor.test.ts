import { selectReplayEventsUpToSequence } from '../replayEventCursor';

interface StubEvent {
  readonly id: string;
  readonly sequence: number;
}

function makeStubEvents(sequences: readonly number[]): readonly StubEvent[] {
  return sequences.map((sequence) => ({ id: `evt-${sequence}`, sequence }));
}

describe('selectReplayEventsUpToSequence', () => {
  it('returns an empty array for null, undefined, or empty event logs', () => {
    expect(selectReplayEventsUpToSequence(null, 0)).toEqual([]);
    expect(selectReplayEventsUpToSequence(undefined, 10)).toEqual([]);
    expect(selectReplayEventsUpToSequence([], 5)).toEqual([]);
  });

  it('includes real sequence 0 when cursor is 0 and excludes future events', () => {
    const events = makeStubEvents([0, 1, 2]);
    expect(selectReplayEventsUpToSequence(events, 0)).toEqual([
      { id: 'evt-0', sequence: 0 },
    ]);
  });

  it('returns no events when cursor precedes the first sequence', () => {
    const events = makeStubEvents([5, 10, 20]);
    expect(selectReplayEventsUpToSequence(events, 0)).toEqual([]);
    expect(selectReplayEventsUpToSequence(events, 4)).toEqual([]);
  });

  it('handles sequence gaps accurately without confusing sequence with array index', () => {
    const events = makeStubEvents([0, 10, 25, 42]);
    expect(selectReplayEventsUpToSequence(events, 0).map((e) => e.id)).toEqual([
      'evt-0',
    ]);
    expect(selectReplayEventsUpToSequence(events, 9).map((e) => e.id)).toEqual([
      'evt-0',
    ]);
    expect(selectReplayEventsUpToSequence(events, 10).map((e) => e.id)).toEqual(
      ['evt-0', 'evt-10'],
    );
    expect(selectReplayEventsUpToSequence(events, 24).map((e) => e.id)).toEqual(
      ['evt-0', 'evt-10'],
    );
    expect(selectReplayEventsUpToSequence(events, 25).map((e) => e.id)).toEqual(
      ['evt-0', 'evt-10', 'evt-25'],
    );
    expect(
      selectReplayEventsUpToSequence(events, 100).map((e) => e.id),
    ).toEqual(['evt-0', 'evt-10', 'evt-25', 'evt-42']);
  });

  it('drops previously visible events when rewinding the cursor and does not mutate input', () => {
    const events = makeStubEvents([0, 4, 12]);
    const snapshot = [...events];

    const forward = selectReplayEventsUpToSequence(events, 12);
    expect(forward.map((e) => e.sequence)).toEqual([0, 4, 12]);

    const rewound = selectReplayEventsUpToSequence(events, 4);
    expect(rewound.map((e) => e.sequence)).toEqual([0, 4]);

    const rewoundToZero = selectReplayEventsUpToSequence(events, 0);
    expect(rewoundToZero.map((e) => e.sequence)).toEqual([0]);

    expect(events).toEqual(snapshot);
  });
});
