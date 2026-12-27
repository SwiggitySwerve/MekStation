import { defineEventJournalConformance } from './EventJournalConformance';
import { SQLiteEventJournalTestHarness } from './SQLiteEventJournalTestHarness';

defineEventJournalConformance(
  'SQLite file-backed',
  SQLiteEventJournalTestHarness.create,
);
