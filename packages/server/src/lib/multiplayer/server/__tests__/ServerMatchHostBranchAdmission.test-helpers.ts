/**
 * Fixtures shared by the two branch admission suites. Not a test file.
 */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { defaultSeats } from '@/types/multiplayer/Lobby';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';

/** A seated, active 1v1 match row. */
export function meta(matchId: string): IMatchMeta {
  const now = new Date().toISOString();
  return {
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_opp'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_opp', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) =>
      seat.slotId === 'alpha-1' || seat.slotId === 'bravo-1'
        ? {
            ...seat,
            occupant: {
              playerId: seat.slotId === 'alpha-1' ? 'pid_host' : 'pid_opp',
              displayName: seat.slotId === 'alpha-1' ? 'Host' : 'Opp',
            },
            ready: true,
          }
        : seat,
    ),
  };
}

export function envelope(
  matchId: string,
  playerId: string,
  intent: IIntent['intent'],
  intentId: string,
): IIntent {
  return { kind: 'Intent', matchId, ts: nowIso(), playerId, intent, intentId };
}

export function errorOf(
  frames: readonly { kind: string; code?: string }[],
  code: string,
) {
  return frames.find((frame) => frame.kind === 'Error' && frame.code === code);
}
