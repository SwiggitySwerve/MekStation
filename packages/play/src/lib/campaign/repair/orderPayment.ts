/**
 * Pays for an order when it is placed and gives the money back when it is
 * cancelled in time. The order keeps the price it was paid (`price`), so a
 * refund never exceeds the payment and an order from before orders cost
 * anything gives nothing back.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

/** Why the campaign cannot place an order at this price, if it cannot. */
export function orderPriceRefusal(
  { finances }: Pick<ICampaign, 'finances'>,
  price: number,
): string | undefined {
  if (!Number.isSafeInteger(price * 100) || price < 0)
    return 'The price of this order cannot be worked out. Check the quantity.';
  const funds = finances.balance.amount;
  return price > funds
    ? `This costs ${price.toLocaleString('en-US')} C-bills and the campaign has ${funds.toLocaleString('en-US')}.`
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

/** The caller removes or closes the order in the same change. */
export function refundOrder(
  campaign: Pick<ICampaign, 'finances' | 'currentDate'>,
  { orderId, price, description }: Omit<IOrderPayment, 'type'>,
): ICampaign['finances'] {
  return record(
    campaign,
    `tx-refund-${orderId}`,
    TransactionType.Income,
    price,
    description,
  );
}
