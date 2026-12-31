/**
 * A campaign saved before campaigns had a shared log gets one, after a backup,
 * through the real routes; and it can go back to that backup.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignBackupResponse } from '@/types/campaign/CampaignBackup';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { readNewestCampaignBackup } from '@/lib/campaign/authority/campaignBackupFiles';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import idHandler from '@/pages/api/campaigns/[id]';
import sharedLogHandler from '@/pages/api/campaigns/[id]/shared-log';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getPilotRepository, getPilotService } from '@/services/pilots';
import {
  APART_FROM_LOG_HEADER,
  NO_SHARED_LOG_HEADER,
} from '@/types/campaign/CampaignBackup';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotType } from '@/types/pilot';

let mockJournal = false;
jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  isCampaignJournalAuthorityEnabled: () => mockJournal,
}));
const mockLive = jest.fn();
const mockMeta = jest.fn();
// The hosts are told by each test; the turns are the registry's own.
jest.mock('@/lib/multiplayer/server/CampaignHostRegistry', () => {
  const { CampaignHostRegistry } = jest.requireActual<
    typeof import('@/lib/multiplayer/server/CampaignHostRegistry')
  >('@/lib/multiplayer/server/CampaignHostRegistry');
  const registry = new CampaignHostRegistry();
  registry.hasEnded = async () => false;
  return {
    getCampaignHostRegistry: () => ({
      liveEntryFor: mockLive,
      getOrCreate: async () => null,
      withRoomAttachment: registry.withRoomAttachment,
      inTurn: registry.inTurn,
      inTurnAfterHosts: registry.inTurnAfterHosts,
    }),
  };
});
jest.mock('@/lib/multiplayer/server/getDefaultMatchStore', () => ({
  getDefaultMatchStore: () => ({ getMatchMeta: mockMeta }),
}));

const ID = 'old/campaign';
let folder: string;
let pilotId: string;

beforeEach(() => {
  mockJournal = false;
  mockLive.mockReset().mockReturnValue(null);
  mockMeta.mockReset();
  folder = fs.mkdtempSync(path.join(tmpdir(), 'shared-log-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(folder, 'mekstation.db') }).initialize();
  pilotId = getPilotService().createPilot({
    identity: { name: 'Natasha' },
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
  }).id!;
});
afterEach(() => {
  jest.restoreAllMocks();
  resetSQLiteService();
  fs.rmSync(folder, { recursive: true, force: true });
});

const db = () => getSQLiteService().getDatabase();
const row = () => db().prepare('SELECT * FROM campaigns').all();
const entries = () =>
  db()
    .prepare('SELECT count(*) FROM event_journal_events WHERE stream_id = ?')
    .pluck()
    .get(ID);
const marker = () => readCampaignMigrationMarker(ID).kind;
const backupFolder = () => path.join(folder, 'campaign-backups');
const backups = () =>
  fs.existsSync(backupFolder()) ? fs.readdirSync(backupFolder()) : [];

async function call<T>(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  method: 'GET' | 'PUT' | 'POST',
  body?: unknown,
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id: ID },
    ...(body ? { body: body as Body } : {}),
  });
  await handler(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as T,
    headers: res._getHeaders(),
  };
}
const record = (): SerializedCampaign => {
  const read = readCampaign(ID);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};
const add = () =>
  call<ICampaignBackupResponse>(sharedLogHandler, 'POST', { action: 'add' });
const restore = (baseVersion = record().version) =>
  call<{ error?: string }>(sharedLogHandler, 'POST', {
    action: 'restore',
    baseVersion,
  });

async function put(
  change: (body: SerializedCampaign['body']) => SerializedCampaign['body'],
): Promise<void> {
  const now = record();
  const saved = await call(idHandler, 'PUT', {
    envelope: { ...now, body: change(now.body) },
    baseVersion: now.version,
  });
  expect(saved).toMatchObject({ status: 200 });
}

/** A campaign as a version without shared logs saved it. */
async function saveOldCampaign(fits = true): Promise<void> {
  const campaign = buildPopulatedCampaign();
  const root = campaign.forces.get(campaign.rootForceId)!;
  const envelope = buildSerializedCampaign(
    {
      ...campaign,
      id: ID,
      ...(fits && {
        forces: new Map([
          [root.id, { ...root, unitIds: ['unit-a'], subForceIds: [] }],
        ]),
      }),
    },
    'device',
    1,
    {
      campaignId: ID,
      units: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
      pilots: [
        {
          pilotId,
          pilotName: 'Natasha',
          primaryRole: CampaignPersonnelRole.PILOT,
          status: CampaignPilotStatus.Active,
          wounds: 0,
          xp: 0,
          campaignXpEarned: 0,
          campaignKills: 0,
          campaignMissions: 0,
          recoveryTime: 0,
        } as never,
      ],
    },
  );
  const saved = await call(idHandler, 'PUT', { envelope, baseVersion: 0 });
  expect(saved.status).toBe(200);
  mockJournal = true;
}

