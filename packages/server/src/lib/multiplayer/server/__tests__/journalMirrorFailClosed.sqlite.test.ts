/**
 * Enabled journal authority: a mirror failure after the store commits a
 * command fails closed, and an exact retry heals the journal AND the host.
 */
import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { EventHistoryBranchError } from '@/lib/events/journal/EventHistoryBranchContract';
import * as matchJournalAuthority from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameUnit,
} from '@/types/gameplay';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { DurableMatchStore } from '../DurableMatchStore';
import * as mirrorModule from '../MatchStreamJournalMirror';
import { ServerMatchHost } from '../ServerMatchHost';
import { digestCommandPostState } from '../ServerMatchHostDecision';
import { stampIntentIdOnNewEvents } from '../ServerMatchHostEvents';
import { nextRecoveryTurnStep } from './interactiveRecoveryTurn.test-helpers';
import { installWarmReconnectEnvironment } from './warmReconnectEnvironment.test-helpers';

jest.mock('../MatchStreamJournalMirror', () => {
  const actual = jest.requireActual('../MatchStreamJournalMirror');
  return {
    ...actual,
    mirrorMatchBatchToJournal: jest.fn(actual.mirrorMatchBatchToJournal),
  };
});

installWarmReconnectEnvironment();

const OPENING_HEAD = 2;

type Mirror = typeof mirrorModule.mirrorMatchBatchToJournal;
const actualMirror = jest.requireActual<typeof mirrorModule>(
  '../MatchStreamJournalMirror',
).mirrorMatchBatchToJournal;
const mirrorMock =
  mirrorModule.mirrorMatchBatchToJournal as jest.MockedFunction<Mirror>;
type MirrorFault = (
  original: Mirror,
  ...args: Parameters<Mirror>
) => ReturnType<Mirror>;

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  } as IGameUnit;
}
const roster = [
  unit('lock-player', GameSide.Player),
  unit('lock-opponent', GameSide.Opponent),
];

function intent(intentId: string, matchId: string): IIntent {
  return {
    kind: 'Intent',
    matchId,
    ts: nowIso(),
    playerId: 'host-player',
    intentId,
    intent: { kind: 'AdvancePhase' },
  } as unknown as IIntent;
}

function meta(matchId: string) {
  const now = '2026-09-27T00:00:00.000Z';
  return {
    matchId,
    hostPlayerId: 'host-player',
    playerIds: ['host-player', 'guest-player'],
    sideAssignments: [
      { playerId: 'host-player', side: 'player' as const },
      { playerId: 'guest-player', side: 'opponent' as const },
    ],
    status: 'active' as const,
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  };
}

async function bounded<T>(signal: Promise<T>, label: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error(`${label} timed out`)), 2000);
  });
  try {
    return await Promise.race([signal, limit]);
  } finally {
    clearTimeout(timeout!);
  }
}

async function createHost(
  store: DurableMatchStore,
  matchId: string,
  journalAuthority = true,
) {
  await store.createMatch(meta(matchId));
  const seed = store.seedJournalFromInitialEvents.bind(store);
  let resolveSeed!: () => void;
  let rejectSeed!: (error: unknown) => void;
  const seeded = new Promise<void>((resolve, reject) => {
    resolveSeed = resolve;
    rejectSeed = reject;
  });
  store.seedJournalFromInitialEvents = (...args) =>
    seed(...args).then(resolveSeed, (error: unknown) => {
      rejectSeed(error);
      throw error;
    });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    randomSeed: 42,
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: roster,
    diceSeed: 42,
    journalAuthority,
  });
  await bounded(seeded, `seed ${matchId}`);
  store.seedJournalFromInitialEvents = seed;
  return host;
}

