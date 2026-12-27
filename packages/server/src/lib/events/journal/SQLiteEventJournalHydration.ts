import type Database from 'better-sqlite3';

import { createHash, type Hash } from 'node:crypto';
import { serialize } from 'node:v8';

import type * as Journal from '@/lib/events/journal/EventJournalContract';

import {
  canonicalizeEventDigestV1,
  normalizeEntityRefsV1,
  normalizeStringSetV1,
} from '@/lib/events/journal/EventJournalCanonicalizer';
import { EVENT_JOURNAL_MAX_PAGE_SIZE } from '@/lib/events/journal/EventJournalContract';
import * as Schemas from '@/lib/events/journal/EventJournalSchemas';

const SQLITE_EVENT_JOURNAL_COLUMN_SPECS = [
  ['event_id', 'eventId'],
  ['stream_type', 'streamType'],
  ['stream_id', 'streamId'],
  ['branch_id', 'branchId'],
  ['stream_revision', 'streamRevision'],
  ['commit_position', 'commitPosition'],
  ['command_id', 'commandId'],
  ['command_index', 'commandIndex'],
  ['event_type', 'eventType'],
  ['event_version', 'eventVersion'],
  ['correlation_id', 'correlationId'],
  ['actor_kind', 'actorKind'],
  ['actor_id', 'actorId'],
  ['authority_type', 'authorityType'],
  ['authority_id', 'authorityId'],
  ['occurred_at', 'occurredAt'],
  ['recorded_at', 'recordedAt'],
  ['canonicalizer_version', 'canonicalizerVersion'],
  ['previous_stream_event_digest', 'previousStreamEventDigest'],
  ['event_digest', 'eventDigest'],
  ['payload_json', 'payloadJson'],
] as const;

export const SQLITE_EVENT_JOURNAL_EVENT_COLUMNS =
  SQLITE_EVENT_JOURNAL_COLUMN_SPECS.map(
    ([column, field]) => `${column} AS ${field}`,
  ).join(', ');

const CAUSE_COLUMNS = 'causation_event_id AS id';
const REF_COLUMNS = 'entity_type AS entityType, entity_id AS entityId, role';
const REF_ORDER = 'entity_type, entity_id, role';

const PREFIX_RANGE = `
  WHERE stream_type = ? AND stream_id = ? AND branch_id = ?
    AND stream_revision > ? AND stream_revision <= ?
  ORDER BY stream_revision`;

/**
 * Compare prefixes within one read transaction. Each page contains the same
 * raw values hydration sees, with relations bound to their event by revision.
 * V8 frames the arrays and distinguishes text, numbers, null and BLOBs. This
 * fingerprint is private to the process and never becomes a journal digest.
 *
 * Read increasing revisions. The last page can still grow, so only the hash
 * of complete pages is reused between the old and new ends of the stream.
 */
export function sqliteStreamFingerprint(
  db: Database.Database,
  stream: readonly [string, string, string],
): (through: number) => string {
  const events = db
    .prepare(`SELECT ${SQLITE_EVENT_JOURNAL_EVENT_COLUMNS}
    FROM event_journal_events ${PREFIX_RANGE}`)
    .raw();
  const causes = db
    .prepare(`SELECT stream_revision, ${CAUSE_COLUMNS}
    FROM event_journal_events JOIN event_journal_causations USING (event_id)
    ${PREFIX_RANGE}, causation_event_id`)
    .raw();
  const refs = db
    .prepare(`SELECT stream_revision, ${REF_COLUMNS}
    FROM event_journal_events JOIN event_journal_entity_refs USING (event_id)
    ${PREFIX_RANGE}, ${REF_ORDER}`)
    .raw();
  const complete = createHash('sha256');
  let after = 0;
  function addPage(hash: Hash, end: number): void {
    hash.update(
      serialize([
        events.all(...stream, after, end),
        causes.all(...stream, after, end),
        refs.all(...stream, after, end),
      ]),
    );
  }
  return (through) => {
    if (through < after) throw new RangeError('Journal prefix moved backwards');
    while (after + EVENT_JOURNAL_MAX_PAGE_SIZE <= through) {
      addPage(complete, after + EVENT_JOURNAL_MAX_PAGE_SIZE);
      after += EVENT_JOURNAL_MAX_PAGE_SIZE;
    }
    const hash = complete.copy();
    if (after < through) addPage(hash, through);
    return hash.digest('hex');
  };
}

