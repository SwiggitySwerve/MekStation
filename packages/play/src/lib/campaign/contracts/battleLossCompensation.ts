/**
 * What an employer pays for units lost in battle: the second part of the
 * contract's support term. The employer takes the wreck when it pays, so the
 * player chooses between the money and the wreck. Rules: contracts/RULES.md.
 */
import type { IBattleLossOffer } from '@/types/campaign/BattleLossOffer';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { isBeyondRepair } from '@/lib/finances/beyondRepair';
import { unitPriceMultiplier } from '@/lib/finances/equipmentPrice';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { unitSaleValue } from '@/lib/finances/unitSaleValue';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { isContract } from '@/types/campaign/Mission';
import { formatCBills, Money } from '@/types/campaign/Money';

import type { IOutcomeUnitWritePlan } from '../battleUnitManifest';
import type { IDayEvent } from '../dayPipeline';

import { localMarketRefusal } from '../markets/offerLifecycle';
import { campaignWithoutUnit } from '../markets/unitDeparture';
import { recoverWreck } from '../repair/beyondRepair';
import { buildTicketsFromUnitState } from '../repair/repairQueueBuilder';
import { isActiveRepairTicket } from '../repair/repairTicketLifecycle';
import { scaledShare, termsUnderOptions } from './contractPayOptions';
import { battleLossShare } from './contractTerms';

const PAYMENT_PREFIX = 'tx-battle-loss-';

const paymentId = (matchId: string, unitId: string): string =>
  `${PAYMENT_PREFIX}${matchId}-${unitId}`;

/** Whether the ledger has a payment for this unit's wreck, from any battle. */
export const isBattleLossPaid = (
  transactions: readonly { readonly id: string }[],
  unitId: string,
): boolean =>
  transactions.some(
    ({ id }) => id.startsWith(PAYMENT_PREFIX) && id.endsWith(`-${unitId}`),
  );

/** Whether the campaign still has this unit as something to give up for good. */
function isLost(campaign: ICampaign, unitId: string): boolean {
  const state = campaign.unitCombatStates?.[unitId];
  return !!state && isBeyondRepair(state, campaign.unitMaxStates?.[unitId]);
}

/**
 * Offers the outcome's contract share for each unit this battle put beyond
 * repair (`isBeyondRepair`), once per match and unit: a unit left on a lost
 * field, or without its frame (ResolveScenarioTracker.java:2376-2399 at
 * e7adc2c). A recovered wreck is repaired instead. The price is the purchase
 * price, or with `battleLossPaysSaleValue` what the unit would have sold for
 * in the quality and condition it took into the battle
 * (ResolveScenarioTracker.java:2369-2372). The open repair orders of an offered
 * wreck are cancelled, because finishing a center torso order would bring the
 * unit back.
 *
 * Returns `after` itself when nothing is offered, with the day events that
 * tell the player.
 */
export function offerBattleLosses<T extends ICampaign>({
  before,
  after,
  outcome,
  plan,
}: {
  /** The campaign as the battle found it. */
  readonly before: ICampaign;
  /** The campaign with the battle's damage and any closing payment. */
  readonly after: T;
  readonly outcome: ICombatOutcome;
  readonly plan: IOutcomeUnitWritePlan;
}): { readonly campaign: T; readonly events: IDayEvent[] } {
  let { repairQueue } = after;
  const offers: IBattleLossOffer[] = [];
  const events: IDayEvent[] = [];
  const { contractId, matchId } = outcome;
  const contract = contractId ? before.missions.get(contractId) : undefined;
  const terms =
    isContract(contract) && !isContractInert(contract)
      ? contract.terms
      : undefined;
  const share = terms
    ? scaledShare(
        termsUnderOptions(before.options, terms),
        'battleLoss',
        battleLossShare(terms.agreed.support),
      )
    : 0;
  if (!share || !contractId) return { campaign: after, events };

  for (const { delta, rosterUnitId: unitId } of plan.writes) {
    if (!isLost(after, unitId) || isLost(before, unitId)) continue;
    // An older save may have paid for it already.
    if (
      after.finances.transactions.some(
        ({ id }) => id === paymentId(matchId, unitId),
      )
    )
      continue;
    const unitName =
      outcome.report.units.find((unit) => unit.unitId === delta.unitId)
        ?.designation ?? unitId;
    const data = { matchId, contractId, unitId };
    const price = after.unitMaxStates?.[unitId]?.newPrice;
    if (!price) {
      events.push({
        type: 'battle_loss_price_unknown',
        description: `No battle loss compensation for ${unitName}: its price is not known.`,
        severity: 'warning',
        data,
      });
      continue;
    }
    const bySale = !!before.options.battleLossPaysSaleValue;
    const value = bySale
      ? unitSaleValue(before, unitId, price, price.cBills).price
      : Math.round(price.cBills * unitPriceMultiplier(before.options, price));
    const amount = Math.round(value * share);
    offers.push({ ...data, unitName, amount });
    repairQueue = repairQueue?.map((ticket) =>
      ticket.unitId === unitId && isActiveRepairTicket(ticket)
        ? { ...ticket, status: 'cancelled' }
        : ticket,
    );
    events.push({
      type: 'battle_loss_offer',
      description: `${unitName} was lost in battle. The employer offers ${formatCBills(amount)} for the wreck, ${Math.round(share * 100)}% of its ${bySale ? 'selling ' : ''}price.`,
      severity: 'warning',
      data: { ...data, amount },
    });
  }
  if (offers.length === 0) return { campaign: after, events };
  const offered = new Set(offers.map(({ unitId }) => unitId));
  return {
    campaign: {
      ...after,
      battleLossOffers: [
        ...(after.battleLossOffers ?? []).filter(
          ({ unitId }) => !offered.has(unitId),
        ),
        ...offers,
      ],
      repairQueue,
    },
    events,
  };
}

