import type { IUnitSaleValue } from '@/lib/finances/unitSaleValue';
/**
 * What a whole-campaign save may do to the company's money. A page works out
 * its own changes and sends the finished record, so the server asks here
 * before it stores one: the ledger only grows, the balance follows from it,
 * and every trade is priced again from the stored record by the rule that
 * priced it on the page. See savedMoneyRefusal.RULES.md.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { TransactionType } from '@/types/campaign/enums/TransactionType';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  SerializedCampaignBody,
  SerializedTransaction,
} from '@/types/campaign/SerializedCampaign';

import { signFor } from '@/lib/finances/transactionSign';
import { Money } from '@/types/campaign/Money';

import {
  normalizeShoppingList,
  orderOfBatch,
} from '../acquisition/shoppingList';
import { companyPartPrice } from '../contracts/employerSupport';
import {
  boughtUnitId,
  hireTransactionId,
  hiringPrice,
  purchaseTransactionId,
} from '../markets/offerLifecycle';
import { partSalePrice } from '../markets/partSale';
import { purchaseUnit } from '../markets/unitMarket';
import { countParts } from '../partsInventory';
import { deserializeCampaignBody } from '../persistence/serializeCampaign';
import { skillTrainingPrice } from '../progression/skillTrainingCost';
import {
  trainingOfTransaction,
  type ISkillTraining,
} from '../progression/skillTrainingEntry';
import { orderRefund } from '../repair/orderPayment';

/** The sale price of a stored unit, worked out from the design on the server. */
export type StoredUnitSalePrice = (
  campaign: ICampaignWithCommand,
  unit: IRosterUnitProjection,
) => IUnitSaleValue['price'] | undefined;

const ORDER = 'tx-order-';
const REFUND = 'tx-refund-';
const UNIT_SALE = 'tx-sale-';
const PART_SALE = /^tx-part-sale-(.+)-\d+$/;

const sameEntry = (
  a: SerializedTransaction,
  b: SerializedTransaction | undefined,
): boolean => a.id === b?.id && a.type === b.type && a.amount === b.amount;

const signed = ({ type, amount }: SerializedTransaction): number =>
  signFor(type as TransactionType) * amount;

const isShared = (
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  hosted: boolean,
): boolean => hosted || !!(stored.coopSession ?? incoming.coopSession);

/**
 * The entries this save adds. The co-op ledger also moves by commands of the
 * campaign host, so its order says nothing there.
 */
function addedEntries(
  { finances: { transactions: before } }: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  shared: boolean,
): readonly SerializedTransaction[] {
  const { transactions } = incoming.finances;
  if (!shared) return transactions.slice(before.length);
  const known = new Set(before.map(({ id }) => id));
  return transactions.filter(({ id }) => !known.has(id));
}

/** The training steps this save pays for. */
export const savedTrainings = (
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  hosted: boolean,
): readonly ISkillTraining[] =>
  addedEntries(stored, incoming, isShared(stored, incoming, hosted)).flatMap(
    ({ id }) => trainingOfTransaction(id) ?? [],
  );

/**
 * Why the save's money does not follow from what is stored, if it does not.
 * `hosted` says that a live co-op host holds the campaign, whatever the records
 * say of a session.
 */
export function savedMoneyRefusal(
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  salePriceOf: StoredUnitSalePrice,
  hosted: boolean,
): string | undefined {
  const before = stored.finances.transactions;
  // The co-op ledger also moves by commands of the campaign host, which the
  // stored row can lag behind; there only the trades are checked.
  const shared = isShared(stored, incoming, hosted);
  const added = addedEntries(stored, incoming, shared);
  if (added.some(({ amount }) => !Number.isFinite(amount)))
    return 'An entry of the finances has no valid amount.';
  const net = added.reduce((sum, entry) => sum + signed(entry), 0);
  if (!shared) {
    if (
      !before.every((one, i) =>
        sameEntry(one, incoming.finances.transactions[i]),
      )
    )
      return 'Earlier entries of the finances were changed.';
    // A balance saved with a fraction loses it with its next entry.
    const due = stored.finances.balance + net;
    if (!(Math.abs(incoming.finances.balance - due) < 1))
      return 'The balance does not match the entries of the finances.';
  }
  const campaign: ICampaignWithCommand = deserializeCampaignBody(stored);
  const start: ICampaignWithCommand = shared
    ? {
        ...campaign,
        finances: {
          ...campaign.finances,
          balance: new Money(incoming.finances.balance - net),
        },
      }
    : campaign;
  return (
    purchaseRefusal(start, stored, incoming, added) ??
    hireRefusal(start, added) ??
    trainingRefusal(start, incoming, added) ??
    unitSaleRefusal(start, stored, incoming, added, salePriceOf) ??
    partSaleRefusal(start, incoming, added) ??
    orderRefusal(start, stored, incoming, added) ??
    refundRefusal(start, incoming, added)
  );
}

