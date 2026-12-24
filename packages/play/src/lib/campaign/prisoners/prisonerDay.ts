/**
 * One campaign day for the prisoners: ransom offers lapse and arrive, temporary
 * capacity recovers, an open choice lapses or is taken for the player, and the
 * fortnightly check brings events or the overflow choice.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRandomEvent } from '@/types/campaign/events/randomEventTypes';
import type { IPrisonerDecision } from '@/types/campaign/Prisoner';

import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import {
  RandomEventCategory,
  RandomEventSeverity,
} from '@/types/campaign/events/randomEventTypes';

import { EVENT_RESPONSES } from '../events/prisoner/eventResponses';
import { isPrisonerEventDay } from '../events/prisoner/prisonerEventProcessor';
import { processPrisonerEvents } from '../events/prisonerEvents';
import { createDailyRandom, type RandomFn } from '../utils/campaignRng';
import {
  DEFAULT_CAPACITY_PERCENT,
  degradeTemporaryCapacity,
  prisonerCapacity,
  prisonerPlaces,
  type IPrisonerGuards,
} from './capacity';
import {
  openPrisonerDecision,
  overflowDecision,
  resolvePrisonerDecision,
  withoutDecision,
} from './decisions';
import { applyPrisonerEffect } from './effects';
import { captureNews, guardedPrisoners } from './fate';
import {
  contractEndRansomOffer,
  hasActiveContract,
  isMonthlyOfferMade,
  monthlyRansomOffer,
} from './ransom';

/** One contract end in 20 brings no offer (PrisonerMissionEndEvent.java:74,150-151). */
const NO_END_OFFER_CHANCE = 20;

/** On the 1st an offer from an earlier day lapses. */
function lapseOffer(campaign: ICampaign, date: string): ICampaign {
  const offer = campaign.prisonerRansomOffer;
  return offer && date.endsWith('-01') && offer.offeredOn < date
    ? { ...campaign, prisonerRansomOffer: undefined }
    : campaign;
}

/** On the 1st, with no offer open, a new one may arrive. */
function monthlyOffer(
  campaign: ICampaign,
  date: string,
  random: RandomFn,
): ICampaign {
  const guarded = guardedPrisoners(campaign);
  if (
    !date.endsWith('-01') ||
    campaign.prisonerRansomOffer ||
    !guarded.length ||
    !hasActiveContract(campaign) ||
    !isMonthlyOfferMade(random)
  )
    return campaign;
  return {
    ...campaign,
    prisonerRansomOffer: monthlyRansomOffer(guarded, date),
  };
}

/**
 * Offers ransom for the prisoners of contracts that have ended. An offer still
 * open is kept, and this one waits until it is answered or lapses.
 */
function contractEndOffer(
  campaign: ICampaign,
  date: string,
  random: RandomFn,
): ICampaign {
  if (campaign.prisonerRansomOffer) return campaign;
  const ended = guardedPrisoners(campaign).filter((one) => {
    const mission = campaign.missions.get(one.contractId);
    return (
      !one.contractEnded && mission && isTerminalMissionStatus(mission.status)
    );
  });
  if (!ended.length) return campaign;
  const prisoners = campaign.prisoners!.map((one) =>
    ended.includes(one) ? { ...one, contractEnded: true } : one,
  );
  return Math.floor(random() * NO_END_OFFER_CHANCE) === 0
    ? { ...campaign, prisoners }
    : {
        ...campaign,
        prisoners,
        prisonerRansomOffer: contractEndRansomOffer(ended, date),
      };
}

/**
 * Settles what is left open before today's check. On a later event day an
 * unanswered event takes its first response and an overflow choice lapses; a
 * choice whose overflow is gone is dropped on any day.
 */
function settleDecision(
  campaign: ICampaign,
  date: Date,
  roster: IPrisonerGuards,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IRandomEvent[];
} {
  const stored = campaign.prisonerCustody?.decision;
  if (!stored) return { campaign, events: [] };
  const open = openPrisonerDecision(campaign, roster);
  if (!open) return { campaign: withoutDecision(campaign), events: [] };
  const day = date.toISOString().slice(0, 10);
  if (!isPrisonerEventDay(date) || open.openedOn >= day)
    return { campaign, events: [] };
  const mildest =
    open.kind === 'event'
      ? EVENT_RESPONSES.get(open.eventType)?.[0]
      : undefined;
  const settled = mildest
    ? resolvePrisonerDecision(campaign, open, mildest.id, date)
    : undefined;
  if (!settled || typeof settled === 'string')
    return { campaign: withoutDecision(campaign), events: [] };
  return {
    campaign: settled.campaign,
    events: [
      {
        id: `prisoner-decision-${open.openedOn}`,
        category: RandomEventCategory.PRISONER,
        severity: RandomEventSeverity.MINOR,
        title: 'Prisoner Matter Settled',
        description: `Nobody answered, so the guards chose. ${settled.note}`,
        effects: [],
        timestamp: date.toISOString(),
      },
    ],
  };
}

