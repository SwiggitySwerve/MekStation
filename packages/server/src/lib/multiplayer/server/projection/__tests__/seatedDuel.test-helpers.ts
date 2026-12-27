/** A real host for a 1v1 with both seats occupied. Not a test file. */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameUnit } from '@/types/gameplay';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { defaultSeats } from '@/types/multiplayer/Lobby';

export async function makeSeatedHost(options: {
  readonly matchId: string;
  readonly status: IMatchMeta['status'];
  readonly roomCode: string;
  readonly seed: number;
}): Promise<{
  host: ServerMatchHost;
  store: InMemoryMatchStore;
  matchId: string;
}> {
  const { matchId, status, roomCode, seed } = options;
  const store = new InMemoryMatchStore({ quiet: true });
  const now = '2026-08-21T23:00:00.000Z';
  await store.createMatch({
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_guest'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_guest', side: 'opponent' },
    ],
    status,
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1') {
        return {
          ...seat,
          occupant: { playerId: 'pid_host', displayName: 'Host' },
        };
      }
      if (seat.slotId === 'bravo-1') {
        return {
          ...seat,
          occupant: { playerId: 'pid_guest', displayName: 'Guest' },
        };
      }
      return seat;
    }),
    roomCode,
  });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(seed),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [] as readonly IGameUnit[],
  });
  await host.whenOpeningSaved();
  return { host, store, matchId };
}
