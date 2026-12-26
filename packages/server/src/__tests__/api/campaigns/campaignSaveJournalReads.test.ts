/**
 * How much of a campaign's journal one save parses, and what still refuses it.
 * Real SQLite on a temp file through the live item route. A save compares the
 * stored content of every event with what passed the check before, and parses
 * only the last snapshot, what follows it and events whose content is new.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';
import crypto from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { canAppendCampaignCommand } from '@/lib/campaign/authority/campaignHealth';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import {
  JournalCampaignEventStore,
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { EVENT_JOURNAL_MAX_PAGE_SIZE } from '@/lib/events/journal/EventJournalContract';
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

import { exportUserData } from '../../../../../../desktop/services/local/dataExport';
import { stageImport } from '../../../../../../desktop/services/local/dataImport';
import {
  planSwap,
  STAGING_DIR,
  swapIn,
} from '../../../../../../desktop/services/local/dataSwap';
import { DEFAULT_DESKTOP_SETTINGS } from '../../../../../../desktop/types/BaseTypes';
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

/** Removes every guard on stored events from `on`, then runs `act` on it. */
function pastTheGuards(
  on: Database.Database,
  act: (on: Database.Database) => void,
): void {
  const triggers = on
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'event_journal_%'",
    )
    .all() as { name: string }[];
  on.pragma('foreign_keys = OFF');
  on.pragma('ignore_check_constraints = ON');
  for (const { name } of triggers) on.exec(`DROP TRIGGER ${name}`);
  act(on);
}

/**
 * Damages the file under the server's open connection: `act` runs on a copy,
 * whose bytes then replace the file's. SQLite's own change counters, asserted
 * here, do not move. The copy must keep its length, which that connection
 * remembers.
 */
function damageUnseen(act: (on: Database.Database) => void): void {
  const counters = () =>
    ['data_version', 'schema_version'].map((name) =>
      db().pragma(name, { simple: true }),
    );
  db().pragma('wal_checkpoint(TRUNCATE)');
  const before = counters();
  const copy = path.join(dir, 'copy.db');
  copyFileSync(file(), copy);
  const on = new Database(copy);
  pastTheGuards(on, act);
  on.unsafeMode();
  on.pragma(`schema_version = ${String(before[1])}`);
  on.close();
  const bytes = readFileSync(copy);
  expect(bytes).toHaveLength(readFileSync(file()).length);
  writeFileSync(file(), bytes, { flag: 'r+' });
  // Drops the pages the connection still holds in memory.
  db().pragma('shrink_memory');
  expect(counters()).toEqual(before);
}

