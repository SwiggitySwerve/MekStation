/**
 * A match's journal stream is seeded when the match is created, so a head
 * exists before any command batch commits. In `enabled` mode a commit reads
 * the head, so without the seed the journal would miss its opening events
 * and nothing would record that.
 *
 * The final row arranges a legacy log without journal rows or a seed
 * receipt. The derived-head reader reports its absence without inventing
 * a prefix; a read alone never retro-seeds that stream.
 *
 * Every fixture selects its mode explicitly; none relies on the shipped
 * default. A pre-cutover log without journal rows is arranged separately.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { CombatJournalAuthorityMode } from '@/lib/multiplayer/server/matchJournalAuthority';

import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import {
  _resetJournalMirrorFailuresForTests,
  _setCombatJournalAuthorityModeForTests,
  getJournalMirrorFailureCount,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { type IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { DurableMatchStore } from '../DurableMatchStore';
import { deriveMatchJournalAuthorityStartedHead } from '../matchJournalAuthorityStartedDerived';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import {
  AT,
  atlasDuelMeta,
  persistCustomAtlas,
} from './customAtlasDuel.test-helpers';
import { createPersistedHost } from './matchHostPersistence.test-helpers';

const MATCH_ID = 'match-create-path-seed';
const STREAM = { streamType: 'match', streamId: MATCH_ID } as const;
/** `GameCreated` + `GameStarted`: the engine's whole opening log. */
const OPENING_EVENT_COUNT = 2;

let sqliteDir = '';
let campaignPath = '';
let unitRef = '';
let store: DurableMatchStore | undefined;

function primary(): Database.Database {
  return getSQLiteService().getDatabase();
}

/** The production create path: the real host factory on a real store. */
async function createHost(mode: CombatJournalAuthorityMode) {
  _setCombatJournalAuthorityModeForTests(mode);
  const bootstrap = await buildMatchHostBootstrapFromMeta(
    atlasDuelMeta(MATCH_ID, 'seed', unitRef),
  );
  return createPersistedHost(() =>
    ServerMatchHost.create(MATCH_ID, store!, bootstrap),
  );
}

function head() {
  const db = primary();
  return readEffectiveStreamHead(
    db,
    new SQLiteEventHistoryBranchStore(db),
    STREAM,
  );
}

function journalEventIds(): readonly string[] {
  const db = new Database(campaignPath, { fileMustExist: true });
  try {
    return (
      db
        .prepare(
          `SELECT event_id AS eventId FROM event_journal_events
            WHERE stream_type = ? AND stream_id = ?
            ORDER BY commit_position`,
        )
        .all(STREAM.streamType, STREAM.streamId) as readonly {
        eventId: string;
      }[]
    ).map((row) => row.eventId);
  } finally {
    db.close();
  }
}

/** The head the match LOG implies: one revision for each event it holds. */
async function storeDerivedHeadRevision(): Promise<number> {
  const events = await store!.getEvents(MATCH_ID);
  return events.length;
}

beforeEach(async () => {
  sqliteDir = await mkdtemp(path.join(tmpdir(), 'match-create-seed-'));
  campaignPath = path.join(sqliteDir, 'mekstation.db');
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: campaignPath }).initialize();
  _resetJournalMirrorFailuresForTests();
  unitRef = persistCustomAtlas(
    'AS7-CREATE-SEED',
    'Create Seed',
    'create-path seed fixture',
  );
  store = new DurableMatchStore({
    path: path.join(sqliteDir, 'multiplayer-matches.db'),
    capabilityDb: primary,
  });
  await store.createMatch(atlasDuelMeta(MATCH_ID, 'seed', unitRef));
});

afterEach(async () => {
  _setCombatJournalAuthorityModeForTests(null);
  _resetJournalMirrorFailuresForTests();
  store?.close();
  store = undefined;
  resetUnitRepository();
  resetSQLiteService();
  await rm(sqliteDir, { recursive: true, force: true });
});

describe('the create path seeds the match journal stream', () => {
  it('leaves the journal head equal to the store-derived head', async () => {
    await createHost('enabled');

    expect(await storeDerivedHeadRevision()).toBe(OPENING_EVENT_COUNT);
    expect(head()).toMatchObject({
      branchId: MATCH_BASELINE_BRANCH_ID,
      revision: OPENING_EVENT_COUNT,
    });
    expect(journalEventIds()).toEqual([
      `create:${MATCH_ID}:0`,
      `create:${MATCH_ID}:1`,
    ]);
    // A successful seed records no mirror-failure diagnostic.
    expect(getJournalMirrorFailureCount()).toBe(0);
  });

  it('lets the enabled consult accept the first commit with no missing prefix', async () => {
    await createHost('enabled');
    const [opening] = await store!.getEvents(MATCH_ID);

    // Without the seed the head is 0 while the log is at 2, and the batch would
    // land at revision 1 with the opening silently absent.
    const committed = await store!.appendCommandBatch!(MATCH_ID, {
      commandId: 'cmd-first',
      actorId: 'p1',
      expectedRevision: OPENING_EVENT_COUNT,
      events: [
        { ...opening, id: 'evt-first', sequence: OPENING_EVENT_COUNT },
      ] as readonly IGameEvent[],
      expectedPostStateDigest: 'first-digest',
    });

    expect(committed.kind).toBe('committed');
    expect(journalEventIds()).toEqual([
      `create:${MATCH_ID}:0`,
      `create:${MATCH_ID}:1`,
      'cmd-first:0',
    ]);
    expect(head().revision).toBe(OPENING_EVENT_COUNT + 1);
    expect(getJournalMirrorFailureCount()).toBe(0);
  });

  it('seeds nothing at all while the cutover mode is off', async () => {
    await createHost('off');

    expect((await store!.getEvents(MATCH_ID)).length).toBe(OPENING_EVENT_COUNT);
    expect(journalEventIds()).toEqual([]);
    expect(deriveMatchJournalAuthorityStartedHead(store!, MATCH_ID)).toEqual({
      kind: 'not-started',
    });
  });

  it('reports a match created before this change rather than seeding it', async () => {
    // A log written event by event has no journal rows and is never seeded.
    _setCombatJournalAuthorityModeForTests('enabled');
    for (let sequence = 0; sequence < OPENING_EVENT_COUNT; sequence += 1) {
      await store!.appendEvent(MATCH_ID, {
        id: `legacy-${sequence}`,
        gameId: MATCH_ID,
        sequence,
        type: 'phase_changed',
        timestamp: AT,
        turn: 1,
        phase: 'movement',
        payload: { fromPhase: 'initiative', toPhase: 'movement' },
      } as unknown as IGameEvent);
    }

    expect(await storeDerivedHeadRevision()).toBe(OPENING_EVENT_COUNT);
    expect(journalEventIds()).toEqual([]);
    expect(deriveMatchJournalAuthorityStartedHead(store!, MATCH_ID)).toEqual({
      kind: 'not-started',
    });
    // The disagreement stays visible: head 0 against a log at 2.
    expect(head().revision).toBe(0);
  });
});
