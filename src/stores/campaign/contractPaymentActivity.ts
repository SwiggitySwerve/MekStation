import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign } from '@/types/campaign/Campaign';

import { formatCBills } from '@/types/campaign/Money';

/** Takes the entries of a day one by one; the caller stores them together. */
export type AppendEntry = (entry: IActivityLogEntry) => void;

interface IContractPaymentActivityOptions {
  readonly campaignDay: number;
  readonly dayId: string;
  readonly timestamp: string;
  /** The entry a payment event follows from, where the caller logs it. */
  readonly causeOf?: (event: IDayEvent) => string | undefined;
}

/** The id of the entry for an installment, whose transaction ends in `rest`. */
export const installmentEntryId = (campaignId: string, rest: string): string =>
  `act-finances-contract-installment-${campaignId}-${rest}`;

/** The id of the entry for a contract's final payment. */
export function contractPayoutEntryId(
  campaignId: string,
  contractId: string,
  dayId: string,
): string {
  return `act-finances-contract-payout-${campaignId}-${contractId}-${dayId}`;
}

export function appendContractPaymentActivityEntries(
  append: AppendEntry,
  campaign: ICampaign,
  events: readonly IDayEvent[],
  { campaignDay, dayId, timestamp, causeOf }: IContractPaymentActivityOptions,
): void {
  const emittedContractIds = new Set<string>();

  for (const event of events) {
    if (event.type === 'contract_installment' && event.data) {
      const { contractId, contractName, number, payoutAmount } = event.data;
      append({
        id: installmentEntryId(
          campaign.id,
          `${String(contractId)}-${String(number)}`,
        ),
        category: 'finances',
        timestamp,
        campaignDay,
        message: event.description,
        payload: {
          event: 'contract-payout',
          amount: Number(payoutAmount),
          currency: 'C-bills',
          memo: String(contractName),
        },
      });
      continue;
    }
    if (event.type !== 'contract_payment' && event.type !== 'contract_closed') {
      continue;
    }
    const data = event.data ?? {};
    const contractId = data.contractId;
    const payoutAmount = data.payoutAmount;
    if (
      typeof contractId !== 'string' ||
      typeof payoutAmount !== 'number' ||
      !Number.isFinite(payoutAmount) ||
      emittedContractIds.has(contractId)
    ) {
      continue;
    }
    emittedContractIds.add(contractId);
    const contractName =
      typeof data.contractName === 'string' ? data.contractName : contractId;

    const causedBy = causeOf?.(event);
    append({
      id: contractPayoutEntryId(campaign.id, contractId, dayId),
      ...(causedBy && { causedBy }),
      category: 'finances',
      timestamp,
      campaignDay,
      message: `Contract "${contractName}" final payment: ${formatCBills(payoutAmount)}`,
      payload: {
        event: 'contract-payout',
        amount: payoutAmount,
        currency: 'C-bills',
        memo: contractName,
      },
    });
  }
}
