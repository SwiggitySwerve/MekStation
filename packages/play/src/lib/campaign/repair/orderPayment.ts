/**
 * Pays for an order when it is placed and gives money back when it is
 * cancelled in time: the campaign's refund share of the price the order keeps
 * (`price`), so a refund never exceeds the payment and an order from before orders cost
 * anything gives nothing back.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money, formatCBills, wholeCBills } from '@/types/campaign/Money';

/** Why the campaign cannot place an order at this price, if it cannot. */
export function orderPriceRefusal(
  { finances }: Pick<ICampaign, 'finances'>,
  price: number,
): string | undefined {
  if (!Number.isSafeInteger(price * 100) || price < 0)
    return 'The price of this order cannot be worked out. Check the quantity.';
  const funds = finances.balance.amount;
  return price > funds
    ? `This costs ${formatCBills(price)} and the campaign has ${wholeCBills(funds)}.`
    : undefined;
}

interface IOrderPayment {
  readonly orderId: string;
  readonly price: number;
  readonly type: TransactionType.PartPurchase | TransactionType.Repair;
  readonly description: string;
}

function record(
  { finances, currentDate }: Pick<ICampaign, 'finances' | 'currentDate'>,
  id: string,
  type: TransactionType,
  price: number,
  description: string,
): ICampaign['finances'] {
  if (price <= 0) return finances;
  return {
    ...finances,
    ...recordTransaction(finances, {
      id,
      type,
      amount: new Money(price),
      date: currentDate,
      description,
    }),
  };
}

export function payForOrder(
  campaign: Pick<ICampaign, 'finances' | 'currentDate'>,
  { orderId, price, type, description }: IOrderPayment,
): ICampaign['finances'] {
  return record(campaign, `tx-order-${orderId}`, type, price, description);
}

/**
 * What comes back when an order paid at `price` is cancelled, in whole C-bills
 * (MekHQ gui/adapter/PartsTableMouseAdapter.java:127-143). A save without the
 * setting gets all of it.
 */
export function orderRefund(
  { options }: Pick<ICampaign, 'options'>,
  price: number,
): number {
  const share = options.cancelledOrderRefundMultiplier;
  return share === undefined || share === 1
    ? price
    : Math.min(price, Math.round(price * share));
}

/** A refund's id in the ledger is this and the order's; the server takes one. */
export const REFUND = 'tx-refund-';

/** The caller removes or closes the order in the same change. */
export function refundOrder(
  campaign: Pick<ICampaign, 'finances' | 'currentDate' | 'options'>,
  { orderId, price, description }: Omit<IOrderPayment, 'type'>,
): ICampaign['finances'] {
  return record(
    campaign,
    `${REFUND}${orderId}`,
    TransactionType.Income,
    orderRefund(campaign, price),
    description,
  );
}
