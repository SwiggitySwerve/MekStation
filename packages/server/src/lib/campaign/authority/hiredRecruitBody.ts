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

/**
 * `body` with the offer behind `hire` moved out of the market: the recruit
 * joins the roster, and a paid hire's expense, the amount the journal took,
 * joins the ledger under the id `isPersonnelOfferConsumed` reads. The balance
 * is left to the caller, who has the journal's. A new co-op campaign is saved
 * before it has a roster, so the first recruit starts it: a page learns of the
 * hire from this body alone. A body without the offer is returned as it is.
 */
function bodyWithHire(
  body: SerializedCampaignBody,
  campaignId: string,
  { pilot, cost }: IPilotHiredPayload,
): SerializedCampaignBody {
  const offer = body.personnelMarket?.find(
    ({ id }) => hiredPilotId(id) === pilot.pilotId,
  );
  if (!offer) return body;
  const roster = body.rosterProjection ?? {
    campaignId,
    units: [],
    pilots: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  };
  // An older saved offer may lack the skills.
  const recruit = recruitRosterEntry(
    { ...offer, skills: offer.skills ?? {} },
    new Date(body.currentDate),
  );
  return {
    ...body,
    personnelMarket: body.personnelMarket?.filter((one) => one !== offer),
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
      event.type === 'PilotHired'
        ? bodyWithHire(next, event.campaignId, event.payload)
        : next,
    body,
  );
}
