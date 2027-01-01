/**
 * The record an adoption creates and the log it is played on are the same
 * browser copy, whatever else happens to the campaign meanwhile. Real SQLite
 * on a temp file, the live routes and the shared registry.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';
import { setImmediate as microtasksDone } from 'node:timers/promises';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { createJournalNativeMarker } from '@/lib/campaign/authority/campaignAuthorityMigration';
import { CampaignEventLog } from '@/lib/campaign/sync/campaignEventLog';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import adoptHandler from '@/pages/api/campaigns/[id]/adopt';
import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  deleteCampaign,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import {
  callId,
  disjointCampaign,
  envelopeOf,
  eventTypes,
  NOW,
  postCommand,
  replayed,
  seatedCaller,
  storedRow,
  useTempCampaignDatabase,
  type IRouteAnswer,
} from './campaignJournalEffectsFixture';
import { gate } from './campaignOpeningFixture';
import { importBaseline, repairsSpend } from './campaignRouteFixture';

const ID = 'adopt-order';
const db = () => getSQLiteService().getDatabase();

/** The browser's copy after it was played to this balance. */
function copyAt(balance: number): SerializedCampaign {
  const envelope = envelopeOf(disjointCampaign(ID), 6);
  return {
    ...envelope,
    body: {
      ...envelope.body,
      finances: { ...envelope.body.finances, balance },
    },
  };
}

async function adopt(envelope: SerializedCampaign): Promise<IRouteAnswer> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    query: { id: ID },
    body: { envelope } as unknown as Body,
  });
  await adoptHandler(req, res);
  return {
    status: res._getStatusCode(),
    json: res._getJSONData() as IRouteAnswer['json'],
  };
}

/** The balance of the record and of the log it is played on. */
async function balances() {
  return {
    record: storedRow(ID).balance,
    log: (await replayed(ID)).balance,
  };
}

/** The database refuses the campaign's row while `work` runs. */
async function withoutRow<T>(work: () => Promise<T>): Promise<T> {
  db().exec(
    `CREATE TRIGGER stop_row BEFORE INSERT ON campaigns
     BEGIN SELECT RAISE(ABORT, 'stopped'); END`,
  );
  try {
    return await work();
  } finally {
    db().exec('DROP TRIGGER stop_row');
  }
}

