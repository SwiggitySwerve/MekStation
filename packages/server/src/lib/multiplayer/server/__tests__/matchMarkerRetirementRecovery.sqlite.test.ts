/**
 * Recovery has ONE source of "started": the mirrored journal head. The
 * `mp_journal_authority_started` marker is not read, and an unreadable head
 * answers `legacy-compatible`.
 *
 * An unreadable head cannot be refused on the admission record
 * (`mp_journal_authority_baseline`): `DurableMatchStore.mirrorCommittedBatch`
 * returns early when `isCapabilityDbAvailable()` is false, so a match can be
 * admitted at mode `enabled` and never journal a row, and it must stay
 * readable.
 *
 * Two temp-file SQLite databases opened the way production opens them (match
 * db + campaign capability db): the capability-db-closed state these rows turn
 * on does not exist in a fake.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type {
  IMatchJournalAuthorityBaseline,
  IMatchJournalAuthorityStarted,
} from '@/lib/multiplayer/server/matchJournalAuthority';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import {
  MATCH_BASELINE_BRANCH_ID,
  MATCH_BASELINE_FIRST_GENERATION,
  digestRetainedMatchHistory,
} from '@/lib/multiplayer/server/matchAuthorityBaseline';
import {
  _resetJournalMirrorFailuresForTests,
  _setCombatJournalAuthorityModeForTests,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { type IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import {
  selectRecoveredMatchRollbackReader,
  ServerMatchHost,
} from '../ServerMatchHost';
import { digestCommandPostState } from '../ServerMatchHostDecision';

const MATCH_ID = 'match-marker-retirement';
const AT = '2026-09-15T00:00:00.000Z';

function meta(): IMatchMeta {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
  };
}

function twoSidedRoster(): IGameUnit[] {
  return [
    {
      id: 'retire-player',
      name: 'retire-player',
      side: GameSide.Player,
      unitRef: 'retire-player',
      pilotRef: 'retire-player-pilot',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'retire-opponent',
      name: 'retire-opponent',
      side: GameSide.Opponent,
      unitRef: 'retire-opponent',
      pilotRef: 'retire-opponent-pilot',
      gunnery: 4,
      piloting: 5,
    },
  ] as IGameUnit[];
}

/** The one-time fact the OLD (still-off) task-2.3/2.4 path writes. */
function startedMarker(
  lastRevision: number,
  branchId: string = MATCH_BASELINE_BRANCH_ID,
): IMatchJournalAuthorityStarted {
  return {
    matchId: MATCH_ID,
    commandId: 'cmd-1',
    firstRevision: lastRevision - 1,
    lastRevision,
    head: {
      streamType: 'match',
      streamId: MATCH_ID,
      branchId,
      revision: lastRevision,
      digest: 'd'.repeat(64),
      effectiveGeneration: MATCH_BASELINE_FIRST_GENERATION,
    },
    committedAt: AT,
  };
}

/**
 * The admission record `resolveJournalAuthorityForNewMatch` inserts,
 * built over the same events the host's constructor would have seen.
 * `headFromLegacyEvents` is module-private to ServerMatchHost, so its
 * shape is reproduced here rather than exported for a test.
 */
function admissionBaseline(
  events: readonly IGameEvent[],
): IMatchJournalAuthorityBaseline {
  return {
    streamType: 'match',
    streamId: MATCH_ID,
    branchId: MATCH_BASELINE_BRANCH_ID,
    revision: events.length > 0 ? events[events.length - 1].sequence : -1,
    digest: digestRetainedMatchHistory(events),
    effectiveGeneration: MATCH_BASELINE_FIRST_GENERATION,
  };
}

let dir = '';
let matchDbPath = '';
let store: DurableMatchStore;

function openCampaign(): void {
  getSQLiteService({ path: path.join(dir, 'mekstation.db') }).initialize();
}