it('backs the campaign up, adds one log and changes nothing else', async () => {
  await saveOldCampaign();
  const [before, body] = [row(), record().body];
  expect(marker()).toBe('not_found');
  const opened = await call(idHandler, 'GET');
  expect(opened.headers).toHaveProperty(NO_SHARED_LOG_HEADER.toLowerCase());
  // It can still get one, so no page may keep the room off it.
  expect(opened.headers).not.toHaveProperty(
    APART_FROM_LOG_HEADER.toLowerCase(),
  );

  const answer = await add();
  expect(answer.status).toBe(200);
  expect(backups()).toHaveLength(1);
  expect(backups()[0]).toMatch(/^old_campaign--\d{4}-/);
  expect(answer.body.backup?.file).toBe(
    path.join(backupFolder(), backups()[0]),
  );
  expect(readNewestCampaignBackup(db(), ID)?.backup.record.body).toEqual(body);
  expect(row()).toEqual(before);
  expect([marker(), entries()]).toEqual(['ok', 1]);
  const state = readCampaignJournalState(db(), ID);
  expect(state.balance).toBe(body.finances.balance);
  expect(state.houseRules).toEqual(body.houseRules);

  // The next opening: nothing to ask for, and asking adds nothing.
  const again = await call(idHandler, 'GET');
  expect(again.headers).not.toHaveProperty(NO_SHARED_LOG_HEADER.toLowerCase());
  expect((await add()).body.backup).toBeNull();
  expect([backups().length, entries()]).toEqual([1, 1]);
  // And saves go on, now through the log.
  await put((now) => now);
  expect(entries()).toBe(2);
});

it('adds one log and keeps one backup when two pages ask at once', async () => {
  await saveOldCampaign();
  const answers = await Promise.all([add(), add()]);
  expect(answers.filter(({ body }) => body.backup)).toHaveLength(1);
  expect([backups().length, entries()]).toEqual([1, 1]);
});

it('keeps the log up with a save that was under way', async () => {
  await saveOldCampaign();
  const now = record();
  const [saved] = await Promise.all([
    call(idHandler, 'PUT', {
      envelope: {
        ...now,
        body: {
          ...now.body,
          factionStandings: { davion: { regard: 7 } as never },
        },
      },
      baseVersion: now.version,
    }),
    add(),
  ]);
  expect(saved.status).toBe(200);
  await add();
  expect(marker()).toBe('ok');
  expect(readCampaignJournalState(db(), ID).factionStanding.davion).toBe(7);
});

it('goes on from entries an earlier hosting left without a marker', async () => {
  await saveOldCampaign();
  await add();
  await put((now) => now);
  db().prepare('DELETE FROM campaign_authority_migration').run();
  await call(idHandler, 'GET');
  // A save without the log, as such a campaign makes them.
  await put((now) => now);
  expect(entries()).toBe(2);

  await new Promise((done) => setTimeout(done, 5));
  expect((await add()).body.backup).not.toBeNull();
  expect([marker(), entries()]).toEqual(['ok', 3]);
  expect(backups()).toHaveLength(2);
  expect((await restore()).status).toBe(200);
});

