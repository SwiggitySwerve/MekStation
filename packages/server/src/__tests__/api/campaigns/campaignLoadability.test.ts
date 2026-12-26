/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { writeCampaignBackup } from '@/lib/campaign/authority/campaignBackupFiles';
import {
  campaignRepairInfo,
  repairCampaign,
} from '@/lib/campaign/authority/campaignRepair';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import idHandler from '@/pages/api/campaigns/[id]';
import { campaignSaveNow } from '@/services/campaignPersistence/CampaignBattleSaves';
import { listCampaignSummaries } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  CAMPAIGN_DAMAGED_CODE,
  CAMPAIGN_DAMAGED_HEADER,
} from '@/types/campaign/CampaignRepair';

import { useCampaignE2eEnvironment } from './campaignE2eEnvironment';
import { disjointCampaign } from './campaignRouteFixture';

useCampaignE2eEnvironment();
const id = 'campaign-load';
const db = () => getSQLiteService().getDatabase();
let folder: string;
let healthy: SerializedCampaign;

async function request(
  campaignId: string,
  envelope?: SerializedCampaign,
  baseVersion = envelope?.version,
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: envelope ? 'PUT' : 'GET',
    query: { id: campaignId },
    ...(envelope && { body: { envelope, baseVersion } }),
  });
  await idHandler(req, res);
  return res;
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'campaign-load-'));
  resetSQLiteService();
  getSQLiteService({ path: join(folder, 'campaign.db') }).initialize();
  const created = await request(
    id,
    buildSerializedCampaign(disjointCampaign(id), 'device', 1),
    0,
  );
  expect(created._getStatusCode()).toBe(200);
  healthy = created._getJSONData() as SerializedCampaign;
});

afterEach(() => {
  resetSQLiteService();
  rmSync(folder, { recursive: true, force: true });
});

const payload = () =>
  db().prepare('SELECT payload FROM campaigns WHERE id=?').pluck().get(id);

function damage(field: string): void {
  const edit =
    field === 'battleCorrections'
      ? "json_set(payload, ?, json('[null]'))"
      : 'json_remove(payload, ?)';
  db()
    .prepare(`UPDATE campaigns SET payload = ${edit} WHERE id=?`)
    .run('$.body.' + field, id);
}

const damagedFields = [
  'options',
  'forces',
  'battleCorrections',
  'finances.transactions[0].amount',
];

it.each(damagedFields)(
  'keeps a campaign with damaged %s out of play and refuses a stale page save',
  async (field) => {
    damage(field);
    const before = payload();
    expect(listCampaignSummaries().omitted).toMatchObject([{ id }]);
    const open = await request(id);
    expect(open._getStatusCode()).toBe(500);
    expect(open._getJSONData()).toMatchObject({ code: CAMPAIGN_DAMAGED_CODE });
    expect((await request(id, healthy))._getStatusCode()).toBe(409);
    expect(payload()).toBe(before);
  },
);

it('opens a readable future save read-only and gives update instructions when it cannot open', async () => {
  db()
    .prepare(
      "UPDATE campaigns SET payload=json_set(payload, '$.schemaVersion', 99) WHERE id=?",
    )
    .run(id);
  const open = await request(id);
  expect(open._getStatusCode()).toBe(200);
  expect(open.getHeader(CAMPAIGN_DAMAGED_HEADER)).toBe('newer');
  damage('finances');
  const before = payload();
  const failed = await request(id);
  expect(failed._getStatusCode()).toBe(500);
  expect(failed._getJSONData()).toEqual({
    error: expect.stringMatching(/newer version.*Update MekStation/),
    code: CAMPAIGN_DAMAGED_CODE,
  });
  expect((await campaignRepairInfo(id))?.save).toBeNull();
  expect((await request(id, healthy))._getStatusCode()).toBe(409);
  expect(payload()).toBe(before);
});

it('keeps the authority refusal if a newer version uses an unknown role', async () => {
  db()
    .prepare(
      "UPDATE campaigns SET payload=json_set(payload, '$.schemaVersion', 99, '$.authority.role', 'unknown') WHERE id=?",
    )
    .run(id);
  const failed = await request(id);
  expect(failed._getStatusCode()).toBe(422);
  expect(failed._getJSONData()).toMatchObject({
    kind: 'failed',
    error: expect.stringMatching(/newer version.*Update MekStation/),
    code: CAMPAIGN_DAMAGED_CODE,
  });
});

it('keeps the update instruction when only the version column survives', async () => {
  db()
    .prepare("UPDATE campaigns SET schema_version=99, payload='{' WHERE id=?")
    .run(id);
  const failed = await request(id);
  expect(failed._getStatusCode()).toBe(500);
  expect(failed._getJSONData()).toMatchObject({
    error: expect.stringMatching(/newer version.*Update MekStation/),
    code: CAMPAIGN_DAMAGED_CODE,
  });
});

it.each(damagedFields)(
  'skips a backup with damaged %s and saves the recovered ledger unchanged',
  async (field) => {
    const keep = (madeAt: string) =>
      writeCampaignBackup(db(), { ...campaignSaveNow(db(), id)!, madeAt });
    keep('2026-12-25T10:00:00.000Z');
    expect((await request(id, healthy))._getStatusCode()).toBe(200);
    damage(field);
    keep('2026-12-26T10:00:00.000Z');
    db().prepare("UPDATE campaigns SET payload='{' WHERE id=?").run(id);
    const save = (await campaignRepairInfo(id))?.save;
    expect(save).toMatchObject({ source: 'backup', version: 1 });
    const result = await repairCampaign(id, save!);
    if (result.kind !== 'ok') throw new Error(result.kind);
    const copy = (
      await request(result.campaignId)
    )._getJSONData() as SerializedCampaign;
    const body = serializeCampaign(deserializeCampaignBody(copy.body));
    const saved = await request(copy.campaignId, { ...copy, body });
    expect(saved._getStatusCode()).toBe(200);
    const updated = saved._getJSONData() as SerializedCampaign;
    expect(updated.body.finances).toEqual(healthy.body.finances);
    expect(payload()).toBe('{');
  },
);
