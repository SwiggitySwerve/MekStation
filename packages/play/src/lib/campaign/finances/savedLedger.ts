import type { SerializedTransaction } from '@/types/campaign/SerializedCampaign';
import type { Transaction } from '@/types/campaign/Transaction';

import { Money } from '@/types/campaign/Money';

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
    if (!next || entry.id !== next.id || entry.type !== next.type) return false;
    const amount = next.amount;
    return entry.amount === (amount instanceof Money ? amount.amount : amount);
  });
}
