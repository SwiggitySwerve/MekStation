/**
 * U95: the durable progression readers find the process match store's
 * database whichever module graph constructed that store.
 *
 * The match store lives in a globalThis slot (getDefaultMatchStore), and
 * in the running server the socket runtime's tsx graph constructs it at
 * boot, before Next's API graph asks for it. Once the campaign host
 * registry is shared too, an entry built by the API graph reads that
 * store through these readers. jest.isolateModules stands in for the
 * other graph's DurableMatchStore class.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { CoordinatedCorrectionSagaState } from '@/lib/multiplayer/server/history/CoordinatedCorrectionSagaTypes';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  createDurableCampaignProgressionReaders,
  readStrictCampaignLaunchPrecedence,
} from '../campaignProgressionReaders.durable';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import { COORDINATED_CORRECTION_SAGA_TABLE } from '../history/coordinatedCorrectionSagaRead';

const CAMPAIGN_ID = 'campaign-cross-graph';
const MATCH_ID = 'match-cross-graph';
const OUTCOME_ID = 'outcome-cross-graph';
const AT = '2026-09-26T00:00:00.000Z';

type DurableMatchStoreClass = typeof DurableMatchStore;

/** Loads DurableMatchStore in a fresh module graph and returns its class. */
function durableMatchStoreFromAnotherGraph(): DurableMatchStoreClass {
  let loaded: DurableMatchStoreClass | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = (
      require('../DurableMatchStore') as typeof import('../DurableMatchStore')
    ).DurableMatchStore;
  });
  if (!loaded)
    throw new Error('isolated DurableMatchStore load returned nothing');
  return loaded;
}

function matchMeta(): IMatchMeta {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host'],
    sideAssignments: [{ playerId: 'pid_host', side: 'player' }],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1',
  };
}

/** One inbox receipt on the campaign journal. */
function seedInboxOutcome(
  journal: Database.Database = getSQLiteService().getDatabase(),
): void {
  journal
    .prepare(
      `INSERT INTO campaign_combat_outcome_inbox
         (outcome_id, outcome_version, campaign_id, command_id, command_digest,
          first_stream_revision, last_stream_revision, first_commit_position,
          last_commit_position, received_at)
       VALUES (?, 1, ?, 'command-cross-graph', ?, 1, 1, 1, 1, ?)`,
    )
    .run(OUTCOME_ID, CAMPAIGN_ID, 'c'.repeat(64), AT);
}

/** One inbox receipt on the journal and one open correction saga on the match store. */
async function seedPendingCorrection(store: DurableMatchStore): Promise<void> {
  seedInboxOutcome();
  await seedCorrectionSaga(store);
}

/** One open correction saga on the match store, in the table as it was saved. */
async function seedCorrectionSaga(store: DurableMatchStore): Promise<void> {
  await store.createMatch(matchMeta());
  store.getDatabase().exec(`
    CREATE TABLE ${COORDINATED_CORRECTION_SAGA_TABLE} (
      match_id TEXT NOT NULL, outcome_id TEXT NOT NULL,
      outcome_version INTEGER NOT NULL, target_revision INTEGER NOT NULL,
      state TEXT NOT NULL, blocked_reason TEXT,
      source_recorded_at TEXT NOT NULL, manifest_sealed_at TEXT,
      target_recorded_at TEXT, updated_at TEXT NOT NULL,
      candidate_branch_id TEXT,
      PRIMARY KEY (match_id, outcome_id, outcome_version)
    )`);
  addCorrectionSaga(store, 1, 'source-recorded');
}

function addCorrectionSaga(
  store: DurableMatchStore,
  version: number,
  state: CoordinatedCorrectionSagaState,
): void {
  store
    .getDatabase()
    .prepare(
      `INSERT INTO ${COORDINATED_CORRECTION_SAGA_TABLE}
         (match_id, outcome_id, outcome_version, target_revision, state,
          source_recorded_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, ?)`,
    )
    .run(MATCH_ID, OUTCOME_ID, version, state, AT, AT);
}

describe('durable progression readers across module graphs', () => {
  let dir: string;
  let store: DurableMatchStore | null = null;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'campaign-readers-cross-graph-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
  });

  afterEach(async () => {
    store?.close();
    store = null;
    _resetDefaultMatchStore();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('reads the pending saga from a match store this graph constructed', async () => {
    store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
    _setDefaultMatchStoreForTests(store);
    await seedPendingCorrection(store);

    const saga =
      createDurableCampaignProgressionReaders().readSagaForCampaign(
        CAMPAIGN_ID,
      );

    expect(saga?.outcomeId).toBe(OUTCOME_ID);
    expect(saga?.state).toBe('source-recorded');
  });

  it('reads the pending saga from a match store another graph constructed', async () => {
    const OtherGraphDurableMatchStore = durableMatchStoreFromAnotherGraph();
    expect(OtherGraphDurableMatchStore).not.toBe(DurableMatchStore);
    store = new OtherGraphDurableMatchStore({
      path: path.join(dir, 'matches.db'),
    });
    _setDefaultMatchStoreForTests(store);
    await seedPendingCorrection(store);

    const saga =
      createDurableCampaignProgressionReaders().readSagaForCampaign(
        CAMPAIGN_ID,
      );

    expect(saga?.outcomeId).toBe(OUTCOME_ID);
    expect(saga?.state).toBe('source-recorded');
  });

  it('strict launch precedence tells known absence from a hidden read failure', async () => {
    const journal = getSQLiteService().getDatabase();
    const strict = () =>
      readStrictCampaignLaunchPrecedence(journal, CAMPAIGN_ID);
    const legacy = () =>
      createDurableCampaignProgressionReaders().readSagaForCampaign(
        CAMPAIGN_ID,
      );

    // No inbox outcome: known absence.
    expect(strict()).toEqual({ kind: 'clear' });
    seedInboxOutcome();
    // An outcome whose match store holds no durable saga evidence.
    expect(strict()).toEqual({ kind: 'unavailable' });
    expect(legacy()).toBeNull();

    store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
    _setDefaultMatchStoreForTests(store);
    // The lazily created saga table does not exist yet: known absence.
    expect(strict()).toEqual({ kind: 'clear' });
    expect(
      store
        .getDatabase()
        .prepare(`SELECT 1 FROM sqlite_master WHERE name = ?`)
        .get(COORDINATED_CORRECTION_SAGA_TABLE),
    ).toBeUndefined();
    await seedCorrectionSaga(store);
    expect(strict()).toEqual({ kind: 'blocked', reason: 'correction-pending' });
    // The latest version decides.
    addCorrectionSaga(store, 2, 'completed');
    expect(strict()).toEqual({ kind: 'clear' });

    store.close();
    store = null;
    expect(strict()).toEqual({ kind: 'unavailable' });
    expect(legacy()).toBeNull();

    journal.exec('DROP TABLE campaign_combat_outcome_inbox');
    expect(strict()).toEqual({ kind: 'unavailable' });
    expect(legacy()).toBeNull();
  });
});
