/**
 * An import that an older version stopped between the first log entry and the
 * marker, and the logs without a marker that are not that, met by an import
 * and by the save that creates a campaign. Real SQLite on a temp file, the
 * live routes and the shared registry.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { checkCampaign } from '@/lib/campaign/authority/campaignHealth';
import { maybeAdoptLegacyCampaign } from '@/lib/campaign/authority/campaignLegacyAdoption';
import {
  appendCampaignGenesis,
  authoritativeStateFromSerializedCampaign,
} from '@/lib/campaign/authority/campaignSourceGenesis';
import { CAMPAIGN_WRITE_ID_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import idHandler from '@/pages/api/campaigns/[id]';
import adoptHandler from '@/pages/api/campaigns/[id]/adopt';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  adoptLegacyCampaignRecord,
  deleteCampaign,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  APART_FROM_LOG_HEADER,
  NO_SHARED_LOG_HEADER,
} from '@/types/campaign/CampaignBackup';

import {
  bearerOf,
  callId,
  disjointCampaign,
  envelopeOf,
  eventTypes,
  journal,
  mintIdentity,
  NOW,
  postCommand,
  replayed,
  seatedCaller,
  storedRow,
  useTempCampaignDatabase,
  type IRouteAnswer,
} from './campaignJournalEffectsFixture';
import { gate, nextTurnAsked, openHost } from './campaignOpeningFixture';
import { importBaseline, repairsSpend } from './campaignRouteFixture';

const ID = 'adopt-stopped';
const spend = repairsSpend(ID);
const db = () => getSQLiteService().getDatabase();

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

/** What the older route left when it stopped before the marker. */
async function stoppedImport(envelope: SerializedCampaign): Promise<void> {
  const stopped = new Error('stopped');
  await expect(
    appendCampaignGenesis(
      journal(),
      () => {
        throw stopped;
      },
      { envelope, occurredAt: NOW },
    ),
  ).rejects.toBe(stopped);
}

const balances = async () => ({
  record: storedRow(ID).balance,
  log: (await replayed(ID)).balance,
});

/** Every stored entry and head of the log, and the marker. */
const history = () => ({
  entries: db()
    .prepare('SELECT * FROM event_journal_events ORDER BY commit_position')
    .all(),
  heads: db().prepare('SELECT * FROM event_journal_stream_heads').all(),
  marker: readCampaignMigrationMarker(ID),
});

async function expectRefused(): Promise<void> {
  const before = history();
  const answer = await adopt(copyAt(250_000));
  expect(answer).toMatchObject({
    status: 422,
    json: { kind: 'refused', code: 'CAMPAIGN_LOG_UNSETTLED' },
  });
  expect(readCampaign(ID).kind).toBe('not_found');
  expect(history()).toEqual(before);
}

describe('adopting a campaign whose log has no marker', () => {
  useTempCampaignDatabase('adopt-stopped-');
  beforeEach(() => stoppedImport(copyAt(100_000)));
  afterEach(() => _resetCampaignHostRegistry());

  it('goes on from the copy when an import was stopped, for a host and its orders', async () => {
    const [first] = history().entries;
    expect((await adopt(copyAt(250_000))).status).toBe(201);
    expect(await balances()).toEqual({ record: 250_000, log: 250_000 });
    expect(history().entries).toHaveLength(2);
    expect(history().entries[0]).toEqual(first);
    expect(history().marker).toMatchObject({
      kind: 'ok',
      marker: { state: 'journal', importedBaseline: null },
    });
    expect(checkCampaign(ID)).toEqual({ damage: null, hasLog: true });

    const { host } = await openHost(ID);
    expect(host.getState().balance).toBe(250_000);
    expect((await host.applyHostIntent(spend(1_000, 'spend'))).ok).toBe(true);
    expect(await balances()).toEqual({ record: 249_000, log: 249_000 });
  });

  it('goes on from the copy when it was stopped, for an order without a host', async () => {
    expect((await adopt(copyAt(250_000))).status).toBe(201);
    const wire = await seatedCaller(ID);
    const answer = await postCommand(
      ID,
      { intent: spend(1_000, 'spend'), commandId: 'cmd' },
      wire,
    );
    expect(answer.json).toMatchObject({ kind: 'committed' });
    expect(await balances()).toEqual({ record: 249_000, log: 249_000 });
  });

  it('leaves the stopped import as it was when the row cannot be written', async () => {
    const before = history();
    db().exec(
      `CREATE TRIGGER stop_row BEFORE INSERT ON campaigns
       BEGIN SELECT RAISE(ABORT, 'stopped'); END`,
    );
    expect((await adopt(copyAt(250_000))).status).toBe(500);
    expect(history()).toEqual(before);
    db().exec('DROP TRIGGER stop_row');
    expect((await adopt(copyAt(250_000))).status).toBe(201);
    expect(await balances()).toEqual({ record: 250_000, log: 250_000 });
  });

  it('writes nothing when the log has an order the copy may lack', async () => {
    // The older route's own retry stored the row and no marker. It was hosted,
    // and later deleted.
    expect(adoptLegacyCampaignRecord(copyAt(100_000)).kind).toBe('ok');
    const { host } = await openHost(ID);
    expect((await host.applyHostIntent(spend(1_000, 'spend'))).ok).toBe(true);
    getCampaignHostRegistry().dispose(`match-${ID}`);
    expect((await callId('DELETE', ID)).status).toBe(204);
    expect(eventTypes(ID)).toEqual([
      'CampaignSnapshotPublished',
      'FundsChanged',
    ]);

    await expectRefused();
    expect((await replayed(ID)).balance).toBe(99_000);
  });

  it('writes nothing when the only entry is damaged', async () => {
    db()
      .prepare('UPDATE event_journal_stream_heads SET event_digest = ?')
      .run('0'.repeat(64));
    await expectRefused();
  });

  it('stores the row, which stays blocked, when the marker cannot be read', async () => {
    db()
      .prepare('INSERT INTO campaign_authority_migration VALUES (?, ?)')
      .run(ID, '{');
    const before = history();
    expect((await adopt(copyAt(250_000))).status).toBe(201);
    expect(history()).toEqual(before);
    expect(checkCampaign(ID).damage?.reason).toBe('marker-unreadable');
  });
});

