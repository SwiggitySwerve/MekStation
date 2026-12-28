/** Frame readers, checks and match rows shared by the delivery suites. */

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { defaultSeats } from '@/types/multiplayer/Lobby';

/** Delivery numbers a socket was sent, live or replayed. */
export function deliveredEvents(socket: { sent: unknown[] }): {
  sequence?: number;
  deliverySequence?: number;
  id?: string;
}[] {
  const out: {
    sequence?: number;
    deliverySequence?: number;
    id?: string;
  }[] = [];
  for (const raw of socket.sent as {
    kind?: string;
    event?: { sequence?: number; id?: string };
    events?: { sequence?: number; id?: string }[];
    deliverySequence?: number;
    deliverySequences?: number[];
  }[]) {
    if (raw?.kind === 'Event' && raw.event !== undefined) {
      out.push({
        sequence: raw.event.sequence,
        deliverySequence: raw.deliverySequence,
        id: raw.event.id,
      });
      continue;
    }
    if (raw?.kind === 'ReplayChunk' && Array.isArray(raw.events)) {
      for (let index = 0; index < raw.events.length; index += 1) {
        const event = raw.events[index];
        out.push({
          sequence: event.sequence,
          deliverySequence: raw.deliverySequences?.[index],
          id: event.id,
        });
      }
    }
  }
  return out;
}

export function matchMeta(matchId: string, hostPlayerId = 'pA'): IMatchMeta {
  const now = new Date().toISOString();
  return {
    matchId,
    hostPlayerId,
    playerIds: [hostPlayerId, 'pB'],
    sideAssignments: [
      { playerId: hostPlayerId, side: 'player' },
      { playerId: 'pB', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 6, turnLimit: 5 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1') {
        return {
          ...seat,
          occupant: { playerId: hostPlayerId, displayName: 'A' },
        };
      }
      if (seat.slotId === 'bravo-1') {
        return { ...seat, occupant: { playerId: 'pB', displayName: 'B' } };
      }
      return seat;
    }),
    roomCode: matchId.slice(0, 6).toUpperCase(),
  };
}

/** No wire frame may carry an authority sequence number. */
export function expectNoAuthorityNumbers(sent: readonly unknown[]): void {
  for (const frame of sent as {
    kind?: string;
    events?: object[];
    event?: object;
  }[]) {
    if (frame.kind === 'ReplayStart')
      expect(frame).not.toHaveProperty('fromSeq');
    if (frame.kind === 'ReplayEnd') expect(frame).not.toHaveProperty('toSeq');
    for (const event of frame.events ?? [])
      expect(event).not.toHaveProperty('sequence');
    if (frame.event !== undefined)
      expect(frame.event).not.toHaveProperty('sequence');
  }
}
