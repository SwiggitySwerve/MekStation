/** The streams of a fogged match when the served history changes. */
import type { IGameEvent } from '@/types/gameplay';

import {
  fogBattle,
  GRID,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { GameSide } from '@/types/gameplay';

import { FogFrames } from '../fogFrames';

const streams = (read: () => readonly IGameEvent[]) =>
  new FogFrames({
    matchId: 'battle',
    grid: () => GRID,
    read: async (from) => read().filter(({ sequence }) => sequence >= from),
  });

it('tells nothing of a history that was taken back', async () => {
  let served = fogBattle().slice(0, 40);
  const frames = streams(() => served);
  const before = await frames.since(GameSide.Player, 0);

  served = served.slice(0, 20);
  frames.reset();
  const after = await frames.since(GameSide.Player, 0);

  expect(after).toEqual(before.filter(({ sequence }) => sequence < 20));
  expect(after.length).toBeLessThan(before.length);
});

it('logs each event once when two viewers ask at the same time', async () => {
  const served = fogBattle().slice(0, 40);
  const frames = streams(() => served);
  const [one, two] = await Promise.all([
    frames.since(GameSide.Player, 0),
    frames.since(GameSide.Player, 0),
  ]);
  expect(two).toEqual(one);
  expect(new Set(one!.map(({ id }) => id)).size).toBe(one!.length);
});