describe('the copy an adoption stores and the log it is played on', () => {
  useTempCampaignDatabase('adopt-order-');
  afterEach(() => _resetCampaignHostRegistry());

  it('are one copy when two are adopted at once', async () => {
    const answers = await Promise.all([adopt(copyAt(100)), adopt(copyAt(200))]);

    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    const { record, log } = await balances();
    expect(log).toBe(record);
    expect(answers.find(({ status }) => status === 201)?.json).toMatchObject({
      body: { finances: { balance: record } },
    });
  });

  it.each(['adoption', 'save'])(
    'are one copy when the first save of the campaign meets it, %s first',
    async (first) => {
      const save = () =>
        callId('PUT', ID, { envelope: copyAt(200), baseVersion: 0 });
      const writes = [() => adopt(copyAt(100)), save];
      if (first === 'save') writes.reverse();
      const answers = await Promise.all(writes.map((write) => write()));

      expect(answers.filter(({ status }) => status < 300)).toHaveLength(1);
      const { record, log } = await balances();
      expect(log).toBe(record);
    },
  );

  it('are one copy after an interrupted adoption, and a later order keeps it', async () => {
    const stopped = await withoutRow(() => adopt(copyAt(100_000)));
    expect(stopped.status).toBe(500);
    expect(readCampaign(ID).kind).toBe('not_found');

    // The browser still has its copy, and it was played on before the retry.
    expect((await adopt(copyAt(250_000))).status).toBe(201);
    const retried = await balances();

    const wire = await seatedCaller(ID);
    const spent = await postCommand(
      ID,
      { intent: repairsSpend(ID)(1_000, 'spend'), commandId: 'cmd' },
      wire,
    );
    expect(spent.json.kind).toBe('committed');
    expect([retried, await balances()]).toEqual([
      { record: 250_000, log: 250_000 },
      { record: 249_000, log: 249_000 },
    ]);
  });

  it('leaves no log behind an adoption that stored nothing', async () => {
    await withoutRow(() => adopt(copyAt(100)));
    expect(eventTypes(ID)).toEqual([]);
    expect(readCampaignMigrationMarker(ID).kind).toBe('not_found');
  });

  it('are one copy after the campaign was deleted, and its marker stays', async () => {
    expect((await adopt(copyAt(100))).status).toBe(201);
    const read = readCampaignMigrationMarker(ID);
    if (read.kind !== 'ok') throw new Error(read.kind);
    const marker = { ...read.marker, firstJournalAuthorityCommandId: 'first' };
    writeCampaignMigrationMarker(marker);
    expect((await callId('DELETE', ID)).status).toBe(204);

    expect((await adopt(copyAt(200))).status).toBe(201);
    expect(await balances()).toEqual({ record: 200, log: 200 });
    expect(readCampaignMigrationMarker(ID)).toEqual({ kind: 'ok', marker });
  });

  it('are one copy when a delete meets the adoption', async () => {
    expect((await adopt(copyAt(100))).status).toBe(201);
    const [, answer] = await Promise.all([
      callId('DELETE', ID),
      adopt(copyAt(200)),
    ]);
    const { record, log } = await balances();
    expect(record).toBe(answer.status === 201 ? 200 : null);
    expect(log).toBe(answer.status === 201 ? 200 : 100);
  });

  it('is not stored past a host that opened on an older log', async () => {
    // Without its turn, a delete can take the row while the host opens.
    expect((await adopt(copyAt(100))).status).toBe(201);
    const reached = gate();
    const released = gate();
    const real = CampaignEventLog.prototype.getCampaignEvents;
    jest
      .spyOn(CampaignEventLog.prototype, 'getCampaignEvents')
      .mockImplementationOnce(async function (
        this: CampaignEventLog,
        ...input
      ) {
        reached.open();
        await released.opened;
        return real.apply(this, input);
      });
    const opening = getCampaignHostRegistry().register(`match-${ID}`, {
      campaignId: ID,
      hostPlayerId: 'gm',
      roomCode: 'ABC234',
      state: createEmptyCampaignState(ID),
    });
    await reached.opened;
    expect(deleteCampaign(ID).kind).toBe('ok');
    const adopting = adopt(copyAt(200));
    // The unordered route needs only microtasks to finish.
    await microtasksDone();
    released.open();
    const { host } = await opening;

    expect((await adopting).status).toBe(409);
    expect(readCampaign(ID).kind).toBe('not_found');
    expect((await replayed(ID)).balance).toBe(host.getState().balance);
  });

  it('waits for the order of a host that was let go of', async () => {
    expect((await adopt(copyAt(100))).status).toBe(201);
    const registry = getCampaignHostRegistry();
    const { host } = await registry.register(`match-${ID}`, {
      campaignId: ID,
      hostPlayerId: 'gm',
      roomCode: 'ABC234',
      state: createEmptyCampaignState(ID),
    });
    const order = gate();
    const ordered = host.runBatchExclusive(() => order.opened);
    registry.dispose(`match-${ID}`);
    expect(deleteCampaign(ID).kind).toBe('ok');
    const adopting = adopt(copyAt(200));
    await microtasksDone();
    const during = readCampaign(ID).kind;
    order.open();
    await ordered;

    expect((await adopting).status).toBe(201);
    expect(during).toBe('not_found');
    expect(await balances()).toEqual({ record: 200, log: 200 });
  });

  it('leaves an imported baseline and its marker standing', async () => {
    const { marker } = await importBaseline(ID, NOW);
    writeCampaignMigrationMarker(marker);

    expect((await adopt(copyAt(200))).status).toBe(201);
    expect(storedRow(ID).balance).toBe(200);
    expect(readCampaignMigrationMarker(ID)).toEqual({ kind: 'ok', marker });
    expect(eventTypes(ID)).toHaveLength(1);
  });

  it('replaces a marker that cannot be read', async () => {
    db()
      .prepare('INSERT INTO campaign_authority_migration VALUES (?, ?)')
      .run(ID, '{');

    expect((await adopt(copyAt(200))).status).toBe(201);
    expect(readCampaignMigrationMarker(ID)).toMatchObject({
      kind: 'ok',
      marker: { state: 'journal', importedBaseline: null },
    });
    expect(await balances()).toEqual({ record: 200, log: 200 });
  });

  it('starts no fresh log for a marker whose log is missing', async () => {
    const marker = createJournalNativeMarker(ID);
    writeCampaignMigrationMarker(marker);

    expect((await adopt(copyAt(200))).status).toBe(201);
    expect(eventTypes(ID)).toEqual([]);
    expect(readCampaignMigrationMarker(ID)).toEqual({ kind: 'ok', marker });
  });

  it('keeps a damaged log blocked and as it was', async () => {
    expect((await adopt(copyAt(100))).status).toBe(201);
    expect((await callId('DELETE', ID)).status).toBe(204);
    const marker = readCampaignMigrationMarker(ID);
    const head = db().prepare(
      `SELECT stream_revision FROM event_journal_stream_heads WHERE stream_id=?`,
    );
    const before = head.get(ID);
    // The marker still says journal, and the log it names has lost its head.
    db()
      .prepare(
        `UPDATE event_journal_stream_heads SET event_digest = ? WHERE stream_id = ?`,
      )
      .run('0'.repeat(64), ID);

    expect((await adopt(copyAt(200))).status).toBe(201);
    expect(head.get(ID)).toEqual(before);
    expect(readCampaignMigrationMarker(ID)).toEqual(marker);
    const saved = await callId('PUT', ID, {
      envelope: copyAt(300),
      baseVersion: 1,
    });
    expect(saved).toMatchObject({ status: 409, json: { kind: 'blocked' } });
  });
});
