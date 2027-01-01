/**
 * Repay Excess Salvage (MekHQ e7adc2c6f CampaignOption.java:941,
 * ContractSettlement.java:75-94): at the final payment the company repays the
 * value it kept beyond its share of all the salvage of the contract. Salvage
 * it has not declined counts as kept, so one large wreck awarded whole can
 * put it over.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';
import type { ISalvageAllocation } from '@/types/campaign/Salvage';
import type { Transaction } from '@/types/campaign/Transaction';

import {
  hasContractLifecycleRule,
  isContractInert,
} from '@/types/campaign/ContractLifecycleRules';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

import { isSalvageUnitEnrolled, salvageBayEntries } from './salvageAcceptance';
import { resolveSalvagePercent } from './salvageEngine.allocation';

/** What the company owes for this contract's salvage; 0 when within share. */
export function salvageOverage(
  campaign: ICampaign,
  contract: IContract,
): Money {
  const ofContract = Object.fromEntries(
    Object.entries(campaign.salvageAllocations ?? {}).filter(
      ([, allocation]) => allocation.pool.contractId === contract.id,
    ),
  );
  const total = Object.values(ofContract).reduce(
    (sum, { pool }) => sum + pool.totalEstimatedValue,
    0,
  );
  const kept = salvageBayEntries(ofContract)
    // A sale proves the wreck was already taken. Older saves could still
    // decline it afterwards. Preserve the share those saves owed.
    .filter(
      ({ candidate }) =>
        candidate.status !== 'declined' ||
        isSalvageUnitEnrolled(campaign, candidate),
    )
    .reduce((sum, { candidate }) => sum + candidate.recoveredValue, 0);
  const allowed = (total * resolveSalvagePercent(contract)) / 100;
  return new Money(Math.max(0, Math.round(kept - allowed)));
}

/** The ledger entry that repays it, when the option is on and any is owed. */
export function salvageRepayment(
  campaign: ICampaign,
  contract: IContract,
): Transaction | undefined {
  if (!campaign.options.repaySalvageOverage) return;
  const amount = salvageOverage(campaign, contract);
  if (amount.amount <= 0) return;
  return {
    id: `tx-salvage-repayment-${contract.id}`,
    type: TransactionType.Expense,
    amount,
    date: campaign.currentDate,
    description: `Salvage kept beyond the share of contract ${contract.name}, repaid`,
  };
}

/**
 * Whether declined salvage may no longer be taken: the contract has ended and
 * its repayment was worked out without it.
 */
export function declineIsFinal(
  campaign: ICampaign,
  { pool }: ISalvageAllocation,
): boolean {
  if (!campaign.options.repaySalvageOverage || !pool.contractId) return false;
  const mission = campaign.missions.get(pool.contractId);
  return (
    !!mission &&
    isContract(mission) &&
    !isContractInert(mission) &&
    hasContractLifecycleRule(mission, 'installments') &&
    isTerminalMissionStatus(mission.status)
  );
}
