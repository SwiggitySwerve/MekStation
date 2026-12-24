/**
 * What an employer pays for units lost in battle: the second part of the
 * contract's support term. Rules: contracts/RULES.md.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { equipmentPriceMultiplier } from '@/lib/finances/equipmentPrice';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import type { IOutcomeUnitWritePlan } from '../battleUnitManifest';
import type { IDayEvent } from '../dayPipeline';

import { isBeyondRepair } from '../repair/beyondRepair';
import { isActiveRepairTicket } from '../repair/repairTicketLifecycle';
import { battleLossShare } from './contractTerms';

/**
 * Pays the outcome's contract share for each unit this battle put beyond
 * repair (`isBeyondRepair`), once per match and unit: a unit left on a lost
 * field, or without its frame (ResolveScenarioTracker.java:2376-2399 at
 * e7adc2c). A recovered wreck is repaired instead. The price is the purchase
 * price (CampaignOption.java:939-940, sale value is off by default). A paid
 * unit's open repair orders are cancelled, because finishing a center torso
 * order would bring the unit back.
 *
 * Returns `after` itself when nothing is paid, with the day events that tell
 * the player.
 */
export function payBattleLosses<T extends ICampaign>({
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
  let { finances, repairQueue } = after;
  const events: IDayEvent[] = [];
  const { contractId, matchId } = outcome;
  const contract = contractId ? before.missions.get(contractId) : undefined;
  const terms =
    isContract(contract) && !isContractInert(contract)
      ? contract.terms
      : undefined;
  const share = terms ? battleLossShare(terms.agreed.support) : 0;
  if (!share) return { campaign: after, events };

  for (const { delta, rosterUnitId: unitId } of plan.writes) {
    const limits = after.unitMaxStates?.[unitId];
    const lost = (state: IUnitCombatState | undefined): boolean =>
      !!state && isBeyondRepair(state, limits);
    if (
      !lost(after.unitCombatStates[unitId]) ||
      lost(before.unitCombatStates[unitId])
    )
      continue;

    const id = `tx-battle-loss-${matchId}-${unitId}`;
    if (finances.transactions.some((paid) => paid.id === id)) continue;
    const name =
      outcome.report.units.find((unit) => unit.unitId === delta.unitId)
        ?.designation ?? unitId;
    const data = { matchId, contractId, unitId };
    const price = limits?.newPrice;
    if (!price) {
      events.push({
        type: 'battle_loss_price_unknown',
        description: `No battle loss compensation for ${name}: its price is not known.`,
        severity: 'warning',
        data,
      });
      continue;
    }
    const value = new Money(
      Math.round(
        price.cBills * equipmentPriceMultiplier(before.options, '', price),
      ),
    );
    const amount = value.multiply(share);
    finances = recordTransaction(finances, {
      id,
      type: TransactionType.BattleLossCompensation,
      amount,
      date: before.currentDate,
      description: `Battle loss compensation for ${name}`,
    });
    repairQueue = repairQueue?.map((ticket) =>
      ticket.unitId === unitId && isActiveRepairTicket(ticket)
        ? { ...ticket, status: 'cancelled' }
        : ticket,
    );
    events.push({
      type: 'battle_loss_compensation',
      description: `${name} was lost in battle. The employer paid ${amount.format()}, ${Math.round(share * 100)}% of its price.`,
      severity: 'info',
      data: { ...data, amount: amount.amount },
    });
  }
  const paid = finances !== after.finances;
  return {
    campaign: paid ? { ...after, finances, repairQueue } : after,
    events,
  };
}