/**
 * The fortnightly check: an event applies at once or opens its choice, and with
 * no event more prisoners than capacity open the overflow choice.
 */
function fortnightlyCheck(
  campaign: ICampaign,
  date: Date,
  roster: IPrisonerGuards,
  random: RandomFn,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IRandomEvent[];
} {
  const day = date.toISOString().slice(0, 10);
  const held = guardedPrisoners(campaign).length;
  const places = prisonerPlaces(campaign, date);
  const { total } = prisonerCapacity(campaign, roster);
  let next: ICampaign = {
    ...campaign,
    prisonerCustody: { ...campaign.prisonerCustody, mondayOn: day },
  };
  const ask = (decision: IPrisonerDecision) => {
    next = {
      ...next,
      prisonerCustody: { ...next.prisonerCustody, decision },
    };
  };
  const events: IRandomEvent[] = processPrisonerEvents(
    held,
    date,
    random,
    total,
    places,
  ).map((event) => {
    if (EVENT_RESPONSES.has(event.eventType)) {
      ask({ kind: 'event', openedOn: day, eventType: event.eventType });
      return {
        ...event,
        description: `${event.description} Answer on the Personnel page before the next check.`,
      };
    }
    const notes = event.effects.flatMap((effect, index) => {
      const applied = applyPrisonerEffect(
        next,
        effect,
        date,
        `prisoner-event-${day}-${index}`,
        random,
      );
      next = applied.campaign;
      return applied.note ? [applied.note] : [];
    });
    return { ...event, description: [event.description, ...notes].join(' ') };
  });
  if (!events.length && places > total) {
    ask(overflowDecision(next, total, day));
    events.push({
      id: `prisoner-overflow-${day}`,
      category: RandomEventCategory.PRISONER,
      severity: RandomEventSeverity.MAJOR,
      title: 'Too Many Prisoners',
      description: `You hold ${held} prisoners${places > held ? `, who take ${places} places,` : ''} and can guard ${total}. Decide what to do on the Personnel page before the next check.`,
      effects: [],
      timestamp: date.toISOString(),
    });
  }
  return { campaign: next, events };
}

/**
 * The prisoners' day: the news of the captured, then what happens to those
 * under guard. Returns the same campaign when the day changes nothing.
 */
export function processPrisonerDay(
  campaign: ICampaign,
  date: Date,
  roster: IPrisonerGuards,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IRandomEvent[];
} {
  const news = captureNews(campaign, date);
  const guard = processGuardDay(news.campaign, date, roster);
  return {
    campaign: guard.campaign,
    events: [...news.events, ...guard.events],
  };
}

/**
 * Temporary capacity recovers on Mondays; the rest runs on the prisoner option
 * alone. A Monday already worked through is not worked again.
 */
function processGuardDay(
  campaign: ICampaign,
  date: Date,
  roster: IPrisonerGuards,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IRandomEvent[];
} {
  const day = date.toISOString().slice(0, 10);
  const custody = campaign.prisonerCustody;
  const doneToday = custody?.mondayOn === day;
  const percent = custody?.capacityPercent ?? DEFAULT_CAPACITY_PERCENT;
  const recovered =
    date.getUTCDay() === 1 && !doneToday && percent !== DEFAULT_CAPACITY_PERCENT
      ? {
          ...campaign,
          prisonerCustody: {
            ...custody,
            capacityPercent: degradeTemporaryCapacity(percent),
            mondayOn: day,
          },
        }
      : campaign;
  if (campaign.options.usePrisonerEvents === false)
    return {
      campaign: custody?.decision ? withoutDecision(recovered) : recovered,
      events: [],
    };
  const settled = settleDecision(recovered, date, roster);
  if (!guardedPrisoners(settled.campaign).length) return settled;
  const random = createDailyRandom(campaign, date, 'prisoners');
  const next = monthlyOffer(
    contractEndOffer(lapseOffer(settled.campaign, day), day, random),
    day,
    random,
  );
  if (!hasActiveContract(next) || doneToday || !isPrisonerEventDay(date))
    return { campaign: next, events: settled.events };
  const checked = fortnightlyCheck(next, date, roster, random);
  return {
    campaign: checked.campaign,
    events: [...settled.events, ...checked.events],
  };
}
