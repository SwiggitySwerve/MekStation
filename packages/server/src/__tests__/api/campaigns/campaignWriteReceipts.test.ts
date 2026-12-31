import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import {
  deleteCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  create,
  id,
  next,
  proof,
  requestItem,
  savedRecord,
  seed,
  startHost,
  tagged,
  useDeliveryDatabase,
  writeId,
} from './campaignDeliveryFixture';
import {
  bearerOf,
  eventTypes,
  mintIdentity,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';

const second = {
  [CAMPAIGN_WRITE_ID_HEADER]: 'bdbc70f3-065a-4499-a479-54b5bd374b89',
};

function expectProof(
  res: Awaited<ReturnType<typeof requestItem>>,
  version?: number,
) {
  expect(res.getHeader(CAMPAIGN_WRITE_ID_HEADER)).toBe(
    version ? writeId : undefined,
  );
  expect(res.getHeader(CAMPAIGN_WRITE_VERSION_HEADER)).toBe(
    version?.toString(),
  );
}

describe('ordinary campaign save receipts', () => {
  useDeliveryDatabase();

  it('proves the original commit even after a different writer advanced the row', async () => {
    const body = create();
    const first = await requestItem(body, tagged);
    expect(first.statusCode).toBe(200);
    expect(first.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(first, 1);
    const later = await requestItem(next(savedRecord(first)));
    expect(later.statusCode).toBe(200);
    expect(later.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(later);
    const read = await requestItem(undefined, proof(body));
    expect(read.statusCode).toBe(200);
    expect(read._getJSONData()).toEqual(later._getJSONData());
    expect(read.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(read, 1);
    const stale = await requestItem(body, tagged);
    expect(stale.statusCode).toBe(409);
    expect(stale._getJSONData()).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
      current: later._getJSONData(),
    });
    expectProof(stale, 1);
  });

  it('repeats an accepted save at its head without another write or event', async () => {
    const body = create();
    const first = await requestItem(body, tagged);
    const before = eventTypes(id);
    const retry = await requestItem(body, tagged);
    expect(retry.statusCode).toBe(200);
    expect(retry._getJSONData()).toEqual(first._getJSONData());
    expectProof(retry, 1);
    expect(storedRow(id).version).toBe(1);
    expect(eventTypes(id)).toEqual(before);
  });

  it('serializes concurrent retries and acknowledges only one checkpoint', async () => {
    const record = savedRecord(await requestItem(create()));
    const before = eventTypes(id);
    const body = next(record);
    const [first, retry] = await Promise.all([
      requestItem(body, tagged),
      requestItem(body, tagged),
    ]);
    expect(savedRecord(first)).toEqual(savedRecord(retry));
    expectProof(first, 2);
    expectProof(retry, 2);
    expect(storedRow(id).version).toBe(2);
    expect(eventTypes(id)).toHaveLength(before.length + 1);
  });

  it('does not carry a receipt to a different root, host, or recreated campaign', async () => {
    const body = create();
    const record = savedRecord(await requestItem(body, tagged));
    const db = getSQLiteService().getDatabase();
    const set = db.prepare('UPDATE campaigns SET payload = ? WHERE id = ?');
    for (const changed of [
      { ...record, body: { ...record.body, rootForceId: 'another-root' } },
      { ...record, instanceId: 'another-host' },
    ]) {
      set.run(JSON.stringify(changed), id);
      expectProof(await requestItem(undefined, proof(body)));
    }
    set.run(JSON.stringify(record), id);
    expectProof(await requestItem(undefined, proof(body)), 1);
    expect(deleteCampaign(id)).toEqual({ kind: 'ok' });
    expect(saveCampaign(record, 0).kind).toBe('ok');
    expectProof(await requestItem(undefined, proof(body)));
  });

  it('cannot prove a write when its subsequent journal append failed', async () => {
    const record = savedRecord(await requestItem(create(), second));
    const body = next(record);
    const db = getSQLiteService().getDatabase();
    db.exec(
      "CREATE TRIGGER refuse_append BEFORE INSERT ON event_journal_events BEGIN SELECT RAISE(ABORT, 'append failure'); END",
    );
    expect((await requestItem(body, tagged)).statusCode).toBe(500);
    expect(storedRow(id).version).toBe(1);
    expectProof(await requestItem(undefined, proof(body)));
    db.exec('DROP TRIGGER refuse_append');
    expectProof(await requestItem(body, tagged), 2);
  });

  it('requires both the exact id and digest and refuses reuse with any changed field', async () => {
    const body = create();
    const first = await requestItem(body, tagged);
    expect(first.statusCode).toBe(200);
    const changed = { ...body, foldSequence: 0, pilotRecords: [] };
    for (const headers of [
      tagged,
      proof(changed),
      { ...proof(body), ...second },
      { ...tagged, [CAMPAIGN_WRITE_DIGEST_HEADER]: 'bad' },
    ]) {
      expectProof(await requestItem(undefined, headers));
    }
    for (const altered of [changed, next(savedRecord(first))]) {
      const res = await requestItem(altered, tagged);
      expect(res.statusCode).toBe(422);
      expectProof(res);
    }
    expect(storedRow(id).version).toBe(1);
    expectProof(await requestItem(undefined, proof(body)), 1);
  });

  it('rejects malformed IDs and never acknowledges a stale or refused write', async () => {
    const body = create();
    const bad = await requestItem(body, { [CAMPAIGN_WRITE_ID_HEADER]: 'bad' });
    expect(bad.statusCode).toBe(400);
    expect(storedRow(id).version).toBeNull();
    await requestItem(body);
    const stale = await requestItem(body, tagged);
    expect(stale.statusCode).toBe(409);
    expectProof(stale);
    expectProof(await requestItem(undefined, proof(body)));
  });

  it('covers non-journal saves and rolls the row back on receipt failure', async () => {
    const initial = saveCampaign(create().envelope, 0);
    if (initial.kind !== 'ok') throw new Error(initial.kind);
    const body = next(initial.record);
    const res = await requestItem(body, tagged);
    expect(res.statusCode).toBe(200);
    expectProof(await requestItem(undefined, proof(body)), 2);
    getSQLiteService()
      .getDatabase()
      .exec(
        "CREATE TRIGGER refuse_receipt BEFORE INSERT ON campaign_write_receipts BEGIN SELECT RAISE(ABORT, 'receipt failure'); END",
      );
    expect((await requestItem(next(savedRecord(res)), second)).statusCode).toBe(
      500,
    );
    expect(storedRow(id).version).toBe(2);
  });

  it('rolls back journal, row and receipt together', async () => {
    const record = await seed();
    const before = eventTypes(id);
    getSQLiteService()
      .getDatabase()
      .exec(
        "CREATE TRIGGER refuse_receipt BEFORE INSERT ON campaign_write_receipts BEGIN SELECT RAISE(ABORT, 'receipt failure'); END",
      );
    const body = next(record);
    expect((await requestItem(body, second)).statusCode).toBe(500);
    expect(storedRow(id).version).toBe(1);
    expect(eventTypes(id)).toEqual(before);
    expectProof(await requestItem(undefined, { ...proof(body), ...second }));
  });

  it('exposes capability and receipts only to the local writer or verified live host', async () => {
    const body = create();
    const created = await requestItem(body, tagged);
    const headers = proof(body);
    const guest = await requestItem(undefined, {
      ...headers,
      [DOOR_GUEST_HEADER]: id,
    });
    expect(guest.statusCode).toBe(200);
    expect(guest.getHeader(CAMPAIGN_CHANGES_HEADER)).toBeUndefined();
    expectProof(guest);
    const host = await startHost(savedRecord(created));
    const member = await bearerOf(await mintIdentity('delivery-member'));
    const requests: Record<string, string>[] = [
      headers,
      { ...headers, authorization: 'Bearer ' + member.wire },
    ];
    for (const requestHeaders of requests) {
      const res = await requestItem(undefined, requestHeaders);
      expect(res.statusCode).toBe(200);
      expect(res.getHeader(CAMPAIGN_CHANGES_HEADER)).toBeUndefined();
      expectProof(res);
    }
    const allowed = await requestItem(undefined, { ...headers, ...host });
    expect(allowed.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(allowed, 1);
  });
});

describe('ordinary campaign receipt after the database reopens', () => {
  useTempCampaignDatabase('campaign-source-receipts-');

  it('proves a lost reply from the durable database', async () => {
    const body = create();
    const record = savedRecord(await requestItem(body, tagged));
    const path = getSQLiteService().getDatabase().name;
    resetSQLiteService();
    getSQLiteService({ path }).initialize();
    const read = await requestItem(undefined, proof(body));
    expectProof(read, 1);
    expect(savedRecord(read)).toEqual(record);
  });
});
