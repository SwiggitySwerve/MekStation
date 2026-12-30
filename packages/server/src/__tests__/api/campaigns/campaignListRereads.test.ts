/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks } from 'node-mocks-http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ICampaignSummary } from '@/types/campaign/SerializedCampaign';

import {
  CAMPAIGN_LIST_OMISSIONS_HEADER,
  decodeCampaignListOmissions,
} from '@/lib/campaign/persistence/campaignListOmissions';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import list from '@/pages/api/campaigns/index';
import { listCampaignSummaries } from '@/services/campaignPersistence/CampaignReads';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { storedCampaign } from './campaignRouteFixture';

jest.mock('@/lib/campaign/persistence/serializeCampaign', () => {
  const real = jest.requireActual<
    typeof import('@/lib/campaign/persistence/serializeCampaign')
  >('@/lib/campaign/persistence/serializeCampaign');
  return {
    ...real,
    canLoadCampaignRecord: jest.fn(real.canLoadCampaignRecord),
  };
});

const checks = jest.mocked(canLoadCampaignRecord);
const db = () => getSQLiteService().getDatabase();
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'campaign-list-'));
  resetSQLiteService();
  getSQLiteService({ path: join(folder, 'campaign.db') }).initialize();
});

afterEach(() => {
  resetSQLiteService();
  rmSync(folder, { recursive: true, force: true });
});

function put(id: string, savedAt: string, target = db()): void {
  const record = { ...storedCampaign(id), savedAt };
  const { body } = record;
  target
    .prepare(
      `INSERT OR REPLACE INTO campaigns
       (id, version, schema_version, name, faction_id, campaign_date, balance,
        saved_at, origin_device_id, payload)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      record.schemaVersion,
      body.name,
      body.factionId,
      body.currentDate,
      body.finances.balance,
      savedAt,
      record.originDeviceId,
      JSON.stringify(record),
    );
}

/** Same row version, same save time and same length: only the text differs. */
function rename(id: string, letter: string, target = db()): void {
  target
    .prepare(
      `UPDATE campaigns SET payload = json_set(payload, '$.body.name', ?)
       WHERE id = ?`,
    )
    .run(letter, id);
}

async function read() {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>();
  await list(req, res);
  expect(res._getStatusCode()).toBe(200);
  const summaries = res._getJSONData() as ICampaignSummary[];
  const omitted = decodeCampaignListOmissions(
    res.getHeader(CAMPAIGN_LIST_OMISSIONS_HEADER),
  );
  // Whatever was kept must equal a full read of the rows as they are now.
  const checked = checks.mock.calls.length;
  expect({ summaries, omitted }).toEqual(
    JSON.parse(JSON.stringify(listCampaignSummaries())),
  );
  checks.mock.calls.length = checked;
  return { names: summaries.map(({ name }) => name), summaries, omitted };
}

/** The first read mints the host identity, which is itself a write. */
async function settled() {
  await read();
  const before = await read();
  checks.mockClear();
  return before;
}

it('does not check unchanged saves again when the list is read again', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  put('two', '2026-01-02T00:00:00.000Z');
  const before = await settled();
  expect(before.summaries.map(({ id }) => id)).toEqual(['two', 'one']);
  expect(await read()).toEqual(before);
  expect(checks).not.toHaveBeenCalled();
});

it('shows a write that kept the version, the save time and the length', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  rename('one', 'A');
  expect((await settled()).names).toEqual(['A']);
  rename('one', 'B');
  expect((await read()).names).toEqual(['B']);
});

it('shows writes, new saves and deletions made by another connection', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  rename('one', 'A');
  await settled();
  const other = new Database(join(folder, 'campaign.db'));
  try {
    rename('one', 'B', other);
    expect((await read()).names).toEqual(['B']);
    put('two', '2026-01-02T00:00:00.000Z', other);
    expect((await read()).summaries.map(({ id }) => id)).toEqual([
      'two',
      'one',
    ]);
    other.exec("DELETE FROM campaigns WHERE id = 'two'");
    expect((await read()).names).toEqual(['B']);
  } finally {
    other.close();
  }
});

it('shows a write another connection made while the list was being checked', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  rename('one', 'A');
  await settled();
  rename('one', 'B');
  const other = new Database(join(folder, 'campaign.db'));
  try {
    checks.mockImplementationOnce(() => {
      rename('one', 'C', other);
      return true;
    });
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>();
    await list(req, res);
    expect(res._getJSONData()).toMatchObject([{ name: 'B' }]);
    expect((await read()).names).toEqual(['C']);
  } finally {
    other.close();
  }
});

it('follows a new order, a deletion and a save that comes back under its old id', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  put('two', '2026-01-02T00:00:00.000Z');
  await settled();
  db().exec(
    "UPDATE campaigns SET saved_at = '2026-01-03T00:00:00.000Z' WHERE id = 'one'",
  );
  const ids = async () => (await read()).summaries.map(({ id }) => id);
  expect(await ids()).toEqual(['one', 'two']);
  db().exec('DELETE FROM campaigns');
  expect(await ids()).toEqual([]);
  put('one', '2026-01-01T00:00:00.000Z');
  rename('one', 'Z');
  expect((await read()).names).toEqual(['Z']);
});

it('never keeps a list read inside a transaction that is rolled back', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  rename('one', 'A');
  await settled();
  db().exec('BEGIN');
  rename('one', 'B');
  expect((await read()).names).toEqual(['B']);
  db().exec('ROLLBACK');
  expect((await read()).names).toEqual(['A']);
});

it('reports a damaged save on every read and lists it again once repaired', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  const { payload } = db().prepare('SELECT payload FROM campaigns').get() as {
    payload: string;
  };
  const store = db().prepare('UPDATE campaigns SET payload = ?');
  await settled();
  for (const damaged of [
    '{',
    JSON.stringify({ ...storedCampaign('one'), body: {} }),
  ]) {
    store.run(damaged);
    for (let time = 0; time < 3; time += 1) {
      const now = await read();
      expect(now.summaries).toEqual([]);
      expect(now.omitted).toMatchObject([{ id: 'one', reason: 'corrupt' }]);
    }
  }
  store.run(payload);
  expect((await read()).omitted).toEqual([]);
});

it('shows a changed host identity and Solo membership of an unchanged save', async () => {
  put('one', '2026-01-01T00:00:00.000Z');
  db().exec(
    `UPDATE campaigns SET payload = json_set(
       json_remove(payload, '$.authority', '$.instanceId'), '$.schemaVersion', 1)`,
  );
  const [before] = (await settled()).summaries;
  db().exec("UPDATE campaign_host_instance SET instance_id = 'another-host'");
  const [after] = (await read()).summaries;
  expect(after.instanceId).toBe('another-host');
  expect(before.instanceId).not.toBe(after.instanceId);
  expect(after).not.toHaveProperty('solo');
  db().exec(
    `CREATE TABLE IF NOT EXISTS solo_campaign_workspaces(campaign_id TEXT PRIMARY KEY);
     INSERT INTO solo_campaign_workspaces(campaign_id) VALUES('one')`,
  );
  expect((await read()).summaries[0]).toHaveProperty('solo');
  db().exec('DROP TABLE solo_campaign_workspaces');
  expect((await read()).summaries[0]).not.toHaveProperty('solo');
});
