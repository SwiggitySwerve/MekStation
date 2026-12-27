/** The probe stream the event-history suites seed, and their refusal reader. */
import type Database from 'better-sqlite3';

import type { EventHistoryBranchErrorCode } from '@/lib/events/journal/EventHistoryBranchContract';

import { EventHistoryBranchError } from '@/lib/events/journal/EventHistoryBranchContract';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';

import { SQLiteEventHistoryBranchStore } from '../SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '../SQLiteEventJournal';

export async function codeOfAsync(
  run: () => Promise<unknown>,
): Promise<EventHistoryBranchErrorCode | 'no-throw'> {
  try {
    await run();
  } catch (error) {
    if (error instanceof EventHistoryBranchError) return error.code;
    throw error;
  }
  return 'no-throw';
}

export const registry = new ReplaySchemaRegistry({
  events: [
    {
      eventType: 'probe_damage',
      targetSchemaVersion: 1,
      schemas: [
        {
          schemaVersion: 1,
          schemaId: 'probe.damage.v1',
          parse: (payload: unknown) => payload,
        },
      ],
      transitions: [],
    },
  ],
});

/** Four real events through the shipped writer, plus the genesis branch. */
export async function seedProbeStream(
  db: Database.Database,
  at: string,
): Promise<void> {
  const journal = new SQLiteEventJournal<{ amount: number }>(db, () => at);
  const result = await journal.append({
    streamType: 'match',
    streamId: 'stream-1',
    expectedBranchId: 'root',
    expectedRevision: 0,
    commandId: 'command-1',
    principal: {
      actorKind: 'human',
      actorId: 'player-1',
      authorityType: 'host',
      authorityId: 'host-1',
    },
    events: [1, 2, 3, 4].map((index) => ({
      eventId: `event-${index}`,
      eventType: 'probe_damage',
      eventVersion: 1,
      correlationId: 'correlation-1',
      causationEventIds: [],
      occurredAt: at,
      payload: { amount: index },
      entityRefs: [{ entityType: 'unit', entityId: 'unit-a', role: 'subject' }],
    })),
  });
  expect(result.kind).toBe('committed');
  // The first append installed the genesis branch; the backfill adds none.
  expect(new SQLiteEventHistoryBranchStore(db).backfillGenesisBranches()).toBe(
    0,
  );
}