const SQLITE_STREAM_PAGE_SQL = `SELECT ${SQLITE_EVENT_JOURNAL_EVENT_COLUMNS} FROM event_journal_events WHERE stream_type = ? AND stream_id = ? AND branch_id = ? AND stream_revision > ? ORDER BY stream_revision LIMIT ?`;

export const SQLITE_EVENT_JOURNAL_EVENT_FIELDS: readonly (typeof SQLITE_EVENT_JOURNAL_COLUMN_SPECS)[number][1][] =
  Object.freeze(SQLITE_EVENT_JOURNAL_COLUMN_SPECS.map(([, field]) => field));

export type SQLiteEventRow = Readonly<Record<string, unknown>> & {
  readonly payloadJson: unknown;
};

export interface IRawSQLiteEventEntityRefRow {
  readonly entityType: unknown;
  readonly entityId: unknown;
  readonly role: unknown;
}

export interface IRawSQLiteEventRelations {
  readonly causations: readonly unknown[];
  readonly entityRefs: readonly IRawSQLiteEventEntityRefRow[];
}

const EMPTY_CAUSATIONS: readonly unknown[] = Object.freeze([]);
const EMPTY_ENTITY_REFS: readonly IRawSQLiteEventEntityRefRow[] = Object.freeze(
  [],
);

export const EMPTY_SQLITE_EVENT_RELATIONS: IRawSQLiteEventRelations =
  Object.freeze({
    causations: EMPTY_CAUSATIONS,
    entityRefs: EMPTY_ENTITY_REFS,
  });

export function integrity(message: string): never {
  throw new Error(`SQLite event journal integrity error: ${message}`);
}

/**
 * Load all raw causation and entity_ref rows for a page/batch of event rows in
 * bounded batched SQL queries (at most 2 queries per chunk of 500 events)
 * instead of 2 queries per row. Preserves raw SQLite values and ordering so
 * hydration normalization and validation remain identical.
 */
export function loadSQLiteEventRelationsBatch(
  db: Database.Database,
  rows: readonly SQLiteEventRow[],
): ReadonlyMap<string, IRawSQLiteEventRelations> {
  const result = new Map<string, IRawSQLiteEventRelations>();
  if (rows.length === 0) return result;

  const uniqueEventIds: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (typeof row.eventId === 'string' && !seen.has(row.eventId)) {
      seen.add(row.eventId);
      uniqueEventIds.push(row.eventId);
    }
  }
  if (uniqueEventIds.length === 0) return result;

  const causationsByEventId = new Map<string, unknown[]>();
  const entityRefsByEventId = new Map<string, IRawSQLiteEventEntityRefRow[]>();

  for (
    let offset = 0;
    offset < uniqueEventIds.length;
    offset += EVENT_JOURNAL_MAX_PAGE_SIZE
  ) {
    const chunk = uniqueEventIds.slice(
      offset,
      offset + EVENT_JOURNAL_MAX_PAGE_SIZE,
    );
    const causeRows = db
      .prepare(
        `SELECT event_id AS eventId, ${CAUSE_COLUMNS} FROM event_journal_causations WHERE event_id IN (${chunk.map(() => '?').join(',')}) ORDER BY event_id, causation_event_id`,
      )
      .all(...chunk) as Array<{
      readonly eventId: unknown;
      readonly id: unknown;
    }>;

    for (const cause of causeRows) {
      if (typeof cause.eventId !== 'string') continue;
      let list = causationsByEventId.get(cause.eventId);
      if (!list) {
        list = [];
        causationsByEventId.set(cause.eventId, list);
      }
      list.push(cause.id);
    }

    const refRows = db
      .prepare(
        `SELECT event_id AS eventId, ${REF_COLUMNS} FROM event_journal_entity_refs WHERE event_id IN (${chunk.map(() => '?').join(',')}) ORDER BY event_id, ${REF_ORDER}`,
      )
      .all(...chunk) as Array<{
      readonly eventId: unknown;
      readonly entityType: unknown;
      readonly entityId: unknown;
      readonly role: unknown;
    }>;

    for (const ref of refRows) {
      if (typeof ref.eventId !== 'string') continue;
      let list = entityRefsByEventId.get(ref.eventId);
      if (!list) {
        list = [];
        entityRefsByEventId.set(ref.eventId, list);
      }
      list.push({
        entityType: ref.entityType,
        entityId: ref.entityId,
        role: ref.role,
      });
    }
  }

  for (const eventId of uniqueEventIds) {
    const causations = causationsByEventId.get(eventId) ?? EMPTY_CAUSATIONS;
    const entityRefs = entityRefsByEventId.get(eventId) ?? EMPTY_ENTITY_REFS;
    result.set(
      eventId,
      causations === EMPTY_CAUSATIONS && entityRefs === EMPTY_ENTITY_REFS
        ? EMPTY_SQLITE_EVENT_RELATIONS
        : { causations, entityRefs },
    );
  }
  return result;
}

