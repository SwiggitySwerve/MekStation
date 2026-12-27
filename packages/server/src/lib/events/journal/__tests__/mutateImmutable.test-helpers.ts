import type Database from 'better-sqlite3';

/** Runs `mutation` with one immutability trigger temporarily dropped. */
export function mutateImmutable(
  db: Database.Database,
  triggerName:
    | 'event_journal_batches_no_update'
    | 'event_journal_events_no_update',
  mutation: () => void,
): void {
  const row = db
    .prepare(
      `SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?`,
    )
    .get(triggerName) as { readonly sql?: unknown } | undefined;
  if (typeof row?.sql !== 'string') throw new Error('Trigger SQL is missing');
  db.exec(`DROP TRIGGER ${triggerName}`);
  try {
    mutation();
  } finally {
    db.exec(row.sql);
  }
}