function journalHead(matchId: string): number | null {
  const row = getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT stream_revision AS revision
         FROM event_journal_stream_heads
        WHERE stream_type = 'match' AND stream_id = ?`,
    )
    .get(matchId) as { readonly revision: number } | undefined;
  return row?.revision ?? null;
}

function storeFailure(
  messages: Awaited<ReturnType<ServerMatchHost['handleIntent']>>,
) {
  return messages.find(
    (message) => message.kind === 'Error' && message.code === 'STORE_FAILURE',
  );
}

/** The host projection must be the committed stream, event for event. */
async function expectHostAtStoredHead(
  host: ServerMatchHost,
  store: DurableMatchStore,
  matchId: string,
) {
  const stored = await store.getEvents(matchId);
  const live = host.getSessionForTests().events;
  expect(live.map((event) => [event.sequence, event.id])).toEqual(
    stored.map((event) => [event.sequence, event.id]),
  );
  expect(host.highestSeq()).toBe(stored[stored.length - 1].sequence);
  expect(journalHead(matchId)).toBe(stored.length);
}

const faultRows: readonly {
  readonly label: string;
  readonly reason: string;
  readonly fault: MirrorFault;
  readonly commitsJournal?: boolean;
}[] = [
  {
    label: 'non-mirrored revision conflict',
    reason: 'revision-conflict',
    fault: async () => ({
      kind: 'revision-conflict',
      expectedRevision: OPENING_HEAD,
      actualRevision: OPENING_HEAD + 1,
    }),
  },
  {
    label: 'thrown mirror error',
    reason: 'mirror exploded',
    fault: async () => {
      throw new Error('mirror exploded');
    },
  },
  {
    label: 'integrity-conflict',
    reason: 'integrity-conflict',
    fault: async () => ({ kind: 'integrity-conflict' }),
  },
  {
    label: 'post-commit branch-integrity',
    reason: 'branch broke after append',
    fault: async (original, ...args) => {
      await original(...args);
      throw new EventHistoryBranchError(
        'branch-integrity',
        'branch broke after append',
      );
    },
    commitsJournal: true,
  },
];

describe('enabled journal mirror failures fail commands closed', () => {
  let dir: string;
  let matchPath: string;
  let store: DurableMatchStore;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'journal-fail-closed-'));
    matchPath = path.join(dir, 'matches.db');
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'mekstation.db') }).initialize();
    matchJournalAuthority._resetJournalMirrorFailuresForTests();
    matchJournalAuthority._setCombatJournalAuthorityModeForTests('enabled');
    store = new DurableMatchStore({
      path: matchPath,
      capabilityDb: () => getSQLiteService().getDatabase(),
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    mirrorMock.mockReset();
    mirrorMock.mockImplementation(actualMirror);
    matchJournalAuthority._setCombatJournalAuthorityModeForTests(null);
    matchJournalAuthority._resetJournalMirrorFailuresForTests();
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it.each(faultRows)(
    '$label returns STORE_FAILURE, an identical retry heals, and the next match is admitted',
    async ({ fault, reason, commitsJournal }) => {
      const matchId = `match-${reason.replaceAll(' ', '-')}`;
      const host = await createHost(store, matchId);
      mirrorMock.mockImplementationOnce((...args) =>
        fault(actualMirror, ...args),
      );

      const failed = await host.handleIntent(intent('lock-1', matchId));

      if (reason === 'revision-conflict' || reason === 'integrity-conflict') {
        expect(storeFailure(failed)).toMatchObject({
          reason: 'Command saved. Match history needs verification.',
        });
        expect(storeFailure(failed)).not.toHaveProperty('recoveryAction');
      } else {
        expect(storeFailure(failed)).toMatchObject({
          reason: 'Command saved. Waiting for the match to synchronize.',
          recoveryAction: 'retry-committed-order',
        });
      }
      expect(await store.getCommandReceipt(matchId, 'lock-1')).not.toBeNull();
      const storedAfterFailure = (await store.getEvents(matchId)).length;
      expect(journalHead(matchId)).toBe(
        commitsJournal ? storedAfterFailure : OPENING_HEAD,
      );

      mirrorMock.mockImplementation(actualMirror);
      const retry = await host.handleIntent(intent('lock-1', matchId));

      expect(storeFailure(retry)).toBeUndefined();
      expect(await store.getEvents(matchId)).toHaveLength(storedAfterFailure);
      expect(journalHead(matchId)).toBe(storedAfterFailure);

      const next = await createHost(store, `${matchId}-next`);
      expect(next.isJournalAuthorityEnabled()).toBe(true);
    },
  );

  it.each(faultRows)(
    '$label heals the same live host and preserves seeded continuation',
    async ({ fault }) => {
      const matchId = 'match-heal';
      const control = await createHost(store, 'match-control');
      const host = await createHost(store, matchId);
      const command = intent('lock-1', matchId);
      const step = async (target: ServerMatchHost, id: string) => {
        const { side, intent: action } = nextRecoveryTurnStep(
          target.getSessionForTests(),
        );
        const result = await target.handleIntent({
          ...intent(id, target.matchId),
          playerId: side === GameSide.Opponent ? 'guest-player' : 'host-player',
          intent: action,
        });
        expect(result.filter((message) => message.kind === 'Error')).toEqual(
          [],
        );
        expect(result.some((message) => message.kind === 'Event')).toBe(true);
      };
      // Journal command ids are global. Use distinct ids on the control.
      await step(control, 'control-1');
      mirrorMock.mockImplementationOnce((...args) =>
        fault(actualMirror, ...args),
      );
      expect(storeFailure(await host.handleIntent(command))).toBeDefined();
      expect(await store.getCommandReceipt(matchId, 'lock-1')).not.toBeNull();
      expect(host.getSessionForTests().events).toHaveLength(OPENING_HEAD);
      expect(storeFailure(await host.handleIntent(command))).toBeUndefined();
      await expectHostAtStoredHead(host, store, matchId);
      const afterHeal = host.getSessionForTests();
      expect(digestCommandPostState(afterHeal)).toBe(
        digestCommandPostState(control.getSessionForTests()),
      );

      await step(control, 'control-2');
      await step(host, 'lock-2');
      const played = host.getSessionForTests();
      expect(played.events.length).toBeGreaterThan(afterHeal.events.length);
      expect(digestCommandPostState(played)).toBe(
        digestCommandPostState(control.getSessionForTests()),
      );
      await expectHostAtStoredHead(host, store, matchId);

      // Repeating the older request cannot roll back the newer command.
      expect(await host.handleIntent(command)).toEqual([]);
      expect(host.getSessionForTests()).toBe(played);
      await expectHostAtStoredHead(host, store, matchId);
      const nextDice = (target: ServerMatchHost) =>
        Array.from({ length: 8 }, () => target.d6ForTests());
      expect(nextDice(host)).toEqual(nextDice(control));
    },
  );

  it.each([
    { outage: true, retry: false },
    { outage: true, retry: true },
    { outage: false, retry: false },
    { outage: false, retry: true },
  ])(
    'verifies and publishes a rebuilt projection before the next order (prior outage $outage, explicit retry $retry)',
    async ({ outage, retry }) => {
      const matchId = 'divergence-recovery';
      const host = await createHost(store, matchId);
      const original = intent('roll', matchId);
      if (outage) {
        mirrorMock.mockRejectedValueOnce(new Error('journal offline'));
        expect(storeFailure(await host.handleIntent(original))).toMatchObject({
          recoveryAction: 'retry-committed-order',
        });
        expect(journalHead(matchId)).toBe(OPENING_HEAD);
      }

      // Lose the apply pass only. The durable events and digest are intact.
      matchJournalAuthority._setApplyCommittedForTests((live) => live);
      try {
        expect(await host.handleIntent(original)).toEqual([
          expect.objectContaining({ kind: 'Error', code: 'INTERNAL_ERROR' }),
        ]);
      } finally {
        matchJournalAuthority._setApplyCommittedForTests(null);
      }
      const committed = await store.getEvents(matchId);
      expect(host.getLastJournalRecovery()).toMatchObject({
        kind: 'digest-divergence',
        rebuilt: true,
      });
      expect(host.getSessionForTests().events).toHaveLength(committed.length);
      expect(host.highestSeq()).toBe(OPENING_HEAD - 1);
      const batch = committed.slice(OPENING_HEAD);
      expect(batch.length).toBeGreaterThan(0);
      expect(
        (await store.listPendingPublications(matchId)).map((p) => [
          p.commandId,
          p.sequence,
        ]),
      ).toEqual(batch.map((event) => ['roll', event.sequence]));

      if (retry) {
        const published = await host.handleIntent(original);
        expect(published.map((message) => message.kind)).toEqual(
          batch.map(() => 'Event'),
        );
        expect(await store.getEvents(matchId)).toEqual(committed);
        await expectHostAtStoredHead(host, store, matchId);
      }
      const next = await host.handleIntent({
        ...intent('after-rebuild', matchId),
        intent: { kind: 'Concede', side: 'player' },
      });
      expect(next.filter((message) => message.kind === 'Error')).toEqual([]);
      expect(next.some((message) => message.kind === 'Event')).toBe(true);
      await expectHostAtStoredHead(host, store, matchId);
      expect(await store.listPendingPublications(matchId)).toEqual([]);
      const after = await store.getEvents(matchId);
      expect(after.slice(0, committed.length)).toEqual(committed);
      expect(await host.handleIntent(original)).toEqual([]);
      expect(await store.getEvents(matchId)).toEqual(after);
    },
  );

  it.each(['short read', 'different intent stamp'] as const)(
    'keeps the previous live head on a bad rebuild (%s)',
    async (fault) => {
      const matchId = 'bad-projection-rebuild';
      const host = await createHost(store, matchId);
      const original = intent('roll', matchId);
      const opening = await store.getEvents(matchId);
      const read = jest.spyOn(store, 'getEvents');
      matchJournalAuthority._setApplyCommittedForTests((live, batch) => {
        // The order stamp changes the payload without changing the state digest.
        read.mockResolvedValueOnce(
          fault === 'short read'
            ? opening
            : [
                ...opening,
                ...stampIntentIdOnNewEvents('different-order', batch),
              ],
        );
        return live;
      });
      try {
        expect(await host.handleIntent(original)).toEqual([
          expect.objectContaining({ kind: 'Error', code: 'INTERNAL_ERROR' }),
        ]);
      } finally {
        matchJournalAuthority._setApplyCommittedForTests(null);
        read.mockRestore();
      }
      expect(host.getLastJournalRecovery()).toMatchObject({
        kind: 'digest-divergence',
        rebuilt: false,
      });
      expect(host.getSessionForTests().events).toHaveLength(OPENING_HEAD);
      expect(await host.getEventsFromSeq(OPENING_HEAD)).toEqual([]);
      const stored = await store.getEvents(matchId);
      expect(stored.length).toBeGreaterThan(OPENING_HEAD);
      expect((await host.handleIntent(original)).length).toBe(
        stored.length - OPENING_HEAD,
      );
      expect(await store.getEvents(matchId)).toEqual(stored);
      await expectHostAtStoredHead(host, store, matchId);
    },
  );

  it('refuses a command id already journaled by another match before changing the second store', async () => {
    const other = await createHost(store, 'first-match');
    const host = await createHost(store, 'second-match');
    const first = await other.handleIntent(intent('shared-id', other.matchId));
    expect(first.some((message) => message.kind === 'Event')).toBe(true);
    expect(journalHead(other.matchId)).toBeGreaterThan(OPENING_HEAD);
    const result = await host.handleIntent(intent('shared-id', host.matchId));
    expect(await store.getCommandReceipt(host.matchId, 'shared-id')).toBeNull();
    expect(result).toEqual([
      expect.objectContaining({ kind: 'Error', code: 'INVALID_INTENT' }),
    ]);
    expect(await store.getEvents(host.matchId)).toHaveLength(OPENING_HEAD);
    expect(journalHead(host.matchId)).toBe(OPENING_HEAD);
    await expectHostAtStoredHead(host, store, host.matchId);
    const valid = await host.handleIntent(intent('fresh-id', host.matchId));
    expect(valid.some((message) => message.kind === 'Event')).toBe(true);
    await expectHostAtStoredHead(host, store, host.matchId);
  });

  it('rechecks global identity in the store even when two hosts admitted the same id', async () => {
    const first = await createHost(store, 'first-admitted');
    const second = await createHost(store, 'second-admitted');
    const id = 'concurrent-id';
    const request = intent(id, first.matchId);
    expect(
      (await first.handleIntent(request)).some((row) => row.kind === 'Event'),
    ).toBe(true);
    const otherHandle = new DurableMatchStore({ path: matchPath });
    try {
      const batch = (await store.getEvents(first.matchId)).slice(OPENING_HEAD);
      const result = await otherHandle.appendCommandBatch(second.matchId, {
        commandId: id,
        actorId: request.playerId,
        expectedRevision: OPENING_HEAD,
        events: batch.map((event) => ({ ...event, gameId: second.matchId })),
        intentFingerprint: 'second-request',
        journalAuthorityCommand: true,
      });
      expect(result).toMatchObject({
        kind: 'integrity-conflict',
        commandId: id,
      });
      expect(
        await otherHandle.getCommandReceipt(second.matchId, id),
      ).toBeNull();
      expect(matchJournalAuthority.getJournalMirrorFailureCount()).toBe(0);
      await expectHostAtStoredHead(second, store, second.matchId);
    } finally {
      otherHandle.close();
    }
  });

  it('reserves an id between the durable commit and the journal write for a different match', async () => {
    const first = await createHost(store, 'first-pending');
    const second = await createHost(store, 'second-pending');
    const command = intent('shared-before-mirror', first.matchId);
    mirrorMock.mockRejectedValueOnce(new Error('temporary mirror loss'));
    expect(storeFailure(await first.handleIntent(command))).toBeDefined();
    expect(journalHead(first.matchId)).toBe(OPENING_HEAD);
    const result = await second.handleIntent(
      intent('shared-before-mirror', second.matchId),
    );
    expect(result).toEqual([
      expect.objectContaining({ kind: 'Error', code: 'INVALID_INTENT' }),
    ]);
    expect(
      await store.getCommandReceipt(second.matchId, 'shared-before-mirror'),
    ).toBeNull();
    await expectHostAtStoredHead(second, store, second.matchId);
    expect(storeFailure(await first.handleIntent(command))).toBeUndefined();
    await expectHostAtStoredHead(first, store, first.matchId);
  });

  it('keeps a player from claiming the opening command of a future match', async () => {
    const host = await createHost(store, 'earlier-match');
    const reserved = 'create:later-match';
    expect(await host.handleIntent(intent(reserved, host.matchId))).toEqual([
      expect.objectContaining({ kind: 'Error', code: 'INVALID_INTENT' }),
    ]);
    expect(await store.getCommandReceipt(host.matchId, reserved)).toBeNull();
    const next = await createHost(store, 'later-match');
    await expectHostAtStoredHead(next, store, next.matchId);
  });

  it('an unavailable capability DB records its tripwire, fails closed, and heals on retry', async () => {
    const matchId = 'match-capability-unavailable';
    const host = await createHost(store, matchId);
    const readiness = store.isCapabilityDbAvailable;
    store.isCapabilityDbAvailable = () => false;

    const failed = await host.handleIntent(intent('lock-1', matchId));

    expect(storeFailure(failed)).toEqual(
      expect.objectContaining({
        reason: 'Command saved. Waiting for the match to synchronize.',
        recoveryAction: 'retry-committed-order',
      }),
    );
    expect(matchJournalAuthority.getJournalMirrorFailureCount()).toBe(1);
    const storedAfterFailure = (await store.getEvents(matchId)).length;

    const stillOffline = await host.handleIntent(intent('lock-1', matchId));
    expect(storeFailure(stillOffline)).toBeDefined();
    expect(host.getSessionForTests().events).toHaveLength(OPENING_HEAD);
    expect(journalHead(matchId)).toBe(OPENING_HEAD);

    store.isCapabilityDbAvailable = readiness;
    const retry = await host.handleIntent(intent('lock-1', matchId));

    expect(storeFailure(retry)).toBeUndefined();
    expect(journalHead(matchId)).toBe(storedAfterFailure);
  });

  it('a digest-only divergent retry fails before the journal and an identical retry heals', async () => {
    const matchId = 'match-divergent-retry';
    const host = await createHost(store, matchId);
    mirrorMock.mockRejectedValueOnce(new Error('first mirror failed'));
    await host.handleIntent(intent('lock-1', matchId));
    const getReceipt = store.getCommandReceipt.bind(store);
    store.getCommandReceipt = async (...args) => {
      const stored = await getReceipt(...args);
      return stored == null
        ? null
        : { ...stored, expectedPostStateDigest: 'divergent-digest' };
    };
    mirrorMock.mockClear();

    const divergent = await host.handleIntent(intent('lock-1', matchId));

    expect(storeFailure(divergent)).toEqual(
      expect.objectContaining({ reason: 'Unable to save the command.' }),
    );
    expect(storeFailure(divergent)).not.toHaveProperty('recoveryAction');
    expect(mirrorMock).not.toHaveBeenCalled();
    expect(journalHead(matchId)).toBe(OPENING_HEAD);

    store.getCommandReceipt = getReceipt;
    const identical = await host.handleIntent(intent('lock-1', matchId));

    expect(storeFailure(identical)).toBeUndefined();
    expect(journalHead(matchId)).toBe((await store.getEvents(matchId)).length);
  });

  it('a payload-tampered same-id retry fails before the journal', async () => {
    const matchId = 'match-payload-tamper-retry';
    const host = await createHost(store, matchId);
    mirrorMock.mockRejectedValueOnce(new Error('first mirror failed'));
    await host.handleIntent(intent('lock-1', matchId));
    const event = (await store.getEvents(matchId))[OPENING_HEAD];
    const db = new Database(matchPath);
    db.prepare(
      `UPDATE mp_match_events SET event_json = ?
       WHERE match_id = ? AND sequence = ?`,
    ).run(
      JSON.stringify({ ...event, payload: { divergent: true } }),
      matchId,
      event.sequence,
    );
    db.close();
    mirrorMock.mockClear();

    const retry = await host.handleIntent(intent('lock-1', matchId));

    expect(storeFailure(retry)).toEqual(
      expect.objectContaining({ reason: 'Unable to save the command.' }),
    );
    expect(storeFailure(retry)).not.toHaveProperty('recoveryAction');
    expect(mirrorMock).not.toHaveBeenCalled();
    expect(journalHead(matchId)).toBe(OPENING_HEAD);
  });

  it('an enabled-mode legacy match records a mirror failure but still commits and emits', async () => {
    const matchId = 'match-enabled-legacy-control';
    const host = await createHost(store, matchId, false);
    matchJournalAuthority._resetJournalMirrorFailuresForTests();
    mirrorMock.mockRejectedValueOnce(new Error('legacy mirror failed'));

    const result = await host.handleIntent(intent('lock-1', matchId));

    expect(host.isJournalAuthorityEnabled()).toBe(false);
    expect(result.some((message) => message.kind === 'Event')).toBe(true);
    expect(storeFailure(result)).toBeUndefined();
    expect(await store.getCommandReceipt(matchId, 'lock-1')).not.toBeNull();
    expect(matchJournalAuthority.getJournalMirrorFailureCount()).toBe(1);
  });

  it('logs a mirror failure once per match and reason, and counts every one', async () => {
    const warned = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const line = (matchId: string, reason: string) => [
      `[DurableMatchStore] match ${matchId} was saved but not copied to the journal: ${reason}`,
    ];
    const failCommand = async (matchId: string, reason: string) => {
      const sequence = (await store.getEvents(matchId)).length;
      mirrorMock.mockRejectedValueOnce(new Error(reason));
      const result = await store.appendCommandBatch(matchId, {
        commandId: `${matchId}-${sequence}`,
        actorId: 'host-player',
        expectedRevision: sequence,
        events: [
          {
            id: `${matchId}-event-${sequence}`,
            gameId: matchId,
            sequence,
            type: GameEventType.PhaseChanged,
            timestamp: nowIso(),
            turn: 1,
            phase: GamePhase.Movement,
            payload: {
              fromPhase: GamePhase.Initiative,
              toPhase: GamePhase.Movement,
            },
          },
        ],
        expectedPostStateDigest: null,
      });
      expect(result.kind).toBe('committed');
    };
    await createHost(store, 'match-a', false);
    await createHost(store, 'match-b', false);
    warned.mockClear();
    matchJournalAuthority._resetJournalMirrorFailuresForTests();

    await failCommand('match-a', 'disk full');
    await failCommand('match-a', 'disk full');
    await failCommand('match-a', 'locked');
    await failCommand('match-b', 'disk full');

    expect(warned.mock.calls).toEqual([
      line('match-a', 'disk full'),
      line('match-a', 'locked'),
      line('match-b', 'disk full'),
    ]);
    expect(matchJournalAuthority.getJournalMirrorFailureCount()).toBe(4);
  });

  it('an identical seed replay stays idempotent and diagnostic-clean', async () => {
    const matchId = 'match-seed-replay';
    await createHost(store, matchId);
    const opening = (await store.getEvents(matchId)).slice(0, OPENING_HEAD);
    matchJournalAuthority._resetJournalMirrorFailuresForTests();

    await store.seedJournalFromInitialEvents(matchId, opening);

    expect(journalHead(matchId)).toBe(OPENING_HEAD);
    expect(matchJournalAuthority.getJournalMirrorFailureCount()).toBe(0);
  });

  it('mode off keeps the committed command behavior and does not mirror', async () => {
    matchJournalAuthority._setCombatJournalAuthorityModeForTests('off');
    const matchId = 'match-mode-off-control';
    const host = await createHost(store, matchId);

    const result = await host.handleIntent(intent('lock-1', matchId));

    expect(storeFailure(result)).toBeUndefined();
    expect(await store.getCommandReceipt(matchId, 'lock-1')).not.toBeNull();
    expect(journalHead(matchId)).toBeNull();
  });
});