/**
 * Single hydration owner for raw SQLite journal rows + their raw relation rows.
 * Parses payload JSON, normalizes relations, validates StoredEventSchema and
 * verifies canonicalizeEventDigestV1 against eventDigest.
 */
export function hydrateSQLiteEventRow<TPayload>(
  row: SQLiteEventRow,
  relations: IRawSQLiteEventRelations,
): Journal.IStoredEvent<TPayload> {
  if (typeof row.eventId !== 'string' || typeof row.payloadJson !== 'string') {
    return integrity('Stored event identity or payload is invalid');
  }
  let payload: unknown;
  try {
    payload = JSON.parse(row.payloadJson);
  } catch {
    return integrity(`Stored event ${row.eventId} has invalid payload JSON`);
  }
  const causationEventIds = normalizeStringSetV1(
    relations.causations as readonly string[],
    'causationEventIds',
  );
  const entityRefs = normalizeEntityRefsV1(
    relations.entityRefs as readonly Journal.IEntityEventRef[],
  );
  const { payloadJson: _payloadJson, ...stored } = row;
  const parsed = Schemas.StoredEventSchema.safeParse({
    ...stored,
    payload,
    causationEventIds,
    entityRefs,
  });
  if (!parsed.success) integrity(`Stored event ${row.eventId} is invalid`);
  const event = parsed.data as Journal.IStoredEvent<TPayload>;
  if (canonicalizeEventDigestV1(event).digest !== event.eventDigest) {
    integrity(`Stored event ${event.eventId} digest is invalid`);
  }
  return event;
}

export function hydrateSQLiteEventRows<TPayload>(
  db: Database.Database,
  rows: readonly SQLiteEventRow[],
): readonly Journal.IStoredEvent<TPayload>[] {
  if (rows.length === 0) return [];
  const relationsByEventId = loadSQLiteEventRelationsBatch(db, rows);
  return rows.map((row) =>
    hydrateSQLiteEventRow<TPayload>(
      row,
      typeof row.eventId === 'string'
        ? (relationsByEventId.get(row.eventId) ?? EMPTY_SQLITE_EVENT_RELATIONS)
        : EMPTY_SQLITE_EVENT_RELATIONS,
    ),
  );
}

/**
 * Single owner for stream-page query validation, SQL selection, and batched
 * relation loading. Invokes `onRow` in revision order with a `hydrate` thunk
 * so callers verify every row unless they hold a content-addressed proof over
 * the exact raw row and relation tuple.
 */
export function scanSQLiteStreamPage<TPayload>(
  db: Database.Database,
  input: Journal.IReadStreamQuery,
  onRow: (
    rawRow: SQLiteEventRow,
    rawRelations: IRawSQLiteEventRelations,
    hydrate: () => Journal.IStoredEvent<TPayload>,
  ) => void,
): number {
  const query = Schemas.ReadStreamQuerySchema.parse(input);
  const rawRows = db
    .prepare(SQLITE_STREAM_PAGE_SQL)
    .all(
      query.streamType,
      query.streamId,
      query.branchId,
      query.afterRevision,
      query.limit,
    ) as SQLiteEventRow[];
  if (rawRows.length === 0) return 0;
  const relationsByEventId = loadSQLiteEventRelationsBatch(db, rawRows);
  for (const rawRow of rawRows) {
    const rawRelations =
      typeof rawRow.eventId === 'string'
        ? (relationsByEventId.get(rawRow.eventId) ??
          EMPTY_SQLITE_EVENT_RELATIONS)
        : EMPTY_SQLITE_EVENT_RELATIONS;
    onRow(rawRow, rawRelations, () =>
      hydrateSQLiteEventRow<TPayload>(rawRow, rawRelations),
    );
  }
  return rawRows.length;
}