/**
 * The offers that wait for a choice. A wreck the GM made whole again, or that
 * left the campaign some other way, has none.
 */
export function openBattleLossOffers(
  campaign: ICampaign,
): readonly IBattleLossOffer[] {
  return (campaign.battleLossOffers ?? []).filter(({ unitId }) =>
    isLost(campaign, unitId),
  );
}

/**
 * Why a wreck cannot be sold or refitted: its offer waits for a choice, it was
 * left on a field the enemy held, or an older save shows that the employer paid
 * for it and left it on the roster.
 */
export function wreckClaimRefusal(
  campaign: ICampaign,
  unitId: string,
): string | undefined {
  if (openBattleLossOffers(campaign).some((offer) => offer.unitId === unitId))
    return 'Choose first on the campaign page: take the employer’s money or keep the wreck.';
  const state = campaign.unitCombatStates?.[unitId];
  if (state?.leftOnField && isLost(campaign, unitId))
    return 'This wreck was left on a field the enemy held, so it is no longer yours to sell or refit.';
  const matchId = state?.lastCombatOutcomeId;
  return matchId &&
    isLost(campaign, unitId) &&
    campaign.finances.transactions.some(
      ({ id }) => id === paymentId(matchId, unitId),
    )
    ? 'The employer paid for this wreck, so it is no longer yours to sell or refit.'
    : undefined;
}

/** Why this browser cannot choose now. In co-op the host decides. */
export function battleLossChoiceRefusal(
  campaign: Pick<ICampaign, 'coopSession'>,
  dayAdvanceInFlight = false,
): string | undefined {
  return campaign.coopSession?.mode === 'guest'
    ? 'Only the host chooses between the money and the wreck.'
    : localMarketRefusal({}, dayAdvanceInFlight);
}

/** Take the Money: the employer pays once and the wreck leaves the roster. */
export function takeBattleLossMoney(
  campaign: ICampaign,
  { matchId, unitId, unitName, amount }: IBattleLossOffer,
): Partial<ICampaign> & Pick<ICampaign, 'forces'> {
  return {
    ...campaignWithoutUnit(campaign, unitId),
    finances: recordTransaction(campaign.finances, {
      id: paymentId(matchId, unitId),
      type: TransactionType.BattleLossCompensation,
      amount: new Money(amount),
      date: campaign.currentDate,
      description: `Battle loss compensation for ${unitName}`,
    }),
  };
}

/**
 * Keep the Wreck: no payment, and the wreck is the company's like any other.
 * One whose frame holds gets its repair orders; one without can only be sold.
 */
export function keepBattleLossWreck(
  campaign: ICampaign,
  { matchId, unitId }: IBattleLossOffer,
): Partial<ICampaign> & Pick<ICampaign, 'forces'> {
  const maxState = campaign.unitMaxStates?.[unitId];
  const lost = campaign.unitCombatStates[unitId];
  const state =
    lost && recoverWreck({ ...lost, leftOnField: undefined }, maxState);
  const known = new Set(campaign.repairQueue?.map(({ ticketId }) => ticketId));
  const tickets =
    state && maxState
      ? buildTicketsFromUnitState({
          state,
          maxState,
          matchId,
          createdAt: campaign.currentDate.toISOString(),
        }).filter(({ ticketId }) => !known.has(ticketId))
      : [];
  return {
    forces: campaign.forces,
    battleLossOffers: campaign.battleLossOffers?.filter(
      (offer) => offer.unitId !== unitId,
    ),
    ...(state && {
      unitCombatStates: { ...campaign.unitCombatStates, [unitId]: state },
    }),
    ...(tickets.length && {
      repairQueue: [...(campaign.repairQueue ?? []), ...tickets],
    }),
  };
}
