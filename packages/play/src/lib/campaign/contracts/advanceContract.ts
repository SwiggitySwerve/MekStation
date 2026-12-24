/**
 * One day of a contract: refuse the battles whose time is up. If it is staged,
 * pay the monthly installments that are due,
 * then settle it once its end date is reached.
 *
 * An installment is paid at most once. The contract's own record and the
 * ledger each prove a payment: if only the ledger has it, the record catches
 * up; if only the record has it, nothing is paid again and settlement warns.
 */
import type { IContract } from '@/types/campaign/Mission';
import type { Transaction } from '@/types/campaign/Transaction';

import { hasContractLifecycleRule } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import type { IDayEvent } from '../dayPipeline';

import { refusalCounts, refuseOverdueBattles } from './contractBattles';
import {
  completeContract,
  planInstallments,
  recommendedVerdict,
} from './contractCompletion';

export interface IContractDay {
  readonly contract: IContract;
  /** New ledger entries; each is money for the campaign. */
  readonly payments: readonly Transaction[];
  readonly events: readonly IDayEvent[];
}

/** "a battle was not fought in time and counts as lost" */
function missedText(missed: number, lost: number): string {
  if (missed === 1)
    return `a battle was not fought in time and ${lost ? 'counts' : 'does not count'} as lost`;
  const counting =
    lost === missed
      ? 'all count'
      : `${lost || 'none'} ${lost > 1 ? 'count' : 'counts'}`;
  return `${missed} battles were not fought in time and ${counting} as lost`;
}

export function advanceContract(
  signed: IContract,
  today: Date,
  ledger: readonly Transaction[],
  pendingMatchIds: readonly string[],
): IContractDay {
  const { contract, missed } =
    signed.status === MissionStatus.ACTIVE
      ? refuseOverdueBattles(signed, today)
      : { contract: signed, missed: [] };
  const lost = missed.filter(refusalCounts).length;
  const events: IDayEvent[] =
    missed.length > 0
      ? [
          {
            type: 'contract_battle_missed',
            description: `Contract "${contract.name}": ${missedText(missed.length, lost)}`,
            severity: 'warning',
            data: { contractId: contract.id, missed: missed.length },
          },
        ]
      : [];
  const { lifecycle } = contract;
  if (
    contract.status !== MissionStatus.ACTIVE ||
    !lifecycle ||
    !hasContractLifecycleRule(contract, 'installments')
  )
    return { contract, payments: [], events };

  const posted = new Map(ledger.map((entry) => [entry.id, entry]));
  const plan = planInstallments(contract);
  const payments: Transaction[] = [];
  let { paidThrough, creditedCents } = lifecycle.installments;

  for (const due of plan) {
    if (due.number <= paidThrough || new Date(due.dueOn) > today) continue;
    const earlier = posted.get(due.txId);
    if (!earlier) {
      const amount = Money.fromCents(due.amountCents);
      const description = `Monthly payment ${due.number} for contract ${contract.name}`;
      payments.push({
        id: due.txId,
        type: TransactionType.ContractPayment,
        amount,
        date: today,
        description,
      });
      events.push({
        type: 'contract_installment',
        description: `${description}: ${amount.format()}`,
        severity: 'info',
        data: {
          contractId: contract.id,
          contractName: contract.name,
          number: due.number,
          payoutAmount: amount.amount,
        },
      });
    }
    paidThrough = due.number;
    creditedCents += earlier?.amount.centsValue ?? due.amountCents;
  }

  const paid: IContract =
    paidThrough === lifecycle.installments.paidThrough
      ? contract
      : {
          ...contract,
          lifecycle: {
            ...lifecycle,
            installments: { paidThrough, creditedCents },
          },
        };

  const verdict = recommendedVerdict(paid);
  if (verdict.kind !== 'recommended')
    return { contract: paid, payments, events };
  const settled = completeContract(
    paid,
    today.toISOString(),
    verdict.verdict,
    [...ledger, ...payments],
    pendingMatchIds,
  );
  if (settled.kind !== 'completed') return { contract: paid, payments, events };

  const { transaction } = settled;
  const missing = plan.filter(
    ({ number, txId }) =>
      number <= lifecycle.installments.paidThrough && !posted.has(txId),
  );
  if (missing.length > 0)
    events.push({
      type: 'contract_payment_mismatch',
      description: `Contract "${contract.name}" says ${plural(missing.length, 'monthly payment was', 'monthly payments were')} made that the ledger does not list. ${missing.length === 1 ? 'It was' : 'They were'} not paid again.`,
      severity: 'warning',
      data: { contractId: contract.id, txIds: missing.map((one) => one.txId) },
    });
  events.push(
    {
      type: 'contract_fulfilled',
      description: `Contract "${contract.name}" fulfilled (${verdict.verdict})`,
      severity: 'info',
      data: {
        contractId: contract.id,
        newStatus: verdict.verdict,
        previousStatus: contract.status,
      },
    },
    {
      type: 'contract_payment',
      description: `Contract "${contract.name}" closed (${verdict.verdict}); paid ${transaction.amount.format()}`,
      severity: 'info',
      data: {
        contractId: contract.id,
        contractName: contract.name,
        status: verdict.verdict,
        payoutAmount: transaction.amount.amount,
        employerId: contract.employerId,
        targetId: contract.targetId,
      },
    },
  );
  return {
    contract: settled.contract,
    payments: [...payments, transaction],
    events,
  };
}
