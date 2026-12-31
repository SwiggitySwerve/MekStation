import type { SerializedTransaction } from '@/types/campaign/SerializedCampaign';
import type { Transaction } from '@/types/campaign/Transaction';

import { Money } from '@/types/campaign/Money';

function samePayment(
  entry: SerializedTransaction,
  next: SerializedTransaction | Transaction,
): boolean {
  const amount = next.amount;
  return (
    entry.id === next.id &&
    entry.type === next.type &&
    entry.amount === (amount instanceof Money ? amount.amount : amount)
  );
}

/**
 * An ordinary save can append entries but cannot change an earlier payment.
 * Check the same fields before adopting a server version in the browser and
 * before accepting a save on the server. Only live entries wrap amounts in Money.
 */
export function preservesSavedLedger(
  stored: readonly SerializedTransaction[],
  incoming: readonly (SerializedTransaction | Transaction)[],
): boolean {
  return stored.every((entry, index) => {
    const next = incoming[index];
    return !!next && samePayment(entry, next);
  });
}
