import type { IGameEvent } from '@/types/gameplay';

import { loadReplayEvents } from '../loadReplayEvents';

const MISSION = `coop-${'a'.repeat(64)}`;
const events = [
  { id: 'e-1', type: 'turn_started', sequence: 1, turn: 1, payload: {} },
] as unknown as readonly IGameEvent[];
const requested: string[] = [];

/** A server holding `events` under one path only. */
function serve(path: string, body: object): void {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    requested.push(String(input).split('?')[0]);
    const found = requested.at(-1) === path;
    return {
      ok: found,
      status: found ? 200 : 404,
      json: async () => body,
    } as Response;
  });
}

beforeEach(() => {
  requested.length = 0;
});

it('reads a hosted co-op mission from the Replay Library', async () => {
  serve(`/api/replay-library/encounter/${MISSION}`, { events });
  expect(await loadReplayEvents(MISSION)).toEqual(events);
  expect(requested).toHaveLength(1);
});

it('reads a battle fought in this browser from its match log', async () => {
  serve('/api/matches/battle-1', { log: events });
  expect(await loadReplayEvents('battle-1')).toEqual(events);
});

it('finds no replay of a mission that is still being fought', async () => {
  serve('/nowhere', {});
  expect(await loadReplayEvents(MISSION)).toBeNull();
});
