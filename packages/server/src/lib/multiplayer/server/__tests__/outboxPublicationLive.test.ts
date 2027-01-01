/**
 * Committed events are published from outbox rows stored in the command's
 * transaction, and recovery sends what a dead process never sent, at least
 * once and without running the command again. The commitThenPublish and
 * resumePendingPublications suites cover the passes; these cases drive the real
 * intent path.
 */

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import {
  DurableMatchStore,
  _setFailAtHeadUpdateForTests,
} from '../DurableMatchStore';
import {
  recoverActiveMatches,
  rebuildSessionFromEvents,
} from '../MatchRecovery';
import { ServerMatchHost } from '../ServerMatchHost';
import { matchMeta } from './deliveryFixtures';
import {
  isolationAdaptedUnit as adapted,
  isolationGameUnit as gameUnit,
  isolationProbeSocket as makeSocket,
} from './matchIsolationFixtures';
import { quotingHead } from './viewerHead.test-helpers';

/** Event frames actually delivered to a socket, in send order. */
function eventFrames(socket: { sent: unknown[] }): {
  id?: string;
  deliverySequence?: number;
  type?: string;
}[] {
  return (
    socket.sent as {
      kind?: string;
      event?: { sequence?: number; type?: string };
      deliverySequence?: number;
    }[]
  )
    .filter((raw) => raw?.kind === 'Event' && raw.event !== undefined)
    .map((raw) => ({
      // Player wire frames carry NO authority sequence - the projector
      // strips it - so identity is the only honest match key here.
      id: (raw.event as { id?: string }).id,
      deliverySequence: raw.deliverySequence,
      type: raw.event!.type,
    }));
}

function errorFrames(socket: { sent: unknown[] }): { code?: string }[] {
  return (socket.sent as { kind?: string; code?: string }[]).filter(
    (raw) => raw?.kind === 'Error',
  );
}

