import type { IDayEvent } from '@/lib/campaign/dayPipeline';
import type { ICampaign } from '@/types/campaign/Campaign';

import { campaignDaysBetween } from '@/lib/campaign/campaignCalendar';
import { formatCBills } from '@/types/campaign/Money';

import type { CampaignStore } from './useCampaignStore.types';

interface IContractPaymentActivityOptions {
  readonly campaignDay?: number;
  readonly dayId?: string;
  readonly timestamp?: string;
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
  append: CampaignStore['appendActivityLogEntry'],
  campaign: ICampaign,
  events: readonly IDayEvent[],
  options: IContractPaymentActivityOptions = {},
): void {
  const campaignDay = options.campaignDay ?? campaignDayFor(campaign);
  const dayId =
    options.dayId ?? campaign.currentDate.toISOString().slice(0, 10);
  const timestamp = options.timestamp ?? new Date().toISOString();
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

    const causedBy = options.causeOf?.(event);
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

function campaignDayFor(campaign: ICampaign): number {
  const startDate = campaign.campaignStartDate ?? campaign.currentDate;
  return campaignDaysBetween(startDate, campaign.currentDate);
}
