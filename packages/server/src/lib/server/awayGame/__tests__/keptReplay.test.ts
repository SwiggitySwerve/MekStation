/** @jest-environment node */
import {
  publishPvPReplay,
  publishServerReplay,
} from '@/lib/replay-library/publishServerReplay';
import { GamePhase, GameSide } from '@/types/gameplay';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { logger } from '@/utils/logger';

import { saveKeptReplay } from '../keptReplay';

jest.mock('@/lib/replay-library/publishServerReplay', () => ({
  publishPvPReplay: jest.fn(async () => true),
  publishServerReplay: jest.fn(async () => true),
}));
jest.mock('@/utils/gameplay/gameState', () => ({
  deriveState: () => ({ result: { winner: 'player' } }),
}));

const ended = createGameEndedEvent(
  'm1',
  0,
  2,
  GamePhase.Movement,
  GameSide.Player,
  'concede',
);
const between = [
  { playerId: 'a', displayName: 'Dana', side: 'player' },
  { playerId: 'b', displayName: 'Robin', side: 'opponent' },
  { playerId: 'c', side: 'opponent' },
];
const store = (kind: string, events: unknown[], players: unknown[] = between) =>
  ({
    checkMatchRecord: () => ({
      kind,
      header: { players },
    }),
    getEvents: async () => events,
  }) as unknown as Parameters<typeof saveKeptReplay>[0];

beforeEach(() => jest.clearAllMocks());

it('files a battle between named players under their names', async () => {
  await expect(saveKeptReplay(store('intact', [ended]), 'm1')).resolves.toBe(
    true,
  );
  expect(publishPvPReplay).toHaveBeenCalledWith([ended], expect.anything(), {
    playerName: 'Dana',
    opponentName: 'Robin',
  });
  expect(publishServerReplay).not.toHaveBeenCalled();
});

it('names the winner when there are more than two sides', async () => {
  const third = { playerId: 'd', displayName: 'Sam', side: 'side-3' };
  await saveKeptReplay(store('intact', [ended], [...between, third]), 'm1');
  expect(publishPvPReplay).toHaveBeenCalledWith([ended], expect.anything(), {
    playerName: 'Dana',
    opponentName: 'Robin vs Sam',
    winnerName: 'Dana',
  });
});

it('files a mission against the computer under its title', async () => {
  await expect(
    saveKeptReplay(store('intact', [ended], between.slice(0, 1)), 'm1'),
  ).resolves.toBe(true);
  expect(publishServerReplay).toHaveBeenCalledWith(
    [ended],
    expect.anything(),
    expect.objectContaining({
      encounterName: "Battle on a Friend's Computer",
      playerForceSummary: 'Dana',
    }),
  );
  expect(publishPvPReplay).not.toHaveBeenCalled();
});

it('saves nothing damaged or unfinished, and never throws', async () => {
  for (const [kind, events] of [
    ['broken', [ended]],
    ['intact', []],
  ] as const)
    await expect(saveKeptReplay(store(kind, [...events]), 'm1')).resolves.toBe(
      false,
    );
  expect(publishPvPReplay).not.toHaveBeenCalled();
  jest.spyOn(logger, 'error').mockImplementation(() => {});
  jest.mocked(publishPvPReplay).mockRejectedValueOnce(new Error('disk'));
  await expect(saveKeptReplay(store('intact', [ended]), 'm1')).resolves.toBe(
    false,
  );
  jest.mocked(publishPvPReplay).mockResolvedValueOnce(false);
  await expect(saveKeptReplay(store('intact', [ended]), 'm1')).resolves.toBe(
    false,
  );
});
