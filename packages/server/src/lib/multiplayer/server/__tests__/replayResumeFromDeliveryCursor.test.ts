/**
 * A resume quoting a delivery cursor must send the frame the viewer LACKS.
 *
 * Two cursor conventions meet in `ServerMatchHost.handleSessionJoin` and
 * disagreed. `firstMissedAuthoritySequence` answers "the authority
 * sequence of the first frame this viewer has NOT had"; the replay entry
 * point's `lastSeq` means "the last sequence they HAVE" and requests
 * everything after it. Feeding the first into the second started the
 * replay one event LATE — skipping precisely the frame the recovery
 * existed to fetch.
 *
 * Nothing covered it. The delivery cursor is the newer of the two
 * numbers and no server-side test had ever quoted it on a resume, which
 * is how a recovery that asks the right question and gets an answer one
 * event short stayed invisible.
 */

import type { IAdaptedUnit } from '@/engine/types';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IGameUnit,
} from '@/types/gameplay';
import {
  REPLAY_FIDELITY_READER_MAX_VERSION,
  REPLAY_FIDELITY_RELOAD_REASON,
} from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { headOf } from './viewerHead.test-helpers';

const MATCH = 'm-resume-cursor';

function adapted(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
): IAdaptedUnit {
  return {
    id,
    side,
    position,
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  } as unknown as IAdaptedUnit;
}

function gameUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: 'default',
    gunnery: 4,
    piloting: 5,
  };
}

function makeSocket() {
  const sent: unknown[] = [];
  return {
    send(data: string) {
      sent.push(JSON.parse(data));
    },
    close() {},
    readyState: 1,
    sent,
  };
}

/** Delivery numbers a socket was sent, live or replayed. */
function deliveredEvents(socket: { sent: unknown[] }): {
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

/** Two seated humans; only pA records what it is sent. */
async function seatedHost() {
  const store = new InMemoryMatchStore({ quiet: true });
  const now = new Date().toISOString();
  await store.createMatch({
    matchId: MATCH,
    hostPlayerId: 'pA',
    playerIds: ['pA', 'pB'],
    sideAssignments: [
      { playerId: 'pA', side: 'player' },
      { playerId: 'pB', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 6, turnLimit: 5 },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1')
        return { ...seat, occupant: { playerId: 'pA', displayName: 'A' } };
      if (seat.slotId === 'bravo-1')
        return { ...seat, occupant: { playerId: 'pB', displayName: 'B' } };
      return seat;
    }),
    roomCode: 'RESUME',
  });

  const host = ServerMatchHost.create(MATCH, store, {
    mapRadius: 6,
    turnLimit: 5,
    random: new SeededRandom(9),
    grid: createMinimalGrid(6),
    playerUnits: [adapted('unit-A', GameSide.Player, { q: 0, r: 0 })],
    opponentUnits: [adapted('unit-foe', GameSide.Opponent, { q: 0, r: 3 })],
    gameUnits: [
      gameUnit('unit-A', GameSide.Player),
      gameUnit('unit-foe', GameSide.Opponent),
    ],
    diceSeed: 9,
  });
  await Promise.resolve();
  await Promise.resolve();

  const sockA = makeSocket();
  // The battle waits for a seated player who is away.
  host.attachSocket({ send() {}, close() {}, readyState: 1 }, 'pB');
  expect(await host.admitSocket(sockA, 'pA')).not.toBeNull();
  // Joined as a client is, so its wire names the generation it resumes.
  await host.handleSessionJoin(
    sockA,
    'pA',
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  return { host, matchId: MATCH, sockA, store };
}

async function advance(
  host: Awaited<ReturnType<typeof seatedHost>>['host'],
  n: number,
): Promise<void> {
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId: MATCH,
      ts: nowIso(),
      playerId: 'pA',
      intentId: `adv-${n}`,
      intent: { kind: 'AdvancePhase' },
    } as unknown as IIntent,
    'conn-a',
    'pA',
  );
}