function openStore(): DurableMatchStore {
  return new DurableMatchStore({
    path: matchDbPath,
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
}

/** Reopen the match file with NO capability database behind it. */
function reopenWithoutCapabilityDb(): void {
  store.close();
  resetSQLiteService();
  store = new DurableMatchStore({ path: matchDbPath });
  expect(store.isCapabilityDbAvailable()).toBe(false);
}

function sessionFrom(events: readonly IGameEvent[]): InteractiveSession {
  return InteractiveSession.fromHydratedSession(
    hydrateGameSessionFromEvents(MATCH_ID, [...events]),
    { random: new SeededRandom(42) },
  );
}

async function recoverySession(): Promise<InteractiveSession> {
  return sessionFrom(await store.getEvents(MATCH_ID));
}

/**
 * A real opening log (GameCreated + first phase), minted on a throwaway
 * in-memory store so the events are the host's own rather than a
 * hand-rolled shape hydration would reject. Returned verbatim: the
 * mirror strips the explicitly-undefined properties these carry.
 */
async function openingEvents(): Promise<IGameEvent[]> {
  const scratch = new InMemoryMatchStore({ quiet: true });
  await scratch.createMatch(meta());
  ServerMatchHost.create(MATCH_ID, scratch, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    randomSeed: 42,
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: twoSidedRoster(),
    diceSeed: 42,
  });
  const deadline = Date.now() + 2000;
  while ((await scratch.getEvents(MATCH_ID)).length < 2) {
    if (Date.now() > deadline) {
      throw new Error('initial events did not persist');
    }
    await Promise.resolve();
  }
  return [...(await scratch.getEvents(MATCH_ID))];
}

/**
 * The create path exactly as production runs it: persist the opening
 * events one at a time, then seed the journal stream from them.
 */
async function createAndSeed(): Promise<IGameEvent[]> {
  const events = await openingEvents();
  for (const event of events) await store.appendEvent(MATCH_ID, event);
  await store.seedJournalFromInitialEvents!(MATCH_ID, events);
  return events;
}

/** Commit the stream's first batch through the real store path. */
async function commitFirstBatch(
  events: readonly IGameEvent[],
  started?: IMatchJournalAuthorityStarted,
): Promise<void> {
  const projected = sessionFrom(events);
  const result = await store.appendCommandBatch!(MATCH_ID, {
    commandId: 'cmd-1',
    actorId: 'p1',
    expectedRevision: events[0].sequence,
    events: [...events],
    expectedPostStateDigest: digestCommandPostState(projected.getSession()),
    ...(started ? { journalAuthorityStarted: started } : {}),
  });
  expect(result.kind).toBe('committed');
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'marker-retirement-'));
  matchDbPath = path.join(dir, 'multiplayer-matches.db');
  resetSQLiteService();
  openCampaign();
  _resetJournalMirrorFailuresForTests();
  _setCombatJournalAuthorityModeForTests('off');
  store = openStore();
  await store.createMatch(meta());
});

afterEach(async () => {
  _setCombatJournalAuthorityModeForTests(null);
  _resetJournalMirrorFailuresForTests();
  store.close();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('recovery has one source of started after the marker retires', () => {
  it('ignores the marker when the head is unreadable, rather than starting from it', async () => {
    // The marker names a branch the mirror never installed; closing the
    // capability database must not make it the served head.
    _setCombatJournalAuthorityModeForTests('enabled');
    const events = await openingEvents();
    await commitFirstBatch(events, startedMarker(events.length - 1, 'stale'));
    const session = await recoverySession();
    reopenWithoutCapabilityDb();
    expect(
      (await store.getJournalAuthorityStarted(MATCH_ID))?.head.branchId,
    ).toBe('stale');

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(decision).toEqual({ kind: 'legacy-compatible' });
  });

  it('still selects the legacy reader for an admitted match whose head is unreadable', async () => {
    // Admission is not mirroring: this match was admitted at mode enabled and then
    // recovered with no campaign database, so it has an admission
    // record and no readable journal state of any kind. Refusing here
    // would block a legitimately legacy-readable configuration, so the
    // legacy answer stands until a durable per-match migration state
    // can tell "admitted and mirrored" from "admitted and never
    // journalled".
    _setCombatJournalAuthorityModeForTests('enabled');
    const events = await createAndSeed();
    store.insertJournalAuthorityBaseline(admissionBaseline(events));
    const session = await recoverySession();
    reopenWithoutCapabilityDb();
    expect(store.getJournalAuthorityBaseline(MATCH_ID)).not.toBeNull();

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(decision).toEqual({ kind: 'legacy-compatible' });
  });

  it('ignores the marker when no head exists, because the marker is not a source of started', async () => {
    // Nothing mirrored (mode off), so the marker is the only record
    // claiming this stream started, and it does not count.
    const events = await openingEvents();
    await commitFirstBatch(events, startedMarker(events.length - 1));
    const session = await recoverySession();
    expect(await store.getJournalAuthorityStarted(MATCH_ID)).not.toBeNull();

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(decision).toEqual({ kind: 'legacy-compatible' });
  });

  it('still selects the journal reader from the mirrored head it can read', async () => {
    // The guard that keeps the retirement from being "refuse, or fall
    // back to legacy, everywhere": a readable head is still the answer,
    // and it is reached with no marker written anywhere.
    _setCombatJournalAuthorityModeForTests('enabled');
    await commitFirstBatch(await openingEvents());
    const session = await recoverySession();
    expect(await store.getJournalAuthorityStarted(MATCH_ID)).toBeNull();

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(decision).toEqual(
      expect.objectContaining({
        kind: 'journal-compatible',
        head: expect.objectContaining({
          streamType: 'match',
          streamId: MATCH_ID,
          branchId: MATCH_BASELINE_BRANCH_ID,
          effectiveGeneration: MATCH_BASELINE_FIRST_GENERATION,
        }),
      }),
    );
  });

  it('selects the journal reader for a seeded match with no later command', async () => {
    // The opening batch is recorded as create:<matchId> before mirroring,
    // and its receipt carries the opening post-state digest, so the seeded
    // head is commit-ready.
    _setCombatJournalAuthorityModeForTests('enabled');
    const events = await createAndSeed();
    store.insertJournalAuthorityBaseline(admissionBaseline(events));
    const session = await recoverySession();

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(decision).toEqual(
      expect.objectContaining({ kind: 'journal-compatible' }),
    );
  });
});