/** The save is refused as blocked, and neither row nor journal moved. */
async function expectRefused(
  record: SerializedCampaign,
  words:
    | string
    | RegExp = /^Step \d+ of the \d+ in this campaign's history was changed after it was saved\./,
): Promise<void> {
  const before = head();
  const refused = await put(record, record.version);
  expect(refused.status).toBe(409);
  expect(refused.json).toMatchObject({
    kind: 'blocked',
    reason: 'journal-damaged',
    error: expect.stringMatching(words),
  });
  expect(head()).toBe(before);
  expect(
    db().prepare('SELECT version FROM campaigns WHERE id = ?').get(ID),
  ).toEqual({ version: record.version });
  // It can still be read.
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id: ID },
  });
  await idHandler(req, res);
  expect(res._getStatusCode()).toBe(200);
  expect(res._getJSONData()).toMatchObject({ version: record.version });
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

  it('checks a new command without a separate hash per old event', async () => {
    await create();
    const costs: number[] = [];
    for (const length of [5, EVENT_JOURNAL_MAX_PAGE_SIZE + 5]) {
      await lengthen(length);
      expect(canAppendCampaignCommand(db(), ID)).toBe(true);
      await append({
        type: 'FundsChanged',
        payload: { delta: 1, reason: 'next', balance: 4321 },
      });
      const hash = jest.spyOn(crypto, 'createHash');
      try {
        expect(
          db()
            .transaction(() => canAppendCampaignCommand(db(), ID))
            .immediate(),
        ).toBe(true);
        costs.push(hash.mock.calls.length);
      } finally {
        hash.mockRestore();
      }
    }
    expect(costs[0]).toBeGreaterThan(0);
    expect(costs[1]).toBe(costs[0]);

    // The last step of a complete page must still be covered after an append.
    await onOtherConnection((other) =>
      corrupt(EVENT_JOURNAL_MAX_PAGE_SIZE, '{}', other),
    );
    expect(canAppendCampaignCommand(db(), ID)).toBe(false);
  });

  it.each([
    'UPDATE event_journal_events SET payload_json = jsonb(json_quote(payload_json)) WHERE stream_revision = 3',
    'UPDATE event_journal_entity_refs SET role = jsonb(json_quote(role)) WHERE event_id IN (SELECT event_id FROM event_journal_events WHERE stream_revision = 3)',
  ])('refuses a JSONB blob substituted for verified text: %s', async (sql) => {
    await create();
    await lengthen(6);
    expect(canAppendCampaignCommand(db(), ID)).toBe(true);
    pastTheGuards(db(), (on) => on.exec(sql));
    expect(canAppendCampaignCommand(db(), ID)).toBe(false);
  });

  it('rejects a damaged prefix after a temporary repair rolls back', async () => {
    await create();
    await lengthen(6);
    const good = db()
      .prepare(
        'SELECT payload_json FROM event_journal_events WHERE stream_id = ? AND stream_revision = 3',
      )
      .pluck()
      .get(ID) as string;
    corrupt(3, '{}');
    expect(canAppendCampaignCommand(db(), ID)).toBe(false);
    expect(() =>
      db()
        .transaction(() => {
          corrupt(3, good);
          expect(canAppendCampaignCommand(db(), ID)).toBe(true);
          throw new Error('roll back the repair');
        })
        .immediate(),
    ).toThrow('roll back the repair');
    expect(canAppendCampaignCommand(db(), ID)).toBe(false);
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
    // The check parses the new event, the rebuild the last two snapshots and
    // the writer its head.
    expect(counts).toEqual([4, 4, 4]);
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

  /** SQL that damages the checked event at revision 3, by what it changes. */
  const OLD = `WHERE stream_id = '${ID}' AND stream_revision = 3`;
  const OLD_ID = `(SELECT event_id FROM event_journal_events ${OLD})`;
  const NEWEST = `WHERE stream_id = '${ID}' AND stream_revision =
    (SELECT stream_revision FROM event_journal_stream_heads WHERE stream_id = '${ID}')`;
  const text = [
    'event_id',
    'command_id',
    'event_type',
    'correlation_id',
    'actor_id',
    'authority_type',
    'authority_id',
  ].map((column) => [column, `${column} = ${column} || 'x'`]);
  const fields = [
    ...text,
    ['stream_revision', 'stream_revision = 1000'],
    ['commit_position', 'commit_position = 1000'],
    ['command_index', 'command_index = command_index + 1'],
    ['event_version', 'event_version = event_version + 1'],
    ['actor_kind', "actor_kind = 'migration'"],
    ['occurred_at', "occurred_at = '3025-07-05T00:00:00.000Z'"],
    ['recorded_at', "recorded_at = '3025-07-05T00:00:00.000Z'"],
    ['canonicalizer_version', 'canonicalizer_version = 2'],
    [
      'previous_stream_event_digest',
      'previous_stream_event_digest = event_digest',
    ],
    ['event_digest', 'event_digest = previous_stream_event_digest'],
    ['payload_json', "payload_json = replace(payload_json, 'day', 'dax')"],
  ].map(([column, set]) => [
    column,
    `UPDATE event_journal_events SET ${set} ${OLD}`,
  ]);
  const swap = (column: string) =>
    [
      [3, 1000],
      [4, 3],
      [1000, 4],
    ]
      .map(
        ([from, to]) =>
          `UPDATE event_journal_events SET ${column} = ${String(to)}
          WHERE stream_id = '${ID}' AND ${column} = ${String(from)}`,
      )
      .join(';');
  it.each([
    ...fields,
    ['order of two events', swap('stream_revision')],
    [
      'payloads of two events',
      `UPDATE event_journal_events SET payload_json =
         (SELECT payload_json FROM event_journal_events
           WHERE stream_id = '${ID}' AND stream_revision = 1) ${OLD}`,
    ],
    ...['entity_type', 'entity_id', 'role'].map((column) => [
      `entity reference's ${column}`,
      `UPDATE event_journal_entity_refs SET ${column} = ${column} || 'x' WHERE event_id = ${OLD_ID}`,
    ]),
    [
      'number of entity references',
      `DELETE FROM event_journal_entity_refs WHERE event_id = ${OLD_ID}`,
    ],
    [
      'number of causes',
      `INSERT INTO event_journal_causations SELECT event_id, commit_position, 'other' FROM event_journal_events ${OLD}`,
    ],
    [
      'payload (as the newest event)',
      `UPDATE event_journal_events SET payload_json = '{"campaignEvent":{}}' ${NEWEST}`,
    ],
  ])(
    'refuses the next save when the %s of a checked event changed on disk unseen',
    async (name, sql) => {
      const record = await create();
      await lengthen(6);
      const saved = await save(await save(record));
      damageUnseen((on) => on.exec(sql ?? ''));
      // An event with another number is not where it should be.
      await expectRefused(
        saved,
        name === 'stream_revision'
          ? /^Step 3 of the 8 .* missing\./
          : undefined,
      );
    },
  );

  it('accepts the next save when the file was replaced without damage', async () => {
    const saved = await save(await create());
    damageUnseen(() => undefined);
    await save(saved);
  });

  const at = (...revisions: number[]) =>
    `WHERE stream_id = '${ID}' AND stream_revision IN (${revisions.join()})`;
  const gone = (of: string) => `DELETE FROM event_journal_events ${of}`;
  it.each([
    ['one old event is missing', gone(at(3)), /^Step 3 of the 8 .* missing\./],
    [
      'the first event is missing',
      gone(at(1)),
      /^Step 1 of the 8 .* missing\./,
    ],
    [
      'the newest event is missing',
      gone(NEWEST),
      /^Step 8 of the 8 .* missing\./,
    ],
    [
      'several events are missing',
      gone(at(3, 4, 6)),
      /^3 of the 8 steps .* missing, the first is step 3\./,
    ],
    [
      'every event is missing',
      gone(`WHERE stream_id = '${ID}'`),
      /^8 of the 8 steps .* missing, the first is step 1\./,
    ],
    [
      'an old event was moved to another campaign',
      `UPDATE event_journal_events SET stream_id = 'elsewhere' ${at(3)}`,
      /^Step 3 of the 8 .* missing\./,
    ],
    [
      'the recorded end of the log is gone',
      `DELETE FROM event_journal_stream_heads WHERE stream_id = '${ID}'`,
      undefined,
    ],
  ])('refuses the next save when %s', async (name, sql, words) => {
    const record = await create();
    await lengthen(6);
    const saved = await save(await save(record));
    expect(head()).toBe(8);
    pastTheGuards(db(), (on) => on.exec(sql));
    if (name.startsWith('the recorded end')) {
      const refused = await put(saved, saved.version);
      expect(refused.json).toMatchObject({ reason: 'journal-damaged' });
      return;
    }
    await expectRefused(saved, words);
    // A server started afterwards finds it too.
    open();
    await expectRefused(saved, words);
  });

  it('accepts a log longer than one page, and finds a gap past the first', async () => {
    const record = await create();
    await lengthen(EVENT_JOURNAL_MAX_PAGE_SIZE + 5);
    const saved = await save(record);
    pastTheGuards(db(), (on) =>
      on.exec(gone(at(EVENT_JOURNAL_MAX_PAGE_SIZE + 1))),
    );
    await expectRefused(
      saved,
      new RegExp(`^Step ${EVENT_JOURNAL_MAX_PAGE_SIZE + 1} of the .* missing`),
    );
  });

  it('accepts a campaign brought to another computer by export and import', async () => {
    const record = await create();
    await lengthen(8);
    const saved = await save(record);
    const elsewhere = mkdtempSync(path.join(tmpdir(), 'campaign-export-'));
    const exported = path.join(elsewhere, 'export.zip');
    const browserDataFile = path.join(elsewhere, 'browser-data.json');
    writeFileSync(browserDataFile, '{}');
    mkdirSync(path.join(dir, 'data'));
    await exportUserData(
      {
        appVersion: '1.0.0',
        browserDataFile,
        databases: {
          main: file(),
          matches: path.join(dir, 'none.db'),
          olderMatches: [],
        },
        settings: DEFAULT_DESKTOP_SETTINGS,
        userDataPath: dir,
      },
      exported,
    );
    resetSQLiteService();
    const computer = path.join(dir, 'new');
    mkdirSync(path.join(computer, 'data'), { recursive: true });
    await stageImport(exported, path.join(computer, STAGING_DIR), {
      versionRefusal: async () => null,
    });
    await swapIn(computer, {
      state: 'apply',
      items: await planSwap(computer),
      previous: 'previous',
      backup: '',
    });
    rmSync(elsewhere, { recursive: true, force: true, maxRetries: 3 });
    getSQLiteService({
      path: path.join(computer, 'data', 'mekstation.db'),
    }).initialize();

    expect(head()).toBe(9);
    await save(await save(saved));
    expect(head()).toBe(11);
  });

  it('accepts a campaign that was deleted and created again under its id', async () => {
    await save(await create());
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'DELETE',
      query: { id: ID },
    });
    await idHandler(req, res);
    expect(res._getStatusCode()).toBe(204);
    await save(await save(await create()));
  });

  it('accepts a campaign whose log has a second branch of its own', async () => {
    const record = await create();
    await lengthen(3);
    const state = readCampaignJournalState(db(), ID);
    const batch = toJournalBatch({
      campaignId: ID,
      commandId: 'on-a-branch',
      events: [
        {
          type: 'CampaignSnapshotPublished',
          payload: { state },
          sequence: 0,
          campaignId: ID,
          ts: NOW,
          authorPlayerId: 'system',
          scope: 'campaign',
        } as ICampaignEvent,
      ],
      expectedPostStateDigest: null,
      branchId: 'after-a-rewind',
    });
    expect(
      await new SQLiteEventJournal<ICampaignJournalEnvelope>(db()).append(
        batch,
      ),
    ).toMatchObject({ kind: 'committed' });
    await save(await save(record));
  });

  it('refuses the first save over an old event that no longer matches its digest', async () => {
    const record = await create();
    await lengthen(12);
    corrupt(3, '{"campaignEvent":{}}');
    open();
    await expectRefused(record);
    await expectRefused(record);
  });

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
      expect([attempt, refused.status]).toEqual([attempt, 409]);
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

    it('reads up to an earlier revision after a later snapshot was replayed', async () => {
      await create();
      for (const body of [snapshot(1), ...commands, snapshot(9)])
        await append(body);
      const events = await new JournalCampaignEventStore(
        new SQLiteEventJournal<ICampaignJournalEnvelope>(db()),
      ).getEvents(ID, 0);
      const latest = readCampaignJournalState(db(), ID);
      for (let through = 1; through <= events.length; through += 1)
        expect(readCampaignJournalState(db(), ID, through)).toEqual(
          replayCampaignEvents(ID, events.slice(0, through)),
        );
      expect(readCampaignJournalState(db(), ID)).toEqual(latest);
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

    it('does not skip an old event that became unreadable after it was replayed', async () => {
      await create();
      await append(snapshot(9));
      readCampaignJournalState(db(), ID);
      damageUnseen((on) =>
        on.exec(`UPDATE event_journal_events SET payload_json = 'not json'
          WHERE stream_id = '${ID}' AND stream_revision = 1`),
      );
      expect(() => readCampaignJournalState(db(), ID)).toThrow();
    });
  });
});
