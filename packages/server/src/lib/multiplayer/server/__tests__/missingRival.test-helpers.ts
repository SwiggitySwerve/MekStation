import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import { defaultSeats } from '@/types/multiplayer/Lobby';

import type { ServerMatchHost } from '../ServerMatchHost';

/**
 * Seat a rival facing the host and lose their connection, so that the host's
 * `ForfeitMatch` is due. The drop queues ahead of any later order.
 */
export async function loseRival(
  store: IMatchStore,
  host: ServerMatchHost,
  matchId: string,
  hostPlayerId: string,
  rivalId = 'rival',
): Promise<void> {
  const meta = await store.getMatchMeta(matchId);
  await store.updateMatchMeta(matchId, {
    playerIds: Array.from(new Set([...meta.playerIds, rivalId])),
    sideAssignments: [
      { playerId: hostPlayerId, side: 'player' },
      { playerId: rivalId, side: 'opponent' },
    ],
    seats: defaultSeats('1v1').map((seat) => {
      const playerId = seat.slotId === 'alpha-1' ? hostPlayerId : rivalId;
      return { ...seat, occupant: { playerId, displayName: playerId } };
    }),
  });
  const socket = { send() {}, close() {}, readyState: 1 };
  host.attachSocket(socket, rivalId);
  host.detachSocket(socket);
}
