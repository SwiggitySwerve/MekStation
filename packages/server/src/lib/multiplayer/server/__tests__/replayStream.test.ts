import { streamReplay } from '@/lib/multiplayer/server/reconnection/replayStream';
import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_CHUNK_SIZE } from '@/types/multiplayer/Protocol';

function fakeEvent(seq: number): IGameEvent {
  // We only need the `sequence` field for these tests; the rest can
  // be a permissive cast since the helper treats events as opaque.
  return {
    sequence: seq,
    type: GameEventType.GameStarted,
    timestamp: 0,
    payload: {},
  } as unknown as IGameEvent;
}

describe('streamReplay', () => {
  it('emits start, one chunk, and end with toSeq=fromSeq for an empty list', () => {
    const frames = streamReplay('match-x', [], 0);
    expect(frames.start.kind).toBe('ReplayStart');
    expect(frames.chunks.length).toBe(1);
    expect(frames.chunks[0]).toMatchObject({ kind: 'ReplayChunk', events: [] });
    expect(frames.end).toMatchObject({ kind: 'ReplayEnd', toSeq: 0 });
  });

  it('packs all events into a single chunk when below the chunk size', () => {
    const events = [fakeEvent(1), fakeEvent(2), fakeEvent(3)];
    const frames = streamReplay('match-x', events, 1, 50);
    expect(frames.chunks.length).toBe(1);
    expect(frames.chunks[0]).toMatchObject({
      kind: 'ReplayChunk',
      events,
    });
    expect(frames.start).toMatchObject({
      kind: 'ReplayStart',
      totalEvents: 3,
      fromSeq: 1,
    });
    expect(frames.end).toMatchObject({ kind: 'ReplayEnd', toSeq: 3 });
  });

  it('paginates events into multiple chunks of the specified size', () => {
    const events = Array.from({ length: 5 }, (_, i) => fakeEvent(i + 10));
    const frames = streamReplay('match-x', events, 0, 2);
    expect(frames.chunks.length).toBe(3); // 2 + 2 + 1
    const sizes = frames.chunks.map((c) =>
      c.kind === 'ReplayChunk' ? c.events.length : -1,
    );
    expect(sizes).toEqual([2, 2, 1]);
    // toSeq is the last event sequence
    expect(frames.end).toMatchObject({ kind: 'ReplayEnd', toSeq: 14 });
  });

  it('uses the protocol default of 64 events per replay chunk', () => {
    const events = Array.from({ length: REPLAY_CHUNK_SIZE + 1 }, (_, i) =>
      fakeEvent(i + 1),
    );
    const frames = streamReplay('match-x', events, 0);
    const sizes = frames.chunks.map((chunk) =>
      chunk.kind === 'ReplayChunk' ? chunk.events.length : -1,
    );

    expect(REPLAY_CHUNK_SIZE).toBe(64);
    expect(sizes).toEqual([64, 1]);
  });

  it('preserves event ordering across chunks', () => {
    const events = Array.from({ length: 7 }, (_, i) => fakeEvent(i + 1));
    const frames = streamReplay('match-x', events, 0, 3);
    const flat = frames.chunks.flatMap((chunk) =>
      chunk.kind === 'ReplayChunk'
        ? chunk.events.map((e) => (e as IGameEvent).sequence)
        : [],
    );
    expect(flat).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('stamps every envelope with the matchId', () => {
    const frames = streamReplay('match-y', [fakeEvent(1)], 0);
    expect(frames.start.matchId).toBe('match-y');
    expect(frames.end.matchId).toBe('match-y');
    expect(frames.chunks[0].matchId).toBe('match-y');
  });
});