/** Each unit that came from the market was offered, and paid for in full. */
function purchaseRefusal(
  start: ICampaignWithCommand,
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  added: readonly SerializedTransaction[],
): string | undefined {
  const unitsOf = (body: SerializedCampaignBody): string[] =>
    [
      ...(body.rosterProjection?.units ?? []),
      ...(body.unitDeliveries ?? []),
    ].map(({ unitId }) => unitId);
  const owned = new Set(unitsOf(stored));
  const gained = new Set(
    unitsOf(incoming).filter(
      (id) => id.startsWith(boughtUnitId('')) && !owned.has(id),
    ),
  );
  const paid = new Map(
    added
      .filter(({ id }) => id.startsWith(purchaseTransactionId('')))
      .map(({ id, amount }) => [
        id.slice(purchaseTransactionId('').length),
        amount,
      ]),
  );
  const offerIds = new Set([
    ...paid.keys(),
    ...[...gained].map((id) => id.slice(boughtUnitId('').length)),
  ]);
  let campaign = start;
  for (const offerId of offerIds) {
    const bought = purchaseUnit(campaign, offerId, []);
    if (!bought.success || !bought.campaign)
      return `A unit cannot be bought: ${bought.reason}`;
    if ((paid.get(offerId) ?? 0) < new Money(bought.cost ?? 0).rounded().amount)
      return 'A bought unit was not paid for in full.';
    if (bought.swindled && gained.has(boughtUnitId(offerId)))
      return 'The seller of this unit never delivered it.';
    campaign = bought.campaign;
  }
  return undefined;
}

/**
 * A recruit costs what the stored offer says. An older save fills its first
 * market in the page, so an offer the record does not hold is not judged.
 */
function hireRefusal(
  { options, personnelMarket }: ICampaignWithCommand,
  added: readonly SerializedTransaction[],
): string | undefined {
  const underpaid = personnelMarket?.some((offer) => {
    const entry = added.find(({ id }) => id === hireTransactionId(offer.id));
    return (
      entry &&
      entry.amount < new Money(hiringPrice(options, offer)).rounded().amount
    );
  });
  return underpaid ? 'A recruit was not paid for in full.' : undefined;
}

/** A training step cost its price, and the campaign had the money for it. */
function trainingRefusal(
  { options }: ICampaignWithCommand,
  incoming: SerializedCampaignBody,
  added: readonly SerializedTransaction[],
): string | undefined {
  for (const { id, amount } of added) {
    const step = trainingOfTransaction(id);
    if (!step) continue;
    if (amount < skillTrainingPrice(step.skill, step.rating + 1, options))
      return 'Training was not paid for in full.';
    if (incoming.finances.balance < 0)
      return 'The campaign cannot pay for this training.';
  }
  return undefined;
}

function unitSaleRefusal(
  start: ICampaignWithCommand,
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  added: readonly SerializedTransaction[],
  salePriceOf: StoredUnitSalePrice,
): string | undefined {
  for (const { id, amount } of added) {
    if (!id.startsWith(UNIT_SALE)) continue;
    const unitId = id.slice(UNIT_SALE.length);
    const unit = stored.rosterProjection?.units.find(
      (one) => one.unitId === unitId,
    );
    if (
      !unit ||
      incoming.rosterProjection?.units.some((one) => one.unitId === unitId)
    )
      return 'A sold unit was not yours to sell, or is still here.';
    const price = salePriceOf(start, unit);
    if (price === undefined)
      return `The price of ${unit.unitName} could not be checked.`;
    if (amount > price)
      return `${unit.unitName} sells for ${new Money(price).format()}. Look at the price again.`;
  }
  return undefined;
}

/** All sales of a part bring no more than the lots that left the stores. */
function partSaleRefusal(
  start: ICampaignWithCommand,
  incoming: SerializedCampaignBody,
  added: readonly SerializedTransaction[],
): string | undefined {
  const income = new Map<string, number>();
  for (const { id, amount } of added) {
    const partId = PART_SALE.exec(id)?.[1];
    if (partId) income.set(partId, (income.get(partId) ?? 0) + amount);
  }
  const had = countParts(start.partsInventory);
  const left = countParts(incoming.partsInventory);
  for (const [partId, amount] of income) {
    const gone = (had.get(partId) ?? 0) - (left.get(partId) ?? 0);
    if (amount > partSalePrice(start, partId, gone))
      return 'Parts were sold for more than they are worth.';
  }
  return undefined;
}

type SavedOrder = NonNullable<
  SerializedCampaignBody['shoppingList']
>['items'][number];

const ordersOf = ({
  shoppingList,
}: Pick<
  SerializedCampaignBody | ICampaignWithCommand,
  'shoppingList'
>): readonly SavedOrder[] => shoppingList?.items ?? [];

/** A quantity that is no amount of units counts as none. */
const unitCount = (orders: readonly SavedOrder[]): number =>
  orders.reduce(
    (sum, { quantity }) =>
      Number.isFinite(quantity) && quantity > 0 ? sum + quantity : sum,
    0,
  );

/**
 * The orders of both records without those the stored one had delivered. Their
 * units are in stores, so they neither cover a new order nor earn a refund.
 * Both are read as the page reads them, with an old save's repeated ids told
 * apart.
 */
