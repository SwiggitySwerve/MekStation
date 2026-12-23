/**
 * Pilot awards persist through the real repository and SQLite.
 *
 * `IPilot.awards` is the authoritative award record (advisor ruling Q2,
 * 2026-12-09). The day commit PUTs `{ awards }` and then reloads the vault
 * from SQLite, so an update that silently drops `awards` wipes every grant
 * and the next monthly tick grants the same awards again.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IPilotAward } from '@/types/award/AwardInterfaces';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';
import { DEFAULT_PILOT_SKILLS, PilotType } from '@/types/pilot';

import { getPilotRepository, resetPilotRepository } from '../PilotRepository';

const AWARDS: readonly IPilotAward[] = [
  {
    awardId: 'first-blood',
    earnedAt: '3025-06-01T00:00:00.000Z',
    context: { campaignId: 'campaign-1' },
    timesEarned: 1,
  },
  {
    awardId: 'survivor',
    earnedAt: '3025-07-01T00:00:00.000Z',
    context: { campaignId: 'campaign-1', data: { streak: 5 } },
    timesEarned: 2,
  },
];

describe('PilotRepository awards', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'pilot-awards-'));
    dbPath = path.join(dir, 'test.db');
    resetSQLiteService();
    resetPilotRepository();
  });

  afterEach(async () => {
    resetSQLiteService();
    resetPilotRepository();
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

  it('writes awards on update and reads them back after a reload', () => {
    getSQLiteService({ path: dbPath }).initialize();
    const id = createPilot();

    expect(getPilotRepository().update(id, { awards: AWARDS })).toEqual({
      success: true,
      id,
    });

    // A fresh service and repository: the awards come from the file.
    resetSQLiteService();
    resetPilotRepository();
    getSQLiteService({ path: dbPath }).initialize();
    expect(getPilotRepository().getById(id)?.awards).toEqual(AWARDS);
    expect(getPilotRepository().list()[0].awards).toEqual(AWARDS);
  });

  it('reads a new pilot as having no awards', () => {
    getSQLiteService({ path: dbPath }).initialize();
    const id = createPilot();

    expect(getPilotRepository().getById(id)?.awards).toEqual([]);
  });

  it('leaves awards alone when an update does not name them', () => {
    getSQLiteService({ path: dbPath }).initialize();
    const id = createPilot();
    getPilotRepository().update(id, { awards: AWARDS });

    getPilotRepository().update(id, { wounds: 2 });

    expect(getPilotRepository().getById(id)?.awards).toEqual(AWARDS);
  });

  it('reads a pilot saved before the awards column existed as having no awards', () => {
    // A database built by the runner up to the migration before awards.
    const awardsVersion = MIGRATIONS.find(
      (m) => m.name === 'pilot_awards',
    )?.version;
    expect(awardsVersion).toBeDefined();
    const legacy = new Database(dbPath);
    legacy.exec(`CREATE TABLE IF NOT EXISTS migrations (
      version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`);
    for (const migration of MIGRATIONS) {
      if (migration.version >= awardsVersion!) continue;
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

    getSQLiteService({ path: dbPath }).initialize();

    expect(getPilotRepository().getById('pilot-old')?.awards).toEqual([]);
    getPilotRepository().update('pilot-old', { awards: AWARDS });
    expect(getPilotRepository().getById('pilot-old')?.awards).toEqual(AWARDS);
  });
});
