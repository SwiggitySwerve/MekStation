/** @spec openspec/specs/event-store/spec.md */
import Database from 'better-sqlite3';

import type * as Journal from '@/lib/events/journal/EventJournalContract';

import { EVENT_JOURNAL_MIGRATION } from '@/services/persistence/SQLiteService.eventJournal.migration';

import { SQLiteEventJournal } from '../SQLiteEventJournal';

type Payload = Readonly<{ value: string; index: number }>;
const NOW = '2026-08-01T13:00:00.000Z';

describe('SQLiteEventJournal batched relation loading', () => {
  let db!: Database.Database;
  let journal: SQLiteEventJournal<Payload>;
  let sequence: number;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    db.exec(EVENT_JOURNAL_MIGRATION.up);
    journal = new SQLiteEventJournal(db, () => NOW);
    sequence = 1;
  });

  afterEach(() => {
    if (db?.open) db.close();
  });

  function makeBatch(options: {
    readonly streamId?: string;
    readonly expectedRevision?: number;
    readonly count?: number;
    readonly withRelations?: boolean;
  }): Journal.IAppendEventBatch<Payload> {
    const commandId = `cmd-${sequence++}`;
    const count = options.count ?? 1;
    const withRelations = options.withRelations ?? true;
    return {
      streamType: 'test',
      streamId: options.streamId ?? 'alpha',
      expectedBranchId: 'root',
      expectedRevision: options.expectedRevision ?? 0,
      commandId,
      principal: {
        actorKind: 'human',
        actorId: 'player-1',
        authorityType: 'host',
        authorityId: 'host-1',
      },
      events: Array.from({ length: count }, (_unused, index) => ({
        eventId: `${commandId}-ev-${index}`,
        eventType: 'TestEvent',
        eventVersion: 1,
        correlationId: 'corr-1',
        causationEventIds:
          withRelations && index % 3 !== 0
            ? [`cause-z-${index}`, `cause-a-${index}`]
            : [],
        occurredAt: NOW,
        payload: { value: `${commandId}-${index}`, index },
        entityRefs: withRelations
          ? [
              {
                entityType: 'unit',
                entityId: `unit-${index}`,
                role: 'target',
              },
              {
                entityType: 'campaign',
                entityId: options.streamId ?? 'alpha',
                role: 'subject',
              },
              {
                entityType: 'unit',
                entityId: `unit-${index}`,
                role: 'actor',
              },
            ]
          : [],
      })),
    };
  }

  async function commit(input: Journal.IAppendEventBatch<Payload>) {
    const res = await journal.append(input);
    if (res.kind !== 'committed') {
      throw new Error(`Expected commit, got ${res.kind}`);
    }
    return res;
  }

  function countRelationPrepares<T>(fn: () => T): {
    readonly result: T;
    readonly causationQueries: number;
    readonly entityRefQueries: number;
  } {
    let causationQueries = 0;
    let entityRefQueries = 0;
    const spy = jest.spyOn(db, 'prepare').mockImplementation(function (
      this: Database.Database,
      sql: string,
    ) {
      if (
        sql.includes('FROM event_journal_causations') &&
        !sql.includes('EXISTS')
      ) {
        causationQueries += 1;
      }
      if (
        sql.includes('FROM event_journal_entity_refs') &&
        !sql.includes('EXISTS')
      ) {
        entityRefQueries += 1;
      }
      return Database.prototype.prepare.call(this, sql);
    });
    try {
      const result = fn();
      return { result, causationQueries, entityRefQueries };
    } finally {
      spy.mockRestore();
    }
  }

  async function countRelationPreparesAsync<T>(fn: () => Promise<T>): Promise<{
    readonly result: T;
    readonly causationQueries: number;
    readonly entityRefQueries: number;
  }> {
    let causationQueries = 0;
    let entityRefQueries = 0;
    const spy = jest.spyOn(db, 'prepare').mockImplementation(function (
      this: Database.Database,
      sql: string,
    ) {
      if (
        sql.includes('FROM event_journal_causations') &&
        !sql.includes('EXISTS')
      ) {
        causationQueries += 1;
      }
      if (
        sql.includes('FROM event_journal_entity_refs') &&
        !sql.includes('EXISTS')
      ) {
        entityRefQueries += 1;
      }
      return Database.prototype.prepare.call(this, sql);
    });
    try {
      const result = await fn();
      return { result, causationQueries, entityRefQueries };
    } finally {
      spy.mockRestore();
    }
  }

  it('batches causation and entity_ref queries per page instead of N+1 across all read paths', async () => {
    const b1 = await commit(makeBatch({ expectedRevision: 0, count: 4 }));
    const b2 = await commit(makeBatch({ expectedRevision: 4, count: 4 }));
    const b3 = await commit(makeBatch({ expectedRevision: 8, count: 4 }));
    const expected = [...b1.events, ...b2.events, ...b3.events];

    const streamRead = countRelationPrepares(() =>
      journal.readStreamPage({
        streamType: 'test',
        streamId: 'alpha',
        branchId: 'root',
        afterRevision: 0,
        limit: 50,
      }),
    );
    expect(streamRead.result).toEqual(expected);
    expect(streamRead.causationQueries).toBe(1);
    expect(streamRead.entityRefQueries).toBe(1);

    const emptyRead = countRelationPrepares(() =>
      journal.readStreamPage({
        streamType: 'test',
        streamId: 'alpha',
        branchId: 'root',
        afterRevision: 12,
        limit: 50,
      }),
    );
    expect(emptyRead.result).toEqual([]);
    expect(emptyRead.causationQueries).toBe(0);
    expect(emptyRead.entityRefQueries).toBe(0);

    const committedRead = await countRelationPreparesAsync(() =>
      journal.readCommitted({
        afterCommitPosition: 0,
        throughCommitPosition: 12,
        limit: 50,
      }),
    );
    expect(committedRead.result.events).toEqual(expected);
    expect(committedRead.result.exhausted).toBe(true);
    expect(committedRead.causationQueries).toBe(1);
    expect(committedRead.entityRefQueries).toBe(1);

    const entityRead = await countRelationPreparesAsync(() =>
      journal.readEntityHistory({
        entityType: 'campaign',
        entityId: 'alpha',
        afterCommitPosition: 0,
        throughCommitPosition: 12,
        limit: 50,
      }),
    );
    expect(entityRead.result).toEqual(expected);
    expect(entityRead.causationQueries).toBe(1);
    expect(entityRead.entityRefQueries).toBe(1);

    const historyRead = await countRelationPreparesAsync(() =>
      journal.readEventHistory({
        selector: { kind: 'correlation', id: 'corr-1' },
        afterCommitPosition: 0,
        throughCommitPosition: 12,
        limit: 50,
      }),
    );
    expect(historyRead.result).toEqual(expected);
    expect(historyRead.causationQueries).toBe(1);
    expect(historyRead.entityRefQueries).toBe(1);

    const receiptRead = await countRelationPreparesAsync(() =>
      journal.getCommandReceipt(b2.receipt.commandId),
    );
    expect(receiptRead.result).toEqual(b2.receipt);
    expect(receiptRead.causationQueries).toBe(1);
    expect(receiptRead.entityRefQueries).toBe(1);
  });

  it('preserves exact ordering, paging, normalization and fail-closed integrity errors', async () => {
    const b1 = await commit(makeBatch({ expectedRevision: 0, count: 5 }));
    const b2 = await commit(makeBatch({ expectedRevision: 5, count: 5 }));
    const all = [...b1.events, ...b2.events];

    // Verify exact paged walk matches full read
    const paged: Journal.IStoredEvent<Payload>[] = [];
    let afterRevision = 0;
    for (;;) {
      const page = journal.readStreamPage({
        streamType: 'test',
        streamId: 'alpha',
        branchId: 'root',
        afterRevision,
        limit: 3,
      });
      paged.push(...page);
      if (page.length < 3) break;
      afterRevision = page[page.length - 1].streamRevision;
    }
    expect(paged).toEqual(all);
    // Normalization order check on every event
    for (const ev of paged) {
      expect([...ev.causationEventIds].sort()).toEqual(ev.causationEventIds);
    }

    // Tamper entity_ref on middle event -> fails closed with digest error
    const mid = all[5];
    db.exec('SAVEPOINT sp_ref');
    db.prepare(
      `INSERT INTO event_journal_entity_refs (event_id, commit_position, entity_type, entity_id, role)
       VALUES (?, ?, 'unit', 'extra-tamper', 'observer')`,
    ).run(mid.eventId, mid.commitPosition);
    expect(() =>
      journal.readStreamPage({
        streamType: 'test',
        streamId: 'alpha',
        branchId: 'root',
        afterRevision: 0,
        limit: 50,
      }),
    ).toThrow(/digest is invalid/);
    await expect(
      journal.getCommandReceipt(b2.receipt.commandId),
    ).rejects.toThrow(/digest is invalid/);
    db.exec('ROLLBACK TO sp_ref; RELEASE sp_ref');

    // Tamper causation on first event -> fails closed with digest error
    const first = all[0];
    db.exec('SAVEPOINT sp_cause');
    db.prepare(
      `INSERT INTO event_journal_causations (event_id, commit_position, causation_event_id)
       VALUES (?, ?, 'forged-cause')`,
    ).run(first.eventId, first.commitPosition);
    expect(() =>
      journal.readStreamPage({
        streamType: 'test',
        streamId: 'alpha',
        branchId: 'root',
        afterRevision: 0,
        limit: 50,
      }),
    ).toThrow(/digest is invalid/);
    db.exec('ROLLBACK TO sp_cause; RELEASE sp_cause');

    // Tamper payload_json on last event -> fails closed with invalid payload JSON
    const last = all[all.length - 1];
    db.exec('SAVEPOINT sp_json');
    db.exec('DROP TRIGGER event_journal_events_no_update');
    db.prepare(
      `UPDATE event_journal_events SET payload_json = '{bad' WHERE event_id = ?`,
    ).run(last.eventId);
    expect(() =>
      journal.readStreamPage({
        streamType: 'test',
        streamId: 'alpha',
        branchId: 'root',
        afterRevision: 0,
        limit: 50,
      }),
    ).toThrow(/invalid payload JSON/);
    db.exec('ROLLBACK TO sp_json; RELEASE sp_json');
  });

  it('chunks relation queries safely when hydrating a command batch larger than 500 events', async () => {
    const big = await commit(
      makeBatch({ expectedRevision: 0, count: 505, withRelations: true }),
    );
    const receiptRead = await countRelationPreparesAsync(() =>
      journal.getCommandReceipt(big.receipt.commandId),
    );
    expect(receiptRead.result).toEqual(big.receipt);
    // 505 events chunked at 500 => 2 causation queries + 2 entity_ref queries
    expect(receiptRead.causationQueries).toBe(2);
    expect(receiptRead.entityRefQueries).toBe(2);
  });
});