describe('adopting a campaign whose log began another way', () => {
  useTempCampaignDatabase('adopt-other-log-');
  afterEach(() => _resetCampaignHostRegistry());

  it('writes nothing for one entry that is not from an import', async () => {
    await importBaseline(ID, NOW);
    await expectRefused();
  });
});

/** The ordinary save that creates the campaign from a browser's copy. */
async function put(
  envelope: SerializedCampaign,
  headers: Record<string, string> = {},
  foldSequence?: number,
): Promise<IRouteAnswer> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id: ID },
    body: {
      envelope,
      baseVersion: 0,
      ...(foldSequence !== undefined && { foldSequence }),
    } as unknown as Body,
    headers,
  });
  await idHandler(req, res);
  return {
    status: res._getStatusCode(),
    json: res._getJSONData() as IRouteAnswer['json'],
  };
}

/** A host with no saved record beside it, as of an old session. */
async function hostWithoutRecord() {
  const { playerId, wire } = await bearerOf(await mintIdentity('gm'));
  const { host } = await getCampaignHostRegistry().register(`match-${ID}`, {
    campaignId: ID,
    hostPlayerId: playerId,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(copyAt(100_000)),
  });
  return { host, headers: { authorization: `Bearer ${wire}` } };
}

describe('creating a campaign whose log has no marker', () => {
  useTempCampaignDatabase('put-stopped-');
  beforeEach(() => stoppedImport(copyAt(100_000)));
  afterEach(() => _resetCampaignHostRegistry());

  async function expectBlocked(): Promise<void> {
    const before = history();
    expect(await put(copyAt(250_000))).toMatchObject({
      status: 409,
      json: { kind: 'blocked', reason: 'unsettled-log' },
    });
    expect(readCampaign(ID).kind).toBe('not_found');
    expect(history()).toEqual(before);
  }

  it('goes on from the save, for the next one, a host and its orders', async () => {
    const [first] = history().entries;
    const headers = {
      [CAMPAIGN_WRITE_ID_HEADER]: 'bdbc70f3-065a-4499-a479-54b5bd374b89',
    };
    const copy = copyAt(250_000);
    const created = await put(copy, headers);
    expect(created.status).toBe(200);
    expect(await balances()).toEqual({ record: 250_000, log: 250_000 });
    expect(history().entries).toHaveLength(2);
    expect(history().entries[0]).toEqual(first);
    expect(checkCampaign(ID)).toEqual({ damage: null, hasLog: true });

    // The same save again, its answer lost, is not a second one.
    const after = history();
    expect(await put(copy, headers)).toEqual(created);
    expect(history()).toEqual(after);

    const record = created.json as unknown as SerializedCampaign;
    const renamed = { ...record, body: { ...record.body, name: 'Renamed' } };
    const next = await callId('PUT', ID, {
      envelope: renamed,
      baseVersion: 1,
    } as unknown as Body);
    expect(next.status).toBe(200);
    expect(history().entries).toHaveLength(3);

    const { host } = await openHost(ID);
    expect(host.getState().balance).toBe(250_000);
    expect((await host.applyHostIntent(spend(1_000, 'spend'))).ok).toBe(true);
    expect(await balances()).toEqual({ record: 249_000, log: 249_000 });
  });

  it('goes on from the save, for an order without a host', async () => {
    expect((await put(copyAt(250_000))).status).toBe(200);
    const answer = await postCommand(
      ID,
      { intent: spend(1_000, 'spend'), commandId: 'cmd' },
      await seatedCaller(ID),
    );
    expect(answer.json).toMatchObject({ kind: 'committed' });
    expect(await balances()).toEqual({ record: 249_000, log: 249_000 });
  });

  it('leaves the stopped import as it was when the row cannot be written', async () => {
    const before = history();
    db().exec(
      `CREATE TRIGGER stop_row BEFORE INSERT ON campaigns
       BEGIN SELECT RAISE(ABORT, 'stopped'); END`,
    );
    expect((await put(copyAt(250_000))).status).toBe(500);
    expect(history()).toEqual(before);
    db().exec('DROP TRIGGER stop_row');
    expect((await put(copyAt(250_000))).status).toBe(200);
    expect(await balances()).toEqual({ record: 250_000, log: 250_000 });
  });

  it('writes nothing beside an order the save may lack', async () => {
    const { host } = await hostWithoutRecord();
    expect((await host.applyHostIntent(spend(1_000, 'spend'))).ok).toBe(true);
    getCampaignHostRegistry().dispose(`match-${ID}`);
    await expectBlocked();
    expect((await replayed(ID)).balance).toBe(99_000);
  });

  it('writes nothing beside a damaged log', async () => {
    db()
      .prepare('UPDATE event_journal_stream_heads SET event_digest = ?')
      .run('0'.repeat(64));
    await expectBlocked();
  });

  it('writes nothing when the log cannot be read, and the next try can', async () => {
    const before = history();
    const rename = (from: string, to: string) =>
      db().exec(`ALTER TABLE ${from} RENAME TO ${to}`);
    // The log is found, and checking its entries fails.
    rename('event_journal_causations', 'away');
    expect((await put(copyAt(250_000))).status).toBe(500);
    expect((await adopt(copyAt(250_000))).status).toBe(500);
    rename('away', 'event_journal_causations');
    expect(readCampaign(ID).kind).toBe('not_found');
    expect(history()).toEqual(before);
    expect((await put(copyAt(250_000))).status).toBe(200);
    expect(await balances()).toEqual({ record: 250_000, log: 250_000 });
  });

  it("takes a live host's own save of a stopped import into its session", async () => {
    const { host, headers } = await hostWithoutRecord();
    expect((await put(copyAt(250_000), headers)).status).toBe(200);
    expect(host.getState().balance).toBe(250_000);
    expect(await balances()).toEqual({ record: 250_000, log: 250_000 });
    expect((await host.applyHostIntent(spend(1_000, 'spend'))).ok).toBe(true);
    expect(await balances()).toEqual({ record: 249_000, log: 249_000 });
  });

  it('refuses a first save that claims an order beyond the end of the log', async () => {
    const { host, headers } = await hostWithoutRecord();
    expect((await host.applyHostIntent(spend(1_000, 'first'))).ok).toBe(true);
    const before = history();
    expect(await put(copyAt(100_000), headers, 2)).toMatchObject({
      status: 409,
      json: { kind: 'blocked', reason: 'unsettled-log' },
    });
    expect(readCampaign(ID).kind).toBe('not_found');
    expect(history()).toEqual(before);
    expect((await put(copyAt(99_000), headers, 1)).status).toBe(200);
    expect(await balances()).toEqual({ record: 99_000, log: 99_000 });
  });

  it("stores a live host's own save beside orders it does not name, and stops the room", async () => {
    const { host, headers } = await hostWithoutRecord();
    expect((await host.applyHostIntent(spend(1_000, 'first'))).ok).toBe(true);
    const before = history();
    expect((await put(copyAt(99_000), headers)).status).toBe(200);
    expect(storedRow(ID).balance).toBe(99_000);
    expect(history()).toEqual(before);
    // Another order would reach only the log.
    expect(await host.applyHostIntent(spend(1_000, 'second'))).toMatchObject({
      ok: false,
      reason: 'session-closed',
    });
    expect(history()).toEqual(before);
    expect(getCampaignHostRegistry().liveEntryFor(ID)).toBeNull();
  });

  /** The status, and whether the answer says the save stands beside the log. */
  async function tell(
    method: 'GET' | 'PUT',
    headers: Record<string, string>,
    envelope = copyAt(99_000),
  ) {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method,
      query: { id: ID },
      headers,
      ...(method === 'PUT' && {
        body: { envelope, baseVersion: 0 } as unknown as Body,
      }),
    });
    await idHandler(req, res);
    return {
      status: res._getStatusCode(),
      isApart: res.getHeader(APART_FROM_LOG_HEADER),
      lacksLog: res.getHeader(NO_SHARED_LOG_HEADER),
    };
  }
  const saveId = (last: number) => ({
    [CAMPAIGN_WRITE_ID_HEADER]: `bdbc70f3-065a-4499-a479-54b5bd374b8${last}`,
  });

  it.each(['has orders', 'is damaged'])(
    'says that the save stands beside a log that %s, to whoever may save',
    async (log) => {
      const { host, headers } = await hostWithoutRecord();
      expect((await host.applyHostIntent(spend(1_000, 'first'))).ok).toBe(true);
      if (log === 'is damaged')
        db()
          .prepare('UPDATE event_journal_stream_heads SET event_digest = ?')
          .run('0'.repeat(64));
      const apart = { isApart: '1', lacksLog: undefined };
      const first = { ...headers, ...saveId(1) };
      const copy = copyAt(99_000);
      expect(await tell('PUT', first, copy)).toEqual({ status: 200, ...apart });
      // The same save again, and another first save.
      expect(await tell('PUT', first, copy)).toEqual({ status: 200, ...apart });
      expect(await tell('PUT', saveId(2))).toEqual({ status: 409, ...apart });
      expect(await tell('GET', {})).toEqual({
        status: 200,
        isApart: '1',
        lacksLog: '1',
      });
      expect(await tell('GET', { [DOOR_GUEST_HEADER]: ID })).toEqual({
        status: 200,
        isApart: undefined,
        lacksLog: undefined,
      });
      await expect(
        getCampaignHostRegistry().register(
          `match-${ID}`,
          {
            campaignId: ID,
            hostPlayerId: 'gm',
            roomCode: null,
            state: host.getState(),
          },
          { rebuilt: true },
        ),
      ).rejects.toThrow(
        log === 'is damaged' ? 'history is damaged' : 'missing earlier orders',
      );
    },
  );

  it('still says so when no log can be read after the save that decides it', async () => {
    const { host, headers } = await hostWithoutRecord();
    expect((await host.applyHostIntent(spend(1_000, 'first'))).ok).toBe(true);
    const registry = getCampaignHostRegistry();
    const { stopUnsettled } = registry;
    const rename = (from: string, to: string) =>
      db().exec(`ALTER TABLE ${from} RENAME TO ${to}`);
    const stop = jest
      .spyOn(registry, 'stopUnsettled')
      .mockImplementation((...stopped) => {
        stopUnsettled(...stopped);
        rename('event_journal_events', 'away');
      });
    const copy = copyAt(99_000);
    const first = { ...headers, ...saveId(1) };
    expect(await tell('PUT', first, copy)).toMatchObject({
      status: 200,
      isApart: '1',
    });
    expect(stop).toHaveBeenCalledTimes(1);
    stop.mockRestore();
    rename('away', 'event_journal_events');
    // No room opens on a log that cannot be read, and the save still does.
    rename('event_journal_causations', 'away');
    expect(await tell('GET', {})).toMatchObject({ status: 200, isApart: '1' });
    expect(await tell('PUT', first, copy)).toMatchObject({
      status: 200,
      isApart: '1',
    });
    rename('away', 'event_journal_causations');
  });
});

describe('creating a campaign whose log began another way', () => {
  useTempCampaignDatabase('put-other-log-');
  afterEach(() => _resetCampaignHostRegistry());

  it('writes nothing beside one entry that is not from an import', async () => {
    await importBaseline(ID, NOW);
    const before = history();
    expect((await put(copyAt(250_000))).json).toMatchObject({
      kind: 'blocked',
      reason: 'unsettled-log',
    });
    expect(readCampaign(ID).kind).toBe('not_found');
    expect(history()).toEqual(before);
  });

  it('goes on from a log that was made and left while it waited', async () => {
    const held = gate();
    const ahead = getCampaignHostRegistry().inTurn(ID, async () => {
      await held.opened;
      expect((await maybeAdoptLegacyCampaign(copyAt(100_000))).kind).toBe('ok');
      expect(deleteCampaign(ID).kind).toBe('ok');
    });
    const asked = nextTurnAsked();
    const saving = put(copyAt(250_000));
    await asked;
    held.open();
    await ahead;
    expect((await saving).status).toBe(200);
    expect(await balances()).toEqual({ record: 250_000, log: 250_000 });
  });
});