describe('resuming a viewer from their delivery cursor', () => {
  it('refuses an older reader before sending the missing frame', async () => {
    const { host, matchId, sockA } = await seatedHost();
    await advance(host, 0);
    expect(deliveredEvents(sockA).length).toBeGreaterThan(1);
    const oldReader = makeSocket();
    await host.handleSessionJoin(oldReader, 'pA', undefined, matchId, 0, 2);
    expect(deliveredEvents(oldReader)).toEqual([]);
    expect(oldReader.sent).toContainEqual(
      expect.objectContaining({
        kind: 'Close',
        code: 'PROTOCOL_VIOLATION',
        reason: REPLAY_FIDELITY_RELOAD_REASON,
      }),
    );
  });

  it('replays the frame the cursor says is missing', async () => {
    const { host, matchId, sockA } = await seatedHost();
    for (let n = 0; n < 3; n += 1) await advance(host, n);

    // What pA actually received, in their own numbering.
    const live = deliveredEvents(sockA);
    expect(live.length).toBeGreaterThan(1);

    // Delivery frame 0 was the last that arrived; everything from
    // delivery frame 1 onward was lost in transit.
    const resumeSocket = makeSocket();
    await host.handleSessionJoin(
      resumeSocket as never,
      'pA',
      undefined,
      matchId,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
      headOf(sockA.sent).streamGeneration,
    );

    const replayed = deliveredEvents(resumeSocket);
    const firstMissing = live[1];
    expect(typeof firstMissing?.deliverySequence).toBe('number');
    // The whole point of the recovery: the first frame they lack has to
    // be in what comes back, under the SAME delivery number live used.
    expect(replayed.map((e) => e.deliverySequence)).toContain(
      firstMissing?.deliverySequence,
    );
    expect(replayed.map((e) => e.id)).toContain(firstMissing?.id);
  });

  it('reuses delivery numbers for events already in the viewer record', async () => {
    const { host, matchId, sockA } = await seatedHost();
    for (let n = 0; n < 3; n += 1) await advance(host, n);

    const live = deliveredEvents(sockA);
    expect(live.length).toBeGreaterThan(1);

    const resumeSocket = makeSocket();
    await host.handleSessionJoin(
      resumeSocket as never,
      'pA',
      undefined,
      matchId,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
      headOf(sockA.sent).streamGeneration,
    );

    const replayed = deliveredEvents(resumeSocket);
    const expected = live.slice(1).map((e) => e.deliverySequence);
    expect(replayed.map((e) => e.deliverySequence)).toEqual(expected);
  });

  it('still replays from the start for a viewer with no delivery record', async () => {
    // Control. After a restart the record is gone and a FULL replay is
    // the right answer; a translation that quietly produced a negative
    // start, or skipped frame 0, would break every cold reconnect.
    const { host, matchId } = await seatedHost();
    await advance(host, 0);

    const cold = makeSocket();
    await host.handleSessionJoin(
      cold,
      'pB',
      undefined,
      matchId,
      7,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );

    const seqs = deliveredEvents(cold).map((e) => e.deliverySequence ?? -1);
    expect(seqs.length).toBeGreaterThan(0);
    expect(Math.min(...seqs)).toBe(0);
  });
});

/**
 * A sealed declaration (authority a8) is held until a later reveal.
 * The viewer receives the intervening public events before that declaration,
 * so the viewer's record is d0..7->a0..7, d8->a9, d9->a10, d10->a11,
 * d11->a8, d12+->a12+. The record is restored through the host's real
 * persisted-delivery port, then the viewer resumes on its own cursor.
 *
 * Resuming must return exactly the delivery stamps the viewer lacks,
 * each once, under the numbers already issued - never a frame it holds,
 * never a fresh number, and never an authority number on a player frame.
 */
