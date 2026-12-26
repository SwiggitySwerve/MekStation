/**
 * Pays the profit shares of the day's contract payments.
 *
 * A contract pays in the day step, or when a battle result is applied before
 * it. Both date the payment with the campaign's current day, which the day
 * step has not finished yet, so sharing the payments dated that day reaches
 * each one. Earlier days are never looked at again. The share's transaction id
 * comes from the payment's, so a repeated day cannot pay it twice.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { getNumShares } from '@/lib/campaign/ranks/rankPay';
import { campaignRankSystem } from '@/lib/campaign/ranks/rankSystems';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  CLOSURE_PAYMENT,
  INSTALLMENT_PAYMENT,
  SETTLEMENT_PAYMENT,
} from '../contracts/contractPaymentIds';
import {
  DayPhase,
  PERSONNEL_NEWS,
  type IDayEvent,
  type IDayProcessor,
} from '../dayPipeline';
import { buildPilotLookup } from '../utils/pilotLookup';
import { isFinalPayment } from './serviceProcessor';

const CONTRACT_INCOME = [
  INSTALLMENT_PAYMENT,
  SETTLEMENT_PAYMENT,
  CLOSURE_PAYMENT,
];

const calendarDay = (date: Date) => date.toISOString().slice(0, 10);

/** One sentence about the shares of a payment, with what names that payment. */
const news = (
  campaign: ICampaign,
  paymentId: string,
  description: string,
  severity: IDayEvent['severity'],
): IDayEvent => {
  const ended = Array.from(campaign.missions.keys()).find((id) =>
    isFinalPayment(paymentId, id),
  );
  return {
    type: PERSONNEL_NEWS,
    description,
    severity,
    data: { paymentId, ...(ended && { contractId: ended }) },
  };
};

/** The shares held by everyone on the roster. */
function sharesHeld(campaign: ICampaign, stores: ICampaignDayStores): number {
  const pilots = buildPilotLookup(stores.vault.getState().pilots);
  const rankSystem = campaignRankSystem(campaign.options.rankSystemCode);
  const sharesForAll = campaign.options.sharesForAll ?? true;
  return stores.roster
    .getState()
    .pilots.reduce(
      (sum, entry) =>
        sum +
        getNumShares(
          entry,
          pilots.get(entry.pilotId) ?? null,
          rankSystem,
          sharesForAll,
        ),
      0,
    );
}

/**
 * MekHQ `Finances.java:603` (e7adc2c): a part of each contract payment goes to
 * the share holders, and nothing does when the campaign cannot afford it.
 */
export function createProfitShareProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'profit-shares',
    phase: DayPhase.FINANCES,
    displayName: 'Profit Shares',

    process(campaign) {
      const percent = campaign.options.sharesPercent ?? 20;
      const today = calendarDay(campaign.currentDate);
      const { transactions } = campaign.finances;
      const posted = new Set(transactions.map((tx) => tx.id));
      const due = campaign.options.useShareSystem
        ? transactions.filter(
            (tx) =>
              CONTRACT_INCOME.some((prefix) => tx.id.startsWith(prefix)) &&
              calendarDay(tx.date) === today &&
              !posted.has(`tx-shares-${tx.id}`),
          )
        : [];
      if (due.length === 0 || sharesHeld(campaign, stores) === 0)
        return { events: [], campaign };

      let finances = campaign.finances;
      const events: IDayEvent[] = [];
      for (const income of due) {
        const amount = income.amount.multiply(percent / 100).rounded();
        if (!amount.isPositive()) continue;
        if (amount.compareTo(finances.balance) > 0) {
          events.push(
            news(
              campaign,
              income.id,
              `Profit shares of ${amount.format()} were not paid: there is not enough money.`,
              'warning',
            ),
          );
          continue;
        }
        finances = recordTransaction(finances, {
          id: `tx-shares-${income.id}`,
          type: TransactionType.Expense,
          amount,
          date: campaign.currentDate,
          description: `Profit shares (${percent}%): ${income.description}`,
        });
        events.push(
          news(
            campaign,
            income.id,
            `Profit shares paid: ${amount.format()}.`,
            'info',
          ),
        );
      }

      return {
        events,
        campaign: {
          ...campaign,
          finances,
        },
      };
    },
  };
}
