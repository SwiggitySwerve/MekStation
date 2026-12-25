/**
 * Pilot battle records persist through the real PUT handler, `PilotService`,
 * `PilotRepository` and SQLite (row 2.3.13 PR3a, ruling P5).
 *
 * `IPilot.battleRecords` is the career record a pilot's stats derive from.
 * The award save chain PUTs `{ awards, battleRecords }`; an update that
 * silently dropped `battleRecords` (as it once dropped `awards`) would lose
 * every record on the next list load.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IPilotBattleRecord } from '@/types/pilot';

import pilotByIdHandler from '@/pages/api/pilots/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { DEFAULT_PILOT_SKILLS, PilotType } from '@/types/pilot';

const RECORDS: readonly IPilotBattleRecord[] = [
  {
    matchId: 'match-1',
    campaignId: 'campaign-1',
    contractId: 'contract-1',
    scenarioId: null,
    appliedOn: '3025-06-01T00:00:00.000Z',
    kills: 2,
    damageDealt: 40,
    damageReceived: 12,
    survived: true,
    result: 'victory',
  },
  {
    matchId: 'match-2',
    campaignId: 'campaign-1',
    contractId: null,
    scenarioId: 'scenario-9',
    appliedOn: '3025-06-04T00:00:00.000Z',
    kills: 0,
    damageDealt: 3,
    damageReceived: 50,
    survived: false,
    result: 'defeat',
  },
];

async function putPilot(id: string, body: unknown): Promise<number> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id },
    body: body as Record<string, unknown>,
  });
  await pilotByIdHandler(req, res);
  return res._getStatusCode();
}

describe('PilotRepository battle records', () => {
  let dir: string;
  let dbPath: string;

  const reopen = (): void => {
    resetSQLiteService();
    resetPilotRepository();
    resetPilotService();
    getSQLiteService({ path: dbPath }).initialize();
  };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'pilot-battle-records-'));
    dbPath = path.join(dir, 'test.db');
    reopen();
  });

  afterEach(async () => {
    resetSQLiteService();
    resetPilotRepository();
    resetPilotService();
    await rm(dir, { recursive: true, force: true });
  });

  const createPilot = (): string => {
    const result = getPilotRepository().create({
      identity: { name: 'Ace' },
      type: PilotType.Persistent,
      skills: DEFAULT_PILOT_SKILLS,
    });
    expect(result.success).toBe(true);
    return result.id!;
  };

  it('T1: a PUT through the real handler stores the records, and a reload reads them back', async () => {
    const id = createPilot();

    expect(await putPilot(id, { awards: [], battleRecords: RECORDS })).toBe(
      200,
    );

    reopen();
    expect(getPilotRepository().getById(id)?.battleRecords).toEqual(RECORDS);
    expect(getPilotRepository().list()[0].battleRecords).toEqual(RECORDS);
  });

  it('adds what a page sends to what a day it does not know of has stored', async () => {
    const id = createPilot();
    const award = (awardId: string, timesEarned: number) => ({
      awardId,
      earnedAt: '3025-06-01T00:00:00.000Z',
      context: {},
      timesEarned,
    });
    getPilotRepository().update(id, {
      awards: [award('day', 1), award('both', 2)],
      battleRecords: [RECORDS[0]],
    });

    const page = {
      awards: [award('both', 1), award('page', 1)],
      battleRecords: [RECORDS[1]],
    };
    expect(await putPilot(id, page)).toBe(200);
    expect(await putPilot(id, page)).toBe(200);

    const pilot = getPilotRepository().getById(id);
    expect(pilot?.awards).toEqual([
      award('day', 1),
      award('both', 2),
      award('page', 1),
    ]);
    expect(pilot?.battleRecords).toEqual(RECORDS);
  });

  it('reads a new pilot as having no records', () => {
    const id = createPilot();
    expect(getPilotRepository().getById(id)?.battleRecords).toEqual([]);
  });

  it('leaves the records alone when an update does not name them', () => {
    const id = createPilot();
    getPilotRepository().update(id, { battleRecords: RECORDS });

    getPilotRepository().update(id, { wounds: 2, awards: [] });

    expect(getPilotRepository().getById(id)?.battleRecords).toEqual(RECORDS);
  });

  it('reads a pilot saved before the column existed as having no records', () => {
    resetSQLiteService();
    const version = MIGRATIONS.find(
      (m) => m.name === 'pilot_battle_records',
    )?.version;
    expect(version).toBeDefined();
    const legacy = new Database(path.join(dir, 'legacy.db'));
    legacy.exec(`CREATE TABLE IF NOT EXISTS migrations (
      version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`);
    for (const migration of MIGRATIONS) {
      if (migration.version >= version!) continue;
      if (typeof migration.up === 'string') legacy.exec(migration.up);
      else migration.up(legacy);
      legacy
        .prepare(
          'INSERT INTO migrations (version, name, applied_at) VALUES (?, ?, ?)',
        )
        .run(migration.version, migration.name, 'then');
    }
    legacy
      .prepare(
        `INSERT INTO pilots (id, name, type, status, gunnery, piloting, created_at, updated_at)
         VALUES ('pilot-old', 'Old Hand', 'persistent', 'active', 4, 5, 'then', 'then')`,
      )
      .run();
    legacy.close();
    dbPath = path.join(dir, 'legacy.db');

    reopen();

    expect(getPilotRepository().getById('pilot-old')?.battleRecords).toEqual(
      [],
    );
    getPilotRepository().update('pilot-old', { battleRecords: RECORDS });
    expect(getPilotRepository().getById('pilot-old')?.battleRecords).toEqual(
      RECORDS,
    );
  });
});
