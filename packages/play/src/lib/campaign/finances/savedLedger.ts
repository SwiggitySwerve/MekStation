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

const REPEATED = 'A payment appears more than once.';
const CHANGED = 'An earlier payment was changed or removed.';

/**
 * Each payment ID may be added once. Old saves can already have repeated
 * IDs, so keep their exact entries without granting another payment.
 */
export function savedLedgerRefusal(
  stored: readonly SerializedTransaction[],
  incoming: readonly SerializedTransaction[],
  shared: boolean,
): string | undefined {
  if (preservesSavedLedger(stored, incoming)) {
    if (incoming.length === stored.length) return undefined;
    const paid = new Set(stored.map(({ id }) => id));
    for (const { id } of incoming.slice(stored.length)) {
      if (paid.has(id)) return REPEATED;
      paid.add(id);
    }
    return undefined;
  }
  if (!shared) return 'Earlier entries of the finances were changed.';

  // A room can report payments in another order. Match each stored row
  // once. An empty list marks an ID that has already been accounted for.
  const unmatched = new Map<string, SerializedTransaction[]>();
  for (const entry of stored) {
    const rows = unmatched.get(entry.id);
    if (rows) rows.push(entry);
    else unmatched.set(entry.id, [entry]);
  }
  for (const entry of incoming) {
    const rows = unmatched.get(entry.id);
    if (!rows) {
      unmatched.set(entry.id, []);
      continue;
    }
    if (rows.length === 0) return REPEATED;
    const index = rows.findIndex((row) => samePayment(row, entry));
    if (index === -1) return CHANGED;
    rows.splice(index, 1);
  }
  for (const rows of unmatched.values()) if (rows.length) return CHANGED;
  return undefined;
}
