/**
 * One campaign day for the prisoners: ransom offers lapse and arrive, and the
 * fortnightly events change who is held, the funds and company morale.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IRandomEvent,
  IRandomEventEffect,
} from '@/types/campaign/events/randomEventTypes';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { MORALE_DEFAULT } from '@/types/campaign/Prestige';

import { processPrisonerEvents } from '../events/prisonerEvents';
import { evaluateMoraleTransition } from '../prestige/moraleStateMachine';
import { createDailyRandom, type RandomFn } from '../utils/campaignRng';
import {
  contractEndRansomOffer,
  monthlyRansomOffer,
  withoutPrisoners,
} from './ransom';

/** A monthly offer needs this on 2d6 (PrisonerEventManager.java:74,654-661). */
const RANSOM_TARGET = 10;
/** One contract end in 20 brings no offer (PrisonerMissionEndEvent.java:74,150-151). */
const NO_END_OFFER_CHANCE = 20;

const hasActiveContract = (campaign: ICampaign): boolean =>
  Array.from(campaign.missions.values()).some(
    (mission) =>
      isContract(mission) &&
      mission.status === MissionStatus.ACTIVE &&
      !isContractInert(mission),
  );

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
  const die = () => Math.floor(random() * 6) + 1;
  if (
    !date.endsWith('-01') ||
    campaign.prisonerRansomOffer ||
    !campaign.prisoners?.length ||
    !hasActiveContract(campaign) ||
    die() + die() < RANSOM_TARGET
  )
    return campaign;
  return {
    ...campaign,
    prisonerRansomOffer: monthlyRansomOffer(campaign.prisoners, date),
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
  const ended = (campaign.prisoners ?? []).filter((one) => {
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

/** Applies one event effect and says what it did, if it needs saying. */
function applyEffect(
  campaign: ICampaign,
  effect: IRandomEventEffect,
  date: Date,
  eventId: string,
  random: RandomFn,
): { readonly campaign: ICampaign; readonly note?: string } {
  if (effect.type === 'financial') {
    return {
      campaign: {
        ...campaign,
        finances: {
          ...campaign.finances,
          ...recordTransaction(campaign.finances, {
            id: eventId,
            type: TransactionType.Expense,
            amount: new Money(-effect.amount),
            date,
            description: effect.description,
          }),
        },
      },
      note: `${-effect.amount} C-bills spent.`,
    };
  }
  if (effect.type === 'morale_change') {
    // Company morale moves one step at a time.
    const { to, transition } = evaluateMoraleTransition(
      campaign.moraleState ?? MORALE_DEFAULT,
      { recentVictories: 0, recentDefeats: 1, payMet: null, desertions: 0 },
      date.toISOString(),
    );
    if (!transition) return { campaign };
    return {
      campaign: {
        ...campaign,
        moraleState: to,
        moraleTransitions: [
          ...(campaign.moraleTransitions ?? []),
          { ...transition, reason: 'Morale fell: trouble among the prisoners' },
        ],
      },
      note: 'Company morale fell.',
    };
  }
  if (effect.type !== 'prisoner_escape' && effect.type !== 'prisoner_casualty')
    return { campaign };
  const ids = (campaign.prisoners ?? []).map(({ id }) => id);
  const count = Math.min(
    ids.length,
    effect.type === 'prisoner_casualty'
      ? effect.count
      : Math.max(1, Math.round(ids.length * effect.percentage)),
  );
  const gone = Array.from(
    { length: count },
    () => ids.splice(Math.floor(random() * ids.length), 1)[0],
  );
  return {
    campaign: { ...campaign, ...withoutPrisoners(campaign, gone) },
    note: `${count} prisoner(s) ${effect.type === 'prisoner_escape' ? 'escaped' : 'died'}.`,
  };
}

/**
 * Runs on the prisoner option alone. Returns the same campaign when the day
 * changes nothing.
 */
export function processPrisonerDay(
  campaign: ICampaign,
  date: Date,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IRandomEvent[];
} {
  if (
    campaign.options.usePrisonerEvents === false ||
    !campaign.prisoners?.length
  )
    return { campaign, events: [] };
  const day = date.toISOString().slice(0, 10);
  const random = createDailyRandom(campaign, date, 'prisoners');
  let next = monthlyOffer(
    contractEndOffer(lapseOffer(campaign, day), day, random),
    day,
    random,
  );
  if (!hasActiveContract(next)) return { campaign: next, events: [] };
  const events = processPrisonerEvents(
    next.prisoners?.length ?? 0,
    date,
    random,
  ).map((event) => {
    const notes = event.effects.flatMap((effect, index) => {
      const applied = applyEffect(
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
  return { campaign: next, events };
}