describe('leaves the campaign as it is, and open', () => {
  const unchanged = async (work: () => Promise<unknown>) => {
    const before = row();
    await work();
    expect(row()).toEqual(before);
    expect([marker(), entries(), backups()]).toEqual(['not_found', 0, []]);
    expect((await call(idHandler, 'GET')).status).toBe(200);
  };

  it.each(['mkdirSync', 'openSync', 'writeFileSync', 'fsyncSync'] as const)(
    'when the backup fails at %s, such as on a full disk',
    async (step) => {
      await saveOldCampaign();
      jest.spyOn(fs, step).mockImplementationOnce(() => {
        throw Object.assign(new Error('full'), { code: 'ENOSPC' });
      });
      await unchanged(async () => expect((await add()).status).toBe(500));
      expect((await add()).body.backup).not.toBeNull();
    },
  );

  it('when its forces cannot be logged: one unit in two of them', async () => {
    await saveOldCampaign(false);
    await unchanged(async () => expect((await add()).body.backup).toBeNull());
  });

  it('when the backup reads back differently', async () => {
    await saveOldCampaign();
    const write = fs.writeFileSync;
    jest
      .spyOn(fs, 'writeFileSync')
      .mockImplementationOnce((file, data) =>
        write(file, (data as Buffer).subarray(0, 40)),
      );
    await unchanged(async () => expect((await add()).status).toBe(500));
  });

  it('when the log cannot be written: the backup goes again', async () => {
    await saveOldCampaign();
    db().exec(
      `CREATE TRIGGER full BEFORE INSERT ON campaign_authority_migration
       BEGIN SELECT RAISE(ABORT, 'full'); END`,
    );
    await unchanged(async () => expect((await add()).status).toBe(500));
    db().exec('DROP TRIGGER full');
    expect((await add()).body.backup).not.toBeNull();
  });

  it('while it is hosted, and gives it the log afterwards', async () => {
    await saveOldCampaign();
    mockLive.mockReturnValue({ matchId: 'm' });
    await unchanged(async () => expect((await add()).body.backup).toBeNull());
    mockLive.mockReturnValue(null);

    // Hosted before a restart: the match store still has the session open.
    await put((body) => ({
      ...body,
      coopSession: { mode: 'host', matchId: 'm' } as never,
    }));
    mockMeta.mockResolvedValue({ coopCampaign: {} });
    await unchanged(async () => expect((await add()).body.backup).toBeNull());
    mockMeta.mockResolvedValue({ coopCampaign: {}, coopSessionEndedAt: 'now' });
    expect((await add()).body.backup).not.toBeNull();
  });

  it('when it is saved while the backup is written: the newer save stays', async () => {
    await saveOldCampaign();
    const sync = fs.fsyncSync;
    let newer: unknown[] = [];
    jest.spyOn(fs, 'fsyncSync').mockImplementationOnce((handle) => {
      sync(handle);
      const now = record();
      const { finances } = now.body;
      const body = { ...now.body, finances: { ...finances, balance: 7 } };
      db()
        .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
        .run(JSON.stringify({ ...now, body }), ID);
      newer = row();
    });
    expect((await add()).body.backup).toBeNull();
    expect(newer).toHaveLength(1);
    expect(row()).toEqual(newer);
    expect(record().body.finances.balance).toBe(7);
    expect([marker(), entries(), backups()]).toEqual(['not_found', 0, []]);
  });

  it('when it is hosted while the backup is written', async () => {
    await saveOldCampaign();
    const sync = fs.fsyncSync;
    jest.spyOn(fs, 'fsyncSync').mockImplementationOnce((handle) => {
      sync(handle);
      mockLive.mockReturnValue({ matchId: 'm' });
    });
    await unchanged(async () => {
      expect((await add()).body.backup).toBeNull();
      mockLive.mockReturnValue(null);
    });
  });
});

