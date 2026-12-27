/** An active 1v1 of `pid_host` against a second player. Not a test file. */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { defaultSeats } from '@/types/multiplayer/Lobby';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';

type HostUnits = Pick<
  Parameters<typeof ServerMatchHost.create>[2],
  'playerUnits' | 'opponentUnits' | 'gameUnits'
>;

/** Opens the match on an in-memory store and waits for its opening to save. */
export async function openActiveDuel(
  matchId: string,
  guest: { readonly playerId: string; readonly displayName: string },
  turnLimit: number,
  units: HostUnits,
) {
  const store = new InMemoryMatchStore({ quiet: true });
  const now = new Date().toISOString();
  const host = { playerId: 'pid_host', displayName: 'Host' };
  const occupants: Record<string, typeof guest> = {
    'alpha-1': host,
    'bravo-1': guest,
  };
  await store.createMatch({
    matchId,
    hostPlayerId: host.playerId,
    playerIds: [host.playerId, guest.playerId],
    sideAssignments: [
      { playerId: host.playerId, side: 'player' },
      { playerId: guest.playerId, side: 'opponent' },
    ],
    status: 'active', // skip the launch step — start directly active
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      const occupant = occupants[seat.slotId];
      return occupant ? { ...seat, occupant, ready: true } : seat;
    }),
  });
  const matchHost = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit,
    random: new SeededRandom(1),
    grid: createMinimalGrid(4),
    ...units,
  });
  await matchHost.whenOpeningSaved();
  return { host: matchHost, store, matchId };
}
