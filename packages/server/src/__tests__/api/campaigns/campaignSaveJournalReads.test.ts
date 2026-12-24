/**
 * How much of a campaign's journal one save reads, and what still refuses it.
 * Real SQLite on a temp file through the live item route. A save checks every
 * event once per database connection, then only the last snapshot and what
 * follows it; it starts over when anything but this connection's own appends
 * can have changed the file.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import {
  JournalCampaignEventStore,
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import idHandler from '@/pages/api/campaigns/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  type ICampaignAuthoritativeState,
  type ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import { useCampaignE2eEnvironment } from './campaignE2eEnvironment';

const ID = 'campaign-journal-reads';
const NOW = '3025-07-04T00:00:00.000Z';

let dir: string;
const file = () => path.join(dir, 'campaign.db');
const db = () => getSQLiteService().getDatabase();

function open(): void {
  resetSQLiteService();
  getSQLiteService({ path: file() }).initialize();
}

async function put(envelope: SerializedCampaign, baseVersion: number) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT' as RequestMethod,
    query: { id: ID },
    body: { envelope, baseVersion } as unknown as Body,
  });
  await idHandler(req, res);
  return { status: res._getStatusCode(), json: res._getJSONData() };
}

/** Creates the campaign through the route: record, genesis event and marker. */
async function create(): Promise<SerializedCampaign> {
  const campaign = buildPopulatedCampaign();
  const created = await put(
    buildSerializedCampaign(
      { ...campaign, id: ID, forces: new Map() },
      'device-reads',
      0,
    ),
    0,
  );
  expect(created.status).toBe(200);
  return created.json as SerializedCampaign;
}

/** Saves `record` again and returns what the server stored. */
async function save(record: SerializedCampaign): Promise<SerializedCampaign> {
  const saved = await put(record, record.version);
  expect(saved.json).not.toHaveProperty('error');
  expect(saved.status).toBe(200);
  return saved.json as SerializedCampaign;
}

type EventBody = {
  [T in ICampaignEvent['type']]: Pick<ICampaignEvent<T>, 'type' | 'payload'>;
}[ICampaignEvent['type']];

/** The stream's head revision, which is also its next sequence. */
function head(on: Database.Database = db()): number {
  return (
    on
      .prepare(
        'SELECT stream_revision AS r FROM event_journal_stream_heads WHERE stream_id = ?',
      )
      .get(ID) as { r: number }
  ).r;
}

/** Appends one event through the app's journal writer on `on`. */
async function append(body: EventBody, on = db()): Promise<void> {
  const sequence = head(on);
  const result = await new SQLiteEventJournal<ICampaignJournalEnvelope>(
    on,
    () => NOW,
  ).append(
    toJournalBatch({
      campaignId: ID,
      commandId: `reads-${sequence}`,
      events: [
        {
          ...body,
          sequence,
          campaignId: ID,
          ts: NOW,
          authorPlayerId: 'system',
          scope: 'campaign',
        } as ICampaignEvent,
      ],
      expectedPostStateDigest: null,
    }),
  );
  expect(result).toMatchObject({ kind: 'committed' });
}

/** Repeats the stream's current state as a snapshot until `to` events. */
async function lengthen(to: number): Promise<void> {
  const state = readCampaignJournalState(db(), ID);
  while (head() < to)
    await append({ type: 'CampaignSnapshotPublished', payload: { state } });
}

/** Runs `act` and counts the campaign events it parsed out of the journal. */
async function countParsedEvents(act: () => Promise<unknown>): Promise<number> {
  const parse = jest.spyOn(JSON, 'parse');
  try {
    await act();
    return parse.mock.calls.filter(
      ([text]) =>
        typeof text === 'string' && text.startsWith('{"campaignEvent"'),
    ).length;
  } finally {
    parse.mockRestore();
  }
}

