/**
 * The Transaction Ledger section of the Finances page: the entries month by
 * month, and the button that downloads them all as CSV.
 *
 * @module components/campaign/command/FinanceLedgerSection
 */

import React, { useState } from 'react';

import type { Transaction } from '@/types/campaign/Transaction';

import { campaignLogLine } from '@/components/campaign/campaignLogLine';
import { CampaignLogWords } from '@/components/campaign/CampaignLogRow';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Disclosure, EmptyState } from '@/components/ui';
import { KindSign, type LogKind } from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { financeLedgerCsv } from '@/lib/campaign/finances/financeCsv';
import { displayPartNames } from '@/lib/campaign/repair/partDisplayName';
import {
  displayTransactionType,
  TransactionType,
} from '@/types/campaign/enums/TransactionType';
import { Money, withWholeCBills } from '@/types/campaign/Money';
import { downloadTextFile } from '@/utils/downloadTextFile';

interface LedgerProps {
  /** The transaction ledger, newest first. */
  readonly transactions: readonly Transaction[];
}

/** "February 2027", by the campaign's own calendar. */
function monthOf(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * The transactions month by month, and in a month the ones that say the same
 * with the same amount together. Order is kept: newest first.
 */
function groupLedger(
  transactions: readonly Transaction[],
): [string, Transaction[][]][] {
  const months = new Map<string, Map<string, Transaction[]>>();
  for (const tx of transactions) {
    const month = monthOf(new Date(tx.date));
    const groups = months.get(month) ?? new Map<string, Transaction[]>();
    months.set(month, groups);
    const key = `${tx.type}|${purpose(tx)}|${tx.amount.format()}`;
    const group = groups.get(key);
    if (group) group.push(tx);
    else groups.set(key, [tx]);
  }
  return [...months].map(([month, groups]) => [month, [...groups.values()]]);
}

/** What was paid for: older entries repeat their own amount at the end. */
function purpose({ description, amount }: Transaction): string {
  const text = displayPartNames(withWholeCBills(description));
  const repeated = `: ${amount.format()}`;
  return text.endsWith(repeated) ? text.slice(0, -repeated.length) : text;
}

const day = (tx: Transaction): string => formatCampaignDate(new Date(tx.date));

/** The log icon of each transaction type. */
const TYPE_KINDS: Readonly<Record<TransactionType, LogKind>> = {
  [TransactionType.Income]: 'moneyIn',
  [TransactionType.ContractPayment]: 'moneyIn',
  [TransactionType.LoanDisbursement]: 'moneyIn',
  [TransactionType.BattleLossCompensation]: 'moneyIn',
  [TransactionType.Expense]: 'moneyOut',
  [TransactionType.LoanPayment]: 'loan',
  [TransactionType.Miscellaneous]: 'finances',
  [TransactionType.Salary]: 'salary',
  [TransactionType.TurnoverPayout]: 'left',
  [TransactionType.Repair]: 'repair',
  [TransactionType.Maintenance]: 'maintenance',
  [TransactionType.Salvage]: 'salvage',
  [TransactionType.UnitPurchase]: 'bought',
  [TransactionType.PartPurchase]: 'bought',
  [TransactionType.Rent]: 'rent',
  [TransactionType.Tax]: 'tax',
  [TransactionType.Overhead]: 'overhead',
  [TransactionType.FoodAndHousing]: 'food',
};

/** What sort of transaction an entry is. */
function TypeName({
  type,
}: {
  readonly type: TransactionType;
}): React.ReactElement {
  // A type saved by another version has no icon and shows its name.
  const kind: LogKind | undefined = TYPE_KINDS[type];
  const name = displayTransactionType(type);
  return kind ? <KindSign kind={kind} word={name} /> : <>{name}</>;
}

/** One transaction, or all of a month's alike ones with their sum. */
function LedgerLine({
  group,
}: {
  readonly group: readonly Transaction[];
}): React.ReactElement {
  const [latest] = group;
  const total = group.reduce(
    (sum, tx) => sum.add(tx.amount.rounded()),
    new Money(0),
  );
  const single = group.length === 1;
  return (
    <li
      data-testid={single ? `ledger-row-${latest.id}` : undefined}
      className="py-2"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-text-theme-primary min-w-0 text-sm [overflow-wrap:anywhere]">
          <CampaignLogWords
            parts={campaignLogLine('finances', purpose(latest)).parts}
            rowKind="finances"
          />
        </span>
        <span className="text-text-theme-primary shrink-0 text-sm tabular-nums">
          {total.format()}
        </span>
      </div>
      <p className="text-text-theme-secondary text-xs">
        {single ? day(latest) : `${group.length} times`} ·{' '}
        <TypeName type={latest.type} />
        {single ? '' : ` · ${latest.amount.format()} each`}
      </p>
      {single ? null : (
        <details className="text-xs">
          <summary className="text-text-theme-secondary hover:text-text-theme-primary focus-visible:ring-accent flex min-h-8 cursor-pointer items-center rounded underline focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11">
            Show Each Entry
          </summary>
          <ul className="text-text-theme-secondary space-y-1 text-xs">
            {group.map((tx) => (
              <li
                key={tx.id}
                data-testid={`ledger-row-${tx.id}`}
                className="flex justify-between gap-3 tabular-nums"
              >
                <span>{day(tx)}</span>
                <span>{tx.amount.format()}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/**
 * The `campaign-finances` transaction ledger, one fold per month with the
 * newest open. Renders an empty state when the campaign has no recorded
 * transactions (design D7).
 */
function Ledger({ transactions }: LedgerProps): React.ReactElement {
  if (transactions.length === 0) {
    return (
      <EmptyState
        title="No Transactions Yet"
        message="Daily costs, contract payouts and loans appear here as they happen."
        data-testid="command-empty"
      />
    );
  }

  return (
    <div className="space-y-2" data-testid="finances-ledger">
      {groupLedger(transactions).map(([month, groups], index) => (
        <MonthFold key={month} month={month} newest={index === 0}>
          <ul className="divide-border-theme-subtle divide-y">
            {groups.map((group) => (
              <LedgerLine key={group[0].id} group={group} />
            ))}
          </ul>
        </MonthFold>
      ))}
    </div>
  );
}

/** A month of the ledger; the newest starts open. */
function MonthFold({
  month,
  newest,
  children,
}: {
  readonly month: string;
  readonly newest: boolean;
  readonly children: React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState(newest);
  return (
    <Disclosure title={month} open={open} onOpenChange={setOpen}>
      {children}
    </Disclosure>
  );
}

/** Downloads the whole ledger, named after the campaign day. */
function ExportFinancesButton({
  balance,
  transactions,
  currentDate,
}: {
  readonly balance: Money;
  readonly transactions: readonly Transaction[];
  readonly currentDate: Date;
}): React.ReactElement {
  return (
    <Button
      variant="secondary"
      onClick={() =>
        downloadTextFile({
          content: financeLedgerCsv(balance, transactions),
          filename: `finances-${currentDate.toISOString().slice(0, 10)}.csv`,
          mimeType: 'text/csv;charset=utf-8',
        })
      }
    >
      Export Finances
    </Button>
  );
}

export interface FinanceLedgerSectionProps {
  /** Current campaign balance. */
  readonly balance: Money;
  /** The transaction ledger, newest first. */
  readonly transactions: readonly Transaction[];
  /** The campaign's current date. */
  readonly currentDate: Date;
}

export function FinanceLedgerSection({
  balance,
  transactions,
  currentDate,
}: FinanceLedgerSectionProps): React.ReactElement {
  return (
    <CampaignPanel
      title="Transaction Ledger"
      actions={
        transactions.length === 0 ? null : (
          <ExportFinancesButton
            balance={balance}
            transactions={transactions}
            currentDate={currentDate}
          />
        )
      }
    >
      <Ledger transactions={transactions} />
    </CampaignPanel>
  );
}
