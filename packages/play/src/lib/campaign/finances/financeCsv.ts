/**
 * The campaign ledger as a CSV file: the Date, Type, Description, Amount and
 * running balance that MekHQ exports (Finances.java:728-743, e7adc2c).
 */

import type { Transaction } from '@/types/campaign/Transaction';

import { signFor } from '@/lib/campaign/fastForward/invariants/ledger';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
import { displayTransactionType } from '@/types/campaign/enums/TransactionType';
import { Money, withWholeCBills } from '@/types/campaign/Money';

/**
 * A quoted text cell. A leading = + - @, tab or return gets an apostrophe, so
 * a spreadsheet reads the cell as text and not as a formula.
 */
function textCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * Oldest first; entries of the same moment keep the order given. Amounts are
 * whole C-bills, negative for money out, and the balance after the last entry
 * is `balance`.
 */
export function financeLedgerCsv(
  balance: Money,
  transactions: readonly Transaction[],
): string {
  const entries = [...transactions]
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .map((tx) => ({
      tx,
      signed: signFor(tx.type) * tx.amount.rounded().amount,
    }));
  let running =
    balance.rounded().amount -
    entries.reduce((sum, { signed }) => sum + signed, 0);

  const rows = entries.map(({ tx, signed }) => {
    running += signed;
    return [
      textCell(new Date(tx.date).toISOString().slice(0, 10)),
      textCell(displayTransactionType(tx.type)),
      textCell(displayPartNames(withWholeCBills(tx.description))),
      signed,
      running,
    ].join(',');
  });
  const header = ['Date', 'Type', 'Description', 'Amount', 'Balance After']
    .map(textCell)
    .join(',');

  return [header, ...rows].map((row) => `${row}\r\n`).join('');
}
