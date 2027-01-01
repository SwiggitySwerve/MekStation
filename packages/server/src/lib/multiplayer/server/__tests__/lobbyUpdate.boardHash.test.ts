/** What the lobby says of a board: that there is one, never its hexes. */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { LobbyUpdatedSchema } from '@/types/multiplayer/Protocol';
import { savedValley } from '@/utils/gameplay/battlefield/__tests__/savedValley';
import * as origins from '@/utils/gameplay/battlefield/origin';

import { lobbyUpdate } from '../lobbyUpdate';

jest.mock('@/utils/gameplay/battlefield/origin', () => {
  const actual = jest.requireActual<object>(
    '@/utils/gameplay/battlefield/origin',
  );
  return {
    ...actual,
    hashHexes: jest.fn(actual['hashHexes' as never] as () => string),
  };
});
const hashHexes = jest.mocked(origins.hashHexes);

const first = savedValley(1, 8).board;
const second = savedValley(2, 8).board;

/** The lobby as the durable store gives it: parsed anew each time. */
function update(config: object, matchId = 'match-1', turn = 0) {
  const meta = JSON.parse(
    JSON.stringify({
      matchId,
      hostPlayerId: 'pid_host',
      playerIds: ['pid_host'],
      sideAssignments: [],
      status: 'lobby',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: `2027-01-01T00:00:0${turn}.000Z`,
      config: { mapRadius: 8, turnLimit: 20, ...config },
      seats: [],
    }),
  ) as IMatchMeta;
  return lobbyUpdate(
    meta,
    { currentState: { units: {} }, units: [] } as unknown as IGameSession,
    {
      isConnected: () => true,
      isReconnecting: () => false,
      asked: { players: () => [] },
      answered: { players: () => [] },
    } as unknown as Parameters<typeof lobbyUpdate>[2],
    new Map(),
  );
}

beforeEach(() => hashHexes.mockClear());

it('names the board by its hash, worked out once for each board', () => {
  const sent = [0, 1, 2].map((turn) => update({ board: first }, 'm', turn));
  expect(hashHexes).toHaveBeenCalledTimes(1);
  for (const { match } of sent) {
    expect(match?.boardHash).toMatch(/^[0-9a-f]{8}$/);
    expect(match?.boardHash).toBe(sent[0]!.match?.boardHash);
  }
  expect(JSON.stringify(sent)).not.toContain('"hexes"');
  // Another board of the same match has another name.
  expect(update({ board: second }, 'm').match?.boardHash).not.toBe(
    sent[0]!.match?.boardHash,
  );
});

it('says nothing of a board where there is none', () => {
  expect(update({ terrain: 'rough' }).match).not.toHaveProperty('boardHash');
  expect(hashHexes).not.toHaveBeenCalled();
});

it('is read by a client from before the field, and the reverse', () => {
  const frame = update({ board: first });
  const older = LobbyUpdatedSchema.extend({
    match: LobbyUpdatedSchema.shape.match.unwrap().omit({ boardHash: true }),
  });
  const read = older.parse(JSON.parse(JSON.stringify(frame)));
  expect(read.match).not.toHaveProperty('boardHash');
  expect(read.match?.mapRadius).toBe(8);
  const { boardHash: _new, ...match } = frame.match!;
  expect(LobbyUpdatedSchema.parse({ ...frame, match }).match).toEqual(match);
});
