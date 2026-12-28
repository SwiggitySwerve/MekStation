/**
 * A resume quoting a delivery cursor must send the frame the viewer LACKS.
 *
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide } from '@/types/gameplay';
import {
  REPLAY_FIDELITY_READER_MAX_VERSION,
  REPLAY_FIDELITY_RELOAD_REASON,
} from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';

import { viewerHeadFromFrames } from '../../../../../../../e2e/helpers/gmTwoPlayerViewerHead';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { deliveredEvents, expectNoAuthorityNumbers } from './deliveryFixtures';
import {
  isolationAdaptedUnit as adapted,
  isolationGameUnit as gameUnit,
  isolationProbeSocket as makeSocket,
} from './matchIsolationFixtures';
import { headOf } from './viewerHead.test-helpers';

const MATCH = 'm-resume-cursor';

/** Two seated humans; only pA records what it is sent. */
async function seatedHost(journalAuthority?: boolean) {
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
    ...(journalAuthority === undefined ? {} : { journalAuthority }),
  });
  await host.whenOpeningSaved();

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

  // Release v2.1.3 kept no journal unless told to.
  it.each([true, false])(
    'sends the whole stream when the stored numbers count an event no longer sent (journal %s)',
    async (journalAuthority) => {
      // Release v2.1.3 numbered refused moves too. The last host left those
      // out and numbered the viewer again, which the stored rows do not say.
      const { host, matchId, sockA, store } =
        await seatedHost(journalAuthority);
      for (let n = 0; n < 3; n += 1) await advance(host, n);
      const live = deliveredEvents(sockA);
      const sent = await store.getEvents(MATCH, 0);
      const numbered = [2, 9_999, 3].flatMap((authority, index) =>
        index === 1
          ? [authority]
          : sent
              .map((event) => event.sequence)
              .filter((s) => (index === 0 ? s < 3 : s >= 3)),
      );
      Object.assign(store, {
        listViewerDeliveryRecords: async () =>
          numbered.map((authoritySequence, deliverySequence) => ({
            matchId: MATCH,
            playerId: 'pA',
            deliverySequence,
            authoritySequence,
          })),
        appendViewerDeliveryRecord: async () => {},
        appendViewerDeliveryRecords: async () => {},
      });
      await host.restorePersistedViewerDeliveries();
      const generation = viewerHeadFromFrames(sockA.sent)?.streamGeneration;
      const join = async (cursor: number, held = generation) => {
        const socket = makeSocket();
        await host.handleSessionJoin(
          socket,
          'pA',
          undefined,
          matchId,
          cursor,
          REPLAY_FIDELITY_READER_MAX_VERSION,
          held,
        );
        return socket;
      };

      const back = await join(live.length - 1);
      expect(back.sent).toContainEqual(
        expect.objectContaining({ kind: 'ReplayStart', replacesStream: true }),
      );
      const whole = live.map((e, index) => [e.id, index]);
      expect(
        deliveredEvents(back).map((e) => [e.id, e.deliverySequence]),
      ).toEqual(whole);
      // From then on the numbers are the host's own again.
      const renumbered = headOf(back.sent).streamGeneration;
      expect(deliveredEvents(await join(live.length - 1, renumbered))).toEqual(
        [],
      );
      // A second tab still counts by the old numbers: it starts again too.
      expect(
        deliveredEvents(await join(3)).map((e) => [e.id, e.deliverySequence]),
      ).toEqual(whole);
    },
  );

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

      expectNoAuthorityNumbers(resumeSocket.sent);
    },
  );
});
