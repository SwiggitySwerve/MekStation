/**
 * The immutable match authority baseline (leaf task 1.3; design D4).
 *
 * The digest covers the identity of each retained event, and an event
 * with no sequence is refused.
 */

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { digestRetainedMatchHistory } from '../matchAuthorityBaseline';

function event(sequence: number, type = 'UnitMoved'): IGameEvent {
  return { sequence, type } as unknown as IGameEvent;
}

describe('digestRetainedMatchHistory', () => {
  it('refuses an event that cannot be placed in the stream', () => {
    // Treating a missing sequence as 0 would silently claim the event is
    // the first one, which is how a baseline ends up describing a
    // history nobody has.
    expect(() =>
      digestRetainedMatchHistory([
        { type: 'UnitMoved' } as unknown as IGameEvent,
      ]),
    ).toThrow(/no integer sequence/);
  });

  it('agrees for the same retained facts', () => {
    expect(digestRetainedMatchHistory([event(0), event(1)])).toBe(
      digestRetainedMatchHistory([event(0), event(1)]),
    );
  });

  it('differs when the history differs', () => {
    // Both length and content: a digest that ignored either would let a
    // truncated or altered log pass as the imported one.
    const base = digestRetainedMatchHistory([event(0), event(1)]);
    expect(digestRetainedMatchHistory([event(0)])).not.toBe(base);
    expect(
      digestRetainedMatchHistory([event(0), event(1, 'UnitFell')]),
    ).not.toBe(base);
  });
});
