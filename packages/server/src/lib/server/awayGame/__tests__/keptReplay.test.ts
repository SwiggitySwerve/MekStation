/** @jest-environment node */
import { publishServerReplay } from '@/lib/replay-library/publishServerReplay';
import { GamePhase, GameSide } from '@/types/gameplay';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { logger } from '@/utils/logger';

import { saveKeptReplay } from '../keptReplay';

jest.mock('@/lib/replay-library/publishServerReplay', () => ({
  publishServerReplay: jest.fn(async () => undefined),
}));
jest.mock('@/utils/gameplay/gameState', () => ({ deriveState: () => ({}) }));

const ended = createGameEndedEvent(
  'm1',
  0,
  2,
  GamePhase.Movement,
  GameSide.Player,
  'concede',
);
const store = (kind: string, events: unknown[]) =>
  ({
    checkMatchRecord: () => ({
      kind,
      header: {
        players: [
          { playerId: 'a', displayName: 'Dana', side: 'player' },
          { playerId: 'b', displayName: 'Robin', side: 'opponent' },
          { playerId: 'c', side: 'opponent' },
        ],
      },
    }),
    getEvents: async () => events,
  }) as unknown as Parameters<typeof saveKeptReplay>[0];

beforeEach(() => jest.mocked(publishServerReplay).mockClear());

it('names both sides after the players', async () => {
  await saveKeptReplay(store('intact', [ended]), 'm1');
  expect(publishServerReplay).toHaveBeenCalledWith(
    [ended],
    expect.anything(),
    expect.objectContaining({
      playerForceSummary: 'Dana',
      opponentSummary: 'Robin',
    }),
  );
});

it('saves nothing damaged or unfinished, and never throws', async () => {
  await saveKeptReplay(store('broken', [ended]), 'm1');
  await saveKeptReplay(store('intact', []), 'm1');
  expect(publishServerReplay).not.toHaveBeenCalled();
  jest.spyOn(logger, 'error').mockImplementation(() => {});
  jest.mocked(publishServerReplay).mockRejectedValueOnce(new Error('disk'));
  await expect(
    saveKeptReplay(store('intact', [ended]), 'm1'),
  ).resolves.toBeUndefined();
});