/** Overwrites one stored event's payload on `on`, past the no-update trigger. */
function corrupt(revision: number, payload: string, on = db()): void {
  const name = 'event_journal_events_no_update';
  const { sql } = on
    .prepare('SELECT sql FROM sqlite_master WHERE name = ?')
    .get(name) as { sql: string };
  on.exec(`DROP TRIGGER ${name}`);
  on.prepare(
    'UPDATE event_journal_events SET payload_json = ? WHERE stream_id = ? AND stream_revision = ?',
  ).run(payload, ID, revision);
  on.exec(sql);
}

/** A second connection to the same file, as another process would hold. */
async function onOtherConnection(
  act: (other: Database.Database) => void | Promise<void>,
): Promise<void> {
  const other = new Database(file());
  try {
    await act(other);
  } finally {
    other.close();
  }
}

/** The save is refused as blocked, and neither row nor journal moved. */
async function expectRefused(record: SerializedCampaign): Promise<void> {
  const before = head();
  const refused = await put(record, record.version);
  expect(refused.status).toBe(409);
  expect(refused.json).toMatchObject({
    kind: 'blocked',
    reason: 'journal-authority-without-stream',
  });
  expect(head()).toBe(before);
  expect(
    db().prepare('SELECT version FROM campaigns WHERE id = ?').get(ID),
  ).toEqual({ version: record.version });
}

/** The state rebuilt from the first event, which is the reference. */
async function fullReplay(): Promise<ICampaignAuthoritativeState> {
  const events = await new JournalCampaignEventStore(
    new SQLiteEventJournal<ICampaignJournalEnvelope>(db()),
  ).getEvents(ID, 0);
  expect(events).toHaveLength(head());
  return replayCampaignEvents(ID, events);
}

