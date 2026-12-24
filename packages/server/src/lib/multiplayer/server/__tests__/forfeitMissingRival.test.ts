/**
 * `ForfeitMatch` between players: the missing side loses. A host must not
 * be able to end a match so that a rival who is there loses it.
 */

import type { MatchStatus } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameUnit } from '@/types/gameplay/GameSessionInterfaces';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  nowIso,
  type IIntent,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

const MATCH_ID = 'match-forfeit';
const PLAYERS = {
  'alpha-1': 'pid_host',
  'bravo-1': 'pid_rival',
  'bravo-2': 'pid_mate',
} as const;

function makeSocket(): IMatchSocket {
  return { send() {}, close() {}, readyState: 1 };
}

async function open(status: MatchStatus) {
  const store = new InMemoryMatchStore({ quiet: true });
  const now = nowIso();
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'pid_host',
    playerIds: Object.values(PLAYERS),
    sideAssignments: Object.values(PLAYERS).map((playerId) => ({
      playerId,
      side: playerId === 'pid_host' ? 'player' : 'opponent',
    })),
    status,
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '2v2',
    seats: defaultSeats('2v2').map((seat) => {
      const playerId = PLAYERS[seat.slotId as keyof typeof PLAYERS];
      return playerId
        ? {
            ...seat,
            occupant: { playerId, displayName: playerId },
            ready: true,
          }
        : seat;
    }),
  });
  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(1),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [] as readonly IGameUnit[],
  });
  await host.whenOpeningSaved();
  const sockets = Object.fromEntries(
    Object.values(PLAYERS).map((playerId) => {
      const socket = makeSocket();
      host.attachSocket(socket, playerId);
      return [playerId, socket];
    }),
  );
  const drop = async (playerId: string) => {
    host.detachSocket(sockets[playerId]!);
    for (let tick = 0; tick < 32; tick++) await Promise.resolve();
  };
  const forfeit = () =>
    host.handleIntent({
      kind: 'Intent',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'ForfeitMatch' },
    } satisfies IIntent);
  const ending = async () =>
    (await store.getEvents(MATCH_ID)).find(
      (event) => event.type === GameEventType.GameEnded,
    );
  return { host, store, drop, forfeit, ending };
}

function refused(frames: readonly IServerMessage[]): boolean {
  return (
    frames.length === 1 &&
    frames[0]!.kind === 'Error' &&
    frames[0]!.code === 'INVALID_INTENT'
  );
}

describe('ForfeitMatch between players', () => {
  afterEach(() => jest.restoreAllMocks());

  it('is refused while every rival is there', async () => {
    const match = await open('active');
    const warn = jest.spyOn(logger, 'warn');
    expect(refused(await match.forfeit())).toBe(true);
    expect(warn).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        diagnostic: 'forfeit-needs-the-rival-side-missing',
      }),
    );
    expect(await match.ending()).toBeUndefined();
    await match.host.closeMatch();
  });

  it('does not let a present rival lose for an absent teammate', async () => {
    const match = await open('active');
    await match.drop('pid_mate');
    expect(refused(await match.forfeit())).toBe(true);
    expect(await match.ending()).toBeUndefined();
    // The refusal leaves the absent player's reconnect time running.
    expect(match.host.getPendingPeersForTests()).toEqual([
      { playerId: 'pid_mate', slotId: 'bravo-2' },
    ]);
    expect(match.host.isPausedForReconnect()).toBe(true);
    await match.host.closeMatch();
  });

  it('makes the rival side lose when all of it is missing', async () => {
    const match = await open('active');
    await match.drop('pid_rival');
    await match.drop('pid_mate');
    expect((await match.forfeit()).some(({ kind }) => kind === 'Error')).toBe(
      false,
    );
    expect((await match.ending())?.payload).toMatchObject({
      winner: 'player',
    });
  });

  it('is refused in the lobby, where nobody is waited for', async () => {
    const match = await open('lobby');
    await match.drop('pid_rival');
    await match.drop('pid_mate');
    expect(refused(await match.forfeit())).toBe(true);
    expect(await match.ending()).toBeUndefined();
    expect((await match.store.getMatchMeta(MATCH_ID)).status).toBe('lobby');
    await match.host.closeMatch();
  });
});
