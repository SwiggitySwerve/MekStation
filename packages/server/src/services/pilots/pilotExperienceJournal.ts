/** Purchases and XP reversals commit on the same pilot stream as the
 * corresponding change to the shared balance. */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventJournalWriter } from '@/lib/events/journal/SQLiteEventJournalWriter';

import {
  type IPilotXpReversal,
  type IXpRange,
  UncertainPilotCredit,
} from './campaignPilotXp';

const PILOT_STREAM_TYPE = 'pilot';
const REVERSAL = 'PilotExperienceReversed';

export function appendPilotExperience(
  db: Database.Database,
  pilotId: string,
  commandId: string,
  eventType: 'PilotExperienceSpent' | typeof REVERSAL,
  payload: object,
): void {
  const revision = db
    .prepare(
      `SELECT stream_revision FROM event_journal_stream_heads
            WHERE stream_type = ? AND stream_id = ? AND branch_id = ?`,
    )
    .pluck()
    .get(PILOT_STREAM_TYPE, pilotId, ROOT_EVENT_BRANCH_ID) as
    | number
    | undefined;
  const appended = new SQLiteEventJournalWriter(db).appendInBorrowedTransaction(
    {
      streamType: PILOT_STREAM_TYPE,
      streamId: pilotId,
      expectedBranchId: ROOT_EVENT_BRANCH_ID,
      expectedRevision: revision ?? 0,
      commandId,
      principal: {
        actorKind: 'human',
        actorId: 'local',
        authorityType: PILOT_STREAM_TYPE,
        authorityId: pilotId,
      },
      events: [
        {
          eventId: `${commandId}:0`,
          eventType,
          eventVersion: 1,
          correlationId: commandId,
          causationEventIds: [],
          occurredAt: new Date().toISOString(),
          payload,
          entityRefs: [],
        },
      ],
    },
  );
  if (appended.kind !== 'committed')
    throw new Error(`Pilot experience not recorded: ${appended.kind}`);
}

export function recordPilotReversal(
  db: Database.Database,
  pilotId: string,
  ranges: readonly IXpRange[],
): void {
  if (ranges.length)
    appendPilotExperience(
      db,
      pilotId,
      `pilot-reversal:${randomUUID()}`,
      REVERSAL,
      { ranges },
    );
}

const position = z.number().int().nonnegative().safe();
const reversalPayload = z
  .object({
    ranges: z.array(z.object({ from: position, to: position })).min(1),
  })
  .refine(({ ranges }) =>
    ranges.every(
      ({ from, to }, i) => from < to && (!i || ranges[i - 1]!.from >= to),
    ),
  );

export function pilotReversals(
  db: Database.Database,
  pilotId: string,
): readonly IPilotXpReversal[] {
  const rows = db
    .prepare(`
    SELECT stream_revision AS revision, event_version AS version, payload_json AS payload
    FROM event_journal_events
    WHERE stream_type = ? AND stream_id = ? AND branch_id = ? AND event_type = ?
    ORDER BY stream_revision`)
    .all(PILOT_STREAM_TYPE, pilotId, ROOT_EVENT_BRANCH_ID, REVERSAL) as {
    revision: number;
    version: number;
    payload: string;
  }[];
  return rows.map(({ revision, version, payload }) => {
    if (version !== 1 || !Number.isSafeInteger(revision) || revision < 1)
      throw new UncertainPilotCredit();
    try {
      return { revision, ...reversalPayload.parse(JSON.parse(payload)) };
    } catch {
      throw new UncertainPilotCredit();
    }
  });
}