describe('resuming across an out-of-order sealed reveal', () => {
  const REVEAL_DELIVERY_TO_AUTHORITY_INDEX: Record<number, number> = {
    8: 9,
    9: 10,
    10: 11,
    11: 8,
  };

  async function revealOrderedHost() {
    const seated = await seatedHost();
    for (let n = 0; n < 40 && deliveredEvents(seated.sockA).length < 16; n += 1)
      await advance(seated.host, n);
    const live = deliveredEvents(seated.sockA);
    expect(live.length).toBeGreaterThanOrEqual(14);

    // Live delivery is in authority order; index i is "a<i>".
    const stored = await seated.store.getEvents(MATCH, 0);
    const authorityById = new Map(stored.map((e) => [e.id, e.sequence]));
    const authorityByIndex = live.map((e) => {
      const authority = authorityById.get(e.id as string);
      expect(typeof authority).toBe('number');
      return { id: e.id as string, authority: authority as number };
    });
    const record = authorityByIndex.map(
      (_, delivery) =>
        authorityByIndex[
          REVEAL_DELIVERY_TO_AUTHORITY_INDEX[delivery] ?? delivery
        ],
    );

    Object.assign(seated.store, {
      appendViewerDeliveryRecord: async () => {},
      appendViewerDeliveryRecords: async () => {},
      listViewerDeliveryRecords: async () =>
        record.map((slot, deliverySequence) => ({
          matchId: MATCH,
          playerId: 'pA',
          deliverySequence,
          authoritySequence: slot.authority,
        })),
    });
    await seated.host.restorePersistedViewerDeliveries();
    expect(seated.host.viewerIssued('pA')).toBe(record.length);
    return { ...seated, record };
  }

  it.each([7, 8, 10])(
    'resuming after delivery %i sends every missing stamp exactly once',
    async (cursor) => {
      const { host, matchId, record, sockA } = await revealOrderedHost();
      const resumeSocket = makeSocket();
      await host.handleSessionJoin(
        resumeSocket as never,
        'pA',
        undefined,
        matchId,
        cursor,
        REPLAY_FIDELITY_READER_MAX_VERSION,
        headOf(sockA.sent).streamGeneration,
      );

      const replayed = deliveredEvents(resumeSocket);
      const expectedStamps = record
        .map((_, delivery) => delivery)
        .filter((delivery) => delivery > cursor);
      const stamps = replayed.map((e) => e.deliverySequence);
      // Every missing stamp, once; nothing the viewer already holds.
      expect([...stamps].sort((a, b) => (a ?? -1) - (b ?? -1))).toEqual(
        expectedStamps,
      );
      // Each stamp carries the event the record says it carried.
      for (const event of replayed) {
        expect(event.id).toBe(record[event.deliverySequence as number].id);
      }
      // Replay reuses issued numbers; it never mints new ones.
      expect(host.viewerIssued('pA')).toBe(record.length);
    },
  );

  it.each([7, 8, 10])(
    'resuming after delivery %i discloses no authority number',
    async (cursor) => {
      const { host, matchId, sockA } = await revealOrderedHost();
      const resumeSocket = makeSocket();
      await host.handleSessionJoin(
        resumeSocket as never,
        'pA',
        undefined,
        matchId,
        cursor,
        REPLAY_FIDELITY_READER_MAX_VERSION,
        headOf(sockA.sent).streamGeneration,
      );

      for (const frame of resumeSocket.sent as {
        kind?: string;
        events?: object[];
        event?: object;
      }[]) {
        if (frame.kind === 'ReplayStart')
          expect(frame).not.toHaveProperty('fromSeq');
        if (frame.kind === 'ReplayEnd')
          expect(frame).not.toHaveProperty('toSeq');
        for (const event of frame.events ?? [])
          expect(event).not.toHaveProperty('sequence');
        if (frame.event !== undefined)
          expect(frame.event).not.toHaveProperty('sequence');
      }
    },
  );
});