async function seatedDurableHost(matchId: string, store: DurableMatchStore) {
  await store.createMatch(matchMeta(matchId));
  const host = ServerMatchHost.create(matchId, store, {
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
  await host.whenOpeningSaved();
  const sockA = makeSocket();
  // The battle waits for a seated player who is away.
  host.attachSocket({ send() {}, close() {}, readyState: 1 }, 'pB');
  expect(await host.admitSocket(sockA, 'pA', 'conn-a')).not.toBeNull();
  await host.handleSessionJoin(
    sockA,
    'pA',
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  return { host, sockA };
}

async function advance(
  host: ServerMatchHost,
  matchId: string,
  n: number,
  socket: ReturnType<typeof makeSocket>,
): Promise<void> {
  await host.handleIntent(
    quotingHead(
      {
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: 'pA',
        intentId: `adv-${matchId}-${n}`,
        intent: { kind: 'AdvancePhase' },
      } as unknown as IIntent,
      socket.sent,
    ),
    'conn-a',
    'pA',
  );
}

describe('live commands commit as durable publication batches (7.1)', () => {
  let store: DurableMatchStore;

  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    store = new DurableMatchStore({ path: ':memory:' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
    _setFailAtHeadUpdateForTests(false);
    _setCombatJournalAuthorityModeForTests(null);
    store.close();
    resetSQLiteService();
  });

  it('a live command leaves a receipt whose rows are already marked published', async () => {
    const matchId = 'm-outbox-live';
    const { host, sockA } = await seatedDurableHost(matchId, store);
    await advance(host, matchId, 0, sockA);

    const delivered = eventFrames(sockA);
    expect(delivered.length).toBeGreaterThan(0);

    // Nothing left pending: rows were written by the commit and marked
    // by the publication pass.
    expect(await store.listPendingPublications(matchId)).toEqual([]);

    // Only the batch path leaves a receipt: the intent's command id with
    // different work answers integrity-conflict, not revision-conflict.
    const stored = await store.getEvents(matchId);
    const probe = await store.appendCommandBatch(matchId, {
      commandId: `adv-${matchId}-0`,
      actorId: 'pA',
      expectedRevision: stored.length,
      events: [
        {
          ...(stored[stored.length - 1] as IGameEvent),
          id: 'probe-different-work',
          sequence: stored.length,
        },
      ],
    });
    expect(probe.kind).toBe('integrity-conflict');
  });

  it('a batch a dead process committed but never sent is delivered on recovery, once', async () => {
    const matchId = 'm-outbox-crash';
    const { host, sockA } = await seatedDurableHost(matchId, store);
    await advance(host, matchId, 0, sockA);
    const liveCount = eventFrames(sockA).length;
    expect(liveCount).toBeGreaterThan(0);

    // Crash simulation: a command commits its batch (events + outbox
    // rows in one transaction) and the process dies before any socket
    // send. The store holds the rows; no frame ever went out.
    const stored = await store.getEvents(matchId);
    const template = stored[stored.length - 1] as IGameEvent;
    const orphan: IGameEvent = {
      ...template,
      id: 'orphan-committed-unsent',
      sequence: stored.length,
    };
    const appended = await store.appendCommandBatch(matchId, {
      commandId: 'cmd-crashed-run',
      actorId: 'pA',
      expectedRevision: stored.length,
      events: [orphan],
    });
    expect(appended.kind).toBe('committed');
    expect(await store.listPendingPublications(matchId)).toHaveLength(1);

    // Restart: rebuild THIS host directly (the registry bootstrap path
    // is proven separately below) so a viewer can attach before the
    // drain runs - that is the live at-least-once resume.
    const session = await rebuildSessionFromEvents(
      matchId,
      await store.getEvents(matchId),
    );
    const recovered = await ServerMatchHost.recover(matchId, store, session);
    await recovered.restorePersistedViewerDeliveries();

    const sockB = makeSocket();
    expect(await recovered.admitSocket(sockB, 'pA')).not.toBeNull();
    await recovered.resumePendingEventPublications();

    const resumed = eventFrames(sockB).filter(
      (frame) => frame.id === orphan.id,
    );
    expect(resumed).toHaveLength(1);
    expect(await store.listPendingPublications(matchId)).toEqual([]);

    // A second drain publishes nothing: the rows are marked and the
    // viewer's cursor already records the frame.
    await recovered.resumePendingEventPublications();
    expect(eventFrames(sockB).filter((f) => f.id === orphan.id)).toHaveLength(
      1,
    );
  });

  it('recovery itself leaves no pending publications behind', async () => {
    const matchId = 'm-outbox-drain';
    const { host, sockA } = await seatedDurableHost(matchId, store);
    await advance(host, matchId, 0, sockA);
    const stored = await store.getEvents(matchId);
    const template = stored[stored.length - 1] as IGameEvent;
    await store.appendCommandBatch(matchId, {
      commandId: 'cmd-crashed-run-2',
      actorId: 'pA',
      expectedRevision: stored.length,
      events: [{ ...template, id: 'orphan-2', sequence: stored.length }],
    });
    expect(await store.listPendingPublications(matchId)).toHaveLength(1);

    await recoverActiveMatches(store);
    // The registry bootstrap drains during recovery, so a restart with
    // nobody connected still settles the outbox; reconnecting clients
    // gap-fill from the SessionJoin replay, not from these rows.
    expect(await store.listPendingPublications(matchId)).toEqual([]);
  });

  // A whole order is saved or none of it, with or without a journal, so the
  // battle stays open after a failed write and takes the same order again.
  it.each<[string, 'enabled' | 'off']>([
    ['a journaled battle', 'enabled'],
    ['a battle without a journal', 'off'],
  ])(
    'a failed transaction yields a typed failure, no frames, and no durable rows: %s',
    async (_host, mode) => {
      _setCombatJournalAuthorityModeForTests(mode);
      const matchId = 'm-outbox-fail';
      const { host, sockA } = await seatedDurableHost(matchId, store);
      const sockB = makeSocket();
      const secondSockA = makeSocket();
      expect(await host.admitSocket(sockB, 'pB', 'conn-b')).not.toBeNull();
      expect(
        await host.admitSocket(secondSockA, 'pA', 'conn-a-second'),
      ).not.toBeNull();
      // What the submitter held when it sent the order.
      const held = { ...sockA, sent: [...sockA.sent] };
      for (const socket of [sockA, sockB, secondSockA]) socket.sent.length = 0;
      const refused = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      const before = eventFrames(sockA).length;
      const storedBefore = (await store.getEvents(matchId)).length;

      _setFailAtHeadUpdateForTests(true);
      await advance(host, matchId, 0, held);
      _setFailAtHeadUpdateForTests(false);

      // Truthful typed failure; no committed-result frame for the intent.
      expect(
        errorFrames(sockA).some((frame) => frame.code === 'STORE_FAILURE'),
      ).toBe(true);
      expect(eventFrames(sockA).length).toBe(before);
      expect(sockA.sent).toEqual([
        expect.objectContaining({
          kind: 'Error',
          matchId,
          code: 'STORE_FAILURE',
          reason: 'Unable to save the command.',
          intentId: 'adv-' + matchId + '-0',
        }),
      ]);
      for (const peer of [sockB, secondSockA]) {
        expect(errorFrames(peer)).toEqual([]);
        expect(eventFrames(peer)).toEqual([]);
        // Nobody else learns of the order.
        expect(peer.sent).toEqual([]);
      }
      expect(refused).toHaveBeenCalledWith(
        '[multiplayer] intent refused',
        expect.objectContaining({
          matchId,
          code: 'STORE_FAILURE',
          diagnostic: 'test-crash-at-head-update',
        }),
      );

      // Nothing durable either: the transaction rolled back events and
      // outbox rows together, so there is nothing to resume later.
      expect((await store.getEvents(matchId)).length).toBe(storedBefore);
      expect(await store.listPendingPublications(matchId)).toEqual([]);

      expect(host.isClosed()).toBe(false);
      expect((await store.getMatchMeta(matchId)).status).toBe('active');
      for (const socket of [sockA, sockB, secondSockA]) socket.sent.length = 0;
      await advance(host, matchId, 0, held);
      const stored = (await store.getEvents(matchId)).slice(storedBefore);
      expect(stored.length).toBeGreaterThan(0);
      for (const socket of [sockA, sockB, secondSockA]) {
        expect(errorFrames(socket)).toEqual([]);
        expect(eventFrames(socket).map(({ id }) => id)).toEqual(
          stored.map(({ id }) => id),
        );
      }
      expect(await store.listPendingPublications(matchId)).toEqual([]);
    },
  );
});