function openOrders(
  start: ICampaignWithCommand,
  incoming: SerializedCampaignBody,
): Record<'before' | 'now', readonly SavedOrder[]> {
  const isDelivered = ({ status }: SavedOrder) => status === 'delivered';
  const arrived = new Set(
    ordersOf(start)
      .filter(isDelivered)
      .map(({ id }) => id),
  );
  return {
    before: ordersOf(start).filter((one) => !isDelivered(one)),
    now: ordersOf({
      shoppingList: normalizeShoppingList(
        incoming.shoppingList,
        incoming.currentDate,
        incoming.partsInventory,
      ),
    }).filter((one) => !isDelivered(one) || !arrived.has(one.id)),
  };
}

/**
 * Units ordered today were paid at their price. The options and repairs may
 * have changed in the same save, so the lower of the two prices is enough.
 * Orders of a day that has passed since depend on that day and are not judged.
 * Nor is a refit's order, which the refit's price paid for; one that no longer
 * names its refit counts as new. An order and its batches are judged together:
 * what they wait for of each part may be split, taken over by a refit or
 * delivered, and whatever it grows by has to be paid.
 */
function orderRefusal(
  start: ICampaignWithCommand,
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  added: readonly SerializedTransaction[],
): string | undefined {
  if (stored.currentDate !== incoming.currentDate) return undefined;
  const paidAlone = ({ refitOrderId, takenOver }: SavedOrder) =>
    !refitOrderId || takenOver;
  const open = openOrders(start, incoming);
  const now = open.now.filter(paidAlone);
  if (now.length === 0) return undefined;
  const after = {
    ...deserializeCampaignBody(incoming),
    shoppingList: start.shoppingList,
  };
  const underpaid = [...new Set(now.map(({ id }) => orderOfBatch(id)))].some(
    (order) => {
      const ofOrder = ({ id }: SavedOrder) => orderOfBatch(id) === order;
      const waiting = now.filter(ofOrder);
      const waited = open.before.filter(paidAlone).filter(ofOrder);
      let due = 0;
      for (const partId of new Set(waiting.map((one) => one.partId))) {
        const ofPart = (one: SavedOrder) => one.partId === partId;
        const more =
          unitCount(waiting.filter(ofPart)) - unitCount(waited.filter(ofPart));
        if (more > 0)
          due += Math.min(
            companyPartPrice(start, partId, more),
            companyPartPrice(after, partId, more),
          );
      }
      const paid = added.find(({ id }) => id === ORDER + order)?.amount ?? 0;
      return paid < due;
    },
  );
  return underpaid ? 'An order was not paid for in full.' : undefined;
}

/**
 * A refund returns a share of what is left of the order's payment, once the
 * order is closed. Units found early are a batch of their own (`batchId`) and
 * share the payment of their order, each unit an equal part of it, so units
 * that stay on the list earn nothing. Each refund and each batch's price is
 * rounded by itself, which may add a C-bill for each order on the list.
 */
function refundRefusal(
  start: ICampaignWithCommand,
  incoming: SerializedCampaignBody,
  added: readonly SerializedTransaction[],
): string | undefined {
  const ledger = incoming.finances.transactions;
  const refunds = added.filter(({ id }) => id.startsWith(REFUND));
  const open = openOrders(start, incoming);
  for (const { id } of refunds) {
    const orderId = id.slice(REFUND.length);
    if (
      ledger.filter((one) => one.id === id).length > 1 ||
      incoming.shoppingList?.items.some((one) => one.id === orderId) ||
      incoming.refitOrders?.some(
        (one) => one.id === orderId && one.status !== 'cancelled',
      )
    )
      return 'An order was refunded and kept.';
    const order = orderOfBatch(orderId);
    const ofOrder = (one: SerializedTransaction): boolean =>
      one.id.startsWith(REFUND) &&
      orderOfBatch(one.id.slice(REFUND.length)) === order;
    const total = (entries: readonly SerializedTransaction[]): number =>
      entries.reduce((sum, { amount }) => sum + amount, 0);
    const now = refunds.filter(ofOrder);
    const paid = ledger.find((one) => one.id === ORDER + order)?.amount ?? 0;
    const left = paid - total(ledger.filter(ofOrder)) + total(now);
    const ofFamily = (one: SavedOrder) => orderOfBatch(one.id) === order;
    const listed = ordersOf(start).filter(ofFamily);
    const gone =
      unitCount(open.before.filter(ofFamily)) -
      unitCount(open.now.filter(ofFamily));
    // An order placed since the stored save has no units there to compare.
    const cancelled =
      unitCount(listed) > 0
        ? (left * Math.max(0, gone)) / unitCount(listed)
        : left;
    const due = Math.max(
      orderRefund(start, cancelled),
      orderRefund(incoming, cancelled),
    );
    if (total(now) > due + (now.length - 1) + listed.length)
      return 'A refund is more than the order cost.';
  }
  return undefined;
}
