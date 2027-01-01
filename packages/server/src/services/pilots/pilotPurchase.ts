/**
 * Counts each purchase paid with a pilot's experience once. The page gives a
 * purchase an id and sends the same id again when no answer came. The id and
 * what was bought go into the journal in the transaction that takes the price.
 */
import { z } from 'zod';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { SourceCommandPrefix } from '@/lib/events/journal/SourceCommandIds';

import { getSQLiteService } from '../persistence/SQLiteService';
import { appendPilotExperience } from './pilotExperienceJournal';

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
  const commandId = `${SourceCommandPrefix.PilotPurchase}${purchaseId}`;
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
      appendPilotExperience(db, pilotId, commandId, 'PilotExperienceSpent', {
        asked: wanted,
        xpSpent: bought.xpSpent,
      });
      return bought;
    })
    .immediate();
}
