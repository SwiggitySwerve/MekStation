import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { defaultSeats } from '@/types/multiplayer/Lobby';

import type { IHolder } from './holders.test-helpers';

import { mockReqRes } from './nextApiMocks';

/**
 * An active 1v1 match on a radius-4 map, both seats ready: `host` holds alpha
 * on side `player`, `guest` holds bravo on side `opponent`.
 */
export function activeMatchMeta(
  matchId: string,
  host: IHolder,
  guest: IHolder,
  at: string,
  guestName = 'Player',
): IMatchMeta {
  return {
    matchId,
    hostPlayerId: host.playerId,
    playerIds: [host.playerId, guest.playerId],
    sideAssignments: [
      { playerId: host.playerId, side: 'player' },
      { playerId: guest.playerId, side: 'opponent' },
    ],
    status: 'active',
    createdAt: at,
    updatedAt: at,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => ({
      ...seat,
      occupant:
        seat.slotId === 'alpha-1'
          ? { playerId: host.playerId, displayName: 'Host' }
          : { playerId: guest.playerId, displayName: guestName },
      ready: true,
    })),
  };
}

/** A JSON object: not null and not an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A GET (or `method`) of `query` with no body and, given `wire`, its bearer. */
export function bearerRequest(
  query: Record<string, string>,
  wire?: string,
  method = 'GET',
) {
  return mockReqRes({
    method,
    query,
    body: undefined,
    headers: wire ? { authorization: `Bearer ${wire}` } : {},
  });
}