describe('campaign saves and the length of the journal', () => {
  useCampaignE2eEnvironment();

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'campaign-journal-reads-'));
    open();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetSQLiteService();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('parses the same few events per save however long the journal is', async () => {
    let record = await create();
    const counts: number[] = [];
    for (const length of [5, 40, 600]) {
      await lengthen(length);
      record = await save(record);
      counts.push(
        await countParsedEvents(async () => {
          record = await save(record);
        }),
      );
    }
    // The check reads the new event, the rebuild the last two snapshots and
    // the writer its head.
    expect(counts).toEqual([4, 4, 4]);
  });

  it('checks every event on the first save of a new connection', async () => {
    const record = await create();
    await lengthen(20);
    await save(record);
    open();
    const latest = { ...record, version: record.version + 1 };
    expect(await countParsedEvents(() => save(latest))).toBeGreaterThanOrEqual(
      21,
    );
  });

  it.each([
    ['this connection', 'own'],
    ['another connection', 'other'],
  ] as const)(
    'refuses a save after %s changed an old event it had already checked',
    async (_name, by) => {
      const record = await create();
      await lengthen(12);
      const saved = await save(record);
      if (by === 'own') corrupt(3, '{"campaignEvent":{}}');
      else
        await onOtherConnection((other) => {
          // Put the schema counter back, so only the foreign commit shows.
          const schema = other.pragma('schema_version', { simple: true });
          corrupt(3, '{"campaignEvent":{}}', other);
          other.unsafeMode();
          other.pragma(`schema_version = ${String(schema)}`);
          expect(other.pragma('schema_version', { simple: true })).toBe(schema);
        });
      await expectRefused(saved);
    },
  );

  it('refuses the first save over an old event that no longer matches its digest', async () => {
    const record = await create();
    await lengthen(12);
    corrupt(3, '{"campaignEvent":{}}');
    open();
    await expectRefused(record);
    await expectRefused(record);
  });

  it('refuses a save when the last snapshot changed on disk without a trace', async () => {
    const record = await create();
    await lengthen(6);
    const saved = await save(record);
    // Rows a save builds on are checked every time, whatever was proven.
    const versions = jest.spyOn(db(), 'pragma');
    const seen = new Map<string, unknown>();
    const pragma = Database.prototype.pragma;
    versions.mockImplementation(function (this: unknown, ...args) {
      const [source] = args;
      if (!seen.has(source)) seen.set(source, pragma.apply(db(), args));
      return seen.get(source);
    });
    await expectSavedState(saved);
    corrupt(head(), '{"campaignEvent":{}}');
    await expectRefused({ ...saved, version: saved.version + 1 });
  });

  async function expectSavedState(record: SerializedCampaign): Promise<void> {
    await save(record);
    expect(readCampaignJournalState(db(), ID)).toEqual(await fullReplay());
  }

  it('carries an event another connection appended into the next save', async () => {
    let record = await save(await create());
    const pilot = {
      pilotId: 'pilot-other',
      name: 'Other Writer',
    } as unknown as ICampaignEvent<'PilotHired'>['payload']['pilot'];
    await onOtherConnection((other) =>
      append({ type: 'PilotHired', payload: { pilot, cost: 1 } }, other),
    );
    record = await save(record);
    await save(record);
    expect(readCampaignJournalState(db(), ID).pilots).toHaveProperty(
      'pilot-other',
    );
  });

  it('checks a restored database file from the start', async () => {
    const record = await create();
    await lengthen(8);
    db().pragma('wal_checkpoint(TRUNCATE)');
    const backup = path.join(dir, 'backup.db');
    copyFileSync(file(), backup);
    await save(await save(record));

    const restore = () => {
      resetSQLiteService();
      copyFileSync(backup, file());
      open();
    };
    restore();
    expect(head()).toBe(8);
    await save(record);
    expect(head()).toBe(9);

    const damaged = new Database(backup);
    corrupt(3, '{"campaignEvent":{}}', damaged);
    damaged.close();
    restore();
    await expectRefused(record);
  });

  it('forgets what it read inside a transaction that was rolled back', async () => {
    const record = await create();
    await save(record);
    const at = head();
    const state = { ...readCampaignJournalState(db(), ID), day: 99 };
    const undone = new Error('undone');
    const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(db());
    const snapshotBatch = toJournalBatch({
      campaignId: ID,
      commandId: 'undone',
      events: [
        {
          type: 'CampaignSnapshotPublished',
          payload: { state },
          sequence: at,
          campaignId: ID,
          ts: NOW,
          authorPlayerId: 'system',
          scope: 'campaign',
        } as ICampaignEvent,
      ],
      expectedPostStateDigest: null,
    });
    expect(() =>
      db()
        .transaction(() => {
          journal.appendInBorrowedTransaction(snapshotBatch);
          expect(readCampaignJournalState(db(), ID).day).toBe(99);
          throw undone;
        })
        .immediate(),
    ).toThrow(undone);
    expect(readCampaignJournalState(db(), ID)).toEqual(await fullReplay());
    await append({
      type: 'FundsChanged',
      payload: { delta: 1, reason: 'after', balance: 4321 },
    });
    expect(readCampaignJournalState(db(), ID)).toEqual(await fullReplay());
  });

  it('keeps refusing an old event of a type this build does not know', async () => {
    const record = await create();
    await append({
      type: 'FutureEvent',
      payload: {},
    } as unknown as EventBody);
    const state = replayCampaignEvents(ID, []);
    await append({ type: 'CampaignSnapshotPublished', payload: { state } });
    for (const attempt of [1, 2]) {
      const refused = await put(record, record.version);
      expect([attempt, refused.status]).toEqual([attempt, 500]);
    }
    expect(head()).toBe(3);
  });

  it('refuses a retry of a save that already committed, and appends nothing', async () => {
    const record = await create();
    await lengthen(4);
    // The first answer was lost with the connection; the client sends it again.
    const stored = await save(record);
    const before = head();
    const retry = await put(record, record.version);
    expect(retry.status).toBe(409);
    expect(retry.json).toMatchObject({ kind: 'conflict', current: stored });
    expect(head()).toBe(before);
  });

  describe('state rebuild', () => {
    const unit = (unitId: string, status: string) =>
      ({
        unitId,
        status,
      }) as unknown as ICampaignEvent<'RosterUnitChanged'>['payload']['unit'];
    const funds = (balance: number, reason: string): EventBody => ({
      type: 'FundsChanged',
      payload: { delta: 1, reason, balance },
    });
    const pilot = (pilotId: string): EventBody => ({
      type: 'PilotHired',
      payload: {
        pilot: {
          pilotId,
        } as unknown as ICampaignEvent<'PilotHired'>['payload']['pilot'],
        cost: 5,
      },
    });
    const snapshot = (day: number): EventBody => ({
      type: 'CampaignSnapshotPublished',
      payload: {
        state: {
          ...replayCampaignEvents(ID, []),
          day,
          balance: day * 100,
          rosterUnits: { [`snap-${day}`]: unit(`snap-${day}`, 'operational') },
        },
      },
    });
    const outcome: EventBody[] = [
      {
        type: 'RosterUnitChanged',
        payload: { change: 'repaired', unit: unit('snap-9', 'damaged') },
      },
      {
        type: 'RosterUnitChanged',
        payload: { change: 'removed', unit: unit('snap-1', 'destroyed') },
      },
      {
        type: 'SalvageAllocated',
        payload: {
          value: 5,
          poolRemaining: 40,
          recoveredUnit: unit('salvaged', 'damaged'),
        },
      },
    ];
    const commands: EventBody[] = [
      pilot('hired'),
      {
        type: 'ContractAccepted',
        payload: {
          contract: {
            contractId: 'c-1',
          } as unknown as ICampaignEvent<'ContractAccepted'>['payload']['contract'],
        },
      },
      { type: 'CampaignDayAdvanced', payload: { newDay: 33 } },
    ];
    const intervention = [funds(777, 'GM correction')];

    it.each<[string, EventBody[]]>([
      ['commands before a snapshot', [...commands, snapshot(9)]],
      ['commands after a snapshot', [snapshot(9), ...commands]],
      ['outcomes on both sides', [...outcome, snapshot(9), ...outcome]],
      [
        'interventions on both sides',
        [...intervention, snapshot(9), funds(12, 'GM again')],
      ],
      [
        'everything between several snapshots',
        [
          ...commands,
          snapshot(1),
          ...outcome,
          ...intervention,
          snapshot(9),
          ...commands,
          ...outcome,
          ...intervention,
        ],
      ],
    ])('equals a full replay at every event: %s', async (_name, bodies) => {
      const record = await create();
      for (const body of bodies) {
        await append(body);
        expect(readCampaignJournalState(db(), ID)).toEqual(await fullReplay());
      }
      // A save checks the journal, so from here the rebuild may skip.
      await save(record);
      for (const body of bodies) {
        await append(body);
        expect(readCampaignJournalState(db(), ID)).toEqual(await fullReplay());
      }
      const parsed = await countParsedEvents(async () => {
        readCampaignJournalState(db(), ID);
      });
      expect(parsed).toBeLessThan(head());
    });

    it('replays a journal with no snapshot from its first event', async () => {
      const events = [...commands, ...outcome, ...intervention].map(
        (body, sequence) =>
          ({
            ...body,
            sequence,
            campaignId: ID,
            ts: NOW,
            authorPlayerId: 'system',
            scope: 'campaign',
          }) as ICampaignEvent,
      );
      await new SQLiteEventJournal<ICampaignJournalEnvelope>(
        db(),
        () => NOW,
      ).append(
        toJournalBatch({
          campaignId: ID,
          commandId: 'no-snapshot',
          events,
          expectedPostStateDigest: null,
        }),
      );
      expect(readCampaignJournalState(db(), ID)).toEqual(
        replayCampaignEvents(ID, events),
      );
    });

    it('does not skip an unreadable old event that nothing has checked', async () => {
      await create();
      await append(snapshot(9));
      corrupt(1, 'not json');
      expect(() => readCampaignJournalState(db(), ID)).toThrow();
    });
  });
});
