/**
 * Counts each purchase paid with a pilot's experience once. The page gives a
 * purchase an id and sends the same id again when no answer came. The id and
 * what was bought go into the journal in the transaction that takes the price.
 */
import { z } from 'zod';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventJournalWriter } from '@/lib/events/journal/SQLiteEventJournalWriter';

import { getSQLiteService } from '../persistence/SQLiteService';

const PILOT_STREAM_TYPE = 'pilot';

/** Only a page from before purchases had an id sends none. */
export const purchaseIdSchema = z.string().min(1).max(64).optional();

/** The experience taken, or why nothing was bought. */
export type PurchaseResult =
  | { readonly success: true; readonly xpSpent: number }
  | {
      readonly success: false;
      readonly status: number;
      readonly error: string;
    };

/** What the journal keeps of a purchase. */
interface IPurchase {
  readonly asked: string;
  readonly xpSpent: number;
}

/**
 * Runs `buy`, or gives the first result again when this id was already paid
 * for. `asked` is what the request wants; the same id cannot buy another thing.
 */
export function buyOnce(
  pilotId: string,
  purchaseId: string | undefined,
  asked: object,
  buy: () => PurchaseResult,
): PurchaseResult {
  if (purchaseId === undefined) return buy();
  const db = getSQLiteService().getDatabase();
  const commandId = `pilot-purchase:${purchaseId}`;
  const wanted = canonicalizeJsonV1(asked);
  return db
    .transaction((): PurchaseResult => {
      const stored = db
        .prepare(
          `SELECT stream_id AS pilotId, payload_json AS payload
             FROM event_journal_events WHERE command_id = ?`,
        )
        .get(commandId) as { pilotId: string; payload: string } | undefined;
      if (stored) {
        const first = JSON.parse(stored.payload) as IPurchase;
        return stored.pilotId === pilotId && first.asked === wanted
          ? { success: true, xpSpent: first.xpSpent }
          : {
              success: false,
              status: 409,
              error: 'This purchase was already made for something else.',
            };
      }
      const bought = buy();
      if (!bought.success) return bought;
      const revision = db
        .prepare(
          `SELECT stream_revision FROM event_journal_stream_heads
            WHERE stream_type = ? AND stream_id = ? AND branch_id = ?`,
        )
        .pluck()
        .get(PILOT_STREAM_TYPE, pilotId, ROOT_EVENT_BRANCH_ID) as
        | number
        | undefined;
      const appended = new SQLiteEventJournalWriter<IPurchase>(
        db,
      ).appendInBorrowedTransaction({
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
            eventType: 'PilotExperienceSpent',
            eventVersion: 1,
            correlationId: commandId,
            causationEventIds: [],
            occurredAt: new Date().toISOString(),
            payload: { asked: wanted, xpSpent: bought.xpSpent },
            entityRefs: [],
          },
        ],
      });
      // Undoes the purchase.
      if (appended.kind !== 'committed')
        throw new Error(`Pilot purchase not recorded: ${appended.kind}`);
      return bought;
    })
    .immediate();
}
