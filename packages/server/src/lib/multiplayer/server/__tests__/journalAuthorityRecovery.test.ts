/** Journal-authority recovery: the typed recovery result and its faults. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import {
  _resetCombatOutcomeBus,
  subscribeToCombatOutcome,
  type ICombatOutcomeReadyEvent,
} from '@/engine/combatOutcomeBus';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import * as matchJournalAuthority from '@/lib/multiplayer/server/matchJournalAuthority';
import { selectMatchRollbackReader } from '@/lib/multiplayer/server/matchRollbackReaderSelection';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide } from '@/types/gameplay';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';
import { withStateOutsideEventLog } from '@/utils/gameplay/__tests__/eventLogFault.test-helpers';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import {
  _armE2EFaultOnce,
  _resetE2EFaultsForTests,
  _setE2EFaultProcessExitForTests,
  DurableMatchStore,
} from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { deriveMatchJournalAuthorityStartedHead } from '../matchJournalAuthorityStartedDerived';
import {
  rebuildSessionFromEvents,
  recoverActiveMatches,
} from '../MatchRecovery';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { digestCommandPostState } from '../ServerMatchHostDecision';
import { digestLockRoster } from './commandDigestLock.test-helpers';

const MATCH_ID = 'match-journal-recovery';

function intent(intentId: string, matchId = MATCH_ID): IIntent {
  return {
    kind: 'Intent',
    matchId,
    ts: nowIso(),
    playerId: 'host-player',
    intentId,
    intent: { kind: 'AdvancePhase' },
  } as unknown as IIntent;
}

function concedeIntent(intentId: string, matchId = MATCH_ID): IIntent {
  return {
    kind: 'Intent',
    matchId,
    ts: nowIso(),
    playerId: 'host-player',
    intentId,
    intent: { kind: 'Concede', side: GameSide.Player },
  } as unknown as IIntent;
}

async function makeHost(options: {
  readonly matchId?: string;
}): Promise<{ host: ServerMatchHost; store: InMemoryMatchStore }> {
  const matchId = options.matchId ?? MATCH_ID;
  const store = new InMemoryMatchStore({ quiet: true });
  const now = '2026-06-30T12:00:00.000Z';
  await store.createMatch({
    matchId,
    hostPlayerId: 'host-player',
    playerIds: ['host-player', 'guest-player'],
    sideAssignments: [
      { playerId: 'host-player', side: 'player' },
      { playerId: 'guest-player', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    randomSeed: 42,
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: digestLockRoster(),
    diceSeed: 42,
    journalAuthority: true,
  });
  const deadline = Date.now() + 1000;
  while ((await store.getEvents(matchId)).length < 2) {
    if (Date.now() > deadline) {
      throw new Error('initial events did not persist');
    }
    await Promise.resolve();
  }
  return { host, store };
}

function postStateDigest(host: ServerMatchHost): string {
  return digestCommandPostState(host.getSessionForTests());
}

function makeMockSocket(): IMatchSocket & { sent: { kind: string }[] } {
  const sent: { kind: string }[] = [];
  const socket = {
    send(data: string) {
      sent.push(JSON.parse(data) as { kind: string });
    },
    close() {},
    readyState: 1,
    sent,
  };
  return socket as IMatchSocket & { sent: { kind: string }[] };
}

function initiativeRolls(host: ServerMatchHost): {
  playerRoll: number | undefined;
  opponentRoll: number | undefined;
} {
  const rolled = host
    .getSessionForTests()
    .events.find((event) => event.type === 'initiative_rolled');
  const payload = rolled?.payload as {
    playerRoll?: number;
    opponentRoll?: number;
  };
  return {
    playerRoll: payload?.playerRoll,
    opponentRoll: payload?.opponentRoll,
  };
}

async function rebuildHost(
  store: IMatchStore,
  matchId: string,
): Promise<ServerMatchHost> {
  const events = await store.getEvents(matchId);
  const session = InteractiveSession.fromHydratedSession(
    hydrateGameSessionFromEvents(matchId, [...events]),
    { random: new SeededRandom(42) },
  );
  return ServerMatchHost.recover(matchId, store, session);
}

/** A host on a store with a real journal, which `started` needs and the memory store lacks. */
async function makeJournalledHost(options: {
  readonly matchId: string;
}): Promise<{
  host: ServerMatchHost;
  store: DurableMatchStore;
  reopenStore: () => DurableMatchStore;
  cleanup: () => Promise<void>;
}> {
  const dir = await mkdtemp(path.join(tmpdir(), 'journal-recovery-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'mekstation.db') }).initialize();
  const storeOptions = {
    path: path.join(dir, 'multiplayer-matches.db'),
    capabilityDb: () => getSQLiteService().getDatabase(),
  };
  let store = new DurableMatchStore(storeOptions);
  matchJournalAuthority._setCombatJournalAuthorityModeForTests('enabled');
  const now = '2026-06-30T12:00:00.000Z';
  await store.createMatch({
    matchId: options.matchId,
    hostPlayerId: 'host-player',
    playerIds: ['host-player', 'guest-player'],
    sideAssignments: [
      { playerId: 'host-player', side: 'player' },
      { playerId: 'guest-player', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  });
  const host = ServerMatchHost.create(options.matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    randomSeed: 42,
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: digestLockRoster(),
    diceSeed: 42,
    journalAuthority: true,
  });
  const deadline = Date.now() + 2000;
  while ((await store.getEvents(options.matchId)).length < 2) {
    if (Date.now() > deadline) {
      throw new Error('initial events did not persist');
    }
    await Promise.resolve();
  }
  // A fixture that stops recording should fail here.
  expect(
    deriveMatchJournalAuthorityStartedHead(store, options.matchId).kind,
  ).toBe('started');
  return {
    host,
    store,
    reopenStore: () => {
      store.close();
      store = new DurableMatchStore(storeOptions);
      return store;
    },
    cleanup: async () => {
      store.close();
      resetSQLiteService();
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}

async function dumpJournalledRollbackFacts(
  store: DurableMatchStore,
  matchId: string,
  commandId: string,
): Promise<string> {
  return JSON.stringify({
    events: await store.getEvents(matchId),
    receipt: await store.getCommandReceipt(matchId, commandId),
    baseline: store.getJournalAuthorityBaseline(matchId),
    started: deriveMatchJournalAuthorityStartedHead(store, matchId),
    meta: await store.getMatchMeta(matchId),
  });
}

describe('combat journal-authority recovery', () => {
  beforeEach(() => {
    _resetCombatOutcomeBus();
    matchJournalAuthority._setCombatJournalAuthorityModeForTests(null);
    matchJournalAuthority._setApplyCommittedForTests(null);
    matchJournalAuthority._setSkipPublishForTests(false);
  });
  afterEach(() => {
    _resetCombatOutcomeBus();
    matchJournalAuthority._setCombatJournalAuthorityModeForTests(null);
    matchJournalAuthority._setApplyCommittedForTests(null);
    matchJournalAuthority._setSkipPublishForTests(false);
  });

  it('PERSISTENCE: store throw after decide is typed, no frame, live untouched, retry commits', async () => {
    const { host, store } = await makeHost({
      matchId: 'match-persist-fail',
    });
    const socket = makeMockSocket();
    host.attachSocket(socket, 'host-player');
    const before = postStateDigest(host);
    const liveEvents = host.getSessionForTests().events.length;
    jest
      .spyOn(store, 'appendCommandBatch')
      .mockRejectedValueOnce(new Error('disk full'));

    const messages = await host.handleIntent(intent('lock-1', host.matchId));

    expect(host.getLastJournalRecovery()).toEqual({
      kind: 'persistence-failure',
      reason: 'disk full',
    });
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'Error',
          code: 'STORE_FAILURE',
          reason: 'Unable to save the command.',
        }),
      ]),
    );
    expect(messages.some((message) => message.kind === 'Event')).toBe(false);
    expect(socket.sent.some((frame) => frame.kind === 'Event')).toBe(false);
    expect(postStateDigest(host)).toBe(before);
    expect(host.getSessionForTests().events.length).toBe(liveEvents);
    expect(await store.getCommandReceipt(host.matchId, 'lock-1')).toBeNull();

    const retry = await host.handleIntent(intent('lock-1', host.matchId));

    expect(host.getLastJournalRecovery()).toBeNull();
    expect(retry.some((message) => message.kind === 'Event')).toBe(true);
    expect(
      await store.getCommandReceipt(host.matchId, 'lock-1'),
    ).not.toBeNull();
  });

  it('DICE: a persistence-failure retry is a new decision; rolls are stamped in the committed batch', async () => {
    // A save that failed never became a fact, so the retry is a new decision
    // with new dice, stamped in its committed batch. The dice cursor is not
    // rewound.
    const failing = await makeHost({ matchId: 'match-dice-fail' });
    jest
      .spyOn(failing.store, 'appendCommandBatch')
      .mockRejectedValueOnce(new Error('disk full'));
    await failing.host.handleIntent(intent('lock-1', failing.host.matchId));
    await failing.host.handleIntent(intent('lock-1', failing.host.matchId));

    const clean = await makeHost({ matchId: 'match-dice-clean' });
    await clean.host.handleIntent(intent('lock-1', clean.host.matchId));

    const failRetryRolls = initiativeRolls(failing.host);
    const cleanRolls = initiativeRolls(clean.host);
    expect(failRetryRolls).not.toEqual(cleanRolls);

    const receipt = await failing.store.getCommandReceipt(
      failing.host.matchId,
      'lock-1',
    );
    expect(receipt?.expectedPostStateDigest).toBe(
      postStateDigest(failing.host),
    );
    const initiative = failing.host
      .getSessionForTests()
      .events.find((event) => event.type === 'initiative_rolled');
    expect(initiative?.payload).toEqual(
      expect.objectContaining({
        rolls: expect.any(Array),
        playerRoll: failRetryRolls.playerRoll,
        opponentRoll: failRetryRolls.opponentRoll,
      }),
    );
  });

  it('CRASH: commit then die before publish; retry returns prior receipt and resumes delivery', async () => {
    // Only a journalled match resumes its pending publications after a rebuild.
    const { host, store, cleanup } = await makeJournalledHost({
      matchId: 'match-crash-publish',
    });
    try {
      matchJournalAuthority._setSkipPublishForTests(true);
      await host.handleIntent(intent('lock-1', host.matchId));
      matchJournalAuthority._setSkipPublishForTests(false);

      const receipt = await store.getCommandReceipt(host.matchId, 'lock-1');
      expect(receipt).not.toBeNull();
      const eventsAfterCommit = await store.getEvents(host.matchId);
      const pending = await store.listPendingPublications(host.matchId);
      expect(pending.length).toBeGreaterThan(0);
      expect(pending.map((row) => row.commandId)).toEqual(
        expect.arrayContaining(['lock-1']),
      );

      const rebuilt = await rebuildHost(store, host.matchId);
      const socket = makeMockSocket();
      rebuilt.attachSocket(socket, 'host-player');

      const retry = await rebuilt.handleIntent(intent('lock-1', host.matchId));

      expect(await store.getCommandReceipt(host.matchId, 'lock-1')).toEqual(
        receipt,
      );
      expect(await store.getEvents(host.matchId)).toHaveLength(
        eventsAfterCommit.length,
      );
      const eventFrames = retry.filter((message) => message.kind === 'Event');
      expect({
        kinds: retry.map((message) => message.kind),
        codes: retry.map((message) =>
          'code' in message ? message.code : undefined,
        ),
        reasons: retry.map((message) =>
          'reason' in message ? message.reason : undefined,
        ),
        recovery: rebuilt.getLastJournalRecovery(),
      }).toEqual({
        kinds: pending.map(() => 'Event'),
        codes: pending.map(() => undefined),
        reasons: pending.map(() => undefined),
        recovery: null,
      });
      expect(eventFrames).toHaveLength(pending.length);
      expect(
        socket.sent.filter((frame) => frame.kind === 'Event'),
      ).toHaveLength(pending.length);
      expect(await store.listPendingPublications(host.matchId)).toEqual([]);
      const sequences = eventFrames.map(
        (message) =>
          (message as { event: { sequence: number } }).event.sequence,
      );
      expect(new Set(sequences).size).toBe(sequences.length);
    } finally {
      await cleanup();
    }
  });

  it('CRASH: the armed exit after commit fires with the batch stored and nothing sent', async () => {
    const { host, store } = await makeHost({ matchId: 'match-armed-exit' });
    const socket = makeMockSocket();
    host.attachSocket(socket, 'host-player');
    const exitCodes: number[] = [];
    _setE2EFaultProcessExitForTests((code) => exitCodes.push(code));
    _armE2EFaultOnce('process-exit-after-commit', { matchId: host.matchId });
    try {
      await host
        .handleIntent(intent('lock-1', host.matchId))
        .catch(() => undefined);
    } finally {
      _resetE2EFaultsForTests();
    }

    expect(exitCodes).toEqual([1]);
    expect(
      await store.getCommandReceipt!(host.matchId, 'lock-1'),
    ).not.toBeNull();
    expect(socket.sent.some((frame) => frame.kind === 'Event')).toBe(false);
  });

  it('OUTCOME: a verified terminal command publishes its durable row once', async () => {
    const { host, store } = await makeHost({
      matchId: 'match-terminal-outcome-live',
    });
    const published: ICombatOutcomeReadyEvent[] = [];
    const unsubscribe = subscribeToCombatOutcome((event) => {
      published.push(event);
    });
    try {
      await host.handleIntent(concedeIntent('terminal-command', host.matchId));

      expect((await store.getMatchMeta(host.matchId)).status).toBe('completed');

      const row = await store.getCombatOutcomeOutbox(host.matchId);
      expect(row).toEqual(
        expect.objectContaining({
          outcomeId: host.matchId,
          outcomeVersion: 1,
          publishedAt: expect.any(String),
        }),
      );
      expect(published).toEqual([
        expect.objectContaining({
          matchId: host.matchId,
          outcome: row?.outcome,
        }),
      ]);

      await host.closeMatch();
      expect(published).toHaveLength(1);

      // Restart publication reads the persisted receipt, not a host-local flag.
      await rebuildHost(store, host.matchId);
      await rebuildHost(store, host.matchId);
      expect(await store.getCombatOutcomeOutbox(host.matchId)).toEqual(row);
      expect(published).toHaveLength(1);
    } finally {
      unsubscribe();
    }
  });

  it('OUTCOME EXIT: the durable outcome records an ejected unit and survives the JSON column', async () => {
    const { host, store } = await makeHost({
      matchId: 'match-terminal-outcome-eject',
    });
    await host.handleIntent({
      kind: 'Intent',
      matchId: host.matchId,
      ts: nowIso(),
      playerId: 'host-player',
      intentId: 'eject-command',
      intent: { kind: 'Eject', unitId: 'lock-player' },
    } as unknown as IIntent);
    await host.handleIntent(concedeIntent('terminal-command', host.matchId));

    const outcome = (await store.getCombatOutcomeOutbox(host.matchId))?.outcome;
    const exits = outcome?.unitDeltas.map((delta) => [
      delta.unitId,
      delta.exitReason ?? null,
    ]);
    expect(exits).toEqual([
      ['lock-player', 'ejected'],
      ['lock-opponent', null],
    ]);
    // DurableMatchStore persists the outcome as JSON text.
    expect(JSON.parse(JSON.stringify(outcome))).toEqual(outcome);
  });

  it.each(['no listener', 'throwing listener'] as const)(
    'OUTCOME RETRY: %s leaves the row pending until recovery consumes it',
    async (listenerMode) => {
      const { host, store } = await makeHost({
        matchId: `match-outcome-${listenerMode.replace(' ', '-')}`,
      });
      const throwingListener = jest.fn(() => {
        throw new Error('subscriber unavailable');
      });
      const unsubscribe =
        listenerMode === 'throwing listener'
          ? subscribeToCombatOutcome(throwingListener)
          : () => {};
      try {
        await host.handleIntent(
          concedeIntent('terminal-command', host.matchId),
        );
        // The process dies, or this host would offer the result again itself.
        host.stopServing();

        const pending = await store.getCombatOutcomeOutbox(host.matchId);
        expect(pending).toEqual(expect.objectContaining({ publishedAt: null }));
        // A second attempt without a working listener must still be retryable.
        (await rebuildHost(store, host.matchId)).stopServing();
        expect(await store.getCombatOutcomeOutbox(host.matchId)).toEqual(
          pending,
        );
        if (listenerMode === 'throwing listener') {
          expect(throwingListener).toHaveBeenCalledTimes(2);
        }

        // The next process has a campaign that works.
        unsubscribe();
        const published: ICombatOutcomeReadyEvent[] = [];
        const stopConsuming = subscribeToCombatOutcome((event) => {
          published.push(event);
        });
        try {
          const recovered = await rebuildHost(store, host.matchId);
          expect(published).toEqual([
            { matchId: host.matchId, outcome: pending?.outcome },
          ]);
          expect(await store.getCombatOutcomeOutbox(host.matchId)).toEqual({
            ...pending,
            publishedAt: expect.any(String),
          });

          await rebuildHost(store, host.matchId);
          await recovered.closeMatch();
          expect(published).toHaveLength(1);
        } finally {
          stopConsuming();
        }
      } finally {
        unsubscribe();
      }
    },
  );

  it.each(['memory', 'sqlite'] as const)(
    'COMPLETED OUTCOME: %s restarts retry pending outcomes without hosts and never repeat a consumed outcome',
    async (adapter) => {
      const matchId = `completed-pending-${adapter}`;
      const fixture =
        adapter === 'sqlite'
          ? await makeJournalledHost({ matchId })
          : await makeHost({ matchId });
      let store = fixture.store;
      const construct = jest.spyOn(ServerMatchHost, 'recover');
      let stop = () => {};
      try {
        await fixture.host.handleIntent(
          concedeIntent('terminal-command', matchId),
        );
        expect((await store.getMatchMeta(matchId)).status).toBe('completed');
        const pending = await store.getCombatOutcomeOutbox(matchId);
        expect(pending?.publishedAt).toBeNull();

        const restart = async () => {
          if ('reopenStore' in fixture) store = fixture.reopenStore();
          const result = await recoverActiveMatches(store);
          expect(result.failed).toEqual([]);
          expect(result.hosts.size).toBe(0);
          expect(construct).not.toHaveBeenCalled();
        };
        await restart();
        expect(await store.getCombatOutcomeOutbox(matchId)).toEqual(pending);

        const throwing = jest.fn(() => {
          throw new Error('consumer unavailable');
        });
        stop = subscribeToCombatOutcome(throwing);
        await restart();
        expect(throwing).toHaveBeenCalledTimes(1);
        expect(await store.getCombatOutcomeOutbox(matchId)).toEqual(pending);
        stop();

        const published = jest.fn();
        stop = subscribeToCombatOutcome(published);
        await restart();
        expect(published).toHaveBeenCalledTimes(1);
        expect(published).toHaveBeenCalledWith({
          matchId,
          outcome: pending?.outcome,
        });
        const delivered = await store.getCombatOutcomeOutbox(matchId);
        expect(delivered).toEqual({
          ...pending,
          publishedAt: expect.any(String),
        });
        for (let attempt = 0; attempt < 3; attempt++) {
          await restart();
          expect(await store.getCombatOutcomeOutbox(matchId)).toEqual(
            delivered,
          );
          expect(published).toHaveBeenCalledTimes(1);
        }
      } finally {
        stop();
        construct.mockRestore();
        if ('cleanup' in fixture) await fixture.cleanup();
      }
    },
  );

  it('POST-RECOVERY: a new command after crash-rebuild still decide/commit/publishes', async () => {
    // The memory store keeps no journal, so the battle is not admitted to one.
    matchJournalAuthority._setCombatJournalAuthorityModeForTests('off');
    const { host, store } = await makeHost({
      matchId: 'match-post-recovery-cmd',
    });
    matchJournalAuthority._setSkipPublishForTests(true);
    await host.handleIntent(intent('lock-1', host.matchId));
    matchJournalAuthority._setSkipPublishForTests(false);

    const rebuilt = await rebuildHost(store, host.matchId);
    const socket = makeMockSocket();
    rebuilt.attachSocket(socket, 'host-player');
    await rebuilt.handleIntent(intent('lock-1', host.matchId));

    socket.sent.length = 0;
    const next = await rebuilt.handleIntent(intent('lock-2', host.matchId));

    expect(rebuilt.getLastJournalRecovery()).toBeNull();
    expect(next.some((message) => message.kind === 'Event')).toBe(true);
    expect(
      await store.getCommandReceipt(host.matchId, 'lock-2'),
    ).not.toBeNull();
    expect(socket.sent.some((frame) => frame.kind === 'Event')).toBe(true);
  });

  it.each(['off', 'enabled'] as const)(
    'ROLLBACK: %s mode cannot override a started fact or mutate durable facts',
    async (mode) => {
      // `started` is read from the stored rows, so it does not depend on the mode.
      const { host, store, cleanup } = await makeJournalledHost({
        matchId: 'match-rollback-mode',
      });
      try {
        await host.handleIntent(intent('lock-1', host.matchId));
        const before = await dumpJournalledRollbackFacts(
          store,
          host.matchId,
          'lock-1',
        );
        const session = await rebuildSessionFromEvents(
          host.matchId,
          await store.getEvents(host.matchId),
        );

        matchJournalAuthority._setCombatJournalAuthorityModeForTests(mode);
        const recovered = await ServerMatchHost.recover(
          host.matchId,
          store,
          session,
        );

        expect(recovered.isJournalAuthorityEnabled()).toBe(true);
        expect(
          await dumpJournalledRollbackFacts(store, host.matchId, 'lock-1'),
        ).toBe(before);
      } finally {
        await cleanup();
      }
    },
  );

  it('ROLLBACK: a blocked recovery host returns a typed error and appends no command or effect', async () => {
    const { host, store } = await makeHost({
      matchId: 'match-rollback-blocked',
    });
    const session = await rebuildSessionFromEvents(
      host.matchId,
      await store.getEvents(host.matchId),
    );
    const blocked = selectMatchRollbackReader({
      baseline: null,
      started: {
        matchId: host.matchId,
        commandId: 'lock-0',
        firstRevision: 0,
        lastRevision: 1,
        head: {
          streamType: 'match',
          streamId: host.matchId,
          branchId: 'main',
          revision: 1,
          digest: 'recorded-digest',
          effectiveGeneration: 1,
        },
        committedAt: '2026-08-29T00:00:00.000Z',
      },
      recordedHead: {
        streamType: 'match',
        streamId: host.matchId,
        branchId: 'main',
        revision: 1,
        digest: 'recorded-digest',
        effectiveGeneration: 1,
      },
      refoldedHead: {
        streamType: 'match',
        streamId: host.matchId,
        branchId: 'main',
        revision: 1,
        digest: 'refolded-digest',
        effectiveGeneration: 1,
      },
      supportedEffectiveGeneration: 1,
    });
    if (blocked.kind !== 'blocked') {
      throw new Error('expected a blocked rollback decision');
    }
    const recovered = new ServerMatchHost(
      host.matchId,
      store,
      session,
      undefined,
      {
        recovered: true,
        rollbackReader: blocked,
      },
    );
    const before = await store.getEvents(host.matchId);

    const messages = await recovered.handleIntent(
      intent('lock-blocked', host.matchId),
    );

    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'Error',
          code: 'INTERNAL_ERROR',
          reason: 'Unable to process the command.',
        }),
      ]),
    );
    expect(await store.getEvents(host.matchId)).toEqual(before);
    expect(
      await store.getCommandReceipt(host.matchId, 'lock-blocked'),
    ).toBeNull();
  });

  it('DIVERGENCE: union carries both digests; publication still blocked and the commit stays', async () => {
    matchJournalAuthority._setApplyCommittedForTests(
      (live, committed, deps) => {
        const applied = matchJournalAuthority.foldCommittedEvents(
          live,
          committed,
          deps,
        );
        return InteractiveSession.fromHydratedSession(
          withStateOutsideEventLog(applied.getSession(), (state) => ({
            ...state,
            turn: state.turn + 99,
          })),
          {
            random: new SeededRandom(deps.randomSeed),
            d6Roller: deps.d6Roller,
            playerUnits: deps.playerUnits,
            opponentUnits: deps.opponentUnits,
          },
        );
      },
    );

    const { host, store } = await makeHost({
      matchId: 'match-diverge-union',
    });
    const socket = makeMockSocket();
    host.attachSocket(socket, 'host-player');
    const eventsBefore = (await store.getEvents(host.matchId)).length;

    const messages = await host.handleIntent(intent('lock-1', host.matchId));

    const recovery = host.getLastJournalRecovery();
    expect(recovery).toEqual(
      expect.objectContaining({
        kind: 'digest-divergence',
        rebuilt: true,
      }),
    );
    if (recovery?.kind !== 'digest-divergence') {
      throw new Error('expected digest-divergence');
    }
    expect(recovery.expectedDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(recovery.appliedDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(recovery.appliedDigest).not.toBe(recovery.expectedDigest);
    expect(host.hasDetectedDivergence()).toBe(true);
    expect(messages.some((message) => message.kind === 'Event')).toBe(false);
    expect(socket.sent.some((frame) => frame.kind === 'Event')).toBe(false);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'Error',
          code: 'INTERNAL_ERROR',
          reason: 'Unable to process the command.',
        }),
      ]),
    );
    expect((await store.getEvents(host.matchId)).length).toBeGreaterThan(
      eventsBefore,
    );
    expect(
      await store.getCommandReceipt(host.matchId, 'lock-1'),
    ).not.toBeNull();
    expect(host.getSessionForTests().currentState.turn).toBeLessThan(90);
  });

  it('CONFLICT: union carries the store revisions; live state untouched', async () => {
    const { host, store } = await makeHost({
      matchId: 'match-conflict-union',
    });
    const socket = makeMockSocket();
    host.attachSocket(socket, 'host-player');
    const before = postStateDigest(host);
    const liveEvents = host.getSessionForTests().events.length;
    const stored = await store.getEvents(host.matchId);
    const extra = {
      ...stored[stored.length - 1],
      id: 'evt-stale-head',
      sequence: stored[stored.length - 1].sequence + 1,
    };
    await store.appendEvent(host.matchId, extra);

    const messages = await host.handleIntent(intent('lock-1', host.matchId));

    expect(host.getLastJournalRecovery()).toEqual({
      kind: 'revision-conflict',
      expectedRevision: extra.sequence,
      actualRevision: extra.sequence + 1,
    });
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'Error',
          code: 'STORE_FAILURE',
          reason: 'Unable to save the command.',
        }),
      ]),
    );
    expect(messages.some((message) => message.kind === 'Event')).toBe(false);
    expect(socket.sent.some((frame) => frame.kind === 'Event')).toBe(false);
    expect(postStateDigest(host)).toBe(before);
    expect(host.getSessionForTests().events.length).toBe(liveEvents);
    expect(host.hasDetectedDivergence()).toBe(false);
  });
});