it('has no backup and adds no log for a campaign that is not stored here', async () => {
  expect(await call(sharedLogHandler, 'GET')).toMatchObject({
    status: 200,
    body: { backup: null },
  });
  expect(await add()).toMatchObject({ status: 404 });
  expect(backups()).toEqual([]);
});

it('never writes over a backup', async () => {
  await saveOldCampaign();
  jest.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z') });
  try {
    fs.mkdirSync(backupFolder());
    const taken = path.join(
      backupFolder(),
      'old_campaign--2026-12-25T10-00-00-000Z.json.gz',
    );
    fs.writeFileSync(taken, 'mine');
    expect((await add()).status).toBe(500);
    expect(fs.readFileSync(taken, 'utf8')).toBe('mine');
    expect([marker(), entries()]).toEqual(['not_found', 0]);
  } finally {
    jest.useRealTimers();
  }
});

it('goes back to the backup after a later battle, and the log does not play it again', async () => {
  await saveOldCampaign();
  await add();
  const before = record().body;
  const pilot = getPilotRepository().getById(pilotId)!;
  const file = path.join(backupFolder(), backups()[0]);
  const bytes = fs.readFileSync(file);
  await put((body) => ({
    ...body,
    processedBattleIds: ['later-battle'],
    battleUnitManifests: { underway: { units: {}, recordedOn: '' } as never },
  }));
  // What the later battle left in the pilot's record, the log and the row.
  db()
    .prepare('UPDATE pilots SET battle_records = ?, wounds = 3 WHERE id = ?')
    .run(
      JSON.stringify([{ matchId: 'later-battle', campaignId: ID }]),
      pilotId,
    );
  const balance = before.finances.balance + 777;
  const { version, body } = record();
  db()
    .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
    .run(
      JSON.stringify({
        ...record(),
        body: { ...body, finances: { ...body.finances, balance } },
      }),
      ID,
    );
  await put((now) => now);
  expect(readCampaignJournalState(db(), ID).balance).toBe(balance);
  const steps = Number(entries());

  const shown = await call<ICampaignBackupResponse>(sharedLogHandler, 'GET');
  expect(shown.body.backup).toMatchObject({
    file,
    version: version + 1,
    lost: { battleIds: ['later-battle', 'underway'], balanceChange: -777 },
  });
  expect((await restore(version)).status).toBe(409);
  expect((await restore()).status).toBe(200);

  const back = record().body;
  expect(back.finances).toEqual(before.finances);
  expect(back.currentDate).toBe(before.currentDate);
  // Closed to a late result, and marked for pages that still show it.
  expect(back.processedBattleIds).toEqual(['later-battle', 'underway']);
  expect(back.battleCorrections).toHaveLength(1);
  expect(getPilotRepository().getById(pilotId)).toEqual(pilot);
  // The log keeps its entries and ends in the restored state.
  expect(entries()).toBe(steps + 1);
  expect(readCampaignJournalState(db(), ID).balance).toBe(
    before.finances.balance,
  );
  expect(fs.readFileSync(file)).toEqual(bytes);
  // The next opening and save stay there, without a second backup.
  expect((await add()).body.backup).toBeNull();
  await put((now) => now);
  expect(readCampaignJournalState(db(), ID).balance).toBe(
    before.finances.balance,
  );
  expect(backups()).toHaveLength(1);
});

it('refuses to go back while hosted, without a backup, or to a damaged one', async () => {
  await saveOldCampaign();
  expect((await restore()).status).toBe(422);
  await add();
  const before = row();
  mockLive.mockReturnValue({ matchId: 'm' });
  expect((await restore()).status).toBe(409);
  const shown = await call<ICampaignBackupResponse>(sharedLogHandler, 'GET');
  expect(shown.body.backup).toBeNull();
  mockLive.mockReturnValue(null);
  fs.writeFileSync(path.join(backupFolder(), backups()[0]), 'x');
  const damaged = await restore();
  expect(damaged.status).toBe(422);
  expect(damaged.body.error).toContain('is damaged');
  expect(row()).toEqual(before);
});
