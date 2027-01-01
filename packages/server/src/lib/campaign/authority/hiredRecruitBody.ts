/**
 * A saved campaign body once a hire from its market is committed. Both ways a
 * server hires go through here: the command route, and a live co-op host's
 * command. The journal's hire says who and for how much; only the saved offer
 * has the recruit's role, skills and experience.
 */

import type {
  ICampaignEvent,
  IPilotHiredPayload,
} from '@/types/campaign/CampaignSync';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import {
  hiredPilotId,
  hireTransactionId,
} from '@/lib/campaign/markets/offerLifecycle';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { TransactionType } from '@/types/campaign/enums/TransactionType';

export const HIRE_NOT_SAVED =
  'The saved campaign cannot take this hire, so it was taken back';

/**
 * `body` with the offer behind `hire` moved out of the market: the recruit
 * joins the roster, and a paid hire's expense, the amount the journal took,
 * joins the ledger under the id `isPersonnelOfferConsumed` reads. The balance
 * is left to the caller, who has the journal's. Throws for a body without the
 * offer or without a roster, which takes the hire back: a roster started here
 * would stand for a company that only the host's page may still have.
 */
function bodyWithHire(
  body: SerializedCampaignBody,
  { pilot, cost }: IPilotHiredPayload,
): SerializedCampaignBody {
  const { personnelMarket: offers, rosterProjection: roster } = body;
  const isHired = ({ id }: { readonly id: string }) =>
    hiredPilotId(id) === pilot.pilotId;
  const offer = offers?.find(isHired);
  if (!offer || !roster) throw new Error(HIRE_NOT_SAVED);
  // An older saved offer may lack the skills.
  const recruit = recruitRosterEntry(
    { ...offer, skills: offer.skills ?? {} },
    new Date(body.currentDate),
  );
  return {
    ...body,
    personnelMarket: offers?.filter((one) => !isHired(one)),
    // A free hire has no ledger entry.
    ...(cost > 0 && {
      finances: {
        ...body.finances,
        transactions: [
          ...(body.finances.transactions ?? []),
          {
            id: hireTransactionId(offer.id),
            type: TransactionType.Expense,
            amount: cost,
            date: body.currentDate,
            description: `Hired ${pilot.name}${offer.role ? ` (${offer.role})` : ''}`,
          },
        ],
      },
    }),
    rosterProjection: {
      ...roster,
      pilots: [
        ...roster.pilots.filter(({ pilotId }) => pilotId !== pilot.pilotId),
        serializeRosterEntry(recruit),
      ],
    },
  };
}

/** `body` with every hire among the committed `events` applied to it. */
export function bodyWithHires(
  body: SerializedCampaignBody,
  events: readonly ICampaignEvent[],
): SerializedCampaignBody {
  return events.reduce(
    (next, event) =>
      event.type === 'PilotHired' ? bodyWithHire(next, event.payload) : next,
    body,
  );
}
