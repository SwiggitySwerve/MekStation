/**
 * What an event or an answer to one does to the campaign: money, company
 * morale, prisoners who escape, die or are freed, and temporary capacity.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRandomEventEffect } from '@/types/campaign/events/randomEventTypes';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money, formatCBills } from '@/types/campaign/Money';
import { MORALE_DEFAULT } from '@/types/campaign/Prestige';
import { plural } from '@/utils/formatting/plural';
import { itemAt } from '@/utils/indexed';

import type { RandomFn } from '../utils/campaignRng';

import { evaluateMoraleTransition } from '../prestige/moraleStateMachine';
import { changedCapacityPercent, DEFAULT_CAPACITY_PERCENT } from './capacity';
import { guardedPrisoners } from './fate';
import { withoutPrisoners } from './ransom';

export type PrisonerEffect =
  | IRandomEventEffect
  | { readonly type: 'capacity_change'; readonly value: number }
  | { readonly type: 'prisoner_release'; readonly count: number };

export interface IPrisonerChange {
  readonly campaign: ICampaign;
  /** What happened, when it needs saying. */
  readonly note?: string;
}

/** Takes `count` of the ids, drawn one at a time from the stream. */
export function drawIds(
  ids: readonly string[],
  count: number,
  random: RandomFn,
): string[] {
  const left = [...ids];
  return Array.from({ length: Math.min(count, left.length) }, () =>
    itemAt(left.splice(Math.floor(random() * left.length), 1), 0),
  );
}

/** Moves the temporary capacity percentage by `delta`. */
export function withCapacityChange(
  campaign: ICampaign,
  delta: number,
): ICampaign {
  return {
    ...campaign,
    prisonerCustody: {
      ...campaign.prisonerCustody,
      capacityPercent: changedCapacityPercent(
        campaign.prisonerCustody?.capacityPercent ?? DEFAULT_CAPACITY_PERCENT,
        delta,
      ),
    },
  };
}

/**
 * Applies one effect and says what it did. A positive amount is income and a
 * negative one a cost; company morale can only fall a step.
 */
export function applyPrisonerEffect(
  campaign: ICampaign,
  effect: PrisonerEffect,
  date: Date,
  transactionId: string,
  random: RandomFn,
): IPrisonerChange {
  if (effect.type === 'financial') {
    return {
      campaign: {
        ...campaign,
        finances: {
          ...campaign.finances,
          ...recordTransaction(campaign.finances, {
            id: transactionId,
            type:
              effect.amount < 0
                ? TransactionType.Expense
                : TransactionType.Income,
            amount: new Money(Math.abs(effect.amount)),
            date,
            description: effect.description,
          }),
        },
      },
      note: `${formatCBills(Math.abs(effect.amount))} ${effect.amount < 0 ? 'spent' : 'received'}.`,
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
  if (effect.type === 'capacity_change') {
    return {
      campaign: withCapacityChange(campaign, effect.value),
      note: `Holding capacity ${effect.value < 0 ? 'fell' : 'rose'} by ${Math.abs(effect.value)} points for now.`,
    };
  }
  if (
    effect.type !== 'prisoner_escape' &&
    effect.type !== 'prisoner_casualty' &&
    effect.type !== 'prisoner_release'
  )
    return { campaign };
  const ids = guardedPrisoners(campaign).map(({ id }) => id);
  if (!ids.length) return { campaign };
  const gone = drawIds(
    ids,
    effect.type === 'prisoner_escape'
      ? Math.max(1, Math.round(ids.length * effect.percentage))
      : effect.count,
    random,
  );
  const fate = {
    prisoner_escape: 'escaped',
    prisoner_casualty: 'died',
    prisoner_release: 'were freed',
  }[effect.type];
  return {
    campaign: { ...campaign, ...withoutPrisoners(campaign, gone) },
    note: `${plural(gone.length, 'prisoner')} ${fate}.`,
  };
}
